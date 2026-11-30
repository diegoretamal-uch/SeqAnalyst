"""
Phase 2 Wet-Lab & Multi-Contrast Validation (`validation.py`):
- Monday-Morning Wet-Lab Validation Shortlist (consistency, expressibility, centrality, functional tags)
- Dataset-Specific RT-qPCR Housekeeping Stability Checker (`ACTB`, `GAPDH`, `RPLP0`, `HPRT1`, `TBP`, `B2M`, `PPIA`, `TFRC`)
- Multi-Contrast 4-Quadrant Fold-Change Scatter (`compare_quadrant`)
- Multi-Contrast 2-6 Set Overlap / UpSet / Venn Buckets (`compare_contrast_overlap`)
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
from scipy.stats import f_oneway, pearsonr, spearmanr

from seqanalyst_engine.exploratory import compute_deseq2_size_factors
from seqanalyst_engine.resources import (
    load_housekeeping_config,
    load_tf_regulons,
    lookup_gene_annotation,
)
from seqanalyst_engine.schemas import (
    ContrastOverlapRequest,
    ContrastOverlapResult,
    DeseqDiagnosticsRequest,
    DeseqGeneRow,
    HousekeepingGeneRow,
    HousekeepingRequest,
    HousekeepingResult,
    InsightCard,
    OverlapIntersectionBucket,
    QuadrantCategory,
    QuadrantCompareRequest,
    QuadrantCompareResult,
    QuadrantGenePoint,
    ValidationCandidateRow,
    ValidationShortlistRequest,
    ValidationShortlistResult,
)
from seqanalyst_engine.state import REGISTRY


def _resolve_norm_matrix(dataset_id: str, analysis_id: str | None = None) -> pd.DataFrame | None:
    ds = REGISTRY.get_dataset(dataset_id)
    if analysis_id and analysis_id in REGISTRY.deseq_analyses:
        st = REGISTRY.get_deseq(analysis_id)
        if st.norm_counts_df is not None and not st.norm_counts_df.empty:
            return st.norm_counts_df
    if ds.default_analysis_id and ds.default_analysis_id in REGISTRY.deseq_analyses:
        st = REGISTRY.get_deseq(ds.default_analysis_id)
        if st.norm_counts_df is not None and not st.norm_counts_df.empty:
            return st.norm_counts_df
    exp = REGISTRY.get_exploratory(dataset_id)
    if exp is not None and not exp.norm_counts_df.empty:
        return exp.norm_counts_df
    if ds.counts_df is not None and not ds.counts_df.empty:
        active_sids = [s.sample_id for s in ds.samples if not s.excluded and s.sample_id in ds.counts_df.columns]
        sub = ds.counts_df[active_sids]
        sf = compute_deseq2_size_factors(sub)
        return sub.divide(sf, axis=1)
    if ds.external_norm_df is not None and not ds.external_norm_df.empty:
        return ds.external_norm_df
    return None


def run_validation_shortlist(req: ValidationShortlistRequest) -> ValidationShortlistResult:
    """
    Score & rank candidate DEGs for wet-lab validation (qPCR/WB/ELISA/IHC) by:
    - replicate consistency (low within-group CV%, non-fragile, low Cook's distance)
    - expressibility (baseMean >= min_base_mean, optional TPM >= min_tpm)
    - pathway / TF regulon centrality (leading-edge & regulon membership)
    - functional druggability/assay tags (`TF`, `Kinase`, `Secreted`, `SurfaceReceptor`, `MetabolicEnzyme`)
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    de_stored = REGISTRY.get_deseq(req.analysis_id)
    de_res = de_stored.result

    norm_df = _resolve_norm_matrix(req.dataset_id, req.analysis_id)
    tpm_df = ds.abundance_tpm_df

    # Ensure diagnostics / fragility flags are available if counts exist
    diag = REGISTRY.get_deseq_diagnostics(req.analysis_id)
    if diag is None and de_stored.included_counts_df is not None:
        from seqanalyst_engine.deseq_runner import run_deseq_diagnostics

        diag = run_deseq_diagnostics(
            DeseqDiagnosticsRequest(dataset_id=req.dataset_id, analysis_id=req.analysis_id)
        )
    fragile_gids = {f.gene_id for f in diag.fragile_degs if f.is_fragile} if diag else set()

    # Collect GSEA leading-edge gene counts & pathway tags
    le_pathways_by_sym: dict[str, list[str]] = {}
    target_gsea_id = req.gsea_id
    if not target_gsea_id:
        for gid_k, gst in REGISTRY.gsea_results.items():
            if gst.result.analysis_id == req.analysis_id:
                target_gsea_id = gid_k
                break
    if target_gsea_id and target_gsea_id in REGISTRY.gsea_results:
        gsea_res = REGISTRY.get_gsea(target_gsea_id).result
        for pw in gsea_res.pathways:
            if pw.padj <= 0.25:
                for g in pw.leading_edge_genes:
                    le_pathways_by_sym.setdefault(g.upper(), []).append(pw.display_name)

    # Collect TF regulon support
    tf_by_sym: dict[str, list[str]] = {}
    tf_net = load_tf_regulons(ds.species)
    if not tf_net.empty:
        # Weight by active TFs if mechanisms already run
        mech = REGISTRY.get_mechanisms_activity(req.analysis_id)
        active_tfs = {t.tf_name for t in mech.tf_activities if t.padj < 0.1} if mech else None
        for _, row in tf_net.iterrows():
            tf_name = str(row["source"])
            if active_tfs is not None and tf_name not in active_tfs:
                continue
            tgt_up = str(row["target"]).strip().upper()
            tf_by_sym.setdefault(tgt_up, []).append(f"TF:{tf_name}")

    # Sample condition groups for within-group CV%
    active_samples = [s for s in ds.samples if not s.excluded]
    cond_samples: dict[str, list[str]] = {}
    for s in active_samples:
        cond_samples.setdefault(s.condition, []).append(s.sample_id)

    func_filter_set = {f.strip() for f in req.functional_filter if f.strip()}
    candidates: list[ValidationCandidateRow] = []
    n_evaluated = 0

    for r in de_res.rows:
        if r.padj > req.alpha or abs(r.log2FoldChange) < req.lfc_cutoff:
            continue
        n_evaluated += 1
        is_fragile = r.gene_id in fragile_gids or (r.cooks_max is not None and r.cooks_max > 25.0)
        if req.exclude_fragile and is_fragile:
            continue

        ann = lookup_gene_annotation(r.gene_id, ds.species)
        fclasses = list(ann.functional_classes) if ann else []
        if func_filter_set and not (set(fclasses) & func_filter_set):
            continue

        if r.baseMean < req.min_base_mean:
            continue

        mean_tpm: float | None = None
        if tpm_df is not None and r.gene_id in tpm_df.index:
            sids = [s.sample_id for s in active_samples if s.sample_id in tpm_df.columns]
            if sids:
                mean_tpm = float(tpm_df.loc[r.gene_id, sids].mean())
                if mean_tpm < req.min_tpm:
                    continue

        # Within-group CV%
        within_cv_pct = 20.0
        if norm_df is not None and r.gene_id in norm_df.index:
            cvs: list[float] = []
            for sids in cond_samples.values():
                avail = [sid for sid in sids if sid in norm_df.columns]
                if len(avail) >= 2:
                    vals = norm_df.loc[r.gene_id, avail].values.astype(float)
                    m = float(np.mean(vals))
                    sd = float(np.std(vals, ddof=1))
                    if m > 1e-6:
                        cvs.append((sd / m) * 100.0)
            if cvs:
                within_cv_pct = float(np.mean(cvs))

        # Component scores in [0, 1]
        cooks_pen = 0.0
        if r.cooks_max is not None and r.cooks_max > 3.0:
            cooks_pen = min(0.5, (r.cooks_max - 3.0) / 30.0)
        consistency = max(0.0, 1.0 - within_cv_pct / 80.0 - cooks_pen - (0.5 if is_fragile else 0.0))

        expressibility = min(1.0, math.log10(max(r.baseMean, 1.0)) / 4.0)
        if mean_tpm is not None:
            expressibility = 0.5 * expressibility + 0.5 * min(1.0, math.log10(max(mean_tpm, 1.0)) / 2.5)

        sym_up = (r.symbol or r.gene_id).upper()
        pw_hits = list(dict.fromkeys(le_pathways_by_sym.get(sym_up, [])))
        tf_hits = list(dict.fromkeys(tf_by_sym.get(sym_up, [])))
        support = (pw_hits[:3] + tf_hits[:3])[:5]
        centrality = min(1.0, (len(pw_hits) * 0.25 + len(tf_hits) * 0.2 + (0.15 if fclasses else 0.0)))

        sig_strength = min(1.0, r.pi_score / 25.0)
        composite = 0.35 * consistency + 0.25 * expressibility + 0.25 * centrality + 0.15 * sig_strength

        direction: str = "Up" if r.log2FoldChange >= 0 else "Down"
        tag_str = f"[{', '.join(fclasses)}] " if fclasses else ""
        sup_str = f" Supports {', '.join(support[:2])}." if support else ""
        rationale = (
            f"{tag_str}{direction} {abs(r.log2FoldChange):.2f} log2FC (padj={r.padj:.1e}), "
            f"within-group CV={within_cv_pct:.1f}%, baseMean={r.baseMean:.0f}.{sup_str}"
        )

        candidates.append(
            ValidationCandidateRow(
                rank=0,
                gene_id=r.gene_id,
                symbol=r.symbol,
                direction=direction,  # type: ignore[arg-type]
                log2FoldChange=r.log2FoldChange,
                padj=r.padj,
                baseMean=r.baseMean,
                mean_tpm=round(mean_tpm, 2) if mean_tpm is not None else None,
                within_group_cv_pct=round(within_cv_pct, 2),
                cooks_max=r.cooks_max,
                is_fragile=is_fragile,
                consistency_score=round(consistency, 4),
                expressibility_score=round(expressibility, 4),
                centrality_score=round(centrality, 4),
                composite_score=round(composite, 4),
                functional_classes=fclasses,
                supporting_pathways_or_tfs=support,
                rationale=rationale,
            )
        )

    candidates.sort(key=lambda c: (-c.composite_score, c.padj))
    top_candidates = candidates[: max(1, req.top_n)]
    for idx, c in enumerate(top_candidates, start=1):
        c.rank = idx

    insights: list[InsightCard] = []
    if top_candidates:
        c1 = top_candidates[0]
        insights.append(
            InsightCard(
                id="val_top_candidate",
                severity="success",
                title=f"Top Wet-Lab Validation Candidate: {c1.symbol}",
                message=(
                    f"Evaluated {n_evaluated} DEGs; ranked {len(top_candidates)} reproducible candidates "
                    f"(excluding {len(fragile_gids)} fragile outlier(s)). "
                    f"#1: {c1.symbol} (log2FC={c1.log2FoldChange:+.2f}, CV={c1.within_group_cv_pct:.1f}%)."
                ),
                action_label=f"Inspect {c1.symbol} Beeswarm",
                action_target=f"beeswarm:{c1.gene_id}",
                action_payload={"action": "navigate", "section": "validation"},
            )
        )

    result = ValidationShortlistResult(
        dataset_id=req.dataset_id,
        analysis_id=req.analysis_id,
        n_candidates_evaluated=n_evaluated,
        candidates=top_candidates,
        insight_cards=insights,
    )
    REGISTRY.put_validation_shortlist(req.analysis_id, result)
    return result


def run_housekeeping_audit(req: HousekeepingRequest) -> HousekeepingResult:
    """
    Audit classic RT-qPCR housekeeping reference genes (`ACTB`, `GAPDH`, `RPLP0`, `HPRT1`,
    `TBP`, `B2M`, `PPIA`, `TFRC` + mouse orthologs) in the active dataset.
    Explicitly flags shifted/high-CV controls (e.g., GAPDH) and recommends invariant controls.
    """
    ds = REGISTRY.get_dataset(req.dataset_id)
    cfg = load_housekeeping_config()
    sp_key = "mouse" if ds.species == "mouse" else "human"
    base_hk = list(cfg.get(sp_key, {}).get("housekeeping", ["ACTB", "GAPDH", "RPLP0", "HPRT1", "TBP", "B2M", "PPIA", "TFRC"]))
    candidates = list(dict.fromkeys(base_hk + [c.strip() for c in req.custom_candidates if c.strip()]))

    target_aid = req.analysis_id or ds.default_analysis_id
    de_rows_by_sym: dict[str, DeseqGeneRow] = {}
    if target_aid and target_aid in REGISTRY.deseq_analyses:
        for r in REGISTRY.get_deseq(target_aid).result.rows:
            de_rows_by_sym[r.symbol.upper()] = r
            de_rows_by_sym[r.gene_id.upper()] = r

    norm_df = _resolve_norm_matrix(req.dataset_id, target_aid)
    active_samples = [s for s in ds.samples if not s.excluded]
    avail_sids = (
        [s.sample_id for s in active_samples if s.sample_id in norm_df.columns]
        if norm_df is not None
        else []
    )
    cond_groups: dict[str, list[str]] = {}
    for s in active_samples:
        if s.sample_id in avail_sids:
            cond_groups.setdefault(s.condition, []).append(s.sample_id)

    # Map norm_df index to upper symbols
    sym_to_gid: dict[str, str] = {}
    if norm_df is not None:
        for gid in norm_df.index.astype(str):
            ann = lookup_gene_annotation(gid, ds.species)
            if ann:
                sym_to_gid.setdefault(ann.symbol.upper(), gid)
            sym_to_gid.setdefault(gid.upper(), gid)

    found_rows: list[HousekeepingGeneRow] = []
    missing_rows: list[HousekeepingGeneRow] = []

    for sym in candidates:
        sym_up = sym.upper()
        de_r = de_rows_by_sym.get(sym_up)
        gid = sym_to_gid.get(sym_up) or (de_r.gene_id if de_r else None)

        if gid is None and de_r is None:
            missing_rows.append(
                HousekeepingGeneRow(
                    gene_id=sym,
                    symbol=sym,
                    found_in_dataset=False,
                    mean_expression=0.0,
                    overall_cv_pct=0.0,
                    within_group_cv_pct=0.0,
                    abs_log2fc=0.0,
                    log2fc=0.0,
                    padj=1.0,
                    stability_score=0.0,
                    rank=0,
                    is_stable=False,
                    status="Unstable",
                    warning_message=f"{sym} not detected in dataset.",
                )
            )
            continue

        mean_expr = de_r.baseMean if de_r else 0.0
        overall_cv = 0.0
        within_cv = 0.0
        group_vecs: list[np.ndarray] = []

        if norm_df is not None and gid in norm_df.index and avail_sids:
            vals = norm_df.loc[gid, avail_sids].values.astype(float)
            mean_expr = float(np.mean(vals))
            sd_all = float(np.std(vals, ddof=1)) if len(vals) > 1 else 0.0
            overall_cv = (sd_all / mean_expr * 100.0) if mean_expr > 1e-9 else 0.0

            w_cvs: list[float] = []
            for sids in cond_groups.values():
                gvals = norm_df.loc[gid, sids].values.astype(float)
                group_vecs.append(gvals)
                gm = float(np.mean(gvals))
                gsd = float(np.std(gvals, ddof=1)) if len(gvals) > 1 else 0.0
                if gm > 1e-9:
                    w_cvs.append(gsd / gm * 100.0)
            within_cv = float(np.mean(w_cvs)) if w_cvs else overall_cv

        if de_r is not None:
            lfc = de_r.log2FoldChange
            abs_lfc = abs(lfc)
            padj = de_r.padj
        elif len(group_vecs) >= 2:
            group_means = [float(np.mean(v)) for v in group_vecs]
            log_means = [math.log2(max(m, 1.0)) for m in group_means]
            lfc = max(log_means) - min(log_means)
            abs_lfc = abs(lfc)
            try:
                _, pval = f_oneway(*group_vecs)
                padj = float(pval) if math.isfinite(float(pval)) else 1.0
            except ValueError:
                padj = 1.0
        else:
            lfc = 0.0
            abs_lfc = 0.0
            padj = 1.0

        unstable = (
            abs_lfc >= req.lfc_warning_threshold
            or padj <= req.padj_warning_threshold
            or overall_cv >= req.cv_warning_threshold_pct
        )
        stab_score = max(
            0.0,
            min(
                100.0,
                100.0
                - 25.0 * abs_lfc
                - 1.8 * overall_cv
                - (20.0 if padj <= req.padj_warning_threshold else 0.0),
            ),
        )

        warn_msg: str | None = None
        if unstable:
            status = "Unstable"
            reasons: list[str] = []
            if abs_lfc >= req.lfc_warning_threshold or padj <= req.padj_warning_threshold:
                reasons.append(f"log2FC = {lfc:+.2f}, padj = {padj:.2e}")
            if overall_cv >= req.cv_warning_threshold_pct:
                reasons.append(f"CV = {overall_cv:.1f}%")
            warn_msg = (
                f"Warning: {sym} is significantly shifted/variable ({'; '.join(reasons)}) — "
                "avoid as an RT-qPCR reference gene."
            )
        elif overall_cv < 10.0 and abs_lfc < 0.25 and padj > 0.10:
            status = "Recommended"
        else:
            status = "Acceptable"

        found_rows.append(
            HousekeepingGeneRow(
                gene_id=gid or sym,
                symbol=de_r.symbol if de_r else sym,
                found_in_dataset=True,
                mean_expression=round(mean_expr, 2),
                overall_cv_pct=round(overall_cv, 3),
                within_group_cv_pct=round(within_cv, 3),
                abs_log2fc=round(abs_lfc, 4),
                log2fc=round(lfc, 4),
                padj=padj,
                stability_score=round(stab_score, 2),
                rank=0,
                is_stable=not unstable,
                status=status,  # type: ignore[arg-type]
                warning_message=warn_msg,
            )
        )

    found_rows.sort(key=lambda r: (-r.stability_score, r.overall_cv_pct, r.abs_log2fc))
    all_rows = found_rows + missing_rows
    for idx, r in enumerate(all_rows, start=1):
        r.rank = idx

    recommended = [r.symbol for r in found_rows if r.status == "Recommended"]
    if not recommended:
        recommended = [r.symbol for r in found_rows if r.is_stable][:2]
    unstable_list = [r.symbol for r in found_rows if not r.is_stable]

    insights: list[InsightCard] = []
    if unstable_list:
        bad = next(r for r in found_rows if r.symbol == unstable_list[0])
        best_lbl = ", ".join(recommended[:2]) if recommended else "none"
        insights.append(
            InsightCard(
                id="hk_unstable_warning",
                severity="warning",
                title=f"Housekeeping Alert: {', '.join(unstable_list)} Unstable",
                message=(
                    f"{bad.symbol} shifts across conditions (log2FC = {bad.log2fc:+.2f}, CV = {bad.overall_cv_pct:.1f}%, "
                    f"padj = {bad.padj:.2e}). Best invariant RT-qPCR control(s): {best_lbl}."
                ),
                action_label="View Housekeeping Stability",
                action_target="validation",
                action_payload={"action": "navigate", "section": "validation", "chart": "housekeeping_stability"},
            )
        )
    elif recommended:
        insights.append(
            InsightCard(
                id="hk_all_stable",
                severity="success",
                title=f"Recommended RT-qPCR Controls: {', '.join(recommended[:3])}",
                message="Top reference genes exhibit low expression variance (CV < 10%) and zero differential shift.",
                action_label="View Housekeeping Plot",
                action_target="validation",
                action_payload={"action": "navigate", "section": "validation", "chart": "housekeeping_stability"},
            )
        )

    res = HousekeepingResult(
        dataset_id=req.dataset_id,
        species=ds.species,
        recommended_controls=recommended,
        unstable_controls=unstable_list,
        rows=all_rows,
        insight_cards=insights,
    )
    REGISTRY.put_housekeeping(req.dataset_id, res)
    return res


def compare_quadrant(req: QuadrantCompareRequest) -> QuadrantCompareResult:
    """
    Compare two DESeq2 contrasts (`log2FC_A` vs `log2FC_B`), classifying
    Shared Up, Shared Down, Rescued (Opposite), Contrast-A Only, Contrast-B Only, and NS.
    """
    st_a = REGISTRY.get_deseq(req.analysis_id_a)
    st_b = REGISTRY.get_deseq(req.analysis_id_b)
    res_a = st_a.result
    res_b = st_b.result

    map_a = {r.gene_id: r for r in res_a.rows}
    map_b = {r.gene_id: r for r in res_b.rows}
    shared_gids = [gid for gid in map_a if gid in map_b]

    if not shared_gids:
        # Fallback match by symbol
        sym_a = {r.symbol.upper(): r for r in res_a.rows}
        sym_b = {r.symbol.upper(): r for r in res_b.rows}
        pairs = [(sym_a[s], sym_b[s]) for s in sym_a if s in sym_b]
    else:
        pairs = [(map_a[gid], map_b[gid]) for gid in shared_gids]

    if len(pairs) < 2:
        raise ValueError("Too few shared genes (<2) between the two selected contrasts.")

    lfc_a_arr = np.array(
        [
            (ra.log2FoldChange_shrunk if req.use_shrunk_lfc and ra.log2FoldChange_shrunk is not None else ra.log2FoldChange)
            for ra, _ in pairs
        ],
        dtype=float,
    )
    lfc_b_arr = np.array(
        [
            (rb.log2FoldChange_shrunk if req.use_shrunk_lfc and rb.log2FoldChange_shrunk is not None else rb.log2FoldChange)
            for _, rb in pairs
        ],
        dtype=float,
    )

    r_val, p_val = pearsonr(lfc_a_arr, lfc_b_arr)
    rho_val, _ = spearmanr(lfc_a_arr, lfc_b_arr)

    counts_by_cat: dict[str, int] = {
        "Shared_Up": 0,
        "Shared_Down": 0,
        "Rescued_Opposite": 0,
        "Contrast_A_Only": 0,
        "Contrast_B_Only": 0,
        "NS": 0,
    }
    points: list[QuadrantGenePoint] = []
    rescued_candidates: list[tuple[float, str]] = []
    concordant_candidates: list[tuple[float, str]] = []

    for idx, (ra, rb) in enumerate(pairs):
        la = float(lfc_a_arr[idx])
        lb = float(lfc_b_arr[idx])
        sig_a = ra.padj <= req.alpha and abs(la) >= req.lfc_cutoff
        sig_b = rb.padj <= req.alpha and abs(lb) >= req.lfc_cutoff

        cat: QuadrantCategory
        is_rescued = False
        is_concordant = False

        if sig_a and sig_b:
            if la > 0 and lb > 0:
                cat = "Shared_Up"
                is_concordant = True
                concordant_candidates.append((abs(la) + abs(lb), ra.symbol))
            elif la < 0 and lb < 0:
                cat = "Shared_Down"
                is_concordant = True
                concordant_candidates.append((abs(la) + abs(lb), ra.symbol))
            else:
                cat = "Rescued_Opposite"
                is_rescued = True
                rescued_candidates.append((abs(la) + abs(lb), ra.symbol))
        elif sig_a:
            cat = "Contrast_A_Only"
        elif sig_b:
            cat = "Contrast_B_Only"
        else:
            cat = "NS"

        counts_by_cat[cat] += 1
        points.append(
            QuadrantGenePoint(
                gene_id=ra.gene_id,
                symbol=ra.symbol,
                lfc_a=round(la, 4),
                lfc_b=round(lb, 4),
                padj_a=ra.padj,
                padj_b=rb.padj,
                category=cat,
                is_rescued=is_rescued,
                is_concordant=is_concordant,
            )
        )

    rescued_candidates.sort(reverse=True)
    concordant_candidates.sort(reverse=True)
    n_res_lbl = min(len(rescued_candidates), max(4, req.top_n_labels // 2))
    suggested = [sym for _, sym in rescued_candidates[:n_res_lbl]]
    for _, sym in concordant_candidates:
        if len(suggested) >= req.top_n_labels:
            break
        if sym not in suggested:
            suggested.append(sym)

    r_clean = float(r_val) if math.isfinite(float(r_val)) else 0.0
    p_clean = float(p_val) if math.isfinite(float(p_val)) else 1.0
    rho_clean = float(rho_val) if math.isfinite(float(rho_val)) else 0.0

    insights: list[InsightCard] = [
        InsightCard(
            id="quadrant_summary",
            severity="success" if counts_by_cat["Rescued_Opposite"] > 0 else "info",
            title=(
                f"4-Quadrant: {counts_by_cat['Rescued_Opposite']} Rescued, "
                f"{counts_by_cat['Shared_Up'] + counts_by_cat['Shared_Down']} Concordant"
            ),
            message=(
                f"{res_a.contrast.name} vs. {res_b.contrast.name}: r = {r_clean:+.2f} (rho = {rho_clean:+.2f}). "
                f"Identified {counts_by_cat['Rescued_Opposite']} opposite-direction (rescued) genes, "
                f"{counts_by_cat['Shared_Up']} shared up, and {counts_by_cat['Shared_Down']} shared down."
            ),
            action_label="Open 4-Quadrant Plot",
            action_target="comparison",
            action_payload={"action": "navigate", "section": "comparison", "chart": "quadrant_scatter"},
        )
    ]

    return QuadrantCompareResult(
        dataset_id=req.dataset_id,
        analysis_id_a=req.analysis_id_a,
        analysis_id_b=req.analysis_id_b,
        contrast_a_label=res_a.contrast.name,
        contrast_b_label=res_b.contrast.name,
        n_shared_genes=len(pairs),
        pearson_r=round(r_clean, 4),
        pearson_p=p_clean,
        spearman_rho=round(rho_clean, 4),
        counts_by_category=counts_by_cat,
        points=points,
        suggested_labels=suggested,
        insight_cards=insights,
    )


def compare_contrast_overlap(req: ContrastOverlapRequest) -> ContrastOverlapResult:
    """Compute exact 2-6 contrast DEG intersection buckets for Venn / UpSet diagrams."""
    if len(req.analysis_ids) < 2 or len(req.analysis_ids) > 6:
        raise ValueError("Contrast overlap requires between 2 and 6 DESeq2 analyses.")

    contrast_labels: list[str] = []
    deg_sets: list[set[str]] = []
    set_sizes: dict[str, int] = {}

    for aid in req.analysis_ids:
        de_res = REGISTRY.get_deseq(aid).result
        lbl = de_res.contrast.name
        if lbl in set_sizes:
            lbl = f"{lbl} ({aid[:6]})"
        contrast_labels.append(lbl)

        gset: set[str] = set()
        for r in de_res.rows:
            if r.padj > req.alpha:
                continue
            if (
                (req.direction_filter == "Up" and r.log2FoldChange >= req.lfc_cutoff)
                or (req.direction_filter == "Down" and r.log2FoldChange <= -req.lfc_cutoff)
                or (req.direction_filter == "All" and abs(r.log2FoldChange) >= req.lfc_cutoff)
            ):
                gset.add(r.symbol or r.gene_id)
        deg_sets.append(gset)
        set_sizes[lbl] = len(gset)

    universe = sorted(set().union(*deg_sets))
    k = len(deg_sets)
    bucket_map: dict[tuple[int, ...], list[str]] = {}
    for g in universe:
        mask = tuple(1 if g in deg_sets[i] else 0 for i in range(k))
        if any(mask):
            bucket_map.setdefault(mask, []).append(g)

    buckets: list[OverlapIntersectionBucket] = []
    for mask, genes in bucket_map.items():
        included_names = [contrast_labels[i] for i, bit in enumerate(mask) if bit == 1]
        bucket_id = "&".join(str(b) for b in mask)
        buckets.append(
            OverlapIntersectionBucket(
                bucket_id=bucket_id,
                contrast_names=included_names,
                binary_mask=list(mask),
                count=len(genes),
                genes=sorted(genes),
            )
        )
    buckets.sort(key=lambda b: (-b.count, -sum(b.binary_mask)))

    insights: list[InsightCard] = []
    if buckets:
        all_shared = next((b for b in buckets if sum(b.binary_mask) == k), None)
        shared_cnt = all_shared.count if all_shared else 0
        insights.append(
            InsightCard(
                id="overlap_summary",
                severity="info",
                title=f"Contrast Overlap ({len(universe)} Unique {req.direction_filter} DEGs)",
                message=(
                    f"Across {k} contrasts, {shared_cnt} DEGs are shared across all contrasts "
                    f"and {len(buckets)} non-empty intersection buckets were identified."
                ),
                action_label="View UpSet / Venn",
                action_target="comparison",
                action_payload={"action": "navigate", "section": "comparison", "chart": "upset_venn"},
            )
        )

    return ContrastOverlapResult(
        dataset_id=req.dataset_id,
        contrast_labels=contrast_labels,
        direction_filter=req.direction_filter,
        set_sizes=set_sizes,
        total_unique_degs=len(universe),
        buckets=buckets,
        insight_cards=insights,
    )
