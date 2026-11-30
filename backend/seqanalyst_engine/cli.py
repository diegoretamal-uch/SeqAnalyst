"""
Headless Batch CLI (`seqanalyst batch`) & `seqanalyst serve` dispatcher (Phase 2 R4).

Supports `seqanalyst batch --counts ... --design ... --out ...` or `--de ... --out ...`,
rendering publication figures (SVG/PDF/PNG at 300/600/1200 DPI), GSEA & DE tables,
`Supplementary_Data_RNAseq.xlsx`, and `provenance.json`.
"""

from __future__ import annotations

import argparse
import math
import shlex
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from seqanalyst_engine.deseq_runner import run_deseq
from seqanalyst_engine.exploratory import run_exploratory
from seqanalyst_engine.export_engine import (
    build_provenance,
    export_supplementary_workbook,
)
from seqanalyst_engine.gsea_engine import collapse_gsea_redundancy, run_gsea
from seqanalyst_engine.health_qc import run_health_scorecard
from seqanalyst_engine.io_parsers import import_external_de, import_matrix
from seqanalyst_engine.mechanisms import run_celltype_check, run_mechanisms_activity
from seqanalyst_engine.resources import set_assets_dir
from seqanalyst_engine.schemas import (
    BatchCliConfig,
    BatchCliReport,
    CellTypeRequest,
    ContrastSpec,
    DeseqEngine,
    DeseqRequest,
    DeseqResult,
    ExploratoryRequest,
    ExploratoryResult,
    GseaCollapseRequest,
    GseaRankingMetric,
    GseaRequest,
    GseaResult,
    HealthScorecardRequest,
    HousekeepingRequest,
    HousekeepingResult,
    ImportExternalDERequest,
    ImportMatrixRequest,
    MechanismsActivityRequest,
    MechanismsActivityResult,
    RRuntimeMode,
    SupplementaryExportRequest,
    ValidationShortlistRequest,
)
from seqanalyst_engine.state import REGISTRY
from seqanalyst_engine.validation import run_housekeeping_audit, run_validation_shortlist

# NPG publication defaults
_NPG_UP = "#E64B35"
_NPG_DOWN = "#4DBBD5"
_NPG_NS = "#C9CCD1"
_NPG_PALETTE = ["#E64B35", "#4DBBD5", "#00A087", "#3C5488", "#F39B7F", "#8491B4"]


def _configure_pub_matplotlib() -> None:
    plt.rcParams.update(
        {
            "font.family": "sans-serif",
            "font.sans-serif": ["Liberation Sans", "DejaVu Sans", "Arial"],
            "font.size": 7.5,
            "axes.titlesize": 8.5,
            "axes.labelsize": 8.0,
            "xtick.labelsize": 6.5,
            "ytick.labelsize": 6.5,
            "axes.linewidth": 0.65,
            "axes.edgecolor": "#111111",
            "axes.spines.top": False,
            "axes.spines.right": False,
            "svg.fonttype": "none",  # Keep text editable in SVG
            "pdf.fonttype": 42,  # Embed TrueType in PDF
        }
    )


def _save_fig(fig: plt.Figure, stem: Path, formats: list[str], dpi: int) -> list[str]:
    saved: list[str] = []
    for fmt in formats:
        out_file = stem.with_suffix(f".{fmt}")
        fig.savefig(out_file, format=fmt, dpi=dpi, bbox_inches="tight", facecolor="white")
        saved.append(str(out_file))
    plt.close(fig)
    return saved


def _render_volcano(
    de_res: DeseqResult,
    stem: Path,
    figsize: tuple[float, float],
    formats: list[str],
    dpi: int,
) -> list[str]:
    fig, ax = plt.subplots(figsize=figsize, facecolor="white")
    lfc = np.array([r.log2FoldChange for r in de_res.rows], dtype=float)
    fdr = np.array([-math.log10(max(r.padj, 1e-300)) for r in de_res.rows], dtype=float)
    dirs = np.array([r.direction for r in de_res.rows])

    for grp, col, sz, alpha in [
        ("NS", _NPG_NS, 6, 0.55),
        ("Down", _NPG_DOWN, 11, 0.85),
        ("Up", _NPG_UP, 11, 0.85),
    ]:
        m = dirs == grp
        if np.any(m):
            ax.scatter(lfc[m], fdr[m], s=sz, c=col, alpha=alpha, linewidths=0, label=f"{grp} ({int(m.sum())})")

    ax.axvline(de_res.display_lfc_cutoff, color="#666666", linestyle="--", linewidth=0.6)
    ax.axvline(-de_res.display_lfc_cutoff, color="#666666", linestyle="--", linewidth=0.6)
    ax.axhline(-math.log10(max(de_res.alpha, 1e-300)), color="#666666", linestyle="--", linewidth=0.6)

    # Label top 8 significant DEGs
    top_sig = [r for r in de_res.rows if r.direction != "NS"][:8]
    for r in top_sig:
        ax.annotate(
            r.symbol,
            (r.log2FoldChange, -math.log10(max(r.padj, 1e-300))),
            fontsize=6.0,
            fontstyle="italic",
            xytext=(3, 2),
            textcoords="offset points",
        )

    ax.set_title(f"{de_res.contrast.name} — Volcano")
    ax.set_xlabel("log₂ Fold Change")
    ax.set_ylabel("−log₁₀(FDR)")
    ax.legend(frameon=False, fontsize=6.5, loc="upper right")
    return _save_fig(fig, stem, formats, dpi)


def _render_pca(
    exp_res: ExploratoryResult,
    stem: Path,
    figsize: tuple[float, float],
    formats: list[str],
    dpi: int,
) -> list[str]:
    fig, ax = plt.subplots(figsize=figsize, facecolor="white")
    conds = list(dict.fromkeys(p.condition for p in exp_res.pca_points))
    for idx, cond in enumerate(conds):
        pts = [p for p in exp_res.pca_points if p.condition == cond]
        xs = [p.scores[0] if len(p.scores) > 0 else 0.0 for p in pts]
        ys = [p.scores[1] if len(p.scores) > 1 else 0.0 for p in pts]
        ax.scatter(xs, ys, s=36, color=_NPG_PALETTE[idx % len(_NPG_PALETTE)], label=cond, edgecolors="white", linewidths=0.5)
        for p, x, y in zip(pts, xs, ys):
            ax.annotate(p.sample_id, (x, y), fontsize=5.8, xytext=(3, 2), textcoords="offset points")

    v1 = exp_res.variance_explained_ratio[0] * 100 if len(exp_res.variance_explained_ratio) > 0 else 0.0
    v2 = exp_res.variance_explained_ratio[1] * 100 if len(exp_res.variance_explained_ratio) > 1 else 0.0
    ax.set_xlabel(f"PC1 ({v1:.1f}% var)")
    ax.set_ylabel(f"PC2 ({v2:.1f}% var)")
    ax.set_title("Sample PCA")
    ax.legend(frameon=False, fontsize=6.5)
    return _save_fig(fig, stem, formats, dpi)


def _render_gsea_dotplot(
    gsea_res: GseaResult,
    stem: Path,
    figsize: tuple[float, float],
    formats: list[str],
    dpi: int,
) -> list[str]:
    fig, ax = plt.subplots(figsize=figsize, facecolor="white")
    top = sorted(gsea_res.pathways, key=lambda p: (p.padj, -abs(p.nes)))[:15]
    top = list(reversed(top))
    if top:
        ys = np.arange(len(top))
        nes = [p.nes for p in top]
        cols = [_NPG_UP if x >= 0 else _NPG_DOWN for x in nes]
        sizes = [max(24.0, min(140.0, p.size * 0.8)) for p in top]
        ax.scatter(nes, ys, s=sizes, c=cols, alpha=0.9, edgecolors="#222222", linewidths=0.4)
        ax.axvline(0.0, color="#666666", linestyle="--", linewidth=0.6)
        ax.set_yticks(ys)
        ax.set_yticklabels([p.display_name[:38] for p in top], fontsize=6.0)
    ax.set_xlabel("Normalized Enrichment Score (NES)")
    ax.set_title(f"GSEA ({gsea_res.collection_id})")
    return _save_fig(fig, stem, formats, dpi)


def _render_tf_lollipop(
    mech_res: MechanismsActivityResult,
    stem: Path,
    figsize: tuple[float, float],
    formats: list[str],
    dpi: int,
) -> list[str]:
    fig, ax = plt.subplots(figsize=figsize, facecolor="white")
    top = list(reversed(mech_res.tf_activities[:15]))
    if top:
        ys = np.arange(len(top))
        scores = [t.score for t in top]
        cols = [_NPG_UP if s >= 0 else _NPG_DOWN for s in scores]
        ax.hlines(ys, 0, scores, color="#888888", linewidth=1.0)
        ax.scatter(scores, ys, c=cols, s=36, zorder=3)
        ax.axvline(0.0, color="#111111", linewidth=0.6)
        ax.set_yticks(ys)
        ax.set_yticklabels([t.tf_name for t in top], fontsize=6.5)
    ax.set_xlabel("ULM Activity Score")
    ax.set_title("Upstream Transcription Factor Activity")
    return _save_fig(fig, stem, formats, dpi)


def _render_signaling_bars(
    mech_res: MechanismsActivityResult,
    stem: Path,
    figsize: tuple[float, float],
    formats: list[str],
    dpi: int,
) -> list[str]:
    fig, ax = plt.subplots(figsize=figsize, facecolor="white")
    top = list(reversed(mech_res.signaling_activities[:14]))
    if top:
        ys = np.arange(len(top))
        scores = [p.score for p in top]
        cols = [_NPG_UP if s >= 0 else _NPG_DOWN for s in scores]
        ax.barh(ys, scores, color=cols, height=0.65)
        ax.axvline(0.0, color="#111111", linewidth=0.6)
        ax.set_yticks(ys)
        ax.set_yticklabels([p.pathway_name for p in top], fontsize=6.5)
    ax.set_xlabel("ULM Pathway Score")
    ax.set_title("14 Canonical Signaling Pathways")
    return _save_fig(fig, stem, formats, dpi)


def _render_housekeeping_plot(
    hk_res: HousekeepingResult,
    stem: Path,
    figsize: tuple[float, float],
    formats: list[str],
    dpi: int,
) -> list[str]:
    fig, ax = plt.subplots(figsize=figsize, facecolor="white")
    found = [r for r in hk_res.rows if r.found_in_dataset]
    for r in found:
        col = _NPG_UP if not r.is_stable else ("#00A087" if r.status == "Recommended" else "#3C5488")
        ax.scatter(r.overall_cv_pct, r.abs_log2fc, s=45, c=col, edgecolors="#111111", linewidths=0.4)
        ax.annotate(r.symbol, (r.overall_cv_pct, r.abs_log2fc), fontsize=6.5, fontstyle="italic", xytext=(4, 2), textcoords="offset points")
    ax.axhline(0.5, color="#888888", linestyle="--", linewidth=0.6)
    ax.axvline(15.0, color="#888888", linestyle="--", linewidth=0.6)
    ax.set_xlabel("Across-Sample CV (%)")
    ax.set_ylabel("|log₂ Fold Change|")
    ax.set_title("RT-qPCR Housekeeping Gene Stability")
    return _save_fig(fig, stem, formats, dpi)


def run_batch_cli(
    cfg: BatchCliConfig,
    cli_invocation: str | None = None,
    engine: DeseqEngine = "pydeseq2",
    r_runtime: RRuntimeMode = "auto",
    r_docker_image: str | None = None,
) -> BatchCliReport:
    """Execute end-to-end headless batch pipeline from `BatchCliConfig`."""
    _configure_pub_matplotlib()
    out_dir = Path(cfg.output_dir).expanduser().resolve()
    fig_dir = out_dir / "figures"
    tbl_dir = out_dir / "tables"
    fig_dir.mkdir(parents=True, exist_ok=True)
    tbl_dir.mkdir(parents=True, exist_ok=True)

    generated_files: list[str] = []

    # 1. Ingest dataset
    if cfg.counts_path:
        summary = import_matrix(
            ImportMatrixRequest(
                counts_path=cfg.counts_path,
                metadata_path=cfg.design_path,
                species=cfg.species,
            )
        )
    elif cfg.de_path:
        summary = import_external_de(
            ImportExternalDERequest(
                de_path=cfg.de_path,
                species=cfg.species,
                treatment_label=cfg.contrast_treatment,
                control_label=cfg.contrast_control,
            )
        )
    else:
        raise ValueError("Batch CLI requires either --counts or --de input.")

    ds = REGISTRY.get_dataset(summary.dataset_id)

    # 2. Exploratory & Health Scorecard (when sample expression matrix is present)
    exp_res: ExploratoryResult | None = None
    if (ds.counts_df is not None and not ds.counts_df.empty) or (
        ds.external_norm_df is not None and not ds.external_norm_df.empty
    ):
        exp_res = run_exploratory(ExploratoryRequest(dataset_id=summary.dataset_id))

    # 3. Select Contrast & Run DESeq2
    if cfg.contrast_treatment and cfg.contrast_control:
        contrast = ContrastSpec(
            id=f"{cfg.contrast_treatment}_vs_{cfg.contrast_control}",
            name=f"{cfg.contrast_treatment} vs. {cfg.contrast_control}",
            factor="condition",
            treatment=cfg.contrast_treatment,
            control=cfg.contrast_control,
        )
    elif summary.available_contrasts:
        contrast = summary.available_contrasts[0]
    else:
        conds = summary.conditions or ["Treatment", "Control"]
        contrast = ContrastSpec(
            id=f"{conds[0]}_vs_{conds[-1]}",
            name=f"{conds[0]} vs. {conds[-1]}",
            factor="condition",
            treatment=conds[0],
            control=conds[-1],
        )

    de_res = run_deseq(
        DeseqRequest(
            dataset_id=summary.dataset_id,
            contrast=contrast,
            fit_mode=cfg.fit_mode,
            design_formula=cfg.design_formula,
            alpha=cfg.alpha,
            display_lfc_cutoff=cfg.lfc_cutoff,
            compute_diagnostics=True,
            engine=engine,
            r_runtime=r_runtime,
            r_docker_image=r_docker_image,
        )
    )

    de_csv = tbl_dir / "deseq2_results.csv"
    pd.DataFrame([r.model_dump() for r in de_res.rows]).to_csv(de_csv, index=False)
    generated_files.append(str(de_csv))

    if (ds.counts_df is not None and not ds.counts_df.empty) or (
        ds.external_norm_df is not None and not ds.external_norm_df.empty
    ):
        run_health_scorecard(
            HealthScorecardRequest(
                dataset_id=summary.dataset_id,
                analysis_id=de_res.analysis_id,
                design_formula=cfg.design_formula,
            )
        )

    # 4. Run GSEA across requested collections
    rank_map: dict[str, GseaRankingMetric] = {
        "stat": "wald_stat",
        "wald_stat": "wald_stat",
        "lfc": "log2fc",
        "log2fc": "log2fc",
    }
    rank_metric: GseaRankingMetric = rank_map.get(cfg.rank_by, "wald_stat")
    gsea_runs: list[GseaResult] = []
    for coll_id in cfg.collections:
        gsea_res = run_gsea(
            GseaRequest(
                dataset_id=summary.dataset_id,
                analysis_id=de_res.analysis_id,
                collection_id=coll_id,
                ranking_metric=rank_metric,
                seed=cfg.seed,
                padj_cutoff=cfg.alpha,
            )
        )
        gsea_runs.append(gsea_res)
        gsea_csv = tbl_dir / f"gsea_{coll_id}.csv"
        pd.DataFrame([p.model_dump() for p in gsea_res.pathways]).to_csv(gsea_csv, index=False)
        generated_files.append(str(gsea_csv))

        col_res = collapse_gsea_redundancy(GseaCollapseRequest(gsea_id=gsea_res.gsea_id))
        themes_csv = tbl_dir / f"gsea_{coll_id}_themes.csv"
        pd.DataFrame([t.model_dump() for t in col_res.themes]).to_csv(themes_csv, index=False)
        generated_files.append(str(themes_csv))

    primary_gsea = gsea_runs[0] if gsea_runs else None

    # 5. Mechanisms & Validation
    mech_res = run_mechanisms_activity(
        MechanismsActivityRequest(dataset_id=summary.dataset_id, analysis_id=de_res.analysis_id)
    )
    tf_csv = tbl_dir / "tf_activities.csv"
    pd.DataFrame(
        [
            {
                "tf_name": t.tf_name,
                "score": t.score,
                "pval": t.pval,
                "padj": t.padj,
                "direction": t.direction,
                "n_targets": t.n_targets,
            }
            for t in mech_res.tf_activities
        ]
    ).to_csv(tf_csv, index=False)
    generated_files.append(str(tf_csv))

    hk_res: HousekeepingResult | None = None
    if (ds.counts_df is not None and not ds.counts_df.empty) or (
        ds.external_norm_df is not None and not ds.external_norm_df.empty
    ):
        run_celltype_check(CellTypeRequest(dataset_id=summary.dataset_id, contrast=de_res.contrast))
        run_validation_shortlist(
            ValidationShortlistRequest(
                dataset_id=summary.dataset_id,
                analysis_id=de_res.analysis_id,
                gsea_id=primary_gsea.gsea_id if primary_gsea else None,
            )
        )
        hk_res = run_housekeeping_audit(
            HousekeepingRequest(dataset_id=summary.dataset_id, analysis_id=de_res.analysis_id)
        )

    # 6. Render publication figures
    figsize = (cfg.width_mm / 25.4, cfg.height_mm / 25.4)
    fmts = list(cfg.formats)
    generated_files.extend(_render_volcano(de_res, fig_dir / "volcano", figsize, fmts, cfg.dpi))
    if exp_res is not None:
        generated_files.extend(_render_pca(exp_res, fig_dir / "pca", figsize, fmts, cfg.dpi))
    for gr in gsea_runs:
        generated_files.extend(
            _render_gsea_dotplot(gr, fig_dir / f"gsea_dotplot_{gr.collection_id}", figsize, fmts, cfg.dpi)
        )
    if mech_res.tf_activities:
        generated_files.extend(_render_tf_lollipop(mech_res, fig_dir / "tf_activity", figsize, fmts, cfg.dpi))
    if mech_res.signaling_activities:
        generated_files.extend(
            _render_signaling_bars(mech_res, fig_dir / "signaling_activity", figsize, fmts, cfg.dpi)
        )
    if hk_res is not None:
        generated_files.extend(
            _render_housekeeping_plot(hk_res, fig_dir / "housekeeping_stability", figsize, fmts, cfg.dpi)
        )

    # 7. Supplementary Excel Workbook
    supp_path = out_dir / "Supplementary_Data_RNAseq.xlsx"
    export_supplementary_workbook(
        SupplementaryExportRequest(
            dataset_id=summary.dataset_id,
            analysis_ids=[de_res.analysis_id],
            gsea_id=primary_gsea.gsea_id if primary_gsea else None,
            output_path=str(supp_path),
        )
    )
    generated_files.append(str(supp_path))

    # 8. Provenance JSON
    prov = build_provenance(
        dataset_id=summary.dataset_id,
        analysis_id=de_res.analysis_id,
        gsea_id=primary_gsea.gsea_id if primary_gsea else None,
        cli_invocation=cli_invocation,
    )
    prov_path = out_dir / "provenance.json"
    prov_path.write_text(prov.model_dump_json(indent=2), encoding="utf-8")
    generated_files.append(str(prov_path))

    return BatchCliReport(
        output_dir=str(out_dir),
        generated_files=generated_files,
        supplementary_xlsx_path=str(supp_path),
        provenance_path=str(prov_path),
        provenance=prov,
        n_contrasts_run=1,
        n_gsea_collections_run=len(gsea_runs),
    )


def _split_multi_flag(values: list[str] | None, default: list[str]) -> list[str]:
    if not values:
        return list(default)
    out: list[str] = []
    for item in values:
        for part in item.split(","):
            clean = part.strip()
            if clean:
                out.append(clean)
    return out or list(default)


def _parse_contrast_arg(contrast_str: str | None) -> tuple[str | None, str | None]:
    if not contrast_str:
        return None, None
    for sep in (":", " vs. ", " vs ", ","):
        if sep in contrast_str:
            parts = [p.strip() for p in contrast_str.split(sep, 1)]
            if len(parts) == 2 and parts[0] and parts[1]:
                return parts[0], parts[1]
    return None, None


def main(argv: list[str] | None = None) -> int:
    raw_argv = list(sys.argv[1:] if argv is None else argv)

    # Support `seqanalyst serve ...` forwarding directly to FastAPI sidecar
    if raw_argv and raw_argv[0] == "serve":
        from seqanalyst_engine.server import main as server_main

        return server_main(raw_argv[1:])

    parser = argparse.ArgumentParser(
        prog="seqanalyst",
        description="SeqAnalyst Headless Batch RNA-seq CLI & Analytics Engine",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    bp = sub.add_parser("batch", help="Run headless bulk RNA-seq DE, GSEA, QC, and figure export")
    bp.add_argument("--de", dest="de_path", default=None, help="External DE results CSV/TSV")
    bp.add_argument("--counts", dest="counts_path", default=None, help="Counts matrix CSV/TSV/XLSX")
    bp.add_argument("--design", dest="design_path", default=None, help="Sample metadata CSV/TSV")
    bp.add_argument("--contrast", dest="contrast", default=None, help="Contrast e.g. 'Stimulated:Control'")
    bp.add_argument("--treatment", dest="treatment", default=None, help="Treatment group label")
    bp.add_argument("--control", dest="control", default=None, help="Control group label")
    bp.add_argument("--species", default="human", choices=["human", "mouse", "rat", "zebrafish"])
    bp.add_argument("--design-formula", default="~ condition")
    bp.add_argument("--fit-mode", default="global", choices=["global", "pairwise"])
    bp.add_argument("--alpha", type=float, default=0.05)
    bp.add_argument("--lfc-cutoff", type=float, default=1.0)
    bp.add_argument("--collections", nargs="+", default=None, help="GSEA collection IDs (comma or space separated)")
    bp.add_argument("--rank", dest="rank_by", default="stat", choices=["stat", "lfc", "wald_stat", "log2fc"])
    bp.add_argument("--formats", nargs="+", default=None, help="Figure formats: svg pdf png")
    bp.add_argument("--dpi", type=int, default=600, choices=[300, 600, 1200])
    bp.add_argument("--width-mm", type=float, default=120.0)
    bp.add_argument("--height-mm", type=float, default=90.0)
    bp.add_argument("--seed", type=int, default=42)
    bp.add_argument("--out", dest="output_dir", required=True, help="Output directory")
    bp.add_argument("--assets-dir", default=None, help="Optional bundled assets directory")
    bp.add_argument(
        "--engine",
        default="pydeseq2",
        choices=["pydeseq2", "bioconductor_r"],
        help="Differential expression & GSEA backend engine",
    )
    bp.add_argument(
        "--r-runtime",
        default="auto",
        choices=["auto", "local", "docker"],
        help="Bioconductor R runtime mode when --engine bioconductor_r",
    )
    bp.add_argument(
        "--r-docker-image",
        default=None,
        help="Optional Docker image for Bioconductor R bridge (default: seqanalyst-pipeline)",
    )

    args = parser.parse_args(raw_argv)
    if args.command == "batch":
        if args.assets_dir:
            set_assets_dir(args.assets_dir)

        c_treat, c_ctrl = _parse_contrast_arg(args.contrast)
        treat = args.treatment or c_treat
        ctrl = args.control or c_ctrl

        default_coll = "mouse_hallmark" if args.species == "mouse" else "human_hallmark"
        collections = _split_multi_flag(args.collections, [default_coll])
        formats = _split_multi_flag(args.formats, ["svg", "pdf", "png"])
        valid_fmts = [f for f in formats if f in {"svg", "pdf", "png"}] or ["svg", "pdf", "png"]

        cfg = BatchCliConfig(
            counts_path=args.counts_path,
            de_path=args.de_path,
            design_path=args.design_path,
            species=args.species,
            design_formula=args.design_formula,
            fit_mode=args.fit_mode,
            contrast_treatment=treat,
            contrast_control=ctrl,
            alpha=args.alpha,
            lfc_cutoff=args.lfc_cutoff,
            collections=collections,
            rank_by=args.rank_by,
            formats=valid_fmts,  # type: ignore[arg-type]
            dpi=args.dpi,
            width_mm=args.width_mm,
            height_mm=args.height_mm,
            seed=args.seed,
            output_dir=args.output_dir,
        )
        cmd_str = "seqanalyst " + " ".join(shlex.quote(a) for a in raw_argv)
        report = run_batch_cli(
            cfg,
            cli_invocation=cmd_str,
            engine=args.engine,
            r_runtime=args.r_runtime,
            r_docker_image=args.r_docker_image,
        )
        print(
            f"SeqAnalyst batch complete: {len(report.generated_files)} files written to {report.output_dir}",
            flush=True,
        )
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
