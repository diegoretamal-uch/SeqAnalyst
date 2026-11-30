"""
PyDESeq2 Differential Expression Engine (Global & Pairwise fit modes),
Clustered DEG Heatmap builder (R scale() ddof=1 parity), and Single/Multi-Gene
Beeswarm expression query engine.
"""

from __future__ import annotations

import math
import re
import warnings

import numpy as np
import pandas as pd
import statsmodels.api as sm
from pydeseq2.dds import DeseqDataSet
from pydeseq2.ds import DeseqStats
from scipy.cluster.hierarchy import leaves_list, linkage
from scipy.spatial.distance import pdist
from scipy.stats import f as f_dist
from scipy.stats import norm

from seqanalyst_engine.exploratory import compute_deseq2_size_factors
from seqanalyst_engine.health_qc import evaluate_design_guardrails
from seqanalyst_engine.io_parsers import verify_contrast_orientation
from seqanalyst_engine.r_bridge import run_r_deseq2
from seqanalyst_engine.resources import lookup_gene_annotation
from seqanalyst_engine.schemas import (
    ContrastSpec,
    CooksSampleBox,
    DegHeatmapRequest,
    DegHeatmapResult,
    DeseqDiagnosticsRequest,
    DeseqDiagnosticsResult,
    DeseqGeneRow,
    DeseqRequest,
    DeseqResult,
    DispersionMeanPoint,
    FitModeSummary,
    GeneDirection,
    GeneExpressionRequest,
    GeneExpressionResult,
    GeneGroupSummary,
    GenePairwiseStat,
    GeneSampleValue,
    InsightCard,
    LooFragileGeneRow,
    PvalueHistogramBin,
    SampleMetadataRow,
    SingleGeneExpression,
)
from seqanalyst_engine.state import REGISTRY, StoredDataset, StoredDeseqAnalysis


def _safe_float(val: object, default: float = 0.0) -> float:
    try:
        f = float(val)  # type: ignore[arg-type]
        return f if math.isfinite(f) else default
    except (ValueError, TypeError):
        return default


def _parse_formula_terms(formula: str) -> list[str]:
    cleaned = formula.strip().removeprefix("~")
    parts = [p.strip() for p in cleaned.split("+") if p.strip()]
    terms: list[str] = []
    for p in parts:
        # Handle interaction terms like `batch:condition` or `batch*condition`
        sub = re.split(r"[:*]", p)
        for s in sub:
            s_clean = s.strip()
            if s_clean and s_clean not in terms:
                terms.append(s_clean)
    return terms or ["condition"]


def _build_metadata_frame(
    samples: list[SampleMetadataRow],
    formula_terms: list[str],
    contrast_factor: str,
    control_level: str,
    treatment_level: str,
) -> tuple[pd.DataFrame, str, list[str]]:
    """
    Build clean pandas DataFrame for PyDESeq2, sanitizing non-varying terms
    (e.g. in Pairwise mode when a batch/sex factor has <2 levels) and ensuring
    `control_level` is the categorical reference level.
    """
    rows: list[dict[str, str]] = []
    for s in samples:
        d: dict[str, str] = {
            "condition": s.condition,
            "batch": s.batch or "B1",
            "sex": s.sex or "Unknown",
        }
        for k, v in s.extra_factors.items():
            d[k] = v
        rows.append(d)

    meta = pd.DataFrame(rows, index=[s.sample_id for s in samples])
    warnings_list: list[str] = []

    kept_terms: list[str] = []
    for term in formula_terms:
        if term not in meta.columns:
            warnings_list.append(f"Factor {term!r} not in metadata; omitted from design.")
            continue
        if meta[term].nunique() < 2:
            if term != contrast_factor:
                warnings_list.append(
                    f"Factor {term!r} has <2 levels in included samples; omitted from design."
                )
            continue
        kept_terms.append(term)

    if contrast_factor not in kept_terms:
        kept_terms.append(contrast_factor)

    # Order contrast factor categories so `control_level` is the reference level
    levels = list(dict.fromkeys(meta[contrast_factor].tolist()))
    ordered_levels = [control_level] + [
        lv for lv in ([treatment_level] + levels) if lv != control_level and lv in levels
    ]
    # Remove duplicates while preserving order
    ordered_levels = list(dict.fromkeys(ordered_levels))
    meta[contrast_factor] = pd.Categorical(meta[contrast_factor], categories=ordered_levels)

    design_str = "~ " + " + ".join(kept_terms)
    return meta, design_str, warnings_list


def _pvalue_stars(padj: float | None) -> str:
    if padj is None or not math.isfinite(padj):
        return "ns"
    if padj < 0.001:
        return "***"
    if padj < 0.01:
        return "**"
    if padj < 0.05:
        return "*"
    return "ns"


def run_deseq(req: DeseqRequest) -> DeseqResult:
    ds = REGISTRY.get_dataset(req.dataset_id)

    # Branch A: External DE dataset (Entry Point C)
    # Here `flip_contrast=True` fixes an inverted log2FC sign in the imported table
    # while preserving the user's stated `treatment vs. control` orientation.
    if (ds.counts_df is None or ds.counts_df.empty) and ds.external_de_df is not None:
        eff_treat = req.contrast.treatment
        eff_ctrl = req.contrast.control
        eff_contrast = req.contrast
        orientation_label = f"Positive log2FC / NES = higher in {eff_treat} than in {eff_ctrl}"
        ext = ds.external_de_df.copy()
        sign = -1.0 if req.flip_contrast else 1.0
        ext["log2FoldChange"] = pd.to_numeric(ext["log2FoldChange"], errors="coerce").fillna(0.0) * sign
        if "log2FoldChange_shrunk" in ext.columns:
            ext["log2FoldChange_shrunk"] = (
                pd.to_numeric(ext["log2FoldChange_shrunk"], errors="coerce") * sign
            )
        ext["stat"] = pd.to_numeric(ext["stat"], errors="coerce").fillna(0.0) * sign

        verification = verify_contrast_orientation(
            de_df=ext,
            expr_df=ds.external_norm_df,
            samples=ds.samples,
            treatment_label=eff_treat,
            control_label=eff_ctrl,
        )

        rows: list[DeseqGeneRow] = []
        n_up = n_down = n_ns = 0
        for _, r in ext.iterrows():
            gid = str(r["gene_id"])
            ann = lookup_gene_annotation(gid, ds.species)
            sym = str(r["symbol"]) if str(r.get("symbol", gid)) != gid else (ann.symbol if ann else gid)
            lfc = _safe_float(r["log2FoldChange"])
            padj = _safe_float(r["padj"], 1.0)
            pval = _safe_float(r["pvalue"], 1.0)
            shrunk = (
                None
                if "log2FoldChange_shrunk" not in r or pd.isna(r["log2FoldChange_shrunk"])
                else _safe_float(r["log2FoldChange_shrunk"])
            )
            direction: GeneDirection = "NS"
            if padj < req.alpha and abs(lfc) >= req.display_lfc_cutoff:
                direction = "Up" if lfc > 0 else "Down"
            if direction == "Up":
                n_up += 1
            elif direction == "Down":
                n_down += 1
            else:
                n_ns += 1
            pi = abs(lfc) * (-math.log10(max(padj, 1e-300)))
            rows.append(
                DeseqGeneRow(
                    gene_id=gid,
                    symbol=sym,
                    biotype=ann.biotype if ann else None,
                    description=ann.description if ann else None,
                    baseMean=_safe_float(r["baseMean"]),
                    log2FoldChange=lfc,
                    log2FoldChange_shrunk=shrunk,
                    lfcSE=_safe_float(r["lfcSE"], 0.25),
                    stat=_safe_float(r["stat"]),
                    pvalue=pval,
                    padj=padj,
                    pi_score=float(pi),
                    direction=direction,
                )
            )

        rows.sort(key=lambda x: (x.padj, -abs(x.log2FoldChange)))
        analysis_id = REGISTRY.new_id("de")
        res = DeseqResult(
            analysis_id=analysis_id,
            dataset_id=req.dataset_id,
            contrast=eff_contrast,
            fit_summary=FitModeSummary(
                fit_mode=req.fit_mode,
                design_formula="External DE Table",
                samples_included=[s.sample_id for s in ds.samples],
                samples_excluded=req.excluded_samples,
                n_samples_total=len(ds.samples),
                n_treatment=sum(1 for s in ds.samples if s.condition == eff_treat),
                n_control=sum(1 for s in ds.samples if s.condition == eff_ctrl),
                n_genes_tested=len(rows),
                n_genes_filtered_low_count=0,
                n_genes_filtered_independent=0,
                lfc_threshold=req.lfc_threshold,
                independent_filtering=req.independent_filtering,
                shrinkage_method="external",
                contrast_orientation_label=orientation_label,
            ),
            alpha=req.alpha,
            display_lfc_cutoff=req.display_lfc_cutoff,
            n_up=n_up,
            n_down=n_down,
            n_ns=n_ns,
            rows=rows,
            contrast_verification=verification,
            insight_cards=[
                InsightCard(
                    id="de_summary",
                    severity="warning" if verification.is_flipped else "success",
                    title=f"{eff_contrast.name}: {n_up} Up, {n_down} Down",
                    message=verification.message,
                    action_label="Run GSEA",
                    action_target="gsea",
                )
            ],
        )
        REGISTRY.put_deseq(
            StoredDeseqAnalysis(
                result=res,
                request_snapshot=req.model_dump(),
                norm_counts_df=ds.external_norm_df,
                vst_df=ds.external_norm_df,
            )
        )
        return res

    # Branch B: Full PyDESeq2 on count matrix
    if req.flip_contrast:
        eff_treat = req.contrast.control
        eff_ctrl = req.contrast.treatment
        eff_contrast = ContrastSpec(
            id=f"{eff_treat}_vs_{eff_ctrl}",
            name=f"{eff_treat} vs. {eff_ctrl}",
            factor=req.contrast.factor,
            treatment=eff_treat,
            control=eff_ctrl,
        )
    else:
        eff_treat = req.contrast.treatment
        eff_ctrl = req.contrast.control
        eff_contrast = req.contrast
    orientation_label = f"Positive log2FC / NES = higher in {eff_treat} than in {eff_ctrl}"

    if ds.counts_df is None or ds.counts_df.empty:
        raise ValueError("Dataset contains no count matrix for PyDESeq2.")

    source_samples = req.sample_metadata_overrides if req.sample_metadata_overrides is not None else ds.samples
    excl_set = set(req.excluded_samples)
    active_all = [s for s in source_samples if (s.sample_id not in excl_set and not s.excluded)]

    def _factor_val(s: SampleMetadataRow, fac: str) -> str:
        if fac == "condition":
            return s.condition
        if fac == "batch":
            return s.batch or ""
        if fac == "sex":
            return s.sex or ""
        return s.extra_factors.get(fac, "")

    if req.fit_mode == "pairwise":
        included_samples = [
            s
            for s in active_all
            if _factor_val(s, eff_contrast.factor) in {eff_treat, eff_ctrl}
        ]
    else:
        included_samples = active_all

    included_ids = [s.sample_id for s in included_samples]
    excluded_ids = [s.sample_id for s in source_samples if s.sample_id not in set(included_ids)]

    n_treat = sum(1 for s in included_samples if _factor_val(s, eff_contrast.factor) == eff_treat)
    n_ctrl = sum(1 for s in included_samples if _factor_val(s, eff_contrast.factor) == eff_ctrl)
    if n_treat < 2 or n_ctrl < 2:
        raise ValueError(
            f"Need >= 2 replicates per contrasted group ({eff_treat}={n_treat}, {eff_ctrl}={n_ctrl})."
        )

    raw_counts = ds.counts_df[included_ids].copy()
    n_genes_before = len(raw_counts)
    keep_mask = (raw_counts >= req.min_count).sum(axis=1) >= min(req.min_samples, len(included_ids))
    filtered_counts = raw_counts.loc[keep_mask].copy()
    n_filtered_low = int(n_genes_before - len(filtered_counts))
    if len(filtered_counts) < 2:
        raise ValueError("Too few genes pass low-count filter for DESeq2.")

    counts_int = np.rint(filtered_counts.clip(lower=0)).astype(int)
    formula_terms = _parse_formula_terms(req.design_formula)
    meta_df, clean_design, design_warnings = _build_metadata_frame(
        samples=included_samples,
        formula_terms=formula_terms,
        contrast_factor=eff_contrast.factor,
        control_level=eff_ctrl,
        treatment_level=eff_treat,
    )

    if req.engine == "bioconductor_r":
        txi_raw: pd.DataFrame | None = None
        txi_abun: pd.DataFrame | None = None
        txi_len: pd.DataFrame | None = None
        cfa = "no"
        if (
            ds.avg_length_df is not None
            and not ds.avg_length_df.empty
            and all(sid in ds.avg_length_df.columns for sid in included_ids)
        ):
            txi_len = ds.avg_length_df.reindex(
                index=filtered_counts.index, columns=included_ids
            )
            if (
                ds.raw_counts_df is not None
                and not ds.raw_counts_df.empty
                and all(sid in ds.raw_counts_df.columns for sid in included_ids)
            ):
                txi_raw = ds.raw_counts_df.reindex(
                    index=filtered_counts.index, columns=included_ids
                ).fillna(0.0)
                cfa = "no"
            else:
                txi_raw = filtered_counts
                if ds.counts_scaling_mode in ("lengthScaledTPM", "scaledTPM"):
                    cfa = ds.counts_scaling_mode
                elif ds.counts_scaling_mode == "counts":
                    cfa = "no"
                elif ds.source_type in ("quant_sf", "nfcore_merged", "salmonflow_merged"):
                    cfa = "lengthScaledTPM"
                else:
                    cfa = "no"
            if (
                ds.abundance_tpm_df is not None
                and not ds.abundance_tpm_df.empty
                and all(sid in ds.abundance_tpm_df.columns for sid in included_ids)
            ):
                txi_abun = ds.abundance_tpm_df.reindex(
                    index=filtered_counts.index, columns=included_ids
                ).fillna(0.0)
            else:
                txi_abun = txi_raw

        r_out = run_r_deseq2(
            counts_df=counts_int,
            meta_df=meta_df,
            design_formula=clean_design,
            contrast_factor=eff_contrast.factor,
            treatment_level=eff_treat,
            control_level=eff_ctrl,
            alpha=req.alpha,
            lfc_threshold=req.lfc_threshold,
            independent_filtering=req.independent_filtering,
            cooks_filter=req.cooks_filter,
            compute_shrinkage=req.compute_shrinkage,
            txi_raw_counts_df=txi_raw,
            txi_abundance_df=txi_abun,
            txi_length_df=txi_len,
            counts_from_abundance=cfa,
            r_runtime=req.r_runtime,
            r_docker_image=req.r_docker_image,
        )
        return _finalize_deseq_result(
            ds=ds,
            req=req,
            eff_contrast=eff_contrast,
            eff_treat=eff_treat,
            eff_ctrl=eff_ctrl,
            orientation_label=orientation_label,
            included_ids=included_ids,
            excluded_ids=excluded_ids,
            n_treat=n_treat,
            n_ctrl=n_ctrl,
            n_filtered_low=n_filtered_low,
            clean_design=clean_design,
            design_warnings=design_warnings,
            included_samples=included_samples,
            raw_res_df=r_out.results_df,
            shrunk_series=r_out.shrunk_series,
            shrink_method=r_out.shrinkage_method,
            norm_counts_df=r_out.norm_counts_df,
            vst_df=r_out.vst_df,
            cooks_df=r_out.cooks_df,
            cooks_max_arr=r_out.cooks_max_arr,
            dispersion_df=r_out.dispersion_df,
            design_mat_df=r_out.design_matrix_df,
            size_factors_series=r_out.size_factors,
            counts_int=counts_int,
            meta_df=meta_df,
            extra_snapshot={
                "r_bridge_used": True,
                "r_bridge_mode": r_out.runtime_mode,
                "r_version": r_out.r_version,
                "r_software_versions": r_out.r_software_versions,
            },
        )

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        dds = DeseqDataSet(
            counts=counts_int.T,
            metadata=meta_df,
            design=clean_design,
            quiet=True,
        )
        dds.deseq2()
        try:
            dds.vst(use_design=False)
            vst_df = pd.DataFrame(
                dds.layers["vst_counts"].T,
                index=filtered_counts.index,
                columns=included_ids,
            )
        except (ValueError, RuntimeError, np.linalg.LinAlgError):
            norm_tmp = pd.DataFrame(
                dds.layers["normed_counts"].T,
                index=filtered_counts.index,
                columns=included_ids,
            )
            vst_df = np.log2(norm_tmp + 1.0)

        stat_kwargs: dict = {
            "dds": dds,
            "contrast": [eff_contrast.factor, eff_treat, eff_ctrl],
            "alpha": req.alpha,
            "cooks_filter": req.cooks_filter,
            "independent_filter": req.independent_filtering,
            "quiet": True,
        }
        if req.lfc_threshold > 0.0:
            stat_kwargs["lfc_null"] = req.lfc_threshold
            stat_kwargs["alt_hypothesis"] = "greaterAbs"

        stat_res = DeseqStats(**stat_kwargs)
        stat_res.summary()
        raw_res_df = stat_res.results_df.copy()

        shrunk_series: pd.Series | None = None
        shrink_method = "none"
        if req.compute_shrinkage:
            target_coeff = f"{eff_contrast.factor}[T.{eff_treat}]"
            lfc_cols = list(dds.varm["LFC"].columns) if "LFC" in dds.varm else []
            # Handle patsy-style naming or exact match
            matched_coeff = None
            if target_coeff in lfc_cols:
                matched_coeff = target_coeff
            else:
                for c in lfc_cols:
                    if eff_contrast.factor in c and eff_treat in c:
                        matched_coeff = c
                        break
            if matched_coeff is not None:
                try:
                    stat_res.lfc_shrink(coeff=matched_coeff)
                    shrunk_series = stat_res.results_df["log2FoldChange"].copy()
                    shrink_method = "apeglm/MAP (pydeseq2)"
                except (ValueError, RuntimeError, KeyError, np.linalg.LinAlgError):
                    shrunk_series = None
                    shrink_method = "none (shrinkage fallback)"

    norm_counts_df = pd.DataFrame(
        dds.layers["normed_counts"].T,
        index=filtered_counts.index,
        columns=included_ids,
    )

    cooks_layer = dds.layers.get("cooks")
    cooks_df: pd.DataFrame | None = None
    if cooks_layer is not None:
        cooks_df = pd.DataFrame(
            np.asarray(cooks_layer, dtype=np.float64).T,
            index=filtered_counts.index,
            columns=included_ids,
        )
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            cooks_max_arr = np.nanmax(cooks_layer, axis=0)
    else:
        cooks_max_arr = np.full(len(filtered_counts), np.nan)

    dispersions_arr = (
        dds.var["dispersions"].values if "dispersions" in dds.var else np.full(len(filtered_counts), np.nan)
    )
    disp_raw_arr = (
        dds.var["genewise_dispersions"].values
        if "genewise_dispersions" in dds.var
        else dispersions_arr
    )
    disp_fit_arr = (
        dds.var["fitted_dispersions"].values
        if "fitted_dispersions" in dds.var
        else dispersions_arr
    )
    dispersion_df = pd.DataFrame(
        {
            "baseMean": raw_res_df["baseMean"].values,
            "raw": np.asarray(disp_raw_arr, dtype=np.float64),
            "fitted": np.asarray(disp_fit_arr, dtype=np.float64),
            "map": np.asarray(dispersions_arr, dtype=np.float64),
        },
        index=filtered_counts.index,
    )

    raw_design_mat = dds.obsm.get("design_matrix")
    design_mat_df: pd.DataFrame | None = None
    if raw_design_mat is not None:
        if isinstance(raw_design_mat, pd.DataFrame):
            design_mat_df = raw_design_mat.copy()
        else:
            design_mat_df = pd.DataFrame(
                np.asarray(raw_design_mat, dtype=np.float64),
                index=included_ids,
            )

    size_factors_series = (
        pd.Series(dds.obs["size_factors"].values, index=included_ids, dtype=float)
        if "size_factors" in dds.obs
        else pd.Series(1.0, index=included_ids, dtype=float)
    )

    return _finalize_deseq_result(
        ds=ds,
        req=req,
        eff_contrast=eff_contrast,
        eff_treat=eff_treat,
        eff_ctrl=eff_ctrl,
        orientation_label=orientation_label,
        included_ids=included_ids,
        excluded_ids=excluded_ids,
        n_treat=n_treat,
        n_ctrl=n_ctrl,
        n_filtered_low=n_filtered_low,
        clean_design=clean_design,
        design_warnings=design_warnings,
        included_samples=included_samples,
        raw_res_df=raw_res_df,
        shrunk_series=shrunk_series,
        shrink_method=shrink_method,
        norm_counts_df=norm_counts_df,
        vst_df=vst_df,
        cooks_df=cooks_df,
        cooks_max_arr=cooks_max_arr,
        dispersion_df=dispersion_df,
        design_mat_df=design_mat_df,
        size_factors_series=size_factors_series,
        counts_int=counts_int,
        meta_df=meta_df,
        extra_snapshot={"r_bridge_used": False},
    )


def _finalize_deseq_result(
    *,
    ds: StoredDataset,
    req: DeseqRequest,
    eff_contrast: ContrastSpec,
    eff_treat: str,
    eff_ctrl: str,
    orientation_label: str,
    included_ids: list[str],
    excluded_ids: list[str],
    n_treat: int,
    n_ctrl: int,
    n_filtered_low: int,
    clean_design: str,
    design_warnings: list[str],
    included_samples: list[SampleMetadataRow],
    raw_res_df: pd.DataFrame,
    shrunk_series: pd.Series | None,
    shrink_method: str,
    norm_counts_df: pd.DataFrame,
    vst_df: pd.DataFrame,
    cooks_df: pd.DataFrame | None,
    cooks_max_arr: np.ndarray,
    dispersion_df: pd.DataFrame,
    design_mat_df: pd.DataFrame | None,
    size_factors_series: pd.Series,
    counts_int: pd.DataFrame,
    meta_df: pd.DataFrame,
    extra_snapshot: dict | None = None,
) -> DeseqResult:
    dispersions_arr = (
        dispersion_df["map"].values
        if "map" in dispersion_df.columns
        else np.full(len(raw_res_df), np.nan)
    )
    # Count genes filtered by independent filtering (valid pvalue, NaN padj)
    n_filtered_indep = int(
        (raw_res_df["pvalue"].notna() & raw_res_df["padj"].isna()).sum()
    )

    rows = []
    n_up = n_down = n_ns = 0
    for idx_i, gid in enumerate(raw_res_df.index.astype(str)):
        r = raw_res_df.iloc[idx_i]
        ann = lookup_gene_annotation(gid, ds.species)
        sym = ann.symbol if ann else gid
        base_mean = _safe_float(r["baseMean"])
        lfc_raw = _safe_float(r["log2FoldChange"])
        lfc_se = _safe_float(r["lfcSE"])
        stat_val = _safe_float(r["stat"])
        pval = _safe_float(r["pvalue"], 1.0)
        padj = _safe_float(r["padj"], 1.0)

        lfc_shrunk: float | None = None
        if shrunk_series is not None:
            sv = shrunk_series.iloc[idx_i]
            if pd.notna(sv) and math.isfinite(float(sv)):
                lfc_shrunk = float(sv)

        cooks_v = cooks_max_arr[idx_i]
        cooks_clean = float(cooks_v) if np.isfinite(cooks_v) else None
        disp_v = dispersions_arr[idx_i]
        disp_clean = float(disp_v) if np.isfinite(disp_v) else None

        direction: GeneDirection = "NS"
        if padj < req.alpha and abs(lfc_raw) >= req.display_lfc_cutoff:
            direction = "Up" if lfc_raw > 0 else "Down"
        if direction == "Up":
            n_up += 1
        elif direction == "Down":
            n_down += 1
        else:
            n_ns += 1

        pi = abs(lfc_raw) * (-math.log10(max(padj, 1e-300)))
        rows.append(
            DeseqGeneRow(
                gene_id=gid,
                symbol=sym,
                biotype=ann.biotype if ann else None,
                description=ann.description if ann else None,
                baseMean=base_mean,
                log2FoldChange=lfc_raw,
                log2FoldChange_shrunk=lfc_shrunk,
                lfcSE=lfc_se,
                stat=stat_val,
                pvalue=pval,
                padj=padj,
                cooks_max=cooks_clean,
                dispersion=disp_clean,
                pi_score=float(pi),
                direction=direction,
            )
        )

    rows.sort(key=lambda x: (x.padj, -abs(x.log2FoldChange)))

    # Deterministic insights
    insights: list[InsightCard] = [
        InsightCard(
            id="deseq_summary",
            severity="success",
            title=f"{eff_contrast.name} ({req.fit_mode.title()} Fit): {n_up} Up, {n_down} Down",
            message=(
                f"Tested {len(rows)} genes across {len(included_ids)} samples "
                f"({n_treat} {eff_treat} vs. {n_ctrl} {eff_ctrl}) using `{clean_design}`. "
                f"Found {n_up} up-regulated and {n_down} down-regulated DEGs "
                f"(FDR < {req.alpha}, |log2FC| >= {req.display_lfc_cutoff})."
            ),
            action_label="Run Preranked GSEA",
            action_target="gsea",
        )
    ]

    if "batch" not in clean_design and any(s.batch for s in included_samples) and len({s.batch for s in included_samples}) >= 2:
        insights.append(
            InsightCard(
                id="suggest_batch_formula",
                severity="warning",
                title="Batch Factor Not Included in Design",
                message=(
                    "Samples have multiple batches but `batch` is not in the active design formula. "
                    "Adding `+ batch` controls batch variation and improves power."
                ),
                action_label="Use ~ batch + condition",
                action_target="deseq_add_batch",
                action_payload={"action": "add_batch_to_formula"},
            )
        )

    # Flag high-Cook's outlier DEGs if any
    high_cooks = [x for x in rows if x.direction != "NS" and (x.cooks_max or 0.0) > 5.0]
    if high_cooks:
        top_out = max(high_cooks, key=lambda x: x.cooks_max or 0.0)
        insights.append(
            InsightCard(
                id="cooks_outlier_flag",
                severity="warning",
                title=f"High Cook's Outlier Detected ({top_out.symbol})",
                message=(
                    f"{len(high_cooks)} DEG(s) show elevated Cook's distance (max {top_out.cooks_max:.1f} "
                    f"for {top_out.symbol}), suggesting single-replicate leverage."
                ),
                action_label="Inspect Gene Beeswarm",
                action_target=f"beeswarm:{top_out.gene_id}",
            )
        )

    if design_warnings:
        insights.append(
            InsightCard(
                id="design_sanitized",
                severity="info",
                title="Design Formula Adapted",
                message=" ".join(design_warnings),
            )
        )

    guardrails = evaluate_design_guardrails(
        included_samples, clean_design, contrast_factor=eff_contrast.factor
    )

    analysis_id = REGISTRY.new_id("de")
    result = DeseqResult(
        analysis_id=analysis_id,
        dataset_id=req.dataset_id,
        contrast=eff_contrast,
        fit_summary=FitModeSummary(
            fit_mode=req.fit_mode,
            design_formula=clean_design,
            samples_included=included_ids,
            samples_excluded=excluded_ids,
            n_samples_total=len(included_ids),
            n_treatment=n_treat,
            n_control=n_ctrl,
            n_genes_tested=len(rows),
            n_genes_filtered_low_count=n_filtered_low,
            n_genes_filtered_independent=n_filtered_indep,
            lfc_threshold=req.lfc_threshold,
            independent_filtering=req.independent_filtering,
            shrinkage_method=shrink_method,
            contrast_orientation_label=orientation_label,
        ),
        alpha=req.alpha,
        display_lfc_cutoff=req.display_lfc_cutoff,
        n_up=n_up,
        n_down=n_down,
        n_ns=n_ns,
        rows=rows,
        contrast_verification=None,
        insight_cards=insights,
        design_guardrails=guardrails,
    )

    snapshot = req.model_dump()
    if extra_snapshot:
        snapshot.update(extra_snapshot)

    REGISTRY.put_deseq(
        StoredDeseqAnalysis(
            result=result,
            request_snapshot=snapshot,
            norm_counts_df=norm_counts_df,
            vst_df=vst_df,
            cooks_df=cooks_df,
            dispersion_df=dispersion_df,
            included_counts_df=counts_int,
            meta_df=meta_df,
            clean_design=clean_design,
            contrast_args=(eff_contrast.factor, eff_treat, eff_ctrl),
            size_factors=size_factors_series,
            design_matrix=design_mat_df,
        )
    )
    ds.default_analysis_id = analysis_id
    if req.compute_diagnostics:
        diag = run_deseq_diagnostics(
            DeseqDiagnosticsRequest(dataset_id=req.dataset_id, analysis_id=analysis_id)
        )
        result.diagnostics = diag
    return result


def run_deg_heatmap(req: DegHeatmapRequest) -> DegHeatmapResult:
    ds = REGISTRY.get_dataset(req.dataset_id)
    excl = set(req.excluded_samples)
    active_samples = [s for s in ds.samples if s.sample_id not in excl and not s.excluded]

    # Locate expression matrix (prefer VST from DESeq2, else exploratory VST, else log2(norm+1), else external)
    expr_df: pd.DataFrame | None = None
    de_rows: list[DeseqGeneRow] = []

    if req.analysis_id:
        de_stored = REGISTRY.get_deseq(req.analysis_id)
        de_rows = de_stored.result.rows
        expr_df = de_stored.vst_df if de_stored.vst_df is not None else de_stored.norm_counts_df
    elif ds.default_analysis_id and ds.default_analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(ds.default_analysis_id)
        de_rows = de_stored.result.rows
        expr_df = de_stored.vst_df if de_stored.vst_df is not None else de_stored.norm_counts_df

    if expr_df is None or expr_df.empty:
        exp = REGISTRY.get_exploratory(req.dataset_id)
        if exp is not None and not exp.vst_df.empty:
            expr_df = exp.vst_df
        elif ds.external_norm_df is not None and not ds.external_norm_df.empty:
            expr_df = ds.external_norm_df
        elif ds.counts_df is not None and not ds.counts_df.empty:
            sids = [s.sample_id for s in active_samples if s.sample_id in ds.counts_df.columns]
            sub = ds.counts_df[sids]
            sf = compute_deseq2_size_factors(sub)
            expr_df = np.log2(sub.divide(sf, axis=1) + 1.0)

    if expr_df is None or expr_df.empty:
        raise ValueError("No sample expression matrix available to build DEG heatmap.")

    sample_ids = [s.sample_id for s in active_samples if s.sample_id in expr_df.columns]
    if not sample_ids:
        sample_ids = list(expr_df.columns)
        active_samples = [
            SampleMetadataRow(sample_id=sid, condition=sid) for sid in sample_ids
        ]

    # Select target genes
    chosen_ids: list[str] = []
    sym_map: dict[str, str] = {r.gene_id: r.symbol for r in de_rows}

    if req.custom_genes:
        wanted_upper = {g.strip().upper() for g in req.custom_genes if g.strip()}
        for r in de_rows:
            if (r.gene_id.upper() in wanted_upper or r.symbol.upper() in wanted_upper) and r.gene_id in expr_df.index:
                chosen_ids.append(r.gene_id)
        if not chosen_ids:
            for gid in expr_df.index.astype(str):
                ann = lookup_gene_annotation(gid, ds.species)
                sym = ann.symbol if ann else gid
                if gid.upper() in wanted_upper or sym.upper() in wanted_upper:
                    chosen_ids.append(gid)
                    sym_map[gid] = sym
    elif de_rows:
        sig = []
        for r in de_rows:
            if r.gene_id not in expr_df.index:
                continue
            lfc = (
                r.log2FoldChange_shrunk
                if (req.use_shrunk_lfc and r.log2FoldChange_shrunk is not None)
                else r.log2FoldChange
            )
            if r.padj <= req.padj_cutoff and abs(lfc) >= req.lfc_cutoff:
                sig.append((r, abs(lfc)))
        pool = sig if sig else [(r, abs(r.log2FoldChange)) for r in de_rows if r.gene_id in expr_df.index]
        if req.rank_by == "padj":
            pool.sort(key=lambda item: (item[0].padj, -item[1]))
        elif req.rank_by == "abs_lfc":
            pool.sort(key=lambda item: (-item[1], item[0].padj))
        else:
            pool.sort(key=lambda item: (-item[0].pi_score, item[0].padj))
        chosen_ids = [item[0].gene_id for item in pool[: req.top_n]]
    else:
        variances = expr_df[sample_ids].var(axis=1, ddof=1).fillna(0.0)
        chosen_ids = variances.nlargest(min(req.top_n, len(expr_df))).index.astype(str).tolist()

    chosen_ids = list(dict.fromkeys(chosen_ids))
    if len(chosen_ids) < 2:
        # Fallback to top variable genes if < 2 genes matched
        variances = expr_df[sample_ids].var(axis=1, ddof=1).fillna(0.0)
        chosen_ids = variances.nlargest(min(max(2, req.top_n), len(expr_df))).index.astype(str).tolist()

    raw_sub = expr_df.loc[chosen_ids, sample_ids].astype(np.float64)
    # Row Z-score with ddof=1 (R scale() parity), clipped to [-zscore_clip, +zscore_clip]
    means = raw_sub.mean(axis=1).values[:, None]
    stds = raw_sub.std(axis=1, ddof=1).values[:, None]
    stds_safe = np.where(stds > 1e-12, stds, 1.0)
    z_mat = (raw_sub.values - means) / stds_safe
    z_mat = np.where(stds > 1e-12, z_mat, 0.0)
    z_clipped = np.clip(z_mat, -req.zscore_clip, req.zscore_clip)

    # Hierarchical clustering on rows and columns
    if len(chosen_ids) >= 2:
        if req.linkage == "ward" and req.distance != "euclidean":
            row_Z = linkage(z_clipped, method="ward")
        else:
            rdist = np.nan_to_num(pdist(z_clipped, metric=req.distance), nan=0.0)
            row_Z = linkage(rdist, method=req.linkage)
        row_order = [int(i) for i in leaves_list(row_Z)]
        row_linkage_list = [[float(x) for x in r] for r in row_Z.tolist()]
    else:
        row_order = [0]
        row_linkage_list = []

    if len(sample_ids) >= 2:
        if req.linkage == "ward" and req.distance != "euclidean":
            col_Z = linkage(z_clipped.T, method="ward")
        else:
            cdist = np.nan_to_num(pdist(z_clipped.T, metric=req.distance), nan=0.0)
            col_Z = linkage(cdist, method=req.linkage)
        col_order = [int(i) for i in leaves_list(col_Z)]
        col_linkage_list = [[float(x) for x in r] for r in col_Z.tolist()]
    else:
        col_order = [0]
        col_linkage_list = []

    symbols = []
    for gid in chosen_ids:
        if gid in sym_map:
            symbols.append(sym_map[gid])
        else:
            ann = lookup_gene_annotation(gid, ds.species)
            symbols.append(ann.symbol if ann else gid)

    sample_meta_map = {s.sample_id: s for s in active_samples}
    return DegHeatmapResult(
        gene_ids=chosen_ids,
        symbols=symbols,
        sample_ids=sample_ids,
        sample_conditions=[sample_meta_map[sid].condition for sid in sample_ids],
        sample_batches=[sample_meta_map[sid].batch for sid in sample_ids],
        z_matrix=[[float(v) for v in row] for row in z_clipped.tolist()],
        raw_norm_matrix=[[float(v) for v in row] for row in raw_sub.values.tolist()],
        row_linkage=row_linkage_list,
        col_linkage=col_linkage_list,
        row_order=row_order,
        col_order=col_order,
        vlim=float(req.zscore_clip),
    )


def get_gene_expression(req: GeneExpressionRequest) -> GeneExpressionResult:
    ds = REGISTRY.get_dataset(req.dataset_id)
    excl = set(req.excluded_samples)
    active_samples = [s for s in ds.samples if s.sample_id not in excl and not s.excluded]
    sample_ids = [s.sample_id for s in active_samples]

    de_stored = None
    if req.analysis_id and req.analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(req.analysis_id)
    elif ds.default_analysis_id and ds.default_analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(ds.default_analysis_id)

    exp_stored = REGISTRY.get_exploratory(req.dataset_id)

    # Select expression matrix matching requested unit
    expr_df: pd.DataFrame | None = None
    if req.unit == "tpm" and ds.abundance_tpm_df is not None:
        expr_df = ds.abundance_tpm_df
    elif req.unit == "vst":
        if de_stored and de_stored.vst_df is not None and not de_stored.vst_df.empty:
            expr_df = de_stored.vst_df
        elif exp_stored and not exp_stored.vst_df.empty:
            expr_df = exp_stored.vst_df
    elif req.unit in {"normalized_counts", "log2_norm"}:
        if de_stored and de_stored.norm_counts_df is not None and not de_stored.norm_counts_df.empty:
            expr_df = de_stored.norm_counts_df
        elif exp_stored and not exp_stored.norm_counts_df.empty:
            expr_df = exp_stored.norm_counts_df
        elif ds.counts_df is not None and not ds.counts_df.empty:
            sub = ds.counts_df[sample_ids]
            sf = compute_deseq2_size_factors(sub)
            expr_df = sub.divide(sf, axis=1)
        if expr_df is not None and req.unit == "log2_norm":
            expr_df = np.log2(expr_df + 1.0)

    if expr_df is None or expr_df.empty:
        # Universal fallback: compute normalized/VST from counts_df or external_norm_df
        if ds.counts_df is not None and not ds.counts_df.empty:
            sub = ds.counts_df[sample_ids]
            sf = compute_deseq2_size_factors(sub)
            norm = sub.divide(sf, axis=1)
            expr_df = norm if req.unit == "normalized_counts" else np.log2(norm + 1.0)
        elif ds.external_norm_df is not None and not ds.external_norm_df.empty:
            expr_df = ds.external_norm_df

    if expr_df is None or expr_df.empty:
        raise ValueError("No expression matrix available for Beeswarm gene query.")

    avail_sids = [sid for sid in sample_ids if sid in expr_df.columns]
    if not avail_sids:
        avail_sids = list(expr_df.columns)
    meta_by_sid = {s.sample_id: s for s in active_samples}

    # Build lookup from symbol (upper) & gene_id (upper) -> gene_id
    id_lookup: dict[str, str] = {}
    de_row_by_gid: dict[str, DeseqGeneRow] = {}
    if de_stored is not None:
        for r in de_stored.result.rows:
            de_row_by_gid[r.gene_id] = r
            id_lookup.setdefault(r.gene_id.upper(), r.gene_id)
            id_lookup.setdefault(r.symbol.upper(), r.gene_id)

    for gid in expr_df.index.astype(str):
        id_lookup.setdefault(gid.upper(), gid)
        ann = lookup_gene_annotation(gid, ds.species)
        if ann:
            id_lookup.setdefault(ann.symbol.upper(), gid)

    genes_out: list[SingleGeneExpression] = []
    for query in req.genes:
        q_clean = query.strip()
        gid = id_lookup.get(q_clean.upper())
        if gid is None or gid not in expr_df.index:
            continue
        ann = lookup_gene_annotation(gid, ds.species)
        sym = (
            de_row_by_gid[gid].symbol
            if gid in de_row_by_gid
            else (ann.symbol if ann else gid)
        )
        vals = expr_df.loc[gid, avail_sids]

        samples_out: list[GeneSampleValue] = []
        by_cond: dict[str, list[float]] = {}
        for sid in avail_sids:
            v = _safe_float(vals[sid])
            smeta = meta_by_sid.get(sid)
            cond = smeta.condition if smeta else sid
            batch = smeta.batch if smeta else None
            samples_out.append(
                GeneSampleValue(sample_id=sid, condition=cond, batch=batch, value=v)
            )
            by_cond.setdefault(cond, []).append(v)

        summaries: list[GeneGroupSummary] = []
        for cond, vec in by_cond.items():
            arr = np.asarray(vec, dtype=float)
            n = len(arr)
            sd = float(np.std(arr, ddof=1)) if n > 1 else 0.0
            sem = sd / math.sqrt(n) if n > 0 else 0.0
            summaries.append(
                GeneGroupSummary(
                    condition=cond,
                    mean=float(np.mean(arr)),
                    sd=sd,
                    sem=sem,
                    median=float(np.median(arr)),
                    n=n,
                )
            )

        pairwise_stats: list[GenePairwiseStat] = []
        if de_stored is not None and gid in de_row_by_gid:
            r = de_row_by_gid[gid]
            c = de_stored.result.contrast
            pairwise_stats.append(
                GenePairwiseStat(
                    group1=c.treatment,
                    group2=c.control,
                    padj=r.padj,
                    pvalue=r.pvalue,
                    log2fc=r.log2FoldChange,
                    label=f"padj = {r.padj:.2e} ({_pvalue_stars(r.padj)})",
                )
            )

        genes_out.append(
            SingleGeneExpression(
                gene_id=gid,
                symbol=sym,
                unit=req.unit,
                samples=samples_out,
                group_summaries=summaries,
                pairwise_stats=pairwise_stats,
            )
        )

    return GeneExpressionResult(
        dataset_id=req.dataset_id,
        unit=req.unit,
        genes=genes_out,
    )


def run_deseq_diagnostics(req: DeseqDiagnosticsRequest) -> DeseqDiagnosticsResult:
    """
    Compute DESeq2 statistical diagnostics:
    - Design matrix rank, confounding & low-replicate guardrails
    - Per-sample Cook's distance distribution & outlier counts
    - Dispersion-mean curve (raw MLE, fitted trend, final MAP)
    - Raw P-value histogram (20 bins across [0, 1])
    - Fast Leave-One-Out (LOO) Negative Binomial GLM jackknife fragility on top DEGs
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    de_stored = REGISTRY.get_deseq(req.analysis_id)
    de_res = de_stored.result

    # Resolve DesignGuardrails
    if de_res.design_guardrails is not None:
        guardrails = de_res.design_guardrails
    else:
        included_set = set(de_res.fit_summary.samples_included)
        inc_samples = [s for s in ds.samples if s.sample_id in included_set] or ds.samples
        guardrails = evaluate_design_guardrails(
            inc_samples,
            de_res.fit_summary.design_formula,
            contrast_factor=de_res.contrast.factor,
        )

    # P-value histogram
    n_bins = max(5, req.n_pval_bins)
    pvals = np.array([min(max(_safe_float(r.pvalue, 1.0), 0.0), 1.0) for r in de_res.rows], dtype=float)
    edges = np.linspace(0.0, 1.0, n_bins + 1)
    counts_hist, _ = np.histogram(pvals, bins=edges)
    pval_hist = [
        PvalueHistogramBin(
            bin_start=round(float(edges[i]), 4),
            bin_end=round(float(edges[i + 1]), 4),
            count=int(counts_hist[i]),
        )
        for i in range(n_bins)
    ]

    # Dispersion-mean curve
    disp_points: list[DispersionMeanPoint] = []
    sym_by_gid = {r.gene_id: r.symbol for r in de_res.rows}
    if de_stored.dispersion_df is not None and not de_stored.dispersion_df.empty:
        ddf = de_stored.dispersion_df.copy()
        ddf = ddf.replace([np.inf, -np.inf], np.nan).dropna(subset=["baseMean", "raw", "fitted", "map"])
        ddf = ddf[(ddf["baseMean"] > 0) & (ddf["map"] > 0)]
        if len(ddf) > req.n_dispersion_points:
            # Always keep top 100 DEGs + evenly spaced across baseMean
            top_gids = [r.gene_id for r in de_res.rows[:100] if r.gene_id in ddf.index]
            ddf_sorted = ddf.sort_values("baseMean")
            rem = max(1, req.n_dispersion_points - len(top_gids))
            grid_idx = np.linspace(0, len(ddf_sorted) - 1, min(rem, len(ddf_sorted)), dtype=int)
            chosen_idx = list(dict.fromkeys(top_gids + ddf_sorted.index[grid_idx].tolist()))
            ddf = ddf.loc[chosen_idx]
        for gid, row in ddf.iterrows():
            disp_points.append(
                DispersionMeanPoint(
                    gene_id=str(gid),
                    symbol=sym_by_gid.get(str(gid), str(gid)),
                    baseMean=float(row["baseMean"]),
                    dispersion_raw=float(max(row["raw"], 1e-8)),
                    dispersion_fitted=float(max(row["fitted"], 1e-8)),
                    dispersion_map=float(max(row["map"], 1e-8)),
                )
            )

    # Cook's distance per-sample boxplots
    cooks_boxes: list[CooksSampleBox] = []
    cooks_threshold = 10.0
    if de_stored.cooks_df is not None and not de_stored.cooks_df.empty:
        cdf = de_stored.cooks_df
        m_samples = len(cdf.columns)
        p_params = max(1, guardrails.n_columns)
        if m_samples > p_params:
            cooks_threshold = float(f_dist.ppf(0.99, p_params, m_samples - p_params))
        cond_by_sid = {s.sample_id: s.condition for s in ds.samples}
        for sid in cdf.columns:
            vals = cdf[sid].dropna().values.astype(float)
            vals = vals[np.isfinite(vals)]
            if len(vals) == 0:
                continue
            cooks_boxes.append(
                CooksSampleBox(
                    sample_id=str(sid),
                    condition=cond_by_sid.get(str(sid), "Unknown"),
                    min=float(np.min(vals)),
                    q25=float(np.percentile(vals, 25)),
                    median=float(np.median(vals)),
                    q75=float(np.percentile(vals, 75)),
                    max=float(np.max(vals)),
                    n_outliers=int(np.sum(vals > cooks_threshold)),
                )
            )

    # Leave-One-Out (LOO) Jackknife Sensitivity on top DEGs
    fragile_rows: list[LooFragileGeneRow] = []
    if (
        de_stored.included_counts_df is not None
        and de_stored.design_matrix is not None
        and de_stored.size_factors is not None
        and de_stored.dispersion_df is not None
        and de_stored.contrast_args is not None
        and not de_stored.included_counts_df.empty
    ):
        sig_rows = [r for r in de_res.rows if r.direction != "NS"]
        if len(sig_rows) < 5:
            sig_rows = de_res.rows[: req.top_n_loo]

        half_n = max(10, req.top_n_loo // 2)
        top_by_padj = sig_rows[:half_n]
        top_by_cooks = sorted(sig_rows, key=lambda r: -(r.cooks_max or 0.0))[:half_n]
        eval_rows_map: dict[str, DeseqGeneRow] = {}
        for r in top_by_padj + top_by_cooks:
            if r.gene_id in de_stored.included_counts_df.index and len(eval_rows_map) < req.top_n_loo:
                eval_rows_map[r.gene_id] = r
        eval_rows = list(eval_rows_map.values())

        X_df = de_stored.design_matrix
        col_names = [str(c) for c in X_df.columns]
        X_mat = X_df.values.astype(float)
        factor_name, treat_lvl, _ctrl_lvl = de_stored.contrast_args
        # Match coefficient column in patsy or R model.matrix design matrix
        target_col_idx: int | None = None
        r_safe_lvl = re.sub(r"[^A-Za-z0-9_.]", ".", str(treat_lvl)) or "X"
        if re.match(r"^(?:\d|\.\d)", r_safe_lvl):
            r_safe_lvl = f"X{r_safe_lvl}"
        exact_candidates = [
            f"{factor_name}[T.{treat_lvl}]",
            f"{factor_name}{treat_lvl}",
            f"{factor_name}{r_safe_lvl}",
        ]
        for cand_col in exact_candidates:
            if cand_col in col_names:
                target_col_idx = col_names.index(cand_col)
                break
        if target_col_idx is None:
            for ci, cname in enumerate(col_names):
                if factor_name in cname and treat_lvl in cname:
                    target_col_idx = ci
                    break

        sample_ids = list(de_stored.included_counts_df.columns)
        sf_arr = np.asarray(
            de_stored.size_factors.reindex(sample_ids).fillna(1.0).values, dtype=float
        )
        log_sf = np.log(np.maximum(sf_arr, 1e-8))
        all_pvals_sorted = np.sort(pvals)
        n_tested = max(1, len(all_pvals_sorted))

        # Determine valid LOO sample masks (keep full matrix rank when dropping sample)
        valid_drop_indices: list[int] = []
        full_rank = int(np.linalg.matrix_rank(X_mat))
        for si in range(len(sample_ids)):
            mask = np.ones(len(sample_ids), dtype=bool)
            mask[si] = False
            if int(np.linalg.matrix_rank(X_mat[mask])) == full_rank:
                valid_drop_indices.append(si)

        if target_col_idx is not None and valid_drop_indices:
            for r in eval_rows:
                y = de_stored.included_counts_df.loc[r.gene_id, sample_ids].values.astype(float)
                disp_val = (
                    float(de_stored.dispersion_df.loc[r.gene_id, "map"])
                    if r.gene_id in de_stored.dispersion_df.index
                    else (r.dispersion or 0.1)
                )
                alpha_disp = max(disp_val, 1e-6)
                fam = sm.families.NegativeBinomial(alpha=alpha_disp)

                worst_sample = sample_ids[valid_drop_indices[0]]
                loo_min_abs_lfc = abs(r.log2FoldChange)
                loo_max_pval = r.pvalue
                max_lfc_delta = 0.0
                worst_score = -1.0

                for si in valid_drop_indices:
                    mask = np.ones(len(sample_ids), dtype=bool)
                    mask[si] = False
                    try:
                        with warnings.catch_warnings():
                            warnings.simplefilter("ignore")
                            fit = sm.GLM(
                                y[mask], X_mat[mask], family=fam, offset=log_sf[mask]
                            ).fit(maxiter=35, disp=0)
                        beta = float(fit.params[target_col_idx])
                        se = float(fit.bse[target_col_idx])
                        lfc_loo = beta / math.log(2.0)
                        z = beta / max(se, 1e-9)
                        p_loo = float(2.0 * norm.sf(abs(z)))
                    except (ValueError, RuntimeError, np.linalg.LinAlgError):
                        continue

                    delta = abs(lfc_loo - r.log2FoldChange)
                    loo_min_abs_lfc = min(loo_min_abs_lfc, abs(lfc_loo))
                    loo_max_pval = max(loo_max_pval, p_loo)
                    max_lfc_delta = max(max_lfc_delta, delta)

                    # Score worst dropped sample by combined p-value drop and LFC drop
                    rank_pos = max(1, int(np.searchsorted(all_pvals_sorted, p_loo, side="right")))
                    approx_padj = min(1.0, p_loo * n_tested / rank_pos)
                    combo = approx_padj + delta / max(1.0, abs(r.log2FoldChange))
                    if combo > worst_score:
                        worst_score = combo
                        worst_sample = sample_ids[si]

                rank_pos = max(1, int(np.searchsorted(all_pvals_sorted, loo_max_pval, side="right")))
                loo_max_padj = min(1.0, float(loo_max_pval * n_tested / rank_pos))
                breaks_sig = (loo_max_padj >= de_res.alpha) or (
                    loo_min_abs_lfc < de_res.display_lfc_cutoff
                )
                rel_lfc_drop = max_lfc_delta / max(abs(r.log2FoldChange), 0.5)
                fragility_score = float(min(1.0, 0.6 * loo_max_padj + 0.4 * min(1.0, rel_lfc_drop)))
                is_fragile = bool(
                    breaks_sig and (rel_lfc_drop >= 0.35 or (r.cooks_max or 0.0) > cooks_threshold)
                )
                if is_fragile:
                    reason = (
                        f"Dropping `{worst_sample}` collapses |log2FC| from {abs(r.log2FoldChange):.2f} "
                        f"to {loo_min_abs_lfc:.2f} (LOO padj={loo_max_padj:.2e})."
                    )
                else:
                    reason = "Robust across all leave-one-out replicate subsets."

                fragile_rows.append(
                    LooFragileGeneRow(
                        gene_id=r.gene_id,
                        symbol=r.symbol,
                        full_log2fc=r.log2FoldChange,
                        full_padj=r.padj,
                        cooks_max=r.cooks_max,
                        worst_dropped_sample=worst_sample,
                        loo_min_abs_log2fc=round(loo_min_abs_lfc, 4),
                        loo_max_padj=loo_max_padj,
                        max_lfc_delta=round(max_lfc_delta, 4),
                        fragility_score=round(fragility_score, 4),
                        breaks_significance=breaks_sig,
                        is_fragile=is_fragile,
                        reason=reason,
                    )
                )

        fragile_rows.sort(key=lambda x: (-int(x.is_fragile), -x.fragility_score, x.full_padj))

    n_fragile = sum(1 for f in fragile_rows if f.is_fragile)
    insights: list[InsightCard] = []
    if n_fragile > 0:
        top_f = fragile_rows[0]
        insights.append(
            InsightCard(
                id="diag_loo_fragile",
                severity="warning",
                title=f"{n_fragile} Fragile DEG(s) Driven by Single Replicates",
                message=(
                    f"{top_f.symbol} loses significance when `{top_f.worst_dropped_sample}` is dropped "
                    f"(|log2FC| drops to {top_f.loo_min_abs_log2fc:.2f}, LOO padj = {top_f.loo_max_padj:.2e})."
                ),
                action_label="Inspect Gene Beeswarm",
                action_target=f"beeswarm:{top_f.gene_id}",
                action_payload={"action": "navigate", "section": "health", "chart": "cooks_boxplot"},
            )
        )
    else:
        insights.append(
            InsightCard(
                id="diag_loo_robust",
                severity="success",
                title="Top DEGs Robust to Leave-One-Out Perturbation",
                message=f"All {len(fragile_rows)} evaluated top DEGs remained robust across leave-one-out jackknife fits.",
                action_label="View Diagnostics",
                action_target="health",
                action_payload={"action": "navigate", "section": "health", "chart": "dispersion_mean"},
            )
        )

    diag_res = DeseqDiagnosticsResult(
        dataset_id=req.dataset_id,
        analysis_id=req.analysis_id,
        design_guardrails=guardrails,
        n_genes_evaluated_loo=len(fragile_rows),
        n_fragile_degs=n_fragile,
        fragile_degs=fragile_rows,
        dispersion_points=disp_points,
        cooks_boxes=cooks_boxes,
        cooks_threshold=round(cooks_threshold, 3),
        pvalue_histogram=pval_hist,
        insight_cards=insights,
    )
    REGISTRY.put_deseq_diagnostics(req.analysis_id, diag_res)
    return diag_res

