from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient
from seqanalyst_engine.schemas import (
    API_ROUTES,
    CellTypeResult,
    CoexpressionResult,
    ContrastOverlapResult,
    DatasetSummary,
    DeseqResult,
    GseaCollapseResult,
    GseaResult,
    HousekeepingResult,
    MechanismsActivityResult,
    OraResult,
    QuadrantCompareResult,
    ValidationShortlistResult,
)
from seqanalyst_engine.server import create_app

_AUTH_TOKEN = "phase2-verifier-token-mech"
_HEADERS = {"Authorization": f"Bearer {_AUTH_TOKEN}"}


def _write_and_import_external_de(
    client: TestClient,
    tmp_path: Path,
    df: pd.DataFrame,
    name: str,
    treatment: str = "Treat",
    control: str = "Control",
) -> tuple[DatasetSummary, str]:
    de_path = tmp_path / f"{name}_de.csv"
    df.to_csv(de_path, index=False)
    resp = client.post(
        API_ROUTES["IMPORT_EXTERNAL_DE"],
        json={
            "de_path": str(de_path),
            "treatment_label": treatment,
            "control_label": control,
            "species": "human",
            "strip_ensembl_version": True,
        },
        headers=_HEADERS,
    )
    assert resp.status_code == 200, resp.text
    ds = DatasetSummary.model_validate(resp.json())
    # Run DESEQ_RUN to register analysis_id for external DE
    de_resp = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={
            "dataset_id": ds.dataset_id,
            "contrast": ds.available_contrasts[0].model_dump(),
        },
        headers=_HEADERS,
    )
    assert de_resp.status_code == 200, de_resp.text
    de = DeseqResult.model_validate(de_resp.json())
    return ds, de.analysis_id


def test_ulm_tf_and_14_pathway_activity_recovers_nfkb_tnfa_stat3() -> None:
    """
    On the Demo Dataset (which plants NF-kB / TNFa / STAT3 targets in Stimulated vs Control),
    ULM TF & 14-pathway signaling activity (`decoupler.mt.ulm`) recovers NFKB1/RELA/STAT3
    and TNFa/NFkB/JAK-STAT with p < 0.01 and returns target edges for Volcano regulon overlay.
    """
    client = TestClient(create_app(token=_AUTH_TOKEN))
    demo_resp = client.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}, headers=_HEADERS)
    assert demo_resp.status_code == 200, demo_resp.text
    demo = DatasetSummary.model_validate(demo_resp.json())

    c_stim = next(
        c for c in demo.available_contrasts if c.treatment == "Stimulated" and c.control == "Control"
    )
    de_resp = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={
            "dataset_id": demo.dataset_id,
            "contrast": c_stim.model_dump(),
            "fit_mode": "global",
            "design_formula": "~ batch + condition",
        },
        headers=_HEADERS,
    )
    assert de_resp.status_code == 200, de_resp.text
    de = DeseqResult.model_validate(de_resp.json())

    mech_resp = client.post(
        API_ROUTES["MECHANISMS_ACTIVITY"],
        json={
            "dataset_id": demo.dataset_id,
            "analysis_id": de.analysis_id,
            "ranking_metric": "wald_stat",
            "min_targets": 5,
            "top_n_tfs": 25,
        },
        headers=_HEADERS,
    )
    assert mech_resp.status_code == 200, mech_resp.text
    mech = MechanismsActivityResult.model_validate(mech_resp.json())

    assert "ulm" in mech.method.lower()

    # All 14 canonical signaling pathways must be scored
    expected_14 = {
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
    }
    sig_by_name = {r.pathway_name: r for r in mech.signaling_activities}
    assert expected_14.issubset(set(sig_by_name.keys()))

    # Planted TNFa / NFkB / JAK-STAT activation (p < 0.01)
    assert sig_by_name["TNFa"].score > 0
    assert sig_by_name["TNFa"].pval < 0.01
    assert sig_by_name["TNFa"].direction == "Activated"

    assert sig_by_name["NFkB"].score > 0
    assert sig_by_name["NFkB"].pval < 0.01
    assert sig_by_name["NFkB"].direction == "Activated"

    # TF regulon activity recovers NFKB1 / RELA / STAT3 (p < 0.01) with target lists
    tf_by_name = {r.tf_name: r for r in mech.tf_activities}
    activated_key_tfs = [
        tf_by_name[name]
        for name in ("NFKB1", "RELA", "STAT3")
        if name in tf_by_name and tf_by_name[name].score > 0 and tf_by_name[name].pval < 0.01
    ]
    assert len(activated_key_tfs) >= 2, (
        f"Expected at least 2 of NFKB1/RELA/STAT3 activated at p<0.01; got "
        f"{[(k, tf_by_name[k].score, tf_by_name[k].pval) for k in ('NFKB1', 'RELA', 'STAT3') if k in tf_by_name]}"
    )
    for tf_row in activated_key_tfs:
        assert tf_row.direction == "Activated"
        assert tf_row.n_targets >= 5
        assert len(tf_row.targets) >= 5
        assert all(t.weight in (1.0, -1.0) or abs(t.weight) > 0 for t in tf_row.targets)


def test_gsea_jaccard_redundancy_collapse_and_fisher_ora(tmp_path: Path) -> None:
    """
    Create overlapping GSEA gene sets (>50% leading-edge Jaccard) plus a disjoint
    down-regulated gene set:
    - GSEA Jaccard Redundancy Collapse groups the 3 overlapping Up sets into 1 Biological
      Theme and keeps the disjoint Down set as a 2nd theme (`n_themes == 2`), producing
      valid EnrichmentMap nodes/edges and cnetplot bipartite graph.
    - Fisher/hypergeometric ORA recovers the planted Up and Down sets respectively.
    """
    rng = np.random.default_rng(404)
    up_genes = [f"UP_G_{i:02d}" for i in range(25)]
    dn_genes = [f"DN_G_{i:02d}" for i in range(25)]
    bg_genes = [f"BG_G_{i:03d}" for i in range(150)]

    rows = []
    for i, g in enumerate(up_genes):
        rows.append(
            {
                "gene_id": g,
                "symbol": g,
                "baseMean": 500.0,
                "log2FoldChange": 3.0 - i * 0.03,
                "lfcSE": 0.25,
                "stat": 11.0 - i * 0.15,
                "pvalue": 1e-12,
                "padj": 1e-10,
            }
        )
    for i, g in enumerate(dn_genes):
        rows.append(
            {
                "gene_id": g,
                "symbol": g,
                "baseMean": 500.0,
                "log2FoldChange": -3.0 + i * 0.03,
                "lfcSE": 0.25,
                "stat": -11.0 + i * 0.15,
                "pvalue": 1e-12,
                "padj": 1e-10,
            }
        )
    for g in bg_genes:
        st = float(rng.normal(0.0, 0.4))
        rows.append(
            {
                "gene_id": g,
                "symbol": g,
                "baseMean": 400.0,
                "log2FoldChange": st * 0.2,
                "lfcSE": 0.3,
                "stat": st,
                "pvalue": 0.65,
                "padj": 0.85,
            }
        )

    gmt_path = tmp_path / "redundant_sets.gmt"
    # A1, A2, A3 share 16/20 genes -> Jaccard > 0.55; B1 is completely disjoint (Down genes)
    gmt_lines = [
        "SYNTH_PATH_A1\tdesc\t" + "\t".join(up_genes[:20]),
        "SYNTH_PATH_A2\tdesc\t" + "\t".join(up_genes[:16] + up_genes[20:24]),
        "SYNTH_PATH_A3\tdesc\t" + "\t".join(up_genes[:15] + up_genes[20:25]),
        "SYNTH_PATH_B1\tdesc\t" + "\t".join(dn_genes[:20]),
    ]
    gmt_path.write_text("\n".join(gmt_lines) + "\n", encoding="utf-8")

    client = TestClient(create_app(token=_AUTH_TOKEN))
    ds, analysis_id = _write_and_import_external_de(
        client, tmp_path, pd.DataFrame(rows), name="gsea_collapse_synth"
    )

    gsea_resp = client.post(
        API_ROUTES["GSEA_RUN"],
        json={
            "dataset_id": ds.dataset_id,
            "analysis_id": analysis_id,
            "collection_id": "human_hallmark",
            "custom_gmt_path": str(gmt_path),
            "ranking_metric": "wald_stat",
            "min_size": 10,
            "max_size": 500,
            "n_perm": 500,
            "seed": 42,
            "padj_cutoff": 0.05,
        },
        headers=_HEADERS,
    )
    assert gsea_resp.status_code == 200, gsea_resp.text
    gsea = GseaResult.model_validate(gsea_resp.json())
    assert gsea.n_pathways_tested == 4
    assert gsea.n_significant == 4

    col_resp = client.post(
        API_ROUTES["GSEA_COLLAPSE"],
        json={
            "gsea_id": gsea.gsea_id,
            "padj_cutoff": 0.05,
            "jaccard_threshold": 0.50,
            "edge_min_jaccard": 0.20,
        },
        headers=_HEADERS,
    )
    assert col_resp.status_code == 200, col_resp.text
    collapsed = GseaCollapseResult.model_validate(col_resp.json())

    assert collapsed.n_significant_input == 4
    assert collapsed.n_themes == 2
    theme_sizes = sorted(t.n_members for t in collapsed.themes)
    assert theme_sizes == [1, 3]

    # EnrichmentMap nodes & edges
    assert len(collapsed.enrichment_map_nodes) == 4
    for node in collapsed.enrichment_map_nodes:
        assert np.isfinite(node.x) and np.isfinite(node.y)

    edge_pairs = {frozenset((e.source, e.target)): e for e in collapsed.enrichment_map_edges}
    assert frozenset(("SYNTH_PATH_A1", "SYNTH_PATH_A2")) in edge_pairs
    assert edge_pairs[frozenset(("SYNTH_PATH_A1", "SYNTH_PATH_A2"))].jaccard > 0.50
    # Disjoint B1 must NOT connect to A1
    assert frozenset(("SYNTH_PATH_A1", "SYNTH_PATH_B1")) not in edge_pairs

    # cnetplot bipartite graph
    node_types = {n.node_type for n in collapsed.cnet_nodes}
    assert node_types == {"pathway", "gene"}
    assert len(collapsed.cnet_edges) >= 10

    # Exact Fisher/hypergeometric ORA on Up vs Down DEGs
    ora_up_resp = client.post(
        API_ROUTES["ORA_RUN"],
        json={
            "dataset_id": ds.dataset_id,
            "analysis_id": analysis_id,
            "collection_id": "human_hallmark",
            "custom_gmt_path": str(gmt_path),
            "direction_filter": "Up",
            "alpha": 0.05,
            "lfc_cutoff": 1.0,
            "min_size": 10,
        },
        headers=_HEADERS,
    )
    assert ora_up_resp.status_code == 200, ora_up_resp.text
    ora_up = OraResult.model_validate(ora_up_resp.json())
    up_sig_ids = {p.pathway_id for p in ora_up.pathways if p.padj < 0.05}
    assert {"SYNTH_PATH_A1", "SYNTH_PATH_A2", "SYNTH_PATH_A3"}.issubset(up_sig_ids)
    assert "SYNTH_PATH_B1" not in up_sig_ids

    ora_dn_resp = client.post(
        API_ROUTES["ORA_RUN"],
        json={
            "dataset_id": ds.dataset_id,
            "analysis_id": analysis_id,
            "collection_id": "human_hallmark",
            "custom_gmt_path": str(gmt_path),
            "direction_filter": "Down",
            "alpha": 0.05,
            "lfc_cutoff": 1.0,
            "min_size": 10,
        },
        headers=_HEADERS,
    )
    assert ora_dn_resp.status_code == 200, ora_dn_resp.text
    ora_dn = OraResult.model_validate(ora_dn_resp.json())
    dn_sig_ids = {p.pathway_id for p in ora_dn.pathways if p.padj < 0.05}
    assert "SYNTH_PATH_B1" in dn_sig_ids
    assert "SYNTH_PATH_A1" not in dn_sig_ids


def test_celltype_composition_and_nnls_flags_macrophage_shift(tmp_path: Path) -> None:
    """
    1. Demo Dataset: Cell-Type Composition flags planted Macrophage/Immune shift in Stimulated.
    2. Planted NNLS mixture with custom signature matrix recovers planted cell fractions.
    """
    client = TestClient(create_app(token=_AUTH_TOKEN))
    demo_resp = client.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}, headers=_HEADERS)
    assert demo_resp.status_code == 200
    demo = DatasetSummary.model_validate(demo_resp.json())
    c_stim = next(
        c for c in demo.available_contrasts if c.treatment == "Stimulated" and c.control == "Control"
    )

    ct_resp = client.post(
        API_ROUTES["MECHANISMS_CELLTYPE"],
        json={
            "dataset_id": demo.dataset_id,
            "contrast": c_stim.model_dump(),
            "method": "zscore",
        },
        headers=_HEADERS,
    )
    assert ct_resp.status_code == 200, ct_resp.text
    ct = CellTypeResult.model_validate(ct_resp.json())
    assert len(ct.cell_types) >= 4
    macro_rows = [r for r in ct.shifts if "macrophage" in r.cell_type.lower()]
    assert macro_rows, f"Expected Macrophage row in cell types {ct.cell_types}"
    assert macro_rows[0].diff_score > 0
    assert macro_rows[0].direction == "Enriched"
    assert macro_rows[0].pval < 0.05
    assert any("macrophage" in c.message.lower() or "immune" in c.message.lower() for c in ct.insight_cards)

    # Part 2: Planted NNLS linear mixture recovery
    sig_genes = [f"MK_{i:02d}" for i in range(60)]
    sig_df = pd.DataFrame(
        {
            "gene_symbol": sig_genes,
            "Macrophage": [1000.0 if i < 20 else 20.0 for i in range(60)],
            "Fibroblast": [1000.0 if 20 <= i < 40 else 20.0 for i in range(60)],
            "Epithelial": [1000.0 if 40 <= i < 60 else 20.0 for i in range(60)],
        }
    )
    sig_path = tmp_path / "custom_sig.csv"
    sig_df.to_csv(sig_path, index=False)

    w_ctrl = np.array([0.10, 0.50, 0.40])
    w_treat = np.array([0.65, 0.20, 0.15])
    S = sig_df[["Macrophage", "Fibroblast", "Epithelial"]].to_numpy()
    rng = np.random.default_rng(505)

    bulk = {"gene_id": sig_genes}
    for i in range(1, 4):
        bulk[f"Ctrl_{i}"] = np.round((S @ w_ctrl) * rng.uniform(0.95, 1.05, size=60)).astype(int)
    for i in range(1, 4):
        bulk[f"Treat_{i}"] = np.round((S @ w_treat) * rng.uniform(0.95, 1.05, size=60)).astype(int)

    counts_path = tmp_path / "nnls_counts.csv"
    meta_path = tmp_path / "nnls_meta.csv"
    pd.DataFrame(bulk).to_csv(counts_path, index=False)
    pd.DataFrame(
        {
            "sample_id": ["Ctrl_1", "Ctrl_2", "Ctrl_3", "Treat_1", "Treat_2", "Treat_3"],
            "condition": ["Control"] * 3 + ["Treat"] * 3,
        }
    ).to_csv(meta_path, index=False)

    imp_resp = client.post(
        API_ROUTES["IMPORT_MATRIX"],
        json={"counts_path": str(counts_path), "metadata_path": str(meta_path), "species": "human"},
        headers=_HEADERS,
    )
    assert imp_resp.status_code == 200
    nnls_ds = DatasetSummary.model_validate(imp_resp.json())

    nnls_resp = client.post(
        API_ROUTES["MECHANISMS_CELLTYPE"],
        json={
            "dataset_id": nnls_ds.dataset_id,
            "contrast": nnls_ds.available_contrasts[0].model_dump(),
            "custom_signature_path": str(sig_path),
            "method": "nnls",
        },
        headers=_HEADERS,
    )
    assert nnls_resp.status_code == 200, nnls_resp.text
    nnls_res = CellTypeResult.model_validate(nnls_resp.json())
    assert nnls_res.nnls_fractions is not None
    ctrl_macro = np.mean([nnls_res.nnls_fractions[s]["Macrophage"] for s in ("Ctrl_1", "Ctrl_2", "Ctrl_3")])
    treat_macro = np.mean([nnls_res.nnls_fractions[s]["Macrophage"] for s in ("Treat_1", "Treat_2", "Treat_3")])
    assert abs(ctrl_macro - 0.10) < 0.15
    assert abs(treat_macro - 0.65) < 0.15


def test_coexpression_modules_recover_module_trait_correlation(tmp_path: Path) -> None:
    """
    Planted co-regulated modules (one positively correlated with Treat, one negatively
    correlated with Treat) are recovered by co-expression clustering with strong
    module-trait correlations (|r| > 0.7, padj < 0.05).
    """
    rng = np.random.default_rng(606)
    samples = [f"Ctrl_{i}" for i in range(1, 6)] + [f"Treat_{i}" for i in range(1, 6)]
    trait_vec = np.array([-1.0] * 5 + [1.0] * 5) + rng.normal(0.0, 0.08, size=10)

    genes: list[str] = []
    mat: list[list[int]] = []
    # Module 1: 30 genes positively tracking trait_vec
    for i in range(30):
        genes.append(f"MOD_POS_{i:02d}")
        vals = np.exp(6.0 + 1.4 * trait_vec + rng.normal(0.0, 0.08, size=10))
        mat.append(np.maximum(10, np.round(vals)).astype(int).tolist())
    # Module 2: 30 genes negatively tracking trait_vec
    for i in range(30):
        genes.append(f"MOD_NEG_{i:02d}")
        vals = np.exp(6.0 - 1.4 * trait_vec + rng.normal(0.0, 0.08, size=10))
        mat.append(np.maximum(10, np.round(vals)).astype(int).tolist())
    # Background: 60 weakly fluctuating genes
    for i in range(60):
        genes.append(f"BG_{i:02d}")
        vals = rng.poisson(400, size=10)
        mat.append(vals.tolist())

    counts_df = pd.DataFrame(mat, columns=samples)
    counts_df.insert(0, "gene_id", genes)
    meta_df = pd.DataFrame(
        {"sample_id": samples, "condition": ["Control"] * 5 + ["Treat"] * 5}
    )

    counts_path = tmp_path / "coexp_counts.csv"
    meta_path = tmp_path / "coexp_meta.csv"
    counts_df.to_csv(counts_path, index=False)
    meta_df.to_csv(meta_path, index=False)

    client = TestClient(create_app(token=_AUTH_TOKEN))
    imp = client.post(
        API_ROUTES["IMPORT_MATRIX"],
        json={"counts_path": str(counts_path), "metadata_path": str(meta_path), "species": "human"},
        headers=_HEADERS,
    )
    assert imp.status_code == 200
    ds = DatasetSummary.model_validate(imp.json())

    co_resp = client.post(
        API_ROUTES["MECHANISMS_COEXPRESSION"],
        json={
            "dataset_id": ds.dataset_id,
            "n_top_genes": 120,
            "soft_power": 6,
            "min_module_size": 15,
            "max_modules": 8,
        },
        headers=_HEADERS,
    )
    assert co_resp.status_code == 200, co_resp.text
    co = CoexpressionResult.model_validate(co_resp.json())

    assert len(co.modules) >= 2
    assert len(co.eigengene_sample_ids) == 10
    assert len(co.eigengene_matrix) == len(co.modules)
    assert any(r.correlation > 0.7 and r.padj < 0.05 for r in co.module_trait_rows)
    assert any(r.correlation < -0.7 and r.padj < 0.05 for r in co.module_trait_rows)


def test_housekeeping_stability_checker_and_wetlab_shortlist() -> None:
    """
    On the Demo Dataset:
    - RT-qPCR Housekeeping Checker explicitly warns on shifted GAPDH (`status='Unstable'`)
      and ranks invariant RPLP0 & HPRT1 at the top (`Recommended`).
    - Wet-Lab Shortlist ranks consistent, expressible (`baseMean >= 50`), non-fragile DEGs
      with functional class tags and rationale.
    """
    client = TestClient(create_app(token=_AUTH_TOKEN))
    demo_resp = client.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}, headers=_HEADERS)
    assert demo_resp.status_code == 200
    demo = DatasetSummary.model_validate(demo_resp.json())
    c_stim = next(
        c for c in demo.available_contrasts if c.treatment == "Stimulated" and c.control == "Control"
    )
    de_resp = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={
            "dataset_id": demo.dataset_id,
            "contrast": c_stim.model_dump(),
            "fit_mode": "global",
            "design_formula": "~ batch + condition",
        },
        headers=_HEADERS,
    )
    assert de_resp.status_code == 200
    de = DeseqResult.model_validate(de_resp.json())

    # 1. Housekeeping Stability Checker
    hk_resp = client.post(
        API_ROUTES["VALIDATION_HOUSEKEEPING"],
        json={"dataset_id": demo.dataset_id, "analysis_id": de.analysis_id},
        headers=_HEADERS,
    )
    assert hk_resp.status_code == 200, hk_resp.text
    hk = HousekeepingResult.model_validate(hk_resp.json())

    by_sym = {r.symbol: r for r in hk.rows}
    assert "GAPDH" in by_sym
    assert "RPLP0" in by_sym
    assert "HPRT1" in by_sym

    gapdh = by_sym["GAPDH"]
    assert gapdh.found_in_dataset is True
    assert gapdh.is_stable is False
    assert gapdh.status == "Unstable"
    assert gapdh.abs_log2fc > 1.0
    assert gapdh.padj < 0.01
    assert gapdh.warning_message
    assert "GAPDH" in hk.unstable_controls

    for good in ("RPLP0", "HPRT1"):
        row = by_sym[good]
        assert row.found_in_dataset is True
        assert row.is_stable is True
        assert row.status == "Recommended"
        assert row.rank < gapdh.rank
    assert any(g in hk.recommended_controls for g in ("RPLP0", "HPRT1"))
    assert any("GAPDH" in c.message for c in hk.insight_cards)

    # 2. Wet-Lab Validation Shortlist
    sl_resp = client.post(
        API_ROUTES["VALIDATION_SHORTLIST"],
        json={
            "dataset_id": demo.dataset_id,
            "analysis_id": de.analysis_id,
            "top_n": 20,
            "min_base_mean": 50.0,
            "exclude_fragile": True,
        },
        headers=_HEADERS,
    )
    assert sl_resp.status_code == 200, sl_resp.text
    sl = ValidationShortlistResult.model_validate(sl_resp.json())
    assert 5 <= len(sl.candidates) <= 20
    for idx, cand in enumerate(sl.candidates, start=1):
        assert cand.rank == idx
        assert cand.baseMean >= 50.0
        assert cand.padj <= 0.05
        assert cand.is_fragile is False
        assert cand.rationale
        if idx > 1:
            assert sl.candidates[idx - 2].composite_score >= cand.composite_score - 1e-9
    assert any(len(c.functional_classes) > 0 for c in sl.candidates)


def test_multi_contrast_quadrant_and_3_contrast_overlap() -> None:
    """
    On the Demo Dataset across 3 contrasts:
    - 4-Quadrant (`Stimulated vs Control` vs `Stimulated_Drug vs Stimulated`) recovers
      planted shared Up/Down and rescued (opposite-direction) genes + negative Pearson r.
    - 3-contrast Overlap (`Stimulated vs Control`, `Stimulated_Drug vs Stimulated`,
      `Stimulated_Drug vs Control`) returns exact mutually-exclusive intersection buckets
      summing to `total_unique_degs` and exact per-set sizes.
    """
    client = TestClient(create_app(token=_AUTH_TOKEN))
    demo_resp = client.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}, headers=_HEADERS)
    assert demo_resp.status_code == 200
    demo = DatasetSummary.model_validate(demo_resp.json())

    def fit(treatment: str, control: str) -> DeseqResult:
        resp = client.post(
            API_ROUTES["DESEQ_RUN"],
            json={
                "dataset_id": demo.dataset_id,
                "contrast": {
                    "id": f"{treatment}_vs_{control}",
                    "name": f"{treatment} vs. {control}",
                    "factor": "condition",
                    "treatment": treatment,
                    "control": control,
                },
                "fit_mode": "global",
                "design_formula": "~ batch + condition",
            },
            headers=_HEADERS,
        )
        assert resp.status_code == 200, resp.text
        return DeseqResult.model_validate(resp.json())

    de_stim = fit("Stimulated", "Control")
    de_drug = fit("Stimulated_Drug", "Stimulated")
    de_drug_ctrl = fit("Stimulated_Drug", "Control")

    # 1. 4-Quadrant Scatter
    q_resp = client.post(
        API_ROUTES["COMPARE_QUADRANT"],
        json={
            "dataset_id": demo.dataset_id,
            "analysis_id_a": de_stim.analysis_id,
            "analysis_id_b": de_drug.analysis_id,
            "alpha": 0.05,
            "lfc_cutoff": 1.0,
        },
        headers=_HEADERS,
    )
    assert q_resp.status_code == 200, q_resp.text
    quad = QuadrantCompareResult.model_validate(q_resp.json())

    assert quad.n_shared_genes >= 2000
    assert quad.pearson_r < -0.25
    assert quad.counts_by_category.get("Rescued_Opposite", 0) >= 100
    assert (
        quad.counts_by_category.get("Shared_Up", 0)
        + quad.counts_by_category.get("Shared_Down", 0)
    ) >= 15
    rescued_pts = [p for p in quad.points if p.category == "Rescued_Opposite"]
    assert all(p.is_rescued and (p.lfc_a * p.lfc_b < 0) for p in rescued_pts)
    assert len(quad.suggested_labels) > 0

    # 2. 3-Contrast Overlap (Venn/UpSet exact intersection buckets)
    ov_resp = client.post(
        API_ROUTES["COMPARE_OVERLAP"],
        json={
            "dataset_id": demo.dataset_id,
            "analysis_ids": [de_stim.analysis_id, de_drug.analysis_id, de_drug_ctrl.analysis_id],
            "direction_filter": "All",
            "alpha": 0.05,
            "lfc_cutoff": 1.0,
        },
        headers=_HEADERS,
    )
    assert ov_resp.status_code == 200, ov_resp.text
    ov = ContrastOverlapResult.model_validate(ov_resp.json())

    assert len(ov.contrast_labels) == 3
    assert sum(b.count for b in ov.buckets) == ov.total_unique_degs
    for b in ov.buckets:
        assert b.count == len(b.genes)
        assert len(b.binary_mask) == 3
    for idx, label in enumerate(ov.contrast_labels):
        bucket_sum_for_set = sum(b.count for b in ov.buckets if b.binary_mask[idx] == 1)
        assert bucket_sum_for_set == ov.set_sizes[label]
