"""
Paper-submission exporters: Nature/Cell Source Data `.xlsx` (via openpyxl),
deterministic Methods/Results/Figure Legend text generator, executable R and
Python reproduction scripts, `seqanalyst_provenance.json`, and Batch `.zip`.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import platform
import re
import shlex
import tempfile
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import decoupler
import gseapy
import numpy as np
import openpyxl
import pandas as pd
import pydeseq2
import scipy
import statsmodels
from openpyxl.styles import Font, PatternFill

from seqanalyst_engine.deseq_runner import (
    get_gene_expression,
    run_deg_heatmap,
    run_deseq_diagnostics,
)
from seqanalyst_engine.gsea_engine import collapse_gsea_redundancy, run_ora
from seqanalyst_engine.health_qc import run_health_scorecard
from seqanalyst_engine.mechanisms import (
    run_celltype_check,
    run_coexpression,
    run_mechanisms_activity,
)
from seqanalyst_engine.schemas import (
    BatchExportRequest,
    BatchExportResult,
    CellTypeRequest,
    CodeExportResponse,
    CoexpressionRequest,
    ContrastOverlapRequest,
    DegHeatmapRequest,
    DeseqDiagnosticsRequest,
    GeneExpressionRequest,
    GeoPackExportRequest,
    GeoPackExportResult,
    GseaCollapseRequest,
    HealthScorecardRequest,
    HousekeepingRequest,
    LayoutSourceDataRequest,
    ManuscriptTextResponse,
    MechanismsActivityRequest,
    NextflowBundleExportRequest,
    NextflowBundleExportResponse,
    NfCoreParams,
    OraRequest,
    ProvenanceManifest,
    QuadrantCompareRequest,
    ReviewerDefensePoint,
    ReviewerDefenseRequest,
    ReviewerDefenseResponse,
    SalmonParams,
    SourceDataResponse,
    SubmissionExportRequest,
    SupplementaryExportRequest,
    SupplementaryExportResult,
    UpstreamPipelineProvenance,
    ValidationShortlistRequest,
)
from seqanalyst_engine.state import REGISTRY, StoredDataset, StoredDeseqAnalysis
from seqanalyst_engine.validation import (
    compare_contrast_overlap,
    compare_quadrant,
    run_housekeeping_audit,
    run_validation_shortlist,
)


def _utc_now_iso() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _software_versions() -> dict[str, str]:
    return {
        "seqanalyst": "1.0.0",
        "python": platform.python_version(),
        "pydeseq2": getattr(pydeseq2, "__version__", "unknown"),
        "gseapy": getattr(gseapy, "__version__", "unknown"),
        "decoupler": getattr(decoupler, "__version__", "unknown"),
        "scipy": getattr(scipy, "__version__", "unknown"),
        "statsmodels": getattr(statsmodels, "__version__", "unknown"),
        "numpy": getattr(np, "__version__", "unknown"),
        "pandas": getattr(pd, "__version__", "unknown"),
        "openpyxl": getattr(openpyxl, "__version__", "unknown"),
    }


def _write_df_to_sheet(
    wb: openpyxl.Workbook,
    sheet_name: str,
    columns: list[str],
    rows: list[list[object]],
) -> int:
    ws = wb.create_sheet(title=sheet_name[:31])
    header_font = Font(name="Liberation Sans", size=10, bold=True, color="111111")
    header_fill = PatternFill(start_color="E5E7EB", end_color="E5E7EB", fill_type="solid")
    body_font = Font(name="Liberation Sans", size=10, color="111111")

    ws.append(columns)
    for cell in ws[1]:
        cell.font = header_font
        cell.fill = header_fill

    for r in rows:
        ws.append(r)

    ws.freeze_panes = "A2"
    for idx, col in enumerate(columns, start=1):
        max_len = max([len(str(col))] + [len(str(r[idx - 1])) for r in rows[:200]]) if rows else len(str(col))
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = min(max(max_len + 3, 12), 42)
    for row_cells in ws.iter_rows(min_row=2, max_row=ws.max_row):
        for cell in row_cells:
            cell.font = body_font
    return len(rows)


_MD5_HEX_RE = re.compile(r"^[a-fA-F0-9]{32}$")


def _is_valid_md5_hex(val: str | None) -> bool:
    return bool(val and _MD5_HEX_RE.match(val.strip()))


def _detect_r_bridge_context(
    ds: StoredDataset,
    de_stored: StoredDeseqAnalysis | None,
) -> tuple[bool, str | None, dict[str, str]]:
    r_used = False
    r_mode: str | None = None
    r_vers: dict[str, str] = {}

    if de_stored is not None:
        snap = de_stored.request_snapshot or {}
        shrink_m = (de_stored.result.fit_summary.shrinkage_method or "").lower()
        if snap.get("engine") == "bioconductor_r" or snap.get("r_bridge_used") or "bioconductor" in shrink_m:
            r_used = True
            raw_mode = snap.get("r_bridge_mode") or snap.get("r_runtime")
            if raw_mode == "local":
                r_mode = "local_r"
            elif raw_mode == "docker":
                r_mode = "docker_r"
            elif raw_mode in {"local_r", "docker_r", "none"}:
                r_mode = str(raw_mode)
        if snap.get("r_version"):
            r_vers["R"] = str(snap["r_version"])
        for k, v in (snap.get("r_software_versions") or snap.get("r_versions") or {}).items():
            if k and v:
                r_vers[str(k)] = str(v)

    if ds.upstream_pipeline is not None:
        up = ds.upstream_pipeline
        if up.r_bridge_used:
            r_used = True
            r_mode = r_mode or up.r_bridge_mode
        for pkg in ("R", "DESeq2", "apeglm", "fgsea", "tximport"):
            val = up.tool_versions.get(pkg) or up.tool_versions.get(pkg.lower())
            if val and pkg not in r_vers:
                r_vers[pkg] = str(val)

    return r_used, r_mode, r_vers


def build_provenance(
    dataset_id: str,
    analysis_id: str | None = None,
    gsea_id: str | None = None,
    cli_invocation: str | None = None,
) -> ProvenanceManifest:
    ds = REGISTRY.get_dataset(dataset_id)
    de_stored = None
    if analysis_id and analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(analysis_id)
    elif ds.default_analysis_id and ds.default_analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(ds.default_analysis_id)

    gsea_stored = None
    if gsea_id and gsea_id in REGISTRY.gsea_results:
        gsea_stored = REGISTRY.get_gsea(gsea_id)

    de_res = de_stored.result if de_stored else None
    gsea_res = gsea_stored.result if gsea_stored else None

    health = REGISTRY.get_health_scorecard(dataset_id)
    target_aid = de_res.analysis_id if de_res else analysis_id
    diag = REGISTRY.get_deseq_diagnostics(target_aid) if target_aid else None
    mech = REGISTRY.get_mechanisms_activity(target_aid) if target_aid else None

    vers = _software_versions()
    if ds.upstream_pipeline is not None:
        for k, v in ds.upstream_pipeline.tool_versions.items():
            if k and v:
                vers[k] = str(v)
        if "salmon" not in vers and ds.salmon_mapping_stats:
            first_sv = next(
                (s.salmon_version for s in ds.salmon_mapping_stats if s.salmon_version),
                None,
            )
            if first_sv:
                vers["salmon"] = first_sv

    r_used, r_mode, r_vers = _detect_r_bridge_context(ds, de_stored)
    if r_used:
        for k, v in r_vers.items():
            if k and v:
                vers[k] = v
        for pkg in ("R", "DESeq2", "apeglm", "fgsea"):
            vers.setdefault(pkg, "Bioconductor")
        if ds.upstream_pipeline is not None or ds.source_type == "quant_sf":
            vers.setdefault("tximport", "Bioconductor")

    merged_md5s = dict(
        ds.fastq_md5s or (ds.upstream_pipeline.fastq_md5s if ds.upstream_pipeline else {}) or {}
    )
    merged_stats = list(
        ds.salmon_mapping_stats
        or (ds.upstream_pipeline.mapping_stats if ds.upstream_pipeline else [])
        or []
    )
    upstream_prov: UpstreamPipelineProvenance | None = None
    if ds.upstream_pipeline is not None:
        resolved_r_mode: Any = (
            r_mode
            if (r_used and r_mode in {"none", "local_r", "docker_r"})
            else ds.upstream_pipeline.r_bridge_mode
        )
        upstream_prov = ds.upstream_pipeline.model_copy(
            update={
                "fastq_md5s": merged_md5s,
                "mapping_stats": merged_stats,
                "r_bridge_used": r_used,
                "r_bridge_mode": resolved_r_mode,
            }
        )

    excluded = [s.sample_id for s in ds.samples if s.excluded]
    return ProvenanceManifest(
        schema_version="1.0.0",
        app_name="SeqAnalyst",
        app_version="1.0.0",
        created_at_utc=_utc_now_iso(),
        dataset_name=ds.name,
        source_type=ds.source_type,
        species=ds.species,
        n_samples_total=len(ds.samples),
        n_samples_active=len(ds.samples) - len(excluded),
        excluded_samples=excluded,
        contrast=de_res.contrast if de_res else (ds.available_contrasts[0] if ds.available_contrasts else None),
        contrast_orientation_label=de_res.fit_summary.contrast_orientation_label if de_res else None,
        fit_mode=de_res.fit_summary.fit_mode if de_res else None,
        design_formula=de_res.fit_summary.design_formula if de_res else None,
        alpha=de_res.alpha if de_res else None,
        lfc_threshold=de_res.fit_summary.lfc_threshold if de_res else None,
        display_lfc_cutoff=de_res.display_lfc_cutoff if de_res else None,
        gsea_collection=gsea_res.collection_id if gsea_res else None,
        gsea_ranking_metric=gsea_res.ranking_metric if gsea_res else None,
        gsea_seed=gsea_res.seed if gsea_res else None,
        gsea_n_perm=gsea_res.n_perm if gsea_res else None,
        software_versions=vers,
        input_checksums_sha256=dict(ds.input_checksums_sha256),
        cli_invocation=cli_invocation,
        health_score=health.health_score if health else None,
        batch_variance_pct=health.variance_partitioning.batch_variance_pct if health else None,
        n_fragile_degs=diag.n_fragile_degs if diag else None,
        tf_activity_method=mech.method if mech else None,
        upstream_pipeline=upstream_prov,
        raw_fastq_paths=list(ds.raw_fastq_paths or []),
        fastq_md5s=merged_md5s,
        salmon_mapping_stats=merged_stats,
    )


def export_source_data(req: SubmissionExportRequest) -> SourceDataResponse:
    ds = REGISTRY.get_dataset(req.dataset_id)
    out_dir = Path(req.output_dir).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    chart_tag = req.chart_type or "all"
    xlsx_path = out_dir / f"Source_Data_{chart_tag}.xlsx"

    wb = openpyxl.Workbook()
    # Remove default sheet after adding populated sheets
    default_ws = wb.active
    sheet_names: list[str] = []
    row_counts: dict[str, int] = {}

    def add_sheet(name: str, cols: list[str], rows: list[list[object]]) -> None:
        cnt = _write_df_to_sheet(wb, name, cols, rows)
        sheet_names.append(name[:31])
        row_counts[name[:31]] = cnt

    de_stored = None
    if req.analysis_id and req.analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(req.analysis_id)
    elif ds.default_analysis_id and ds.default_analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(ds.default_analysis_id)

    exp_stored = REGISTRY.get_exploratory(req.dataset_id)
    gsea_stored = (
        REGISTRY.get_gsea(req.gsea_id)
        if req.gsea_id and req.gsea_id in REGISTRY.gsea_results
        else None
    )

    # Always include Metadata summary
    meta_rows = [
        [s.sample_id, s.condition, s.batch or "", s.sex or "", s.replicate or "", s.excluded]
        for s in ds.samples
    ]
    add_sheet(
        "Sample_Metadata",
        ["sample_id", "condition", "batch", "sex", "replicate", "excluded"],
        meta_rows,
    )

    if req.chart_type in (None, "pca") and exp_stored is not None:
        er = exp_stored.result
        if er.pca_points:
            n_pcs = len(er.pca_points[0].scores)
            pc_cols = [f"PC{i + 1}" for i in range(n_pcs)]
            pca_rows = [
                [p.sample_id, p.condition, p.batch or "", p.sex or "", p.library_size, p.detected_genes]
                + p.scores
                for p in er.pca_points
            ]
            add_sheet(
                "PCA_Scores",
                ["sample_id", "condition", "batch", "sex", "library_size", "detected_genes"] + pc_cols,
                pca_rows,
            )
            add_sheet(
                "PCA_Scree_ANOVA",
                ["factor", "pc", "f_stat", "p_value", "r_squared"],
                [[a.factor, a.pc, a.f_stat, a.p_value, a.r_squared] for a in er.factor_anova],
            )

    if req.chart_type in (None, "ma", "volcano") and de_stored is not None:
        de_rows = [
            [
                r.gene_id,
                r.symbol,
                r.biotype or "",
                r.baseMean,
                r.log2FoldChange,
                r.log2FoldChange_shrunk if r.log2FoldChange_shrunk is not None else "",
                r.lfcSE,
                r.stat,
                r.pvalue,
                r.padj,
                r.direction,
            ]
            for r in de_stored.result.rows
        ]
        add_sheet(
            "DESeq2_Results",
            [
                "gene_id",
                "symbol",
                "biotype",
                "baseMean",
                "log2FoldChange",
                "log2FoldChange_shrunk",
                "lfcSE",
                "stat",
                "pvalue",
                "padj",
                "direction",
            ],
            de_rows,
        )

    if req.chart_type in (None, "heatmap"):
        try:
            hm = run_deg_heatmap(
                DegHeatmapRequest(
                    dataset_id=req.dataset_id,
                    analysis_id=de_stored.result.analysis_id if de_stored else None,
                    top_n=50,
                    custom_genes=req.custom_genes,
                )
            )
            hm_rows = [
                [hm.gene_ids[i], hm.symbols[i]] + hm.z_matrix[i] for i in range(len(hm.gene_ids))
            ]
            add_sheet("Heatmap_ZScores", ["gene_id", "symbol"] + hm.sample_ids, hm_rows)
        except (ValueError, KeyError):
            pass

    if req.chart_type in (None, "gsea_dotplot", "gsea_mountain") and gsea_stored is not None:
        gr = gsea_stored.result
        gsea_rows = [
            [
                p.pathway_id,
                p.display_name,
                p.size,
                p.es,
                p.nes,
                p.pval,
                p.padj,
                p.direction,
                p.leading_edge_count,
                ";".join(p.leading_edge_genes),
            ]
            for p in gr.pathways
        ]
        add_sheet(
            "GSEA_Pathways",
            [
                "pathway_id",
                "display_name",
                "size",
                "es",
                "nes",
                "pval",
                "padj",
                "direction",
                "leading_edge_count",
                "leading_edge_genes",
            ],
            gsea_rows,
        )

        if req.chart_type == "gsea_mountain" and gr.top_curves:
            first_curve = next(iter(gr.top_curves.values()))
            curve_rows = [
                [first_curve.pathway_id, first_curve.curve_x[i], first_curve.curve_y[i]]
                for i in range(len(first_curve.curve_x))
            ]
            add_sheet("GSEA_Mountain_Curve", ["pathway_id", "rank_index", "running_es"], curve_rows)

    if req.chart_type in (None, "beeswarm"):
        target_genes = list(req.custom_genes or [])
        if not target_genes and de_stored is not None and de_stored.result.rows:
            target_genes = [r.symbol for r in de_stored.result.rows[:5]]
        if target_genes:
            try:
                expr = get_gene_expression(
                    GeneExpressionRequest(
                        dataset_id=req.dataset_id,
                        analysis_id=de_stored.result.analysis_id if de_stored else None,
                        genes=target_genes,
                        unit="vst",
                    )
                )
                bs_rows: list[list[object]] = []
                for g in expr.genes:
                    for sv in g.samples:
                        bs_rows.append([g.gene_id, g.symbol, g.unit, sv.sample_id, sv.condition, sv.batch or "", sv.value])
                add_sheet(
                    "Beeswarm_Expression",
                    ["gene_id", "symbol", "unit", "sample_id", "condition", "batch", "value"],
                    bs_rows,
                )
            except (ValueError, KeyError):
                pass

    if default_ws is not None and len(wb.sheetnames) > 1:
        wb.remove(default_ws)
    wb.save(xlsx_path)

    return SourceDataResponse(
        xlsx_path=str(xlsx_path),
        sheet_names=sheet_names,
        row_counts=row_counts,
    )


def export_manuscript_text(req: SubmissionExportRequest) -> ManuscriptTextResponse:
    ds = REGISTRY.get_dataset(req.dataset_id)
    de_stored = None
    if req.analysis_id and req.analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(req.analysis_id)
    elif ds.default_analysis_id and ds.default_analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(ds.default_analysis_id)

    exp_stored = REGISTRY.get_exploratory(req.dataset_id)
    gsea_stored = (
        REGISTRY.get_gsea(req.gsea_id)
        if req.gsea_id and req.gsea_id in REGISTRY.gsea_results
        else None
    )

    vers = _software_versions()
    n_samples = len([s for s in ds.samples if not s.excluded])
    up = ds.upstream_pipeline
    r_used, r_mode, r_vers = _detect_r_bridge_context(ds, de_stored)

    # Methods
    methods_parts = [
        (
            f"Bulk RNA-seq analysis was performed offline in SeqAnalyst v{vers['seqanalyst']} "
            f"(Python {vers['python']}) on {n_samples} {ds.species.capitalize()} samples "
            f"({ds.n_genes_after_hygiene:,} unique gene features after Ensembl version stripping with "
            "_PAR_Y retention and duplicate summation)."
        )
    ]
    if up is not None:
        fastqc_v = up.tool_versions.get("fastqc", "0.12.1")
        fastp_v = up.tool_versions.get("fastp", "1.3.6")
        salmon_v = (
            up.tool_versions.get("salmon")
            or (
                ds.salmon_mapping_stats[0].salmon_version
                if ds.salmon_mapping_stats and ds.salmon_mapping_stats[0].salmon_version
                else None
            )
            or "2.11.0"
        )
        multiqc_v = up.tool_versions.get("multiqc", "")
        nf_v = up.tool_versions.get("nextflow", "")
        sp = up.salmon_params or SalmonParams()
        if up.mode == "nfcore_rnaseq":
            nf_rel = up.nfcore_params.release if up.nfcore_params else "3.x"
            nf_aligner = up.nfcore_params.aligner if up.nfcore_params else "star_salmon"
            wf_desc = f"nf-core/rnaseq v{nf_rel} (aligner: {nf_aligner})"
        else:
            wf_desc = "SeqAnalyst Fast-Track SalmonFlow-DSL2"
        nf_ver_str = f" (Nextflow v{nf_v})" if nf_v else ""
        mqc_ver_str = f" v{multiqc_v}" if multiqc_v else ""
        align_desc = (
            "selective alignment"
            if sp.alignmentMode == "selective"
            else "lightweight --sketch pseudo-alignment"
        )
        idx_desc = "decoy-aware gentrome" if sp.decoyAware else "transcriptome"
        bias_flags = []
        if sp.gcBias:
            bias_flags.append("--gcBias")
        if sp.seqBias:
            bias_flags.append("--seqBias")
        if sp.deterministicRad:
            bias_flags.append("deterministic RAD")
        if sp.gencodeHeaders:
            bias_flags.append("--gencode")
        if sp.numBootstraps > 0:
            bias_flags.append(f"--numBootstraps {sp.numBootstraps}")
        bias_str = ", ".join(bias_flags) if bias_flags else "default bias settings"

        methods_parts.append(
            f"Raw FASTQ preprocessing and transcript quantification were orchestrated via {wf_desc}{nf_ver_str} "
            f"using container profile `{up.profile}`: read quality was inspected with FastQC v{fastqc_v}, "
            f"adapters and low-quality bases were trimmed with fastp v{fastp_v}, and transcripts were quantified "
            f"with Salmon v{salmon_v} ({align_desc}, {idx_desc} index with k = {sp.kmerSize}, library type -l {sp.libType}, "
            f"minScoreFraction = {sp.minScoreFraction}, {bias_str}), followed by tximport (lengthScaledTPM) gene-level "
            f"summarization and MultiQC{mqc_ver_str} report aggregation."
        )
    elif ds.source_type == "quant_sf":
        methods_parts.append(
            "Transcript-level Salmon quantifications (quant.sf) were summarized to gene-level "
            "length-scaled counts and TPM using an exact Python implementation of tximport."
        )
    if exp_stored is not None:
        er = exp_stored.result
        methods_parts.append(
            f"Genes passing low-count filtering ({er.n_genes_after_filter:,} features) underwent "
            f"DESeq2 median-of-ratios normalization and {er.norm_method.upper()} transformation "
            "for singular-value decomposition PCA with 95% confidence ellipses and factor-PC ANOVA."
        )
    if de_stored is not None:
        fs = de_stored.result.fit_summary
        if r_used:
            r_ver_tag = f"R {r_vers['R']}" if "R" in r_vers else "Bioconductor R"
            d_ver_tag = f" v{r_vers['DESeq2']}" if "DESeq2" in r_vers else ""
            input_ctor = (
                "DESeqDataSetFromTximport"
                if (ds.avg_length_df is not None and not ds.avg_length_df.empty)
                else "DESeqDataSetFromMatrix"
            )
            methods_parts.append(
                f"Differential expression was evaluated using Bioconductor DESeq2{d_ver_tag} "
                f"({r_ver_tag}, `{input_ctor}`"
                + (f", runtime `{r_mode}`" if r_mode else "")
                + f") in {fs.fit_mode} fit mode (n = {fs.n_samples_total} samples; design `{fs.design_formula}`; "
                f"{fs.contrast_orientation_label}) with Benjamini-Hochberg FDR control "
                f"(alpha = {de_stored.result.alpha}, |log2FC| >= {de_stored.result.display_lfc_cutoff}"
                + (f", Wald LFC threshold = {fs.lfc_threshold}" if fs.lfc_threshold > 0 else "")
                + f", shrinkage: {fs.shrinkage_method})."
            )
        else:
            methods_parts.append(
                f"Differential expression was evaluated using PyDESeq2 v{vers['pydeseq2']} in "
                f"{fs.fit_mode} fit mode (n = {fs.n_samples_total} samples; design `{fs.design_formula}`; "
                f"{fs.contrast_orientation_label}) with Benjamini-Hochberg FDR control "
                f"(alpha = {de_stored.result.alpha}, |log2FC| >= {de_stored.result.display_lfc_cutoff}"
                + (f", Wald LFC threshold = {fs.lfc_threshold}" if fs.lfc_threshold > 0 else "")
                + f", shrinkage: {fs.shrinkage_method})."
            )
    if gsea_stored is not None:
        gr = gsea_stored.result
        if r_used:
            fg_ver_tag = f" v{r_vers['fgsea']}" if "fgsea" in r_vers else ""
            methods_parts.append(
                f"Preranked Gene Set Enrichment Analysis (GSEA) was executed using Bioconductor fgsea{fg_ver_tag} "
                f"(fgseaMultilevel) against {gr.collection_id} (MSigDB v2026.1) "
                f"ranking all {gr.n_ranked_genes:,} tested genes by `{gr.ranking_metric}` "
                f"({gr.n_perm:,} permutations, deterministic seed = {gr.seed})."
            )
        else:
            methods_parts.append(
                f"Preranked Gene Set Enrichment Analysis (GSEA) was executed using GSEApy v{vers['gseapy']} "
                f"(multilevel splitting equivalent to fgsea) against {gr.collection_id} (MSigDB v2026.1) "
                f"ranking all {gr.n_ranked_genes:,} tested genes by `{gr.ranking_metric}` "
                f"({gr.n_perm:,} permutations, deterministic seed = {gr.seed})."
            )

    # Results
    results_parts: list[str] = []
    map_stats = list(ds.salmon_mapping_stats or (up.mapping_stats if up else []) or [])
    if up is not None and map_stats:
        pcts = [s.percent_mapped for s in map_stats]
        results_parts.append(
            f"Upstream Salmon quantification across {len(map_stats)} samples achieved a mean mapping rate of "
            f"{float(np.mean(pcts)):.1f}% (range {min(pcts):.1f}%-{max(pcts):.1f}%)."
        )
    if de_stored is not None:
        dr = de_stored.result
        top_up = [r.symbol for r in dr.rows if r.direction == "Up"][:5]
        top_down = [r.symbol for r in dr.rows if r.direction == "Down"][:5]
        results_parts.append(
            f"Comparing {dr.contrast.name} ({dr.fit_summary.fit_mode} fit), we identified "
            f"{dr.n_up + dr.n_down:,} differentially expressed genes ({dr.n_up:,} up-regulated, "
            f"{dr.n_down:,} down-regulated; FDR < {dr.alpha}, |log2FC| >= {dr.display_lfc_cutoff})."
        )
        if top_up:
            results_parts.append(f"Top up-regulated genes included {', '.join(top_up)}.")
        if top_down:
            results_parts.append(f"Top down-regulated genes included {', '.join(top_down)}.")
    if gsea_stored is not None:
        gr = gsea_stored.result
        top_act = [p for p in gr.pathways if p.nes > 0 and p.padj < 0.05][:3]
        top_sup = [p for p in gr.pathways if p.nes < 0 and p.padj < 0.05][:3]
        if top_act:
            desc = "; ".join(f"{p.display_name} (NES = +{p.nes:.2f}, FDR = {p.padj:.2e})" for p in top_act)
            results_parts.append(f"GSEA revealed significant enrichment of {desc}.")
        if top_sup:
            desc = "; ".join(f"{p.display_name} (NES = {p.nes:.2f}, FDR = {p.padj:.2e})" for p in top_sup)
            results_parts.append(f"Suppressed programs included {desc}.")
    if not results_parts:
        results_parts.append(f"Dataset {ds.name} ({n_samples} samples) is loaded and ready for differential expression and GSEA.")

    # Figure Legend
    contrast_name = de_stored.result.contrast.name if de_stored else "Treatment vs. Control"
    chart_label = req.chart_type or "multi-panel RNA-seq"
    legend = (
        f"Figure | Bulk RNA-seq {chart_label} analysis of {ds.name} ({contrast_name}, n = {n_samples} samples). "
        f"Positive log2 fold-change and Normalized Enrichment Score (NES) values indicate higher expression/enrichment "
        f"in the treatment group relative to control. Significance thresholds: BH-adjusted P < "
        f"{de_stored.result.alpha if de_stored else 0.05}."
    )

    citations = [
        "Love MI, Huber W, Anders S. Moderated estimation of fold change and dispersion for RNA-seq data with DESeq2. Genome Biol. 2014;15(12):550.",
        "Muzellec B, Teleńczuk M, Cabeli V, Andreux M. PyDESeq2: a python package for bulk RNA-seq differential expression analysis. Bioinformatics. 2023;39(9):btad547.",
        "Fang Z, Liu X, Peltz G. GSEApy: a comprehensive package for performing gene set enrichment analysis in Python. Bioinformatics. 2023;39(1):btac757.",
        "Korotkevich G, Sukhov V, Budin N, et al. Fast gene set enrichment analysis. bioRxiv. 2021.",
        "Liberzon A, Birger C, Thorvaldsdottir H, et al. The Molecular Signatures Database (MSigDB) hallmark gene set collection. Cell Syst. 2015;1(6):417-425.",
    ]
    if ds.source_type == "quant_sf" or up is not None:
        citations.append(
            "Soneson C, Love MI, Robinson MD. Differential analyses for RNA-seq: transcript-level estimates improve gene-level inferences. F1000Res. 2015;4:1521."
        )
    if up is not None:
        citations.extend(
            [
                "Andrews S. FastQC: a quality control tool for high throughput sequence data. Babraham Bioinformatics. 2010.",
                "Chen S, Zhou Y, Chen Y, Gu J. fastp: an ultra-fast all-in-one FASTQ preprocessor. Bioinformatics. 2018;34(17):i884-i890.",
                "Patro R, Duggal G, Love MI, Irizarry RA, Kingsford C. Salmon provides fast and bias-aware quantification of transcript expression. Nat Methods. 2017;14(4):417-419.",
                "Ewels P, Magnusson M, Lundin S, Käller M. MultiQC: summarize analysis results for multiple tools and samples in a single report. Bioinformatics. 2016;32(19):3047-3048.",
                "Di Tommaso P, Chatzou M, Floden EW, et al. Nextflow enables reproducible computational workflows. Nat Biotechnol. 2017;35(4):316-319.",
            ]
        )
        if up.mode == "nfcore_rnaseq":
            citations.append(
                "Ewels PA, Peltzer A, Fillinger S, et al. The nf-core framework for community-curated bioinformatics pipelines. Nat Biotechnol. 2020;38(3):276-278."
            )
    if r_used:
        citations.append(
            "Zhu A, Ibrahim JG, Love MI. Heavy-tailed prior distributions for sequence count data: removing the noise and preserving large differences. Bioinformatics. 2019;35(12):2084-2092."
        )
    citations = list(dict.fromkeys(citations))

    return ManuscriptTextResponse(
        methods_text=" ".join(methods_parts),
        results_text=" ".join(results_parts),
        figure_legend_text=legend,
        citations=citations,
    )


def export_scripts(req: SubmissionExportRequest) -> CodeExportResponse:
    ds = REGISTRY.get_dataset(req.dataset_id)
    de_stored = None
    if req.analysis_id and req.analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(req.analysis_id)
    elif ds.default_analysis_id and ds.default_analysis_id in REGISTRY.deseq_analyses:
        de_stored = REGISTRY.get_deseq(ds.default_analysis_id)

    gsea_stored = (
        REGISTRY.get_gsea(req.gsea_id)
        if req.gsea_id and req.gsea_id in REGISTRY.gsea_results
        else None
    )

    design = de_stored.result.fit_summary.design_formula if de_stored else "~ condition"
    fit_mode = de_stored.result.fit_summary.fit_mode if de_stored else "global"
    contrast = de_stored.result.contrast if de_stored else (
        ds.available_contrasts[0] if ds.available_contrasts else None
    )
    factor = contrast.factor if contrast else "condition"
    treat = contrast.treatment if contrast else "Stimulated"
    ctrl = contrast.control if contrast else "Control"
    alpha = de_stored.result.alpha if de_stored else 0.05
    lfc_thresh = de_stored.result.fit_summary.lfc_threshold if de_stored else 0.0
    display_lfc = de_stored.result.display_lfc_cutoff if de_stored else 1.0
    gsea_coll = gsea_stored.result.collection_id if gsea_stored else "human_hallmark"
    gsea_seed = gsea_stored.result.seed if gsea_stored else 42
    gsea_nperm = gsea_stored.result.n_perm if gsea_stored else 2000
    rank_metric = gsea_stored.result.ranking_metric if gsea_stored else "wald_stat"

    r_script = f"""#!/usr/bin/env Rscript
# SeqAnalyst v1.0.0 — Reproducible Bulk RNA-seq Analysis Script (R / Bioconductor)
# Dataset: {ds.name} ({ds.species})
# Contrast: {treat} vs. {ctrl} (Positive log2FC / NES = higher in {treat})
# Fit Mode: {fit_mode} | Design: {design}

suppressPackageStartupMessages({{
  library(DESeq2)
  library(fgsea)
  library(ggplot2)
  library(ggpubr)
  library(ggsci)
}})

# 1. Load count matrix and sample metadata
# For Salmon quant.sf directories, replace with tximport::tximport(files, type = "salmon", tx2gene = tx2gene)
counts_mat <- as.matrix(read.csv("counts.csv", row.names = 1, check.names = FALSE))
rownames(counts_mat) <- sub("\\\\.[0-9]+(_PAR_Y)?$", "\\\\1", rownames(counts_mat))
counts_mat <- rowsum(counts_mat, group = rownames(counts_mat))

coldata <- read.csv("metadata.csv", row.names = 1, stringsAsFactors = TRUE)
coldata <- coldata[colnames(counts_mat), , drop = FALSE]
coldata${factor} <- relevel(factor(coldata${factor}), ref = "{ctrl}")

# Fit mode: {fit_mode}
if ("{fit_mode}" == "pairwise") {{
  keep_samples <- coldata${factor} %in% c("{ctrl}", "{treat}")
  counts_mat <- counts_mat[, keep_samples, drop = FALSE]
  coldata <- droplevels(coldata[keep_samples, , drop = FALSE])
}}

# 2. Differential expression via DESeq2
dds <- DESeqDataSetFromMatrix(countData = round(counts_mat), colData = coldata, design = {design})
keep_genes <- rowSums(counts(dds) >= 10) >= 2
dds <- dds[keep_genes, ]
dds <- DESeq(dds)

res <- results(dds, contrast = c("{factor}", "{treat}", "{ctrl}"), alpha = {alpha}, lfcThreshold = {lfc_thresh})
res_df <- as.data.frame(res)
res_df$gene_id <- rownames(res_df)
write.csv(res_df, "deseq2_results.csv", row.names = FALSE)

# 3. Publication Volcano Plot (Nature / theme_pubr + NPG palette)
res_df$direction <- ifelse(
  !is.na(res_df$padj) & res_df$padj < {alpha} & abs(res_df$log2FoldChange) >= {display_lfc},
  ifelse(res_df$log2FoldChange > 0, "Up", "Down"),
  "NS"
)
p_volcano <- ggplot(res_df, aes(x = log2FoldChange, y = -log10(pmax(padj, 1e-300)), color = direction)) +
  geom_point(size = 1.2, alpha = 0.8) +
  scale_color_manual(values = c(Up = "#E64B35", Down = "#4DBBD5", NS = "#C9CCD1")) +
  theme_pubr(base_size = 8) +
  labs(title = "{treat} vs. {ctrl}", x = "log2 Fold Change", y = "-log10(FDR)")
ggsave("volcano_plot.pdf", p_volcano, width = 120, height = 90, units = "mm")

# 4. Preranked GSEA via fgseaMultilevel (ranked by {rank_metric})
set.seed({gsea_seed})
ranks <- setNames(res_df$stat, res_df$gene_id)
ranks <- sort(ranks[!is.na(ranks)], decreasing = TRUE)
# Load your MSigDB v2026.1 GMT ({gsea_coll}):
# pathways <- fgsea::gmtPathways("genesets.gmt")
# fgsea_res <- fgsea::fgseaMultilevel(pathways = pathways, stats = ranks, minSize = 15, maxSize = 500, nPermSimple = {gsea_nperm})
"""

    python_script = f"""#!/usr/bin/env python3
\"\"\"
SeqAnalyst v1.0.0 — Reproducible Bulk RNA-seq Analysis Script (Python)
Dataset: {ds.name} ({ds.species})
Contrast: {treat} vs. {ctrl} (Positive log2FC / NES = higher in {treat})
Fit Mode: {fit_mode} | Design: {design}
\"\"\"

import re
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from pydeseq2.dds import DeseqDataSet
from pydeseq2.ds import DeseqStats
import gseapy

# 1. Load counts & metadata with _PAR_Y-safe Ensembl stripping
counts = pd.read_csv("counts.csv", index_col=0)
counts.index = [re.sub(r"\\.\\d+(_PAR_Y)?$", lambda m: m.group(1) or "", str(g)) for g in counts.index]
counts = counts.groupby(level=0).sum()

meta = pd.read_csv("metadata.csv", index_col=0).loc[counts.columns]
if "{fit_mode}" == "pairwise":
    meta = meta[meta["{factor}"].isin(["{ctrl}", "{treat}"])]
    counts = counts[meta.index]

meta["{factor}"] = pd.Categorical(meta["{factor}"], categories=["{ctrl}", "{treat}"] + [c for c in meta["{factor}"].unique() if c not in ("{ctrl}", "{treat}")])

# 2. Low-count filtering & PyDESeq2
keep = (counts >= 10).sum(axis=1) >= 2
counts = counts.loc[keep].round().astype(int)

dds = DeseqDataSet(counts=counts.T, metadata=meta, design="{design}", quiet=True)
dds.deseq2()
stat_res = DeseqStats(dds, contrast=["{factor}", "{treat}", "{ctrl}"], alpha={alpha}, quiet=True)
stat_res.summary()
res_df = stat_res.results_df.copy()
res_df.to_csv("deseq2_results.csv")

# 3. Validated multilevel GSEA (fgsea-equivalent via GSEApy)
ranks = res_df["stat"].dropna().sort_values(ascending=False)
# gsea_res = gseapy.prerank(rnk=ranks, gene_sets="genesets.gmt", method="multilevel", min_size=15, max_size=500, permutation_num={gsea_nperm}, seed={gsea_seed}, no_plot=True)
# gsea_res.res2d.to_csv("gsea_results.csv", index=False)

# 4. Publication Volcano Figure
fig, ax = plt.subplots(figsize=(4.7, 3.5), dpi=300)
padj = res_df["padj"].fillna(1.0).clip(lower=1e-300)
lfc = res_df["log2FoldChange"].fillna(0.0)
sig_up = (padj < {alpha}) & (lfc >= {display_lfc})
sig_dn = (padj < {alpha}) & (lfc <= -{display_lfc})
ax.scatter(lfc[~(sig_up | sig_dn)], -np.log10(padj[~(sig_up | sig_dn)]), s=8, c="#C9CCD1", alpha=0.6)
ax.scatter(lfc[sig_up], -np.log10(padj[sig_up]), s=12, c="#E64B35", label="Up")
ax.scatter(lfc[sig_dn], -np.log10(padj[sig_dn]), s=12, c="#4DBBD5", label="Down")
ax.spines["top"].set_visible(False)
ax.spines["right"].set_visible(False)
ax.set_xlabel("log2 Fold Change")
ax.set_ylabel("-log10(FDR)")
ax.set_title("{treat} vs. {ctrl}")
fig.tight_layout()
fig.savefig("volcano_plot.pdf")
"""

    r_path_str: str | None = None
    py_path_str: str | None = None
    if req.output_dir:
        out_dir = Path(req.output_dir).expanduser().resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        r_path = out_dir / "reproduce_analysis.R"
        py_path = out_dir / "reproduce_analysis.py"
        r_path.write_text(r_script, encoding="utf-8")
        py_path.write_text(python_script, encoding="utf-8")
        r_path_str = str(r_path)
        py_path_str = str(py_path)

    return CodeExportResponse(
        r_script=r_script,
        python_script=python_script,
        r_script_path=r_path_str,
        python_script_path=py_path_str,
    )


def export_batch_zip(req: BatchExportRequest) -> BatchExportResult:
    out_zip = Path(req.output_zip_path).expanduser().resolve()
    out_zip.parent.mkdir(parents=True, exist_ok=True)

    provenance = build_provenance(req.dataset_id, req.analysis_id, req.gsea_id)
    included: list[str] = []

    with tempfile.TemporaryDirectory(prefix="seqanalyst_batch_") as tmp:
        tmp_dir = Path(tmp)
        sub_req = SubmissionExportRequest(
            dataset_id=req.dataset_id,
            analysis_id=req.analysis_id,
            gsea_id=req.gsea_id,
            chart_type=None,
            output_dir=str(tmp_dir),
        )
        src_res = export_source_data(sub_req)
        txt_res = export_manuscript_text(sub_req)
        code_res = export_scripts(sub_req)

        with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            # Provenance JSON
            zf.writestr("seqanalyst_provenance.json", provenance.model_dump_json(indent=2))
            included.append("seqanalyst_provenance.json")

            # Source Data XLSX
            src_p = Path(src_res.xlsx_path)
            zf.write(src_p, arcname="Source_Data.xlsx")
            included.append("Source_Data.xlsx")

            # Manuscript text
            manuscript_bundle = (
                "METHODS\n=======\n"
                + txt_res.methods_text
                + "\n\nRESULTS\n=======\n"
                + txt_res.results_text
                + "\n\nFIGURE LEGEND\n=============\n"
                + txt_res.figure_legend_text
                + "\n\nREFERENCES\n==========\n"
                + "\n".join(f"- {c}" for c in txt_res.citations)
                + "\n"
            )
            zf.writestr("manuscript_text.txt", manuscript_bundle)
            included.append("manuscript_text.txt")

            # R and Python scripts
            zf.writestr("reproduce_analysis.R", code_res.r_script)
            included.append("reproduce_analysis.R")
            zf.writestr("reproduce_analysis.py", code_res.python_script)
            included.append("reproduce_analysis.py")

            # DESeq2 & GSEA CSVs if available
            ds = REGISTRY.get_dataset(req.dataset_id)
            de_id = req.analysis_id or ds.default_analysis_id
            if de_id and de_id in REGISTRY.deseq_analyses:
                de_res = REGISTRY.get_deseq(de_id).result
                buf = io.StringIO()
                w = csv.writer(buf)
                w.writerow([
                    "gene_id", "symbol", "baseMean", "log2FoldChange",
                    "log2FoldChange_shrunk", "lfcSE", "stat", "pvalue", "padj", "direction",
                ])
                for r in de_res.rows:
                    w.writerow([
                        r.gene_id, r.symbol, r.baseMean, r.log2FoldChange,
                        r.log2FoldChange_shrunk if r.log2FoldChange_shrunk is not None else "",
                        r.lfcSE, r.stat, r.pvalue, r.padj, r.direction,
                    ])
                zf.writestr("deseq2_results.csv", buf.getvalue())
                included.append("deseq2_results.csv")

            if req.gsea_id and req.gsea_id in REGISTRY.gsea_results:
                gr = REGISTRY.get_gsea(req.gsea_id).result
                buf = io.StringIO()
                w = csv.writer(buf)
                w.writerow([
                    "pathway_id", "display_name", "size", "es", "nes",
                    "pval", "padj", "direction", "leading_edge_genes",
                ])
                for p in gr.pathways:
                    w.writerow([
                        p.pathway_id, p.display_name, p.size, p.es, p.nes,
                        p.pval, p.padj, p.direction, ";".join(p.leading_edge_genes),
                    ])
                zf.writestr("gsea_results.csv", buf.getvalue())
                included.append("gsea_results.csv")

            # Supplied SVGs
            for chart_id, svg_str in req.chart_svgs.items():
                if svg_str.strip():
                    fname = f"figures/{chart_id}.svg"
                    zf.writestr(fname, svg_str)
                    included.append(fname)

            # Nextflow reproducibility bundle if upstream pipeline metadata exists
            if ds.upstream_pipeline is not None or ds.upstream_pipeline_config is not None:
                nf_bundle = export_nextflow_bundle(
                    NextflowBundleExportRequest(dataset_id=req.dataset_id)
                )
                zf.writestr("nextflow/samplesheet.csv", nf_bundle.samplesheet_csv)
                zf.writestr("nextflow/params.json", nf_bundle.params_json)
                zf.writestr("nextflow/nextflow.config", nf_bundle.nextflow_config)
                zf.writestr("nextflow/launch_command.txt", nf_bundle.launch_command + "\n")
                included.extend(
                    [
                        "nextflow/samplesheet.csv",
                        "nextflow/params.json",
                        "nextflow/nextflow.config",
                        "nextflow/launch_command.txt",
                    ]
                )

    return BatchExportResult(
        zip_path=str(out_zip),
        included_files=included,
        provenance=provenance,
    )


def _sanitize_nf_sample_id(raw: str) -> str:
    cleaned = re.sub(r"[,\s]+", "_", str(raw).strip())
    return cleaned or "sample"


def _match_sample_id_for_fastq(bname: str, sorted_sids: list[str]) -> str | None:
    for sid in sorted_sids:
        if re.match(rf"^{re.escape(sid)}(?:[_\-.]|$)", bname):
            return sid
    for sid in sorted_sids:
        if re.match(rf"^{re.escape(sid)}(?:[_\-.]|$)", bname, flags=re.IGNORECASE):
            return sid
    return None


def _classify_fastq_mate(bname: str, matched_sid: str) -> Literal["R1", "R2"]:
    stem = re.sub(r"\.(?:fastq|fq)(?:\.gz)?$", "", bname, flags=re.IGNORECASE)
    if matched_sid and stem[: len(matched_sid)].lower() == matched_sid.lower():
        tail = stem[len(matched_sid) :]
    else:
        tail = stem
    if re.search(r"(?:^|[_\-.])R2(?:[_\-.]|$)", tail, flags=re.IGNORECASE):
        return "R2"
    if re.search(r"(?:^|[_\-.])R1(?:[_\-.]|$)", tail, flags=re.IGNORECASE):
        return "R1"
    if re.search(r"(?:^|[_\-.])2(?:[_\-.]|$)", tail):
        return "R2"
    if re.search(r"(?:^|[_\-.])1(?:[_\-.]|$)", tail):
        return "R1"
    return "R1"


def _pair_fastqs_for_bundle(
    fastq_paths: list[str],
    samples: list[Any],
    fastq_md5s: dict[str, str],
) -> list[dict[str, Any]]:
    """Pair raw FASTQ paths into SamplesheetRow-compatible dicts when `cfg.samples` is absent."""
    active_samples = [s for s in samples if not s.excluded] or list(samples)
    by_sid: dict[str, tuple[list[str], list[str]]] = {s.sample_id: ([], []) for s in active_samples}
    sorted_sids = sorted(by_sid.keys(), key=len, reverse=True)

    for fp in fastq_paths:
        bname = Path(fp).name
        matched_sid = _match_sample_id_for_fastq(bname, sorted_sids)
        if matched_sid is None:
            continue
        if _classify_fastq_mate(bname, matched_sid) == "R2":
            by_sid[matched_sid][1].append(fp)
        else:
            by_sid[matched_sid][0].append(fp)

    rows: list[dict[str, Any]] = []
    for s in active_samples:
        r1_list, r2_list = by_sid.get(s.sample_id, ([], []))
        r1_list = sorted(r1_list, key=lambda p: (Path(p).name, p))
        r2_list = sorted(r2_list, key=lambda p: (Path(p).name, p))
        sid_clean = _sanitize_nf_sample_id(s.sample_id)
        if r1_list or r2_list:
            n_lanes = max(len(r1_list), len(r2_list))
            for i in range(n_lanes):
                f1 = (
                    r1_list[i]
                    if i < len(r1_list)
                    else (r1_list[0] if r1_list else f"{sid_clean}_R1.fastq.gz")
                )
                f2 = r2_list[i] if i < len(r2_list) else ""
                m1 = fastq_md5s.get(f1) if (r1_list and f1) else None
                m2 = fastq_md5s.get(f2) if f2 else None
                rows.append(
                    {
                        "sample": sid_clean,
                        "fastq_1": f1,
                        "fastq_2": f2,
                        "strandedness": "auto",
                        "condition": s.condition,
                        "batch": s.batch,
                        "sex": s.sex,
                        "md5_1": m1 if _is_valid_md5_hex(m1) else None,
                        "md5_2": m2 if _is_valid_md5_hex(m2) else None,
                    }
                )
        else:
            rows.append(
                {
                    "sample": sid_clean,
                    "fastq_1": f"{sid_clean}_R1.fastq.gz",
                    "fastq_2": f"{sid_clean}_R2.fastq.gz",
                    "strandedness": "auto",
                    "condition": s.condition,
                    "batch": s.batch,
                    "sex": s.sex,
                    "md5_1": None,
                    "md5_2": None,
                }
            )
    return rows


def export_nextflow_bundle(req: NextflowBundleExportRequest) -> NextflowBundleExportResponse:
    """
    Generate a complete Nextflow reproducibility bundle (`samplesheet.csv`,
    `params.json` conforming strictly to `pipeline/schema/params_contract.json`,
    `nextflow.config`, and exact `launch_command`).
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    cfg = req.pipeline_config or ds.upstream_pipeline_config
    up = ds.upstream_pipeline

    if "mode" in req.model_fields_set:
        eff_mode = req.mode
    elif cfg is not None:
        eff_mode = cfg.mode
    elif up is not None and up.mode in ("salmonflow_dsl2", "nfcore_rnaseq"):
        eff_mode = up.mode
    else:
        eff_mode = req.mode

    if "profile" in req.model_fields_set:
        eff_profile = req.profile
    elif cfg is not None:
        eff_profile = cfg.profile
    elif up is not None:
        eff_profile = up.profile
    else:
        eff_profile = req.profile

    salmon_params = (
        (cfg.salmon if cfg else None)
        or (up.salmon_params if up and up.salmon_params else None)
        or SalmonParams()
    )
    nfcore_params = (
        (cfg.nfcore if cfg else None)
        or (up.nfcore_params if up and up.nfcore_params else None)
        or NfCoreParams()
    )

    if cfg is not None and cfg.outdir and cfg.outdir.strip():
        outdir = cfg.outdir.strip()
    elif req.output_dir and req.output_dir.strip():
        outdir = str(Path(req.output_dir).expanduser().resolve() / "results")
    else:
        outdir = "./results"

    work_dir = (cfg.work_dir.strip() if cfg and cfg.work_dir and cfg.work_dir.strip() else None) or "./work"
    fasta_path = (cfg.fasta_path if cfg else None) or (up.reference_fasta if up else None)
    gtf_path = (cfg.gtf_path if cfg else None) or (up.reference_gtf if up else None) or ds.gtf_path
    salmon_index_dir = (cfg.salmon_index_dir if cfg else None) or (up.salmon_index if up else None)
    decoys_path = cfg.decoys_path if cfg else None

    samplesheet_rows: list[dict[str, Any]] = []
    if cfg is not None and cfg.samples:
        for fr in cfg.samples:
            m1 = fr.md5_1 or ds.fastq_md5s.get(fr.fastq_1)
            m2 = fr.md5_2 or (ds.fastq_md5s.get(fr.fastq_2) if fr.fastq_2 else None)
            samplesheet_rows.append(
                {
                    "sample": _sanitize_nf_sample_id(fr.sample_id),
                    "fastq_1": fr.fastq_1,
                    "fastq_2": fr.fastq_2 or "",
                    "strandedness": fr.strandedness,
                    "condition": fr.condition,
                    "batch": fr.batch,
                    "sex": fr.sex,
                    "md5_1": m1 if _is_valid_md5_hex(m1) else None,
                    "md5_2": m2 if _is_valid_md5_hex(m2) else None,
                }
            )
    else:
        samplesheet_rows = _pair_fastqs_for_bundle(
            fastq_paths=list(ds.raw_fastq_paths or []),
            samples=ds.samples,
            fastq_md5s=dict(ds.fastq_md5s or {}),
        )

    csv_buf = io.StringIO()
    writer = csv.writer(csv_buf, lineterminator="\n")
    writer.writerow(["sample", "fastq_1", "fastq_2", "strandedness"])
    for row in samplesheet_rows:
        writer.writerow([row["sample"], row["fastq_1"], row["fastq_2"], row["strandedness"]])
    samplesheet_csv = csv_buf.getvalue()

    eff_species = cfg.species if cfg is not None else ds.species
    params_payload: dict[str, Any] = {
        "run_id": cfg.run_id if cfg and cfg.run_id else f"seqanalyst_{ds.dataset_id}",
        "mode": eff_mode,
        "profile": eff_profile,
        "samplesheet_path": "samplesheet.csv",
        "outdir": outdir,
        "work_dir": work_dir,
        "fasta_path": fasta_path,
        "gtf_path": gtf_path,
        "salmon_index_dir": salmon_index_dir,
        "decoys_path": decoys_path,
        "salmon": salmon_params.model_dump(),
        "nfcore": nfcore_params.model_dump(),
        "resume": bool(cfg.resume) if cfg is not None else False,
        "dry_run": bool(cfg.dry_run) if cfg is not None else False,
    }
    if eff_species in ("human", "mouse"):
        params_payload["species"] = eff_species
    if samplesheet_rows:
        params_payload["samplesheet"] = samplesheet_rows

    params_json = json.dumps(params_payload, indent=2) + "\n"

    cpu_budget = max(1, int(cfg.cpu_budget)) if cfg is not None else 4
    ram_budget_mb = max(512, int(cfg.ram_budget_mb)) if cfg is not None else 8192
    any_pe = any(bool(r.get("fastq_2")) for r in samplesheet_rows)
    n_files = max(1, len(samplesheet_rows) * (2 if any_pe else 1))
    fastp_cpus = min(8, cpu_budget)
    fastqc_cpus = max(1, min(n_files, cpu_budget, ram_budget_mb // 250))
    fastqc_mem_mb = max(250, min(2048, ram_budget_mb // fastqc_cpus))
    salmon_cpus = cpu_budget
    docker_img = (cfg.docker_image if cfg and cfg.docker_image else None) or "seqanalyst-pipeline:latest"

    nextflow_config = f"""// SeqAnalyst Phase 3 Reproducibility Nextflow Configuration
manifest {{
  name            = 'seqanalyst/upstream-rnaseq'
  description     = 'Reproducible Nextflow DSL2 configuration exported by SeqAnalyst v1.0.0'
  version         = '1.0.0'
  nextflowVersion = '>=23.10.0'
}}

params {{
  input            = 'samplesheet.csv'
  outdir           = {json.dumps(outdir)}
  salmon_kmer      = {salmon_params.kmerSize}
  salmon_libtype   = {json.dumps(salmon_params.libType)}
  gc_bias          = {'true' if salmon_params.gcBias else 'false'}
  seq_bias         = {'true' if salmon_params.seqBias else 'false'}
  min_score_frac   = {salmon_params.minScoreFraction}
}}

process {{
  cpus   = {min(2, cpu_budget)}
  memory = '{min(4096, ram_budget_mb)}.MB'
  container = {json.dumps(docker_img)}

  withName: 'FASTQC' {{
    cpus   = {fastqc_cpus}
    memory = '{fastqc_mem_mb * fastqc_cpus}.MB'
  }}
  withName: 'FASTP' {{
    cpus   = {fastp_cpus}
    memory = '{min(4096, ram_budget_mb)}.MB'
  }}
  withName: 'SALMON_QUANT' {{
    cpus   = {salmon_cpus}
    memory = '{ram_budget_mb}.MB'
  }}
  withName: 'TXIMPORT' {{
    cpus   = 1
    memory = '{min(4096, ram_budget_mb)}.MB'
  }}
  withName: 'MULTIQC' {{
    cpus   = 1
    memory = '{min(2048, ram_budget_mb)}.MB'
  }}
}}

profiles {{
  docker {{
    docker.enabled      = true
    singularity.enabled = false
    podman.enabled      = false
    apptainer.enabled   = false
  }}
  podman {{
    podman.enabled      = true
    docker.enabled      = false
    singularity.enabled = false
  }}
  singularity {{
    singularity.enabled    = true
    singularity.autoMounts = true
    docker.enabled         = false
  }}
  apptainer {{
    apptainer.enabled    = true
    apptainer.autoMounts = true
    docker.enabled       = false
  }}
  conda {{
    conda.enabled       = true
    docker.enabled      = false
  }}
}}

trace {{
  enabled   = true
  overwrite = true
  file      = "${{params.outdir}}/pipeline_info/execution_trace.txt"
}}
"""

    nf_prof = "docker" if eff_profile == "direct_docker" else eff_profile
    if eff_mode == "nfcore_rnaseq":
        launch_command = (
            f"nextflow run nf-core/rnaseq -r {shlex.quote(nfcore_params.release)} "
            f"-profile {nf_prof} -c nextflow.config -params-file params.json "
            f"--input samplesheet.csv --outdir {shlex.quote(outdir)} "
            f"--aligner {nfcore_params.aligner}"
        )
        if nfcore_params.skipAlignment:
            launch_command += " --skip_alignment"
        if nfcore_params.extraSalmonArgs.strip():
            launch_command += f" --extra_salmon_args {shlex.quote(nfcore_params.extraSalmonArgs.strip())}"
        launch_command += " -resume"
    else:
        launch_command = (
            f"nextflow run pipeline/main.nf -profile {nf_prof} -c nextflow.config "
            f"-params-file params.json --input samplesheet.csv --outdir {shlex.quote(outdir)} -resume"
        )

    written_files: list[str] = []
    if req.output_dir and req.output_dir.strip():
        out_dir = Path(req.output_dir).expanduser().resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        ss_file = out_dir / "samplesheet.csv"
        pr_file = out_dir / "params.json"
        nc_file = out_dir / "nextflow.config"
        ss_file.write_text(samplesheet_csv, encoding="utf-8")
        pr_file.write_text(params_json, encoding="utf-8")
        nc_file.write_text(nextflow_config, encoding="utf-8")
        written_files = [str(ss_file), str(pr_file), str(nc_file)]

    return NextflowBundleExportResponse(
        samplesheet_csv=samplesheet_csv,
        params_json=params_json,
        nextflow_config=nextflow_config,
        launch_command=launch_command,
        written_files=written_files,
    )


def _unique_sheet_name(base: str, existing: set[str]) -> str:
    clean = "".join(c if c not in '[]:*?/\\' else "_" for c in base)[:31]
    if clean not in existing:
        existing.add(clean)
        return clean
    idx = 2
    while True:
        suffix = f"_{idx}"
        cand = f"{clean[:31 - len(suffix)]}{suffix}"
        if cand not in existing:
            existing.add(cand)
            return cand
        idx += 1


def _md5_file(path: Path) -> str:
    h = hashlib.md5()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def export_supplementary_workbook(req: SupplementaryExportRequest) -> SupplementaryExportResult:
    """
    Generate publication-formatted `Supplementary_Data_RNAseq.xlsx` with tabs:
    - `README_Methods_Parameters`
    - `Sample_QC_Health`
    - `Full_DESeq2_<Contrast>`
    - `GSEA_Pathways_Themes`
    - `TF_Pathway_Activities`
    - `Validation_Shortlist_&_HK`
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    out_path = Path(req.output_path).expanduser().resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    analysis_ids = list(req.analysis_ids)
    if not analysis_ids and ds.default_analysis_id:
        analysis_ids = [ds.default_analysis_id]
    primary_aid = analysis_ids[0] if analysis_ids else None

    gsea_id = req.gsea_id
    if not gsea_id and primary_aid:
        for gid_k, gst in REGISTRY.gsea_results.items():
            if gst.result.analysis_id == primary_aid:
                gsea_id = gid_k
                break

    wb = openpyxl.Workbook()
    default_ws = wb.active
    sheet_names: list[str] = []
    row_counts: dict[str, int] = {}
    used_names: set[str] = set()

    def add_sheet(raw_name: str, cols: list[str], rows: list[list[object]]) -> None:
        sname = _unique_sheet_name(raw_name, used_names)
        cnt = _write_df_to_sheet(wb, sname, cols, rows)
        sheet_names.append(sname)
        row_counts[sname] = cnt

    # 1. README_Methods_Parameters
    txt_res = export_manuscript_text(
        SubmissionExportRequest(
            dataset_id=req.dataset_id,
            analysis_id=primary_aid,
            gsea_id=gsea_id,
            output_dir=str(out_path.parent),
        )
    )
    vers = _software_versions()
    readme_rows: list[list[object]] = [
        ["Dataset Name", ds.name],
        ["Species", ds.species],
        ["Source Type", ds.source_type],
        ["Samples Total", len(ds.samples)],
        ["Samples Active", sum(1 for s in ds.samples if not s.excluded)],
        ["Genes After Hygiene", ds.n_genes_after_hygiene],
        ["Generated UTC", _utc_now_iso()],
        ["Software Versions", "; ".join(f"{k}={v}" for k, v in vers.items())],
        ["Methods Summary", txt_res.methods_text],
        ["Results Summary", txt_res.results_text],
    ]
    if primary_aid and primary_aid in REGISTRY.deseq_analyses:
        dr = REGISTRY.get_deseq(primary_aid).result
        readme_rows.extend(
            [
                ["Primary Contrast", dr.contrast.name],
                ["Design Formula", dr.fit_summary.design_formula],
                ["Fit Mode", dr.fit_summary.fit_mode],
                ["Contrast Orientation", dr.fit_summary.contrast_orientation_label],
                ["Significance Thresholds", f"FDR < {dr.alpha}, |log2FC| >= {dr.display_lfc_cutoff}"],
            ]
        )
    for idx_c, cit in enumerate(txt_res.citations, start=1):
        readme_rows.append([f"Reference {idx_c}", cit])
    add_sheet("README_Methods_Parameters", ["Field", "Value"], readme_rows)

    # 2. Sample_QC_Health
    if req.include_health_qc:
        health = REGISTRY.get_health_scorecard(req.dataset_id)
        if health is None and ((ds.counts_df is not None and not ds.counts_df.empty) or (ds.external_norm_df is not None and not ds.external_norm_df.empty)):
            health = run_health_scorecard(
                HealthScorecardRequest(dataset_id=req.dataset_id, analysis_id=primary_aid)
            )
        if health is not None:
            sex_map = {r.sample_id: r for r in health.sex_concordance.rows}
            cont_map = {r.sample_id: r for r in health.contamination.rows}
            qc_rows: list[list[object]] = []
            for s in ds.samples:
                sx = sex_map.get(s.sample_id)
                ct = cont_map.get(s.sample_id)
                qc_rows.append(
                    [
                        s.sample_id,
                        s.condition,
                        s.batch or "",
                        s.sex or "",
                        sx.inferred_sex if sx else "Unknown",
                        sx.concordant if sx else True,
                        ct.total_counts if ct else 0.0,
                        ct.detected_genes if ct else 0,
                        ct.mt_pct if ct else 0.0,
                        ct.rrna_pct if ct else 0.0,
                        ct.hemoglobin_pct if ct else 0.0,
                        ct.top5_pct if ct else 0.0,
                        ";".join(ct.top5_genes) if ct else "",
                        "; ".join(ct.alerts) if ct else "",
                    ]
                )
            for vp in health.variance_partitioning.factors:
                qc_rows.append(
                    [
                        f"[VariancePartition:{vp.factor}]",
                        f"mean={vp.mean_pct:.2f}%",
                        f"median={vp.median_pct:.2f}%",
                        f"q25={vp.q25_pct:.2f}%",
                        f"q75={vp.q75_pct:.2f}%",
                        health.variance_partitioning.add_batch_recommended,
                        vp.n_genes_evaluated,
                        0,
                        0.0,
                        0.0,
                        0.0,
                        0.0,
                        "",
                        health.variance_partitioning.recommendation_message or "",
                    ]
                )
            add_sheet(
                "Sample_QC_Health",
                [
                    "sample_id",
                    "condition",
                    "batch",
                    "declared_sex",
                    "inferred_sex",
                    "sex_concordant",
                    "total_counts",
                    "detected_genes",
                    "mt_pct",
                    "rrna_pct",
                    "hemoglobin_pct",
                    "top5_pct",
                    "top5_genes",
                    "alerts",
                ],
                qc_rows,
            )

    # 3. Full_DESeq2_<Contrast>
    for aid in analysis_ids:
        if aid not in REGISTRY.deseq_analyses:
            continue
        dr = REGISTRY.get_deseq(aid).result
        tab_name = f"Full_DESeq2_{dr.contrast.id}".replace(" ", "_")
        de_rows = [
            [
                r.gene_id,
                r.symbol,
                r.biotype or "",
                r.baseMean,
                r.log2FoldChange,
                r.log2FoldChange_shrunk if r.log2FoldChange_shrunk is not None else "",
                r.lfcSE,
                r.stat,
                r.pvalue,
                r.padj,
                r.cooks_max if r.cooks_max is not None else "",
                r.dispersion if r.dispersion is not None else "",
                r.pi_score,
                r.direction,
            ]
            for r in dr.rows
        ]
        add_sheet(
            tab_name,
            [
                "gene_id",
                "symbol",
                "biotype",
                "baseMean",
                "log2FoldChange",
                "log2FoldChange_shrunk",
                "lfcSE",
                "stat",
                "pvalue",
                "padj",
                "cooks_max",
                "dispersion",
                "pi_score",
                "direction",
            ],
            de_rows,
        )

    # 4. GSEA_Pathways_Themes
    if gsea_id and gsea_id in REGISTRY.gsea_results:
        gr = REGISTRY.get_gsea(gsea_id).result
        col_res = REGISTRY.get_gsea_collapse(gsea_id) or collapse_gsea_redundancy(
            GseaCollapseRequest(gsea_id=gsea_id)
        )
        theme_by_pw: dict[str, tuple[str, bool]] = {}
        for t in col_res.themes:
            for m_id in t.member_pathway_ids:
                theme_by_pw[m_id] = (t.theme_name, m_id == t.representative_pathway_id)

        gsea_rows = [
            [
                p.pathway_id,
                p.display_name,
                p.collection_id,
                p.size,
                p.es,
                p.nes,
                p.pval,
                p.padj,
                p.direction,
                p.leading_edge_count,
                ";".join(p.leading_edge_genes),
                theme_by_pw.get(p.pathway_id, ("Unclustered", False))[0],
                theme_by_pw.get(p.pathway_id, ("Unclustered", False))[1],
            ]
            for p in gr.pathways
        ]
        add_sheet(
            "GSEA_Pathways_Themes",
            [
                "pathway_id",
                "display_name",
                "collection_id",
                "size",
                "es",
                "nes",
                "pval",
                "padj",
                "direction",
                "leading_edge_count",
                "leading_edge_genes",
                "biological_theme",
                "is_theme_representative",
            ],
            gsea_rows,
        )

    # 5. TF_Pathway_Activities
    if req.include_mechanisms and primary_aid and primary_aid in REGISTRY.deseq_analyses:
        mech = REGISTRY.get_mechanisms_activity(primary_aid) or run_mechanisms_activity(
            MechanismsActivityRequest(dataset_id=req.dataset_id, analysis_id=primary_aid)
        )
        act_rows: list[list[object]] = []
        for tf in mech.tf_activities:
            act_rows.append(
                [
                    "TF_Regulon",
                    tf.tf_name,
                    tf.score,
                    tf.pval,
                    tf.padj,
                    tf.direction,
                    tf.n_targets,
                    ";".join(t.target for t in tf.targets[:15]),
                ]
            )
        for pw in mech.signaling_activities:
            act_rows.append(
                [
                    "Signaling_Pathway",
                    pw.pathway_name,
                    pw.score,
                    pw.pval,
                    pw.padj,
                    pw.direction,
                    pw.n_targets,
                    ";".join(t.target for t in pw.top_contributing_genes[:15]),
                ]
            )
        add_sheet(
            "TF_Pathway_Activities",
            [
                "category",
                "name",
                "ulm_score",
                "pval",
                "padj",
                "direction",
                "n_targets",
                "top_targets",
            ],
            act_rows,
        )

    # 6. Validation_Shortlist_&_HK
    if req.include_validation:
        val_rows: list[list[object]] = []
        if primary_aid and primary_aid in REGISTRY.deseq_analyses:
            sl = REGISTRY.get_validation_shortlist(primary_aid) or run_validation_shortlist(
                ValidationShortlistRequest(
                    dataset_id=req.dataset_id, analysis_id=primary_aid, gsea_id=gsea_id
                )
            )
            for c in sl.candidates:
                val_rows.append(
                    [
                        "Validation_Candidate",
                        c.rank,
                        c.gene_id,
                        c.symbol,
                        c.direction,
                        c.log2FoldChange,
                        c.padj,
                        c.baseMean,
                        c.within_group_cv_pct,
                        c.composite_score,
                        ",".join(c.functional_classes),
                        ";".join(c.supporting_pathways_or_tfs),
                        c.rationale,
                    ]
                )
        hk = REGISTRY.get_housekeeping(req.dataset_id)
        if hk is None and ((ds.counts_df is not None and not ds.counts_df.empty) or (ds.external_norm_df is not None and not ds.external_norm_df.empty)):
            hk = run_housekeeping_audit(
                HousekeepingRequest(dataset_id=req.dataset_id, analysis_id=primary_aid)
            )
        if hk is not None:
            for r in hk.rows:
                val_rows.append(
                    [
                        "RT-qPCR_Housekeeping",
                        r.rank,
                        r.gene_id,
                        r.symbol,
                        r.status,
                        r.log2fc,
                        r.padj,
                        r.mean_expression,
                        r.overall_cv_pct,
                        r.stability_score,
                        "Stable" if r.is_stable else "Unstable",
                        "",
                        r.warning_message or "Invariant reference candidate",
                    ]
                )
        if val_rows:
            add_sheet(
                "Validation_Shortlist_&_HK",
                [
                    "section",
                    "rank",
                    "gene_id",
                    "symbol",
                    "direction_or_status",
                    "log2FoldChange",
                    "padj",
                    "mean_expression",
                    "cv_pct",
                    "score",
                    "classes_or_stability",
                    "supporting_pathways",
                    "notes",
                ],
                val_rows,
            )

    if default_ws is not None and len(wb.sheetnames) > 1:
        wb.remove(default_ws)
    wb.save(out_path)

    return SupplementaryExportResult(
        xlsx_path=str(out_path),
        sheet_names=sheet_names,
        row_counts=row_counts,
    )


def export_geo_pack(req: GeoPackExportRequest) -> GeoPackExportResult:
    """
    Generate NCBI GEO Submission Prep Pack:
    - processed counts matrix (`geo_processed_counts.tsv`)
    - optional processed TPM matrix (`geo_processed_tpm.tsv`)
    - MD5 checksum table (`checksums_md5.tsv`)
    - pre-filled GEO submission metadata workbook (`geo_submission_metadata.xlsx`)
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    out_dir = Path(req.output_dir).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    species_latin = {
        "human": "Homo sapiens",
        "mouse": "Mus musculus",
        "rat": "Rattus norvegicus",
        "zebrafish": "Danio rerio",
    }.get(ds.species, ds.species)
    organism = req.organism or species_latin
    series_title = req.series_title or f"Bulk RNA-seq analysis of {ds.name}"

    included_files: list[str] = []

    # 1. Processed counts matrix
    counts_path = out_dir / "geo_processed_counts.tsv"
    if ds.counts_df is not None and not ds.counts_df.empty:
        ds.counts_df.to_csv(counts_path, sep="\t", index_label="gene_id")
    elif ds.external_norm_df is not None and not ds.external_norm_df.empty:
        ds.external_norm_df.to_csv(counts_path, sep="\t", index_label="gene_id")
    elif ds.external_de_df is not None and not ds.external_de_df.empty:
        ds.external_de_df.to_csv(counts_path, sep="\t", index=False)
    else:
        raise ValueError("No matrix available to export for GEO Submission Pack.")
    included_files.append(counts_path.name)

    # 2. Optional TPM matrix
    tpm_path_str: str | None = None
    tpm_path = out_dir / "geo_processed_tpm.tsv"
    if ds.abundance_tpm_df is not None and not ds.abundance_tpm_df.empty:
        ds.abundance_tpm_df.to_csv(tpm_path, sep="\t", index_label="gene_id")
        tpm_path_str = str(tpm_path)
        included_files.append(tpm_path.name)

    # 3. MD5 Checksum Table
    effective_fastqs = list(
        dict.fromkeys(req.raw_fastq_paths or ds.raw_fastq_paths or list(ds.fastq_md5s.keys()))
    )
    # Build unambiguous basename MD5 lookup from persisted dataset MD5s
    md5_name_counts: dict[str, int] = {}
    md5_by_name: dict[str, str] = {}
    for k, v in ds.fastq_md5s.items():
        if _is_valid_md5_hex(v):
            bname = Path(k).name
            md5_name_counts[bname] = md5_name_counts.get(bname, 0) + 1
            md5_by_name[bname] = v.strip().lower()

    md5_rows: list[tuple[str, str, int, str]] = []
    for fname in included_files:
        fpath = out_dir / fname
        md5_rows.append((fname, _md5_file(fpath), fpath.stat().st_size, "processed_matrix"))

    for raw_p in effective_fastqs:
        rp = Path(raw_p).expanduser()
        pre_md5 = ds.fastq_md5s.get(raw_p) or ds.fastq_md5s.get(str(rp))
        if not _is_valid_md5_hex(pre_md5) and md5_name_counts.get(rp.name) == 1:
            pre_md5 = md5_by_name[rp.name]
        if rp.is_file():
            digest = pre_md5.strip().lower() if _is_valid_md5_hex(pre_md5) else _md5_file(rp)  # type: ignore[union-attr]
            md5_rows.append((rp.name, digest, rp.stat().st_size, "raw_fastq"))
        elif _is_valid_md5_hex(pre_md5):
            md5_rows.append((rp.name, pre_md5.strip().lower(), 0, "raw_fastq"))  # type: ignore[union-attr]
        else:
            md5_rows.append((rp.name, "PENDING_MD5_COMPUTATION", 0, "raw_fastq"))

    md5_path = out_dir / "checksums_md5.tsv"
    with open(md5_path, "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, delimiter="\t")
        w.writerow(["filename", "md5_checksum", "size_bytes", "file_role"])
        for row in md5_rows:
            w.writerow(row)
    included_files.append(md5_path.name)

    # Resolve per-sample R1/R2 FASTQ filenames for GEO SAMPLES sheet
    sample_fastqs: dict[str, tuple[list[str], list[str]]] = {
        s.sample_id: ([], []) for s in ds.samples
    }
    if req.raw_fastq_paths:
        sorted_sids = sorted(sample_fastqs.keys(), key=len, reverse=True)
        for fp in effective_fastqs:
            bname = Path(fp).name
            matched_sid = _match_sample_id_for_fastq(bname, sorted_sids)
            if matched_sid is None:
                continue
            if _classify_fastq_mate(bname, matched_sid) == "R2":
                sample_fastqs[matched_sid][1].append(bname)
            else:
                sample_fastqs[matched_sid][0].append(bname)
    elif ds.upstream_pipeline_config is not None and ds.upstream_pipeline_config.samples:
        for fr in ds.upstream_pipeline_config.samples:
            pair = sample_fastqs.setdefault(fr.sample_id, ([], []))
            if fr.fastq_1:
                pair[0].append(Path(fr.fastq_1).name)
            if fr.fastq_2:
                pair[1].append(Path(fr.fastq_2).name)
    elif effective_fastqs:
        sorted_sids = sorted(sample_fastqs.keys(), key=len, reverse=True)
        for fp in effective_fastqs:
            bname = Path(fp).name
            matched_sid = _match_sample_id_for_fastq(bname, sorted_sids)
            if matched_sid is None:
                continue
            if _classify_fastq_mate(bname, matched_sid) == "R2":
                sample_fastqs[matched_sid][1].append(bname)
            else:
                sample_fastqs[matched_sid][0].append(bname)
    if req.raw_fastq_paths or (
        not (ds.upstream_pipeline_config is not None and ds.upstream_pipeline_config.samples)
        and effective_fastqs
    ):
        for r1s, r2s in sample_fastqs.values():
            r1s.sort()
            r2s.sort()

    # 4. Pre-filled GEO Metadata .xlsx
    meta_xlsx_path = out_dir / "geo_submission_metadata.xlsx"
    wb = openpyxl.Workbook()
    default_ws = wb.active

    _write_df_to_sheet(
        wb,
        "SERIES",
        ["Field", "Value"],
        [
            ["title", series_title],
            ["summary", f"Bulk RNA-seq dataset {ds.name} ({len(ds.samples)} samples, {organism})."],
            ["overall_design", f"Conditions: {', '.join(sorted({s.condition for s in ds.samples}))}."],
            ["contributor", "SeqAnalyst User"],
            ["organism", organism],
            ["processed_data_file_1", counts_path.name],
            ["processed_data_file_2", tpm_path.name if tpm_path_str else ""],
        ],
    )
    _write_df_to_sheet(
        wb,
        "SAMPLES",
        [
            "Sample_name",
            "title",
            "source_name",
            "organism",
            "characteristics: condition",
            "characteristics: batch",
            "characteristics: sex",
            "molecule",
            "processed_data_file",
            "raw_file",
            "raw_file_2",
        ],
        [
            [
                s.sample_id,
                f"{s.sample_id}_{s.condition}",
                ds.name,
                organism,
                s.condition,
                s.batch or "NA",
                s.sex or "Unknown",
                "total RNA",
                counts_path.name,
                ", ".join(sample_fastqs.get(s.sample_id, ([], []))[0]) or f"{s.sample_id}_R1.fastq.gz",
                ", ".join(sample_fastqs.get(s.sample_id, ([], []))[1]),
            ]
            for s in ds.samples
            if not s.excluded
        ],
    )
    _write_df_to_sheet(
        wb,
        "PROTOCOLS",
        ["Protocol", "Description"],
        [
            ["growth_protocol", "Standard experimental culture/treatment conditions."],
            ["extraction_protocol", "Total RNA extraction and poly-A / ribo-depleted library prep."],
            [
                "data_processing",
                (
                    f"Quantification & QC in SeqAnalyst v1.0.0 ({ds.source_type}); "
                    "DESeq2 median-of-ratios normalization and PyDESeq2 differential expression."
                ),
            ],
        ],
    )
    _write_df_to_sheet(
        wb,
        "PROCESSED_FILES",
        ["file_name", "file_type", "file_checksum_md5"],
        [[fn, role, md5] for fn, md5, _, role in md5_rows],
    )

    if default_ws is not None and len(wb.sheetnames) > 1:
        wb.remove(default_ws)
    wb.save(meta_xlsx_path)
    included_files.append(meta_xlsx_path.name)

    return GeoPackExportResult(
        output_dir=str(out_dir),
        processed_counts_path=str(counts_path),
        processed_tpm_path=tpm_path_str,
        md5_table_path=str(md5_path),
        metadata_xlsx_path=str(meta_xlsx_path),
        included_files=included_files,
    )


def export_layout_source_data(req: LayoutSourceDataRequest) -> SourceDataResponse:
    """
    Generate a Nature/Cell Source Data `.xlsx` workbook with 1 sheet per panel
    in `MultiPanelLayoutSpec`.
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    out_path = Path(req.output_path).expanduser().resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    aid = req.analysis_id or ds.default_analysis_id
    de_stored = REGISTRY.get_deseq(aid) if aid and aid in REGISTRY.deseq_analyses else None
    exp_stored = REGISTRY.get_exploratory(req.dataset_id)
    gsea_stored = (
        REGISTRY.get_gsea(req.gsea_id)
        if req.gsea_id and req.gsea_id in REGISTRY.gsea_results
        else None
    )

    wb = openpyxl.Workbook()
    default_ws = wb.active
    sheet_names: list[str] = []
    row_counts: dict[str, int] = {}
    used_names: set[str] = set()

    def add_sheet(raw_name: str, cols: list[str], rows: list[list[object]]) -> None:
        sname = _unique_sheet_name(raw_name, used_names)
        cnt = _write_df_to_sheet(wb, sname, cols, rows)
        sheet_names.append(sname)
        row_counts[sname] = cnt

    for slot in req.layout.panels:
        tag = slot.panel_tag.strip() or slot.slot_id
        ct = slot.chart_type
        sheet_base = f"Panel_{tag}_{ct}"

        if ct == "pca" and exp_stored is not None:
            pts = exp_stored.result.pca_points
            n_pcs = len(pts[0].scores) if pts else 0
            cols = ["sample_id", "condition", "batch", "sex"] + [f"PC{i + 1}" for i in range(n_pcs)]
            rows = [[p.sample_id, p.condition, p.batch or "", p.sex or ""] + p.scores for p in pts]
            add_sheet(sheet_base, cols, rows)
        elif ct in ("ma", "volcano") and de_stored is not None:
            rows = [
                [r.gene_id, r.symbol, r.baseMean, r.log2FoldChange, r.padj, r.stat, r.direction]
                for r in de_stored.result.rows
            ]
            add_sheet(sheet_base, ["gene_id", "symbol", "baseMean", "log2FoldChange", "padj", "stat", "direction"], rows)
        elif ct == "heatmap":
            try:
                hm = run_deg_heatmap(
                    DegHeatmapRequest(dataset_id=req.dataset_id, analysis_id=aid, top_n=50, custom_genes=req.custom_genes or None)
                )
                rows = [[hm.gene_ids[i], hm.symbols[i]] + hm.z_matrix[i] for i in range(len(hm.gene_ids))]
                add_sheet(sheet_base, ["gene_id", "symbol"] + hm.sample_ids, rows)
            except (ValueError, KeyError):
                add_sheet(sheet_base, ["info"], [["No heatmap data available"]])
        elif ct in ("gsea_dotplot", "gsea_mountain") and gsea_stored is not None:
            rows = [
                [p.pathway_id, p.display_name, p.size, p.nes, p.pval, p.padj, p.direction]
                for p in gsea_stored.result.pathways
            ]
            add_sheet(sheet_base, ["pathway_id", "display_name", "size", "nes", "pval", "padj", "direction"], rows)
        elif ct == "beeswarm":
            genes = req.custom_genes or ([r.symbol for r in de_stored.result.rows[:5]] if de_stored else [])
            if genes:
                expr = get_gene_expression(GeneExpressionRequest(dataset_id=req.dataset_id, analysis_id=aid, genes=genes))
                rows = [
                    [g.gene_id, g.symbol, sv.sample_id, sv.condition, sv.value]
                    for g in expr.genes
                    for sv in g.samples
                ]
                add_sheet(sheet_base, ["gene_id", "symbol", "sample_id", "condition", "value"], rows)
            else:
                add_sheet(sheet_base, ["info"], [["No genes selected"]])
        elif ct in ("sex_concordance", "contamination_bar", "variance_partitioning"):
            hc = REGISTRY.get_health_scorecard(req.dataset_id) or run_health_scorecard(
                HealthScorecardRequest(dataset_id=req.dataset_id, analysis_id=aid)
            )
            if ct == "sex_concordance":
                add_sheet(
                    sheet_base,
                    ["sample_id", "condition", "declared_sex", "inferred_sex", "xist_expr", "y_chr_expr", "concordant"],
                    [[r.sample_id, r.condition, r.declared_sex or "", r.inferred_sex, r.xist_expr, r.y_chr_expr, r.concordant] for r in hc.sex_concordance.rows],
                )
            elif ct == "contamination_bar":
                add_sheet(
                    sheet_base,
                    ["sample_id", "condition", "mt_pct", "rrna_pct", "hemoglobin_pct", "top5_pct", "other_pct"],
                    [[r.sample_id, r.condition, r.mt_pct, r.rrna_pct, r.hemoglobin_pct, r.top5_pct, r.other_pct] for r in hc.contamination.rows],
                )
            else:
                add_sheet(
                    sheet_base,
                    ["factor", "mean_pct", "median_pct", "q25_pct", "q75_pct"],
                    [[f.factor, f.mean_pct, f.median_pct, f.q25_pct, f.q75_pct] for f in hc.variance_partitioning.factors],
                )
        elif ct in ("dispersion_mean", "cooks_boxplot", "pvalue_histogram") and aid:
            diag = REGISTRY.get_deseq_diagnostics(aid) or run_deseq_diagnostics(
                DeseqDiagnosticsRequest(dataset_id=req.dataset_id, analysis_id=aid)
            )
            if ct == "dispersion_mean":
                add_sheet(
                    sheet_base,
                    ["gene_id", "symbol", "baseMean", "dispersion_raw", "dispersion_fitted", "dispersion_map"],
                    [[p.gene_id, p.symbol, p.baseMean, p.dispersion_raw, p.dispersion_fitted, p.dispersion_map] for p in diag.dispersion_points],
                )
            elif ct == "cooks_boxplot":
                add_sheet(
                    sheet_base,
                    ["sample_id", "condition", "min", "q25", "median", "q75", "max", "n_outliers"],
                    [[b.sample_id, b.condition, b.min, b.q25, b.median, b.q75, b.max, b.n_outliers] for b in diag.cooks_boxes],
                )
            else:
                add_sheet(
                    sheet_base,
                    ["bin_start", "bin_end", "count"],
                    [[b.bin_start, b.bin_end, b.count] for b in diag.pvalue_histogram],
                )
        elif ct in ("tf_lollipop", "signaling_activity") and aid:
            mech = REGISTRY.get_mechanisms_activity(aid) or run_mechanisms_activity(
                MechanismsActivityRequest(dataset_id=req.dataset_id, analysis_id=aid)
            )
            if ct == "tf_lollipop":
                add_sheet(
                    sheet_base,
                    ["tf_name", "score", "pval", "padj", "n_targets", "direction"],
                    [[t.tf_name, t.score, t.pval, t.padj, t.n_targets, t.direction] for t in mech.tf_activities],
                )
            else:
                add_sheet(
                    sheet_base,
                    ["pathway_name", "score", "pval", "padj", "n_targets", "direction"],
                    [[p.pathway_name, p.score, p.pval, p.padj, p.n_targets, p.direction] for p in mech.signaling_activities],
                )
        elif ct in ("enrichment_map", "cnetplot") and req.gsea_id:
            col = REGISTRY.get_gsea_collapse(req.gsea_id) or collapse_gsea_redundancy(
                GseaCollapseRequest(gsea_id=req.gsea_id)
            )
            if ct == "enrichment_map":
                add_sheet(
                    sheet_base,
                    ["pathway_id", "display_name", "nes", "padj", "theme_name", "x", "y"],
                    [[n.pathway_id, n.display_name, n.nes, n.padj, n.theme_name, n.x, n.y] for n in col.enrichment_map_nodes],
                )
            else:
                add_sheet(
                    sheet_base,
                    ["pathway_id", "gene_symbol", "log2fc"],
                    [[e.pathway_id, e.gene_symbol, e.log2fc] for e in col.cnet_edges],
                )
        elif ct == "ora_dotplot" and aid:
            ora = run_ora(OraRequest(dataset_id=req.dataset_id, analysis_id=aid))
            add_sheet(
                sheet_base,
                ["pathway_id", "display_name", "overlap_count", "pathway_size", "gene_ratio", "padj"],
                [[p.pathway_id, p.display_name, p.overlap_count, p.pathway_size, p.gene_ratio, p.padj] for p in ora.pathways],
            )
        elif ct == "celltype_heatmap":
            ct_res = REGISTRY.get_celltype(req.dataset_id) or run_celltype_check(
                CellTypeRequest(dataset_id=req.dataset_id)
            )
            add_sheet(
                sheet_base,
                ["cell_type", "category", "diff_score", "pval", "padj", "direction"],
                [[s.cell_type, s.category, s.diff_score, s.pval, s.padj, s.direction] for s in ct_res.shifts],
            )
        elif ct == "coexpression_trait":
            co = REGISTRY.get_coexpression(req.dataset_id) or run_coexpression(
                CoexpressionRequest(dataset_id=req.dataset_id)
            )
            add_sheet(
                sheet_base,
                ["module_id", "module_name", "trait", "correlation", "pvalue", "padj"],
                [[r.module_id, r.module_name, r.trait, r.correlation, r.pvalue, r.padj] for r in co.module_trait_rows],
            )
        elif ct == "housekeeping_stability":
            hk = REGISTRY.get_housekeeping(req.dataset_id) or run_housekeeping_audit(
                HousekeepingRequest(dataset_id=req.dataset_id, analysis_id=aid)
            )
            add_sheet(
                sheet_base,
                ["rank", "symbol", "overall_cv_pct", "abs_log2fc", "padj", "stability_score", "status"],
                [[r.rank, r.symbol, r.overall_cv_pct, r.abs_log2fc, r.padj, r.stability_score, r.status] for r in hk.rows],
            )
        elif ct == "quadrant_scatter" and aid and req.analysis_id_b:
            qd = compare_quadrant(
                QuadrantCompareRequest(dataset_id=req.dataset_id, analysis_id_a=aid, analysis_id_b=req.analysis_id_b)
            )
            add_sheet(
                sheet_base,
                ["gene_id", "symbol", "lfc_a", "lfc_b", "padj_a", "padj_b", "category"],
                [[p.gene_id, p.symbol, p.lfc_a, p.lfc_b, p.padj_a, p.padj_b, p.category] for p in qd.points],
            )
        elif ct == "upset_venn":
            aids = [k for k, st in REGISTRY.deseq_analyses.items() if st.result.dataset_id == req.dataset_id][:6]
            if len(aids) >= 2:
                ov = compare_contrast_overlap(ContrastOverlapRequest(dataset_id=req.dataset_id, analysis_ids=aids))
                add_sheet(
                    sheet_base,
                    ["bucket_id", "contrast_names", "count", "genes"],
                    [[b.bucket_id, "; ".join(b.contrast_names), b.count, ";".join(b.genes[:100])] for b in ov.buckets],
                )
            else:
                add_sheet(sheet_base, ["info"], [["Run at least 2 contrasts to export overlap source data"]])
        elif ct == "salmon_mapping_qc" and ds.salmon_mapping_stats:
            rows = [
                [
                    s.sample_id,
                    s.condition or "",
                    s.num_processed,
                    s.num_mapped,
                    s.percent_mapped,
                    s.num_decoy_fragments if s.num_decoy_fragments is not None else "",
                    s.percent_trimmed if s.percent_trimmed is not None else "",
                    s.raw_reads if s.raw_reads is not None else "",
                    s.trimmed_reads if s.trimmed_reads is not None else "",
                    s.library_type or "",
                    s.salmon_version or "",
                ]
                for s in ds.salmon_mapping_stats
            ]
            add_sheet(
                sheet_base,
                [
                    "sample_id",
                    "condition",
                    "num_processed",
                    "num_mapped",
                    "percent_mapped",
                    "num_decoy_fragments",
                    "percent_trimmed",
                    "raw_reads",
                    "trimmed_reads",
                    "library_type",
                    "salmon_version",
                ],
                rows,
            )
        else:
            add_sheet(sheet_base, ["panel_tag", "chart_type"], [[tag, ct]])

    if default_ws is not None and len(wb.sheetnames) > 1:
        wb.remove(default_ws)
    wb.save(out_path)

    return SourceDataResponse(
        xlsx_path=str(out_path),
        sheet_names=sheet_names,
        row_counts=row_counts,
    )


def export_reviewer_defense(req: ReviewerDefenseRequest) -> ReviewerDefenseResponse:
    """
    Generate deterministic, evidence-backed Reviewer #2 Defense Q&As plus
    ready-to-paste Data & Code Availability statements.
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    aid = req.analysis_id or ds.default_analysis_id
    de_stored = REGISTRY.get_deseq(aid) if aid and aid in REGISTRY.deseq_analyses else None
    de_res = de_stored.result if de_stored is not None else None

    gsea_id = req.gsea_id
    if not gsea_id and aid:
        for gid_k, gst in REGISTRY.gsea_results.items():
            if gst.result.analysis_id == aid:
                gsea_id = gid_k
                break
    gsea_res = REGISTRY.get_gsea(gsea_id).result if gsea_id and gsea_id in REGISTRY.gsea_results else None

    health = REGISTRY.get_health_scorecard(req.dataset_id)
    if health is None and ((ds.counts_df is not None and not ds.counts_df.empty) or (ds.external_norm_df is not None and not ds.external_norm_df.empty)):
        health = run_health_scorecard(
            HealthScorecardRequest(dataset_id=req.dataset_id, analysis_id=aid)
        )

    diag = REGISTRY.get_deseq_diagnostics(aid) if aid else None
    if diag is None and aid and aid in REGISTRY.deseq_analyses:
        diag = run_deseq_diagnostics(DeseqDiagnosticsRequest(dataset_id=req.dataset_id, analysis_id=aid))

    hk = REGISTRY.get_housekeeping(req.dataset_id)
    if hk is None and ((ds.counts_df is not None and not ds.counts_df.empty) or (ds.external_norm_df is not None and not ds.external_norm_df.empty)):
        hk = run_housekeeping_audit(HousekeepingRequest(dataset_id=req.dataset_id, analysis_id=aid))

    up = ds.upstream_pipeline
    map_stats = list(ds.salmon_mapping_stats or (up.mapping_stats if up else []) or [])
    r_used, r_mode, r_vers = _detect_r_bridge_context(ds, de_stored)

    points: list[ReviewerDefensePoint] = []

    # 0. Upstream Read QC, Trimming & Salmon Mapping Rate (when upstream pipeline exists)
    if up is not None or bool(map_stats):
        if map_stats:
            pcts = [s.percent_mapped for s in map_stats]
            mean_map = float(np.mean(pcts))
            min_map = float(min(pcts))
            max_map = float(max(pcts))
            n_below_70 = sum(1 for p in pcts if p < 70.0)
            n_below_50 = sum(1 for p in pcts if p < 50.0)
            trimmed_vals = [s.percent_trimmed for s in map_stats if s.percent_trimmed is not None]
            trim_clause = (
                f"fastp adapter/quality trimming removed a mean of {float(np.mean(trimmed_vals)):.2f}% reads prior to quantification; "
                if trimmed_vals
                else ""
            )
            wf_mode = up.mode if up is not None else "salmonflow_dsl2"
            pt_status = "strong" if min_map >= 70.0 else ("caution" if min_map >= 50.0 else "action_needed")
            metrics_map: dict[str, str] = {
                "samples_quantified": str(len(map_stats)),
                "mean_mapping_pct": f"{mean_map:.1f}%",
                "min_mapping_pct": f"{min_map:.1f}%",
                "max_mapping_pct": f"{max_map:.1f}%",
                "pipeline_mode": wf_mode,
            }
            if trimmed_vals:
                metrics_map["mean_trimmed_pct"] = f"{float(np.mean(trimmed_vals)):.2f}%"
            points.append(
                ReviewerDefensePoint(
                    topic="Upstream Read QC, Trimming & Salmon Mapping Rate",
                    reviewer_concern="Were raw FASTQ read quality, adapter trimming, and alignment/pseudo-alignment rates verified across all samples?",
                    response_text=(
                        f"All {len(map_stats)} samples were processed end-to-end via {wf_mode}: FastQC/MultiQC audited raw read quality, "
                        + trim_clause
                        + f"and Salmon selective/pseudo-alignment achieved a mean mapping rate of {mean_map:.1f}% "
                        f"(min {min_map:.1f}%, max {max_map:.1f}%; {n_below_70} sample(s) < 70%, {n_below_50} sample(s) < 50%)."
                    ),
                    evidence_metrics=metrics_map,
                    status=pt_status,  # type: ignore[arg-type]
                )
            )
        else:
            wf_mode = up.mode if up is not None else "salmonflow_dsl2"
            points.append(
                ReviewerDefensePoint(
                    topic="Upstream Read QC, Trimming & Salmon Mapping Rate",
                    reviewer_concern="Were raw FASTQ read quality, adapter trimming, and alignment/pseudo-alignment rates verified across all samples?",
                    response_text=(
                        f"Upstream quantification was tracked via {wf_mode} (profile `{up.profile if up else 'docker'}`) "
                        "with full tool provenance and MultiQC report linkage."
                    ),
                    evidence_metrics={"pipeline_mode": wf_mode},
                    status="strong",
                )
            )

    # 1. Batch & Confounding
    if health is not None:
        vp = health.variance_partitioning
        gd = health.design_guardrails
        batch_included = de_res is not None and "batch" in de_res.fit_summary.design_formula
        batch_status = (
            "strong"
            if (gd.design_full_rank and not gd.confounded_pairs and (vp.batch_variance_pct < 15.0 or batch_included))
            else "action_needed"
        )
        points.append(
            ReviewerDefensePoint(
                topic="Batch Effects & Design Matrix Rank",
                reviewer_concern="Could technical batch variation or covariate confounding explain the observed differential expression?",
                response_text=(
                    f"Linear-model variance partitioning across top variable genes quantified batch contribution at "
                    f"{vp.batch_variance_pct:.1f}% and condition contribution at {vp.condition_variance_pct:.1f}%. "
                    + (
                        f"We explicitly modeled batch in the DESeq2 design (`{de_res.fit_summary.design_formula}`), "
                        "which achieved full matrix rank "
                        if batch_included and de_res is not None
                        else (
                            "Consider adding `+ batch` to the DESeq2 design formula before final submission. "
                            if vp.add_batch_recommended
                            else "Batch variance was below the 15% action threshold. "
                        )
                    )
                    + f"(rank {gd.matrix_rank}/{gd.n_columns}, confounded pairs: {len(gd.confounded_pairs)})."
                ),
                evidence_metrics={
                    "batch_variance_pct": f"{vp.batch_variance_pct:.1f}%",
                    "condition_variance_pct": f"{vp.condition_variance_pct:.1f}%",
                    "design_full_rank": str(gd.design_full_rank),
                },
                status=batch_status,  # type: ignore[arg-type]
            )
        )

        # 2. Sample Integrity & Contamination
        sx = health.sex_concordance
        ct = health.contamination
        integrity_ok = sx.n_mismatches == 0 and len(ct.flagged_samples) == 0
        points.append(
            ReviewerDefensePoint(
                topic="Sample Integrity, Sex Concordance & Contamination",
                reviewer_concern="How did you verify that no samples were mislabeled, swapped, or degraded/contaminated?",
                response_text=(
                    f"Expression of sex-determination markers (XIST vs. Y-linked DDX3Y/UTY/KDM5D/RPS4Y1) showed "
                    f"{sx.n_mismatches} mismatch(es) across {sx.n_male_inferred} Male and {sx.n_female_inferred} Female samples. "
                    f"Library composition audits confirmed low mitochondrial (mean {ct.mean_mt_pct:.1f}%, max {ct.max_mt_pct:.1f}%), "
                    f"ribosomal/rRNA (mean {ct.mean_rrna_pct:.1f}%), and hemoglobin (mean {ct.mean_hemoglobin_pct:.2f}%) fractions."
                ),
                evidence_metrics={
                    "sex_mismatches": str(sx.n_mismatches),
                    "mean_mt_pct": f"{ct.mean_mt_pct:.1f}%",
                    "mean_hb_pct": f"{ct.mean_hemoglobin_pct:.2f}%",
                },
                status="strong" if integrity_ok else "caution",
            )
        )

    # 3. Single-replicate Outliers & LOO Fragility
    if de_res is not None and diag is not None:
        frag_syms = [f.symbol for f in diag.fragile_degs if f.is_fragile][:5]
        de_tool_label = "Bioconductor DESeq2" if r_used else "PyDESeq2"
        points.append(
            ReviewerDefensePoint(
                topic="Single-Replicate Outliers & Leave-One-Out Robustness",
                reviewer_concern="Are significant DEGs driven by single-sample outlier spikes?",
                response_text=(
                    f"{de_tool_label} applied Cook's distance outlier filtering (99% F threshold = {diag.cooks_threshold:.2f}) "
                    f"alongside leave-one-out Negative Binomial GLM jackknife sensitivity across {diag.n_genes_evaluated_loo} top DEGs. "
                    + (
                        f"{diag.n_fragile_degs} fragile DEG(s) ({', '.join(frag_syms)}) were flagged as single-replicate dependent "
                        "and excluded from downstream wet-lab validation prioritization."
                        if diag.n_fragile_degs > 0
                        else "Zero top DEGs lost significance upon dropping any single biological replicate."
                    )
                ),
                evidence_metrics={
                    "genes_evaluated_loo": str(diag.n_genes_evaluated_loo),
                    "n_fragile_degs": str(diag.n_fragile_degs),
                    "cooks_threshold": f"{diag.cooks_threshold:.2f}",
                },
                status="strong" if diag.n_fragile_degs <= 2 else "caution",
            )
        )

    # 4. Differential Expression & Multiple Testing
    if de_res is not None:
        fs = de_res.fit_summary
        de_engine_desc = (
            f"Bioconductor DESeq2{' v' + r_vers['DESeq2'] if 'DESeq2' in r_vers else ''}"
            if r_used
            else "PyDESeq2"
        )
        points.append(
            ReviewerDefensePoint(
                topic="Differential Expression Fit & Multiple Testing Control",
                reviewer_concern="How were dispersion, fold-change shrinkage, and multiple-testing correction handled?",
                response_text=(
                    f"Differential expression was computed with {de_engine_desc} in {fs.fit_mode} fit mode "
                    f"({fs.n_samples_total} samples; design `{fs.design_formula}`; {fs.contrast_orientation_label}), "
                    f"testing {fs.n_genes_tested:,} genes after filtering {fs.n_genes_filtered_low_count:,} low-count features. "
                    f"Benjamini-Hochberg FDR control (alpha = {de_res.alpha}, |log2FC| >= {de_res.display_lfc_cutoff}) "
                    f"with {fs.shrinkage_method} yielded {de_res.n_up} up-regulated and {de_res.n_down} down-regulated DEGs."
                ),
                evidence_metrics={
                    "fit_mode": fs.fit_mode,
                    "n_up": str(de_res.n_up),
                    "n_down": str(de_res.n_down),
                },
                status="strong",
            )
        )

    # 5. GSEA Redundancy & Orientation
    if gsea_res is not None:
        col = REGISTRY.get_gsea_collapse(gsea_res.gsea_id) or collapse_gsea_redundancy(
            GseaCollapseRequest(gsea_id=gsea_res.gsea_id)
        )
        gsea_tool_label = "Bioconductor fgsea" if r_used else "GSEApy"
        points.append(
            ReviewerDefensePoint(
                topic="Pathway Redundancy & Contrast Orientation",
                reviewer_concern="Are enriched pathways redundant gene-set overlaps or affected by arbitrary ranking cutoffs?",
                response_text=(
                    f"Preranked multilevel GSEA ({gsea_tool_label}, {gsea_res.n_perm:,} permutations, seed = {gsea_res.seed}) ranked all "
                    f"{gsea_res.n_ranked_genes:,} genes by `{gsea_res.ranking_metric}` ({gsea_res.contrast_orientation_label}), "
                    f"identifying {gsea_res.n_significant} significant pathways in {gsea_res.collection_id}. "
                    f"Leading-edge Jaccard clustering (>= {col.jaccard_threshold:.2f}) collapsed these into {col.n_themes} "
                    "non-redundant Biological Themes."
                ),
                evidence_metrics={
                    "gsea_significant": str(gsea_res.n_significant),
                    "biological_themes": str(col.n_themes),
                    "ranking_metric": gsea_res.ranking_metric,
                },
                status="strong",
            )
        )

    # 6. RT-qPCR Validation Controls
    if hk is not None and hk.rows:
        rec = ", ".join(hk.recommended_controls[:3]) or "none"
        uns = ", ".join(hk.unstable_controls) or "none"
        points.append(
            ReviewerDefensePoint(
                topic="RT-qPCR Reference Gene Selection",
                reviewer_concern="Were RT-qPCR housekeeping genes verified to remain invariant under treatment?",
                response_text=(
                    f"Dataset-specific auditing of canonical housekeeping genes identified {rec} as invariant reference controls "
                    f"(low CV% and non-significant differential expression). "
                    + (
                        f"Conversely, {uns} exhibited significant expression shifts and were explicitly excluded as normalizers."
                        if hk.unstable_controls
                        else "No canonical housekeeping genes showed significant differential drift."
                    )
                ),
                evidence_metrics={
                    "recommended_controls": rec,
                    "unstable_controls": uns,
                },
                status="strong",
            )
        )

    acc = req.repository_accession or "GSEXXXXXX (NCBI GEO)"
    data_avail = (
        f"Processed count matrices, sample metadata, and differential expression tables generated in this study "
        f"have been prepared in MIAME/MINSEQE-compliant NCBI GEO submission format (accession: {acc}), "
        f"accompanied by MD5 checksums and the full Supplementary Data workbook (`Supplementary_Data_RNAseq.xlsx`)."
    )
    if ds.fastq_md5s or ds.raw_fastq_paths:
        n_md5 = len(ds.fastq_md5s)
        n_fq = len(ds.raw_fastq_paths) or n_md5
        data_avail += (
            f" Verified raw FASTQ MD5 checksums ({n_md5} checksum(s) across {n_fq} FASTQ file(s)) "
            "are bundled in `checksums_md5.tsv` alongside per-sample R1/R2 filenames in `geo_submission_metadata.xlsx`."
        )
    vers = _software_versions()
    code_avail = (
        f"All analyses were executed reproducibly using SeqAnalyst v{vers['seqanalyst']} (MIT License) with "
        f"PyDESeq2 v{vers['pydeseq2']}, GSEApy v{vers['gseapy']}, decoupler v{vers['decoupler']}, SciPy v{vers['scipy']}, "
        f"and statsmodels v{vers['statsmodels']}. Complete parameter provenance (`seqanalyst_provenance.json`), "
        "headless batch CLI invocation, and executable R/Python reproduction scripts are archived with the submission."
    )
    if up is not None:
        fq_v = up.tool_versions.get("fastqc", "0.12.1")
        fp_v = up.tool_versions.get("fastp", "1.3.6")
        sl_v = up.tool_versions.get("salmon", "2.11.0")
        wf_name = "nf-core/rnaseq" if up.mode == "nfcore_rnaseq" else "SalmonFlow-DSL2"
        code_avail += (
            f" Upstream raw-FASTQ processing used Nextflow ({wf_name}, profile `{up.profile}`) with "
            f"FastQC v{fq_v}, fastp v{fp_v}, Salmon v{sl_v}, tximport, and MultiQC, archived as an executable "
            "Nextflow reproducibility bundle (`samplesheet.csv`, `params.json`, `nextflow.config`)."
        )
    if r_used:
        r_ver_s = r_vers.get("R", "4.4")
        d2_ver_s = r_vers.get("DESeq2", "Bioconductor")
        fg_ver_s = r_vers.get("fgsea", "Bioconductor")
        code_avail += (
            f" Optional Bioconductor R execution (mode `{r_mode or 'auto'}`, R {r_ver_s}) ran "
            f"DESeq2 ({d2_ver_s}), apeglm shrinkage, tximport, and fgsea ({fg_ver_s})."
        )

    md_lines = [f"# Reviewer #2 Defense Card — {ds.name}", ""]
    for idx, pt in enumerate(points, start=1):
        md_lines.append(f"## {idx}. {pt.topic} [{pt.status.upper()}]")
        md_lines.append(f"**Concern:** {pt.reviewer_concern}")
        md_lines.append(f"**Response:** {pt.response_text}")
        md_lines.append("")
    md_lines.extend(
        [
            "## Data Availability Statement",
            data_avail,
            "",
            "## Code Availability Statement",
            code_avail,
        ]
    )

    return ReviewerDefenseResponse(
        dataset_id=req.dataset_id,
        defense_points=points,
        data_availability_text=data_avail,
        code_availability_text=code_avail,
        combined_markdown="\n".join(md_lines),
    )

