"""
Data ingestion, exact Python `tximport`, Ensembl `_PAR_Y` hygiene, auto-detecting
parsers (SalmonFlow, nf-core/rnaseq, iDEP, generic CSV/TSV/XLSX), Automatic
Contrast Direction Verifier, and Demo Dataset loader.
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import json
import re
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from openpyxl.utils.exceptions import InvalidFileException
from scipy.stats import pearsonr, spearmanr

from seqanalyst_engine.resources import (
    get_demo_dir,
    lookup_gene_annotation,
    sha256_file,
)
from seqanalyst_engine.schemas import (
    ContrastOrientationCheck,
    ContrastSpec,
    DatasetSummary,
    DeseqGeneRow,
    DeseqResult,
    DetectedFileInfo,
    ExecutionTraceEntry,
    FitModeSummary,
    GeneDirection,
    ImportExternalDERequest,
    ImportMatrixRequest,
    InputSourceType,
    InsightCard,
    LoadDemoRequest,
    PipelineMode,
    PipelineRunImportRequest,
    SalmonSampleMappingStat,
    SampleMetadataRow,
    TximportRequest,
    UpstreamPipelineProvenance,
)
from seqanalyst_engine.state import REGISTRY, StoredDataset, StoredDeseqAnalysis

_ENSEMBL_VER_RE = re.compile(r"\.\d+(_PAR_Y)?$")
_GTF_ATTR_TX_RE = re.compile(r'transcript_id\s+"([^"]+)"')
_GTF_ATTR_GENE_RE = re.compile(r'gene_id\s+"([^"]+)"')

# In-process + disk cache for tx2gene mappings keyed on (path, size, mtime_ns)
_TX2GENE_MEM_CACHE: dict[tuple[str, int, int], dict[str, str]] = {}


def strip_ensembl_version(gene_id: str) -> str:
    """
    Strip `.N` version suffix from Ensembl IDs while preserving `_PAR_Y`.

    Examples:
      ENSG00000000003.16 -> ENSG00000000003
      ENSG00000182378.14_PAR_Y -> ENSG00000182378_PAR_Y
    """
    gid = str(gene_id).strip()
    if "|" in gid:
        gid = gid.split("|", 1)[0].strip()
    return _ENSEMBL_VER_RE.sub(lambda m: m.group(1) or "", gid)


def _strip_tx_id(tx_id: str) -> str:
    tid = str(tx_id).strip()
    if "|" in tid:
        tid = tid.split("|", 1)[0].strip()
    return tid


def _detect_delimiter(path: Path) -> str:
    if path.suffix.lower() in {".xlsx", ".xls"}:
        return ","
    opener = gzip.open if path.suffix.lower() == ".gz" else open
    try:
        with opener(path, "rt", encoding="utf-8", errors="replace") as fh:
            sample = fh.read(8192)
    except FileNotFoundError:
        raise
    except (gzip.BadGzipFile, EOFError, UnicodeDecodeError, OSError) as exc:
        raise ValueError(f"Corrupt or unreadable file {path.name}: {exc}") from exc
    first_line = sample.splitlines()[0] if sample else ""
    if "\t" in first_line and first_line.count("\t") >= first_line.count(","):
        return "\t"
    if ";" in first_line and first_line.count(";") > first_line.count(","):
        return ";"
    return ","


_PRIMARY_ID_COLS = {
    "gene_id",
    "geneid",
    "ensembl_id",
    "id",
    "gene",
    "symbol",
    "gene_name",
    "gene_symbol",
    "transcript_id",
    "tx_id",
    "tx_ids",
    "name",
    "unnamed: 0",
}

_STR_TABLE_COLS = _PRIMARY_ID_COLS | {
    "biotype",
    "gene_biotype",
    "description",
}


def _build_table_dtype_map(columns: pd.Index) -> dict[Any, Any]:
    if len(columns) == 0:
        return {}
    dtype_map: dict[Any, Any] = {}
    if not any(str(col).lower().strip() in _PRIMARY_ID_COLS for col in columns):
        dtype_map[columns[0]] = str
    for col in columns:
        if str(col).lower().strip() in _STR_TABLE_COLS:
            dtype_map[col] = str
    return dtype_map


def _read_table(path: Path, *, all_str: bool = False) -> tuple[pd.DataFrame, str]:
    suffix = path.suffix.lower()
    try:
        if suffix in {".xlsx", ".xls"}:
            if all_str:
                df = pd.read_excel(path, engine="openpyxl", dtype=str)
            else:
                hdr = pd.read_excel(path, engine="openpyxl", nrows=0)
                dtype_map = _build_table_dtype_map(hdr.columns)
                df = pd.read_excel(path, engine="openpyxl", dtype=dtype_map or None)
            df.columns = pd.Index([str(c) for c in df.columns])
            delim = ","
        else:
            delim = _detect_delimiter(path)
            if all_str:
                df = pd.read_csv(path, sep=delim, compression="infer", dtype=str)
            else:
                hdr = pd.read_csv(path, sep=delim, compression="infer", nrows=0)
                dtype_map = _build_table_dtype_map(hdr.columns)
                df = pd.read_csv(path, sep=delim, compression="infer", dtype=dtype_map or None)
            df.columns = pd.Index([str(c) for c in df.columns])
    except FileNotFoundError:
        raise
    except (
        gzip.BadGzipFile,
        EOFError,
        UnicodeDecodeError,
        csv.Error,
        pd.errors.ParserError,
        pd.errors.EmptyDataError,
        zipfile.BadZipFile,
        ET.ParseError,
        KeyError,
        InvalidFileException,
        OSError,
        ValueError,
    ) as exc:
        raise ValueError(f"Failed to parse tabular file {path.name}: {exc}") from exc
    if len(df.columns) == 0:
        raise ValueError(f"Tabular file {path.name} contains no columns.")
    return df, delim


def _apply_gene_hygiene(
    df: pd.DataFrame,
    id_col: str | None,
    strip_version: bool,
) -> tuple[pd.DataFrame, int, int, int, list[str]]:
    """
    Clean gene IDs, preserve `_PAR_Y`, and collapse duplicate IDs by summing
    sample columns at full floating-point precision.
    """
    work = df.copy()
    if id_col is None:
        raw_ids = work.index.astype(str).tolist()
    else:
        raw_ids = work[id_col].astype(str).tolist()
        work = work.drop(columns=[id_col])

    n_raw = len(raw_ids)
    if strip_version:
        clean_ids = [strip_ensembl_version(g) for g in raw_ids]
    else:
        clean_ids = [str(g).split("|", 1)[0].strip() for g in raw_ids]

    work.index = pd.Index(clean_ids, name="gene_id")
    # Convert all remaining columns to numeric safely
    for col in work.columns:
        work[col] = pd.to_numeric(work[col], errors="coerce").fillna(0.0)

    # Collapse duplicates by summing at full float64 precision
    if work.index.has_duplicates:
        collapsed = work.groupby(level=0, sort=False).sum()
    else:
        collapsed = work

    n_after = len(collapsed)
    duplicates_collapsed = max(0, n_raw - n_after)
    par_y = [g for g in collapsed.index if "_PAR_Y" in g]
    return collapsed, n_raw, n_after, duplicates_collapsed, par_y


def _infer_sample_metadata(sample_names: list[str]) -> list[SampleMetadataRow]:
    """Infer sample condition & replicate from sample names when no metadata file is supplied."""
    rows: list[SampleMetadataRow] = []
    for sid in sample_names:
        # Strip common replicate suffixes like _1, _rep1, -R1, .1
        cond = re.sub(r"([_\-.](?:rep|r)?\d+)$", "", sid, flags=re.IGNORECASE).strip()
        if not cond:
            cond = sid
        m_rep = re.search(r"(\d+)$", sid)
        rep = f"R{m_rep.group(1)}" if m_rep else None
        rows.append(
            SampleMetadataRow(
                sample_id=sid,
                condition=cond,
                batch=None,
                sex=None,
                replicate=rep,
                excluded=False,
                extra_factors={},
            )
        )
    return rows


def _parse_metadata_table(
    meta_path: Path, expected_samples: list[str]
) -> tuple[list[SampleMetadataRow], list[str]]:
    df, _ = _read_table(meta_path, all_str=True)
    warnings: list[str] = []
    cols_lower = {c.lower().strip(): c for c in df.columns}

    sample_col = (
        cols_lower.get("sample_id")
        or cols_lower.get("sample")
        or cols_lower.get("samplename")
        or cols_lower.get("sample_name")
        or cols_lower.get("id")
        or df.columns[0]
    )
    cond_col = (
        cols_lower.get("condition")
        or cols_lower.get("group")
        or cols_lower.get("treatment")
        or cols_lower.get("phenotype")
        or (df.columns[1] if len(df.columns) > 1 else sample_col)
    )
    batch_col = cols_lower.get("batch")
    sex_col = cols_lower.get("sex") or cols_lower.get("gender")
    rep_col = cols_lower.get("replicate") or cols_lower.get("rep")

    known_cols = {sample_col, cond_col}
    for c in (batch_col, sex_col, rep_col):
        if c:
            known_cols.add(c)

    by_sample: dict[str, SampleMetadataRow] = {}
    for _, row in df.iterrows():
        if pd.isna(row[sample_col]):
            continue
        sid = str(row[sample_col]).strip()
        if not sid:
            continue
        cond = str(row[cond_col]).strip()
        batch = str(row[batch_col]).strip() if batch_col and pd.notna(row[batch_col]) else None
        if batch in {"", "nan", "None", "NA"}:
            batch = None
        sex_raw = str(row[sex_col]).strip().upper() if sex_col and pd.notna(row[sex_col]) else None
        sex: str | None = None
        if sex_raw in {"M", "MALE"}:
            sex = "M"
        elif sex_raw in {"F", "FEMALE"}:
            sex = "F"
        elif sex_raw and sex_raw not in {"NAN", "NONE", "NA", ""}:
            sex = "Unknown"
        rep = str(row[rep_col]).strip() if rep_col and pd.notna(row[rep_col]) else None
        if rep in {"", "nan", "None", "NA"}:
            rep = None

        extra: dict[str, str] = {}
        for col in df.columns:
            if col not in known_cols and pd.notna(row[col]):
                extra[str(col)] = str(row[col]).strip()

        by_sample[sid] = SampleMetadataRow(
            sample_id=sid,
            condition=cond,
            batch=batch,
            sex=sex,  # type: ignore[arg-type]
            replicate=rep,
            excluded=False,
            extra_factors=extra,
        )

    ordered: list[SampleMetadataRow] = []
    for sid in expected_samples:
        if sid in by_sample:
            ordered.append(by_sample[sid])
        else:
            warnings.append(f"Sample {sid!r} missing from metadata; inferred condition from name.")
            ordered.extend(_infer_sample_metadata([sid]))
    return ordered, warnings


def _build_available_contrasts(samples: list[SampleMetadataRow]) -> list[ContrastSpec]:
    conds = list(dict.fromkeys(s.condition for s in samples if not s.excluded))
    if len(conds) < 2:
        return []
    # Choose baseline/control heuristically if named Control/Ctrl/WT/Vehicle/Mock/DMSO
    ctrl_keywords = ("control", "ctrl", "wt", "vehicle", "dmso", "mock", "untreated", "baseline", "normal")
    baseline = conds[0]
    for c in conds:
        if any(kw in c.lower() for kw in ctrl_keywords):
            baseline = c
            break

    contrasts: list[ContrastSpec] = []
    seen_pairs: set[tuple[str, str]] = set()
    for treat in conds:
        if treat != baseline:
            pair = (treat, baseline)
            seen_pairs.add(pair)
            contrasts.append(
                ContrastSpec(
                    id=f"{treat}_vs_{baseline}",
                    name=f"{treat} vs. {baseline}",
                    factor="condition",
                    treatment=treat,
                    control=baseline,
                )
            )
    # Also add remaining pairwise contrasts (e.g. Stimulated_Drug vs. Stimulated)
    others = [c for c in conds if c != baseline]
    for i in range(len(others)):
        for j in range(i):
            t, c = others[i], others[j]
            if (t, c) not in seen_pairs:
                seen_pairs.add((t, c))
                contrasts.append(
                    ContrastSpec(
                        id=f"{t}_vs_{c}",
                        name=f"{t} vs. {c}",
                        factor="condition",
                        treatment=t,
                        control=c,
                    )
                )
    return contrasts


def _build_dataset_summary(ds: StoredDataset, extra_insights: list[InsightCard] | None = None) -> DatasetSummary:
    conds = list(dict.fromkeys(s.condition for s in ds.samples))
    batches = list(dict.fromkeys(s.batch for s in ds.samples if s.batch))
    factor_cols = ["condition"]
    if batches:
        factor_cols.append("batch")
    if any(s.sex for s in ds.samples):
        factor_cols.append("sex")
    for s in ds.samples:
        for k in s.extra_factors:
            if k not in factor_cols:
                factor_cols.append(k)

    insights = list(extra_insights or [])
    if ds.par_y_genes_preserved:
        insights.append(
            InsightCard(
                id="par_y_preserved",
                severity="info",
                title="Ensembl _PAR_Y Hygiene Applied",
                message=(
                    f"Stripped Ensembl version suffixes while preserving {len(ds.par_y_genes_preserved)} "
                    f"PAR_Y gene(s) ({', '.join(ds.par_y_genes_preserved[:3])}) and collapsing "
                    f"{ds.duplicates_collapsed} duplicate row(s)."
                ),
                action_label="Explore PCA",
                action_target="counts_pca",
            )
        )
    if len(batches) >= 2:
        insights.append(
            InsightCard(
                id="batch_detected",
                severity="info",
                title="Multi-Batch Design Detected",
                message=(
                    f"Detected {len(batches)} batch levels ({', '.join(batches)}). "
                    "Consider including `+ batch` in your DESeq2 design formula after inspecting PCA."
                ),
                action_label="Check Batch Variance",
                action_target="counts_pca",
            )
        )
    low_map = [s for s in ds.salmon_mapping_stats if s.percent_mapped < 70.0]
    if low_map:
        min_stat = min(low_map, key=lambda s: s.percent_mapped)
        insights.append(
            InsightCard(
                id="salmon_low_mapping",
                severity="alert" if min_stat.percent_mapped < 50.0 else "warning",
                title=f"Low Salmon Mapping Rate ({len(low_map)} Sample(s) < 70%)",
                message=(
                    f"{len(low_map)} sample(s) had Salmon mapping rate below 70% "
                    f"(lowest: {min_stat.sample_id} at {min_stat.percent_mapped:.1f}%). "
                    "Inspect MultiQC and FastQC/fastp reports for adapter contamination or rRNA/species mismatch."
                ),
                action_label="Inspect Mapping QC",
                action_target="counts_pca",
            )
        )

    return DatasetSummary(
        dataset_id=ds.dataset_id,
        name=ds.name,
        source_type=ds.source_type,
        species=ds.species,
        n_genes_raw=ds.n_genes_raw,
        n_genes_after_hygiene=ds.n_genes_after_hygiene,
        duplicates_collapsed=ds.duplicates_collapsed,
        par_y_genes_preserved=ds.par_y_genes_preserved,
        tx2gene_cache_hit=ds.tx2gene_cache_hit,
        samples=ds.samples,
        conditions=conds,
        batches=batches,
        factor_columns=factor_cols,
        available_contrasts=ds.available_contrasts,
        contrast_verification=ds.contrast_verification,
        warnings=ds.warnings,
        insight_cards=insights,
        upstream_pipeline=ds.upstream_pipeline,
        raw_fastq_paths=list(ds.raw_fastq_paths),
        fastq_md5s=dict(ds.fastq_md5s),
        salmon_mapping_stats=list(ds.salmon_mapping_stats),
    )


# ---------------------------------------------------------------------------
# Public API Handlers
# ---------------------------------------------------------------------------


def detect_file(path_str: str) -> DetectedFileInfo:
    path = Path(path_str).expanduser().resolve()
    if not path.exists():
        raise FileNotFoundError(f"Path does not exist: {path}")

    if path.is_dir():
        # Check for quant.sf inside directory or subdirectories
        qfiles = list(path.glob("quant.sf")) + list(path.glob("*/quant.sf"))
        if qfiles:
            sample_cols = [q.parent.name for q in sorted(qfiles)]
            return DetectedFileInfo(
                path=str(path),
                detected_format="quant_sf",
                delimiter="\t",
                n_rows=0,
                n_cols=len(sample_cols),
                sample_columns=sample_cols,
                has_ensembl_versions=False,
                has_par_y=False,
                par_y_genes=[],
                warnings=[],
            )
        raise ValueError(f"Directory does not contain Salmon quant.sf files: {path}")

    df, delim = _read_table(path)
    cols_lower = {c.lower().strip(): c for c in df.columns}
    warnings: list[str] = []

    has_lfc = any(k in cols_lower for k in ("log2foldchange", "logfc", "log2fc", "foldchange"))
    has_pval = any(k in cols_lower for k in ("padj", "fdr", "adj.p.val", "pvalue", "pval"))
    fname_lower = path.name.lower()

    if has_lfc and has_pval:
        fmt: InputSourceType = "idep_deseq2"
    elif "salmonflow" in fname_lower or "lengthscaledtpm" in fname_lower:
        fmt = "salmonflow_merged"
    elif "gene_id" in cols_lower and "gene_name" in cols_lower:
        fmt = "nfcore_merged"
    else:
        fmt = "counts_matrix"

    non_sample_keys = {
        "gene_id",
        "gene",
        "geneid",
        "ensembl_id",
        "symbol",
        "gene_name",
        "gene_symbol",
        "biotype",
        "description",
        "basemean",
        "log2foldchange",
        "log2foldchange_shrunk",
        "logfc",
        "log2fc",
        "lfcse",
        "stat",
        "pvalue",
        "pval",
        "padj",
        "fdr",
        "adj.p.val",
        "unnamed: 0",
    }
    sample_cols = [
        str(c)
        for c in df.columns
        if c.lower().strip() not in non_sample_keys and pd.api.types.is_numeric_dtype(df[c])
    ]

    id_col = (
        cols_lower.get("gene_id")
        or cols_lower.get("geneid")
        or cols_lower.get("ensembl_id")
        or cols_lower.get("gene")
        or df.columns[0]
    )
    ids = df[id_col].astype(str).tolist()
    has_versions = any(bool(_ENSEMBL_VER_RE.search(g.split("|", 1)[0])) for g in ids[:2000])
    par_y_genes = [g for g in ids if "_PAR_Y" in g]

    return DetectedFileInfo(
        path=str(path),
        detected_format=fmt,
        delimiter=delim,
        n_rows=len(df),
        n_cols=len(df.columns),
        sample_columns=sample_cols,
        has_ensembl_versions=has_versions,
        has_par_y=bool(par_y_genes),
        par_y_genes=par_y_genes[:20],
        warnings=warnings,
    )


def load_or_build_tx2gene(gtf_path: Path, strip_version: bool) -> tuple[dict[str, str], bool]:
    """
    Parse GTF to `{transcript_id: gene_id}` with size+mtime-keyed memory & disk cache.
    """
    st = gtf_path.stat()
    cache_key = (str(gtf_path.resolve()), st.st_size, st.st_mtime_ns)
    if cache_key in _TX2GENE_MEM_CACHE:
        raw_map = _TX2GENE_MEM_CACHE[cache_key]
        if strip_version:
            return {k: strip_ensembl_version(v) for k, v in raw_map.items()}, True
        return dict(raw_map), True

    cache_dir = Path(tempfile.gettempdir()) / "seqanalyst_tx2gene_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    disk_name = f"tx2gene_{abs(hash(cache_key))}_{st.st_size}_{st.st_mtime_ns}.tsv.gz"
    disk_path = cache_dir / disk_name

    if disk_path.is_file():
        cached_map: dict[str, str] | None = {}
        try:
            with gzip.open(disk_path, "rt", encoding="utf-8") as fh:
                for line in fh:
                    parts = line.rstrip("\n").split("\t")
                    if len(parts) == 2:
                        assert cached_map is not None
                        cached_map[parts[0]] = parts[1]
        except (gzip.BadGzipFile, EOFError, UnicodeDecodeError, OSError):
            cached_map = None
        if cached_map is not None:
            _TX2GENE_MEM_CACHE[cache_key] = cached_map
            if strip_version:
                return {k: strip_ensembl_version(v) for k, v in cached_map.items()}, True
            return dict(cached_map), True

    # Parse GTF
    raw_map: dict[str, str] = {}
    opener = gzip.open if gtf_path.suffix.lower() == ".gz" else open
    try:
        with opener(gtf_path, "rt", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if not line or line.startswith("#"):
                    continue
                parts = line.split("\t", 8)
                if len(parts) < 9:
                    continue
                attrs = parts[8]
                m_tx = _GTF_ATTR_TX_RE.search(attrs)
                m_gn = _GTF_ATTR_GENE_RE.search(attrs)
                if m_tx and m_gn:
                    tx = _strip_tx_id(m_tx.group(1))
                    gn = m_gn.group(1).strip()
                    if tx and gn and tx not in raw_map:
                        raw_map[tx] = gn
    except FileNotFoundError:
        raise
    except (gzip.BadGzipFile, EOFError, UnicodeDecodeError, OSError) as exc:
        raise ValueError(f"Corrupt or unreadable GTF file {gtf_path.name}: {exc}") from exc

    with gzip.open(disk_path, "wt", encoding="utf-8") as fh:
        for tx, gn in raw_map.items():
            fh.write(f"{tx}\t{gn}\n")

    _TX2GENE_MEM_CACHE[cache_key] = raw_map
    if strip_version:
        return {k: strip_ensembl_version(v) for k, v in raw_map.items()}, False
    return dict(raw_map), False


def compute_tximport_matrices(
    quant_dirs: dict[str, str],
    gtf_path: Path,
    counts_from_abundance: str = "lengthScaledTPM",
    strip_ensembl: bool = True,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame, bool, int, int, list[str]]:
    """
    Exact Python implementation of Bioconductor `tximport` for Salmon `quant.sf`.

    Returns:
      selected_counts_df, raw_counts_df, abundance_tpm_df, length_df, scaled_or_lstpm_df,
      tx2gene_cache_hit, n_genes_raw, duplicates_collapsed, par_y_genes
    """
    tx2gene, cache_hit = load_or_build_tx2gene(gtf_path, strip_version=strip_ensembl)
    if not tx2gene:
        raise ValueError(f"No transcript_id/gene_id mappings found in GTF: {gtf_path}")

    sample_ids = list(quant_dirs.keys())
    raw_gene_order: list[str] = []
    gene_set_seen: set[str] = set()

    sample_counts: dict[str, pd.Series] = {}
    sample_tpm: dict[str, pd.Series] = {}
    sample_wlen: dict[str, pd.Series] = {}
    sample_mean_elen: dict[str, pd.Series] = {}

    for sid in sample_ids:
        raw_p = Path(quant_dirs[sid]).expanduser().resolve()
        qpath = raw_p if raw_p.is_file() else raw_p / "quant.sf"
        if not qpath.is_file():
            raise FileNotFoundError(f"Missing quant.sf for sample {sid!r}: {qpath}")

        try:
            qdf = pd.read_csv(qpath, sep="\t", dtype={"Name": str})
        except FileNotFoundError:
            raise
        except (
            gzip.BadGzipFile,
            EOFError,
            UnicodeDecodeError,
            csv.Error,
            pd.errors.ParserError,
            pd.errors.EmptyDataError,
            OSError,
        ) as exc:
            raise ValueError(
                f"Corrupt or unreadable quant.sf for sample {sid!r} ({qpath.name}): {exc}"
            ) from exc

        required_q_cols = {"Name", "NumReads", "EffectiveLength", "TPM"}
        missing_q_cols = sorted(required_q_cols - set(map(str, qdf.columns)))
        if missing_q_cols:
            raise ValueError(
                f"Invalid quant.sf for sample {sid!r} ({qpath.name}): missing required column(s) {', '.join(missing_q_cols)}"
            )

        tx_ids = [_strip_tx_id(x) for x in qdf["Name"].astype(str)]
        # Map tx -> gene (try exact, then without version if needed)
        mapped_genes: list[str | None] = []
        tx2gene_nover: dict[str, str] | None = None
        for tx in tx_ids:
            g = tx2gene.get(tx)
            if g is None:
                if tx2gene_nover is None:
                    tx2gene_nover = {strip_ensembl_version(k): v for k, v in tx2gene.items()}
                g = tx2gene_nover.get(strip_ensembl_version(tx))
            mapped_genes.append(g)

        mask = [g is not None for g in mapped_genes]
        qsub = qdf.loc[mask].copy()
        genes = [g for g in mapped_genes if g is not None]
        qsub["_gene"] = genes
        qsub["TPM"] = pd.to_numeric(qsub["TPM"], errors="coerce").fillna(0.0)
        qsub["NumReads"] = pd.to_numeric(qsub["NumReads"], errors="coerce").fillna(0.0)
        qsub["EffectiveLength"] = pd.to_numeric(qsub["EffectiveLength"], errors="coerce").fillna(1.0)
        qsub["_tpm_x_elen"] = qsub["TPM"] * qsub["EffectiveLength"]

        grp = qsub.groupby("_gene", sort=False)
        cnt_s = grp["NumReads"].sum()
        tpm_s = grp["TPM"].sum()
        wlen_num = grp["_tpm_x_elen"].sum()
        mean_elen = grp["EffectiveLength"].mean()

        # Abundance-weighted average length, falling back to mean effective length when TPM sum == 0
        avg_len = wlen_num.divide(tpm_s).where(tpm_s > 0.0, mean_elen)

        if not raw_gene_order:
            for g in cnt_s.index:
                if g not in gene_set_seen:
                    gene_set_seen.add(g)
                    raw_gene_order.append(g)

        sample_counts[sid] = cnt_s
        sample_tpm[sid] = tpm_s
        sample_wlen[sid] = avg_len
        sample_mean_elen[sid] = mean_elen

    gene_index = pd.Index(raw_gene_order, name="gene_id")
    counts_mat = pd.DataFrame({sid: sample_counts[sid].reindex(gene_index, fill_value=0.0) for sid in sample_ids})
    tpm_mat = pd.DataFrame({sid: sample_tpm[sid].reindex(gene_index, fill_value=0.0) for sid in sample_ids})
    length_mat = pd.DataFrame(
        {sid: sample_wlen[sid].reindex(gene_index).fillna(sample_mean_elen[sid].reindex(gene_index)) for sid in sample_ids}
    )
    # Replace any remaining NaN/0 lengths with row mean or 1.0
    row_means = length_mat.replace(0.0, np.nan).mean(axis=1).fillna(1.0)
    length_mat = length_mat.apply(lambda col: col.where(col > 0.0, row_means), axis=0)

    # Compute scaledTPM & lengthScaledTPM matching Bioconductor tximport::makeCountsFromAbundance
    counts_sums = counts_mat.sum(axis=0)  # per sample C_s
    tpm_sums = tpm_mat.sum(axis=0).replace(0.0, 1.0)
    scaled_tpm = tpm_mat.multiply(counts_sums / tpm_sums, axis=1)

    ave_gene_len = length_mat.mean(axis=1)
    pseudo = tpm_mat.multiply(ave_gene_len, axis=0)
    pseudo_sums = pseudo.sum(axis=0).replace(0.0, 1.0)
    length_scaled_tpm = pseudo.multiply(counts_sums / pseudo_sums, axis=1)

    if counts_from_abundance == "lengthScaledTPM":
        selected = length_scaled_tpm
    elif counts_from_abundance == "scaledTPM":
        selected = scaled_tpm
    else:
        selected = counts_mat

    par_y = [g for g in gene_index if "_PAR_Y" in g]
    # Note: duplicates across transcript->gene are already summed by groupby; raw tx count vs unique genes
    n_genes_after = len(gene_index)
    return (
        selected,
        counts_mat,
        tpm_mat,
        length_mat,
        length_scaled_tpm,
        cache_hit,
        n_genes_after,
        0,
        par_y,
    )


def import_tximport(req: TximportRequest) -> DatasetSummary:
    gtf_path = Path(req.gtf_path).expanduser().resolve()
    if not gtf_path.is_file():
        raise FileNotFoundError(f"GTF file not found: {gtf_path}")

    (
        selected_counts,
        _raw_counts,
        tpm_mat,
        length_mat,
        _lstpm,
        cache_hit,
        n_genes,
        dup_collapsed,
        par_y,
    ) = compute_tximport_matrices(
        quant_dirs=req.quant_dirs,
        gtf_path=gtf_path,
        counts_from_abundance=req.counts_from_abundance,
        strip_ensembl=req.strip_ensembl_version,
    )

    if selected_counts.shape[0] == 0 or selected_counts.shape[1] == 0:
        raise ValueError(
            f"tximport produced an empty count matrix ({selected_counts.shape[0]} genes x {selected_counts.shape[1]} samples)."
        )

    sample_ids = list(req.quant_dirs.keys())
    samples = req.sample_metadata or _infer_sample_metadata(sample_ids)
    ds_id = REGISTRY.new_id("ds")
    ds = StoredDataset(
        dataset_id=ds_id,
        name=f"Salmon tximport ({len(sample_ids)} samples)",
        source_type="quant_sf",
        species=req.species,
        samples=samples,
        counts_df=selected_counts,
        abundance_tpm_df=tpm_mat,
        avg_length_df=length_mat,
        raw_counts_df=_raw_counts,
        counts_scaling_mode=req.counts_from_abundance,
        quant_dirs=dict(req.quant_dirs),
        gtf_path=str(gtf_path),
        n_genes_raw=n_genes,
        n_genes_after_hygiene=len(selected_counts),
        duplicates_collapsed=dup_collapsed,
        par_y_genes_preserved=par_y,
        tx2gene_cache_hit=cache_hit,
        available_contrasts=_build_available_contrasts(samples),
        input_checksums_sha256={"gtf": sha256_file(gtf_path)},
    )
    REGISTRY.put_dataset(ds)
    return _build_dataset_summary(ds)


def import_matrix(req: ImportMatrixRequest) -> DatasetSummary:
    counts_path = Path(req.counts_path).expanduser().resolve()
    if not counts_path.is_file():
        raise FileNotFoundError(f"Counts file not found: {counts_path}")

    df, _ = _read_table(counts_path)
    if df.empty or len(df) == 0:
        raise ValueError(f"Counts table {counts_path.name} contains no data rows.")
    cols_lower = {c.lower().strip(): c for c in df.columns}
    id_col = (
        cols_lower.get("gene_id")
        or cols_lower.get("geneid")
        or cols_lower.get("ensembl_id")
        or cols_lower.get("symbol")
        or cols_lower.get("gene")
        or df.columns[0]
    )

    # Drop non-count annotation columns if present (e.g. nf-core gene_name, biotype, description)
    non_sample_cols = {
        c
        for c in df.columns
        if c != id_col
        and c.lower().strip()
        in {"gene_name", "symbol", "gene_symbol", "biotype", "description", "length", "gene_biotype"}
    }
    work = df.drop(columns=list(non_sample_cols))
    # Keep only numeric sample columns + id_col
    sample_cols = [c for c in work.columns if c != id_col and pd.api.types.is_numeric_dtype(work[c])]
    if not sample_cols:
        # Attempt numeric coercion on remaining columns
        sample_cols = [c for c in work.columns if c != id_col]

    work = work[[id_col] + sample_cols]
    clean_df, n_raw, n_after, dup_collapsed, par_y = _apply_gene_hygiene(
        work, id_col=id_col, strip_version=req.strip_ensembl_version
    )

    warnings: list[str] = []
    if req.metadata_path:
        meta_path = Path(req.metadata_path).expanduser().resolve()
        if not meta_path.is_file():
            raise FileNotFoundError(f"Metadata file not found: {meta_path}")
        samples, meta_warnings = _parse_metadata_table(meta_path, list(clean_df.columns))
        warnings.extend(meta_warnings)
    else:
        samples = _infer_sample_metadata(list(clean_df.columns))
        warnings.append("No metadata file provided; sample conditions inferred from column names.")

    detected = req.format_hint or detect_file(str(counts_path)).detected_format
    ds_id = REGISTRY.new_id("ds")
    checksums = {"counts": sha256_file(counts_path)}
    if req.metadata_path:
        checksums["metadata"] = sha256_file(Path(req.metadata_path).expanduser().resolve())

    ds = StoredDataset(
        dataset_id=ds_id,
        name=counts_path.stem,
        source_type=detected,
        species=req.species,
        samples=samples,
        counts_df=clean_df,
        n_genes_raw=n_raw,
        n_genes_after_hygiene=n_after,
        duplicates_collapsed=dup_collapsed,
        par_y_genes_preserved=par_y,
        available_contrasts=_build_available_contrasts(samples),
        warnings=warnings,
        input_checksums_sha256=checksums,
    )
    REGISTRY.put_dataset(ds)
    return _build_dataset_summary(ds)


_CTRL_ALIASES = {"control", "ctrl", "con", "ctl", "wt", "vehicle", "veh", "dmso", "mock", "untreated", "baseline", "normal"}
_TREAT_ALIASES = {"treatment", "treat", "trt", "stimulated", "stim", "treated", "case"}


def _label_matches_sample(label: str, sample_id: str, inferred_cond: str) -> bool:
    ll = label.lower().strip()
    sl = sample_id.lower().strip()
    cl = inferred_cond.lower().strip()
    if cl == ll or ll in sl or (len(cl) >= 3 and ll.startswith(cl)) or (len(ll) >= 3 and cl.startswith(ll)):
        return True
    if ll in _CTRL_ALIASES and (cl in _CTRL_ALIASES or any(sl.startswith(a) for a in ("ctrl", "control", "wt", "veh", "mock"))):
        return True
    return bool(
        ll in _TREAT_ALIASES
        and (cl in _TREAT_ALIASES or any(sl.startswith(a) for a in ("treat", "stim", "trt")))
    )


def verify_contrast_orientation(
    de_df: pd.DataFrame,
    expr_df: pd.DataFrame | None,
    samples: list[SampleMetadataRow],
    treatment_label: str,
    control_label: str,
) -> ContrastOrientationCheck:
    """
    Correlate reported `log2FoldChange` against `(mean_treatment - mean_control)`
    across sample expression columns to detect sign inversion.
    """
    if expr_df is None or expr_df.empty:
        return ContrastOrientationCheck(
            verified=False,
            is_flipped=False,
            pearson_r=0.0,
            spearman_rho=0.0,
            n_genes_checked=0,
            confidence="unavailable",
            detected_treatment=treatment_label,
            detected_control=control_label,
            message="No per-sample expression columns present in external DE table for orientation verification.",
        )

    treat_cols = [s.sample_id for s in samples if s.condition == treatment_label and s.sample_id in expr_df.columns]
    ctrl_cols = [s.sample_id for s in samples if s.condition == control_label and s.sample_id in expr_df.columns]

    if not treat_cols:
        treat_cols = [
            s.sample_id
            for s in samples
            if s.sample_id in expr_df.columns and _label_matches_sample(treatment_label, s.sample_id, s.condition)
        ]
    if not ctrl_cols:
        ctrl_cols = [
            s.sample_id
            for s in samples
            if s.sample_id in expr_df.columns and _label_matches_sample(control_label, s.sample_id, s.condition)
        ]

    if not treat_cols or not ctrl_cols:
        return ContrastOrientationCheck(
            verified=False,
            is_flipped=False,
            pearson_r=0.0,
            spearman_rho=0.0,
            n_genes_checked=0,
            confidence="unavailable",
            detected_treatment=treatment_label,
            detected_control=control_label,
            message="Could not match sample expression columns to treatment and control labels.",
        )

    common = de_df.index.intersection(expr_df.index)
    lfc = pd.to_numeric(de_df.loc[common, "log2FoldChange"], errors="coerce")
    t_mat = expr_df.loc[common, treat_cols].apply(pd.to_numeric, errors="coerce")
    c_mat = expr_df.loc[common, ctrl_cols].apply(pd.to_numeric, errors="coerce")

    # Detect whether expression values are already log-scale (max <= 50) or linear counts/TPM
    max_val = float(np.nanmax(np.concatenate([t_mat.values.ravel(), c_mat.values.ravel()])))
    if max_val > 50.0:
        diff = np.log2(t_mat.mean(axis=1) + 1.0) - np.log2(c_mat.mean(axis=1) + 1.0)
    else:
        diff = t_mat.mean(axis=1) - c_mat.mean(axis=1)

    valid = lfc.notna() & diff.notna() & np.isfinite(lfc) & np.isfinite(diff)
    n_chk = int(valid.sum())
    if n_chk < 10:
        return ContrastOrientationCheck(
            verified=False,
            is_flipped=False,
            pearson_r=0.0,
            spearman_rho=0.0,
            n_genes_checked=n_chk,
            confidence="unavailable",
            detected_treatment=treatment_label,
            detected_control=control_label,
            message="Too few valid genes (<10) to verify contrast orientation.",
        )

    r_val, _ = pearsonr(lfc[valid].values, diff[valid].values)
    rho_val, _ = spearmanr(lfc[valid].values, diff[valid].values)
    r_val = float(0.0 if np.isnan(r_val) else r_val)
    rho_val = float(0.0 if np.isnan(rho_val) else rho_val)

    is_flipped = r_val < -0.25
    abs_r = abs(r_val)
    conf = "high" if abs_r >= 0.70 else ("medium" if abs_r >= 0.35 else "low")
    if is_flipped:
        msg = (
            f"Warning: Reported log2FoldChange is negatively correlated (r = {r_val:.3f}) with "
            f"({treatment_label} - {control_label}). Sign appears inverted — use 1-click sign flip."
        )
    elif r_val >= 0.35:
        msg = (
            f"Verified: Reported log2FoldChange aligns positively (r = {r_val:.3f}) with "
            f"{treatment_label} vs. {control_label}."
        )
    else:
        msg = (
            f"Weak correlation (r = {r_val:.3f}) between log2FoldChange and sample means; "
            "verify treatment/control labels manually."
        )

    return ContrastOrientationCheck(
        verified=abs_r >= 0.35,
        is_flipped=is_flipped,
        pearson_r=round(r_val, 4),
        spearman_rho=round(rho_val, 4),
        n_genes_checked=n_chk,
        confidence=conf,  # type: ignore[arg-type]
        detected_treatment=treatment_label,
        detected_control=control_label,
        message=msg,
    )


def import_external_de(req: ImportExternalDERequest) -> DatasetSummary:
    de_path = Path(req.de_path).expanduser().resolve()
    if not de_path.is_file():
        raise FileNotFoundError(f"DE results file not found: {de_path}")

    df, _ = _read_table(de_path)
    if df.empty or len(df) == 0:
        raise ValueError(f"External DE table {de_path.name} contains no data rows.")
    cols_lower = {c.lower().strip(): c for c in df.columns}

    id_col = (
        cols_lower.get("gene_id")
        or cols_lower.get("ensembl_id")
        or cols_lower.get("id")
        or cols_lower.get("symbol")
        or cols_lower.get("gene")
        or df.columns[0]
    )
    sym_col = cols_lower.get("symbol") or cols_lower.get("gene_name") or cols_lower.get("gene_symbol")
    bm_col = cols_lower.get("basemean") or cols_lower.get("aveexpr")
    lfc_col = (
        cols_lower.get("log2foldchange")
        or cols_lower.get("logfc")
        or cols_lower.get("log2fc")
        or cols_lower.get("foldchange")
    )
    shrunk_col = cols_lower.get("log2foldchange_shrunk") or cols_lower.get("lfc_shrunk")
    se_col = cols_lower.get("lfcse") or cols_lower.get("se")
    stat_col = cols_lower.get("stat") or cols_lower.get("t") or cols_lower.get("wald_stat")
    pval_col = cols_lower.get("pvalue") or cols_lower.get("p.value") or cols_lower.get("pval")
    padj_col = cols_lower.get("padj") or cols_lower.get("fdr") or cols_lower.get("adj.p.val")

    if lfc_col is None:
        raise ValueError(f"Could not locate log2FoldChange / logFC column in {de_path.name}")

    n_raw = len(df)
    raw_ids = df[id_col].astype(str).tolist()
    clean_ids = [strip_ensembl_version(g) if req.strip_ensembl_version else g.strip() for g in raw_ids]
    par_y = [g for g in clean_ids if "_PAR_Y" in g]

    canonical = pd.DataFrame(
        {
            "gene_id": clean_ids,
            "symbol": df[sym_col].astype(str).tolist() if sym_col else clean_ids,
            "baseMean": pd.to_numeric(df[bm_col], errors="coerce").fillna(100.0) if bm_col else 100.0,
            "log2FoldChange": pd.to_numeric(df[lfc_col], errors="coerce").fillna(0.0),
            "log2FoldChange_shrunk": (
                pd.to_numeric(df[shrunk_col], errors="coerce") if shrunk_col else np.nan
            ),
            "lfcSE": pd.to_numeric(df[se_col], errors="coerce").fillna(0.25) if se_col else 0.25,
            "stat": (
                pd.to_numeric(df[stat_col], errors="coerce").fillna(0.0)
                if stat_col
                else (
                    pd.to_numeric(df[lfc_col], errors="coerce").fillna(0.0)
                    / (pd.to_numeric(df[se_col], errors="coerce").fillna(0.25) if se_col else 0.25)
                )
            ),
            "pvalue": pd.to_numeric(df[pval_col], errors="coerce").fillna(1.0) if pval_col else 1.0,
            "padj": pd.to_numeric(df[padj_col], errors="coerce").fillna(1.0) if padj_col else 1.0,
        }
    )
    # Deduplicate by gene_id keeping lowest padj row
    canonical = canonical.sort_values("padj", ascending=True).drop_duplicates(subset=["gene_id"], keep="first")
    canonical = canonical.set_index("gene_id", drop=False)
    n_after = len(canonical)

    # Identify sample expression columns embedded in DE CSV or separate heatmap CSV
    known_de_cols = {
        c
        for c in (id_col, sym_col, bm_col, lfc_col, shrunk_col, se_col, stat_col, pval_col, padj_col)
        if c is not None
    }
    expr_cols = [
        c
        for c in df.columns
        if c not in known_de_cols and pd.api.types.is_numeric_dtype(df[c])
    ]
    expr_df: pd.DataFrame | None = None
    if expr_cols:
        sub = df[[id_col] + expr_cols].copy()
        sub[id_col] = clean_ids
        expr_df = sub.groupby(id_col, sort=False).mean(numeric_only=True)

    if req.heatmap_data_path:
        hm_path = Path(req.heatmap_data_path).expanduser().resolve()
        if hm_path.is_file():
            hm_df, _ = _read_table(hm_path)
            hm_cols_l = {c.lower().strip(): c for c in hm_df.columns}
            hm_id = hm_cols_l.get("gene_id") or hm_cols_l.get("symbol") or hm_df.columns[0]
            hm_num_cols = [
                c
                for c in hm_df.columns
                if c != hm_id
                and c.lower().strip() not in {"symbol", "gene_name", "gene_id"}
                and pd.api.types.is_numeric_dtype(hm_df[c])
            ]
            if hm_num_cols:
                hm_sub = hm_df[[hm_id] + hm_num_cols].copy()
                hm_sub[hm_id] = [
                    strip_ensembl_version(x) if req.strip_ensembl_version else str(x).strip()
                    for x in hm_sub[hm_id]
                ]
                hm_sub = hm_sub.groupby(hm_id, sort=False).mean(numeric_only=True)
                if expr_df is None:
                    expr_df = hm_sub

    sample_names = list(expr_df.columns) if expr_df is not None else []
    samples = _infer_sample_metadata(sample_names) if sample_names else []

    conds = list(dict.fromkeys(s.condition for s in samples))
    treat_label = req.treatment_label or (conds[1] if len(conds) >= 2 else "Treatment")
    ctrl_label = req.control_label or (conds[0] if len(conds) >= 1 else "Control")

    # Improve sample matching if user explicitly provided treatment_label / control_label
    if samples and (req.treatment_label or req.control_label):
        for s in samples:
            if _label_matches_sample(treat_label, s.sample_id, s.condition):
                s.condition = treat_label
            elif _label_matches_sample(ctrl_label, s.sample_id, s.condition):
                s.condition = ctrl_label

    verification = verify_contrast_orientation(
        de_df=canonical,
        expr_df=expr_df,
        samples=samples,
        treatment_label=treat_label,
        control_label=ctrl_label,
    )

    contrast = ContrastSpec(
        id=f"{treat_label}_vs_{ctrl_label}",
        name=f"{treat_label} vs. {ctrl_label}",
        factor="condition",
        treatment=treat_label,
        control=ctrl_label,
    )

    ds_id = REGISTRY.new_id("ds")
    analysis_id = REGISTRY.new_id("de")

    ds = StoredDataset(
        dataset_id=ds_id,
        name=de_path.stem,
        source_type="idep_deseq2",
        species=req.species,
        samples=samples,
        external_de_df=canonical,
        external_norm_df=expr_df,
        n_genes_raw=n_raw,
        n_genes_after_hygiene=n_after,
        duplicates_collapsed=max(0, n_raw - n_after),
        par_y_genes_preserved=par_y,
        available_contrasts=[contrast],
        contrast_verification=verification,
        default_analysis_id=analysis_id,
        input_checksums_sha256={"de_csv": sha256_file(de_path)},
    )
    REGISTRY.put_dataset(ds)

    # Pre-register a DeseqResult for immediate GSEA / Volcano / MA / Export access
    de_rows: list[DeseqGeneRow] = []
    n_up = n_down = n_ns = 0
    for _, r in canonical.iterrows():
        gid = str(r["gene_id"])
        ann = lookup_gene_annotation(gid, req.species)
        sym = str(r["symbol"]) if str(r["symbol"]) != gid else (ann.symbol if ann else gid)
        lfc = float(r["log2FoldChange"])
        padj = float(r["padj"])
        pval = float(r["pvalue"])
        direction: GeneDirection = "NS"
        if padj < 0.05 and abs(lfc) >= 1.0:
            direction = "Up" if lfc > 0 else "Down"
        if direction == "Up":
            n_up += 1
        elif direction == "Down":
            n_down += 1
        else:
            n_ns += 1
        shrunk_val = None if pd.isna(r["log2FoldChange_shrunk"]) else float(r["log2FoldChange_shrunk"])
        pi = abs(lfc) * (-np.log10(max(padj, 1e-300)))
        de_rows.append(
            DeseqGeneRow(
                gene_id=gid,
                symbol=sym,
                biotype=ann.biotype if ann else None,
                description=ann.description if ann else None,
                baseMean=float(r["baseMean"]),
                log2FoldChange=lfc,
                log2FoldChange_shrunk=shrunk_val,
                lfcSE=float(r["lfcSE"]),
                stat=float(r["stat"]),
                pvalue=pval,
                padj=padj,
                pi_score=float(pi),
                direction=direction,
            )
        )

    de_res = DeseqResult(
        analysis_id=analysis_id,
        dataset_id=ds_id,
        contrast=contrast,
        fit_summary=FitModeSummary(
            fit_mode="global",
            design_formula="External DE Table",
            samples_included=sample_names,
            samples_excluded=[],
            n_samples_total=len(sample_names),
            n_treatment=sum(1 for s in samples if s.condition == treat_label),
            n_control=sum(1 for s in samples if s.condition == ctrl_label),
            n_genes_tested=len(de_rows),
            n_genes_filtered_low_count=0,
            n_genes_filtered_independent=0,
            lfc_threshold=0.0,
            independent_filtering=False,
            shrinkage_method="external",
            contrast_orientation_label=f"Positive log2FC / NES = higher in {treat_label} than in {ctrl_label}",
        ),
        alpha=0.05,
        display_lfc_cutoff=1.0,
        n_up=n_up,
        n_down=n_down,
        n_ns=n_ns,
        rows=de_rows,
        contrast_verification=verification,
        insight_cards=[
            InsightCard(
                id="contrast_verification",
                severity="warning" if verification.is_flipped else "success",
                title="Contrast Direction Verification",
                message=verification.message,
                action_label="Flip Sign" if verification.is_flipped else "Run GSEA",
                action_target="differential_expression" if verification.is_flipped else "gsea",
            )
        ],
    )
    REGISTRY.put_deseq(
        StoredDeseqAnalysis(
            result=de_res,
            request_snapshot={"external": True},
            norm_counts_df=expr_df,
            vst_df=expr_df,
        )
    )

    insights = [
        InsightCard(
            id="external_de_loaded",
            severity="warning" if verification.is_flipped else "success",
            title=f"External DE Loaded ({n_up} Up, {n_down} Down)",
            message=verification.message,
            action_label="Explore DE & GSEA",
            action_target="differential_expression",
        )
    ]
    return _build_dataset_summary(ds, extra_insights=insights)


def load_demo_dataset(req: LoadDemoRequest) -> DatasetSummary:
    demo_dir = get_demo_dir()
    meta_path = demo_dir / "demo_metadata.csv"

    if req.variant == "quant_sf":
        q_root = demo_dir / "quant_sf"
        gtf_path = q_root / "demo.gtf"
        qdirs = {p.parent.name: str(p.parent) for p in sorted(q_root.glob("*/quant.sf"))}
        samples, _ = _parse_metadata_table(meta_path, list(qdirs.keys()))
        summary = import_tximport(
            TximportRequest(
                quant_dirs=qdirs,
                gtf_path=str(gtf_path),
                counts_from_abundance="lengthScaledTPM",
                strip_ensembl_version=True,
                species="human",
                sample_metadata=samples,
            )
        )
        ds = REGISTRY.get_dataset(summary.dataset_id)
        ds.name = "SeqAnalyst Demo (Salmon quant.sf)"
        ds.source_type = "demo"
        return _build_dataset_summary(ds)

    if req.variant == "idep_csv":
        idep_dir = demo_dir / "idep_fixture"
        summary = import_external_de(
            ImportExternalDERequest(
                de_path=str(idep_dir / "Results_full_DESeq2.csv"),
                heatmap_data_path=str(idep_dir / "DEG_Heatmap_Data.csv"),
                treatment_label="Stimulated",
                control_label="Control",
                species="human",
                strip_ensembl_version=True,
            )
        )
        ds = REGISTRY.get_dataset(summary.dataset_id)
        ds.name = "SeqAnalyst Demo (iDEP CSV)"
        ds.source_type = "demo"
        return _build_dataset_summary(ds)

    # Default: 12-sample raw counts + metadata
    summary = import_matrix(
        ImportMatrixRequest(
            counts_path=str(demo_dir / "demo_counts.csv"),
            metadata_path=str(meta_path),
            format_hint="demo",
            species="human",
            strip_ensembl_version=True,
        )
    )
    ds = REGISTRY.get_dataset(summary.dataset_id)
    ds.name = "SeqAnalyst 12-Sample Planted Demo (Human)"
    ds.source_type = "demo"
    return _build_dataset_summary(
        ds,
        extra_insights=[
            InsightCard(
                id="demo_ready",
                severity="success",
                title="12-Sample Demo Dataset Ready",
                message=(
                    "Loaded 12 samples (Control, Stimulated, Stimulated_Drug x 4 replicates, "
                    "Batches B1/B2, balanced Male/Female) with planted NF-kB/STAT3, Batch, "
                    "GAPDH/RPLP0, and _PAR_Y signals."
                ),
                action_label="Run Counts & PCA",
                action_target="counts_pca",
            )
        ],
    )


# ---------------------------------------------------------------------------
# Phase 3: Upstream Pipeline Run Ingestion (SalmonFlow-DSL2 & nf-core/rnaseq)
# ---------------------------------------------------------------------------

_MD5_HEX_RE = re.compile(r"^[a-fA-F0-9]{32}$")
_NON_SAMPLE_MAT_COLS = {
    "gene_name",
    "symbol",
    "gene_symbol",
    "biotype",
    "description",
    "length",
    "gene_biotype",
    "tx_ids",
    "transcript_id",
}


def _is_valid_md5(val: str | None) -> bool:
    return bool(val and _MD5_HEX_RE.match(val.strip()))


def _md5_file_chunked(path: Path) -> str:
    h = hashlib.md5()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _is_ignored_pipeline_path(p: Path, root: Path) -> bool:
    try:
        rel_parts = p.relative_to(root).parts
    except ValueError:
        rel_parts = p.parts
    return any(part == "work" or part.startswith(".nextflow") for part in rel_parts)


def _find_first_candidate(
    search_dirs: list[Path],
    filenames: list[str],
    out_dir: Path,
    allow_rglob: bool = True,
) -> Path | None:
    for d in search_dirs:
        if not d.is_dir():
            continue
        for fname in filenames:
            cand = d / fname
            if cand.is_file():
                return cand
    if allow_rglob:
        hits: list[tuple[int, int, Path]] = []
        for fname_idx, fname in enumerate(filenames):
            for p in out_dir.rglob(fname):
                if p.is_file() and not _is_ignored_pipeline_path(p, out_dir):
                    depth = len(p.relative_to(out_dir).parts)
                    hits.append((fname_idx, depth, p))
        if hits:
            hits.sort(key=lambda item: (item[0], item[1], str(item[2])))
            return hits[0][2]
    return None


def _discover_pipeline_artifacts(
    out_dir: Path,
    mode: PipelineMode | None,
    counts_from_abundance: str,
) -> dict[str, Any]:
    nfcore_hits = [
        p
        for p in out_dir.rglob("salmon.merged.gene_*.tsv")
        if p.is_file() and not _is_ignored_pipeline_path(p, out_dir)
    ]
    if mode is not None:
        inferred_mode: PipelineMode = mode
    elif nfcore_hits or (out_dir / "nfcore_params.json").is_file():
        inferred_mode = "nfcore_rnaseq"
    else:
        inferred_mode = "salmonflow_dsl2"

    search_dirs = [
        out_dir / "star_salmon",
        out_dir / "salmon",
        out_dir / "tximport",
        out_dir / "counts",
        out_dir,
    ]

    if counts_from_abundance == "scaledTPM":
        count_names = [
            "salmon.merged.gene_counts_scaled.tsv",
            "salmon.merged.gene_counts_length_scaled.tsv",
            "merged_lengthScaledTPM.csv",
            "salmon.merged.gene_counts.tsv",
        ]
    elif counts_from_abundance == "counts":
        count_names = [
            "salmon.merged.gene_counts.tsv",
            "salmon.merged.gene_counts_length_scaled.tsv",
            "merged_lengthScaledTPM.csv",
            "salmon.merged.gene_counts_scaled.tsv",
        ]
    else:
        count_names = [
            "salmon.merged.gene_counts_length_scaled.tsv",
            "merged_lengthScaledTPM.csv",
            "salmon.merged.gene_counts.tsv",
            "salmon.merged.gene_counts_scaled.tsv",
        ]

    merged_counts_path = _find_first_candidate(search_dirs, count_names, out_dir, allow_rglob=True)
    if merged_counts_path is None:
        for d in search_dirs:
            if not d.is_dir():
                continue
            for pat in ("salmonflow_idep_counts*.csv", "salmonflow_counts*.csv"):
                matches = sorted(p for p in d.glob(pat) if p.is_file())
                if matches:
                    merged_counts_path = matches[0]
                    break
            if merged_counts_path is not None:
                break

    merged_tpm_path = _find_first_candidate(
        search_dirs,
        ["salmon.merged.gene_tpm.tsv", "merged_tpm.csv", "gene_tpm.tsv", "gene_tpm.csv"],
        out_dir,
        allow_rglob=True,
    )
    merged_len_path = _find_first_candidate(
        search_dirs,
        ["salmon.merged.gene_lengths.tsv", "merged_gene_lengths.tsv"],
        out_dir,
        allow_rglob=True,
    )

    quant_dirs: dict[str, str] = {}
    for qroot in (out_dir / "star_salmon", out_dir / "salmon", out_dir / "quant", out_dir):
        if not qroot.is_dir():
            continue
        for qfile in sorted(qroot.glob("*/quant.sf")):
            if qfile.is_file() and not _is_ignored_pipeline_path(qfile, out_dir):
                sid = qfile.parent.name
                quant_dirs.setdefault(sid, str(qfile.parent.resolve()))
    if not quant_dirs:
        for qfile in sorted(out_dir.rglob("quant.sf")):
            if qfile.is_file() and not _is_ignored_pipeline_path(qfile, out_dir):
                sid = qfile.parent.name
                quant_dirs.setdefault(sid, str(qfile.parent.resolve()))

    multiqc_candidates = [
        out_dir / "multiqc" / "star_salmon" / "multiqc_report.html",
        out_dir / "multiqc" / "salmon" / "multiqc_report.html",
        out_dir / "multiqc" / "multiqc_report.html",
        out_dir / "multiqc_report.html",
    ]
    multiqc_path = next((p for p in multiqc_candidates if p.is_file()), None)
    if multiqc_path is None:
        mq_hits = sorted(
            (
                p
                for p in out_dir.rglob("multiqc_report.html")
                if p.is_file() and not _is_ignored_pipeline_path(p, out_dir)
            ),
            key=lambda p: (len(p.relative_to(out_dir).parts), str(p)),
        )
        multiqc_path = mq_hits[0] if mq_hits else None

    trace_path: Path | None = None
    pi_dir = out_dir / "pipeline_info"
    if (pi_dir / "execution_trace.txt").is_file():
        trace_path = pi_dir / "execution_trace.txt"
    elif pi_dir.is_dir():
        traces = sorted(
            (p for p in pi_dir.glob("execution_trace*.txt") if p.is_file()),
            key=lambda p: p.stat().st_mtime_ns,
            reverse=True,
        )
        if traces:
            trace_path = traces[0]
    if trace_path is None and (out_dir / "execution_trace.txt").is_file():
        trace_path = out_dir / "execution_trace.txt"
    if trace_path is None:
        tr_hits = sorted(
            (
                p
                for p in out_dir.rglob("execution_trace*.txt")
                if p.is_file() and not _is_ignored_pipeline_path(p, out_dir)
            ),
            key=lambda p: (len(p.relative_to(out_dir).parts), -p.stat().st_mtime_ns),
        )
        trace_path = tr_hits[0] if tr_hits else None

    versions_candidates = [
        pi_dir / "software_versions.yml",
        pi_dir / "nf_core_rnaseq_software_mqc_versions.yml",
        out_dir / "software_versions.yml",
    ]
    versions_path = next((p for p in versions_candidates if p.is_file()), None)
    if versions_path is None:
        v_hits = sorted(
            p
            for p in out_dir.rglob("*software*versions*.yml")
            if p.is_file() and not _is_ignored_pipeline_path(p, out_dir)
        )
        versions_path = v_hits[0] if v_hits else None

    ss_candidates = [
        out_dir / "samplesheet.csv",
        pi_dir / "samplesheet.valid.csv",
        pi_dir / "samplesheet.csv",
        out_dir / "samplesheet.valid.csv",
        out_dir / "metadata.csv",
        out_dir / "design.csv",
    ]
    samplesheet_path = next((p for p in ss_candidates if p.is_file()), None)
    if samplesheet_path is None:
        for d in (out_dir / "tximport", out_dir):
            if d.is_dir():
                matches = sorted(p for p in d.glob("salmonflow_idep_design*.csv") if p.is_file())
                if matches:
                    samplesheet_path = matches[0]
                    break

    fastp_jsons: dict[str, Path] = {}
    fastp_dir = out_dir / "fastp"
    if fastp_dir.is_dir():
        for jp in sorted(fastp_dir.glob("*.fastp.json")):
            if jp.is_file():
                sid = jp.name[: -len(".fastp.json")]
                fastp_jsons.setdefault(sid, jp)
        for jp in sorted(fastp_dir.glob("*.json")):
            if jp.is_file():
                sid = jp.stem.removesuffix(".fastp")
                fastp_jsons.setdefault(sid, jp)
        for jp in sorted(fastp_dir.glob("*/*.json")):
            if jp.is_file():
                fastp_jsons.setdefault(jp.parent.name, jp)
    if not fastp_jsons:
        for jp in sorted(out_dir.rglob("*.fastp.json")):
            if jp.is_file() and not _is_ignored_pipeline_path(jp, out_dir):
                sid = jp.name[: -len(".fastp.json")]
                fastp_jsons.setdefault(sid, jp)

    return {
        "mode": inferred_mode,
        "merged_counts_path": merged_counts_path,
        "merged_tpm_path": merged_tpm_path,
        "merged_len_path": merged_len_path,
        "quant_dirs": quant_dirs,
        "multiqc_path": multiqc_path,
        "trace_path": trace_path,
        "versions_path": versions_path,
        "samplesheet_path": samplesheet_path,
        "fastp_jsons": fastp_jsons,
    }


def _read_merged_gene_matrix(
    path: Path, strip_version: bool
) -> tuple[pd.DataFrame, int, int, int, list[str]]:
    df, _ = _read_table(path)
    cols_lower = {c.lower().strip(): c for c in df.columns}
    id_col = (
        cols_lower.get("gene_id")
        or cols_lower.get("geneid")
        or cols_lower.get("ensembl_id")
        or cols_lower.get("gene")
        or df.columns[0]
    )
    drop_cols = [
        c
        for c in df.columns
        if c != id_col and c.lower().strip() in _NON_SAMPLE_MAT_COLS
    ]
    work = df.drop(columns=drop_cols)
    sample_cols = [c for c in work.columns if c != id_col and pd.api.types.is_numeric_dtype(work[c])]
    if not sample_cols:
        sample_cols = [c for c in work.columns if c != id_col]
    work = work[[id_col] + sample_cols]
    return _apply_gene_hygiene(work, id_col=id_col, strip_version=strip_version)


def _parse_samplesheet_or_metadata(
    path: Path, expected_samples: list[str]
) -> tuple[list[SampleMetadataRow], list[str], dict[str, str], list[str]]:
    """
    Parse either a 4+ column nf-core/SalmonFlow `samplesheet.csv`
    (`sample,fastq_1,fastq_2,strandedness,...`) or a standard metadata CSV/TSV.
    Returns `(ordered_metadata, discovered_fastqs, discovered_md5s, warnings)`.
    """
    df, _ = _read_table(path, all_str=True)
    cols_lower = {str(c).lower().strip(): c for c in df.columns}
    is_samplesheet = "fastq_1" in cols_lower or "strandedness" in cols_lower

    if not is_samplesheet:
        rows, warns = _parse_metadata_table(path, expected_samples)
        return rows, [], {}, warns

    warnings: list[str] = []
    sample_col = (
        cols_lower.get("sample_id")
        or cols_lower.get("sample")
        or cols_lower.get("samplename")
        or cols_lower.get("sample_name")
        or cols_lower.get("id")
        or df.columns[0]
    )
    fq1_col = cols_lower.get("fastq_1")
    fq2_col = cols_lower.get("fastq_2")
    md5_1_col = cols_lower.get("md5_1")
    md5_2_col = cols_lower.get("md5_2")
    cond_col = (
        cols_lower.get("condition")
        or cols_lower.get("group")
        or cols_lower.get("treatment")
        or cols_lower.get("phenotype")
    )
    batch_col = cols_lower.get("batch")
    sex_col = cols_lower.get("sex") or cols_lower.get("gender")
    rep_col = cols_lower.get("replicate") or cols_lower.get("rep")

    known_cols = {
        c
        for c in (
            sample_col,
            fq1_col,
            fq2_col,
            md5_1_col,
            md5_2_col,
            cond_col,
            batch_col,
            sex_col,
            rep_col,
            cols_lower.get("strandedness"),
        )
        if c is not None
    }

    discovered_fastqs: list[str] = []
    seen_fastqs: set[str] = set()
    discovered_md5s: dict[str, str] = {}
    by_sample: dict[str, SampleMetadataRow] = {}

    def _clean_cell(val: object) -> str:
        if val is None or pd.isna(val):
            return ""
        s = str(val).strip()
        return "" if s.lower() in {"nan", "none", "na", "null"} else s

    for _, row in df.iterrows():
        sid = _clean_cell(row[sample_col])
        if not sid:
            continue

        fq1 = _clean_cell(row[fq1_col]) if fq1_col else ""
        fq2 = _clean_cell(row[fq2_col]) if fq2_col else ""
        m1 = _clean_cell(row[md5_1_col]) if md5_1_col else ""
        m2 = _clean_cell(row[md5_2_col]) if md5_2_col else ""

        if fq1:
            if fq1 not in seen_fastqs:
                seen_fastqs.add(fq1)
                discovered_fastqs.append(fq1)
            if _is_valid_md5(m1):
                discovered_md5s[fq1] = m1.lower()
        if fq2:
            if fq2 not in seen_fastqs:
                seen_fastqs.add(fq2)
                discovered_fastqs.append(fq2)
            if _is_valid_md5(m2):
                discovered_md5s[fq2] = m2.lower()

        if sid in by_sample:
            continue

        cond_raw = _clean_cell(row[cond_col]) if cond_col else ""
        if not cond_raw:
            cond_raw = _infer_sample_metadata([sid])[0].condition

        batch = _clean_cell(row[batch_col]) if batch_col else ""
        batch_opt = batch or None

        sex_raw = _clean_cell(row[sex_col]).upper() if sex_col else ""
        sex_opt: str | None = None
        if sex_raw in {"M", "MALE"}:
            sex_opt = "M"
        elif sex_raw in {"F", "FEMALE"}:
            sex_opt = "F"
        elif sex_raw:
            sex_opt = "Unknown"

        rep_raw = _clean_cell(row[rep_col]) if rep_col else ""
        rep_opt = rep_raw or _infer_sample_metadata([sid])[0].replicate

        extra: dict[str, str] = {}
        for col in df.columns:
            if col not in known_cols:
                v = _clean_cell(row[col])
                if v:
                    extra[str(col)] = v

        by_sample[sid] = SampleMetadataRow(
            sample_id=sid,
            condition=cond_raw,
            batch=batch_opt,
            sex=sex_opt,  # type: ignore[arg-type]
            replicate=rep_opt,
            excluded=False,
            extra_factors=extra,
        )

    ordered: list[SampleMetadataRow] = []
    for sid in expected_samples:
        if sid in by_sample:
            ordered.append(by_sample[sid])
        else:
            warnings.append(f"Sample {sid!r} missing from samplesheet; inferred condition from name.")
            ordered.extend(_infer_sample_metadata([sid]))
    return ordered, discovered_fastqs, discovered_md5s, warnings


def _parse_software_versions_yml(path: Path | None) -> dict[str, str]:
    versions: dict[str, str] = {}
    if path is None or not path.is_file():
        return versions
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return versions
    for raw_line in text.splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        k, v = line.split(":", 1)
        key = k.strip().strip("\"'")
        val = v.strip().strip("\"'")
        if not key or not val or val.startswith(("{", "[")):
            continue
        # Ignore pure section headers or non-version tags
        if key.lower() in {"workflow", "nextflow", "fastqc", "fastp", "salmon", "multiqc", "tximport", "r", "deseq2", "apeglm", "fgsea"}:
            versions[key.lower()] = val
        elif re.match(r"^v?\d+\.\d+", val):
            versions[key.lower()] = val.lstrip("v")
    return versions


def _parse_nf_duration_seconds(val: str | None) -> float | None:
    if not val:
        return None
    s = val.strip()
    if not s or s in {"-", "NA"}:
        return None
    total = 0.0
    matched = False
    for num_s, unit in re.findall(r"(\d+(?:\.\d+)?)\s*(ms|d|h|m|s)", s, flags=re.IGNORECASE):
        matched = True
        num = float(num_s)
        u = unit.lower()
        if u == "ms":
            total += num / 1000.0
        elif u == "s":
            total += num
        elif u == "m":
            total += num * 60.0
        elif u == "h":
            total += num * 3600.0
        elif u == "d":
            total += num * 86400.0
    return round(total, 3) if matched else None


def _parse_nf_memory_mb(val: str | None) -> float | None:
    if not val:
        return None
    s = val.strip()
    if not s or s in {"-", "NA"}:
        return None
    m = re.match(r"^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB|KiB|MiB|GiB)?$", s, flags=re.IGNORECASE)
    if not m:
        return None
    num = float(m.group(1))
    unit = (m.group(2) or "B").upper()
    scale = {
        "B": 1.0 / (1024.0 * 1024.0),
        "KB": 1.0 / 1024.0,
        "KIB": 1.0 / 1024.0,
        "MB": 1.0,
        "MIB": 1.0,
        "GB": 1024.0,
        "GIB": 1024.0,
        "TB": 1024.0 * 1024.0,
    }.get(unit, 1.0)
    return round(num * scale, 2)


def _parse_execution_trace(trace_path: Path | None) -> list[ExecutionTraceEntry]:
    if trace_path is None or not trace_path.is_file():
        return []
    entries: list[ExecutionTraceEntry] = []
    try:
        with open(trace_path, "r", encoding="utf-8", errors="replace", newline="") as fh:
            clean_lines = (line.replace("\x00", "") for line in fh)
            reader = csv.DictReader(clean_lines, delimiter="\t")
            for row in reader:
                if not row:
                    continue
                tid = str(row.get("task_id") or "").strip()
                name = str(row.get("name") or "").strip()
                if not tid and not name:
                    continue
                pct_raw = str(row.get("%cpu") or row.get("pct_cpu") or "").strip().rstrip("%")
                pct_cpu: float | None = None
                try:
                    if pct_raw and pct_raw not in {"-", "NA"}:
                        pct_cpu = float(pct_raw)
                except ValueError:
                    pct_cpu = None
                dur_s = str(row.get("duration") or "").strip() or None
                rt_s = str(row.get("realtime") or "").strip() or None
                rss_s = str(row.get("peak_rss") or "").strip() or None
                vmem_s = str(row.get("peak_vmem") or "").strip() or None
                entries.append(
                    ExecutionTraceEntry(
                        task_id=tid or str(len(entries) + 1),
                        hash=str(row.get("hash") or "").strip(),
                        native_id=str(row.get("native_id") or "").strip() or None,
                        name=name or "unknown",
                        status=str(row.get("status") or "").strip() or "UNKNOWN",
                        exit=str(row.get("exit") or "").strip() or None,
                        submit=str(row.get("submit") or "").strip() or None,
                        duration=dur_s,
                        realtime=rt_s,
                        duration_seconds=_parse_nf_duration_seconds(dur_s),
                        realtime_seconds=_parse_nf_duration_seconds(rt_s),
                        pct_cpu=pct_cpu,
                        peak_rss=rss_s,
                        peak_rss_mb=_parse_nf_memory_mb(rss_s),
                        peak_vmem=vmem_s,
                        peak_vmem_mb=_parse_nf_memory_mb(vmem_s),
                    )
                )
    except (OSError, UnicodeDecodeError, csv.Error):
        return entries
    return entries


def _parse_salmon_and_fastp_stats(
    quant_dirs: dict[str, str],
    fastp_jsons: dict[str, Path],
    sample_conds: dict[str, str],
) -> tuple[list[SalmonSampleMappingStat], dict[str, str]]:
    stats: list[SalmonSampleMappingStat] = []
    tool_versions: dict[str, str] = {}

    for sid, qdir_str in quant_dirs.items():
        qdir = Path(qdir_str)
        meta_path = qdir / "aux_info" / "meta_info.json"
        if not meta_path.is_file():
            meta_path = qdir / "meta_info.json"

        num_processed = 0
        num_mapped = 0
        percent_mapped = 0.0
        num_decoy: int | None = None
        lib_type: str | None = None
        salmon_ver: str | None = None
        gc_bias: bool | None = None
        seq_bias: bool | None = None

        if meta_path.is_file():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8", errors="replace"))
                num_processed = int(meta.get("num_processed") or 0)
                num_mapped = int(meta.get("num_mapped") or 0)
                if meta.get("percent_mapped") is not None:
                    percent_mapped = float(meta["percent_mapped"])
                elif num_processed > 0:
                    percent_mapped = round(100.0 * num_mapped / num_processed, 4)
                if meta.get("num_decoy_fragments") is not None:
                    num_decoy = int(meta["num_decoy_fragments"])
                libs = meta.get("library_types")
                if isinstance(libs, list) and libs:
                    lib_type = str(libs[0])
                if meta.get("salmon_version"):
                    salmon_ver = str(meta["salmon_version"])
                    tool_versions.setdefault("salmon", salmon_ver)
                if "gc_bias_correct" in meta:
                    gc_bias = bool(meta["gc_bias_correct"])
                if "seq_bias_correct" in meta:
                    seq_bias = bool(meta["seq_bias_correct"])
            except (OSError, ValueError, TypeError):
                pass

        if lib_type is None:
            lfc_path = qdir / "lib_format_counts.json"
            if not lfc_path.is_file():
                lfc_path = qdir / "aux_info" / "lib_format_counts.json"
            if lfc_path.is_file():
                try:
                    lfc = json.loads(lfc_path.read_text(encoding="utf-8", errors="replace"))
                    if lfc.get("expected_format"):
                        lib_type = str(lfc["expected_format"])
                except (OSError, ValueError, TypeError):
                    pass

        raw_reads: int | None = None
        trimmed_reads: int | None = None
        percent_trimmed: float | None = None
        fp_path = fastp_jsons.get(sid)
        if fp_path is None:
            for fk, fv in fastp_jsons.items():
                if fk == sid or fk.startswith((f"{sid}.", f"{sid}_")):
                    fp_path = fv
                    break
        if fp_path is not None and fp_path.is_file():
            try:
                fp_json = json.loads(fp_path.read_text(encoding="utf-8", errors="replace"))
                summary = fp_json.get("summary") or {}
                before = (summary.get("before_filtering") or {}).get("total_reads")
                after = (summary.get("after_filtering") or {}).get("total_reads")
                if before is not None and after is not None:
                    raw_reads = int(before)
                    trimmed_reads = int(after)
                    if raw_reads > 0:
                        percent_trimmed = round(
                            100.0 * max(0, raw_reads - trimmed_reads) / raw_reads, 4
                        )
                fv = summary.get("fastp_version") or fp_json.get("fastp_version")
                if fv:
                    tool_versions.setdefault("fastp", str(fv))
            except (OSError, ValueError, TypeError):
                pass

        if meta_path.is_file() or fp_path is not None:
            stats.append(
                SalmonSampleMappingStat(
                    sample_id=sid,
                    condition=sample_conds.get(sid),
                    num_processed=num_processed,
                    num_mapped=num_mapped,
                    percent_mapped=round(percent_mapped, 4),
                    num_decoy_fragments=num_decoy,
                    percent_trimmed=percent_trimmed,
                    raw_reads=raw_reads,
                    trimmed_reads=trimmed_reads,
                    library_type=lib_type,
                    salmon_version=salmon_ver,
                    gc_bias=gc_bias,
                    seq_bias=seq_bias,
                )
            )
    return stats, tool_versions


def _infer_counts_scaling_mode(counts_path: Path, req_cfa: str) -> str:
    name = counts_path.name.lower()
    if "length_scaled" in name or "lengthscaled" in name:
        return "lengthScaledTPM"
    if "counts_scaled" in name or "scaledtpm" in name:
        return "scaledTPM"
    if name in {"salmon.merged.gene_counts.tsv", "merged_counts.csv"}:
        return "counts"
    return req_cfa or "counts"


def import_pipeline_run(req: PipelineRunImportRequest) -> DatasetSummary:
    """
    Ingest completed upstream Nextflow DSL2 (`salmonflow_dsl2`) or `nf-core/rnaseq`
    output directory into SeqAnalyst, capturing counts/TPM/length matrices, Salmon &
    fastp QC metrics, execution trace, MultiQC path, and FASTQ MD5 checksums.
    """
    out_dir = Path(req.output_dir).expanduser().resolve()
    if not out_dir.is_dir():
        raise FileNotFoundError(f"Pipeline output directory not found: {out_dir}")

    cfg = req.pipeline_config
    req_mode = req.mode or (cfg.mode if cfg else None)
    discovered = _discover_pipeline_artifacts(out_dir, req_mode, req.counts_from_abundance)

    inferred_mode: PipelineMode = discovered["mode"]
    merged_counts_path: Path | None = discovered["merged_counts_path"]
    merged_tpm_path: Path | None = discovered["merged_tpm_path"]
    merged_len_path: Path | None = discovered["merged_len_path"]
    quant_dirs: dict[str, str] = discovered["quant_dirs"]
    multiqc_path: Path | None = discovered["multiqc_path"]
    trace_path: Path | None = discovered["trace_path"]
    versions_path: Path | None = discovered["versions_path"]
    samplesheet_path: Path | None = discovered["samplesheet_path"]
    fastp_jsons: dict[str, Path] = discovered["fastp_jsons"]

    gtf_str = req.gtf_path or (cfg.gtf_path if cfg else None)
    gtf_path_obj = Path(gtf_str).expanduser().resolve() if gtf_str else None

    warnings: list[str] = []
    checksums: dict[str, str] = {}

    raw_counts_df: pd.DataFrame | None = None
    abundance_tpm_df: pd.DataFrame | None = None
    avg_length_df: pd.DataFrame | None = None
    tx2gene_cache_hit: bool | None = None
    counts_scaling_mode: str | None = None

    if merged_counts_path is not None:
        counts_df, n_raw, n_after, dup_collapsed, par_y = _read_merged_gene_matrix(
            merged_counts_path, req.strip_ensembl_version
        )
        counts_scaling_mode = _infer_counts_scaling_mode(
            merged_counts_path, req.counts_from_abundance
        )
        checksums["merged_counts"] = sha256_file(merged_counts_path)

        if merged_tpm_path is not None:
            tpm_df, *_ = _read_merged_gene_matrix(merged_tpm_path, req.strip_ensembl_version)
            if all(c in tpm_df.columns for c in counts_df.columns):
                abundance_tpm_df = tpm_df.reindex(
                    index=counts_df.index, columns=counts_df.columns, fill_value=0.0
                )
            checksums["merged_tpm"] = sha256_file(merged_tpm_path)

        if merged_len_path is not None:
            len_df, *_ = _read_merged_gene_matrix(merged_len_path, req.strip_ensembl_version)
            if all(c in len_df.columns for c in counts_df.columns):
                avg_length_df = len_df.reindex(index=counts_df.index, columns=counts_df.columns)
                row_m = avg_length_df.replace(0.0, np.nan).mean(axis=1).fillna(1.0)
                avg_length_df = avg_length_df.apply(lambda col: col.where(col > 0.0, row_m), axis=0)

        # Enrich with raw_counts_df / avg_length_df (and abundance_tpm_df if not already loaded)
        if quant_dirs and gtf_path_obj is not None and gtf_path_obj.is_file():
            try:
                (
                    _sel,
                    txi_raw,
                    txi_tpm,
                    txi_len,
                    _lstpm,
                    cache_hit,
                    *_rest,
                ) = compute_tximport_matrices(
                    quant_dirs=quant_dirs,
                    gtf_path=gtf_path_obj,
                    counts_from_abundance=req.counts_from_abundance,
                    strip_ensembl=req.strip_ensembl_version,
                )
                tx2gene_cache_hit = cache_hit
                checksums["gtf"] = sha256_file(gtf_path_obj)
                if all(c in txi_raw.columns for c in counts_df.columns):
                    raw_counts_df = txi_raw.reindex(
                        index=counts_df.index, columns=counts_df.columns, fill_value=0.0
                    )
                if avg_length_df is None and all(c in txi_len.columns for c in counts_df.columns):
                    avg_length_df = txi_len.reindex(index=counts_df.index, columns=counts_df.columns)
                    row_m = avg_length_df.replace(0.0, np.nan).mean(axis=1).fillna(1.0)
                    avg_length_df = avg_length_df.apply(
                        lambda col: col.where(col > 0.0, row_m), axis=0
                    )
                if abundance_tpm_df is None and all(c in txi_tpm.columns for c in counts_df.columns):
                    abundance_tpm_df = txi_tpm.reindex(
                        index=counts_df.index, columns=counts_df.columns, fill_value=0.0
                    )
            except (FileNotFoundError, OSError, ValueError, KeyError, pd.errors.ParserError) as exc:
                warnings.append(f"Optional quant.sf/GTF enrichment skipped: {exc}")

        source_type: InputSourceType = (
            "nfcore_merged"
            if (inferred_mode == "nfcore_rnaseq" or "salmon.merged" in merged_counts_path.name)
            else "salmonflow_merged"
        )
    elif quant_dirs:
        if gtf_path_obj is None:
            raise ValueError(
                "GTF annotation (`gtf_path`) is required to summarize Salmon quant.sf directories when no merged counts table exists."
            )
        if not gtf_path_obj.is_file():
            raise FileNotFoundError(f"GTF file not found: {gtf_path_obj}")
        (
            counts_df,
            raw_counts_df,
            abundance_tpm_df,
            avg_length_df,
            _lstpm,
            tx2gene_cache_hit,
            n_raw,
            dup_collapsed,
            par_y,
        ) = compute_tximport_matrices(
            quant_dirs=quant_dirs,
            gtf_path=gtf_path_obj,
            counts_from_abundance=req.counts_from_abundance,
            strip_ensembl=req.strip_ensembl_version,
        )
        n_after = len(counts_df)
        checksums["gtf"] = sha256_file(gtf_path_obj)
        counts_scaling_mode = req.counts_from_abundance
        source_type = "quant_sf"
    else:
        raise ValueError(
            f"No merged gene count matrices or Salmon quant.sf directories found in {out_dir}"
        )

    if counts_df.shape[0] == 0 or counts_df.shape[1] == 0:
        raise ValueError(
            f"Imported pipeline count matrix has empty dimensions ({counts_df.shape[0]} genes x {counts_df.shape[1]} samples)."
        )

    sample_ids = [str(c) for c in counts_df.columns]

    # Always inspect samplesheet if present so we harvest FASTQ paths & MD5s
    ss_samples: list[SampleMetadataRow] = []
    ss_fastqs: list[str] = []
    ss_md5s: dict[str, str] = {}
    ss_warnings: list[str] = []
    if samplesheet_path is not None and samplesheet_path.is_file():
        checksums["samplesheet"] = sha256_file(samplesheet_path)
        ss_samples, ss_fastqs, ss_md5s, ss_warnings = _parse_samplesheet_or_metadata(
            samplesheet_path, sample_ids
        )

    if req.sample_metadata:
        by_sid = {s.sample_id: s for s in req.sample_metadata}
        samples = []
        for sid in sample_ids:
            if sid in by_sid:
                samples.append(by_sid[sid])
            else:
                warnings.append(f"Sample {sid!r} missing from sample_metadata; inferred condition.")
                samples.extend(_infer_sample_metadata([sid]))
    elif cfg is not None and cfg.samples:
        by_sid_cfg: dict[str, SampleMetadataRow] = {}
        for fr in cfg.samples:
            if fr.sample_id not in by_sid_cfg:
                by_sid_cfg[fr.sample_id] = SampleMetadataRow(
                    sample_id=fr.sample_id,
                    condition=fr.condition,
                    batch=fr.batch,
                    sex=fr.sex,
                    replicate=None,
                    excluded=False,
                    extra_factors={},
                )
        samples = []
        for sid in sample_ids:
            if sid in by_sid_cfg:
                samples.append(by_sid_cfg[sid])
            else:
                warnings.append(f"Sample {sid!r} missing from pipeline_config.samples; inferred condition.")
                samples.extend(_infer_sample_metadata([sid]))
    elif ss_samples:
        samples = ss_samples
        warnings.extend(ss_warnings)
    else:
        samples = _infer_sample_metadata(sample_ids)
        warnings.append("No samplesheet or metadata found; sample conditions inferred from names.")

    # Resolve FASTQ paths & MD5s
    cfg_fastqs: list[str] = []
    cfg_md5s: dict[str, str] = {}
    if cfg is not None:
        for fr in cfg.samples:
            if fr.fastq_1:
                cfg_fastqs.append(fr.fastq_1)
                if _is_valid_md5(fr.md5_1):
                    cfg_md5s[fr.fastq_1] = fr.md5_1.strip().lower()  # type: ignore[union-attr]
            if fr.fastq_2:
                cfg_fastqs.append(fr.fastq_2)
                if _is_valid_md5(fr.md5_2):
                    cfg_md5s[fr.fastq_2] = fr.md5_2.strip().lower()  # type: ignore[union-attr]

    raw_fastq_paths = list(
        dict.fromkeys(
            p.strip()
            for p in [*req.raw_fastq_paths, *cfg_fastqs, *ss_fastqs]
            if p and str(p).strip()
        )
    )
    fastq_md5s: dict[str, str] = {}
    for src_map in (ss_md5s, cfg_md5s, req.fastq_md5s):
        for k, v in src_map.items():
            if k and v and str(v).strip():
                fastq_md5s[str(k).strip()] = str(v).strip().lower()

    # Build unambiguous basename -> md5 lookup to avoid re-hashing
    basename_counts: dict[str, int] = {}
    basename_md5s: dict[str, str] = {}
    for k, v in fastq_md5s.items():
        if _is_valid_md5(v):
            bname = Path(k).name
            basename_counts[bname] = basename_counts.get(bname, 0) + 1
            basename_md5s[bname] = v

    for fp in raw_fastq_paths:
        p = Path(fp).expanduser()
        existing = fastq_md5s.get(fp) or fastq_md5s.get(str(p))
        if not _is_valid_md5(existing) and basename_counts.get(p.name) == 1:
            existing = basename_md5s[p.name]
            fastq_md5s[fp] = existing
        if not _is_valid_md5(existing):
            cand = p if p.is_file() else (out_dir / fp)
            if cand.is_file():
                fastq_md5s[fp] = _md5_file_chunked(cand)

    # Parse execution trace, software versions, Salmon meta_info.json & fastp JSONs
    trace_entries = _parse_execution_trace(trace_path)
    if trace_path is not None and trace_path.is_file():
        checksums["execution_trace"] = sha256_file(trace_path)
        failed_tasks = [t.name for t in trace_entries if t.status.upper() in {"FAILED", "ABORTED"}]
        if failed_tasks:
            warnings.append(
                f"Execution trace reports {len(failed_tasks)} non-zero/failed task(s): {', '.join(failed_tasks[:3])}."
            )

    tool_versions = _parse_software_versions_yml(versions_path)
    sample_cond_map = {s.sample_id: s.condition for s in samples}
    mapping_stats, parsed_tool_vers = _parse_salmon_and_fastp_stats(
        quant_dirs=quant_dirs,
        fastp_jsons=fastp_jsons,
        sample_conds=sample_cond_map,
    )
    for k, v in parsed_tool_vers.items():
        tool_versions.setdefault(k, v)

    upstream_prov = UpstreamPipelineProvenance(
        mode=inferred_mode,
        profile=cfg.profile if cfg else "docker",
        tool_versions=tool_versions,
        salmon_params=cfg.salmon if cfg else None,
        nfcore_params=cfg.nfcore if cfg else None,
        reference_fasta=cfg.fasta_path if cfg else None,
        reference_gtf=str(gtf_path_obj) if gtf_path_obj else None,
        salmon_index=cfg.salmon_index_dir if cfg else None,
        mapping_stats=mapping_stats,
        fastq_md5s=fastq_md5s,
        multiqc_report_path=str(multiqc_path) if multiqc_path else None,
        execution_trace_path=str(trace_path) if trace_path else None,
        launch_command=None,
        r_bridge_used=False,
        r_bridge_mode=None,
    )

    ds_name = (
        cfg.project_name.strip()
        if cfg and cfg.project_name.strip()
        else f"{'nf-core/rnaseq' if inferred_mode == 'nfcore_rnaseq' else 'SalmonFlow-DSL2'} ({len(sample_ids)} samples)"
    )

    ds = StoredDataset(
        dataset_id=REGISTRY.new_id("ds"),
        name=ds_name,
        source_type=source_type,
        species=req.species,
        samples=samples,
        counts_df=counts_df,
        abundance_tpm_df=abundance_tpm_df,
        avg_length_df=avg_length_df,
        raw_counts_df=raw_counts_df,
        counts_scaling_mode=counts_scaling_mode,
        quant_dirs=quant_dirs or None,
        gtf_path=str(gtf_path_obj) if gtf_path_obj else None,
        n_genes_raw=n_raw,
        n_genes_after_hygiene=n_after,
        duplicates_collapsed=dup_collapsed,
        par_y_genes_preserved=par_y,
        tx2gene_cache_hit=tx2gene_cache_hit,
        available_contrasts=_build_available_contrasts(samples),
        warnings=warnings,
        input_checksums_sha256=checksums,
        upstream_pipeline=upstream_prov,
        raw_fastq_paths=raw_fastq_paths,
        fastq_md5s=fastq_md5s,
        salmon_mapping_stats=mapping_stats,
        upstream_pipeline_config=cfg,
    )
    REGISTRY.put_dataset(ds)
    return _build_dataset_summary(ds)
