import { beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import {
  ContrastSpec,
  DatasetSummary,
  DeseqResult,
  ExploratoryResult,
  GeneExpressionResult,
  GseaResult,
  SampleMetadataRow,
} from '@shared/types';
import { sidecarApi } from '@store/apiClient';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import {
  buildWorkspaceSnapshot,
  deserializeWorkspaceFromZipBytes,
  serializeWorkspaceToZipBytes,
} from '@store/workspaceSerializer';

function makeSamples(): SampleMetadataRow[] {
  return [
    { sample_id: 'Ctrl_1', condition: 'Control', batch: 'B1', sex: 'M', replicate: 'R1', excluded: false, extra_factors: {} },
    { sample_id: 'Ctrl_2', condition: 'Control', batch: 'B2', sex: 'F', replicate: 'R2', excluded: false, extra_factors: {} },
    { sample_id: 'Stim_1', condition: 'Stimulated', batch: 'B1', sex: 'M', replicate: 'R1', excluded: false, extra_factors: {} },
    { sample_id: 'Stim_2', condition: 'Stimulated', batch: 'B2', sex: 'F', replicate: 'R2', excluded: false, extra_factors: {} },
  ];
}

function makeContrast(): ContrastSpec {
  return {
    id: 'Stimulated_vs_Control',
    name: 'Stimulated vs. Control',
    factor: 'condition',
    treatment: 'Stimulated',
    control: 'Control',
  };
}

function makeDatasetSummary(): DatasetSummary {
  const samples = makeSamples();
  return {
    dataset_id: 'ds_test_1',
    name: 'Test Dataset',
    source_type: 'demo',
    species: 'human',
    n_genes_raw: 100,
    n_genes_after_hygiene: 99,
    duplicates_collapsed: 1,
    par_y_genes_preserved: ['ENSG00000182378_PAR_Y'],
    tx2gene_cache_hit: null,
    samples,
    conditions: ['Control', 'Stimulated'],
    batches: ['B1', 'B2'],
    factor_columns: ['condition', 'batch', 'sex'],
    available_contrasts: [makeContrast()],
    contrast_verification: null,
    warnings: [],
    insight_cards: [],
  };
}

function makeDeseqResult(): DeseqResult {
  const contrast = makeContrast();
  return {
    analysis_id: 'de_test_1',
    dataset_id: 'ds_test_1',
    contrast,
    fit_summary: {
      fit_mode: 'global',
      design_formula: '~ batch + condition',
      samples_included: ['Ctrl_1', 'Ctrl_2', 'Stim_1', 'Stim_2'],
      samples_excluded: [],
      n_samples_total: 4,
      n_treatment: 2,
      n_control: 2,
      n_genes_tested: 3,
      n_genes_filtered_low_count: 0,
      n_genes_filtered_independent: 0,
      lfc_threshold: 0,
      independent_filtering: true,
      shrinkage_method: 'apeglm/MAP (pydeseq2)',
      contrast_orientation_label: 'Positive log2FC / NES = higher in Stimulated than in Control',
    },
    alpha: 0.05,
    display_lfc_cutoff: 1.0,
    n_up: 1,
    n_down: 1,
    n_ns: 1,
    rows: [
      {
        gene_id: 'ENSG00000111640',
        symbol: 'GAPDH',
        biotype: 'protein_coding',
        description: 'GAPDH',
        baseMean: 1500,
        log2FoldChange: 1.5,
        log2FoldChange_shrunk: 1.4,
        lfcSE: 0.2,
        stat: 7.5,
        pvalue: 1e-12,
        padj: 1e-10,
        cooks_max: 0.4,
        dispersion: 0.02,
        pi_score: 15,
        direction: 'Up',
      },
      {
        gene_id: 'ENSG00000100001',
        symbol: 'GENE_DN',
        biotype: 'protein_coding',
        description: 'Down gene',
        baseMean: 500,
        log2FoldChange: -2.4,
        log2FoldChange_shrunk: -2.2,
        lfcSE: 0.3,
        stat: -8.0,
        pvalue: 1e-14,
        padj: 1e-12,
        cooks_max: 0.5,
        dispersion: 0.03,
        pi_score: 28.8,
        direction: 'Down',
      },
      {
        gene_id: 'ENSG00000089157',
        symbol: 'RPLP0',
        biotype: 'protein_coding',
        description: 'Housekeeping',
        baseMean: 1200,
        log2FoldChange: 0.1,
        log2FoldChange_shrunk: 0.08,
        lfcSE: 0.2,
        stat: 0.5,
        pvalue: 0.61,
        padj: 0.92,
        cooks_max: 0.2,
        dispersion: 0.01,
        pi_score: 0.004,
        direction: 'NS',
      },
    ],
    contrast_verification: null,
    insight_cards: [],
  };
}

describe('Live-Link Store Propagation & .seqanalyst Serialization', () => {
  beforeEach(() => {
    useSeqAnalystStore.getState().resetWorkspace();
    vi.restoreAllMocks();
  });

  it('propagates threshold changes, fit_mode staleness, sample exclusion, and contrast flips', () => {
    const store = useSeqAnalystStore.getState();
    const summary = makeDatasetSummary();
    const deseq = makeDeseqResult();

    useSeqAnalystStore.setState({
      datasetSummary: summary,
      sampleMetadata: summary.samples,
      activeContrast: summary.available_contrasts[0],
      deseqResult: deseq,
      staleFlags: {
        exploratory: false,
        deseq: false,
        heatmap: false,
        gsea: false,
        beeswarm: false,
      },
    });

    // 1. Live threshold propagation (display_lfc_cutoff = 2.0 turns GAPDH from Up to NS)
    store.updateDeseqParams({ display_lfc_cutoff: 2.0, alpha: 0.01 });
    let s = useSeqAnalystStore.getState();
    expect(s.volcanoOptions.lfc_cutoff).toBe(2.0);
    expect(s.volcanoOptions.padj_cutoff).toBe(0.01);
    expect(s.maOptions.lfc_cutoff).toBe(2.0);
    expect(s.maOptions.padj_cutoff).toBe(0.01);
    expect(s.deseqResult?.n_up).toBe(0);
    expect(s.deseqResult?.n_down).toBe(1);
    expect(s.deseqResult?.n_ns).toBe(2);
    expect(s.staleFlags.heatmap).toBe(true);
    expect(s.staleFlags.deseq).toBe(false); // threshold change does not require refit

    // 2. fit_mode global -> pairwise triggers backend refit staleness
    store.updateDeseqParams({ fit_mode: 'pairwise' });
    s = useSeqAnalystStore.getState();
    expect(s.deseqParams.fit_mode).toBe('pairwise');
    expect(s.staleFlags.deseq).toBe(true);
    expect(s.staleFlags.gsea).toBe(true);

    // 3. flipContrastOrientation swaps treatment/control, negates LFC/shrunk/stat, flips Up<->Down
    store.updateDeseqParams({ display_lfc_cutoff: 1.0 });
    store.flipContrastOrientation();
    s = useSeqAnalystStore.getState();
    expect(s.activeContrast?.treatment).toBe('Control');
    expect(s.activeContrast?.control).toBe('Stimulated');
    expect(s.deseqResult?.n_up).toBe(1);
    expect(s.deseqResult?.n_down).toBe(1);
    const gapdh = s.deseqResult?.rows.find((r) => r.symbol === 'GAPDH');
    expect(gapdh?.log2FoldChange).toBe(-1.5);
    expect(gapdh?.log2FoldChange_shrunk).toBe(-1.4);
    expect(gapdh?.stat).toBe(-7.5);
    expect(gapdh?.direction).toBe('Down');
    expect(s.staleFlags.gsea).toBe(true);

    // 4. toggleSampleExcluded marks all downstream computations stale
    useSeqAnalystStore.setState({
      staleFlags: {
        exploratory: false,
        deseq: false,
        heatmap: false,
        gsea: false,
        beeswarm: false,
      },
    });
    store.toggleSampleExcluded('Ctrl_1');
    s = useSeqAnalystStore.getState();
    expect(s.sampleMetadata.find((m) => m.sample_id === 'Ctrl_1')?.excluded).toBe(true);
    expect(s.staleFlags).toEqual({
      exploratory: true,
      deseq: true,
      heatmap: true,
      gsea: true,
      beeswarm: true,
    });
  });

  it('synchronizes click-gene Beeswarm state and fetches expression', async () => {
    const summary = makeDatasetSummary();
    useSeqAnalystStore.setState({
      datasetSummary: summary,
      sampleMetadata: summary.samples,
      deseqResult: makeDeseqResult(),
    });

    const mockExpr: GeneExpressionResult = {
      dataset_id: summary.dataset_id,
      unit: 'vst',
      genes: [
        {
          gene_id: 'ENSG00000111640',
          symbol: 'GAPDH',
          unit: 'vst',
          samples: [
            { sample_id: 'Ctrl_1', condition: 'Control', batch: 'B1', value: 10.2 },
            { sample_id: 'Stim_1', condition: 'Stimulated', batch: 'B1', value: 11.7 },
          ],
          group_summaries: [
            { condition: 'Control', mean: 10.2, sd: 0.1, sem: 0.1, median: 10.2, n: 1 },
            { condition: 'Stimulated', mean: 11.7, sd: 0.1, sem: 0.1, median: 11.7, n: 1 },
          ],
          pairwise_stats: [{ group1: 'Stimulated', group2: 'Control', padj: 1e-10, pvalue: 1e-12, log2fc: 1.5, label: '***' }],
        },
      ],
    };

    const spy = vi.spyOn(sidecarApi, 'getGeneExpression').mockResolvedValueOnce(mockExpr);
    await useSeqAnalystStore.getState().selectGeneForBeeswarm('GAPDH', true);

    const s = useSeqAnalystStore.getState();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(s.selectedGenes).toEqual(['GAPDH']);
    expect(s.beeswarmDrawerOpen).toBe(true);
    expect(s.beeswarmOptions.genes).toEqual(['GAPDH']);
    expect(s.beeswarmExpression?.genes[0]?.symbol).toBe('GAPDH');
  });

  it('round-trips complete workspace state via JSZip .seqanalyst bundle', async () => {
    const summary = makeDatasetSummary();
    const deseq = makeDeseqResult();
    const exp: ExploratoryResult = {
      dataset_id: summary.dataset_id,
      n_genes_before_filter: 100,
      n_genes_after_filter: 95,
      norm_method: 'vst',
      size_factors: { Ctrl_1: 1.0, Stim_1: 1.02 },
      pca_points: [
        { sample_id: 'Ctrl_1', condition: 'Control', batch: 'B1', sex: 'M', scores: [-5, 1], library_size: 1e6, detected_genes: 90 },
      ],
      variance_explained_ratio: [0.6, 0.25],
      ellipses_by_pc_pair: {},
      factor_anova: [],
      sample_distance_heatmap: { sample_ids: ['Ctrl_1'], matrix: [[0]], linkage_matrix: [], leaf_order: [0] },
      insight_cards: [],
    };
    const gsea: GseaResult = {
      gsea_id: 'gsea_1',
      analysis_id: deseq.analysis_id,
      collection_id: 'human_hallmark',
      ranking_metric: 'wald_stat',
      seed: 42,
      n_perm: 1000,
      n_ranked_genes: 99,
      n_pathways_tested: 1,
      n_significant: 1,
      contrast_orientation_label: deseq.fit_summary.contrast_orientation_label,
      pathways: [
        {
          pathway_id: 'HALLMARK_TNFA_SIGNALING_VIA_NFKB',
          display_name: 'TNFα signaling via NF-κB',
          collection_id: 'human_hallmark',
          size: 50,
          es: 0.72,
          nes: 2.65,
          pval: 1e-10,
          padj: 1e-9,
          leading_edge_count: 2,
          leading_edge_genes: ['TNF', 'NFKBIA'],
          direction: 'Activated',
          neg_log10_padj: 9,
        },
      ],
      top_curves: {},
      insight_cards: [],
    };

    useSeqAnalystStore.setState({
      projectName: 'Roundtrip Study',
      datasetSummary: summary,
      sampleMetadata: summary.samples,
      activeContrast: summary.available_contrasts[0],
      exploratoryResult: exp,
      deseqResult: deseq,
      gseaResult: gsea,
      selectedGenes: ['GAPDH'],
      selectedPathways: ['HALLMARK_TNFA_SIGNALING_VIA_NFKB'],
    });
    useSeqAnalystStore.getState().updateDeseqParams({ fit_mode: 'pairwise', alpha: 0.01, display_lfc_cutoff: 1.5 });
    useSeqAnalystStore.getState().toggleSampleExcluded('Ctrl_2');
    useSeqAnalystStore.getState().setChartStyle('volcano', { palette: 'okabe_ito', colorblind_mode: 'deuteranopia' });

    const zipBytes = await useSeqAnalystStore.getState().exportWorkspaceZipBytes('1.0.0');
    // Check PK magic bytes
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);

    // Inspect archive entries directly
    const zip = await JSZip.loadAsync(zipBytes);
    expect(zip.file('manifest.json')).not.toBeNull();
    expect(zip.file('workspace.json')).not.toBeNull();
    expect(zip.file('provenance.json')).not.toBeNull();

    // Reset store and restore from ZIP
    vi.spyOn(sidecarApi, 'restoreWorkspace').mockRejectedValueOnce(new Error('offline unit test'));
    useSeqAnalystStore.getState().resetWorkspace();
    expect(useSeqAnalystStore.getState().datasetSummary).toBeNull();

    await useSeqAnalystStore.getState().importWorkspaceZipBytes(zipBytes);
    const restored = useSeqAnalystStore.getState();
    expect(restored.projectName).toBe('Roundtrip Study');
    expect(restored.datasetSummary?.dataset_id).toBe('ds_test_1');
    expect(restored.deseqParams.fit_mode).toBe('pairwise');
    expect(restored.deseqParams.alpha).toBe(0.01);
    expect(restored.deseqParams.display_lfc_cutoff).toBe(1.5);
    expect(restored.sampleMetadata.find((m) => m.sample_id === 'Ctrl_2')?.excluded).toBe(true);
    expect(restored.chartStyles.volcano.palette).toBe('okabe_ito');
    expect(restored.chartStyles.volcano.colorblind_mode).toBe('deuteranopia');
    expect(restored.selectedGenes).toEqual(['GAPDH']);
    expect(restored.selectedPathways).toEqual(['HALLMARK_TNFA_SIGNALING_VIA_NFKB']);
    expect(restored.deseqResult?.analysis_id).toBe('de_test_1');
    expect(restored.gseaResult?.gsea_id).toBe('gsea_1');

    // Also test direct snapshot helper
    const snap = buildWorkspaceSnapshot({
      projectName: 'DirectSnap',
      datasetSummary: summary,
      sampleMetadata: summary.samples,
      activeContrast: summary.available_contrasts[0],
      deseqParams: restored.deseqParams,
      gseaParams: restored.gseaParams,
      chartStyles: restored.chartStyles,
      selectedGenes: ['GAPDH'],
      selectedPathways: [],
      cachedExploratory: exp,
      cachedDeseq: deseq,
      cachedGsea: gsea,
    });
    const round2 = await deserializeWorkspaceFromZipBytes(await serializeWorkspaceToZipBytes(snap));
    expect(round2.project_name).toBe('DirectSnap');
  });
});
