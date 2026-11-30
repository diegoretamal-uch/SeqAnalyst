/**
 * SeqAnalyst Phase 1 + Phase 2 + Phase 3 — LOCKED Shared Interface Contract
 * -------------------------------------------------------------------------
 * Exact field-for-field TypeScript mirror of `backend/seqanalyst_engine/schemas.py`.
 * Do NOT modify without Phase 0 / Architect coordination.
 */

export const API_ROUTES = {
  HEALTH: '/health',
  IMPORT_DETECT: '/api/v1/import/detect',
  IMPORT_TXIMPORT: '/api/v1/import/tximport',
  IMPORT_MATRIX: '/api/v1/import/matrix',
  IMPORT_EXTERNAL_DE: '/api/v1/import/external-de',
  IMPORT_DEMO: '/api/v1/import/demo',
  EXPLORATORY_RUN: '/api/v1/exploratory/run',
  DESEQ_RUN: '/api/v1/deseq/run',
  HEATMAP_DEG: '/api/v1/heatmap/deg',
  GSEA_COLLECTIONS: '/api/v1/gsea/collections',
  GSEA_RUN: '/api/v1/gsea/run',
  GSEA_MOUNTAIN: '/api/v1/gsea/mountain',
  EXPRESSION_GENES: '/api/v1/expression/genes',
  EXPORT_SOURCE_DATA: '/api/v1/export/source-data',
  EXPORT_MANUSCRIPT_TEXT: '/api/v1/export/manuscript-text',
  EXPORT_SCRIPTS: '/api/v1/export/scripts',
  EXPORT_BATCH_ZIP: '/api/v1/export/batch-zip',
  WORKSPACE_RESTORE: '/api/v1/workspace/restore',
  // Phase 2 Routes (R1 - R4)
  HEALTH_SCORECARD: '/api/v1/health/scorecard',
  DESEQ_DIAGNOSTICS: '/api/v1/deseq/diagnostics',
  GSEA_COLLAPSE: '/api/v1/gsea/collapse',
  ORA_RUN: '/api/v1/ora/run',
  MECHANISMS_ACTIVITY: '/api/v1/mechanisms/activity',
  MECHANISMS_CELLTYPE: '/api/v1/mechanisms/celltype',
  MECHANISMS_COEXPRESSION: '/api/v1/mechanisms/coexpression',
  VALIDATION_SHORTLIST: '/api/v1/validation/shortlist',
  VALIDATION_HOUSEKEEPING: '/api/v1/validation/housekeeping',
  COMPARE_QUADRANT: '/api/v1/compare/quadrant',
  COMPARE_OVERLAP: '/api/v1/compare/overlap',
  EXPORT_SUPPLEMENTARY: '/api/v1/export/supplementary',
  EXPORT_GEO_PACK: '/api/v1/export/geo-pack',
  EXPORT_LAYOUT_SOURCE_DATA: '/api/v1/export/layout-source-data',
  EXPORT_REVIEWER_DEFENSE: '/api/v1/export/reviewer-defense',
  // Phase 3 Routes (Upstream Pipeline, R Bridge & Reproducibility Bundle)
  R_BRIDGE_STATUS: '/api/v1/r-bridge/status',
  IMPORT_PIPELINE_RUN: '/api/v1/import/pipeline-run',
  EXPORT_NEXTFLOW_BUNDLE: '/api/v1/export/nextflow-bundle',
} as const;

export const IPC_CHANNELS = {
  GET_SIDECAR_CONFIG: 'seqanalyst:get-sidecar-config',
  CHECK_SIDECAR_HEALTH: 'seqanalyst:check-sidecar-health',
  OPEN_FILE_DIALOG: 'seqanalyst:open-file-dialog',
  SAVE_FILE_DIALOG: 'seqanalyst:save-file-dialog',
  OPEN_DIRECTORY_DIALOG: 'seqanalyst:open-directory-dialog',
  EXPORT_VECTOR_PDF: 'seqanalyst:export-vector-pdf',
  EXPORT_RASTER_IMAGE: 'seqanalyst:export-raster-image',
  WRITE_TEXT_FILE: 'seqanalyst:write-text-file',
  SAVE_WORKSPACE_FILE: 'seqanalyst:save-workspace-file',
  LOAD_WORKSPACE_FILE: 'seqanalyst:load-workspace-file',
  GET_RECENT_WORKSPACES: 'seqanalyst:get-recent-workspaces',
  GET_APP_VERSION: 'seqanalyst:get-app-version',
  GET_PLATFORM: 'seqanalyst:get-platform',
  // Phase 2 Optional IPC Channels
  OPEN_PATH: 'seqanalyst:open-path',
  COPY_TO_CLIPBOARD: 'seqanalyst:copy-to-clipboard',
  // Phase 3 Upstream Pipeline, Environment Doctor & Reference Manager Channels
  ENV_DOCTOR_CHECK: 'seqanalyst:env-doctor-check',
  WSL2_TRANSLATE_PATH: 'seqanalyst:wsl2-translate-path',
  FASTQ_SCAN_PAIR: 'seqanalyst:fastq-scan-pair',
  FASTQ_COMPUTE_MD5: 'seqanalyst:fastq-compute-md5',
  REF_LIST_BUNDLES: 'seqanalyst:ref-list-bundles',
  REF_DOWNLOAD_BUNDLE: 'seqanalyst:ref-download-bundle',
  REF_BUILD_SALMON_INDEX: 'seqanalyst:ref-build-salmon-index',
  REF_CHECK_TX2GENE_CACHE: 'seqanalyst:ref-check-tx2gene-cache',
  PIPELINE_PLAN_RESOURCES: 'seqanalyst:pipeline-plan-resources',
  PIPELINE_START: 'seqanalyst:pipeline-start',
  PIPELINE_RESUME: 'seqanalyst:pipeline-resume',
  PIPELINE_CANCEL: 'seqanalyst:pipeline-cancel',
  PIPELINE_READ_MULTIQC: 'seqanalyst:pipeline-read-multiqc',
  // Phase 3 Push Event Channels (Main -> Renderer)
  PIPELINE_LOG_EVENT: 'seqanalyst:pipeline-log-event',
  PIPELINE_TELEMETRY_EVENT: 'seqanalyst:pipeline-telemetry-event',
  PIPELINE_STATUS_EVENT: 'seqanalyst:pipeline-status-event',
  REF_PROGRESS_EVENT: 'seqanalyst:ref-progress-event',
} as const;

// ---------------------------------------------------------------------------
// Core Enumerations & Unions
// ---------------------------------------------------------------------------

export type InputSourceType =
  | 'quant_sf'
  | 'salmonflow_merged'
  | 'nfcore_merged'
  | 'counts_matrix'
  | 'idep_deseq2'
  | 'demo';

export type Species = 'human' | 'mouse' | 'rat' | 'zebrafish';

export type QuantMode = 'lengthScaledTPM' | 'scaledTPM' | 'counts';

export type NormMethod = 'vst' | 'deseq2_log2' | 'log2_cpm';

export type DeseqFitMode = 'global' | 'pairwise';

export type DistanceMetric = 'euclidean' | 'correlation' | 'cityblock' | 'cosine';

export type LinkageMethod = 'average' | 'ward' | 'complete' | 'single';

export type HeatmapRankingMethod = 'padj' | 'abs_lfc' | 'pi_score';

export type GseaRankingMetric =
  | 'wald_stat'
  | 'log2fc'
  | 'log2fc_shrunk'
  | 'signed_neg_log10_p';

export type ExpressionUnit = 'vst' | 'normalized_counts' | 'tpm' | 'log2_norm';

export type GeneDirection = 'Up' | 'Down' | 'NS';

export type GseaDirection = 'Activated' | 'Suppressed';

export type InsightSeverity = 'info' | 'success' | 'warning' | 'alert';

export type ContrastConfidence = 'high' | 'medium' | 'low' | 'unavailable';

export type DemoVariant = 'counts' | 'quant_sf' | 'idep_csv';

// ---------------------------------------------------------------------------
// Sidecar & Health
// ---------------------------------------------------------------------------

export interface SessionConfig {
  port: number;
  token: string;
  baseUrl: string;
  pid?: number | null;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  python_version: string;
  packages: Record<string, string>;
  bundled_assets_ok: boolean;
  msigdb_collections: string[];
}

// ---------------------------------------------------------------------------
// Insight Cards
// ---------------------------------------------------------------------------

export interface InsightCard {
  id: string;
  severity: InsightSeverity;
  title: string;
  message: string;
  action_label?: string | null;
  action_target?: string | null;
  action_payload?: Record<string, unknown> | null;
}

// ---------------------------------------------------------------------------
// Ingestion, Metadata, Contrasts & Demo
// ---------------------------------------------------------------------------

export interface SampleMetadataRow {
  sample_id: string;
  condition: string;
  batch?: string | null;
  sex?: 'M' | 'F' | 'Unknown' | null;
  replicate?: string | null;
  excluded: boolean;
  extra_factors: Record<string, string>;
}

export interface ContrastSpec {
  id: string;
  name: string;
  factor: string;
  treatment: string;
  control: string;
}

export interface DetectFileRequest {
  path: string;
}

export interface DetectedFileInfo {
  path: string;
  detected_format: InputSourceType;
  delimiter: string;
  n_rows: number;
  n_cols: number;
  sample_columns: string[];
  has_ensembl_versions: boolean;
  has_par_y: boolean;
  par_y_genes: string[];
  warnings: string[];
}

export interface TximportRequest {
  quant_dirs: Record<string, string>;
  gtf_path: string;
  counts_from_abundance: QuantMode;
  strip_ensembl_version: boolean;
  species: Species;
  sample_metadata?: SampleMetadataRow[] | null;
}

export interface ImportMatrixRequest {
  counts_path: string;
  metadata_path?: string | null;
  format_hint?: InputSourceType | null;
  species: Species;
  strip_ensembl_version: boolean;
}

export interface ImportExternalDERequest {
  de_path: string;
  heatmap_data_path?: string | null;
  treatment_label?: string | null;
  control_label?: string | null;
  species: Species;
  strip_ensembl_version: boolean;
}

export interface LoadDemoRequest {
  variant: DemoVariant;
}

export interface ContrastOrientationCheck {
  verified: boolean;
  is_flipped: boolean;
  pearson_r: number;
  spearman_rho: number;
  n_genes_checked: number;
  confidence: ContrastConfidence;
  detected_treatment?: string | null;
  detected_control?: string | null;
  message: string;
}

export interface DatasetSummary {
  dataset_id: string;
  name: string;
  source_type: InputSourceType;
  species: Species;
  n_genes_raw: number;
  n_genes_after_hygiene: number;
  duplicates_collapsed: number;
  par_y_genes_preserved: string[];
  tx2gene_cache_hit?: boolean | null;
  samples: SampleMetadataRow[];
  conditions: string[];
  batches: string[];
  factor_columns: string[];
  available_contrasts: ContrastSpec[];
  contrast_verification?: ContrastOrientationCheck | null;
  warnings: string[];
  insight_cards: InsightCard[];
  upstream_pipeline?: UpstreamPipelineProvenance | null;
  raw_fastq_paths?: string[];
  fastq_md5s?: Record<string, string>;
  salmon_mapping_stats?: SalmonSampleMappingStat[];
}

// ---------------------------------------------------------------------------
// Exploratory, Normalization & PCA
// ---------------------------------------------------------------------------

export interface ExploratoryRequest {
  dataset_id: string;
  excluded_samples: string[];
  sample_metadata_overrides?: SampleMetadataRow[] | null;
  min_count: number;
  min_samples: number;
  n_top_variable_genes: number;
  norm_method: NormMethod;
  n_pcs: number;
  cluster_distance: DistanceMetric;
  cluster_linkage: LinkageMethod;
}

export interface PCAPoint {
  sample_id: string;
  condition: string;
  batch?: string | null;
  sex?: string | null;
  scores: number[];
  library_size: number;
  detected_genes: number;
}

export interface PCAEllipse {
  group: string;
  center_x: number;
  center_y: number;
  rx: number;
  ry: number;
  angle_deg: number;
  confidence: number;
}

export interface FactorPCAnovaRow {
  factor: string;
  pc: string;
  f_stat: number;
  p_value: number;
  r_squared: number;
}

export interface SampleDistanceHeatmap {
  sample_ids: string[];
  matrix: number[][];
  linkage_matrix: number[][];
  leaf_order: number[];
}

export interface ExploratoryResult {
  dataset_id: string;
  n_genes_before_filter: number;
  n_genes_after_filter: number;
  norm_method: NormMethod;
  size_factors: Record<string, number>;
  pca_points: PCAPoint[];
  variance_explained_ratio: number[];
  ellipses_by_pc_pair: Record<string, PCAEllipse[]>;
  factor_anova: FactorPCAnovaRow[];
  sample_distance_heatmap: SampleDistanceHeatmap;
  insight_cards: InsightCard[];
}

// ---------------------------------------------------------------------------
// Differential Expression (PyDESeq2 Global & Pairwise)
// ---------------------------------------------------------------------------

export interface DeseqRequest {
  dataset_id: string;
  contrast: ContrastSpec;
  fit_mode: DeseqFitMode;
  design_formula: string;
  excluded_samples: string[];
  sample_metadata_overrides?: SampleMetadataRow[] | null;
  min_count: number;
  min_samples: number;
  alpha: number;
  lfc_threshold: number;
  display_lfc_cutoff: number;
  independent_filtering: boolean;
  cooks_filter: boolean;
  compute_shrinkage: boolean;
  flip_contrast: boolean;
  compute_diagnostics?: boolean;
  engine?: DeseqEngine;
  r_runtime?: RRuntimeMode;
  r_docker_image?: string | null;
}

export interface FitModeSummary {
  fit_mode: DeseqFitMode;
  design_formula: string;
  samples_included: string[];
  samples_excluded: string[];
  n_samples_total: number;
  n_treatment: number;
  n_control: number;
  n_genes_tested: number;
  n_genes_filtered_low_count: number;
  n_genes_filtered_independent: number;
  lfc_threshold: number;
  independent_filtering: boolean;
  shrinkage_method: string;
  contrast_orientation_label: string;
}

export interface DeseqGeneRow {
  gene_id: string;
  symbol: string;
  biotype?: string | null;
  description?: string | null;
  baseMean: number;
  log2FoldChange: number;
  log2FoldChange_shrunk?: number | null;
  lfcSE: number;
  stat: number;
  pvalue: number;
  padj: number;
  cooks_max?: number | null;
  dispersion?: number | null;
  pi_score: number;
  direction: GeneDirection;
}

export interface DeseqResult {
  analysis_id: string;
  dataset_id: string;
  contrast: ContrastSpec;
  fit_summary: FitModeSummary;
  alpha: number;
  display_lfc_cutoff: number;
  n_up: number;
  n_down: number;
  n_ns: number;
  rows: DeseqGeneRow[];
  contrast_verification?: ContrastOrientationCheck | null;
  insight_cards: InsightCard[];
  design_guardrails?: DesignGuardrails | null;
  diagnostics?: DeseqDiagnosticsResult | null;
}

// ---------------------------------------------------------------------------
// Clustered DEG Heatmap
// ---------------------------------------------------------------------------

export interface DegHeatmapRequest {
  dataset_id: string;
  analysis_id?: string | null;
  top_n: number;
  rank_by: HeatmapRankingMethod;
  padj_cutoff: number;
  lfc_cutoff: number;
  use_shrunk_lfc: boolean;
  distance: DistanceMetric;
  linkage: LinkageMethod;
  zscore_clip: number;
  custom_genes?: string[] | null;
  excluded_samples: string[];
}

export interface DegHeatmapResult {
  gene_ids: string[];
  symbols: string[];
  sample_ids: string[];
  sample_conditions: string[];
  sample_batches: (string | null)[];
  z_matrix: number[][];
  raw_norm_matrix: number[][];
  row_linkage: number[][];
  col_linkage: number[][];
  row_order: number[];
  col_order: number[];
  vlim: number;
}

// ---------------------------------------------------------------------------
// GSEA (Validated fgsea-equivalent Multilevel Splitting)
// ---------------------------------------------------------------------------

export interface GseaCollection {
  id: string;
  name: string;
  species: Species;
  source: string;
  n_sets: number;
}

export interface GseaRequest {
  dataset_id: string;
  analysis_id: string;
  collection_id: string;
  custom_gmt_path?: string | null;
  ranking_metric: GseaRankingMetric;
  min_size: number;
  max_size: number;
  n_perm: number;
  seed: number;
  padj_cutoff: number;
}

export interface GseaPathwayRow {
  pathway_id: string;
  display_name: string;
  collection_id: string;
  size: number;
  es: number;
  nes: number;
  pval: number;
  padj: number;
  leading_edge_count: number;
  leading_edge_genes: string[];
  direction: GseaDirection;
  neg_log10_padj: number;
}

export interface GseaMountainCurve {
  pathway_id: string;
  display_name: string;
  nes: number;
  es: number;
  pval: number;
  padj: number;
  n_ranked_genes: number;
  curve_x: number[];
  curve_y: number[];
  hit_indices: number[];
  hit_genes: string[];
  leading_edge_indices: number[];
  leading_edge_genes: string[];
  peak_index: number;
  peak_es: number;
  ranked_metric_sampled_x: number[];
  ranked_metric_sampled_y: number[];
}

export interface GseaResult {
  gsea_id: string;
  analysis_id: string;
  collection_id: string;
  ranking_metric: GseaRankingMetric;
  seed: number;
  n_perm: number;
  n_ranked_genes: number;
  n_pathways_tested: number;
  n_significant: number;
  contrast_orientation_label: string;
  pathways: GseaPathwayRow[];
  top_curves: Record<string, GseaMountainCurve>;
  insight_cards: InsightCard[];
}

export interface GseaMountainRequest {
  gsea_id: string;
  pathway_ids: string[];
}

// ---------------------------------------------------------------------------
// Single / Multi-Gene Beeswarm Expression
// ---------------------------------------------------------------------------

export interface GeneExpressionRequest {
  dataset_id: string;
  analysis_id?: string | null;
  genes: string[];
  unit: ExpressionUnit;
  excluded_samples: string[];
}

export interface GeneSampleValue {
  sample_id: string;
  condition: string;
  batch?: string | null;
  value: number;
}

export interface GeneGroupSummary {
  condition: string;
  mean: number;
  sd: number;
  sem: number;
  median: number;
  n: number;
}

export interface GenePairwiseStat {
  group1: string;
  group2: string;
  padj?: number | null;
  pvalue?: number | null;
  log2fc?: number | null;
  label: string;
}

export interface SingleGeneExpression {
  gene_id: string;
  symbol: string;
  unit: ExpressionUnit;
  samples: GeneSampleValue[];
  group_summaries: GeneGroupSummary[];
  pairwise_stats: GenePairwiseStat[];
}

export interface GeneExpressionResult {
  dataset_id: string;
  unit: ExpressionUnit;
  genes: SingleGeneExpression[];
}

// ---------------------------------------------------------------------------
// Publication Chart Configuration, Palettes & Journal Presets
// ---------------------------------------------------------------------------

export type PaletteId = 'npg' | 'ezplot' | 'aaas' | 'cell_nejm' | 'okabe_ito';

export type ColormapId =
  | 'RdYlBu_r'
  | 'RdBu_r'
  | 'Viridis'
  | 'Magma'
  | 'Plasma'
  | 'Cividis';

export type ChartThemeId =
  | 'nature_pubr'
  | 'cell_cowplot'
  | 'science_aaas'
  | 'ggplot2_bw'
  | 'theme_minimal';

export type JournalPresetId =
  | 'nature_1col'
  | 'nature_1_5col'
  | 'nature_2col'
  | 'cell_1col'
  | 'cell_2col'
  | 'science_1col'
  | 'science_2col'
  | 'custom';

export type ColorblindMode = 'normal' | 'deuteranopia' | 'protanopia' | 'grayscale';

export type ChartTypeId =
  | 'pca'
  | 'ma'
  | 'volcano'
  | 'heatmap'
  | 'gsea_dotplot'
  | 'gsea_mountain'
  | 'beeswarm';

export type Phase2ChartTypeId =
  | 'sex_concordance'
  | 'contamination_bar'
  | 'variance_partitioning'
  | 'dispersion_mean'
  | 'cooks_boxplot'
  | 'pvalue_histogram'
  | 'tf_lollipop'
  | 'signaling_activity'
  | 'enrichment_map'
  | 'cnetplot'
  | 'ora_dotplot'
  | 'celltype_heatmap'
  | 'coexpression_trait'
  | 'housekeeping_stability'
  | 'quadrant_scatter'
  | 'upset_venn';

export type Phase3ChartTypeId = 'salmon_mapping_qc';

export type AnyChartTypeId = ChartTypeId | Phase2ChartTypeId | Phase3ChartTypeId;

export type InferredSex = 'M' | 'F' | 'Unknown';

export type OraDirectionFilter = 'Up' | 'Down' | 'All';

export type FunctionalClassTag =
  | 'TF'
  | 'Kinase'
  | 'Secreted'
  | 'SurfaceReceptor'
  | 'MetabolicEnzyme';

export type QuadrantCategory =
  | 'Shared_Up'
  | 'Shared_Down'
  | 'Rescued_Opposite'
  | 'Contrast_A_Only'
  | 'Contrast_B_Only'
  | 'NS';

export type VolcanoLabelMode =
  | 'significant'
  | 'top_n_padj'
  | 'top_n_lfc'
  | 'top_n_pi'
  | 'tf_regulon'
  | 'custom';

export interface ChartStyleConfig {
  theme: ChartThemeId;
  palette: PaletteId;
  colormap: ColormapId;
  journal_preset: JournalPresetId;
  width_mm: number;
  height_mm: number;
  font_family: string;
  axis_title_pt: number;
  tick_label_pt: number;
  axis_line_pt: number;
  colorblind_mode: ColorblindMode;
  show_panel_label: boolean;
  panel_label: string;
  dpi: 300 | 600 | 1200;
  show_gridlines: boolean;
  legend_position: 'right' | 'top' | 'bottom' | 'none';
  custom_title?: string | null;
}

export interface PcaChartOptions {
  pc_x: number;
  pc_y: number;
  show_ellipses: boolean;
  show_labels: boolean;
  show_scree: boolean;
  show_anova: boolean;
  shape_by: 'none' | 'batch' | 'sex';
  point_radius_pt: number;
}

export interface MaChartOptions {
  use_shrunk_lfc: boolean;
  padj_cutoff: number;
  lfc_cutoff: number;
  top_n_labels: number;
  show_labels: boolean;
  custom_labels: string[];
}

export interface VolcanoChartOptions {
  use_shrunk_lfc: boolean;
  padj_cutoff: number;
  lfc_cutoff: number;
  symmetric_x: boolean;
  label_mode: VolcanoLabelMode;
  top_n_labels: number;
  custom_labels: string[];
  show_count_badges: boolean;
  show_leader_lines: boolean;
  highlight_tf_name?: string | null;
  tf_regulon_targets?: TfTargetEdge[] | null;
}

export interface HeatmapChartOptions {
  mode: 'deg' | 'sample_distance';
  top_n: number;
  rank_by: HeatmapRankingMethod;
  distance: DistanceMetric;
  linkage: LinkageMethod;
  vlim: number;
  show_row_dendrogram: boolean;
  show_col_dendrogram: boolean;
  show_gene_names: boolean;
  show_sample_names: boolean;
}

export interface GseaDotplotOptions {
  top_n: number;
  direction_filter: 'Both' | 'Pos' | 'Neg';
  padj_cutoff: number;
  qmax_clip: number;
  wrap_width: number;
  sort_by: 'nes' | 'padj';
  collapse_redundant?: boolean;
  jaccard_threshold?: number;
}

export interface GseaMountainOptions {
  mode: 'single' | 'multi';
  pathway_ids: string[];
  show_leading_edge_labels: boolean;
  max_leading_edge_labels: number;
  show_stats_box: boolean;
}

export interface BeeswarmChartOptions {
  genes: string[];
  unit: ExpressionUnit;
  backdrop: 'bar' | 'violin' | 'none';
  error_bar: 'sem' | 'sd' | 'none';
  show_pvalue_brackets: boolean;
  point_radius_pt: number;
}

export const PALETTES: Record<
  PaletteId,
  {
    name: string;
    categorical: string[];
    up: string;
    down: string;
    ns: string;
    control: string;
    treatment: string;
    zeroLine: string;
  }
> = {
  npg: {
    name: 'NPG (Nature)',
    categorical: [
      '#E64B35',
      '#4DBBD5',
      '#00A087',
      '#3C5488',
      '#F39B7F',
      '#8491B4',
      '#91D1C2',
      '#DC0000',
      '#7E6148',
      '#B09C85',
    ],
    up: '#E64B35',
    down: '#4DBBD5',
    ns: '#C9CCD1',
    control: '#4DBBD5',
    treatment: '#E64B35',
    zeroLine: '#3C5488',
  },
  ezplot: {
    name: 'EZplot Classic',
    categorical: ['#18C7C9', '#F28B82', '#0072B2', '#D55E00', '#009E73', '#CC79A7'],
    up: '#D55E00',
    down: '#0072B2',
    ns: '#C9CCD1',
    control: '#18C7C9',
    treatment: '#F28B82',
    zeroLine: '#1F77D4',
  },
  aaas: {
    name: 'AAAS (Science)',
    categorical: [
      '#3B4992',
      '#EE0000',
      '#008B45',
      '#631879',
      '#008280',
      '#BB0021',
      '#5F559B',
      '#A20056',
      '#808180',
      '#1B1919',
    ],
    up: '#EE0000',
    down: '#3B4992',
    ns: '#C9CCD1',
    control: '#3B4992',
    treatment: '#EE0000',
    zeroLine: '#1B1919',
  },
  cell_nejm: {
    name: 'Cell / NEJM',
    categorical: [
      '#BC3C29',
      '#0072B5',
      '#E18727',
      '#20854E',
      '#7876B1',
      '#6F99AD',
      '#FFDC91',
      '#EE4C97',
    ],
    up: '#BC3C29',
    down: '#0072B5',
    ns: '#C9CCD1',
    control: '#0072B5',
    treatment: '#BC3C29',
    zeroLine: '#6F99AD',
  },
  okabe_ito: {
    name: 'Okabe-Ito (Colorblind-Safe)',
    categorical: [
      '#E69F00',
      '#56B4E9',
      '#009E73',
      '#F0E442',
      '#0072B2',
      '#D55E00',
      '#CC79A7',
      '#000000',
    ],
    up: '#D55E00',
    down: '#0072B2',
    ns: '#C9CCD1',
    control: '#56B4E9',
    treatment: '#D55E00',
    zeroLine: '#000000',
  },
};

export const JOURNAL_PRESETS: Record<
  JournalPresetId,
  { label: string; width_mm: number; height_mm: number; panel_label_case: 'lower' | 'upper'; panel_label_pt: number }
> = {
  nature_1col: { label: 'Nature 1-col (89 mm)', width_mm: 89, height_mm: 72, panel_label_case: 'lower', panel_label_pt: 8 },
  nature_1_5col: { label: 'Nature 1.5-col (120 mm)', width_mm: 120, height_mm: 90, panel_label_case: 'lower', panel_label_pt: 8 },
  nature_2col: { label: 'Nature 2-col (183 mm)', width_mm: 183, height_mm: 120, panel_label_case: 'lower', panel_label_pt: 8 },
  cell_1col: { label: 'Cell 1-col (85 mm)', width_mm: 85, height_mm: 70, panel_label_case: 'upper', panel_label_pt: 10 },
  cell_2col: { label: 'Cell 2-col (174 mm)', width_mm: 174, height_mm: 115, panel_label_case: 'upper', panel_label_pt: 10 },
  science_1col: { label: 'Science 1-col (55 mm)', width_mm: 55, height_mm: 55, panel_label_case: 'upper', panel_label_pt: 10 },
  science_2col: { label: 'Science 2-col (120 mm)', width_mm: 120, height_mm: 90, panel_label_case: 'upper', panel_label_pt: 10 },
  custom: { label: 'Custom (mm)', width_mm: 120, height_mm: 90, panel_label_case: 'lower', panel_label_pt: 8 },
};

// ---------------------------------------------------------------------------
// Paper-Submission Exports & Provenance
// ---------------------------------------------------------------------------

export interface SubmissionExportRequest {
  dataset_id: string;
  analysis_id?: string | null;
  gsea_id?: string | null;
  chart_type?: AnyChartTypeId | null;
  output_dir: string;
  style?: ChartStyleConfig | null;
  custom_genes?: string[] | null;
}

export interface SourceDataResponse {
  xlsx_path: string;
  sheet_names: string[];
  row_counts: Record<string, number>;
}

export interface ManuscriptTextResponse {
  methods_text: string;
  results_text: string;
  figure_legend_text: string;
  citations: string[];
}

export interface CodeExportResponse {
  r_script: string;
  python_script: string;
  r_script_path?: string | null;
  python_script_path?: string | null;
}

export interface ProvenanceManifest {
  schema_version: string;
  app_name: string;
  app_version: string;
  created_at_utc: string;
  dataset_name: string;
  source_type: InputSourceType;
  species: Species;
  n_samples_total: number;
  n_samples_active: number;
  excluded_samples: string[];
  contrast?: ContrastSpec | null;
  contrast_orientation_label?: string | null;
  fit_mode?: DeseqFitMode | null;
  design_formula?: string | null;
  alpha?: number | null;
  lfc_threshold?: number | null;
  display_lfc_cutoff?: number | null;
  gsea_collection?: string | null;
  gsea_ranking_metric?: GseaRankingMetric | null;
  gsea_seed?: number | null;
  gsea_n_perm?: number | null;
  software_versions: Record<string, string>;
  input_checksums_sha256: Record<string, string>;
  cli_invocation?: string | null;
  health_score?: number | null;
  batch_variance_pct?: number | null;
  n_fragile_degs?: number | null;
  tf_activity_method?: string | null;
  upstream_pipeline?: UpstreamPipelineProvenance | null;
  raw_fastq_paths?: string[];
  fastq_md5s?: Record<string, string>;
  salmon_mapping_stats?: SalmonSampleMappingStat[];
}

export interface BatchExportRequest {
  dataset_id: string;
  analysis_id?: string | null;
  gsea_id?: string | null;
  output_zip_path: string;
  chart_svgs?: Record<string, string>;
  export_formats: ('svg' | 'pdf' | 'png')[];
  dpi: 300 | 600 | 1200;
}

export interface BatchExportResult {
  zip_path: string;
  included_files: string[];
  provenance: ProvenanceManifest;
}

// ---------------------------------------------------------------------------
// Workspace (.seqanalyst) Persistence & Electron Preload API
// ---------------------------------------------------------------------------

export interface DeseqParamsState {
  fit_mode: DeseqFitMode;
  design_formula: string;
  alpha: number;
  lfc_threshold: number;
  display_lfc_cutoff: number;
  independent_filtering: boolean;
  cooks_filter: boolean;
  compute_shrinkage: boolean;
  flip_contrast: boolean;
  compute_diagnostics?: boolean;
  engine?: DeseqEngine;
  r_runtime?: RRuntimeMode;
  r_docker_image?: string | null;
}

export interface GseaParamsState {
  collection_id: string;
  ranking_metric: GseaRankingMetric;
  min_size: number;
  max_size: number;
  n_perm: number;
  seed: number;
  padj_cutoff: number;
}

export interface SeqAnalystWorkspaceFile {
  schema_version: string;
  app_version: string;
  saved_at_utc: string;
  project_name: string;
  dataset_summary: DatasetSummary | null;
  sample_metadata: SampleMetadataRow[];
  active_contrast: ContrastSpec | null;
  deseq_params: DeseqParamsState;
  gsea_params: GseaParamsState;
  chart_styles: Partial<Record<ChartTypeId, ChartStyleConfig>>;
  selected_genes: string[];
  selected_pathways: string[];
  cached_exploratory?: ExploratoryResult | null;
  cached_deseq?: DeseqResult | null;
  cached_gsea?: GseaResult | null;
  cached_health_scorecard?: HealthScorecardResult | null;
  cached_mechanisms?: MechanismsActivityResult | null;
  cached_housekeeping?: HousekeepingResult | null;
  cached_shortlist?: ValidationShortlistResult | null;
  phase2_chart_styles?: Partial<Record<Phase2ChartTypeId, ChartStyleConfig>>;
  multi_panel_layouts?: MultiPanelLayoutSpec[];
  upstream_pipeline?: UpstreamPipelineProvenance | null;
  raw_fastq_paths?: string[];
  fastq_md5s?: Record<string, string>;
  salmon_mapping_stats?: SalmonSampleMappingStat[];
  upstream_pipeline_config?: PipelineRunConfig | null;
  phase3_chart_styles?: Partial<Record<Phase3ChartTypeId, ChartStyleConfig>>;
}

export interface WorkspaceRestoreRequest {
  workspace: SeqAnalystWorkspaceFile;
}

export interface RecentWorkspaceEntry {
  path: string;
  name: string;
  saved_at_utc: string;
}

export interface FileDialogFilter {
  name: string;
  extensions: string[];
}

export interface FileDialogOptions {
  title?: string;
  filters?: FileDialogFilter[];
  multiSelect?: boolean;
}

export interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: FileDialogFilter[];
}

export interface ExportFileResult {
  ok: boolean;
  path: string;
  error?: string;
}

export interface PreloadAPI {
  getSidecarConfig(): Promise<SessionConfig>;
  checkSidecarHealth(): Promise<HealthResponse>;
  openFileDialog(options: FileDialogOptions): Promise<string[] | null>;
  saveFileDialog(options: SaveDialogOptions): Promise<string | null>;
  openDirectoryDialog(title?: string): Promise<string | null>;
  exportVectorPdf(
    svgContent: string,
    outputPath: string,
    widthMm: number,
    heightMm: number
  ): Promise<ExportFileResult>;
  exportRasterImage(
    svgContent: string,
    outputPath: string,
    format: 'png' | 'tiff',
    widthMm: number,
    heightMm: number,
    dpi: 300 | 600 | 1200
  ): Promise<ExportFileResult>;
  writeTextFile(outputPath: string, content: string): Promise<ExportFileResult>;
  saveWorkspaceFile(
    outputPath: string,
    workspace: SeqAnalystWorkspaceFile
  ): Promise<ExportFileResult>;
  loadWorkspaceFile(inputPath: string): Promise<SeqAnalystWorkspaceFile>;
  getRecentWorkspaces(): Promise<RecentWorkspaceEntry[]>;
  getAppVersion(): Promise<string>;
  getPlatform(): Promise<NodeJS.Platform>;
  openPath?(targetPath: string): Promise<ExportFileResult>;
  copyToClipboard?(text: string): Promise<{ ok: boolean }>;
  // Phase 3 Upstream Pipeline, Environment Doctor & Reference Manager
  envDoctorCheck(): Promise<EnvironmentDoctorReport>;
  wsl2TranslatePath(
    inputPath: string,
    direction: 'win_to_wsl' | 'wsl_to_win'
  ): Promise<Wsl2PathTranslationResult>;
  fastqScanPair(paths: string[]): Promise<FastqScanResult>;
  fastqComputeMd5(paths: string[]): Promise<FastqMd5Result>;
  refListBundles(): Promise<ReferenceBundleSpec[]>;
  refDownloadBundle(req: ReferenceDownloadRequest): Promise<{
    ok: boolean;
    job_id: string;
    fasta_path?: string;
    gtf_path?: string;
    error?: string;
  }>;
  refBuildSalmonIndex(req: SalmonIndexRequest): Promise<SalmonIndexResult>;
  refCheckTx2GeneCache(req: Tx2GeneCacheCheckRequest): Promise<Tx2GeneCacheStatus>;
  pipelinePlanResources(req: ResourcePlanRequest): Promise<ResourcePlan>;
  pipelineStart(config: PipelineRunConfig): Promise<PipelineRunSummary>;
  pipelineResume(config: PipelineRunConfig): Promise<PipelineRunSummary>;
  pipelineCancel(runId: string): Promise<{ ok: boolean; run_id: string; message?: string }>;
  pipelineReadMultiqc(reportPath: string): Promise<MultiqcReadResult>;
  // Phase 3 Push Event Subscriptions (return unsubscribe function)
  onPipelineLog(cb: (entry: PipelineLogEntry) => void): () => void;
  onPipelineTelemetry(cb: (point: PipelineTelemetryPoint) => void): () => void;
  onPipelineStatus(cb: (evt: PipelineStatusEvent) => void): () => void;
  onRefProgress(cb: (prog: ReferenceDownloadProgress) => void): () => void;
}

declare global {
  interface Window {
    seqanalyst?: PreloadAPI;
  }
}

// ===========================================================================
// PHASE 2 INTERFACES (R1 - R4)
// ===========================================================================

// ---------------------------------------------------------------------------
// R1: Dataset Health Scorecard, Sex Check, Contamination, Variance & LOO
// ---------------------------------------------------------------------------

export interface SexConcordanceRow {
  sample_id: string;
  condition: string;
  declared_sex?: string | null;
  inferred_sex: InferredSex;
  xist_expr: number;
  y_chr_expr: number;
  sex_score: number;
  concordant: boolean;
  swap_flag: boolean;
  flag_reason?: string | null;
}

export interface SexConcordanceSummary {
  evaluated: boolean;
  species_supported: boolean;
  xist_gene_found: boolean;
  y_markers_found: string[];
  n_male_inferred: number;
  n_female_inferred: number;
  n_unknown: number;
  n_mismatches: number;
  sex_imbalance_warning?: string | null;
  rows: SexConcordanceRow[];
}

export interface ContaminationSampleRow {
  sample_id: string;
  condition: string;
  total_counts: number;
  detected_genes: number;
  mt_pct: number;
  rrna_pct: number;
  hemoglobin_pct: number;
  top5_pct: number;
  top5_genes: string[];
  other_pct: number;
  alerts: string[];
}

export interface ContaminationSummary {
  mean_mt_pct: number;
  max_mt_pct: number;
  mean_rrna_pct: number;
  mean_hemoglobin_pct: number;
  mean_top5_pct: number;
  flagged_samples: string[];
  alerts: string[];
  rows: ContaminationSampleRow[];
}

export interface VariancePartitionFactorRow {
  factor: string;
  mean_pct: number;
  median_pct: number;
  q25_pct: number;
  q75_pct: number;
  min_pct: number;
  max_pct: number;
  n_genes_evaluated: number;
}

export interface VariancePartitioningResult {
  factors: VariancePartitionFactorRow[];
  per_factor_gene_pcts: Record<string, number[]>;
  batch_variance_pct: number;
  condition_variance_pct: number;
  residual_variance_pct: number;
  add_batch_recommended: boolean;
  recommendation_message?: string | null;
}

export interface DesignGuardrails {
  design_formula: string;
  design_full_rank: boolean;
  matrix_rank: number;
  n_columns: number;
  confounded_pairs: string[];
  min_group_size: number;
  group_sizes: Record<string, number>;
  low_replicate_warning: boolean;
  warnings: string[];
}

export interface LooFragileGeneRow {
  gene_id: string;
  symbol: string;
  full_log2fc: number;
  full_padj: number;
  cooks_max?: number | null;
  worst_dropped_sample: string;
  loo_min_abs_log2fc: number;
  loo_max_padj: number;
  max_lfc_delta: number;
  fragility_score: number;
  breaks_significance: boolean;
  is_fragile: boolean;
  reason: string;
}

export interface DispersionMeanPoint {
  gene_id: string;
  symbol: string;
  baseMean: number;
  dispersion_raw: number;
  dispersion_fitted: number;
  dispersion_map: number;
}

export interface CooksSampleBox {
  sample_id: string;
  condition: string;
  min: number;
  q25: number;
  median: number;
  q75: number;
  max: number;
  n_outliers: number;
}

export interface PvalueHistogramBin {
  bin_start: number;
  bin_end: number;
  count: number;
}

export interface DeseqDiagnosticsRequest {
  dataset_id: string;
  analysis_id: string;
  top_n_loo: number;
  n_dispersion_points: number;
  n_pval_bins: number;
}

export interface DeseqDiagnosticsResult {
  dataset_id: string;
  analysis_id: string;
  design_guardrails: DesignGuardrails;
  n_genes_evaluated_loo: number;
  n_fragile_degs: number;
  fragile_degs: LooFragileGeneRow[];
  dispersion_points: DispersionMeanPoint[];
  cooks_boxes: CooksSampleBox[];
  cooks_threshold: number;
  pvalue_histogram: PvalueHistogramBin[];
  insight_cards: InsightCard[];
}

export interface HealthScorecardRequest {
  dataset_id: string;
  analysis_id?: string | null;
  excluded_samples: string[];
  sample_metadata_overrides?: SampleMetadataRow[] | null;
  design_formula: string;
  n_top_variable_genes: number;
  include_loo_fragility: boolean;
}

export interface HealthScorecardResult {
  dataset_id: string;
  overall_status: 'pass' | 'warn' | 'fail';
  health_score: number;
  sex_concordance: SexConcordanceSummary;
  contamination: ContaminationSummary;
  variance_partitioning: VariancePartitioningResult;
  design_guardrails: DesignGuardrails;
  de_diagnostics?: DeseqDiagnosticsResult | null;
  insight_cards: InsightCard[];
}

// ---------------------------------------------------------------------------
// R2: GSEA Redundancy Collapse, EnrichmentMap, cnetplot & ORA
// ---------------------------------------------------------------------------

export interface BiologicalTheme {
  theme_id: string;
  theme_name: string;
  representative_pathway_id: string;
  representative_display_name: string;
  nes: number;
  padj: number;
  direction: GseaDirection;
  member_pathway_ids: string[];
  member_display_names: string[];
  n_members: number;
  union_leading_edge_genes: string[];
}

export interface EnrichmentMapNode {
  pathway_id: string;
  display_name: string;
  nes: number;
  padj: number;
  neg_log10_padj: number;
  size: number;
  direction: GseaDirection;
  theme_id: string;
  theme_name: string;
  is_representative: boolean;
  x: number;
  y: number;
}

export interface EnrichmentMapEdge {
  source: string;
  target: string;
  jaccard: number;
  shared_genes: string[];
  n_shared: number;
}

export interface CnetplotNode {
  id: string;
  label: string;
  node_type: 'pathway' | 'gene';
  score: number;
  padj: number;
  degree: number;
  x: number;
  y: number;
}

export interface CnetplotEdge {
  pathway_id: string;
  gene_symbol: string;
  log2fc: number;
}

export interface GseaCollapseRequest {
  gsea_id: string;
  padj_cutoff: number;
  jaccard_threshold: number;
  edge_min_jaccard: number;
  max_pathways: number;
  cnet_top_pathways: number;
  cnet_max_genes: number;
}

export interface GseaCollapseResult {
  gsea_id: string;
  jaccard_threshold: number;
  n_significant_input: number;
  n_themes: number;
  themes: BiologicalTheme[];
  enrichment_map_nodes: EnrichmentMapNode[];
  enrichment_map_edges: EnrichmentMapEdge[];
  cnet_nodes: CnetplotNode[];
  cnet_edges: CnetplotEdge[];
  insight_cards: InsightCard[];
}

export interface OraRequest {
  dataset_id: string;
  analysis_id: string;
  collection_id: string;
  custom_gmt_path?: string | null;
  direction_filter: OraDirectionFilter;
  alpha: number;
  lfc_cutoff: number;
  min_size: number;
  max_size: number;
  padj_cutoff: number;
}

export interface OraPathwayRow {
  pathway_id: string;
  display_name: string;
  collection_id: string;
  direction_filter: OraDirectionFilter;
  overlap_count: number;
  pathway_size: number;
  query_size: number;
  background_size: number;
  gene_ratio: number;
  odds_ratio: number;
  pval: number;
  padj: number;
  neg_log10_padj: number;
  overlap_genes: string[];
}

export interface OraResult {
  ora_id: string;
  analysis_id: string;
  collection_id: string;
  direction_filter: OraDirectionFilter;
  n_query_genes: number;
  n_background_genes: number;
  n_pathways_tested: number;
  n_significant: number;
  pathways: OraPathwayRow[];
  insight_cards: InsightCard[];
}

// ---------------------------------------------------------------------------
// R2: Upstream TF, 14-Pathway Signaling, Cell-Type Composition, Co-Expression
// ---------------------------------------------------------------------------

export interface TfTargetEdge {
  target: string;
  weight: number;
  log2fc?: number | null;
  padj?: number | null;
  stat?: number | null;
}

export interface TfActivityRow {
  tf_name: string;
  score: number;
  pval: number;
  padj: number;
  n_targets: number;
  n_targets_activated: number;
  n_targets_repressed: number;
  direction: 'Activated' | 'Repressed';
  targets: TfTargetEdge[];
}

export interface SignalingActivityRow {
  pathway_name: string;
  score: number;
  pval: number;
  padj: number;
  n_targets: number;
  direction: 'Activated' | 'Repressed';
  top_contributing_genes: TfTargetEdge[];
}

export interface MechanismsActivityRequest {
  dataset_id: string;
  analysis_id: string;
  ranking_metric: 'wald_stat' | 'log2fc' | 'log2fc_shrunk';
  min_targets: number;
  top_n_tfs: number;
}

export interface MechanismsActivityResult {
  dataset_id: string;
  analysis_id: string;
  species: Species;
  method: string;
  tf_activities: TfActivityRow[];
  signaling_activities: SignalingActivityRow[];
  insight_cards: InsightCard[];
}

export interface CellTypeShiftRow {
  cell_type: string;
  category: string;
  n_markers_matched: number;
  treatment_mean_score: number;
  control_mean_score: number;
  diff_score: number;
  t_stat: number;
  pval: number;
  padj: number;
  direction: 'Enriched' | 'Depleted' | 'Unchanged';
  matched_markers: string[];
}

export interface CellTypeRequest {
  dataset_id: string;
  contrast?: ContrastSpec | null;
  excluded_samples: string[];
  custom_signature_path?: string | null;
  method: 'zscore' | 'ssgsea' | 'nnls';
}

export interface CellTypeResult {
  dataset_id: string;
  method: string;
  species: Species;
  sample_ids: string[];
  sample_conditions: string[];
  cell_types: string[];
  score_matrix: number[][];
  shifts: CellTypeShiftRow[];
  nnls_fractions?: Record<string, Record<string, number>> | null;
  insight_cards: InsightCard[];
}

export interface CoexpressionModule {
  module_id: string;
  module_name: string;
  color_hex: string;
  n_genes: number;
  hub_genes: string[];
  genes: string[];
  top_enriched_term?: string | null;
}

export interface ModuleTraitCorrelationRow {
  module_id: string;
  module_name: string;
  trait: string;
  correlation: number;
  pvalue: number;
  padj: number;
}

export interface CoexpressionRequest {
  dataset_id: string;
  excluded_samples: string[];
  n_top_genes: number;
  soft_power: number;
  min_module_size: number;
  max_modules: number;
}

export interface CoexpressionResult {
  dataset_id: string;
  n_genes_clustered: number;
  soft_power: number;
  modules: CoexpressionModule[];
  traits: string[];
  module_trait_rows: ModuleTraitCorrelationRow[];
  eigengene_sample_ids: string[];
  eigengene_matrix: number[][];
  insight_cards: InsightCard[];
}

// ---------------------------------------------------------------------------
// R2: Wet-Lab Validation Shortlist & RT-qPCR Housekeeping Stability Checker
// ---------------------------------------------------------------------------

export interface ValidationCandidateRow {
  rank: number;
  gene_id: string;
  symbol: string;
  direction: 'Up' | 'Down';
  log2FoldChange: number;
  padj: number;
  baseMean: number;
  mean_tpm?: number | null;
  within_group_cv_pct: number;
  cooks_max?: number | null;
  is_fragile: boolean;
  consistency_score: number;
  expressibility_score: number;
  centrality_score: number;
  composite_score: number;
  functional_classes: string[];
  supporting_pathways_or_tfs: string[];
  rationale: string;
}

export interface ValidationShortlistRequest {
  dataset_id: string;
  analysis_id: string;
  gsea_id?: string | null;
  top_n: number;
  min_base_mean: number;
  min_tpm: number;
  alpha: number;
  lfc_cutoff: number;
  functional_filter: string[];
  exclude_fragile: boolean;
}

export interface ValidationShortlistResult {
  dataset_id: string;
  analysis_id: string;
  n_candidates_evaluated: number;
  candidates: ValidationCandidateRow[];
  insight_cards: InsightCard[];
}

export interface HousekeepingGeneRow {
  gene_id: string;
  symbol: string;
  found_in_dataset: boolean;
  mean_expression: number;
  overall_cv_pct: number;
  within_group_cv_pct: number;
  abs_log2fc: number;
  log2fc: number;
  padj: number;
  stability_score: number;
  rank: number;
  is_stable: boolean;
  status: 'Recommended' | 'Acceptable' | 'Unstable';
  warning_message?: string | null;
}

export interface HousekeepingRequest {
  dataset_id: string;
  analysis_id?: string | null;
  custom_candidates: string[];
  cv_warning_threshold_pct: number;
  lfc_warning_threshold: number;
  padj_warning_threshold: number;
}

export interface HousekeepingResult {
  dataset_id: string;
  species: Species;
  recommended_controls: string[];
  unstable_controls: string[];
  rows: HousekeepingGeneRow[];
  insight_cards: InsightCard[];
}

// ---------------------------------------------------------------------------
// R3: Multi-Contrast 4-Quadrant, Venn/UpSet, Phase 2 Chart Options & Multi-Panel Layouts
// ---------------------------------------------------------------------------

export interface QuadrantGenePoint {
  gene_id: string;
  symbol: string;
  lfc_a: number;
  lfc_b: number;
  padj_a: number;
  padj_b: number;
  category: QuadrantCategory;
  is_rescued: boolean;
  is_concordant: boolean;
}

export interface QuadrantCompareRequest {
  dataset_id: string;
  analysis_id_a: string;
  analysis_id_b: string;
  alpha: number;
  lfc_cutoff: number;
  use_shrunk_lfc: boolean;
  top_n_labels: number;
}

export interface QuadrantCompareResult {
  dataset_id: string;
  analysis_id_a: string;
  analysis_id_b: string;
  contrast_a_label: string;
  contrast_b_label: string;
  n_shared_genes: number;
  pearson_r: number;
  pearson_p: number;
  spearman_rho: number;
  counts_by_category: Record<string, number>;
  points: QuadrantGenePoint[];
  suggested_labels: string[];
  insight_cards: InsightCard[];
}

export interface OverlapIntersectionBucket {
  bucket_id: string;
  contrast_names: string[];
  binary_mask: number[];
  count: number;
  genes: string[];
}

export interface ContrastOverlapRequest {
  dataset_id: string;
  analysis_ids: string[];
  direction_filter: OraDirectionFilter;
  alpha: number;
  lfc_cutoff: number;
}

export interface ContrastOverlapResult {
  dataset_id: string;
  contrast_labels: string[];
  direction_filter: OraDirectionFilter;
  set_sizes: Record<string, number>;
  total_unique_degs: number;
  buckets: OverlapIntersectionBucket[];
  insight_cards: InsightCard[];
}

export interface QuadrantChartOptions {
  alpha: number;
  lfc_cutoff: number;
  top_n_labels: number;
  show_regression_line: boolean;
  show_quadrant_counts: boolean;
  highlight_rescued: boolean;
}

export interface TfLollipopOptions {
  top_n: number;
  padj_cutoff: number;
  show_target_counts: boolean;
}

export interface EnrichmentMapOptions {
  edge_min_jaccard: number;
  show_theme_hulls: boolean;
  show_labels: boolean;
  max_nodes: number;
}

export interface CnetplotOptions {
  top_pathways: number;
  max_genes: number;
  show_gene_labels: boolean;
}

export interface OraDotplotOptions {
  top_n: number;
  direction_filter: OraDirectionFilter;
  padj_cutoff: number;
  plot_mode: 'dot' | 'bar';
}

export interface HousekeepingChartOptions {
  cv_threshold_pct: number;
  lfc_threshold: number;
  show_labels: boolean;
}

export interface OverlapChartOptions {
  mode: 'auto' | 'venn' | 'upset';
  max_intersections: number;
}

export interface MultiPanelPanelSlot {
  slot_id: string;
  panel_tag: string;
  chart_type: AnyChartTypeId;
  title_override?: string | null;
  x_mm: number;
  y_mm: number;
  width_mm: number;
  height_mm: number;
  style_override?: Partial<ChartStyleConfig> | null;
}

export interface MultiPanelLayoutSpec {
  layout_id: string;
  name: string;
  journal_preset: JournalPresetId;
  canvas_width_mm: number;
  canvas_height_mm: number;
  palette: PaletteId;
  theme: ChartThemeId;
  colorblind_mode: ColorblindMode;
  dpi: 300 | 600 | 1200;
  panel_tag_style: 'lower_bold' | 'upper_bold';
  panels: MultiPanelPanelSlot[];
}

// ---------------------------------------------------------------------------
// R4: Supplementary Workbook, GEO Prep Pack, Layout Source Data, Reviewer #2 & CLI
// ---------------------------------------------------------------------------

export interface SupplementaryExportRequest {
  dataset_id: string;
  analysis_ids: string[];
  gsea_id?: string | null;
  output_path: string;
  include_health_qc: boolean;
  include_mechanisms: boolean;
  include_validation: boolean;
}

export interface SupplementaryExportResult {
  xlsx_path: string;
  sheet_names: string[];
  row_counts: Record<string, number>;
}

export interface GeoPackExportRequest {
  dataset_id: string;
  output_dir: string;
  series_title?: string | null;
  organism?: string | null;
  raw_fastq_paths: string[];
}

export interface GeoPackExportResult {
  output_dir: string;
  processed_counts_path: string;
  processed_tpm_path?: string | null;
  md5_table_path: string;
  metadata_xlsx_path: string;
  included_files: string[];
}

export interface LayoutSourceDataRequest {
  dataset_id: string;
  analysis_id?: string | null;
  gsea_id?: string | null;
  output_path: string;
  layout: MultiPanelLayoutSpec;
  analysis_id_b?: string | null;
  custom_genes: string[];
}

export interface ReviewerDefensePoint {
  topic: string;
  reviewer_concern: string;
  response_text: string;
  evidence_metrics: Record<string, string>;
  status: 'strong' | 'caution' | 'action_needed';
}

export interface ReviewerDefenseRequest {
  dataset_id: string;
  analysis_id?: string | null;
  gsea_id?: string | null;
  repository_accession?: string | null;
}

export interface ReviewerDefenseResponse {
  dataset_id: string;
  defense_points: ReviewerDefensePoint[];
  data_availability_text: string;
  code_availability_text: string;
  combined_markdown: string;
}

export interface BatchCliConfig {
  counts_path?: string | null;
  de_path?: string | null;
  design_path?: string | null;
  species: Species;
  design_formula: string;
  fit_mode: DeseqFitMode;
  contrast_treatment?: string | null;
  contrast_control?: string | null;
  alpha: number;
  lfc_cutoff: number;
  collections: string[];
  rank_by: 'stat' | 'lfc' | 'wald_stat' | 'log2fc';
  formats: ('svg' | 'pdf' | 'png')[];
  dpi: 300 | 600 | 1200;
  width_mm: number;
  height_mm: number;
  seed: number;
  output_dir: string;
}

export interface BatchCliReport {
  output_dir: string;
  generated_files: string[];
  supplementary_xlsx_path?: string | null;
  provenance_path: string;
  provenance: ProvenanceManifest;
  n_contrasts_run: number;
  n_gsea_collections_run: number;
}

// ===========================================================================
// PHASE 3 INTERFACES (Upstream Nextflow DSL2 / nf-core, Env Doctor, R Bridge)
// ===========================================================================

export type PipelineMode = 'salmonflow_dsl2' | 'nfcore_rnaseq';

export type ContainerProfile =
  | 'docker'
  | 'podman'
  | 'singularity'
  | 'apptainer'
  | 'conda'
  | 'direct_docker';

export type Strandedness = 'auto' | 'forward' | 'reverse' | 'unstranded';

export type SalmonLibType = 'A' | 'ISR' | 'ISF' | 'IU' | 'SR' | 'SF' | 'U';

export type DeseqEngine = 'pydeseq2' | 'bioconductor_r';

export type RRuntimeMode = 'auto' | 'local' | 'docker';

export interface SalmonParams {
  alignmentMode: 'selective' | 'sketch';
  kmerSize: number;
  gcBias: boolean;
  seqBias: boolean;
  libType: SalmonLibType;
  numBootstraps: number;
  minScoreFraction: number;
  ramLimitGb?: number | null;
  decoyAware: boolean;
  gencodeHeaders: boolean;
  deterministicRad: boolean;
}

export interface NfCoreParams {
  release: string;
  aligner: 'star_salmon' | 'salmon';
  pseudoAligner: 'salmon';
  skipAlignment: boolean;
  extraSalmonArgs: string;
}

export interface SamplesheetRow {
  sample: string;
  fastq_1: string;
  fastq_2: string;
  strandedness: Strandedness;
  condition?: string | null;
  batch?: string | null;
  sex?: InferredSex | null;
  md5_1?: string | null;
  md5_2?: string | null;
}

export interface ToolProbeStatus {
  name: string;
  available: boolean;
  ready: boolean;
  version?: string | null;
  path?: string | null;
  details?: string | null;
  guidance?: string | null;
}

export interface Wsl2ProbeStatus {
  applicable: boolean;
  available: boolean;
  distros: string[];
  defaultDistro?: string | null;
  nextflowInWsl: boolean;
  nextflowVersion?: string | null;
  details?: string | null;
}

export interface EnvironmentDoctorReport {
  platform: string;
  checkedAtUtc: string;
  cpuCount: number;
  totalRamMb: number;
  docker: ToolProbeStatus;
  podman: ToolProbeStatus;
  singularity: ToolProbeStatus;
  apptainer: ToolProbeStatus;
  conda: ToolProbeStatus;
  mamba: ToolProbeStatus;
  nextflow: ToolProbeStatus;
  java: ToolProbeStatus;
  r_bioconductor: ToolProbeStatus;
  wsl2: Wsl2ProbeStatus;
  seqanalystImageAvailable: boolean;
  directDockerAvailable: boolean;
  recommendedProfile: ContainerProfile | null;
  availableProfiles: ContainerProfile[];
  rPackages: Record<string, boolean>;
  warnings: string[];
}

export interface Wsl2PathTranslationResult {
  inputPath: string;
  translatedPath: string;
  direction: 'win_to_wsl' | 'wsl_to_win';
  valid: boolean;
  error?: string | null;
}

export interface FastqPairRow {
  sample_id: string;
  fastq_1: string;
  fastq_2: string;
  read_type: 'PE' | 'SE';
  lane?: string | null;
  condition: string;
  batch?: string | null;
  sex?: InferredSex | null;
  strandedness: Strandedness;
  size_bytes_1?: number | null;
  size_bytes_2?: number | null;
  md5_1?: string | null;
  md5_2?: string | null;
  warnings: string[];
}

export interface FastqScanResult {
  rows: FastqPairRow[];
  orphans: string[];
  unrecognized_files: string[];
  warnings: string[];
  detected_read_type: 'PE' | 'SE' | 'MIXED' | 'EMPTY';
  valid: boolean;
}

export interface FastqMd5Result {
  checksums: Record<string, string>;
  missing_paths: string[];
  computed_at_utc: string;
}

export interface ResourcePlanRequest {
  cpuBudget: number;
  ramBudgetMb: number;
  nFiles: number;
  ramLimitGb?: number | null;
}

export interface ResourcePlan {
  cpuBudget: number;
  ramBudgetMb: number;
  nFiles: number;
  fastqcThreads: number;
  fastqcMemoryMb: number;
  fastpThreads: number;
  salmonThreads: number;
  overlapFastqcWithSalmon: boolean;
  notes: string[];
}

export interface ReferenceBundleSpec {
  id: string;
  name: string;
  species: 'human' | 'mouse';
  assembly: string;
  source: 'gencode' | 'ensembl';
  release: string;
  fasta_url: string;
  gtf_url: string;
  checksum_url: string;
  fasta_filename: string;
  gtf_filename: string;
  expected_fasta_md5?: string | null;
  expected_gtf_md5?: string | null;
  gencode_headers: boolean;
  approx_size_mb: number;
}

export interface ReferenceDownloadRequest {
  bundle_id: string;
  dest_dir: string;
  verify_checksum: boolean;
}

export interface ReferenceDownloadProgress {
  job_id: string;
  bundle_id?: string | null;
  stage:
    | 'downloading_fasta'
    | 'downloading_gtf'
    | 'verifying_checksum'
    | 'building_index'
    | 'done'
    | 'error';
  file_name?: string | null;
  bytes_downloaded: number;
  total_bytes?: number | null;
  percent: number;
  speed_mb_s?: number | null;
  eta_seconds?: number | null;
  message: string;
  fasta_path?: string | null;
  gtf_path?: string | null;
  index_dir?: string | null;
  error?: string | null;
}

export interface Tx2GeneCacheCheckRequest {
  gtf_path: string;
  cache_dir?: string | null;
}

export interface Tx2GeneCacheStatus {
  gtf_path: string;
  gtf_exists: boolean;
  gtf_size_bytes: number;
  gtf_mtime_ns: number;
  cache_hit: boolean;
  cache_path?: string | null;
  n_transcripts?: number | null;
  n_genes?: number | null;
  gencode_headers_detected?: boolean | null;
  message: string;
}

export interface SalmonIndexRequest {
  fasta_path: string;
  output_index_dir: string;
  decoy_fasta_path?: string | null;
  decoys_txt_path?: string | null;
  kmer_size: number;
  gencode_headers: boolean;
  threads: number;
  ram_limit_gb?: number | null;
  profile: ContainerProfile;
  docker_image?: string | null;
}

export interface SalmonIndexResult {
  ok: boolean;
  index_dir: string;
  kmer_size: number;
  decoy_aware: boolean;
  gencode_headers: boolean;
  elapsed_seconds: number;
  files_present: string[];
  error?: string | null;
}

export interface PipelineStageStatus {
  sample_id: string;
  stage:
    | 'queued'
    | 'fastqc'
    | 'fastp'
    | 'salmon_index'
    | 'salmon_quant'
    | 'tximport'
    | 'multiqc'
    | 'done'
    | 'failed'
    | 'cached';
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cached';
  progress_pct?: number | null;
  message?: string | null;
}

export interface PipelineTelemetryPoint {
  run_id: string;
  timestamp_utc: string;
  stage: string;
  active_sample?: string | null;
  cpu_pct: number;
  ram_used_mb: number;
  ram_limit_mb: number;
  completed_samples: number;
  total_samples: number;
  stage_statuses: PipelineStageStatus[];
}

export interface PipelineLogEntry {
  run_id: string;
  timestamp_utc: string;
  stream: 'stdout' | 'stderr' | 'system';
  stage?: string | null;
  line: string;
}

export interface ExecutionTraceEntry {
  task_id: string;
  hash: string;
  native_id?: string | null;
  name: string;
  status: string;
  exit?: string | null;
  submit?: string | null;
  duration?: string | null;
  realtime?: string | null;
  duration_seconds?: number | null;
  realtime_seconds?: number | null;
  pct_cpu?: number | null;
  peak_rss?: string | null;
  peak_rss_mb?: number | null;
  peak_vmem?: string | null;
  peak_vmem_mb?: number | null;
}

export interface SalmonSampleMappingStat {
  sample_id: string;
  condition?: string | null;
  num_processed: number;
  num_mapped: number;
  percent_mapped: number;
  num_decoy_fragments?: number | null;
  percent_trimmed?: number | null;
  raw_reads?: number | null;
  trimmed_reads?: number | null;
  library_type?: string | null;
  salmon_version?: string | null;
  gc_bias?: boolean | null;
  seq_bias?: boolean | null;
}

export interface PipelineRunConfig {
  run_id: string;
  project_name: string;
  mode: PipelineMode;
  profile: ContainerProfile;
  species: 'human' | 'mouse';
  samples: FastqPairRow[];
  fasta_path?: string | null;
  gtf_path?: string | null;
  salmon_index_dir?: string | null;
  decoys_path?: string | null;
  outdir: string;
  work_dir?: string | null;
  salmon: SalmonParams;
  nfcore: NfCoreParams;
  cpu_budget: number;
  ram_budget_mb: number;
  resume: boolean;
  dry_run: boolean;
  docker_image?: string | null;
  use_wsl2?: boolean;
  wsl2_distro?: string | null;
}

export interface PipelineRunSummary {
  run_id: string;
  mode: PipelineMode;
  profile: ContainerProfile;
  status: 'idle' | 'running' | 'completed' | 'failed' | 'cancelled';
  started_at_utc?: string | null;
  finished_at_utc?: string | null;
  outdir: string;
  samplesheet_path?: string | null;
  params_json_path?: string | null;
  nextflow_config_path?: string | null;
  multiqc_report_path?: string | null;
  execution_trace_path?: string | null;
  cpu_usage_csv_path?: string | null;
  run_summary_log_path?: string | null;
  merged_counts_path?: string | null;
  merged_tpm_path?: string | null;
  quant_dirs: Record<string, string>;
  stage_statuses: PipelineStageStatus[];
  trace_entries: ExecutionTraceEntry[];
  mapping_stats: SalmonSampleMappingStat[];
  resource_plan?: ResourcePlan | null;
  launch_command?: string | null;
  exit_code?: number | null;
  error?: string | null;
}

export interface PipelineStatusEvent {
  run_id: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  summary?: PipelineRunSummary | null;
  error?: string | null;
}

export interface MultiqcReadResult {
  found: boolean;
  path?: string | null;
  html?: string | null;
  size_bytes?: number | null;
  error?: string | null;
}

export interface RBridgeStatusResponse {
  available: boolean;
  mode: 'none' | 'local_r' | 'docker_r';
  r_version?: string | null;
  packages: Record<string, boolean>;
  docker_image?: string | null;
  message: string;
}

export interface PipelineRunImportRequest {
  output_dir: string;
  mode?: PipelineMode | null;
  gtf_path?: string | null;
  species: Species;
  counts_from_abundance: QuantMode;
  strip_ensembl_version: boolean;
  sample_metadata?: SampleMetadataRow[] | null;
  raw_fastq_paths: string[];
  fastq_md5s: Record<string, string>;
  pipeline_config?: PipelineRunConfig | null;
}

export interface NextflowBundleExportRequest {
  dataset_id: string;
  output_dir?: string | null;
  mode: PipelineMode;
  profile: ContainerProfile;
  pipeline_config?: PipelineRunConfig | null;
}

export interface NextflowBundleExportResponse {
  samplesheet_csv: string;
  params_json: string;
  nextflow_config: string;
  launch_command: string;
  written_files: string[];
}

export interface UpstreamPipelineProvenance {
  mode: PipelineMode | 'direct_docker';
  profile: ContainerProfile;
  tool_versions: Record<string, string>;
  salmon_params?: SalmonParams | null;
  nfcore_params?: NfCoreParams | null;
  reference_fasta?: string | null;
  reference_gtf?: string | null;
  salmon_index?: string | null;
  mapping_stats: SalmonSampleMappingStat[];
  fastq_md5s: Record<string, string>;
  multiqc_report_path?: string | null;
  execution_trace_path?: string | null;
  launch_command?: string | null;
  r_bridge_used: boolean;
  r_bridge_mode?: 'none' | 'local_r' | 'docker_r' | null;
}

export interface SalmonMappingChartOptions {
  warning_threshold_pct: number;
  low_threshold_pct: number;
  show_read_counts: boolean;
  sort_by: 'sample' | 'percent_mapped';
}
