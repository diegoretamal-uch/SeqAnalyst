import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DegHeatmapResult,
  DeseqResult,
  ExploratoryResult,
  GeneExpressionResult,
  GseaMountainCurve,
  GseaResult,
} from '@shared/types';
import {
  BeeswarmChart,
  boxesOverlap,
  computeBeeswarmOffsets,
  computeConstantGapSizeLegend,
  computeDistanceMatrix,
  computeRowZScores,
  computeSafePadjFloor,
  encodeRgbaToTiff,
  GSEADotplotChart,
  GSEAMountainChart,
  HeatmapChart,
  hierarchicalCluster,
  MAPlotChart,
  PCAChart,
  resolveLabelCollisions,
  safeNegLog10Padj,
  VolcanoChart,
} from '@charts/index';

describe('Chart Geometry & Numerical Invariants', () => {
  it('resolveLabelCollisions guarantees zero overlap, strict bounds, and determinism', () => {
    const bounds = { xMin: 10, xMax: 280, yMin: 10, yMax: 200 };
    // Dense cluster of 14 overlapping labels at the same anchor region
    const inputs = Array.from({ length: 14 }, (_, i) => ({
      id: `G${i}`,
      text: `GENE_${i}`,
      anchorX: 140 + (i % 3) * 1.2,
      anchorY: 100 + Math.floor(i / 3) * 1.1,
      fontSizePt: 6.5,
      italic: true,
      priority: 14 - i,
    }));

    const outA = resolveLabelCollisions(inputs, bounds, { paddingPt: 1.2, pointRadiusPt: 2.2 });
    const outB = resolveLabelCollisions(inputs, bounds, { paddingPt: 1.2, pointRadiusPt: 2.2 });

    // Deterministic output
    expect(outA).toEqual(outB);
    expect(outA).toHaveLength(14);

    // Every box strictly within bounds
    for (const box of outA) {
      expect(box.x).toBeGreaterThanOrEqual(bounds.xMin - 1e-6);
      expect(box.y).toBeGreaterThanOrEqual(bounds.yMin - 1e-6);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.xMax + 1e-6);
      expect(box.y + box.height).toBeLessThanOrEqual(bounds.yMax + 1e-6);
    }

    // Zero pairwise overlaps
    for (let i = 0; i < outA.length; i++) {
      for (let j = i + 1; j < outA.length; j++) {
        expect(boxesOverlap(outA[i], outA[j], 0.0)).toBe(false);
      }
    }
  });

  it('computeBeeswarmOffsets is deterministic, bounded, and separates tight clusters', () => {
    const values = [10.0, 10.01, 10.02, 10.03, 10.04, 10.05, 11.2, 11.25];
    const spreadWidth = 24;
    const offA = computeBeeswarmOffsets(values, spreadWidth, 3.0);
    const offB = computeBeeswarmOffsets(values, spreadWidth, 3.0);
    expect(offA).toEqual(offB);
    expect(offA).toHaveLength(values.length);

    for (const dx of offA) {
      expect(Math.abs(dx)).toBeLessThanOrEqual(spreadWidth / 2 + 1e-9);
    }
    // Tight cluster of 6 points around 10.0 must not collapse onto identical X offsets
    const clusterOffsets = offA.slice(0, 6);
    const distinctX = new Set(clusterOffsets.map((v) => v.toFixed(2)));
    expect(distinctX.size).toBeGreaterThanOrEqual(5);
  });

  it('computeRowZScores uses ddof=1 (R scale() parity), clips to [-vlim, +vlim], and handles constant rows', () => {
    const raw = [
      [10, 12, 14, 16], // mean=13, ddof=1 sd = sqrt(20/3) = 2.581988897471611
      [5, 5, 5, 5],     // constant zero-variance row -> all 0
      [0, 0, 0, 100],   // extreme outlier -> clipped at +vlim
    ];
    const z = computeRowZScores(raw, 1.5, 1);

    const mean0 = 13;
    const sd0 = Math.sqrt(((10 - 13) ** 2 + (12 - 13) ** 2 + (14 - 13) ** 2 + (16 - 13) ** 2) / 3);
    expect(z[0][0]).toBeCloseTo((10 - mean0) / sd0, 10);
    expect(z[0][3]).toBeCloseTo((16 - mean0) / sd0, 10);

    // Zero-variance row -> zeros
    expect(z[1]).toEqual([0, 0, 0, 0]);

    // Clipped symmetrically at [-1.5, +1.5]
    expect(z[2][3]).toBeCloseTo(1.5, 10);
    for (const row of z) {
      for (const val of row) {
        expect(val).toBeGreaterThanOrEqual(-1.5 - 1e-12);
        expect(val).toBeLessThanOrEqual(1.5 + 1e-12);
      }
    }
  });

  it('hierarchicalCluster produces valid linkage matrices and leaf permutations across linkage methods', () => {
    const rows = [
      [0, 0, 0],
      [0.1, 0.1, 0],
      [10, 10, 10],
      [10.2, 9.9, 10.1],
    ];
    const dist = computeDistanceMatrix(rows, 'euclidean');
    for (const method of ['average', 'ward', 'complete', 'single'] as const) {
      const res = hierarchicalCluster(dist, method);
      expect(res.linkageMatrix).toHaveLength(3);
      expect([...res.leafOrder].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
      // Points (0,1) and (2,3) should cluster together adjacently
      const pos0 = res.leafOrder.indexOf(0);
      const pos1 = res.leafOrder.indexOf(1);
      expect(Math.abs(pos0 - pos1)).toBe(1);
    }
  });

  it('computeConstantGapSizeLegend enforces strictly constant edge-to-edge gap', () => {
    const edgeGap = 4.0;
    const { items, totalHeightPt } = computeConstantGapSizeLegend(
      [15, 80, 220],
      15,
      220,
      2.1,
      5.8,
      edgeGap
    );
    expect(items).toHaveLength(3);
    for (let i = 1; i < items.length; i++) {
      const prev = items[i - 1];
      const curr = items[i];
      const gap = curr.cyOffsetPt - curr.radiusPt - (prev.cyOffsetPt + prev.radiusPt);
      expect(gap).toBeCloseTo(edgeGap, 9);
    }
    const last = items[items.length - 1];
    expect(totalHeightPt).toBeCloseTo(last.cyOffsetPt + last.radiusPt, 9);
  });

  it('safeNegLog10Padj(0) returns finite floor without Infinity or NaN', () => {
    expect(Number.isFinite(safeNegLog10Padj(0))).toBe(true);
    expect(safeNegLog10Padj(0)).toBe(300);
    const adaptiveFloor = computeSafePadjFloor([0, 1e-12, 0.05]);
    expect(adaptiveFloor).toBeCloseTo(1e-13, 20);
    expect(safeNegLog10Padj(0, adaptiveFloor)).toBeCloseTo(13, 6);
  });

  it('encodeRgbaToTiff generates valid Little-Endian TIFF 6.0 headers at 300/600/1200 DPI', () => {
    const w = 4;
    const h = 3;
    const rgba = new Uint8Array(w * h * 4).fill(200);

    for (const dpi of [300, 600, 1200] as const) {
      for (const comp of ['packbits', 'none'] as const) {
        const tiff = encodeRgbaToTiff(rgba, w, h, dpi, comp);
        const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
        // Header: 'II' (0x49, 0x49), magic 42, IFD offset 8
        expect(tiff[0]).toBe(0x49);
        expect(tiff[1]).toBe(0x49);
        expect(view.getUint16(2, true)).toBe(42);
        const ifdOffset = view.getUint32(4, true);
        expect(ifdOffset).toBe(8);

        const numEntries = view.getUint16(ifdOffset, true);
        expect(numEntries).toBe(13);

        // Verify IFD tags are strictly ascending and extract XResolution / YResolution / Compression
        let prevTag = -1;
        const tags = new Map<number, { type: number; count: number; val: number }>();
        for (let i = 0; i < numEntries; i++) {
          const base = ifdOffset + 2 + i * 12;
          const tag = view.getUint16(base, true);
          const type = view.getUint16(base + 2, true);
          const count = view.getUint32(base + 4, true);
          const val = type === 3 && count === 1 ? view.getUint16(base + 8, true) : view.getUint32(base + 8, true);
          expect(tag).toBeGreaterThan(prevTag);
          prevTag = tag;
          tags.set(tag, { type, count, val });
        }
        expect(tags.get(256)?.val).toBe(w);
        expect(tags.get(257)?.val).toBe(h);
        expect(tags.get(259)?.val).toBe(comp === 'packbits' ? 32773 : 1);

        const xResOffset = tags.get(282)!.val;
        const yResOffset = tags.get(283)!.val;
        expect(view.getUint32(xResOffset, true) / view.getUint32(xResOffset + 4, true)).toBe(dpi);
        expect(view.getUint32(yResOffset, true) / view.getUint32(yResOffset + 4, true)).toBe(dpi);
      }
    }
  });
});

describe('All 7 Chart Components SVG Contract (Liberation Sans, Editable Text, 0.65pt Open-L, CVD Filters)', () => {
  const pcaData: ExploratoryResult = {
    dataset_id: 'ds1',
    n_genes_before_filter: 100,
    n_genes_after_filter: 90,
    norm_method: 'vst',
    size_factors: { C1: 1, C2: 1, C3: 1, T1: 1, T2: 1, T3: 1 },
    pca_points: [
      { sample_id: 'C1', condition: 'Control', batch: 'B1', sex: 'M', scores: [-10, -2, 0], library_size: 1e6, detected_genes: 90 },
      { sample_id: 'C2', condition: 'Control', batch: 'B1', sex: 'F', scores: [-11, 1, 0], library_size: 1e6, detected_genes: 90 },
      { sample_id: 'C3', condition: 'Control', batch: 'B2', sex: 'M', scores: [-9, 2, 0], library_size: 1e6, detected_genes: 90 },
      { sample_id: 'T1', condition: 'Stimulated', batch: 'B1', sex: 'F', scores: [10, -1, 0], library_size: 1e6, detected_genes: 90 },
      { sample_id: 'T2', condition: 'Stimulated', batch: 'B2', sex: 'M', scores: [11, 2, 0], library_size: 1e6, detected_genes: 90 },
      { sample_id: 'T3', condition: 'Stimulated', batch: 'B2', sex: 'F', scores: [9, -2, 0], library_size: 1e6, detected_genes: 90 },
    ],
    variance_explained_ratio: [0.55, 0.25, 0.1],
    ellipses_by_pc_pair: {},
    factor_anova: [{ factor: 'condition', pc: 'PC1', f_stat: 42.1, p_value: 0.001, r_squared: 0.92 }],
    sample_distance_heatmap: {
      sample_ids: ['C1', 'C2', 'T1', 'T2'],
      matrix: [
        [0, 1, 10, 11],
        [1, 0, 11, 12],
        [10, 11, 0, 1],
        [11, 12, 1, 0],
      ],
      linkage_matrix: [
        [0, 1, 1, 2],
        [2, 3, 1, 2],
        [4, 5, 11, 4],
      ],
      leaf_order: [0, 1, 2, 3],
    },
    insight_cards: [],
  };

  const deseqData: DeseqResult = {
    analysis_id: 'de1',
    dataset_id: 'ds1',
    contrast: { id: 'Stim_vs_Ctrl', name: 'Stimulated vs. Control', factor: 'condition', treatment: 'Stimulated', control: 'Control' },
    fit_summary: {
      fit_mode: 'global',
      design_formula: '~ batch + condition',
      samples_included: ['C1', 'C2', 'C3', 'T1', 'T2', 'T3'],
      samples_excluded: [],
      n_samples_total: 6,
      n_treatment: 3,
      n_control: 3,
      n_genes_tested: 3,
      n_genes_filtered_low_count: 0,
      n_genes_filtered_independent: 0,
      lfc_threshold: 0,
      independent_filtering: true,
      shrinkage_method: 'apeglm/MAP',
      contrast_orientation_label: 'Positive log2FC / NES = higher in Stimulated than in Control',
    },
    alpha: 0.05,
    display_lfc_cutoff: 1.0,
    n_up: 1,
    n_down: 1,
    n_ns: 1,
    rows: [
      { gene_id: 'G1', symbol: 'TNF', baseMean: 800, log2FoldChange: 2.5, log2FoldChange_shrunk: 2.3, lfcSE: 0.2, stat: 12.5, pvalue: 1e-20, padj: 0, pi_score: 750, direction: 'Up' },
      { gene_id: 'G2', symbol: 'SOX2', baseMean: 400, log2FoldChange: -2.1, log2FoldChange_shrunk: -1.9, lfcSE: 0.25, stat: -8.4, pvalue: 1e-12, padj: 1e-10, pi_score: 21, direction: 'Down' },
      { gene_id: 'G3', symbol: 'RPLP0', baseMean: 1500, log2FoldChange: 0.05, log2FoldChange_shrunk: 0.04, lfcSE: 0.1, stat: 0.5, pvalue: 0.6, padj: 0.9, pi_score: 0.002, direction: 'NS' },
    ],
    insight_cards: [],
  };

  const heatmapData: DegHeatmapResult = {
    gene_ids: ['G1', 'G2'],
    symbols: ['TNF', 'SOX2'],
    sample_ids: ['C1', 'C2', 'T1', 'T2'],
    sample_conditions: ['Control', 'Control', 'Stimulated', 'Stimulated'],
    sample_batches: ['B1', 'B2', 'B1', 'B2'],
    z_matrix: [
      [-1.1, -0.9, 1.0, 1.0],
      [1.0, 1.0, -1.0, -1.0],
    ],
    raw_norm_matrix: [
      [10, 12, 100, 102],
      [90, 92, 15, 14],
    ],
    row_linkage: [[0, 1, 2.5, 2]],
    col_linkage: [
      [0, 1, 0.2, 2],
      [2, 3, 0.2, 2],
      [4, 5, 3.0, 4],
    ],
    row_order: [0, 1],
    col_order: [0, 1, 2, 3],
    vlim: 2.5,
  };

  const curve: GseaMountainCurve = {
    pathway_id: 'HALLMARK_TNFA_SIGNALING_VIA_NFKB',
    display_name: 'TNFα signaling via NF-κB',
    nes: 2.71,
    es: 0.72,
    pval: 1e-12,
    padj: 1e-10,
    n_ranked_genes: 100,
    curve_x: [0, 10, 20, 40, 60, 80, 99],
    curve_y: [0, 0.35, 0.72, 0.5, 0.3, 0.1, 0],
    hit_indices: [2, 5, 10, 15, 20, 45],
    hit_genes: ['TNF', 'NFKBIA', 'IL6', 'CCL2', 'CXCL8', 'JUN'],
    leading_edge_indices: [2, 5, 10, 15, 20],
    leading_edge_genes: ['TNF', 'NFKBIA', 'IL6', 'CCL2', 'CXCL8'],
    peak_index: 20,
    peak_es: 0.72,
    ranked_metric_sampled_x: [0, 25, 50, 75, 99],
    ranked_metric_sampled_y: [10, 3, 0, -3, -8],
  };

  const gseaData: GseaResult = {
    gsea_id: 'gsea1',
    analysis_id: 'de1',
    collection_id: 'human_hallmark',
    ranking_metric: 'wald_stat',
    seed: 42,
    n_perm: 1000,
    n_ranked_genes: 100,
    n_pathways_tested: 2,
    n_significant: 2,
    contrast_orientation_label: 'Positive log2FC / NES = higher in Stimulated than in Control',
    pathways: [
      {
        pathway_id: 'HALLMARK_TNFA_SIGNALING_VIA_NFKB',
        display_name: 'TNFα signaling via NF-κB',
        collection_id: 'human_hallmark',
        size: 80,
        es: 0.72,
        nes: 2.71,
        pval: 1e-12,
        padj: 1e-10,
        leading_edge_count: 5,
        leading_edge_genes: ['TNF', 'NFKBIA', 'IL6', 'CCL2', 'CXCL8'],
        direction: 'Activated',
        neg_log10_padj: 10,
      },
      {
        pathway_id: 'HALLMARK_OXIDATIVE_PHOSPHORYLATION',
        display_name: 'Oxidative phosphorylation',
        collection_id: 'human_hallmark',
        size: 120,
        es: -0.65,
        nes: -2.4,
        pval: 1e-10,
        padj: 1e-8,
        leading_edge_count: 4,
        leading_edge_genes: ['NDUFA1', 'COX4I1', 'ATP5F1A', 'UQCRC1'],
        direction: 'Suppressed',
        neg_log10_padj: 8,
      },
    ],
    top_curves: { HALLMARK_TNFA_SIGNALING_VIA_NFKB: curve },
    insight_cards: [],
  };

  const beeswarmData: GeneExpressionResult = {
    dataset_id: 'ds1',
    unit: 'vst',
    genes: [
      {
        gene_id: 'G1',
        symbol: 'GAPDH',
        unit: 'vst',
        samples: [
          { sample_id: 'C1', condition: 'Control', batch: 'B1', value: 10.1 },
          { sample_id: 'C2', condition: 'Control', batch: 'B2', value: 10.3 },
          { sample_id: 'T1', condition: 'Stimulated', batch: 'B1', value: 11.6 },
          { sample_id: 'T2', condition: 'Stimulated', batch: 'B2', value: 11.8 },
        ],
        group_summaries: [
          { condition: 'Control', mean: 10.2, sd: 0.14, sem: 0.1, median: 10.2, n: 2 },
          { condition: 'Stimulated', mean: 11.7, sd: 0.14, sem: 0.1, median: 11.7, n: 2 },
        ],
        pairwise_stats: [{ group1: 'Stimulated', group2: 'Control', padj: 5e-10, pvalue: 1e-12, log2fc: 1.5, label: '***' }],
      },
    ],
  };

  const components: Array<{ name: string; el: React.ReactElement; expectOpenLAxes: boolean }> = [
    { name: 'PCAChart', el: React.createElement(PCAChart, { data: pcaData }), expectOpenLAxes: true },
    { name: 'MAPlotChart', el: React.createElement(MAPlotChart, { data: deseqData }), expectOpenLAxes: true },
    { name: 'VolcanoChart', el: React.createElement(VolcanoChart, { data: deseqData }), expectOpenLAxes: true },
    { name: 'HeatmapChart', el: React.createElement(HeatmapChart, { degData: heatmapData }), expectOpenLAxes: false },
    { name: 'GSEADotplotChart', el: React.createElement(GSEADotplotChart, { data: gseaData }), expectOpenLAxes: true },
    {
      name: 'GSEAMountainChart',
      el: React.createElement(GSEAMountainChart, { data: gseaData, curves: [curve] }),
      expectOpenLAxes: true,
    },
    { name: 'BeeswarmChart', el: React.createElement(BeeswarmChart, { data: beeswarmData }), expectOpenLAxes: true },
  ];

  for (const { name, el, expectOpenLAxes } of components) {
    it(`${name} renders editable <text>, Liberation Sans font, and expected axes`, () => {
      const markup = renderToStaticMarkup(el);
      expect(markup).toContain('<svg');
      expect(markup).toContain('<text');
      expect(markup).toContain('Liberation Sans');
      if (expectOpenLAxes) {
        expect(markup).toContain('stroke-width="0.65"');
        expect(markup).toContain('stroke-linecap="square"');
      }
    });
  }

  it('applies deuteranopia, protanopia, and grayscale <feColorMatrix> SVG filters when requested', () => {
    for (const mode of ['deuteranopia', 'protanopia', 'grayscale'] as const) {
      const markup = renderToStaticMarkup(
        React.createElement(VolcanoChart, {
          data: deseqData,
          style: { colorblind_mode: mode },
        })
      );
      expect(markup).toContain('<filter');
      expect(markup).toContain('<feColorMatrix');
      expect(markup).toContain('filter="url(#');
    }
  });

  it('resolveLabelCollisions avoids obstacle circles and obstacleRects deterministically', () => {
    const bounds = { xMin: 10, xMax: 240, yMin: 10, yMax: 160 };
    const obstacles = [
      { x: 115, y: 80, r: 2.5 },
      { x: 122, y: 82, r: 2.5 },
      { x: 118, y: 74, r: 2.5 },
      { x: 112, y: 86, r: 2.5 },
    ];
    const obstacleRects = [{ x: 145, y: 50, width: 55, height: 26 }];
    const inputs = [
      { id: 'L1', text: 'CD44', anchorX: 116, anchorY: 80, fontSizePt: 6.2, italic: true, priority: 10 },
      { id: 'L2', text: 'ATP2B1', anchorX: 121, anchorY: 81, fontSizePt: 6.2, italic: true, priority: 9 },
      { id: 'L3', text: 'IRF1', anchorX: 142, anchorY: 62, fontSizePt: 6.2, italic: true, priority: 8 },
    ];

    const out = resolveLabelCollisions(inputs, bounds, {
      obstacles,
      obstacleRects,
      obstaclePaddingPt: 0.9,
      pointRadiusPt: 2.2,
    });

    expect(out).toHaveLength(3);
    for (const box of out) {
      expect(box.x).toBeGreaterThanOrEqual(bounds.xMin - 1e-6);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.xMax + 1e-6);
      expect(box.y).toBeGreaterThanOrEqual(bounds.yMin - 1e-6);
      expect(box.y + box.height).toBeLessThanOrEqual(bounds.yMax + 1e-6);
      for (const rect of obstacleRects) {
        expect(boxesOverlap(box, rect, 0)).toBe(false);
      }
      for (const obs of obstacles) {
        const nearestX = Math.max(box.x, Math.min(box.x + box.width, obs.x));
        const nearestY = Math.max(box.y, Math.min(box.y + box.height, obs.y));
        const dist = Math.hypot(nearestX - obs.x, nearestY - obs.y);
        expect(dist).toBeGreaterThanOrEqual(obs.r - 1e-6);
      }
    }
  });

  it('PCAChart sorts Factor-PC ANOVA by p-value ascending so significant batch surfaces', () => {
    const pcaWithBatchAnova: ExploratoryResult = {
      ...pcaData,
      factor_anova: [
        { factor: 'condition', pc: 'PC2', f_stat: 1.1, p_value: 0.41, r_squared: 0.12 },
        { factor: 'condition', pc: 'PC3', f_stat: 0.8, p_value: 0.55, r_squared: 0.08 },
        { factor: 'condition', pc: 'PC4', f_stat: 0.5, p_value: 0.68, r_squared: 0.05 },
        { factor: 'condition', pc: 'PC5', f_stat: 0.3, p_value: 0.79, r_squared: 0.03 },
        { factor: 'condition', pc: 'PC6', f_stat: 0.2, p_value: 0.85, r_squared: 0.02 },
        { factor: 'condition', pc: 'PC1', f_stat: 42.1, p_value: 0.0001, r_squared: 0.92 },
        { factor: 'batch', pc: 'PC4', f_stat: 19.4, p_value: 0.0013, r_squared: 0.74 },
      ],
    };
    const markup = renderToStaticMarkup(React.createElement(PCAChart, { data: pcaWithBatchAnova }));
    expect(markup).toContain('batch (PC4)');
    expect(markup).toContain('condition (PC1)');
  });

  it('HeatmapChart accommodates long condition names and GSEAMountainChart preserves full multi-pathway names', () => {
    const longCondHeatmap: DegHeatmapResult = {
      ...heatmapData,
      sample_conditions: ['Control', 'Control', 'Stimulated_Drug', 'Stimulated_Drug'],
    };
    const hmMarkup = renderToStaticMarkup(React.createElement(HeatmapChart, { data: longCondHeatmap }));
    expect(hmMarkup).toContain('Stimulated_Drug');
    expect(hmMarkup).toContain('Row Z-score');
    const condMatch = hmMarkup.match(/x="([\d.]+)"[^>]*>Stimulated_Drug<\/text>/);
    expect(condMatch).not.toBeNull();
    const condTextX = Number(condMatch![1]);
    // 15 chars * 5.2pt * 0.6 ~= 46.8pt; must fit inside default 120mm (340.16pt) viewBox
    expect(condTextX + 47).toBeLessThanOrEqual(340.2);

    const oxphosCurve: GseaMountainCurve = {
      ...curve,
      pathway_id: 'HALLMARK_OXIDATIVE_PHOSPHORYLATION',
      display_name: 'Oxidative phosphorylation',
      nes: -3.33,
      es: -0.68,
      curve_y: [0, -0.3, -0.68, -0.5, -0.3, -0.1, 0],
      peak_es: -0.68,
    };
    const mMarkup = renderToStaticMarkup(
      React.createElement(GSEAMountainChart, {
        data: gseaData,
        curves: [curve, oxphosCurve],
        options: {
          mode: 'multi',
          pathway_ids: ['HALLMARK_TNFA_SIGNALING_VIA_NFKB', 'HALLMARK_OXIDATIVE_PHOSPHORYLATION'],
        },
      })
    );
    expect(mMarkup).toContain('Oxidative phosphorylation (-3.33)');
    expect(mMarkup).not.toContain('Oxidative phosphorylat…');
  });
});
