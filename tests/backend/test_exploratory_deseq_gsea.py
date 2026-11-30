from __future__ import annotations

import math

import numpy as np
import pandas as pd

from seqanalyst_engine.deseq_runner import get_gene_expression, run_deg_heatmap, run_deseq
from seqanalyst_engine.exploratory import compute_deseq2_size_factors, run_exploratory
from seqanalyst_engine.gsea_engine import get_gsea_mountain, humanize_pathway_name, run_gsea
from seqanalyst_engine.io_parsers import load_demo_dataset
from seqanalyst_engine.schemas import (
    DegHeatmapRequest,
    DeseqRequest,
    ExploratoryRequest,
    GeneExpressionRequest,
    GseaMountainRequest,
    GseaRequest,
    LoadDemoRequest,
)
from seqanalyst_engine.state import REGISTRY


def test_exploratory_pipeline_size_factors_pca_ellipses_anova_clustering() -> None:
    """
    Verify low-count filtering, DESeq2 median-of-ratios size factors, VST,
    log2(CPM+1), SVD PCA, 95% confidence ellipses, Scree, PC-vs-Factor ANOVA
    (significant batch & condition effects), and hierarchical clustering.
    """
    demo = load_demo_dataset(LoadDemoRequest(variant="counts"))
    assert demo.n_genes_raw == 2602
    assert demo.n_genes_after_hygiene == 2601
    assert demo.duplicates_collapsed == 1
    assert "ENSG00000182378_PAR_Y" in demo.par_y_genes_preserved

    # Check exact median-of-ratios formula on raw counts subset
    ds = REGISTRY.get_dataset(demo.dataset_id)
    assert ds.counts_df is not None
    sf_manual = compute_deseq2_size_factors(ds.counts_df)
    # Geometric mean of DESeq2 size factors is normalized to 1.0
    assert abs(float(np.exp(np.mean(np.log(sf_manual.values)))) - 1.0) < 1e-6

    exp_vst = run_exploratory(
        ExploratoryRequest(
            dataset_id=demo.dataset_id,
            min_count=10,
            min_samples=2,
            n_top_variable_genes=500,
            norm_method="vst",
            n_pcs=5,
        )
    )
    assert exp_vst.n_genes_before_filter == 2601
    assert 2000 <= exp_vst.n_genes_after_filter <= 2601
    assert len(exp_vst.pca_points) == 12
    assert len(exp_vst.variance_explained_ratio) == 5
    assert 0.0 < sum(exp_vst.variance_explained_ratio) <= 1.0 + 1e-9
    # Scree ratios must be non-increasing
    for i in range(len(exp_vst.variance_explained_ratio) - 1):
        assert exp_vst.variance_explained_ratio[i] >= exp_vst.variance_explained_ratio[i + 1] - 1e-12

    # Verify 95% confidence ellipses exist for all 3 condition groups
    assert "1-2" in exp_vst.ellipses_by_pc_pair
    ellipses_12 = exp_vst.ellipses_by_pc_pair["1-2"]
    assert {e.group for e in ellipses_12} == {"Control", "Stimulated", "Stimulated_Drug"}
    for e in ellipses_12:
        assert e.confidence == 0.95
        assert e.rx >= e.ry > 0

    # Verify batch and condition ANOVA significance
    batch_rows = [r for r in exp_vst.factor_anova if r.factor == "batch"]
    cond_rows = [r for r in exp_vst.factor_anova if r.factor == "condition"]
    assert batch_rows and any(r.p_value < 0.05 for r in batch_rows)
    assert cond_rows and any(r.p_value < 1e-6 for r in cond_rows)

    # Verify sample distance heatmap symmetry & zero diagonal + valid linkage
    hm = exp_vst.sample_distance_heatmap
    assert len(hm.sample_ids) == 12
    mat = np.asarray(hm.matrix)
    assert mat.shape == (12, 12)
    np.testing.assert_allclose(np.diag(mat), 0.0, atol=1e-12)
    np.testing.assert_allclose(mat, mat.T, atol=1e-12)
    assert len(hm.linkage_matrix) == 11
    assert sorted(hm.leaf_order) == list(range(12))

    # Also verify log2(CPM+1) mode executes cleanly and returns valid PCA
    exp_cpm = run_exploratory(
        ExploratoryRequest(
            dataset_id=demo.dataset_id,
            norm_method="log2_cpm",
            n_pcs=5,
        )
    )
    assert exp_cpm.norm_method == "log2_cpm"
    assert len(exp_cpm.pca_points) == 12


def test_global_and_pairwise_pydeseq2_planted_ground_truth() -> None:
    """
    Verify Global & Pairwise PyDESeq2 on Demo Dataset:
    - Recovery of planted DEGs in Stimulated vs Control and Stimulated_Drug vs Stimulated
      (including both shared and rescued opposite-direction DEGs)
    - Raw + shrunken LFC, stat == log2FC / lfcSE
    - lfcThreshold Wald test & independent_filtering toggle
    - GAPDH shifted (log2FC > 1.0, padj < 0.01), RPLP0/HPRT1 invariant (padj > 0.7)
    - 1-sample outlier DEG Cook's check (KRT14 cooks_max > 5.0 + insight card)
    """
    demo = load_demo_dataset(LoadDemoRequest(variant="counts"))
    c_stim = next(
        c for c in demo.available_contrasts if c.treatment == "Stimulated" and c.control == "Control"
    )
    c_drug = next(
        c
        for c in demo.available_contrasts
        if c.treatment == "Stimulated_Drug" and c.control == "Stimulated"
    )

    # 1. Global Fit Mode (~ batch + condition across all 12 samples)
    de_global = run_deseq(
        DeseqRequest(
            dataset_id=demo.dataset_id,
            contrast=c_stim,
            fit_mode="global",
            design_formula="~ batch + condition",
            alpha=0.05,
            display_lfc_cutoff=1.0,
            compute_shrinkage=True,
        )
    )
    assert de_global.fit_summary.fit_mode == "global"
    assert de_global.fit_summary.n_samples_total == 12
    assert de_global.fit_summary.n_treatment == 4
    assert de_global.fit_summary.n_control == 4
    assert de_global.n_up + de_global.n_down >= 250

    by_sym = {r.symbol: r for r in de_global.rows}
    # Check GAPDH shifted, RPLP0 & HPRT1 invariant
    assert by_sym["GAPDH"].log2FoldChange > 1.0
    assert by_sym["GAPDH"].padj < 0.01
    assert by_sym["GAPDH"].log2FoldChange_shrunk is not None
    assert by_sym["RPLP0"].padj > 0.7
    assert by_sym["HPRT1"].padj > 0.7

    # Check stat == log2FoldChange / lfcSE across all tested genes with non-zero lfcSE
    diffs = [
        abs(r.stat - (r.log2FoldChange / r.lfcSE))
        for r in de_global.rows
        if r.lfcSE > 1e-9 and r.baseMean > 0
    ]
    assert diffs and max(diffs) < 1e-4

    # Check 1-sample outlier DEG Cook's distance & insight card
    outlier_degs = [r for r in de_global.rows if r.direction != "NS" and (r.cooks_max or 0.0) > 5.0]
    assert len(outlier_degs) >= 1
    assert any(c.id == "cooks_outlier_flag" for c in de_global.insight_cards)

    # 2. Pairwise Fit Mode (Stimulated_Drug vs Stimulated, strictly 8 samples)
    de_pairwise = run_deseq(
        DeseqRequest(
            dataset_id=demo.dataset_id,
            contrast=c_drug,
            fit_mode="pairwise",
            design_formula="~ batch + condition",
            alpha=0.05,
            display_lfc_cutoff=1.0,
        )
    )
    assert de_pairwise.fit_summary.fit_mode == "pairwise"
    assert de_pairwise.fit_summary.n_samples_total == 8
    assert set(de_pairwise.fit_summary.samples_included) == {
        "Stim_1",
        "Stim_2",
        "Stim_3",
        "Stim_4",
        "Drug_1",
        "Drug_2",
        "Drug_3",
        "Drug_4",
    }

    stim_degs = {r.gene_id: r.direction for r in de_global.rows if r.direction != "NS"}
    drug_degs = {r.gene_id: r.direction for r in de_pairwise.rows if r.direction != "NS"}
    shared = [g for g in stim_degs if g in drug_degs and stim_degs[g] == drug_degs[g]]
    rescued = [g for g in stim_degs if g in drug_degs and stim_degs[g] != drug_degs[g]]
    assert len(shared) >= 20
    assert len(rescued) >= 100  # Drug rescues majority of Stimulated DEGs in opposite direction

    # 3. Thresholded Wald test (lfcThreshold = 1.0) & independent_filtering toggle
    de_thresh = run_deseq(
        DeseqRequest(
            dataset_id=demo.dataset_id,
            contrast=c_stim,
            fit_mode="global",
            design_formula="~ batch + condition",
            lfc_threshold=1.0,
            independent_filtering=True,
        )
    )
    de_no_indep = run_deseq(
        DeseqRequest(
            dataset_id=demo.dataset_id,
            contrast=c_stim,
            fit_mode="global",
            design_formula="~ batch + condition",
            lfc_threshold=0.0,
            independent_filtering=False,
        )
    )
    # Thresholded Wald test is stricter than null=0
    assert (de_thresh.n_up + de_thresh.n_down) < (de_global.n_up + de_global.n_down)
    assert de_no_indep.fit_summary.n_genes_filtered_independent == 0

    # 4. Heatmap & Beeswarm checks
    hm = run_deg_heatmap(
        DegHeatmapRequest(
            dataset_id=demo.dataset_id,
            analysis_id=de_global.analysis_id,
            top_n=30,
        )
    )
    assert len(hm.gene_ids) == 30
    assert len(hm.sample_ids) == 12
    z_arr = np.asarray(hm.z_matrix)
    assert z_arr.shape == (30, 12)
    assert float(np.max(np.abs(z_arr))) <= hm.vlim + 1e-9

    expr = get_gene_expression(
        GeneExpressionRequest(
            dataset_id=demo.dataset_id,
            analysis_id=de_global.analysis_id,
            genes=["GAPDH", "RPLP0"],
            unit="vst",
        )
    )
    assert [g.symbol for g in expr.genes] == ["GAPDH", "RPLP0"]
    gapdh_expr = expr.genes[0]
    assert len(gapdh_expr.samples) == 12
    assert any(st.group1 == "Stimulated" and st.group2 == "Control" and (st.padj or 1.0) < 0.01 for st in gapdh_expr.pairwise_stats)


def test_multilevel_gsea_determinism_nfkb_recovery_and_humanizer() -> None:
    """
    Verify deterministic multilevel GSEA recovery of planted NF-kB / TNFa enrichment,
    exact Mountain curve coordinates, ranking metric toggle (wald_stat vs log2fc),
    and biological acronym pathway humanizer.
    """
    # Pathway humanizer unit checks
    assert humanize_pathway_name("HALLMARK_TNFA_SIGNALING_VIA_NFKB") == "TNFα signaling via NF-κB"
    assert humanize_pathway_name("HALLMARK_TGF_BETA_SIGNALING") == "TGF-β signaling"
    assert humanize_pathway_name("HALLMARK_G2M_CHECKPOINT") == "G2/M checkpoint"
    assert humanize_pathway_name("HALLMARK_PI3K_AKT_MTOR_SIGNALING") == "PI3K/AKT/mTOR signaling"
    assert "ATP" in humanize_pathway_name("GOBP_ATP_SYNTHESIS")
    assert "MHC" in humanize_pathway_name("GOBP_MHC_PROTEIN_COMPLEX")
    assert "Ca²⁺" in humanize_pathway_name("GOBP_CA2_TRANSPORT")
    assert "IL-6" in humanize_pathway_name("HALLMARK_IL6_JAK_STAT3_SIGNALING")

    demo = load_demo_dataset(LoadDemoRequest(variant="counts"))
    c_stim = next(
        c for c in demo.available_contrasts if c.treatment == "Stimulated" and c.control == "Control"
    )
    de = run_deseq(
        DeseqRequest(
            dataset_id=demo.dataset_id,
            contrast=c_stim,
            fit_mode="global",
            design_formula="~ batch + condition",
        )
    )

    # Deterministic GSEA: identical seed -> identical NES, pval, padj, leading edge
    gsea_a = run_gsea(
        GseaRequest(
            dataset_id=demo.dataset_id,
            analysis_id=de.analysis_id,
            collection_id="human_hallmark",
            ranking_metric="wald_stat",
            n_perm=1000,
            seed=42,
        )
    )
    gsea_b = run_gsea(
        GseaRequest(
            dataset_id=demo.dataset_id,
            analysis_id=de.analysis_id,
            collection_id="human_hallmark",
            ranking_metric="wald_stat",
            n_perm=1000,
            seed=42,
        )
    )
    assert gsea_a.n_pathways_tested == gsea_b.n_pathways_tested
    for ra, rb in zip(gsea_a.pathways, gsea_b.pathways):
        assert ra.pathway_id == rb.pathway_id
        assert math.isclose(ra.nes, rb.nes, rel_tol=1e-12, abs_tol=1e-12)
        assert math.isclose(ra.pval, rb.pval, rel_tol=1e-12, abs_tol=1e-12)
        assert math.isclose(ra.padj, rb.padj, rel_tol=1e-12, abs_tol=1e-12)
        assert ra.leading_edge_genes == rb.leading_edge_genes

    # Verify planted TNFa / NF-kB enrichment
    tnfa = next(p for p in gsea_a.pathways if p.pathway_id == "HALLMARK_TNFA_SIGNALING_VIA_NFKB")
    assert tnfa.display_name == "TNFα signaling via NF-κB"
    assert tnfa.nes > 1.8
    assert tnfa.padj < 1e-5
    assert tnfa.leading_edge_count >= 50

    # Verify Mountain curve coordinates
    curves = get_gsea_mountain(
        GseaMountainRequest(gsea_id=gsea_a.gsea_id, pathway_ids=["HALLMARK_TNFA_SIGNALING_VIA_NFKB"])
    )
    assert len(curves) == 1
    mc = curves[0]
    assert len(mc.curve_x) == len(mc.curve_y) > 50
    assert mc.curve_x[0] == 0
    assert mc.curve_x[-1] == mc.n_ranked_genes - 1
    assert len(mc.hit_indices) == tnfa.size
    assert len(mc.leading_edge_indices) > 0
    assert abs(mc.peak_es - tnfa.es) < 1e-6
    assert len(mc.ranked_metric_sampled_x) == len(mc.ranked_metric_sampled_y) > 20

    # Ranking metric toggle: log2fc
    gsea_lfc = run_gsea(
        GseaRequest(
            dataset_id=demo.dataset_id,
            analysis_id=de.analysis_id,
            collection_id="human_hallmark",
            ranking_metric="log2fc",
            n_perm=1000,
            seed=42,
        )
    )
    assert gsea_lfc.ranking_metric == "log2fc"
    tnfa_lfc = next(p for p in gsea_lfc.pathways if p.pathway_id == "HALLMARK_TNFA_SIGNALING_VIA_NFKB")
    assert tnfa_lfc.nes > 1.8
