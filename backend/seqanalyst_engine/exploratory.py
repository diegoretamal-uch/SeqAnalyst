"""
Exploratory RNA-seq analysis: low-count filtering, DESeq2 median-of-ratios
normalization, VST, log2(CPM+1), SVD PCA + 95% confidence ellipses + Scree +
PC-vs-Factor ANOVA (statsmodels), and hierarchical sample clustering (scipy).
"""

from __future__ import annotations

import math
import warnings

import numpy as np
import pandas as pd
import statsmodels.api as sm
from pydeseq2.dds import DeseqDataSet
from scipy.cluster.hierarchy import leaves_list, linkage
from scipy.spatial.distance import pdist, squareform
from scipy.stats import chi2
from statsmodels.formula.api import ols

from seqanalyst_engine.schemas import (
    ExploratoryRequest,
    ExploratoryResult,
    FactorPCAnovaRow,
    InsightCard,
    PCAEllipse,
    PCAPoint,
    SampleDistanceHeatmap,
    SampleMetadataRow,
)
from seqanalyst_engine.state import REGISTRY, StoredExploratory


def _resolve_active_samples(
    base_samples: list[SampleMetadataRow],
    excluded_samples: list[str],
    overrides: list[SampleMetadataRow] | None,
) -> list[SampleMetadataRow]:
    source = overrides if overrides is not None else base_samples
    excl_set = set(excluded_samples)
    return [s for s in source if (s.sample_id not in excl_set and not s.excluded)]


def compute_deseq2_size_factors(counts: pd.DataFrame) -> pd.Series:
    """
    Compute DESeq2 median-of-ratios size factors on a `genes x samples` matrix.
    Falls back to poscounts geometric mean if no genes have all-positive counts.
    """
    vals = counts.values.astype(np.float64)
    with np.errstate(divide="ignore", invalid="ignore"):
        log_vals = np.where(vals > 0, np.log(vals), np.nan)
    geo_means = np.exp(np.nanmean(log_vals, axis=1))
    all_pos = np.all(vals > 0, axis=1)
    if np.sum(all_pos) >= 10:
        valid = all_pos & np.isfinite(geo_means) & (geo_means > 0)
    else:
        valid = np.isfinite(geo_means) & (geo_means > 0)

    if np.sum(valid) == 0:
        lib_sizes = vals.sum(axis=0)
        med = np.median(lib_sizes) or 1.0
        return pd.Series(lib_sizes / med, index=counts.columns)

    ratios = vals[valid, :] / geo_means[valid, None]
    sf = np.nanmedian(ratios, axis=0)
    sf = np.where(np.isfinite(sf) & (sf > 0), sf, 1.0)
    # Normalize geometric mean of size factors to 1.0 (DESeq2 convention)
    sf_gm = float(np.exp(np.mean(np.log(sf))))
    if sf_gm > 0:
        sf = sf / sf_gm
    return pd.Series(sf, index=counts.columns)


def run_exploratory(req: ExploratoryRequest) -> ExploratoryResult:
    ds = REGISTRY.get_dataset(req.dataset_id)
    active_samples = _resolve_active_samples(
        ds.samples, req.excluded_samples, req.sample_metadata_overrides
    )
    if len(active_samples) < 2:
        raise ValueError("At least 2 non-excluded samples are required for exploratory analysis.")

    sample_ids = [s.sample_id for s in active_samples]

    if ds.counts_df is not None and not ds.counts_df.empty:
        raw_df = ds.counts_df[sample_ids].copy()
        n_before = len(raw_df)
        keep_mask = (raw_df >= req.min_count).sum(axis=1) >= min(req.min_samples, len(sample_ids))
        filtered_df = raw_df.loc[keep_mask].copy()
        if len(filtered_df) < 2:
            # Fallback to keeping non-zero genes if strict filter leaves < 2 genes
            filtered_df = raw_df.loc[raw_df.sum(axis=1) > 0].copy()
        n_after = len(filtered_df)

        # Compute size factors + DESeq2 normalized counts + log2(CPM+1)
        counts_int = np.rint(filtered_df.clip(lower=0)).astype(int)
        meta_df = pd.DataFrame(
            {
                "condition": [s.condition for s in active_samples],
                "batch": [s.batch or "B1" for s in active_samples],
            },
            index=sample_ids,
        )

        norm_counts_df: pd.DataFrame
        vst_df: pd.DataFrame
        size_factors_series: pd.Series

        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            try:
                dds = DeseqDataSet(
                    counts=counts_int.T,
                    metadata=meta_df,
                    design="~ 1",
                    quiet=True,
                )
                dds.fit_size_factors()
                dds.vst(use_design=False)
                size_factors_series = pd.Series(
                    dds.obs["size_factors"].values, index=sample_ids, dtype=float
                )
                norm_counts_df = pd.DataFrame(
                    dds.layers["normed_counts"].T,
                    index=filtered_df.index,
                    columns=sample_ids,
                )
                vst_df = pd.DataFrame(
                    dds.layers["vst_counts"].T,
                    index=filtered_df.index,
                    columns=sample_ids,
                )
            except (ValueError, RuntimeError, np.linalg.LinAlgError):
                size_factors_series = compute_deseq2_size_factors(filtered_df)
                norm_counts_df = filtered_df.divide(size_factors_series, axis=1)
                vst_df = np.log2(norm_counts_df + 1.0)

        lib_sizes = raw_df.sum(axis=0).replace(0.0, 1.0)
        cpm_df = filtered_df.divide(lib_sizes, axis=1) * 1e6
        log2_cpm_df = np.log2(cpm_df + 1.0)
        deseq2_log2_df = np.log2(norm_counts_df + 1.0)

        if req.norm_method == "vst":
            expr_for_pca = vst_df
        elif req.norm_method == "deseq2_log2":
            expr_for_pca = deseq2_log2_df
        else:
            expr_for_pca = log2_cpm_df

        lib_size_map = {sid: float(raw_df[sid].sum()) for sid in sample_ids}
        detected_map = {sid: int((raw_df[sid] > 0).sum()) for sid in sample_ids}
    elif ds.external_norm_df is not None and not ds.external_norm_df.empty:
        avail_cols = [sid for sid in sample_ids if sid in ds.external_norm_df.columns]
        if len(avail_cols) < 2:
            avail_cols = list(ds.external_norm_df.columns)
            sample_ids = avail_cols
            active_samples = [s for s in active_samples if s.sample_id in set(avail_cols)]
        expr_for_pca = ds.external_norm_df[avail_cols].copy()
        n_before = len(expr_for_pca)
        n_after = len(expr_for_pca)
        norm_counts_df = expr_for_pca
        vst_df = expr_for_pca
        log2_cpm_df = expr_for_pca
        size_factors_series = pd.Series(1.0, index=avail_cols)
        lib_size_map = {sid: float(expr_for_pca[sid].sum()) for sid in avail_cols}
        detected_map = {sid: int((expr_for_pca[sid] > 0).sum()) for sid in avail_cols}
    else:
        raise ValueError(
            "Dataset has neither raw counts nor per-sample expression columns for exploratory analysis."
        )

    # Top variable genes for PCA
    variances = expr_for_pca.var(axis=1, ddof=1).fillna(0.0)
    n_top = min(req.n_top_variable_genes, len(expr_for_pca))
    top_genes = variances.nlargest(n_top).index
    X = expr_for_pca.loc[top_genes, sample_ids].T.values.astype(np.float64)  # samples x genes
    X_centered = X - X.mean(axis=0, keepdims=True)

    u, s, _vt = np.linalg.svd(X_centered, full_matrices=False)
    total_ss = float(np.sum(s**2))
    var_ratios = (s**2) / total_ss if total_ss > 0 else np.zeros_like(s)
    k_pcs = min(req.n_pcs, len(s))
    scores_mat = u[:, :k_pcs] * s[:k_pcs]
    var_ratios_list = [float(x) for x in var_ratios[:k_pcs]]

    pca_points: list[PCAPoint] = []
    for idx, smeta in enumerate(active_samples):
        pca_points.append(
            PCAPoint(
                sample_id=smeta.sample_id,
                condition=smeta.condition,
                batch=smeta.batch,
                sex=smeta.sex,
                scores=[float(v) for v in scores_mat[idx]],
                library_size=lib_size_map[smeta.sample_id],
                detected_genes=detected_map[smeta.sample_id],
            )
        )

    # 95% confidence ellipses for PC pairs
    ellipses_by_pc_pair: dict[str, list[PCAEllipse]] = {}
    chi2_95 = float(chi2.ppf(0.95, df=2))
    pairs = [(i, j) for i in range(k_pcs) for j in range(i + 1, min(k_pcs, 4))]
    for i, j in pairs:
        pair_key = f"{i + 1}-{j + 1}"
        ellipses: list[PCAEllipse] = []
        groups = list(dict.fromkeys(s.condition for s in active_samples))
        for grp in groups:
            g_idx = [k for k, s in enumerate(active_samples) if s.condition == grp]
            if len(g_idx) < 3:
                continue
            pts = scores_mat[g_idx][:, [i, j]]
            cx, cy = float(pts[:, 0].mean()), float(pts[:, 1].mean())
            cov = np.cov(pts, rowvar=False, ddof=1)
            if not np.all(np.isfinite(cov)):
                continue
            eigvals, eigvecs = np.linalg.eigh(cov)
            order = np.argsort(eigvals)[::-1]
            eigvals = np.maximum(eigvals[order], 1e-12)
            eigvecs = eigvecs[:, order]
            rx = float(math.sqrt(chi2_95 * eigvals[0]))
            ry = float(math.sqrt(chi2_95 * eigvals[1]))
            angle_deg = float(math.degrees(math.atan2(eigvecs[1, 0], eigvecs[0, 0])))
            ellipses.append(
                PCAEllipse(
                    group=grp,
                    center_x=cx,
                    center_y=cy,
                    rx=rx,
                    ry=ry,
                    angle_deg=angle_deg,
                    confidence=0.95,
                )
            )
        ellipses_by_pc_pair[pair_key] = ellipses

    # PC-vs-Factor ANOVA via statsmodels OLS
    factor_data: dict[str, list[str]] = {
        "condition": [s.condition for s in active_samples],
    }
    if any(s.batch for s in active_samples):
        factor_data["batch"] = [s.batch or "Unknown" for s in active_samples]
    if any(s.sex for s in active_samples):
        factor_data["sex"] = [s.sex or "Unknown" for s in active_samples]
    extra_keys = sorted({k for s in active_samples for k in s.extra_factors})
    for ek in extra_keys:
        factor_data[ek] = [s.extra_factors.get(ek, "Unknown") for s in active_samples]

    factor_anova: list[FactorPCAnovaRow] = []
    for fname, vals in factor_data.items():
        n_levels = len(set(vals))
        if n_levels < 2 or n_levels >= len(active_samples):
            continue
        for pc_i in range(k_pcs):
            pc_vals = scores_mat[:, pc_i]
            if float(np.var(pc_vals)) < 1e-14:
                continue
            df_anova = pd.DataFrame({"pc": pc_vals, "fac": pd.Categorical(vals)})
            try:
                model = ols("pc ~ C(fac)", data=df_anova).fit()
                tbl = sm.stats.anova_lm(model, typ=2)
                f_val = float(tbl.loc["C(fac)", "F"])
                p_val = float(tbl.loc["C(fac)", "PR(>F)"])
                r2 = float(model.rsquared)
                if math.isfinite(f_val) and math.isfinite(p_val):
                    factor_anova.append(
                        FactorPCAnovaRow(
                            factor=fname,
                            pc=f"PC{pc_i + 1}",
                            f_stat=f_val,
                            p_value=p_val,
                            r_squared=r2,
                        )
                    )
            except (ValueError, KeyError, np.linalg.LinAlgError):
                continue

    # Hierarchical clustering & sample distance matrix
    X_all = expr_for_pca[sample_ids].T.values.astype(np.float64)
    dist_vec = pdist(X_all, metric=req.cluster_distance)
    dist_vec = np.nan_to_num(dist_vec, nan=0.0, posinf=0.0, neginf=0.0)
    dist_mat = squareform(dist_vec)

    if req.cluster_linkage == "ward" and req.cluster_distance != "euclidean":
        Z = linkage(X_all, method="ward")
    else:
        Z = linkage(dist_vec, method=req.cluster_linkage)
    leaf_order = [int(x) for x in leaves_list(Z)]

    # Deterministic Insight Cards
    insights: list[InsightCard] = []
    # Compute global weighted variance explained per factor across evaluated PCs
    batch_rows = [r for r in factor_anova if r.factor == "batch"]
    if batch_rows:
        batch_var_global = sum(
            var_ratios_list[int(r.pc[2:]) - 1] * r.r_squared
            for r in batch_rows
            if (int(r.pc[2:]) - 1) < len(var_ratios_list)
        )
        top_batch = max(batch_rows, key=lambda r: r.r_squared)
        if batch_var_global >= 0.12 or top_batch.p_value < 0.05:
            insights.append(
                InsightCard(
                    id="batch_variance_warning",
                    severity="warning",
                    title=f"Batch Explains {batch_var_global * 100:.1f}% of Variance",
                    message=(
                        f"Batch strongly associates with {top_batch.pc} "
                        f"(R² = {top_batch.r_squared:.2f}, P = {top_batch.p_value:.2e}). "
                        "Use design `~ batch + condition` in Differential Expression."
                    ),
                    action_label="Open DE Design",
                    action_target="differential_expression",
                )
            )

    cond_rows = [r for r in factor_anova if r.factor == "condition"]
    if cond_rows:
        top_cond = max(cond_rows, key=lambda r: r.r_squared)
        insights.append(
            InsightCard(
                id="condition_pca_signal",
                severity="success" if top_cond.p_value < 0.05 else "info",
                title=f"Condition Separates Samples on {top_cond.pc}",
                message=(
                    f"Primary factor `condition` accounts for {top_cond.r_squared * 100:.1f}% "
                    f"of {top_cond.pc} variance (F = {top_cond.f_stat:.2f}, P = {top_cond.p_value:.2e})."
                ),
                action_label="Run Differential Expression",
                action_target="differential_expression",
            )
        )

    result = ExploratoryResult(
        dataset_id=req.dataset_id,
        n_genes_before_filter=n_before,
        n_genes_after_filter=n_after,
        norm_method=req.norm_method,
        size_factors={k: float(v) for k, v in size_factors_series.items()},
        pca_points=pca_points,
        variance_explained_ratio=var_ratios_list,
        ellipses_by_pc_pair=ellipses_by_pc_pair,
        factor_anova=factor_anova,
        sample_distance_heatmap=SampleDistanceHeatmap(
            sample_ids=sample_ids,
            matrix=[[float(c) for c in row] for row in dist_mat.tolist()],
            linkage_matrix=[[float(c) for c in row] for row in Z.tolist()],
            leaf_order=leaf_order,
        ),
        insight_cards=insights,
    )

    REGISTRY.put_exploratory(
        req.dataset_id,
        StoredExploratory(
            result=result,
            norm_counts_df=norm_counts_df,
            vst_df=vst_df,
            log2_cpm_df=log2_cpm_df,
        ),
    )
    return result
