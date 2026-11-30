import {
  BeeswarmChartOptions,
  ChartStyleConfig,
  ChartTypeId,
  CnetplotOptions,
  DeseqParamsState,
  DistanceMetric,
  EnrichmentMapOptions,
  GseaDotplotOptions,
  GseaMountainOptions,
  GseaParamsState,
  HeatmapChartOptions,
  HousekeepingChartOptions,
  JOURNAL_PRESETS,
  JournalPresetId,
  LinkageMethod,
  MaChartOptions,
  MultiPanelLayoutSpec,
  NfCoreParams,
  NormMethod,
  OraDotplotOptions,
  OverlapChartOptions,
  PcaChartOptions,
  Phase2ChartTypeId,
  Phase3ChartTypeId,
  PipelineRunConfig,
  QuadrantChartOptions,
  SalmonMappingChartOptions,
  SalmonParams,
  TfLollipopOptions,
  VolcanoChartOptions,
} from '@shared/types';

export interface ExploratoryParamsState {
  min_count: number;
  min_samples: number;
  n_top_variable_genes: number;
  norm_method: NormMethod;
  n_pcs: number;
  cluster_distance: DistanceMetric;
  cluster_linkage: LinkageMethod;
}

export const DEFAULT_EXPLORATORY_PARAMS: ExploratoryParamsState = {
  min_count: 10,
  min_samples: 3,
  n_top_variable_genes: 1000,
  norm_method: 'vst',
  n_pcs: 6,
  cluster_distance: 'euclidean',
  cluster_linkage: 'average',
};

export const DEFAULT_DESEQ_PARAMS: DeseqParamsState = {
  fit_mode: 'global',
  design_formula: '~ condition',
  alpha: 0.05,
  lfc_threshold: 0.0,
  display_lfc_cutoff: 1.0,
  independent_filtering: true,
  cooks_filter: true,
  compute_shrinkage: true,
  flip_contrast: false,
  engine: 'pydeseq2',
  r_runtime: 'auto',
  r_docker_image: null,
};

export const DEFAULT_GSEA_PARAMS: GseaParamsState = {
  collection_id: 'human_hallmark',
  ranking_metric: 'wald_stat',
  min_size: 15,
  max_size: 500,
  n_perm: 2000,
  seed: 42,
  padj_cutoff: 0.05,
};

export function createDefaultChartStyle(
  panelLabel = 'a',
  override?: Partial<ChartStyleConfig>
): ChartStyleConfig {
  return {
    theme: 'nature_pubr',
    palette: 'npg',
    colormap: 'RdYlBu_r',
    journal_preset: 'nature_1_5col',
    width_mm: 120,
    height_mm: 90,
    font_family: 'Liberation Sans',
    axis_title_pt: 8,
    tick_label_pt: 7,
    axis_line_pt: 0.65,
    colorblind_mode: 'normal',
    show_panel_label: false,
    panel_label: panelLabel,
    dpi: 600,
    show_gridlines: false,
    legend_position: 'right',
    custom_title: null,
    ...override,
  };
}

export function createDefaultChartStyles(): Record<ChartTypeId, ChartStyleConfig> {
  return {
    pca: createDefaultChartStyle('a', { width_mm: 120, height_mm: 90 }),
    ma: createDefaultChartStyle('b', { width_mm: 120, height_mm: 90 }),
    volcano: createDefaultChartStyle('c', { width_mm: 120, height_mm: 95 }),
    heatmap: createDefaultChartStyle('d', {
      width_mm: 140,
      height_mm: 130,
      colormap: 'RdYlBu_r',
    }),
    gsea_dotplot: createDefaultChartStyle('e', {
      width_mm: 135,
      height_mm: 95,
      colormap: 'Viridis',
    }),
    gsea_mountain: createDefaultChartStyle('f', { width_mm: 120, height_mm: 95 }),
    beeswarm: createDefaultChartStyle('g', { width_mm: 95, height_mm: 85 }),
  };
}

export const DEFAULT_PCA_OPTIONS: PcaChartOptions = {
  pc_x: 1,
  pc_y: 2,
  show_ellipses: true,
  show_labels: true,
  show_scree: true,
  show_anova: true,
  shape_by: 'batch',
  point_radius_pt: 3.5,
};

export const DEFAULT_MA_OPTIONS: MaChartOptions = {
  use_shrunk_lfc: true,
  padj_cutoff: 0.05,
  lfc_cutoff: 1.0,
  top_n_labels: 10,
  show_labels: true,
  custom_labels: [],
};

export const DEFAULT_VOLCANO_OPTIONS: VolcanoChartOptions = {
  use_shrunk_lfc: false,
  padj_cutoff: 0.05,
  lfc_cutoff: 1.0,
  symmetric_x: true,
  label_mode: 'top_n_pi',
  top_n_labels: 14,
  custom_labels: [],
  show_count_badges: true,
  show_leader_lines: true,
};

export const DEFAULT_HEATMAP_OPTIONS: HeatmapChartOptions = {
  mode: 'deg',
  top_n: 40,
  rank_by: 'padj',
  distance: 'euclidean',
  linkage: 'average',
  vlim: 2.5,
  show_row_dendrogram: true,
  show_col_dendrogram: true,
  show_gene_names: true,
  show_sample_names: true,
};

export const DEFAULT_GSEA_DOTPLOT_OPTIONS: GseaDotplotOptions = {
  top_n: 15,
  direction_filter: 'Both',
  padj_cutoff: 0.05,
  qmax_clip: 10,
  wrap_width: 34,
  sort_by: 'nes',
};

export const DEFAULT_GSEA_MOUNTAIN_OPTIONS: GseaMountainOptions = {
  mode: 'single',
  pathway_ids: [],
  show_leading_edge_labels: true,
  max_leading_edge_labels: 8,
  show_stats_box: true,
};

export const DEFAULT_BEESWARM_OPTIONS: BeeswarmChartOptions = {
  genes: [],
  unit: 'vst',
  backdrop: 'bar',
  error_bar: 'sem',
  show_pvalue_brackets: true,
  point_radius_pt: 2.8,
};

// ---------------------------------------------------------------------------
// Phase 2 Chart Styles, Options & Multi-Panel Layout Presets
// ---------------------------------------------------------------------------

export function createDefaultPhase2ChartStyles(): Record<
  Phase2ChartTypeId,
  ChartStyleConfig
> {
  return {
    sex_concordance: createDefaultChartStyle('a', { width_mm: 105, height_mm: 82 }),
    contamination_bar: createDefaultChartStyle('b', { width_mm: 130, height_mm: 85 }),
    variance_partitioning: createDefaultChartStyle('c', { width_mm: 115, height_mm: 82 }),
    dispersion_mean: createDefaultChartStyle('d', { width_mm: 110, height_mm: 82 }),
    cooks_boxplot: createDefaultChartStyle('e', { width_mm: 120, height_mm: 82 }),
    pvalue_histogram: createDefaultChartStyle('f', { width_mm: 105, height_mm: 78 }),
    tf_lollipop: createDefaultChartStyle('a', { width_mm: 125, height_mm: 95 }),
    signaling_activity: createDefaultChartStyle('b', { width_mm: 120, height_mm: 90 }),
    enrichment_map: createDefaultChartStyle('c', { width_mm: 140, height_mm: 110 }),
    cnetplot: createDefaultChartStyle('d', { width_mm: 140, height_mm: 110 }),
    ora_dotplot: createDefaultChartStyle('e', {
      width_mm: 130,
      height_mm: 92,
      colormap: 'Viridis',
    }),
    celltype_heatmap: createDefaultChartStyle('f', {
      width_mm: 135,
      height_mm: 95,
      colormap: 'RdYlBu_r',
    }),
    coexpression_trait: createDefaultChartStyle('g', {
      width_mm: 130,
      height_mm: 95,
      colormap: 'RdBu_r',
    }),
    housekeeping_stability: createDefaultChartStyle('h', { width_mm: 120, height_mm: 88 }),
    quadrant_scatter: createDefaultChartStyle('a', { width_mm: 125, height_mm: 105 }),
    upset_venn: createDefaultChartStyle('b', { width_mm: 135, height_mm: 95 }),
  };
}

export const DEFAULT_QUADRANT_OPTIONS: QuadrantChartOptions = {
  alpha: 0.05,
  lfc_cutoff: 1.0,
  top_n_labels: 14,
  show_regression_line: true,
  show_quadrant_counts: true,
  highlight_rescued: true,
};

export const DEFAULT_TF_LOLLIPOP_OPTIONS: TfLollipopOptions = {
  top_n: 16,
  padj_cutoff: 0.1,
  show_target_counts: true,
};

export const DEFAULT_ENRICHMENT_MAP_OPTIONS: EnrichmentMapOptions = {
  edge_min_jaccard: 0.25,
  show_theme_hulls: true,
  show_labels: true,
  max_nodes: 30,
};

export const DEFAULT_CNETPLOT_OPTIONS: CnetplotOptions = {
  top_pathways: 5,
  max_genes: 30,
  show_gene_labels: true,
};

export const DEFAULT_ORA_DOTPLOT_OPTIONS: OraDotplotOptions = {
  top_n: 15,
  direction_filter: 'All',
  padj_cutoff: 0.05,
  plot_mode: 'dot',
};

export const DEFAULT_HOUSEKEEPING_OPTIONS: HousekeepingChartOptions = {
  cv_threshold_pct: 15,
  lfc_threshold: 0.5,
  show_labels: true,
};

export const DEFAULT_OVERLAP_OPTIONS: OverlapChartOptions = {
  mode: 'auto',
  max_intersections: 12,
};

export function createPresetMultiPanelLayout(
  presetId: JournalPresetId,
  customName?: string
): MultiPanelLayoutSpec {
  const preset = JOURNAL_PRESETS[presetId] ?? JOURNAL_PRESETS.nature_2col;
  const isUpper = preset.panel_label_case === 'upper';
  const tags = isUpper ? ['A', 'B', 'C', 'D'] : ['a', 'b', 'c', 'd'];
  const theme =
    presetId.startsWith('cell')
      ? 'cell_cowplot'
      : presetId.startsWith('science')
      ? 'science_aaas'
      : 'nature_pubr';

  if (presetId === 'nature_1col' || presetId === 'cell_1col' || presetId === 'science_1col') {
    const w = preset.width_mm;
    const h = Math.max(120, Math.round(w * 1.45));
    const slotW = w - 4;
    const slotH = Math.floor((h - 8) / 2);
    return {
      layout_id: `layout_${presetId}_${Date.now()}`,
      name: customName ?? `${preset.label} 2-Panel`,
      journal_preset: presetId,
      canvas_width_mm: w,
      canvas_height_mm: h,
      palette: 'npg',
      theme,
      colorblind_mode: 'normal',
      dpi: 600,
      panel_tag_style: isUpper ? 'upper_bold' : 'lower_bold',
      panels: [
        {
          slot_id: 'slot_1',
          panel_tag: tags[0],
          chart_type: 'volcano',
          x_mm: 2,
          y_mm: 2,
          width_mm: slotW,
          height_mm: slotH,
        },
        {
          slot_id: 'slot_2',
          panel_tag: tags[1],
          chart_type: 'gsea_dotplot',
          x_mm: 2,
          y_mm: slotH + 5,
          width_mm: slotW,
          height_mm: slotH,
        },
      ],
    };
  }

  const canvasW = preset.width_mm;
  const canvasH = Math.max(132, Math.round(canvasW * 0.74));
  const halfW = Math.floor((canvasW - 7) / 2);
  const halfH = Math.floor((canvasH - 7) / 2);

  return {
    layout_id: presetId === 'nature_2col' && !customName ? 'nature_183mm_4panel' : `layout_${presetId}_${Date.now()}`,
    name: customName ?? `${preset.label} 4-Panel Composite`,
    journal_preset: presetId,
    canvas_width_mm: canvasW,
    canvas_height_mm: canvasH,
    palette: 'npg',
    theme,
    colorblind_mode: 'normal',
    dpi: 600,
    panel_tag_style: isUpper ? 'upper_bold' : 'lower_bold',
    panels: [
      {
        slot_id: 'slot_a',
        panel_tag: tags[0],
        chart_type: 'pca',
        x_mm: 2,
        y_mm: 2,
        width_mm: halfW,
        height_mm: halfH,
      },
      {
        slot_id: 'slot_b',
        panel_tag: tags[1],
        chart_type: 'volcano',
        x_mm: halfW + 5,
        y_mm: 2,
        width_mm: halfW,
        height_mm: halfH,
      },
      {
        slot_id: 'slot_c',
        panel_tag: tags[2],
        chart_type: 'gsea_dotplot',
        x_mm: 2,
        y_mm: halfH + 5,
        width_mm: halfW,
        height_mm: halfH,
      },
      {
        slot_id: 'slot_d',
        panel_tag: tags[3],
        chart_type: 'tf_lollipop',
        x_mm: halfW + 5,
        y_mm: halfH + 5,
        width_mm: halfW,
        height_mm: halfH,
      },
    ],
  };
}

export function createDefaultMultiPanelLayouts(): MultiPanelLayoutSpec[] {
  return [
    createPresetMultiPanelLayout(
      'nature_2col',
      'Nature Double-Column (183 mm) — 4-Panel Figure 1'
    ),
  ];
}

// ---------------------------------------------------------------------------
// Phase 3 Chart Styles, Options & Upstream Pipeline Defaults
// ---------------------------------------------------------------------------

export function createDefaultPhase3ChartStyles(): Record<
  Phase3ChartTypeId,
  ChartStyleConfig
> {
  return {
    salmon_mapping_qc: createDefaultChartStyle('a', {
      width_mm: 130,
      height_mm: 88,
    }),
  };
}

export const DEFAULT_SALMON_MAPPING_OPTIONS: SalmonMappingChartOptions = {
  warning_threshold_pct: 70,
  low_threshold_pct: 50,
  show_read_counts: true,
  sort_by: 'sample',
};

export const DEFAULT_SALMON_PARAMS: SalmonParams = {
  alignmentMode: 'selective',
  kmerSize: 31,
  gcBias: true,
  seqBias: true,
  libType: 'A',
  numBootstraps: 0,
  minScoreFraction: 0.65,
  ramLimitGb: null,
  decoyAware: true,
  gencodeHeaders: true,
  deterministicRad: true,
};

export const DEFAULT_NFCORE_PARAMS: NfCoreParams = {
  release: '3.x',
  aligner: 'star_salmon',
  pseudoAligner: 'salmon',
  skipAlignment: false,
  extraSalmonArgs: '',
};

export function createDefaultPipelineConfig(): PipelineRunConfig {
  return {
    run_id: '',
    project_name: 'SeqAnalyst Upstream Run',
    mode: 'salmonflow_dsl2',
    profile: 'docker',
    species: 'human',
    samples: [],
    fasta_path: null,
    gtf_path: null,
    salmon_index_dir: null,
    decoys_path: null,
    outdir: '',
    work_dir: null,
    salmon: { ...DEFAULT_SALMON_PARAMS },
    nfcore: { ...DEFAULT_NFCORE_PARAMS },
    cpu_budget: 4,
    ram_budget_mb: 8192,
    resume: false,
    dry_run: false,
    docker_image: null,
    use_wsl2: false,
    wsl2_distro: null,
  };
}
