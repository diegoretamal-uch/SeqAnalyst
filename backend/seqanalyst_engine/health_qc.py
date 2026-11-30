"""
Dataset Health Scorecard & Sample-Integrity Guardrails (Phase 2 R1):
- Inferred biological sex & sample-swap detector (XIST vs Y-chromosome markers)
- Contamination & library composition audit (MT%, rRNA%, hemoglobin%, top-5 genes)
- Linear-model transcriptome variance partitioning (Condition, Batch, Sex, Covariates, Residual)
- Design matrix rank, confounding, and low-replicate (n < 3) guardrails
"""

from __future__ import annotations

import re
from typing import Literal

import numpy as np
import pandas as pd

from seqanalyst_engine.exploratory import compute_deseq2_size_factors
from seqanalyst_engine.resources import load_housekeeping_config, lookup_gene_annotation
from seqanalyst_engine.schemas import (
    ContaminationSampleRow,
    ContaminationSummary,
    DeseqDiagnosticsRequest,
    DeseqDiagnosticsResult,
    DesignGuardrails,
    HealthScorecardRequest,
    HealthScorecardResult,
    InferredSex,
    InsightCard,
    SampleMetadataRow,
    SexConcordanceRow,
    SexConcordanceSummary,
    Species,
    VariancePartitionFactorRow,
    VariancePartitioningResult,
)
from seqanalyst_engine.state import REGISTRY


def _parse_terms(formula: str) -> list[str]:
    cleaned = formula.strip().removeprefix("~")
    parts = [p.strip() for p in cleaned.split("+") if p.strip()]
    terms: list[str] = []
    for p in parts:
        for sub in re.split(r"[:*]", p):
            s_clean = sub.strip()
            if s_clean and s_clean not in terms:
                terms.append(s_clean)
    return terms or ["condition"]


def _resolve_active_samples(
    base_samples: list[SampleMetadataRow],
    excluded_samples: list[str],
    overrides: list[SampleMetadataRow] | None,
) -> list[SampleMetadataRow]:
    source = overrides if overrides is not None else base_samples
    excl = set(excluded_samples)
    return [s for s in source if (s.sample_id not in excl and not s.excluded)]


def _factor_value(sample: SampleMetadataRow, factor: str) -> str:
    if factor == "condition":
        return sample.condition
    if factor == "batch":
        return sample.batch or ""
    if factor == "sex":
        return sample.sex or ""
    return sample.extra_factors.get(factor, "")


def evaluate_design_guardrails(
    samples: list[SampleMetadataRow],
    design_formula: str,
    contrast_factor: str = "condition",
) -> DesignGuardrails:
    """Inspect design matrix rank, factor confounding, and replicate counts."""
    if not samples:
        return DesignGuardrails(
            design_formula=design_formula,
            design_full_rank=False,
            matrix_rank=0,
            n_columns=0,
            confounded_pairs=[],
            min_group_size=0,
            group_sizes={},
            low_replicate_warning=True,
            warnings=["No active samples available for design evaluation."],
        )

    terms = _parse_terms(design_formula)
    data: dict[str, list[str]] = {}
    for t in terms:
        vals = [_factor_value(s, t) or "Missing" for s in samples]
        data[t] = vals
    meta = pd.DataFrame(data, index=[s.sample_id for s in samples])

    # Group sizes on the primary contrast factor
    primary_vals = [_factor_value(s, contrast_factor) or "Unknown" for s in samples]
    group_sizes: dict[str, int] = {}
    for v in primary_vals:
        group_sizes[v] = group_sizes.get(v, 0) + 1
    min_group_size = min(group_sizes.values()) if group_sizes else 0
    low_rep = min_group_size < 3

    warnings_list: list[str] = []
    confounded_pairs: list[str] = []

    # Build model matrix columns (intercept + drop-first dummies for multi-level terms)
    varying_terms = [t for t in terms if meta[t].nunique() >= 2]
    if varying_terms:
        X_df = pd.get_dummies(meta[varying_terms], drop_first=True, dtype=float)
        X_df.insert(0, "Intercept", 1.0)
    else:
        X_df = pd.DataFrame({"Intercept": np.ones(len(samples), dtype=float)}, index=meta.index)

    n_cols = int(X_df.shape[1])
    rank = int(np.linalg.matrix_rank(X_df.values))
    full_rank = rank == n_cols

    if not full_rank:
        warnings_list.append(
            f"Design matrix `{design_formula}` is rank-deficient (rank {rank} < {n_cols} columns); "
            "one or more covariates are collinear."
        )

    # Check pairwise confounding across varying terms
    for i in range(len(varying_terms)):
        for j in range(i + 1, len(varying_terms)):
            f1, f2 = varying_terms[i], varying_terms[j]
            ct = pd.crosstab(meta[f1], meta[f2])
            # Perfectly confounded if each level of f1 appears in at most 1 level of f2 (or vice versa)
            non_zero_per_row = (ct > 0).sum(axis=1)
            non_zero_per_col = (ct > 0).sum(axis=0)
            if (non_zero_per_row <= 1).all() or (non_zero_per_col <= 1).all():
                pair_str = f"{f1} <-> {f2}"
                confounded_pairs.append(pair_str)
                warnings_list.append(
                    f"Factors `{f1}` and `{f2}` are confounded (1-to-1 nesting across groups)."
                )

    if low_rep:
        small_groups = [f"{k} (n={v})" for k, v in group_sizes.items() if v < 3]
        warnings_list.append(
            f"Low biological replicate count (<3) in group(s): {', '.join(small_groups)}. "
            "Statistical power and dispersion estimates may be noisy."
        )

    return DesignGuardrails(
        design_formula=design_formula,
        design_full_rank=full_rank,
        matrix_rank=rank,
        n_columns=n_cols,
        confounded_pairs=confounded_pairs,
        min_group_size=min_group_size,
        group_sizes=group_sizes,
        low_replicate_warning=low_rep,
        warnings=warnings_list,
    )


def _map_index_to_upper_symbols(index: pd.Index, species: Species) -> dict[str, list[str]]:
    """Map UPPER gene symbol -> list of matching DataFrame row IDs."""
    sym_to_gids: dict[str, list[str]] = {}
    for gid in index.astype(str):
        ann = lookup_gene_annotation(gid, species)
        sym = (ann.symbol if ann else gid).upper()
        sym_to_gids.setdefault(sym, []).append(gid)
    return sym_to_gids


def compute_sex_concordance(
    log_expr_df: pd.DataFrame,
    samples: list[SampleMetadataRow],
    species: Species,
) -> SexConcordanceSummary:
    """Infer biological sex from XIST vs Y-chromosome markers and detect sample swaps."""
    cfg = load_housekeeping_config()
    sp_key = "mouse" if species == "mouse" else ("human" if species == "human" else None)
    if sp_key is None or sp_key not in cfg:
        return SexConcordanceSummary(
            evaluated=False,
            species_supported=False,
            xist_gene_found=False,
            y_markers_found=[],
            n_male_inferred=0,
            n_female_inferred=0,
            n_unknown=len(samples),
            n_mismatches=0,
            rows=[
                SexConcordanceRow(
                    sample_id=s.sample_id,
                    condition=s.condition,
                    declared_sex=s.sex,
                    inferred_sex="Unknown",
                    xist_expr=0.0,
                    y_chr_expr=0.0,
                    sex_score=0.0,
                    concordant=True,
                    swap_flag=False,
                )
                for s in samples
            ],
        )

    sex_cfg = cfg[sp_key].get("sex_markers", {})
    xist_markers = [g.upper() for g in sex_cfg.get("xist", ["XIST"])]
    y_markers = [g.upper() for g in sex_cfg.get("y_chr", ["DDX3Y", "UTY", "KDM5D", "RPS4Y1"])]

    sym_to_gids = _map_index_to_upper_symbols(log_expr_df.index, species)
    xist_gids = [gid for m in xist_markers for gid in sym_to_gids.get(m, []) if gid in log_expr_df.index]
    y_found_syms = [m for m in y_markers if any(gid in log_expr_df.index for gid in sym_to_gids.get(m, []))]
    y_gids = [gid for m in y_found_syms for gid in sym_to_gids.get(m, []) if gid in log_expr_df.index]

    xist_found = len(xist_gids) > 0
    evaluated = xist_found or len(y_gids) > 0

    rows: list[SexConcordanceRow] = []
    n_male = 0
    n_female = 0
    n_unknown = 0
    n_mismatches = 0

    for s in samples:
        sid = s.sample_id
        if sid not in log_expr_df.columns or not evaluated:
            rows.append(
                SexConcordanceRow(
                    sample_id=sid,
                    condition=s.condition,
                    declared_sex=s.sex,
                    inferred_sex="Unknown",
                    xist_expr=0.0,
                    y_chr_expr=0.0,
                    sex_score=0.0,
                    concordant=True,
                    swap_flag=False,
                )
            )
            n_unknown += 1
            continue

        xist_val = float(log_expr_df.loc[xist_gids, sid].mean()) if xist_gids else 0.0
        y_val = float(log_expr_df.loc[y_gids, sid].mean()) if y_gids else 0.0
        sex_score = y_val - xist_val

        inferred: InferredSex = "Unknown"
        if xist_found and y_gids:
            if y_val >= 1.5 and (y_val - xist_val) >= 1.0:
                inferred = "M"
            elif xist_val >= 1.5 and (xist_val - y_val) >= 1.0:
                inferred = "F"
            elif y_val - xist_val >= 2.0:
                inferred = "M"
            elif xist_val - y_val >= 2.0:
                inferred = "F"
        elif y_gids:
            inferred = "M" if y_val >= 2.0 else "F"
        elif xist_found:
            inferred = "F" if xist_val >= 2.0 else "M"

        if inferred == "M":
            n_male += 1
        elif inferred == "F":
            n_female += 1
        else:
            n_unknown += 1

        declared = s.sex if s.sex in ("M", "F") else None
        concordant = True
        swap_flag = False
        reason: str | None = None
        if declared is not None and inferred in ("M", "F"):
            concordant = declared == inferred
            swap_flag = not concordant
            if swap_flag:
                n_mismatches += 1
                reason = (
                    f"Suspected sample swap: declared {declared}, inferred {inferred} "
                    f"(XIST={xist_val:.2f}, Y-chr={y_val:.2f})."
                )

        rows.append(
            SexConcordanceRow(
                sample_id=sid,
                condition=s.condition,
                declared_sex=s.sex,
                inferred_sex=inferred,
                xist_expr=xist_val,
                y_chr_expr=y_val,
                sex_score=sex_score,
                concordant=concordant,
                swap_flag=swap_flag,
                flag_reason=reason,
            )
        )

    # Check sex imbalance across conditions
    imbalance_warning: str | None = None
    cond_sex_counts: dict[str, dict[str, int]] = {}
    for r in rows:
        if r.inferred_sex in ("M", "F"):
            d = cond_sex_counts.setdefault(r.condition, {"M": 0, "F": 0})
            d[r.inferred_sex] += 1
    if len(cond_sex_counts) >= 2:
        all_male_groups = [c for c, cnt in cond_sex_counts.items() if cnt["M"] >= 2 and cnt["F"] == 0]
        all_female_groups = [c for c, cnt in cond_sex_counts.items() if cnt["F"] >= 2 and cnt["M"] == 0]
        if all_male_groups and all_female_groups:
            imbalance_warning = (
                f"Sex imbalance detected across groups: {', '.join(all_male_groups)} exclusively Male vs. "
                f"{', '.join(all_female_groups)} exclusively Female."
            )

    return SexConcordanceSummary(
        evaluated=evaluated,
        species_supported=True,
        xist_gene_found=xist_found,
        y_markers_found=y_found_syms,
        n_male_inferred=n_male,
        n_female_inferred=n_female,
        n_unknown=n_unknown,
        n_mismatches=n_mismatches,
        sex_imbalance_warning=imbalance_warning,
        rows=rows,
    )


def compute_contamination(
    counts_df: pd.DataFrame,
    samples: list[SampleMetadataRow],
    species: Species,
) -> ContaminationSummary:
    """Compute per-sample MT%, rRNA%, hemoglobin%, and top-5 hyper-abundant gene fractions."""
    cfg = load_housekeeping_config()
    sp_key = "mouse" if species == "mouse" else "human"
    cont_cfg = cfg.get(sp_key, {}).get("contamination", {})
    mt_prefixes = tuple(p.upper() for p in cont_cfg.get("mt_prefixes", ["MT-"]))
    rrna_prefixes = tuple(
        p.upper()
        for p in cont_cfg.get(
            "rrna_prefixes",
            ["RPS", "RPL", "RNA18S", "RNA28S", "RNA45S", "RNA5S", "RNA5-8S", "MT-RNR"],
        )
    )
    hb_set = {g.upper() for g in cont_cfg.get("hemoglobin_genes", ["HBA1", "HBA2", "HBB", "HBD"])}

    # Resolve symbol for each row in counts_df once
    row_gids = [str(g) for g in counts_df.index]
    row_syms: list[str] = []
    mt_mask = np.zeros(len(row_gids), dtype=bool)
    rrna_mask = np.zeros(len(row_gids), dtype=bool)
    hb_mask = np.zeros(len(row_gids), dtype=bool)

    for idx, gid in enumerate(row_gids):
        ann = lookup_gene_annotation(gid, species)
        sym = ann.symbol if ann else gid
        row_syms.append(sym)
        sym_up = sym.upper()
        if (ann is not None and ann.biotype == "rRNA") or sym_up.startswith(
            ("MT-RNR", "RNA18S", "RNA28S", "RNA45S", "RNA5S", "RNA5-8S", "RN18S", "RN28S", "RN45S", "RN5S")
        ):
            rrna_mask[idx] = True
        elif any(sym_up.startswith(px) for px in mt_prefixes):
            mt_mask[idx] = True
        elif any(sym_up.startswith(px) for px in rrna_prefixes):
            rrna_mask[idx] = True
        if sym_up in hb_set:
            hb_mask[idx] = True

    rows: list[ContaminationSampleRow] = []
    flagged: list[str] = []
    global_alerts: list[str] = []

    for s in samples:
        sid = s.sample_id
        if sid not in counts_df.columns:
            continue
        vec = np.maximum(counts_df[sid].values.astype(np.float64), 0.0)
        total = float(vec.sum())
        denom = total if total > 0 else 1.0
        detected = int((vec > 0).sum())

        mt_pct = float(vec[mt_mask].sum() / denom * 100.0)
        rrna_pct = float(vec[rrna_mask].sum() / denom * 100.0)
        hb_pct = float(vec[hb_mask].sum() / denom * 100.0)

        top5_idx = np.argsort(vec)[::-1][:5]
        top5_pct = float(vec[top5_idx].sum() / denom * 100.0)
        top5_genes = [row_syms[i] for i in top5_idx if vec[i] > 0]
        other_pct = max(0.0, 100.0 - mt_pct - rrna_pct - hb_pct)

        alerts: list[str] = []
        if mt_pct >= 15.0:
            alerts.append(f"High mitochondrial content ({mt_pct:.1f}%)")
        if rrna_pct >= 15.0:
            alerts.append(f"High ribosomal/rRNA fraction ({rrna_pct:.1f}%)")
        if hb_pct >= 5.0:
            alerts.append(f"Elevated hemoglobin counts ({hb_pct:.1f}%)")
        if top5_pct >= 45.0:
            alerts.append(f"Top-5 genes represent {top5_pct:.1f}% of reads")
        if alerts:
            flagged.append(sid)

        rows.append(
            ContaminationSampleRow(
                sample_id=sid,
                condition=s.condition,
                total_counts=total,
                detected_genes=detected,
                mt_pct=round(mt_pct, 3),
                rrna_pct=round(rrna_pct, 3),
                hemoglobin_pct=round(hb_pct, 3),
                top5_pct=round(top5_pct, 3),
                top5_genes=top5_genes,
                other_pct=round(other_pct, 3),
                alerts=alerts,
            )
        )

    mean_mt = float(np.mean([r.mt_pct for r in rows])) if rows else 0.0
    max_mt = float(np.max([r.mt_pct for r in rows])) if rows else 0.0
    mean_rrna = float(np.mean([r.rrna_pct for r in rows])) if rows else 0.0
    max_rrna = float(np.max([r.rrna_pct for r in rows])) if rows else 0.0
    mean_hb = float(np.mean([r.hemoglobin_pct for r in rows])) if rows else 0.0
    mean_top5 = float(np.mean([r.top5_pct for r in rows])) if rows else 0.0

    if max_mt >= 15.0:
        global_alerts.append(f"Mitochondrial read fraction exceeds 15% (max {max_mt:.1f}%).")
    if mean_rrna >= 15.0 or max_rrna >= 15.0:
        global_alerts.append(
            f"Ribosomal/rRNA fraction is elevated (mean {mean_rrna:.1f}%, max {max_rrna:.1f}%)."
        )
    if mean_hb >= 5.0:
        global_alerts.append(f"Mean hemoglobin fraction is elevated ({mean_hb:.1f}%).")

    return ContaminationSummary(
        mean_mt_pct=round(mean_mt, 3),
        max_mt_pct=round(max_mt, 3),
        mean_rrna_pct=round(mean_rrna, 3),
        mean_hemoglobin_pct=round(mean_hb, 3),
        mean_top5_pct=round(mean_top5, 3),
        flagged_samples=flagged,
        alerts=global_alerts,
        rows=rows,
    )


def compute_variance_partitioning(
    expr_df: pd.DataFrame,
    samples: list[SampleMetadataRow],
    sex_summary: SexConcordanceSummary | None = None,
    n_top_variable_genes: int = 1000,
) -> VariancePartitioningResult:
    """
    Compute Type-II partial R² transcriptome variance decomposition across top variable genes
    for Condition, Batch, Sex, extra covariates, and Residual.
    """
    sample_ids = [s.sample_id for s in samples if s.sample_id in expr_df.columns]
    if len(sample_ids) < 3 or expr_df.empty:
        return VariancePartitioningResult(
            factors=[],
            per_factor_gene_pcts={},
            batch_variance_pct=0.0,
            condition_variance_pct=0.0,
            residual_variance_pct=100.0,
            add_batch_recommended=False,
        )

    sub_samples = [s for s in samples if s.sample_id in set(sample_ids)]
    sub_expr = expr_df[sample_ids]
    variances = sub_expr.var(axis=1, ddof=1).fillna(0.0)
    top_idx = variances.nlargest(min(n_top_variable_genes, len(sub_expr))).index
    Y = sub_expr.loc[top_idx, sample_ids].values.astype(np.float64).T  # samples x genes

    # Assemble candidate categorical factors
    inferred_sex_map = {r.sample_id: r.inferred_sex for r in sex_summary.rows} if sex_summary else {}
    factor_cols: dict[str, list[str]] = {
        "condition": [s.condition for s in sub_samples],
    }
    if any(s.batch for s in sub_samples):
        factor_cols["batch"] = [s.batch or "Unknown" for s in sub_samples]

    sex_vals = [
        (s.sex if s.sex in ("M", "F") else inferred_sex_map.get(s.sample_id, "Unknown"))
        for s in sub_samples
    ]
    if len(set(sex_vals)) >= 2 and "Unknown" not in sex_vals:
        factor_cols["sex"] = sex_vals

    extra_keys = sorted({k for s in sub_samples for k in s.extra_factors})
    for ek in extra_keys:
        factor_cols[ek] = [s.extra_factors.get(ek, "Unknown") for s in sub_samples]

    # Keep factors that have >= 2 levels and fewer levels than n_samples - 1, avoiding duplicates
    kept_factors: list[str] = []
    seen_partitions: list[tuple[int, ...]] = []
    for fname, vals in factor_cols.items():
        n_lvl = len(set(vals))
        if n_lvl < 2 or n_lvl >= len(sub_samples):
            continue
        codes = tuple(pd.factorize(pd.Series(vals))[0].tolist())
        # Skip factor if its partition is identical to an already-included factor
        if any(codes == prev for prev in seen_partitions):
            continue
        # Ensure adding this factor leaves >= 1 residual degree of freedom
        potential_df = 1 + sum(len(set(factor_cols[f])) - 1 for f in kept_factors) + (n_lvl - 1)
        if potential_df >= len(sub_samples):
            continue
        kept_factors.append(fname)
        seen_partitions.append(codes)

    if not kept_factors:
        return VariancePartitioningResult(
            factors=[],
            per_factor_gene_pcts={},
            batch_variance_pct=0.0,
            condition_variance_pct=0.0,
            residual_variance_pct=100.0,
            add_batch_recommended=False,
        )

    # Build full design matrix with explicit column ownership per factor
    col_blocks: list[np.ndarray] = [np.ones((len(sub_samples), 1), dtype=np.float64)]
    factor_col_slices: dict[str, list[int]] = {}
    cur_col = 1
    for fname in kept_factors:
        dummies = pd.get_dummies(pd.Categorical(factor_cols[fname]), drop_first=True, dtype=float)
        arr = dummies.values
        col_blocks.append(arr)
        factor_col_slices[fname] = list(range(cur_col, cur_col + arr.shape[1]))
        cur_col += arr.shape[1]

    X_full = np.hstack(col_blocks)
    B_full, *_ = np.linalg.lstsq(X_full, Y, rcond=None)
    ss_res_full = np.sum((Y - X_full @ B_full) ** 2, axis=0)
    ss_tot = np.sum((Y - Y.mean(axis=0, keepdims=True)) ** 2, axis=0)
    valid_genes = ss_tot > 1e-12
    if not np.any(valid_genes):
        valid_genes = np.ones(Y.shape[1], dtype=bool)
    Y = Y[:, valid_genes]
    ss_res_full = ss_res_full[valid_genes]
    ss_tot = np.where(ss_tot[valid_genes] > 1e-12, ss_tot[valid_genes], 1.0)

    n_genes_eval = int(Y.shape[1])
    raw_pcts: dict[str, np.ndarray] = {}
    for fname in kept_factors:
        drop_cols = set(factor_col_slices[fname])
        keep_cols = [c for c in range(X_full.shape[1]) if c not in drop_cols]
        X_red = X_full[:, keep_cols]
        B_red, *_ = np.linalg.lstsq(X_red, Y, rcond=None)
        ss_res_red = np.sum((Y - X_red @ B_red) ** 2, axis=0)
        part_r2 = np.clip((ss_res_red - ss_res_full) / ss_tot, 0.0, 1.0)
        raw_pcts[fname] = part_r2 * 100.0

    residual_pct = np.clip((ss_res_full / ss_tot) * 100.0, 0.0, 100.0)
    raw_pcts["residual"] = residual_pct

    # Normalize per-gene factor shares slightly if correlated design makes sum != 100%
    total_explained_plus_res = np.sum(
        [raw_pcts[f] for f in kept_factors] + [residual_pct], axis=0
    )
    scale = np.where(total_explained_plus_res > 1e-9, 100.0 / total_explained_plus_res, 1.0)
    norm_pcts: dict[str, np.ndarray] = {k: v * scale for k, v in raw_pcts.items()}

    factor_rows: list[VariancePartitionFactorRow] = []
    per_factor_gene_pcts: dict[str, list[float]] = {}
    summary_means: dict[str, float] = {}

    display_order = kept_factors + ["residual"]
    for fname in display_order:
        arr = norm_pcts[fname]
        mean_v = float(np.mean(arr))
        summary_means[fname] = mean_v
        factor_rows.append(
            VariancePartitionFactorRow(
                factor=fname,
                mean_pct=round(mean_v, 3),
                median_pct=round(float(np.median(arr)), 3),
                q25_pct=round(float(np.percentile(arr, 25)), 3),
                q75_pct=round(float(np.percentile(arr, 75)), 3),
                min_pct=round(float(np.min(arr)), 3),
                max_pct=round(float(np.max(arr)), 3),
                n_genes_evaluated=n_genes_eval,
            )
        )
        # Keep up to 400 sampled points per factor for compact UI violin/box plots
        if len(arr) > 400:
            step_idx = np.linspace(0, len(arr) - 1, 400, dtype=int)
            per_factor_gene_pcts[fname] = [round(float(arr[i]), 3) for i in step_idx]
        else:
            per_factor_gene_pcts[fname] = [round(float(v), 3) for v in arr.tolist()]

    batch_pct = summary_means.get("batch", 0.0)
    cond_pct = summary_means.get("condition", 0.0)
    res_pct = summary_means.get("residual", 0.0)
    add_batch = batch_pct >= 15.0
    rec_msg = (
        f"Batch explains {batch_pct:.1f}% of transcriptome variance (>= 15% threshold). "
        "Include `+ batch` in your DESeq2 formula to prevent batch confounding."
        if add_batch
        else None
    )

    return VariancePartitioningResult(
        factors=factor_rows,
        per_factor_gene_pcts=per_factor_gene_pcts,
        batch_variance_pct=round(batch_pct, 3),
        condition_variance_pct=round(cond_pct, 3),
        residual_variance_pct=round(res_pct, 3),
        add_batch_recommended=add_batch,
        recommendation_message=rec_msg,
    )


def run_health_scorecard(req: HealthScorecardRequest) -> HealthScorecardResult:
    """Execute complete Dataset Health Scorecard for a loaded dataset."""
    ds = REGISTRY.get_dataset(req.dataset_id)
    active_samples = _resolve_active_samples(
        ds.samples, req.excluded_samples, req.sample_metadata_overrides
    )
    if len(active_samples) < 2:
        raise ValueError("At least 2 active samples are required for Health Scorecard.")
    sample_ids = [s.sample_id for s in active_samples]

    # Resolve expression matrices
    exp_stored = REGISTRY.get_exploratory(req.dataset_id)
    log2_cpm_df: pd.DataFrame | None = None
    vst_or_log_df: pd.DataFrame | None = None

    if ds.counts_df is not None and not ds.counts_df.empty:
        avail_sids = [sid for sid in sample_ids if sid in ds.counts_df.columns]
        raw_sub = ds.counts_df[avail_sids].copy()
        lib_sizes = raw_sub.sum(axis=0).replace(0.0, 1.0)
        cpm = raw_sub.divide(lib_sizes, axis=1) * 1e6
        log2_cpm_df = np.log2(cpm + 1.0)

        if exp_stored is not None and not exp_stored.vst_df.empty and all(
            sid in exp_stored.vst_df.columns for sid in avail_sids
        ):
            vst_or_log_df = exp_stored.vst_df[avail_sids]
        else:
            sf = compute_deseq2_size_factors(raw_sub)
            norm = raw_sub.divide(sf, axis=1)
            vst_or_log_df = np.log2(norm + 1.0)
    elif ds.external_norm_df is not None and not ds.external_norm_df.empty:
        avail_sids = [sid for sid in sample_ids if sid in ds.external_norm_df.columns]
        raw_sub = ds.external_norm_df[avail_sids].copy()
        log2_cpm_df = raw_sub
        vst_or_log_df = raw_sub
    else:
        raise ValueError("Dataset lacks count or sample-expression matrices for Health QC.")

    sex_summary = compute_sex_concordance(log2_cpm_df, active_samples, ds.species)
    contamination = compute_contamination(raw_sub, active_samples, ds.species)
    # Use log2_cpm for variance partitioning when VST isn't explicitly cached so global library/batch
    # variation is faithfully captured without over-dampening, or VST if available.
    var_part = compute_variance_partitioning(
        log2_cpm_df if vst_or_log_df is None else vst_or_log_df,
        active_samples,
        sex_summary=sex_summary,
        n_top_variable_genes=req.n_top_variable_genes,
    )
    # If VST dampened batch slightly vs log2_cpm, also inspect log2_cpm if batch_variance_pct < 15
    if (
        vst_or_log_df is not None
        and vst_or_log_df is not log2_cpm_df
        and var_part.batch_variance_pct < 15.0
    ):
        var_cpm = compute_variance_partitioning(
            log2_cpm_df,
            active_samples,
            sex_summary=sex_summary,
            n_top_variable_genes=req.n_top_variable_genes,
        )
        if var_cpm.batch_variance_pct > var_part.batch_variance_pct:
            var_part = var_cpm

    guardrails = evaluate_design_guardrails(active_samples, req.design_formula)

    # Optional DE diagnostics (Cook's / LOO fragility)
    de_diag: DeseqDiagnosticsResult | None = None
    target_analysis_id = req.analysis_id or ds.default_analysis_id
    if req.include_loo_fragility and target_analysis_id and target_analysis_id in REGISTRY.deseq_analyses:
        from seqanalyst_engine.deseq_runner import run_deseq_diagnostics

        de_diag = run_deseq_diagnostics(
            DeseqDiagnosticsRequest(dataset_id=req.dataset_id, analysis_id=target_analysis_id)
        )

    # Score & Insight Cards
    score = 100.0
    insights: list[InsightCard] = []

    if sex_summary.n_mismatches > 0:
        score -= min(30.0, 15.0 * sex_summary.n_mismatches)
        swapped = [r.sample_id for r in sex_summary.rows if r.swap_flag]
        insights.append(
            InsightCard(
                id="health_sex_swap",
                severity="alert",
                title=f"Suspected Sample Swap ({len(swapped)} sample{'s' if len(swapped) > 1 else ''})",
                message=(
                    f"Inferred sex from XIST/Y-chr markers disagrees with metadata for: {', '.join(swapped)}. "
                    "Verify sample labels before running Differential Expression."
                ),
                action_label="Inspect Sex Concordance",
                action_target="health",
                action_payload={"action": "navigate", "section": "health", "chart": "sex_concordance"},
            )
        )
    elif sex_summary.sex_imbalance_warning:
        score -= 10.0
        insights.append(
            InsightCard(
                id="health_sex_imbalance",
                severity="warning",
                title="Sex Imbalance Across Groups",
                message=sex_summary.sex_imbalance_warning,
                action_label="Inspect Sex Concordance",
                action_target="health",
                action_payload={"action": "navigate", "section": "health", "chart": "sex_concordance"},
            )
        )
    elif sex_summary.evaluated:
        insights.append(
            InsightCard(
                id="health_sex_ok",
                severity="success",
                title=f"Sex Concordance Verified ({sex_summary.n_male_inferred}M / {sex_summary.n_female_inferred}F)",
                message="All samples match their declared biological sex based on XIST and Y-chromosome markers.",
                action_label="View Sex Plot",
                action_target="health",
                action_payload={"action": "navigate", "section": "health", "chart": "sex_concordance"},
            )
        )

    if var_part.add_batch_recommended and "batch" not in _parse_terms(req.design_formula):
        score -= 10.0
        insights.append(
            InsightCard(
                id="health_batch_action",
                severity="warning",
                title=f"Batch Explains {var_part.batch_variance_pct:.1f}% of Variance",
                message=(
                    f"Batch accounts for {var_part.batch_variance_pct:.1f}% of transcriptome variance (>= 15%). "
                    "Adding `+ batch` to the DESeq2 design formula removes technical confounding."
                ),
                action_label="Add + Batch to DESeq2 Formula",
                action_target="differential_expression",
                action_payload={"action": "add_batch_to_formula"},
            )
        )

    if contamination.flagged_samples:
        score -= min(20.0, 5.0 * len(contamination.flagged_samples))
        insights.append(
            InsightCard(
                id="health_contamination_alert",
                severity="warning",
                title=f"Library Composition Alert ({len(contamination.flagged_samples)} sample(s))",
                message=" ".join(contamination.alerts) or f"Elevated MT/rRNA/Hb fraction in {', '.join(contamination.flagged_samples)}.",
                action_label="Inspect Contamination",
                action_target="health",
                action_payload={"action": "navigate", "section": "health", "chart": "contamination_bar"},
            )
        )
    else:
        insights.append(
            InsightCard(
                id="health_contamination_ok",
                severity="success",
                title=f"Clean Library Composition (Mean MT {contamination.mean_mt_pct:.1f}%)",
                message=(
                    f"Mean mitochondrial ({contamination.mean_mt_pct:.1f}%), ribosomal ({contamination.mean_rrna_pct:.1f}%), "
                    f"and hemoglobin ({contamination.mean_hemoglobin_pct:.2f}%) fractions are within normal ranges."
                ),
                action_label="View Composition",
                action_target="health",
                action_payload={"action": "navigate", "section": "health", "chart": "contamination_bar"},
            )
        )

    if not guardrails.design_full_rank or guardrails.confounded_pairs:
        score -= 25.0
        insights.append(
            InsightCard(
                id="health_design_confounded",
                severity="alert",
                title="Design Matrix Confounding / Rank Deficiency",
                message=" ".join(guardrails.warnings),
                action_label="Review Design Formula",
                action_target="differential_expression",
                action_payload={"action": "navigate", "section": "differential_expression"},
            )
        )
    elif guardrails.low_replicate_warning:
        score -= 10.0
        insights.append(
            InsightCard(
                id="health_low_replicates",
                severity="warning",
                title=f"Low Replicate Warning (min n = {guardrails.min_group_size})",
                message="At least one experimental group has fewer than 3 biological replicates.",
                action_label="Review Samples",
                action_target="health",
                action_payload={"action": "navigate", "section": "health"},
            )
        )

    if de_diag is not None and de_diag.n_fragile_degs > 0:
        score -= min(10.0, 2.0 * de_diag.n_fragile_degs)
        top_frag = next((f for f in de_diag.fragile_degs if f.is_fragile), None)
        if top_frag:
            insights.append(
                InsightCard(
                    id="health_fragile_degs",
                    severity="warning",
                    title=f"{de_diag.n_fragile_degs} Outlier-Fragile DEG(s) Detected",
                    message=(
                        f"{top_frag.symbol} significance breaks when dropping `{top_frag.worst_dropped_sample}` "
                        f"(Cook's = {top_frag.cooks_max or 0.0:.1f})."
                    ),
                    action_label="Inspect Cook's & LOO",
                    action_target="health",
                    action_payload={"action": "navigate", "section": "health", "chart": "cooks_boxplot"},
                )
            )

    score = max(0.0, min(100.0, round(score, 1)))
    overall_status: Literal["pass", "warn", "fail"]
    if score >= 80.0 and sex_summary.n_mismatches == 0 and guardrails.design_full_rank:
        overall_status = "pass"
    elif score >= 50.0 and guardrails.design_full_rank:
        overall_status = "warn"
    else:
        overall_status = "fail"

    result = HealthScorecardResult(
        dataset_id=req.dataset_id,
        overall_status=overall_status,
        health_score=score,
        sex_concordance=sex_summary,
        contamination=contamination,
        variance_partitioning=var_part,
        design_guardrails=guardrails,
        de_diagnostics=de_diag,
        insight_cards=insights,
    )
    REGISTRY.put_health_scorecard(req.dataset_id, result)
    return result
