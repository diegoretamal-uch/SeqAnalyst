from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient
from seqanalyst_engine.schemas import (
    API_ROUTES,
    DatasetSummary,
    DeseqDiagnosticsResult,
    DeseqResult,
    HealthScorecardResult,
)
from seqanalyst_engine.server import create_app

_AUTH_TOKEN = "phase2-verifier-token-health"
_HEADERS = {"Authorization": f"Bearer {_AUTH_TOKEN}"}


def _import_synthetic_matrix(
    client: TestClient,
    tmp_path: Path,
    counts_df: pd.DataFrame,
    metadata_df: pd.DataFrame,
    name: str = "synth",
) -> DatasetSummary:
    counts_path = tmp_path / f"{name}_counts.csv"
    meta_path = tmp_path / f"{name}_metadata.csv"
    counts_df.to_csv(counts_path, index=False)
    metadata_df.to_csv(meta_path, index=False)

    resp = client.post(
        API_ROUTES["IMPORT_MATRIX"],
        json={
            "counts_path": str(counts_path),
            "metadata_path": str(meta_path),
            "species": "human",
            "strip_ensembl_version": True,
        },
        headers=_HEADERS,
    )
    assert resp.status_code == 200, resp.text
    return DatasetSummary.model_validate(resp.json())


def test_sex_check_separates_male_female_and_flags_sample_swap(tmp_path: Path) -> None:
    """
    Planted synthetic Male/Female count matrix + 1 deliberate sample swap:
    - M_1..M_3: declared M, high Y-chr (DDX3Y/UTY/KDM5D/RPS4Y1), low XIST
    - F_1..F_2: declared F, high XIST, low Y-chr
    - Swap_S6: declared M in metadata, but planted female expression (high XIST, low Y-chr)
    Verify Sex Check separates M/F cleanly and flags Swap_S6 as a sample swap.
    """
    rng = np.random.default_rng(101)
    samples = ["M_1", "M_2", "M_3", "F_1", "F_2", "Swap_S6"]
    bg_genes = [f"BG_GENE_{i:03d}" for i in range(60)]
    genes = ["XIST", "DDX3Y", "UTY", "KDM5D", "RPS4Y1"] + bg_genes

    data: dict[str, list[int] | list[str]] = {"gene_id": genes}
    for s in samples:
        is_female_expr = s.startswith("F_") or s == "Swap_S6"
        xist = int(rng.integers(3200, 4500)) if is_female_expr else int(rng.integers(0, 5))
        y_vals = (
            [int(rng.integers(0, 4)) for _ in range(4)]
            if is_female_expr
            else [int(rng.integers(900, 1600)) for _ in range(4)]
        )
        bg = rng.integers(700, 1300, size=len(bg_genes)).tolist()
        data[s] = [xist] + y_vals + bg

    counts_df = pd.DataFrame(data)
    meta_df = pd.DataFrame(
        {
            "sample_id": samples,
            "condition": ["Control", "Control", "Stimulated", "Control", "Stimulated", "Stimulated"],
            "batch": ["B1", "B2", "B1", "B1", "B2", "B2"],
            "sex": ["M", "M", "M", "F", "F", "M"],  # Swap_S6 declared M but expresses F
        }
    )

    client = TestClient(create_app(token=_AUTH_TOKEN))
    ds = _import_synthetic_matrix(client, tmp_path, counts_df, meta_df, name="sex_swap")

    hc_resp = client.post(
        API_ROUTES["HEALTH_SCORECARD"],
        json={"dataset_id": ds.dataset_id, "design_formula": "~ condition"},
        headers=_HEADERS,
    )
    assert hc_resp.status_code == 200, hc_resp.text
    hc = HealthScorecardResult.model_validate(hc_resp.json())

    sex = hc.sex_concordance
    assert sex.evaluated is True
    assert sex.species_supported is True
    assert sex.xist_gene_found is True
    assert len(sex.y_markers_found) >= 3
    assert sex.n_male_inferred == 3
    assert sex.n_female_inferred == 3
    assert sex.n_mismatches >= 1

    by_sample = {r.sample_id: r for r in sex.rows}
    for m_id in ["M_1", "M_2", "M_3"]:
        assert by_sample[m_id].inferred_sex == "M"
        assert by_sample[m_id].concordant is True
        assert by_sample[m_id].swap_flag is False
    for f_id in ["F_1", "F_2"]:
        assert by_sample[f_id].inferred_sex == "F"
        assert by_sample[f_id].concordant is True
        assert by_sample[f_id].swap_flag is False

    swap_row = by_sample["Swap_S6"]
    assert swap_row.declared_sex == "M"
    assert swap_row.inferred_sex == "F"
    assert swap_row.concordant is False
    assert swap_row.swap_flag is True
    assert hc.overall_status in {"warn", "fail"}
    assert any(
        "Swap_S6" in c.message or "sex" in c.title.lower() or "swap" in c.message.lower()
        for c in hc.insight_cards
    )


def test_contamination_audit_exact_percentages_and_alerts(tmp_path: Path) -> None:
    """
    Planted MT / rRNA / Hemoglobin counts with exact 10,000 total counts per sample:
    - Clean_1, Clean_2: 2.0% MT, 1.0% rRNA, 1.0% Hemoglobin
    - HighMT_1: 30.0% MT
    - HighHBB_1: 20.0% rRNA, 25.0% Hemoglobin
    Verify exact percentages and plain-English contamination alerts.
    """
    bg_genes = [f"BG_{i:02d}" for i in range(44)]
    genes = ["MT-CO1", "MT-ND1", "RNA5S1", "RNA5S2", "HBB", "HBA1"] + bg_genes

    def make_sample(mt1: int, mt2: int, r1: int, r2: int, hbb: int, hba1: int) -> list[int]:
        used = mt1 + mt2 + r1 + r2 + hbb + hba1
        rem = 10000 - used
        per_bg = rem // len(bg_genes)
        extra = rem - per_bg * len(bg_genes)
        bg = [per_bg + (1 if i < extra else 0) for i in range(len(bg_genes))]
        vals = [mt1, mt2, r1, r2, hbb, hba1] + bg
        assert sum(vals) == 10000
        return vals

    counts_df = pd.DataFrame(
        {
            "gene_id": genes,
            "Clean_1": make_sample(100, 100, 50, 50, 50, 50),
            "Clean_2": make_sample(100, 100, 50, 50, 50, 50),
            "HighMT_1": make_sample(2000, 1000, 50, 50, 50, 50),
            "HighHBB_1": make_sample(100, 100, 1200, 800, 1500, 1000),
        }
    )
    meta_df = pd.DataFrame(
        {
            "sample_id": ["Clean_1", "Clean_2", "HighMT_1", "HighHBB_1"],
            "condition": ["Control", "Control", "Treat", "Treat"],
        }
    )

    client = TestClient(create_app(token=_AUTH_TOKEN))
    ds = _import_synthetic_matrix(client, tmp_path, counts_df, meta_df, name="contam")

    hc_resp = client.post(
        API_ROUTES["HEALTH_SCORECARD"],
        json={"dataset_id": ds.dataset_id, "design_formula": "~ condition"},
        headers=_HEADERS,
    )
    assert hc_resp.status_code == 200, hc_resp.text
    hc = HealthScorecardResult.model_validate(hc_resp.json())

    contam = hc.contamination
    by_s = {r.sample_id: r for r in contam.rows}

    assert abs(by_s["Clean_1"].mt_pct - 2.0) < 0.15
    assert abs(by_s["Clean_1"].rrna_pct - 1.0) < 0.15
    assert abs(by_s["Clean_1"].hemoglobin_pct - 1.0) < 0.15
    assert by_s["Clean_1"].alerts == []

    assert abs(by_s["HighMT_1"].mt_pct - 30.0) < 0.15
    assert len(by_s["HighMT_1"].alerts) >= 1
    assert "HighMT_1" in contam.flagged_samples

    assert abs(by_s["HighHBB_1"].rrna_pct - 20.0) < 0.15
    assert abs(by_s["HighHBB_1"].hemoglobin_pct - 25.0) < 0.15
    assert len(by_s["HighHBB_1"].alerts) >= 1
    assert "HighHBB_1" in contam.flagged_samples
    assert abs(contam.max_mt_pct - 30.0) < 0.15
    assert len(contam.alerts) >= 2


def test_variance_partitioning_recovers_batch_effect_and_recommends_batch(tmp_path: Path) -> None:
    """
    Verify Variance Partitioning recovers planted ~20-40% batch variance on both
    a synthetic 2x2 factorial dataset and the bundled Demo Dataset, sets
    `add_batch_recommended = True`, and emits an InsightCard with
    `action_payload = {"action": "add_batch_to_formula"}`.
    """
    rng = np.random.default_rng(202)
    samples = ["C_B1_1", "C_B1_2", "C_B2_1", "C_B2_2", "T_B1_1", "T_B1_2", "T_B2_1", "T_B2_2"]
    conds = ["Control", "Control", "Control", "Control", "Treat", "Treat", "Treat", "Treat"]
    batches = ["B1", "B1", "B2", "B2", "B1", "B1", "B2", "B2"]

    n_genes = 200
    counts = np.zeros((n_genes, len(samples)), dtype=int)
    for g in range(n_genes):
        base = 400.0
        for j in range(len(samples)):
            mu = base
            if g < 70:
                # Batch-driven genes (~35% of genes)
                mu *= 2.8 if batches[j] == "B2" else 1.0
            elif g < 160:
                # Condition-driven genes (~45% of genes)
                mu *= 3.0 if conds[j] == "Treat" else 1.0
            counts[g, j] = max(1, int(rng.poisson(mu * rng.uniform(0.92, 1.08))))

    counts_df = pd.DataFrame(counts, columns=samples)
    counts_df.insert(0, "gene_id", [f"VP_GENE_{i:03d}" for i in range(n_genes)])
    meta_df = pd.DataFrame({"sample_id": samples, "condition": conds, "batch": batches})

    client = TestClient(create_app(token=_AUTH_TOKEN))
    ds = _import_synthetic_matrix(client, tmp_path, counts_df, meta_df, name="varpart")

    hc_resp = client.post(
        API_ROUTES["HEALTH_SCORECARD"],
        json={"dataset_id": ds.dataset_id, "design_formula": "~ condition"},
        headers=_HEADERS,
    )
    assert hc_resp.status_code == 200, hc_resp.text
    hc = HealthScorecardResult.model_validate(hc_resp.json())

    vp = hc.variance_partitioning
    assert 15.0 <= vp.batch_variance_pct <= 60.0
    assert vp.condition_variance_pct >= 20.0
    assert vp.add_batch_recommended is True
    assert any(
        c.action_payload and c.action_payload.get("action") == "add_batch_to_formula"
        for c in hc.insight_cards
    )

    # Also verify against the bundled Demo Dataset (~20-30% planted batch variance)
    demo_resp = client.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}, headers=_HEADERS)
    assert demo_resp.status_code == 200
    demo_ds = DatasetSummary.model_validate(demo_resp.json())

    demo_hc_resp = client.post(
        API_ROUTES["HEALTH_SCORECARD"],
        json={"dataset_id": demo_ds.dataset_id, "design_formula": "~ condition"},
        headers=_HEADERS,
    )
    assert demo_hc_resp.status_code == 200, demo_hc_resp.text
    demo_hc = HealthScorecardResult.model_validate(demo_hc_resp.json())
    assert 15.0 <= demo_hc.variance_partitioning.batch_variance_pct <= 45.0
    assert demo_hc.variance_partitioning.add_batch_recommended is True


def test_loo_outlier_fragility_and_design_guardrails(tmp_path: Path) -> None:
    """
    1. Planted 1-sample extreme outlier DEG vs. genuine consistent DEGs:
       LOO fragility flags the single-sample outlier DEG as `is_fragile=True` and
       identifies the offending sample, while keeping genuine consistent DEGs non-fragile.
    2. Design rank/confounding and low-replicate (`n < 3`) guardrails.
    """
    rng = np.random.default_rng(303)
    samples = ["Ctrl_1", "Ctrl_2", "Ctrl_3", "Ctrl_4", "Treat_1", "Treat_2", "Treat_3", "Treat_4"]
    rows: list[list[int]] = []
    gene_ids: list[str] = []

    # 200 stable background genes
    for i in range(200):
        gene_ids.append(f"BG_{i:03d}")
        rows.append(rng.poisson(500, size=8).tolist())

    # 30 genuine consistent DEGs (15 up, 15 down)
    for i in range(15):
        gene_ids.append(f"TRUE_UP_{i:02d}")
        rows.append(rng.poisson(100, size=4).tolist() + rng.poisson(750, size=4).tolist())
    for i in range(15):
        gene_ids.append(f"TRUE_DN_{i:02d}")
        rows.append(rng.poisson(750, size=4).tolist() + rng.poisson(100, size=4).tolist())

    # 2 intentional 1-sample outlier DEGs
    gene_ids.append("OUTLIER_SPIKE_T4")
    rows.append([18, 20, 17, 19, 19, 18, 20, 28000])
    gene_ids.append("OUTLIER_SPIKE_T3")
    rows.append([22, 20, 21, 19, 20, 21, 32000, 18])

    counts_df = pd.DataFrame(rows, columns=samples)
    counts_df.insert(0, "gene_id", gene_ids)
    meta_df = pd.DataFrame(
        {
            "sample_id": samples,
            "condition": ["Control"] * 4 + ["Treat"] * 4,
        }
    )

    client = TestClient(create_app(token=_AUTH_TOKEN))
    ds = _import_synthetic_matrix(client, tmp_path, counts_df, meta_df, name="loo_test")

    de_resp = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={
            "dataset_id": ds.dataset_id,
            "contrast": {
                "id": "Treat_vs_Control",
                "name": "Treat vs Control",
                "factor": "condition",
                "treatment": "Treat",
                "control": "Control",
            },
            "fit_mode": "global",
            "design_formula": "~ condition",
            "cooks_filter": False,
            "compute_diagnostics": True,
        },
        headers=_HEADERS,
    )
    assert de_resp.status_code == 200, de_resp.text
    de = DeseqResult.model_validate(de_resp.json())

    diag_resp = client.post(
        API_ROUTES["DESEQ_DIAGNOSTICS"],
        json={"dataset_id": ds.dataset_id, "analysis_id": de.analysis_id, "top_n_loo": 40},
        headers=_HEADERS,
    )
    assert diag_resp.status_code == 200, diag_resp.text
    diag = DeseqDiagnosticsResult.model_validate(diag_resp.json())

    assert diag.n_genes_evaluated_loo >= 20
    assert diag.n_fragile_degs >= 1

    loo_by_sym = {r.symbol: r for r in diag.fragile_degs}
    # At least one planted outlier spike must be evaluated and flagged fragile
    outlier_hits = [
        loo_by_sym[k] for k in ("OUTLIER_SPIKE_T4", "OUTLIER_SPIKE_T3") if k in loo_by_sym
    ]
    assert outlier_hits, f"Expected planted outlier spike in LOO diagnostics; got {list(loo_by_sym)[:10]}"
    assert all(r.is_fragile for r in outlier_hits)
    if "OUTLIER_SPIKE_T4" in loo_by_sym:
        assert loo_by_sym["OUTLIER_SPIKE_T4"].worst_dropped_sample == "Treat_4"
    if "OUTLIER_SPIKE_T3" in loo_by_sym:
        assert loo_by_sym["OUTLIER_SPIKE_T3"].worst_dropped_sample == "Treat_3"

    # Genuine consistent DEGs must NOT be flagged fragile
    genuine_evaluated = [r for k, r in loo_by_sym.items() if k.startswith("TRUE_")]
    assert genuine_evaluated, "Expected genuine DEGs to be evaluated in LOO"
    assert all(not r.is_fragile for r in genuine_evaluated)

    # Diagnostic plot series populated
    assert len(diag.dispersion_points) >= 50
    assert len(diag.cooks_boxes) == 8
    assert len(diag.pvalue_histogram) >= 10

    # Part 2: Design rank/confounding and n < 3 guardrails
    conf_samples = ["C1", "C2", "T1", "T2"]
    conf_counts = pd.DataFrame(
        {
            "gene_id": [f"G_{i}" for i in range(40)],
            "C1": rng.poisson(500, size=40),
            "C2": rng.poisson(500, size=40),
            "T1": rng.poisson(600, size=40),
            "T2": rng.poisson(600, size=40),
        }
    )
    conf_meta = pd.DataFrame(
        {
            "sample_id": conf_samples,
            "condition": ["Control", "Control", "Treat", "Treat"],
            "batch": ["B1", "B1", "B2", "B2"],  # Perfectly collinear with condition!
        }
    )
    ds_conf = _import_synthetic_matrix(client, tmp_path, conf_counts, conf_meta, name="confounded")
    hc_conf_resp = client.post(
        API_ROUTES["HEALTH_SCORECARD"],
        json={"dataset_id": ds_conf.dataset_id, "design_formula": "~ batch + condition"},
        headers=_HEADERS,
    )
    assert hc_conf_resp.status_code == 200, hc_conf_resp.text
    hc_conf = HealthScorecardResult.model_validate(hc_conf_resp.json())
    g = hc_conf.design_guardrails
    assert g.low_replicate_warning is True
    assert g.min_group_size == 2
    assert (not g.design_full_rank) or len(g.confounded_pairs) >= 1
    assert len(g.warnings) >= 1
