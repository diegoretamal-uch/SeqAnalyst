"""
Phase 2 Mechanistic Superpowers (`mechanisms.py`):
- Upstream Transcription Factor & 14 Canonical Signaling Pathway Activity via `decoupler.mt.ulm` (BSD-3)
- Curated Human/Mouse Cell-Type Composition Scoring (z-score / gseapy.ssgsea / scipy.optimize.nnls)
- Fast Signed Correlation Co-Expression Modules (WGCNA-style eigengenes & module-trait correlations)
"""

from __future__ import annotations

import math
import warnings
from pathlib import Path

import decoupler as dc
import gseapy
import numpy as np
import pandas as pd
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.optimize import nnls
from scipy.spatial.distance import squareform
from scipy.stats import pearsonr, ttest_ind
from statsmodels.stats.multitest import multipletests

from seqanalyst_engine.exploratory import compute_deseq2_size_factors
from seqanalyst_engine.resources import (
    load_cell_type_markers,
    load_collection_gmt,
    load_pathway_footprints,
    load_tf_regulons,
    lookup_gene_annotation,
)
from seqanalyst_engine.schemas import (
    CellTypeRequest,
    CellTypeResult,
    CellTypeShiftRow,
    CoexpressionModule,
    CoexpressionRequest,
    CoexpressionResult,
    DeseqGeneRow,
    InsightCard,
    MechanismsActivityRequest,
    MechanismsActivityResult,
    ModuleTraitCorrelationRow,
    SampleMetadataRow,
    SignalingActivityRow,
    TfActivityRow,
    TfTargetEdge,
)
from seqanalyst_engine.state import REGISTRY

_CANONICAL_14_PATHWAYS = [
    "NFkB",
    "TNFa",
    "JAK-STAT",
    "MAPK",
    "PI3K",
    "TGFb",
    "Hypoxia",
    "p53",
    "WNT",
    "VEGF",
    "EGFR",
    "Estrogen",
    "Androgen",
    "Trail",
]

_MODULE_PALETTE = [
    "#E64B35",
    "#4DBBD5",
    "#00A087",
    "#3C5488",
    "#F39B7F",
    "#8491B4",
    "#91D1C2",
    "#DC0000",
    "#7E6148",
    "#B09C85",
    "#E69F00",
    "#CC79A7",
]


def _resolve_active_samples(
    base_samples: list[SampleMetadataRow],
    excluded_samples: list[str],
) -> list[SampleMetadataRow]:
    excl = set(excluded_samples)
    return [s for s in base_samples if s.sample_id not in excl and not s.excluded]


def _resolve_expression_matrix(
    dataset_id: str,
    sample_ids: list[str],
    prefer_linear: bool = False,
) -> pd.DataFrame:
    ds = REGISTRY.get_dataset(dataset_id)
    exp = REGISTRY.get_exploratory(dataset_id)

    if prefer_linear:
        if exp is not None and not exp.norm_counts_df.empty and all(
            s in exp.norm_counts_df.columns for s in sample_ids
        ):
            return exp.norm_counts_df[sample_ids]
        if ds.counts_df is not None and not ds.counts_df.empty:
            sub = ds.counts_df[sample_ids]
            sf = compute_deseq2_size_factors(sub)
            return sub.divide(sf, axis=1)
        if ds.abundance_tpm_df is not None and not ds.abundance_tpm_df.empty:
            return ds.abundance_tpm_df[sample_ids]

    if exp is not None and not exp.vst_df.empty and all(
        s in exp.vst_df.columns for s in sample_ids
    ):
        return exp.vst_df[sample_ids]
    if ds.default_analysis_id and ds.default_analysis_id in REGISTRY.deseq_analyses:
        de_st = REGISTRY.get_deseq(ds.default_analysis_id)
        if de_st.vst_df is not None and not de_st.vst_df.empty and all(
            s in de_st.vst_df.columns for s in sample_ids
        ):
            return de_st.vst_df[sample_ids]
    if ds.counts_df is not None and not ds.counts_df.empty:
        sub = ds.counts_df[sample_ids]
        sf = compute_deseq2_size_factors(sub)
        return np.log2(sub.divide(sf, axis=1) + 1.0)
    if ds.external_norm_df is not None and not ds.external_norm_df.empty:
        avail = [s for s in sample_ids if s in ds.external_norm_df.columns]
        return ds.external_norm_df[avail]
    raise ValueError("No sample expression matrix available for mechanistic analysis.")


def _to_symbol_matrix(expr_df: pd.DataFrame, species: str) -> pd.DataFrame:
    """Convert gene_id-indexed matrix to unique UPPERCASE gene-symbol-indexed matrix."""
    syms: list[str] = []
    for gid in expr_df.index.astype(str):
        ann = lookup_gene_annotation(gid, species)  # type: ignore[arg-type]
        syms.append((ann.symbol if ann else gid).strip().upper())
    out = expr_df.copy()
    out.index = syms
    out = out.groupby(level=0).mean()
    return out


def run_mechanisms_activity(req: MechanismsActivityRequest) -> MechanismsActivityResult:
    """
    Estimate upstream TF regulon and 14 canonical signaling pathway activities
    using `decoupler.mt.ulm` (BSD-3) on the DESeq2 Wald stat (or log2FC) vector.
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    de_stored = REGISTRY.get_deseq(req.analysis_id)
    de_res = de_stored.result

    # Build symbol -> metric vector (collapse duplicate symbols by largest |metric|)
    metric_by_sym: dict[str, float] = {}
    row_by_sym: dict[str, DeseqGeneRow] = {}
    for r in de_res.rows:
        sym_up = (r.symbol or r.gene_id).strip().upper()
        if not sym_up:
            continue
        if req.ranking_metric == "wald_stat":
            val = r.stat
        elif req.ranking_metric == "log2fc_shrunk":
            val = r.log2FoldChange_shrunk if r.log2FoldChange_shrunk is not None else r.log2FoldChange
        else:
            val = r.log2FoldChange
        if not math.isfinite(val):
            continue
        if sym_up not in metric_by_sym or abs(val) > abs(metric_by_sym[sym_up]):
            metric_by_sym[sym_up] = float(val)
            row_by_sym[sym_up] = r

    if len(metric_by_sym) < 10:
        raise ValueError("Too few valid genes (<10) to run decoupler ULM activity inference.")

    mat = pd.DataFrame([metric_by_sym], index=["stat"])

    # 1. TF Regulon Activity via decoupler.mt.ulm
    tf_net_raw = load_tf_regulons(ds.species)
    tf_net = tf_net_raw[["source", "target", "weight"]].copy()
    tf_net["target_up"] = tf_net["target"].astype(str).str.strip().str.upper()
    tf_net_ulm = tf_net[["source", "target_up", "weight"]].rename(columns={"target_up": "target"})
    tf_net_ulm = tf_net_ulm.drop_duplicates(subset=["source", "target"])

    tf_activities: list[TfActivityRow] = []
    if not tf_net_ulm.empty:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            tf_scores_df, tf_pvals_df = dc.mt.ulm(
                data=mat, net=tf_net_ulm, tmin=req.min_targets, empty=True
            )
        if not tf_scores_df.empty and tf_scores_df.shape[1] > 0:
            tfs = list(tf_scores_df.columns)
            scores_arr = tf_scores_df.loc["stat"].values.astype(float)
            pvals_arr = np.clip(tf_pvals_df.loc["stat"].values.astype(float), 1e-300, 1.0)
            pvals_arr = np.where(np.isfinite(pvals_arr), pvals_arr, 1.0)
            _, padj_arr, _, _ = multipletests(pvals_arr, method="fdr_bh")

            # Group edges by TF for Volcano Regulon Overlay
            edges_by_tf: dict[str, list[tuple[str, float]]] = {}
            for _, erow in tf_net_ulm.iterrows():
                tgt_up = str(erow["target"])
                if tgt_up in row_by_sym:
                    edges_by_tf.setdefault(str(erow["source"]), []).append(
                        (tgt_up, float(erow["weight"]))
                    )

            tf_candidates: list[TfActivityRow] = []
            for idx, tf_name in enumerate(tfs):
                sc = float(scores_arr[idx]) if math.isfinite(float(scores_arr[idx])) else 0.0
                pv = float(pvals_arr[idx])
                qv = float(padj_arr[idx])
                matched = edges_by_tf.get(str(tf_name), [])
                tgt_edges: list[TfTargetEdge] = []
                n_act = 0
                n_rep = 0
                for tgt_up, w in matched:
                    dr = row_by_sym[tgt_up]
                    if w > 0:
                        n_act += 1
                    elif w < 0:
                        n_rep += 1
                    tgt_edges.append(
                        TfTargetEdge(
                            target=dr.symbol,
                            weight=w,
                            log2fc=dr.log2FoldChange,
                            padj=dr.padj,
                            stat=dr.stat,
                        )
                    )
                tgt_edges.sort(key=lambda e: -(abs(e.stat or 0.0)))
                tf_candidates.append(
                    TfActivityRow(
                        tf_name=str(tf_name),
                        score=round(sc, 4),
                        pval=pv,
                        padj=qv,
                        n_targets=len(tgt_edges),
                        n_targets_activated=n_act,
                        n_targets_repressed=n_rep,
                        direction="Activated" if sc >= 0 else "Repressed",
                        targets=tgt_edges,
                    )
                )

            tf_candidates.sort(key=lambda x: (x.padj, x.pval, -abs(x.score)))
            tf_activities = tf_candidates[: max(1, req.top_n_tfs)]

    # 2. 14 Canonical Signaling Pathways via decoupler.mt.ulm
    pw_net_raw = load_pathway_footprints(ds.species)
    pw_net = pw_net_raw[["source", "target", "weight"]].copy()
    pw_net["target_up"] = pw_net["target"].astype(str).str.strip().str.upper()
    pw_net_ulm = pw_net[["source", "target_up", "weight"]].rename(columns={"target_up": "target"})
    pw_net_ulm = pw_net_ulm.drop_duplicates(subset=["source", "target"])

    signaling_activities: list[SignalingActivityRow] = []
    if not pw_net_ulm.empty:
        edges_by_pw: dict[str, list[tuple[str, float]]] = {}
        for _, erow in pw_net_ulm.iterrows():
            tgt_up = str(erow["target"])
            if tgt_up in row_by_sym:
                edges_by_pw.setdefault(str(erow["source"]), []).append(
                    (tgt_up, float(erow["weight"]))
                )

        pw_tmin = min(req.min_targets, 3)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            pw_scores_df, pw_pvals_df = dc.mt.ulm(
                data=mat, net=pw_net_ulm, tmin=pw_tmin, empty=True
            )

        pw_res_map: dict[str, tuple[float, float]] = {}
        if not pw_scores_df.empty and pw_scores_df.shape[1] > 0:
            for pw_name in pw_scores_df.columns:
                sc = float(pw_scores_df.loc["stat", pw_name])
                pv = float(pw_pvals_df.loc["stat", pw_name])
                pw_res_map[str(pw_name)] = (
                    sc if math.isfinite(sc) else 0.0,
                    min(max(pv, 1e-300), 1.0) if math.isfinite(pv) else 1.0,
                )

        pw_names_all = list(
            dict.fromkeys(_CANONICAL_14_PATHWAYS + sorted(pw_res_map.keys()))
        )
        pvals_pw = np.array([pw_res_map.get(p, (0.0, 1.0))[1] for p in pw_names_all], dtype=float)
        _, padj_pw, _, _ = multipletests(pvals_pw, method="fdr_bh")

        for idx, pw_name in enumerate(pw_names_all):
            sc, pv = pw_res_map.get(pw_name, (0.0, 1.0))
            qv = float(padj_pw[idx])
            matched = edges_by_pw.get(pw_name, [])
            contrib: list[TfTargetEdge] = []
            for tgt_up, w in matched:
                dr = row_by_sym[tgt_up]
                contrib.append(
                    TfTargetEdge(
                        target=dr.symbol,
                        weight=w,
                        log2fc=dr.log2FoldChange,
                        padj=dr.padj,
                        stat=dr.stat,
                    )
                )
            contrib.sort(key=lambda e: -(abs(e.weight * (e.stat or 0.0))))
            signaling_activities.append(
                SignalingActivityRow(
                    pathway_name=pw_name,
                    score=round(sc, 4),
                    pval=pv,
                    padj=qv,
                    n_targets=len(contrib),
                    direction="Activated" if sc >= 0 else "Repressed",
                    top_contributing_genes=contrib[:12],
                )
            )
        signaling_activities.sort(key=lambda x: (x.padj, x.pval, -abs(x.score)))

    insights: list[InsightCard] = []
    if tf_activities:
        top_act_tf = next((t for t in tf_activities if t.score > 0), tf_activities[0])
        top_rep_tf = next((t for t in tf_activities if t.score < 0), None)
        msg = (
            f"Top activated TF: {top_act_tf.tf_name} (ULM score = {top_act_tf.score:+.2f}, "
            f"FDR = {top_act_tf.padj:.2e}, {top_act_tf.n_targets} targets)."
        )
        if top_rep_tf:
            msg += (
                f" Top repressed TF: {top_rep_tf.tf_name} "
                f"(score = {top_rep_tf.score:+.2f}, FDR = {top_rep_tf.padj:.2e})."
            )
        insights.append(
            InsightCard(
                id="mech_top_tf",
                severity="success" if top_act_tf.padj < 0.05 else "info",
                title=f"Upstream Driver: {top_act_tf.tf_name} ({top_act_tf.direction})",
                message=msg,
                action_label=f"Highlight {top_act_tf.tf_name} on Volcano",
                action_target="volcano",
                action_payload={"action": "highlight_tf", "tf_name": top_act_tf.tf_name},
            )
        )

    if signaling_activities:
        top_pw = signaling_activities[0]
        insights.append(
            InsightCard(
                id="mech_top_pathway",
                severity="success" if top_pw.padj < 0.05 else "info",
                title=f"Canonical Pathway Shift: {top_pw.pathway_name} ({top_pw.direction})",
                message=(
                    f"{top_pw.pathway_name} signaling is strongly {top_pw.direction.lower()} "
                    f"(ULM score = {top_pw.score:+.2f}, FDR = {top_pw.padj:.2e})."
                ),
                action_label="View 14 Pathways",
                action_target="mechanisms",
                action_payload={"action": "navigate", "section": "mechanisms", "chart": "signaling_activity"},
            )
        )

    result = MechanismsActivityResult(
        dataset_id=req.dataset_id,
        analysis_id=req.analysis_id,
        species=ds.species,
        method=f"decoupler.mt.ulm ({req.ranking_metric})",
        tf_activities=tf_activities,
        signaling_activities=signaling_activities,
        insight_cards=insights,
    )
    REGISTRY.put_mechanisms_activity(req.analysis_id, result)
    return result


def run_celltype_check(req: CellTypeRequest) -> CellTypeResult:
    """
    Score curated Human/Mouse tissue & immune cell-type signatures across samples
    (zscore / ssgsea / optional nnls against custom signature matrix) and test group shifts.
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    active_samples = _resolve_active_samples(ds.samples, req.excluded_samples)
    if len(active_samples) < 2:
        raise ValueError("At least 2 active samples are required for cell-type check.")
    sample_ids = [s.sample_id for s in active_samples]
    sample_conds = [s.condition for s in active_samples]

    # Parse custom signature matrix if provided
    custom_sig_matrix: pd.DataFrame | None = None
    marker_dict: dict[str, list[str]] = {}
    cat_by_ct: dict[str, str] = {}

    if req.custom_signature_path:
        p = Path(req.custom_signature_path).expanduser().resolve()
        if not p.is_file():
            raise FileNotFoundError(f"Custom signature file not found: {p}")
        sep = "\t" if p.suffix.lower() in {".tsv", ".txt"} else ","
        cdf = pd.read_csv(p, sep=sep)
        cols_lower = {c.lower(): c for c in cdf.columns}
        if "cell_type" in cols_lower and ("gene_symbol" in cols_lower or "gene" in cols_lower):
            gcol = cols_lower.get("gene_symbol") or cols_lower["gene"]
            ccol = cols_lower["cell_type"]
            cat_col = cols_lower.get("category")
            for _, row in cdf.iterrows():
                ct = str(row[ccol]).strip()
                g = str(row[gcol]).strip().upper()
                if ct and g:
                    marker_dict.setdefault(ct, []).append(g)
                    cat_by_ct[ct] = str(row[cat_col]).strip() if cat_col else "Custom"
        else:
            # Wide reference signature matrix: first column = gene symbol, remaining = cell types
            cdf = cdf.set_index(cdf.columns[0])
            cdf.index = cdf.index.astype(str).str.strip().str.upper()
            cdf = cdf.apply(pd.to_numeric, errors="coerce").fillna(0.0)
            custom_sig_matrix = cdf.groupby(level=0).mean()
            for ct in custom_sig_matrix.columns:
                top_g = custom_sig_matrix[ct].nlargest(min(25, len(custom_sig_matrix))).index.tolist()
                marker_dict[str(ct)] = top_g
                cat_by_ct[str(ct)] = "Custom"
    else:
        markers_df = load_cell_type_markers(ds.species)
        for _, row in markers_df.iterrows():
            ct = str(row["cell_type"])
            g = str(row["gene_symbol"]).strip().upper()
            marker_dict.setdefault(ct, []).append(g)
            cat_by_ct[ct] = str(row["category"])

    log_expr = _to_symbol_matrix(_resolve_expression_matrix(req.dataset_id, sample_ids), ds.species)
    avail_sids = [s for s in sample_ids if s in log_expr.columns]
    log_expr = log_expr[avail_sids]

    nnls_fractions: dict[str, dict[str, float]] | None = None
    cell_types: list[str] = []
    score_rows: list[list[float]] = []
    matched_by_ct: dict[str, list[str]] = {}

    if req.method == "nnls":
        lin_expr = _to_symbol_matrix(
            _resolve_expression_matrix(req.dataset_id, avail_sids, prefer_linear=True), ds.species
        )[avail_sids]
        if custom_sig_matrix is not None:
            common_genes = sorted(set(lin_expr.index) & set(custom_sig_matrix.index))
            if len(common_genes) < 5:
                raise ValueError("Fewer than 5 shared genes between dataset and custom signature matrix.")
            S = custom_sig_matrix.loc[common_genes].values.astype(np.float64)
            cell_types = [str(c) for c in custom_sig_matrix.columns]
            for ct in cell_types:
                matched_by_ct[ct] = common_genes[:20]
        else:
            # Construct marker indicator signature matrix from curated cell-type markers
            all_marker_genes = sorted(
                {g for gs in marker_dict.values() for g in gs if g in lin_expr.index}
            )
            cell_types = [ct for ct, gs in marker_dict.items() if any(g in lin_expr.index for g in gs)]
            S = np.zeros((len(all_marker_genes), len(cell_types)), dtype=np.float64)
            g_pos = {g: i for i, g in enumerate(all_marker_genes)}
            for j, ct in enumerate(cell_types):
                m_list = [g for g in marker_dict[ct] if g in g_pos]
                matched_by_ct[ct] = m_list
                for g in m_list:
                    S[g_pos[g], j] = 1.0
            common_genes = all_marker_genes

        nnls_fractions = {}
        frac_mat = np.zeros((len(cell_types), len(avail_sids)), dtype=np.float64)
        for si, sid in enumerate(avail_sids):
            y = lin_expr.loc[common_genes, sid].values.astype(np.float64)
            coef, _ = nnls(S, y)
            tot = float(coef.sum())
            probs = (coef / tot) if tot > 1e-12 else np.zeros_like(coef)
            frac_mat[:, si] = probs
            nnls_fractions[sid] = {ct: round(float(probs[ci]), 4) for ci, ct in enumerate(cell_types)}
        score_rows = [[round(float(v), 4) for v in row] for row in frac_mat.tolist()]
    elif req.method == "ssgsea":
        valid_sets = {
            ct: [g for g in gs if g in log_expr.index]
            for ct, gs in marker_dict.items()
        }
        valid_sets = {ct: gs for ct, gs in valid_sets.items() if len(gs) >= 2}
        if not valid_sets:
            raise ValueError("Too few cell-type markers matched dataset genes for ssGSEA.")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            ss_res = gseapy.ssgsea(
                data=log_expr,
                gene_sets=valid_sets,
                outdir=None,
                no_plot=True,
                min_size=2,
                max_size=500,
                seed=42,
                threads=1,
            )
        res_df = ss_res.res2d
        piv = res_df.pivot(index="Term", columns="Name", values="NES")[avail_sids]
        cell_types = list(piv.index.astype(str))
        for ct in cell_types:
            matched_by_ct[ct] = valid_sets.get(ct, [])
        score_rows = [[round(float(v), 4) for v in row] for row in piv.values.astype(float).tolist()]
    else:
        # Mean z-score across matched markers per sample (fast, deterministic, signed)
        gene_means = log_expr.mean(axis=1)
        gene_stds = log_expr.std(axis=1, ddof=1).replace(0.0, np.nan)
        z_df = log_expr.sub(gene_means, axis=0).div(gene_stds, axis=0).fillna(0.0)

        for ct, gs in marker_dict.items():
            matched = [g for g in dict.fromkeys(gs) if g in z_df.index]
            if len(matched) < 2:
                continue
            matched_by_ct[ct] = matched
            cell_types.append(ct)
            ct_scores = z_df.loc[matched, avail_sids].mean(axis=0).values.astype(float)
            score_rows.append([round(float(v), 4) for v in ct_scores.tolist()])

    # Compare treatment vs control group means
    if req.contrast is not None:
        treat_lbl, ctrl_lbl = req.contrast.treatment, req.contrast.control
    elif ds.available_contrasts:
        treat_lbl, ctrl_lbl = ds.available_contrasts[0].treatment, ds.available_contrasts[0].control
    else:
        uniq_conds = list(dict.fromkeys(sample_conds))
        ctrl_lbl = uniq_conds[0]
        treat_lbl = uniq_conds[1] if len(uniq_conds) > 1 else uniq_conds[0]

    treat_idx = [i for i, c in enumerate(sample_conds) if c == treat_lbl]
    ctrl_idx = [i for i, c in enumerate(sample_conds) if c == ctrl_lbl]

    shifts: list[CellTypeShiftRow] = []
    pvals_list: list[float] = []
    raw_shift_tuples: list[tuple[str, float, float, float, float, float]] = []

    for ci, ct in enumerate(cell_types):
        vec = np.asarray(score_rows[ci], dtype=float)
        t_vals = vec[treat_idx] if treat_idx else vec
        c_vals = vec[ctrl_idx] if ctrl_idx else vec
        t_mean = float(np.mean(t_vals))
        c_mean = float(np.mean(c_vals))
        diff = t_mean - c_mean
        if len(t_vals) >= 2 and len(c_vals) >= 2 and (np.std(t_vals) > 1e-9 or np.std(c_vals) > 1e-9):
            t_stat, p_val = ttest_ind(t_vals, c_vals, equal_var=False)
            t_stat_f = float(t_stat) if math.isfinite(float(t_stat)) else 0.0
            p_val_f = float(p_val) if math.isfinite(float(p_val)) else 1.0
        else:
            t_stat_f, p_val_f = 0.0, 1.0
        pvals_list.append(min(max(p_val_f, 1e-300), 1.0))
        raw_shift_tuples.append((ct, t_mean, c_mean, diff, t_stat_f, min(max(p_val_f, 1e-300), 1.0)))

    if pvals_list:
        _, padj_arr, _, _ = multipletests(np.array(pvals_list, dtype=float), method="fdr_bh")
        for idx, (ct, t_mean, c_mean, diff, t_stat_f, pv) in enumerate(raw_shift_tuples):
            qv = float(padj_arr[idx])
            if qv < 0.10 and diff > 0:
                direction = "Enriched"
            elif qv < 0.10 and diff < 0:
                direction = "Depleted"
            else:
                direction = "Unchanged"
            shifts.append(
                CellTypeShiftRow(
                    cell_type=ct,
                    category=cat_by_ct.get(ct, "Immune"),
                    n_markers_matched=len(matched_by_ct.get(ct, [])),
                    treatment_mean_score=round(t_mean, 4),
                    control_mean_score=round(c_mean, 4),
                    diff_score=round(diff, 4),
                    t_stat=round(t_stat_f, 4),
                    pval=pv,
                    padj=qv,
                    direction=direction,  # type: ignore[arg-type]
                    matched_markers=matched_by_ct.get(ct, []),
                )
            )
    shifts.sort(key=lambda r: (r.padj, r.pval, -abs(r.diff_score)))

    insights: list[InsightCard] = []
    sig_shifts = [s for s in shifts if s.direction != "Unchanged"]
    if sig_shifts:
        top_s = sig_shifts[0]
        insights.append(
            InsightCard(
                id="celltype_shift_alert",
                severity="warning" if top_s.category == "Immune" else "info",
                title=f"{top_s.cell_type} Signature {top_s.direction} in {treat_lbl}",
                message=(
                    f"{top_s.cell_type} ({top_s.category}) markers show significant shift in "
                    f"{treat_lbl} vs. {ctrl_lbl} (diff = {top_s.diff_score:+.2f}, FDR = {top_s.padj:.2e}, "
                    f"{top_s.n_markers_matched} markers)."
                ),
                action_label="Inspect Cell-Type Heatmap",
                action_target="mechanisms",
                action_payload={"action": "navigate", "section": "mechanisms", "chart": "celltype_heatmap"},
            )
        )
    elif shifts:
        insights.append(
            InsightCard(
                id="celltype_stable",
                severity="success",
                title="No Strong Cell-Type Composition Shift Detected",
                message=f"Evaluated {len(shifts)} cell-type signatures across {len(avail_sids)} samples (all FDR >= 0.10).",
                action_label="View Cell-Type Scores",
                action_target="mechanisms",
                action_payload={"action": "navigate", "section": "mechanisms", "chart": "celltype_heatmap"},
            )
        )

    res = CellTypeResult(
        dataset_id=req.dataset_id,
        method=req.method,
        species=ds.species,
        sample_ids=avail_sids,
        sample_conditions=sample_conds,
        cell_types=cell_types,
        score_matrix=score_rows,
        shifts=shifts,
        nnls_fractions=nnls_fractions,
        insight_cards=insights,
    )
    REGISTRY.put_celltype(req.dataset_id, res)
    return res


def run_coexpression(req: CoexpressionRequest) -> CoexpressionResult:
    """
    Fast signed correlation co-expression module detection (WGCNA-style):
    signed adjacency (0.5 + 0.5*corr)^power, average-linkage clustering,
    PCA module eigengenes, hub genes (kME), and module-trait Pearson correlations.
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    active_samples = _resolve_active_samples(ds.samples, req.excluded_samples)
    if len(active_samples) < 4:
        raise ValueError("At least 4 active samples are required for co-expression module detection.")
    sample_ids = [s.sample_id for s in active_samples]

    expr_df = _resolve_expression_matrix(req.dataset_id, sample_ids)
    avail_sids = [s for s in sample_ids if s in expr_df.columns]
    expr_df = expr_df[avail_sids]

    variances = expr_df.var(axis=1, ddof=1).fillna(0.0)
    variances = variances[variances > 1e-9]
    n_keep = min(req.n_top_genes, len(variances))
    if n_keep < max(10, req.min_module_size):
        raise ValueError("Too few variable genes for co-expression module detection.")
    top_gids = variances.nlargest(n_keep).index.tolist()

    sub_expr = expr_df.loc[top_gids, avail_sids].values.astype(np.float64)
    # Map gene IDs to display symbols
    gid_to_sym: dict[str, str] = {}
    for gid in top_gids:
        ann = lookup_gene_annotation(str(gid), ds.species)
        gid_to_sym[str(gid)] = ann.symbol if ann else str(gid)

    corr_mat = np.corrcoef(sub_expr)
    corr_mat = np.nan_to_num(corr_mat, nan=0.0, posinf=1.0, neginf=-1.0)
    adj_mat = np.power(np.clip(0.5 + 0.5 * corr_mat, 0.0, 1.0), req.soft_power)
    np.fill_diagonal(adj_mat, 1.0)
    dist_mat = np.clip(1.0 - adj_mat, 0.0, 1.0)
    np.fill_diagonal(dist_mat, 0.0)

    dist_cond = squareform(dist_mat, checks=False)
    Z = linkage(dist_cond, method="average")

    target_k = min(req.max_modules, max(2, n_keep // max(10, req.min_module_size)))
    labels = fcluster(Z, t=target_k, criterion="maxclust")

    # Collect clusters meeting min_module_size; fallback to top clusters if strict min leaves < 2
    clusters: dict[int, list[int]] = {}
    for idx, lbl in enumerate(labels):
        clusters.setdefault(int(lbl), []).append(idx)

    valid_clusters = [idxs for idxs in clusters.values() if len(idxs) >= req.min_module_size]
    if len(valid_clusters) < 2:
        valid_clusters = sorted(clusters.values(), key=len, reverse=True)[: min(req.max_modules, len(clusters))]
    valid_clusters.sort(key=len, reverse=True)
    valid_clusters = valid_clusters[: req.max_modules]

    # Preload Hallmark sets for lightweight top-term annotation (human/mouse)
    hallmark_sets: dict[str, set[str]] = {}
    if ds.species in ("human", "mouse"):
        try:
            coll_id = "mouse_hallmark" if ds.species == "mouse" else "human_hallmark"
            hallmark_sets = {k: {g.upper() for g in v} for k, v in load_collection_gmt(coll_id).items()}
        except (ValueError, FileNotFoundError):
            hallmark_sets = {}

    modules: list[CoexpressionModule] = []
    eigengenes: list[np.ndarray] = []

    for m_idx, gene_idxs in enumerate(valid_clusters):
        mod_id = f"M{m_idx + 1}"
        color = _MODULE_PALETTE[m_idx % len(_MODULE_PALETTE)]
        mod_mat = sub_expr[gene_idxs]  # n_mod x n_samples
        # Z-score each gene across samples before SVD to get Module Eigengene (PC1)
        means = mod_mat.mean(axis=1, keepdims=True)
        stds = mod_mat.std(axis=1, ddof=1, keepdims=True)
        stds = np.where(stds > 1e-9, stds, 1.0)
        z_mod = (mod_mat - means) / stds
        _, _, vt = np.linalg.svd(z_mod, full_matrices=False)
        me = vt[0]
        # Orient ME positively with average standardized module expression
        avg_z = z_mod.mean(axis=0)
        if np.dot(me, avg_z) < 0:
            me = -me
        eigengenes.append(me)

        # kME correlation of each gene in module to ME
        kme_scores: list[tuple[str, float]] = []
        mod_syms: list[str] = []
        for gi in gene_idxs:
            sym = gid_to_sym[str(top_gids[gi])]
            mod_syms.append(sym)
            r_val, _ = pearsonr(mod_mat[len(mod_syms) - 1], me)
            kme_scores.append((sym, float(r_val) if math.isfinite(float(r_val)) else 0.0))
        kme_scores.sort(key=lambda x: -x[1])
        hub_genes = [g for g, _ in kme_scores[:5]]

        top_term: str | None = None
        if hallmark_sets:
            mod_up = {s.upper() for s in mod_syms}
            best_overlap = 0
            for term, gset in hallmark_sets.items():
                ov = len(mod_up & gset)
                if ov > best_overlap:
                    best_overlap = ov
                    top_term = term
            if best_overlap < 3:
                top_term = None

        mod_name = f"{mod_id} ({len(mod_syms)} genes)"
        modules.append(
            CoexpressionModule(
                module_id=mod_id,
                module_name=mod_name,
                color_hex=color,
                n_genes=len(mod_syms),
                hub_genes=hub_genes,
                genes=mod_syms,
                top_enriched_term=top_term,
            )
        )

    # Numeric trait matrix
    sample_meta_map = {s.sample_id: s for s in active_samples}
    active_meta = [sample_meta_map[sid] for sid in avail_sids]
    traits: dict[str, np.ndarray] = {}
    uniq_conds = list(dict.fromkeys(s.condition for s in active_meta))
    for cond in uniq_conds:
        traits[f"Condition:{cond}"] = np.array(
            [1.0 if s.condition == cond else 0.0 for s in active_meta], dtype=float
        )
    batches = sorted({s.batch for s in active_meta if s.batch})
    if len(batches) >= 2:
        b_ref = batches[1]
        traits[f"Batch:{b_ref}"] = np.array(
            [1.0 if s.batch == b_ref else 0.0 for s in active_meta], dtype=float
        )
    sexes = sorted({s.sex for s in active_meta if s.sex in ("M", "F")})
    if len(sexes) >= 2:
        traits["Sex:M"] = np.array(
            [1.0 if s.sex == "M" else 0.0 for s in active_meta], dtype=float
        )

    trait_names = list(traits.keys())
    raw_mt: list[tuple[str, str, str, float, float]] = []
    for m_idx, mod in enumerate(modules):
        me = eigengenes[m_idx]
        for tname in trait_names:
            tvec = traits[tname]
            if np.std(tvec) < 1e-9 or np.std(me) < 1e-9:
                r_val, p_val = 0.0, 1.0
            else:
                r_raw, p_raw = pearsonr(me, tvec)
                r_val = float(r_raw) if math.isfinite(float(r_raw)) else 0.0
                p_val = min(max(float(p_raw) if math.isfinite(float(p_raw)) else 1.0, 1e-300), 1.0)
            raw_mt.append((mod.module_id, mod.module_name, tname, r_val, p_val))

    mt_rows: list[ModuleTraitCorrelationRow] = []
    if raw_mt:
        _, padj_mt, _, _ = multipletests(np.array([x[4] for x in raw_mt], dtype=float), method="fdr_bh")
        for idx, (mid, mname, tname, r_val, pv) in enumerate(raw_mt):
            mt_rows.append(
                ModuleTraitCorrelationRow(
                    module_id=mid,
                    module_name=mname,
                    trait=tname,
                    correlation=round(r_val, 4),
                    pvalue=pv,
                    padj=float(padj_mt[idx]),
                )
            )

    insights: list[InsightCard] = []
    if mt_rows:
        best = max(mt_rows, key=lambda x: abs(x.correlation))
        insights.append(
            InsightCard(
                id="coexp_top_module",
                severity="success" if best.padj < 0.05 else "info",
                title=f"Co-Expression: {best.module_id} Correlates with {best.trait}",
                message=(
                    f"Detected {len(modules)} signed co-expression modules across {n_keep} variable genes. "
                    f"Strongest trait link: {best.module_name} vs. {best.trait} (r = {best.correlation:+.2f}, FDR = {best.padj:.2e})."
                ),
                action_label="View Module-Trait Heatmap",
                action_target="mechanisms",
                action_payload={"action": "navigate", "section": "mechanisms", "chart": "coexpression_trait"},
            )
        )

    res = CoexpressionResult(
        dataset_id=req.dataset_id,
        n_genes_clustered=n_keep,
        soft_power=req.soft_power,
        modules=modules,
        traits=trait_names,
        module_trait_rows=mt_rows,
        eigengene_sample_ids=avail_sids,
        eigengene_matrix=[[round(float(v), 4) for v in me.tolist()] for me in eigengenes],
        insight_cards=insights,
    )
    REGISTRY.put_coexpression(req.dataset_id, res)
    return res
