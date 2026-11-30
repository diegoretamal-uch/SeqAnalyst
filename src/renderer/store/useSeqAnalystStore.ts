import { create } from 'zustand';
import {
  BeeswarmChartOptions,
  CellTypeResult,
  ChartStyleConfig,
  ChartTypeId,
  CnetplotOptions,
  CoexpressionResult,
  ContrastOverlapResult,
  ContrastSpec,
  DatasetSummary,
  DegHeatmapResult,
  DemoVariant,
  DeseqDiagnosticsResult,
  DeseqGeneRow,
  DeseqParamsState,
  DeseqResult,
  EnrichmentMapOptions,
  EnvironmentDoctorReport,
  ExploratoryResult,
  FastqMd5Result,
  FastqPairRow,
  FastqScanResult,
  GeneDirection,
  GeneExpressionResult,
  GseaCollapseResult,
  GseaCollection,
  GseaDotplotOptions,
  GseaMountainCurve,
  GseaMountainOptions,
  GseaParamsState,
  GseaResult,
  HealthResponse,
  HealthScorecardResult,
  HeatmapChartOptions,
  HousekeepingChartOptions,
  HousekeepingResult,
  ImportExternalDERequest,
  ImportMatrixRequest,
  InsightCard,
  JOURNAL_PRESETS,
  JournalPresetId,
  MaChartOptions,
  MechanismsActivityResult,
  MultiPanelLayoutSpec,
  MultiPanelPanelSlot,
  MultiqcReadResult,
  NfCoreParams,
  OraDotplotOptions,
  OraDirectionFilter,
  OraResult,
  OverlapChartOptions,
  PcaChartOptions,
  Phase2ChartTypeId,
  Phase3ChartTypeId,
  PipelineLogEntry,
  PipelineMode,
  PipelineRunConfig,
  PipelineRunSummary,
  PipelineStageStatus,
  PipelineTelemetryPoint,
  QuadrantChartOptions,
  QuadrantCompareResult,
  RBridgeStatusResponse,
  RecentWorkspaceEntry,
  ReferenceBundleSpec,
  ReferenceDownloadProgress,
  ReferenceDownloadRequest,
  ResourcePlan,
  ResourcePlanRequest,
  ReviewerDefenseResponse,
  RRuntimeMode,
  SalmonIndexRequest,
  SalmonIndexResult,
  SalmonMappingChartOptions,
  SalmonParams,
  SalmonSampleMappingStat,
  SampleMetadataRow,
  SeqAnalystWorkspaceFile,
  Species,
  TfLollipopOptions,
  Tx2GeneCacheCheckRequest,
  Tx2GeneCacheStatus,
  TximportRequest,
  UpstreamPipelineProvenance,
  ValidationShortlistRequest,
  ValidationShortlistResult,
  VolcanoChartOptions,
} from '@shared/types';
import { sidecarApi } from './apiClient';
import {
  createDefaultChartStyles,
  createDefaultMultiPanelLayouts,
  createDefaultPhase2ChartStyles,
  createDefaultPhase3ChartStyles,
  createDefaultPipelineConfig,
  createPresetMultiPanelLayout,
  DEFAULT_BEESWARM_OPTIONS,
  DEFAULT_CNETPLOT_OPTIONS,
  DEFAULT_DESEQ_PARAMS,
  DEFAULT_ENRICHMENT_MAP_OPTIONS,
  DEFAULT_EXPLORATORY_PARAMS,
  DEFAULT_GSEA_DOTPLOT_OPTIONS,
  DEFAULT_GSEA_MOUNTAIN_OPTIONS,
  DEFAULT_GSEA_PARAMS,
  DEFAULT_HEATMAP_OPTIONS,
  DEFAULT_HOUSEKEEPING_OPTIONS,
  DEFAULT_MA_OPTIONS,
  DEFAULT_ORA_DOTPLOT_OPTIONS,
  DEFAULT_OVERLAP_OPTIONS,
  DEFAULT_PCA_OPTIONS,
  DEFAULT_QUADRANT_OPTIONS,
  DEFAULT_SALMON_MAPPING_OPTIONS,
  DEFAULT_TF_LOLLIPOP_OPTIONS,
  DEFAULT_VOLCANO_OPTIONS,
  ExploratoryParamsState,
} from './defaults';
import {
  buildWorkspaceSnapshot,
  deserializeWorkspaceFromZipBytes,
  serializeWorkspaceToZipBytes,
} from './workspaceSerializer';

export type WorkspaceSectionId =
  | 'welcome'
  | 'upstream_pipeline'
  | 'samples'
  | 'counts_pca'
  | 'health_scorecard'
  | 'differential'
  | 'gsea'
  | 'mechanisms'
  | 'multi_contrast'
  | 'validation'
  | 'figure_studio'
  | 'layout_studio'
  | 'publish';

export type ChromeTheme = 'light' | 'dark';
export type ChartPreviewZoomMode = 'fit' | 'print' | '175';

export interface StaleFlags {
  exploratory: boolean;
  deseq: boolean;
  heatmap: boolean;
  gsea: boolean;
  beeswarm: boolean;
}

export interface SeqAnalystState {
  // Shell & Chrome
  activeSection: WorkspaceSectionId;
  chromeTheme: ChromeTheme;
  contrastFooterCollapsed: boolean;
  chartPreviewZoom: ChartPreviewZoomMode;
  chartFocusMode: boolean;
  insightsExpanded: boolean;
  busyTask: string | null;
  errorBanner: string | null;
  toastMessage: string | null;
  sidecarHealth: HealthResponse | null;
  recentWorkspaces: RecentWorkspaceEntry[];
  currentWorkspacePath: string | null;
  projectName: string;

  // Core Data & Design
  datasetSummary: DatasetSummary | null;
  sampleMetadata: SampleMetadataRow[];
  activeContrast: ContrastSpec | null;
  exploratoryParams: ExploratoryParamsState;
  deseqParams: DeseqParamsState;
  gseaParams: GseaParamsState;
  customGmtPath: string | null;

  // Results & Live-Link Staleness
  exploratoryResult: ExploratoryResult | null;
  deseqResult: DeseqResult | null;
  degHeatmapResult: DegHeatmapResult | null;
  gseaResult: GseaResult | null;
  gseaCollections: GseaCollection[];
  gseaMountainCurves: Record<string, GseaMountainCurve>;
  beeswarmExpression: GeneExpressionResult | null;
  staleFlags: StaleFlags;

  // Interactive Views & Figure Studio
  activeDeChartTab: 'volcano' | 'ma' | 'heatmap';
  activeHealthTab: 'overview' | 'sex' | 'contamination' | 'variance' | 'diagnostics' | 'upstream_qc';
  activeDiagChartTab: 'dispersion' | 'cooks' | 'pval';
  activePathwaysTab: 'gsea' | 'enrichment_map' | 'cnetplot' | 'ora';
  activeGseaTab: 'dotplot' | 'mountain';
  activeMechanismsTab: 'tf' | 'signaling' | 'celltype' | 'coexpression';
  activeMultiContrastTab: 'quadrant' | 'overlap';
  activeValidationTab: 'shortlist' | 'housekeeping';
  selectedGenes: string[];
  beeswarmDrawerOpen: boolean;
  selectedPathways: string[];
  activeStudioChart: ChartTypeId | Phase3ChartTypeId;
  chartStyles: Record<ChartTypeId, ChartStyleConfig>;
  pcaOptions: PcaChartOptions;
  maOptions: MaChartOptions;
  volcanoOptions: VolcanoChartOptions;
  heatmapOptions: HeatmapChartOptions;
  gseaDotplotOptions: GseaDotplotOptions;
  gseaMountainOptions: GseaMountainOptions;
  beeswarmOptions: BeeswarmChartOptions;

  // Phase 2 State Slices (R1 - R4)
  healthScorecard: HealthScorecardResult | null;
  deseqDiagnostics: DeseqDiagnosticsResult | null;
  gseaCollapse: GseaCollapseResult | null;
  gseaCollapseMode: boolean;
  oraResult: OraResult | null;
  mechanismsActivity: MechanismsActivityResult | null;
  cellTypeResult: CellTypeResult | null;
  coexpressionResult: CoexpressionResult | null;
  validationShortlist: ValidationShortlistResult | null;
  housekeepingResult: HousekeepingResult | null;
  quadrantResult: QuadrantCompareResult | null;
  overlapResult: ContrastOverlapResult | null;
  reviewerDefense: ReviewerDefenseResponse | null;
  activeTfRegulonHighlight: string | null;
  contrastAnalyses: Record<string, DeseqResult>;
  phase2ChartStyles: Record<Phase2ChartTypeId, ChartStyleConfig>;
  multiPanelLayouts: MultiPanelLayoutSpec[];
  activeLayoutId: string;
  quadrantOptions: QuadrantChartOptions;
  tfLollipopOptions: TfLollipopOptions;
  enrichmentMapOptions: EnrichmentMapOptions;
  cnetplotOptions: CnetplotOptions;
  oraDotplotOptions: OraDotplotOptions;
  housekeepingOptions: HousekeepingChartOptions;
  overlapOptions: OverlapChartOptions;

  // Phase 3 State Slices (Upstream Pipeline, Env Doctor, Ref Manager, R Bridge)
  envDoctorReport: EnvironmentDoctorReport | null;
  envDoctorLoading: boolean;
  fastqScanResult: FastqScanResult | null;
  fastqRows: FastqPairRow[];
  fastqMd5Result: FastqMd5Result | null;
  rawFastqPaths: string[];
  fastqMd5s: Record<string, string>;
  referenceBundles: ReferenceBundleSpec[];
  refDownloadProgress: ReferenceDownloadProgress | null;
  tx2geneStatus: Tx2GeneCacheStatus | null;
  salmonIndexResult: SalmonIndexResult | null;
  pipelineConfig: PipelineRunConfig;
  resourcePlan: ResourcePlan | null;
  pipelineRunSummary: PipelineRunSummary | null;
  pipelineStatus: PipelineRunSummary['status'];
  pipelineLogs: PipelineLogEntry[];
  pipelineTelemetry: PipelineTelemetryPoint[];
  pipelineStageStatuses: PipelineStageStatus[];
  autoImportPipelineRun: boolean;
  lastHandedOffRunId: string | null;
  handoffInFlightRunId: string | null;
  multiqcReport: MultiqcReadResult | null;
  rBridgeStatus: RBridgeStatusResponse | null;
  upstreamProvenance: UpstreamPipelineProvenance | null;
  salmonMappingStats: SalmonSampleMappingStat[];
  phase3ChartStyles: Record<Phase3ChartTypeId, ChartStyleConfig>;
  salmonMappingOptions: SalmonMappingChartOptions;

  // Navigation & Chrome Actions
  setActiveSection: (section: WorkspaceSectionId) => void;
  setChromeTheme: (theme: ChromeTheme) => void;
  toggleChromeTheme: () => void;
  setContrastFooterCollapsed: (collapsed: boolean) => void;
  setChartPreviewZoom: (zoom: ChartPreviewZoomMode) => void;
  setChartFocusMode: (focus: boolean) => void;
  toggleChartFocusMode: () => void;
  setInsightsExpanded: (expanded: boolean) => void;
  setErrorBanner: (msg: string | null) => void;
  setToastMessage: (msg: string | null) => void;
  setProjectName: (name: string) => void;
  setActiveDeChartTab: (tab: 'volcano' | 'ma' | 'heatmap') => void;
  setActiveHealthTab: (
    tab: 'overview' | 'sex' | 'contamination' | 'variance' | 'diagnostics' | 'upstream_qc'
  ) => void;
  setActiveDiagChartTab: (tab: 'dispersion' | 'cooks' | 'pval') => void;
  setActivePathwaysTab: (tab: 'gsea' | 'enrichment_map' | 'cnetplot' | 'ora') => void;
  setActiveGseaTab: (tab: 'dotplot' | 'mountain') => void;
  setActiveMechanismsTab: (tab: 'tf' | 'signaling' | 'celltype' | 'coexpression') => void;
  setActiveMultiContrastTab: (tab: 'quadrant' | 'overlap') => void;
  setActiveValidationTab: (tab: 'shortlist' | 'housekeeping') => void;
  setBeeswarmDrawerOpen: (open: boolean) => void;
  setActiveStudioChart: (chart: ChartTypeId | Phase3ChartTypeId) => void;

  // Health & Recent
  refreshSidecarHealth: () => Promise<void>;
  refreshRecentWorkspaces: () => Promise<void>;
  refreshGseaCollections: () => Promise<void>;

  // Data Ingestion
  loadDemoDataset: (variant?: DemoVariant) => Promise<void>;
  importMatrixDataset: (req: ImportMatrixRequest) => Promise<void>;
  importTximportDataset: (req: TximportRequest) => Promise<void>;
  importExternalDeDataset: (req: ImportExternalDERequest) => Promise<void>;

  // Live-Link Design & Threshold Mutators
  toggleSampleExcluded: (sampleId: string) => void;
  updateSampleField: (
    sampleId: string,
    patch: Partial<SampleMetadataRow>
  ) => void;
  setActiveContrast: (contrast: ContrastSpec) => void;
  flipContrastOrientation: () => void;
  updateExploratoryParams: (patch: Partial<ExploratoryParamsState>) => void;
  updateDeseqParams: (patch: Partial<DeseqParamsState>) => void;
  updateGseaParams: (patch: Partial<GseaParamsState>) => void;
  setCustomGmtPath: (path: string | null) => void;
  addBatchToFormula: () => void;
  triggerInsightAction: (card: InsightCard) => void;

  // Backend Computations
  runExploratoryAnalysis: () => Promise<void>;
  runDeseqAnalysis: () => Promise<void>;
  runDegHeatmap: () => Promise<void>;
  runGseaAnalysis: () => Promise<void>;
  loadMountainCurves: (pathwayIds: string[]) => Promise<void>;
  selectGeneForBeeswarm: (geneSymbolOrId: string, openDrawer?: boolean) => Promise<void>;
  fetchBeeswarmExpression: (genes: string[]) => Promise<void>;

  // Phase 2 Backend Computations & Actions
  runHealthScorecard: (includeLoo?: boolean) => Promise<void>;
  runDeseqDiagnostics: () => Promise<void>;
  runGseaCollapse: (jaccardThreshold?: number) => Promise<void>;
  toggleGseaCollapseMode: (enabled?: boolean) => Promise<void>;
  runOraAnalysis: (directionFilter?: OraDirectionFilter, collectionId?: string) => Promise<void>;
  runMechanismsActivity: (rankingMetric?: 'wald_stat' | 'log2fc' | 'log2fc_shrunk') => Promise<void>;
  runCellTypeAnalysis: (method?: 'zscore' | 'ssgsea' | 'nnls', customSignaturePath?: string | null) => Promise<void>;
  runCoexpressionAnalysis: (softPower?: number, minModuleSize?: number) => Promise<void>;
  runValidationShortlist: (overrides?: Partial<ValidationShortlistRequest>) => Promise<void>;
  runHousekeepingCheck: (customCandidates?: string[]) => Promise<void>;
  ensureContrastAnalysis: (contrast: ContrastSpec) => Promise<DeseqResult | null>;
  runQuadrantCompare: (analysisIdA: string, analysisIdB: string) => Promise<void>;
  runContrastOverlap: (analysisIds: string[], directionFilter?: OraDirectionFilter) => Promise<void>;
  fetchReviewerDefense: (repositoryAccession?: string | null) => Promise<void>;
  highlightTfRegulonOnVolcano: (tfName: string | null, navigateToVolcano?: boolean) => void;

  // Chart Styling & Options
  setChartStyle: (chartId: ChartTypeId, patch: Partial<ChartStyleConfig>) => void;
  setPhase2ChartStyle: (chartId: Phase2ChartTypeId, patch: Partial<ChartStyleConfig>) => void;
  applyStyleToAllCharts: (patch: Partial<ChartStyleConfig>) => void;
  applyJournalPreset: (chartId: ChartTypeId, presetId: JournalPresetId) => void;
  updatePcaOptions: (patch: Partial<PcaChartOptions>) => void;
  updateMaOptions: (patch: Partial<MaChartOptions>) => void;
  updateVolcanoOptions: (patch: Partial<VolcanoChartOptions>) => void;
  updateHeatmapOptions: (patch: Partial<HeatmapChartOptions>) => void;
  updateGseaDotplotOptions: (patch: Partial<GseaDotplotOptions>) => void;
  updateGseaMountainOptions: (patch: Partial<GseaMountainOptions>) => void;
  updateBeeswarmOptions: (patch: Partial<BeeswarmChartOptions>) => void;
  updateQuadrantOptions: (patch: Partial<QuadrantChartOptions>) => void;
  updateTfLollipopOptions: (patch: Partial<TfLollipopOptions>) => void;
  updateEnrichmentMapOptions: (patch: Partial<EnrichmentMapOptions>) => void;
  updateCnetplotOptions: (patch: Partial<CnetplotOptions>) => void;
  updateOraDotplotOptions: (patch: Partial<OraDotplotOptions>) => void;
  updateHousekeepingOptions: (patch: Partial<HousekeepingChartOptions>) => void;
  updateOverlapOptions: (patch: Partial<OverlapChartOptions>) => void;
  setSelectedPathways: (pathwayIds: string[]) => void;

  // Multi-Panel Figure Composer Actions
  setActiveLayoutId: (layoutId: string) => void;
  addMultiPanelLayout: (presetId: JournalPresetId, name?: string) => void;
  updateMultiPanelLayout: (layoutId: string, patch: Partial<MultiPanelLayoutSpec>) => void;
  removeMultiPanelLayout: (layoutId: string) => void;
  updateLayoutSlot: (layoutId: string, slotId: string, patch: Partial<MultiPanelPanelSlot>) => void;
  addLayoutSlot: (layoutId: string, slot: Partial<MultiPanelPanelSlot>) => void;
  removeLayoutSlot: (layoutId: string, slotId: string) => void;
  reorderLayoutSlots: (layoutId: string, fromIndex: number, toIndex: number) => void;

  // Phase 3 Upstream Pipeline, Env Doctor, Ref Manager & R Bridge Actions
  checkEnvironmentDoctor: () => Promise<EnvironmentDoctorReport | null>;
  scanFastqFiles: (paths: string[]) => Promise<FastqScanResult | null>;
  updateFastqRow: (
    rowIndexOrSampleId: number | string,
    patch: Partial<FastqPairRow>
  ) => void;
  removeFastqRow: (rowIndexOrSampleId: number | string) => void;
  clearFastqRows: () => void;
  computeFastqMd5s: (paths?: string[]) => Promise<FastqMd5Result | null>;
  loadReferenceBundles: () => Promise<ReferenceBundleSpec[]>;
  downloadReferenceBundle: (req: ReferenceDownloadRequest) => Promise<void>;
  buildSalmonIndexAction: (req: SalmonIndexRequest) => Promise<SalmonIndexResult | null>;
  checkTx2GeneCache: (req: Tx2GeneCacheCheckRequest) => Promise<Tx2GeneCacheStatus | null>;
  updatePipelineConfig: (patch: Partial<PipelineRunConfig>) => void;
  updateSalmonParams: (patch: Partial<SalmonParams>) => void;
  updateNfCoreParams: (patch: Partial<NfCoreParams>) => void;
  previewPipelineResourcePlan: (overrides?: Partial<ResourcePlanRequest>) => Promise<ResourcePlan | null>;
  setAutoImportPipelineRun: (enabled: boolean) => void;
  startPipelineRun: (resume?: boolean) => Promise<PipelineRunSummary | null>;
  cancelPipelineRun: () => Promise<void>;
  clearPipelineLogs: () => void;
  loadMultiqcReport: (reportPath: string) => Promise<MultiqcReadResult | null>;
  initPipelineEventListeners: () => () => void;
  refreshRBridgeStatus: (
    rRuntime?: RRuntimeMode,
    rDockerImage?: string | null
  ) => Promise<RBridgeStatusResponse | null>;
  setPhase3ChartStyle: (
    chartId: Phase3ChartTypeId,
    patch: Partial<ChartStyleConfig>
  ) => void;
  updateSalmonMappingOptions: (patch: Partial<SalmonMappingChartOptions>) => void;
  importCompletedPipelineRun: (overrides?: {
    outdir?: string;
    mode?: PipelineMode;
    gtf_path?: string | null;
    species?: Species;
    force?: boolean;
  }) => Promise<DatasetSummary | null>;

  // Workspace Persistence (.seqanalyst)
  toWorkspaceFile: (appVersion?: string) => SeqAnalystWorkspaceFile;
  exportWorkspaceZipBytes: (appVersion?: string) => Promise<Uint8Array>;
  importWorkspaceZipBytes: (bytes: Uint8Array | ArrayBuffer | string) => Promise<SeqAnalystWorkspaceFile>;
  applyLoadedWorkspace: (ws: SeqAnalystWorkspaceFile, filePath?: string | null) => Promise<void>;
  resetWorkspace: () => void;
}

export function formatContrastOrientationLabel(
  contrast: ContrastSpec | null,
  flipped = false
): string {
  if (!contrast) {
    return 'No active contrast selected';
  }
  const treatment = flipped ? contrast.control : contrast.treatment;
  const control = flipped ? contrast.treatment : contrast.control;
  return `Positive log₂FC / NES = higher in [${treatment}] than in [${control}]`;
}

function recomputeDeseqThresholds(
  deseq: DeseqResult,
  alpha: number,
  lfcCutoff: number
): DeseqResult {
  let nUp = 0;
  let nDown = 0;
  let nNs = 0;
  const updatedRows: DeseqGeneRow[] = deseq.rows.map((row) => {
    const lfc = row.log2FoldChange;
    const isSig =
      Number.isFinite(row.padj) &&
      row.padj <= alpha &&
      Math.abs(lfc) >= lfcCutoff;
    let direction: GeneDirection = 'NS';
    if (isSig) {
      direction = lfc > 0 ? 'Up' : lfc < 0 ? 'Down' : 'NS';
    }
    if (direction === 'Up') nUp += 1;
    else if (direction === 'Down') nDown += 1;
    else nNs += 1;
    return direction === row.direction ? row : { ...row, direction };
  });

  return {
    ...deseq,
    alpha,
    display_lfc_cutoff: lfcCutoff,
    n_up: nUp,
    n_down: nDown,
    n_ns: nNs,
    rows: updatedRows,
  };
}

function flipDeseqSigns(
  deseq: DeseqResult,
  nextContrast: ContrastSpec
): DeseqResult {
  const flippedRows: DeseqGeneRow[] = deseq.rows.map((row) => {
    const negLfc = row.log2FoldChange === 0 ? 0 : -row.log2FoldChange;
    const negShrunk =
      row.log2FoldChange_shrunk !== null && row.log2FoldChange_shrunk !== undefined
        ? row.log2FoldChange_shrunk === 0
          ? 0
          : -row.log2FoldChange_shrunk
        : row.log2FoldChange_shrunk;
    const negStat = row.stat === 0 ? 0 : -row.stat;
    const direction: GeneDirection =
      row.direction === 'Up'
        ? 'Down'
        : row.direction === 'Down'
        ? 'Up'
        : 'NS';
    return {
      ...row,
      log2FoldChange: negLfc,
      log2FoldChange_shrunk: negShrunk,
      stat: negStat,
      direction,
    };
  });

  return {
    ...deseq,
    contrast: nextContrast,
    n_up: deseq.n_down,
    n_down: deseq.n_up,
    fit_summary: {
      ...deseq.fit_summary,
      n_treatment: deseq.fit_summary.n_control,
      n_control: deseq.fit_summary.n_treatment,
      contrast_orientation_label: formatContrastOrientationLabel(nextContrast),
    },
    rows: flippedRows,
  };
}

function buildContrastsFromMetadata(
  samples: SampleMetadataRow[],
  fallback?: ContrastSpec[]
): ContrastSpec[] {
  const active = samples.filter((s) => !s.excluded);
  const conditions = Array.from(new Set(active.map((s) => s.condition).filter(Boolean)));
  if (conditions.length < 2) {
    return fallback ?? [];
  }
  const control = conditions[0];
  const contrasts: ContrastSpec[] = [];
  for (let i = 1; i < conditions.length; i += 1) {
    const treatment = conditions[i];
    contrasts.push({
      id: `${treatment}_vs_${control}`,
      name: `${treatment} vs ${control}`,
      factor: 'condition',
      treatment,
      control,
    });
  }
  if (conditions.length >= 3) {
    for (let i = 1; i < conditions.length; i += 1) {
      for (let j = i + 1; j < conditions.length; j += 1) {
        contrasts.push({
          id: `${conditions[j]}_vs_${conditions[i]}`,
          name: `${conditions[j]} vs ${conditions[i]}`,
          factor: 'condition',
          treatment: conditions[j],
          control: conditions[i],
        });
      }
    }
  }
  return contrasts;
}

function defaultGseaCollectionForSpecies(species: DatasetSummary['species']): string {
  switch (species) {
    case 'mouse':
      return 'mouse_hallmark';
    case 'human':
    default:
      return 'human_hallmark';
  }
}

export const useSeqAnalystStore = create<SeqAnalystState>((set, get) => ({
  activeSection: 'welcome',
  chromeTheme: 'light',
  contrastFooterCollapsed: false,
  chartPreviewZoom: 'fit',
  chartFocusMode: false,
  insightsExpanded: false,
  busyTask: null,
  errorBanner: null,
  toastMessage: null,
  sidecarHealth: null,
  recentWorkspaces: [],
  currentWorkspacePath: null,
  projectName: 'Untitled RNA-seq Project',

  datasetSummary: null,
  sampleMetadata: [],
  activeContrast: null,
  exploratoryParams: { ...DEFAULT_EXPLORATORY_PARAMS },
  deseqParams: { ...DEFAULT_DESEQ_PARAMS },
  gseaParams: { ...DEFAULT_GSEA_PARAMS },
  customGmtPath: null,

  exploratoryResult: null,
  deseqResult: null,
  degHeatmapResult: null,
  gseaResult: null,
  gseaCollections: [],
  gseaMountainCurves: {},
  beeswarmExpression: null,
  staleFlags: {
    exploratory: false,
    deseq: false,
    heatmap: false,
    gsea: false,
    beeswarm: false,
  },

  activeDeChartTab: 'volcano',
  activeHealthTab: 'overview',
  activeDiagChartTab: 'dispersion',
  activePathwaysTab: 'gsea',
  activeGseaTab: 'dotplot',
  activeMechanismsTab: 'tf',
  activeMultiContrastTab: 'quadrant',
  activeValidationTab: 'shortlist',
  selectedGenes: [],
  beeswarmDrawerOpen: false,
  selectedPathways: [],
  activeStudioChart: 'volcano',
  chartStyles: createDefaultChartStyles(),
  pcaOptions: { ...DEFAULT_PCA_OPTIONS },
  maOptions: { ...DEFAULT_MA_OPTIONS },
  volcanoOptions: { ...DEFAULT_VOLCANO_OPTIONS },
  heatmapOptions: { ...DEFAULT_HEATMAP_OPTIONS },
  gseaDotplotOptions: { ...DEFAULT_GSEA_DOTPLOT_OPTIONS },
  gseaMountainOptions: { ...DEFAULT_GSEA_MOUNTAIN_OPTIONS },
  beeswarmOptions: { ...DEFAULT_BEESWARM_OPTIONS },

  healthScorecard: null,
  deseqDiagnostics: null,
  gseaCollapse: null,
  gseaCollapseMode: false,
  oraResult: null,
  mechanismsActivity: null,
  cellTypeResult: null,
  coexpressionResult: null,
  validationShortlist: null,
  housekeepingResult: null,
  quadrantResult: null,
  overlapResult: null,
  reviewerDefense: null,
  activeTfRegulonHighlight: null,
  contrastAnalyses: {},
  phase2ChartStyles: createDefaultPhase2ChartStyles(),
  multiPanelLayouts: createDefaultMultiPanelLayouts(),
  activeLayoutId: 'nature_183mm_4panel',
  quadrantOptions: { ...DEFAULT_QUADRANT_OPTIONS },
  tfLollipopOptions: { ...DEFAULT_TF_LOLLIPOP_OPTIONS },
  enrichmentMapOptions: { ...DEFAULT_ENRICHMENT_MAP_OPTIONS },
  cnetplotOptions: { ...DEFAULT_CNETPLOT_OPTIONS },
  oraDotplotOptions: { ...DEFAULT_ORA_DOTPLOT_OPTIONS },
  housekeepingOptions: { ...DEFAULT_HOUSEKEEPING_OPTIONS },
  overlapOptions: { ...DEFAULT_OVERLAP_OPTIONS },

  envDoctorReport: null,
  envDoctorLoading: false,
  fastqScanResult: null,
  fastqRows: [],
  fastqMd5Result: null,
  rawFastqPaths: [],
  fastqMd5s: {},
  referenceBundles: [],
  refDownloadProgress: null,
  tx2geneStatus: null,
  salmonIndexResult: null,
  pipelineConfig: createDefaultPipelineConfig(),
  resourcePlan: null,
  pipelineRunSummary: null,
  pipelineStatus: 'idle',
  pipelineLogs: [],
  pipelineTelemetry: [],
  pipelineStageStatuses: [],
  autoImportPipelineRun: true,
  lastHandedOffRunId: null,
  handoffInFlightRunId: null,
  multiqcReport: null,
  rBridgeStatus: null,
  upstreamProvenance: null,
  salmonMappingStats: [],
  phase3ChartStyles: createDefaultPhase3ChartStyles(),
  salmonMappingOptions: { ...DEFAULT_SALMON_MAPPING_OPTIONS },

  setActiveSection: (activeSection) => set({ activeSection }),
  setChromeTheme: (chromeTheme) => set({ chromeTheme }),
  toggleChromeTheme: () =>
    set((s) => ({ chromeTheme: s.chromeTheme === 'light' ? 'dark' : 'light' })),
  setContrastFooterCollapsed: (contrastFooterCollapsed) =>
    set({ contrastFooterCollapsed }),
  setChartPreviewZoom: (chartPreviewZoom) => set({ chartPreviewZoom }),
  setChartFocusMode: (chartFocusMode) => set({ chartFocusMode }),
  toggleChartFocusMode: () =>
    set((s) => ({ chartFocusMode: !s.chartFocusMode })),
  setInsightsExpanded: (insightsExpanded) => set({ insightsExpanded }),
  setErrorBanner: (errorBanner) => set({ errorBanner }),
  setToastMessage: (toastMessage) => set({ toastMessage }),
  setProjectName: (projectName) => set({ projectName }),
  setActiveDeChartTab: (activeDeChartTab) => set({ activeDeChartTab }),
  setActiveHealthTab: (activeHealthTab) => set({ activeHealthTab }),
  setActiveDiagChartTab: (activeDiagChartTab) => set({ activeDiagChartTab }),
  setActivePathwaysTab: (activePathwaysTab) => set({ activePathwaysTab }),
  setActiveGseaTab: (activeGseaTab) => set({ activeGseaTab }),
  setActiveMechanismsTab: (activeMechanismsTab) => set({ activeMechanismsTab }),
  setActiveMultiContrastTab: (activeMultiContrastTab) => set({ activeMultiContrastTab }),
  setActiveValidationTab: (activeValidationTab) => set({ activeValidationTab }),
  setBeeswarmDrawerOpen: (beeswarmDrawerOpen) => set({ beeswarmDrawerOpen }),
  setActiveStudioChart: (activeStudioChart) => set({ activeStudioChart }),

  refreshSidecarHealth: async () => {
    try {
      if (typeof window !== 'undefined' && window.seqanalyst) {
        const health = await window.seqanalyst.checkSidecarHealth();
        set({ sidecarHealth: health });
        return;
      }
      const health = await sidecarApi.health();
      set({ sidecarHealth: health });
    } catch {
      set({
        sidecarHealth: {
          status: 'degraded',
          version: '0.0.0',
          python_version: '',
          packages: {},
          bundled_assets_ok: false,
          msigdb_collections: [],
        },
      });
    }
  },

  refreshRecentWorkspaces: async () => {
    if (typeof window === 'undefined' || !window.seqanalyst) return;
    try {
      const recent = await window.seqanalyst.getRecentWorkspaces();
      set({ recentWorkspaces: recent });
    } catch {
      // ignore
    }
  },

  refreshGseaCollections: async () => {
    const species = get().datasetSummary?.species;
    try {
      const cols = await sidecarApi.listGseaCollections(species);
      set({ gseaCollections: cols });
    } catch {
      // non-fatal
    }
  },

  loadDemoDataset: async (variant = 'counts') => {
    set({ busyTask: 'Loading bundled demo RNA-seq dataset...', errorBanner: null });
    try {
      const summary = await sidecarApi.importDemo({ variant });
      const hasBatches = summary.batches.length > 1;
      const defaultFormula = hasBatches ? '~ batch + condition' : '~ condition';
      const defaultContrast = summary.available_contrasts[0] ?? null;

      set({
        datasetSummary: summary,
        projectName: summary.name,
        sampleMetadata: summary.samples,
        activeContrast: defaultContrast,
        exploratoryParams: { ...DEFAULT_EXPLORATORY_PARAMS },
        deseqParams: {
          ...DEFAULT_DESEQ_PARAMS,
          design_formula: defaultFormula,
        },
        gseaParams: {
          ...DEFAULT_GSEA_PARAMS,
          collection_id: defaultGseaCollectionForSpecies(summary.species),
        },
        exploratoryResult: null,
        deseqResult: null,
        degHeatmapResult: null,
        gseaResult: null,
        gseaMountainCurves: {},
        beeswarmExpression: null,
        selectedGenes: [],
        beeswarmDrawerOpen: false,
        selectedPathways: [],
        healthScorecard: null,
        deseqDiagnostics: null,
        gseaCollapse: null,
        gseaCollapseMode: false,
        oraResult: null,
        mechanismsActivity: null,
        cellTypeResult: null,
        coexpressionResult: null,
        validationShortlist: null,
        housekeepingResult: null,
        quadrantResult: null,
        overlapResult: null,
        reviewerDefense: null,
        activeTfRegulonHighlight: null,
        contrastAnalyses: {},
        staleFlags: {
          exploratory: true,
          deseq: true,
          heatmap: true,
          gsea: true,
          beeswarm: false,
        },
        activeSection: 'samples',
        busyTask: null,
      });

      await get().refreshGseaCollections();
      await get().runExploratoryAnalysis();
      if (defaultContrast) {
        await get().runDeseqAnalysis();
        await get().runDegHeatmap();
        await get().runGseaAnalysis();
      }
      set({ toastMessage: `Loaded ${summary.name} (${summary.samples.length} samples)` });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  importMatrixDataset: async (req) => {
    set({ busyTask: 'Importing count matrix...', errorBanner: null });
    try {
      const summary = await sidecarApi.importMatrix(req);
      const hasBatches = summary.batches.length > 1;
      const defaultContrast = summary.available_contrasts[0] ?? null;
      set({
        datasetSummary: summary,
        projectName: summary.name,
        sampleMetadata: summary.samples,
        activeContrast: defaultContrast,
        deseqParams: {
          ...DEFAULT_DESEQ_PARAMS,
          design_formula: hasBatches ? '~ batch + condition' : '~ condition',
        },
        gseaParams: {
          ...DEFAULT_GSEA_PARAMS,
          collection_id: defaultGseaCollectionForSpecies(summary.species),
        },
        exploratoryResult: null,
        deseqResult: null,
        degHeatmapResult: null,
        gseaResult: null,
        gseaMountainCurves: {},
        beeswarmExpression: null,
        selectedGenes: [],
        beeswarmDrawerOpen: false,
        selectedPathways: [],
        healthScorecard: null,
        deseqDiagnostics: null,
        gseaCollapse: null,
        gseaCollapseMode: false,
        oraResult: null,
        mechanismsActivity: null,
        cellTypeResult: null,
        coexpressionResult: null,
        validationShortlist: null,
        housekeepingResult: null,
        quadrantResult: null,
        overlapResult: null,
        reviewerDefense: null,
        activeTfRegulonHighlight: null,
        contrastAnalyses: {},
        staleFlags: {
          exploratory: true,
          deseq: true,
          heatmap: true,
          gsea: true,
          beeswarm: false,
        },
        activeSection: 'samples',
        busyTask: null,
      });
      await get().refreshGseaCollections();
      await get().runExploratoryAnalysis();
      set({ toastMessage: `Imported ${summary.name}` });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  importTximportDataset: async (req) => {
    set({
      busyTask: 'Running tximport across Salmon quant.sf directories...',
      errorBanner: null,
    });
    try {
      const summary = await sidecarApi.importTximport(req);
      const hasBatches = summary.batches.length > 1;
      const defaultContrast = summary.available_contrasts[0] ?? null;
      set({
        datasetSummary: summary,
        projectName: summary.name,
        sampleMetadata: summary.samples,
        activeContrast: defaultContrast,
        deseqParams: {
          ...DEFAULT_DESEQ_PARAMS,
          design_formula: hasBatches ? '~ batch + condition' : '~ condition',
        },
        gseaParams: {
          ...DEFAULT_GSEA_PARAMS,
          collection_id: defaultGseaCollectionForSpecies(summary.species),
        },
        exploratoryResult: null,
        deseqResult: null,
        degHeatmapResult: null,
        gseaResult: null,
        gseaMountainCurves: {},
        beeswarmExpression: null,
        selectedGenes: [],
        beeswarmDrawerOpen: false,
        selectedPathways: [],
        healthScorecard: null,
        deseqDiagnostics: null,
        gseaCollapse: null,
        gseaCollapseMode: false,
        oraResult: null,
        mechanismsActivity: null,
        cellTypeResult: null,
        coexpressionResult: null,
        validationShortlist: null,
        housekeepingResult: null,
        quadrantResult: null,
        overlapResult: null,
        reviewerDefense: null,
        activeTfRegulonHighlight: null,
        contrastAnalyses: {},
        staleFlags: {
          exploratory: true,
          deseq: true,
          heatmap: true,
          gsea: true,
          beeswarm: false,
        },
        activeSection: 'samples',
        busyTask: null,
      });
      await get().refreshGseaCollections();
      await get().runExploratoryAnalysis();
      set({ toastMessage: `Imported tximport dataset (${summary.n_genes_after_hygiene} genes)` });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  importExternalDeDataset: async (req) => {
    set({ busyTask: 'Importing external DE results...', errorBanner: null });
    try {
      const summary = await sidecarApi.importExternalDe(req);
      const defaultContrast = summary.available_contrasts[0] ?? null;
      set({
        datasetSummary: summary,
        projectName: summary.name,
        sampleMetadata: summary.samples,
        activeContrast: defaultContrast,
        deseqParams: { ...DEFAULT_DESEQ_PARAMS },
        gseaParams: {
          ...DEFAULT_GSEA_PARAMS,
          collection_id: defaultGseaCollectionForSpecies(summary.species),
        },
        exploratoryResult: null,
        deseqResult: null,
        degHeatmapResult: null,
        gseaResult: null,
        gseaMountainCurves: {},
        beeswarmExpression: null,
        selectedGenes: [],
        beeswarmDrawerOpen: false,
        selectedPathways: [],
        healthScorecard: null,
        deseqDiagnostics: null,
        gseaCollapse: null,
        gseaCollapseMode: false,
        oraResult: null,
        mechanismsActivity: null,
        cellTypeResult: null,
        coexpressionResult: null,
        validationShortlist: null,
        housekeepingResult: null,
        quadrantResult: null,
        overlapResult: null,
        reviewerDefense: null,
        activeTfRegulonHighlight: null,
        contrastAnalyses: {},
        staleFlags: {
          exploratory: false,
          deseq: true,
          heatmap: true,
          gsea: true,
          beeswarm: false,
        },
        activeSection: 'differential',
        busyTask: null,
      });
      await get().refreshGseaCollections();
      if (defaultContrast) {
        await get().runDeseqAnalysis();
      }
      set({ toastMessage: `Imported external DE table (${summary.name})` });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  toggleSampleExcluded: (sampleId) => {
    set((state) => {
      const updated = state.sampleMetadata.map((s) =>
        s.sample_id === sampleId ? { ...s, excluded: !s.excluded } : s
      );
      return {
        sampleMetadata: updated,
        staleFlags: {
          exploratory: true,
          deseq: true,
          heatmap: true,
          gsea: true,
          beeswarm: true,
        },
      };
    });
  },

  updateSampleField: (sampleId, patch) => {
    set((state) => {
      const updated = state.sampleMetadata.map((s) =>
        s.sample_id === sampleId ? { ...s, ...patch } : s
      );
      const conditions = Array.from(
        new Set(updated.filter((s) => !s.excluded).map((s) => s.condition).filter(Boolean))
      );
      const batches = Array.from(
        new Set(updated.map((s) => s.batch).filter((b): b is string => Boolean(b)))
      );
      const nextContrasts = buildContrastsFromMetadata(
        updated,
        state.datasetSummary?.available_contrasts
      );
      const currentContrastStillValid =
        state.activeContrast &&
        conditions.includes(state.activeContrast.treatment) &&
        conditions.includes(state.activeContrast.control);

      return {
        sampleMetadata: updated,
        datasetSummary: state.datasetSummary
          ? {
              ...state.datasetSummary,
              samples: updated,
              conditions,
              batches,
              available_contrasts: nextContrasts,
            }
          : null,
        activeContrast: currentContrastStillValid
          ? state.activeContrast
          : nextContrasts[0] ?? state.activeContrast,
        staleFlags: {
          exploratory: true,
          deseq: true,
          heatmap: true,
          gsea: true,
          beeswarm: true,
        },
      };
    });
  },

  setActiveContrast: (contrast) => {
    set((state) => ({
      activeContrast: contrast,
      deseqParams: { ...state.deseqParams, flip_contrast: false },
      staleFlags: {
        ...state.staleFlags,
        deseq: true,
        heatmap: true,
        gsea: true,
        beeswarm: true,
      },
    }));
  },

  flipContrastOrientation: () => {
    set((state) => {
      if (!state.activeContrast) return state;
      const flippedContrast: ContrastSpec = {
        ...state.activeContrast,
        id: `${state.activeContrast.control}_vs_${state.activeContrast.treatment}`,
        name: `${state.activeContrast.control} vs ${state.activeContrast.treatment}`,
        treatment: state.activeContrast.control,
        control: state.activeContrast.treatment,
      };
      const isExternalDe = state.datasetSummary?.source_type === 'idep_deseq2';
      const updatedDeseq = state.deseqResult
        ? flipDeseqSigns(state.deseqResult, flippedContrast)
        : null;
      return {
        activeContrast: flippedContrast,
        deseqParams: {
          ...state.deseqParams,
          flip_contrast: !state.deseqParams.flip_contrast,
        },
        deseqResult: updatedDeseq,
        staleFlags: {
          ...state.staleFlags,
          deseq: isExternalDe ? false : Boolean(state.datasetSummary),
          heatmap: true,
          gsea: true,
        },
      };
    });
  },

  updateExploratoryParams: (patch) => {
    set((state) => ({
      exploratoryParams: { ...state.exploratoryParams, ...patch },
      staleFlags: {
        ...state.staleFlags,
        exploratory: true,
      },
    }));
  },

  updateDeseqParams: (patch) => {
    set((state) => {
      const nextParams: DeseqParamsState = { ...state.deseqParams, ...patch };
      const requiresBackendRefit =
        (patch.fit_mode !== undefined &&
          patch.fit_mode !== state.deseqParams.fit_mode) ||
        (patch.design_formula !== undefined &&
          patch.design_formula !== state.deseqParams.design_formula) ||
        (patch.lfc_threshold !== undefined &&
          patch.lfc_threshold !== state.deseqParams.lfc_threshold) ||
        (patch.independent_filtering !== undefined &&
          patch.independent_filtering !== state.deseqParams.independent_filtering) ||
        (patch.cooks_filter !== undefined &&
          patch.cooks_filter !== state.deseqParams.cooks_filter) ||
        (patch.compute_shrinkage !== undefined &&
          patch.compute_shrinkage !== state.deseqParams.compute_shrinkage) ||
        (patch.flip_contrast !== undefined &&
          patch.flip_contrast !== state.deseqParams.flip_contrast) ||
        (patch.engine !== undefined &&
          patch.engine !== state.deseqParams.engine) ||
        (patch.r_runtime !== undefined &&
          patch.r_runtime !== state.deseqParams.r_runtime) ||
        (patch.r_docker_image !== undefined &&
          patch.r_docker_image !== state.deseqParams.r_docker_image);

      const thresholdsChanged =
        (patch.alpha !== undefined && patch.alpha !== state.deseqParams.alpha) ||
        (patch.display_lfc_cutoff !== undefined &&
          patch.display_lfc_cutoff !== state.deseqParams.display_lfc_cutoff);

      const nextDeseqResult =
        thresholdsChanged && state.deseqResult
          ? recomputeDeseqThresholds(
              state.deseqResult,
              nextParams.alpha,
              nextParams.display_lfc_cutoff
            )
          : state.deseqResult;

      return {
        deseqParams: nextParams,
        deseqResult: nextDeseqResult,
        volcanoOptions: thresholdsChanged
          ? {
              ...state.volcanoOptions,
              padj_cutoff: nextParams.alpha,
              lfc_cutoff: nextParams.display_lfc_cutoff,
            }
          : state.volcanoOptions,
        maOptions: thresholdsChanged
          ? {
              ...state.maOptions,
              padj_cutoff: nextParams.alpha,
              lfc_cutoff: nextParams.display_lfc_cutoff,
            }
          : state.maOptions,
        staleFlags: {
          ...state.staleFlags,
          deseq: requiresBackendRefit ? true : state.staleFlags.deseq,
          heatmap:
            requiresBackendRefit || thresholdsChanged
              ? true
              : state.staleFlags.heatmap,
          gsea: requiresBackendRefit ? true : state.staleFlags.gsea,
        },
      };
    });
  },

  updateGseaParams: (patch) => {
    set((state) => {
      const nextParams: GseaParamsState = { ...state.gseaParams, ...patch };
      const requiresRerun =
        (patch.collection_id !== undefined &&
          patch.collection_id !== state.gseaParams.collection_id) ||
        (patch.ranking_metric !== undefined &&
          patch.ranking_metric !== state.gseaParams.ranking_metric) ||
        (patch.min_size !== undefined &&
          patch.min_size !== state.gseaParams.min_size) ||
        (patch.max_size !== undefined &&
          patch.max_size !== state.gseaParams.max_size) ||
        (patch.n_perm !== undefined &&
          patch.n_perm !== state.gseaParams.n_perm) ||
        (patch.seed !== undefined && patch.seed !== state.gseaParams.seed);

      const cutoffChanged =
        patch.padj_cutoff !== undefined &&
        patch.padj_cutoff !== state.gseaParams.padj_cutoff;

      const nextGseaResult =
        cutoffChanged && state.gseaResult
          ? {
              ...state.gseaResult,
              n_significant: state.gseaResult.pathways.filter(
                (p) => p.padj <= nextParams.padj_cutoff
              ).length,
            }
          : state.gseaResult;

      return {
        gseaParams: nextParams,
        gseaResult: nextGseaResult,
        gseaDotplotOptions: cutoffChanged
          ? { ...state.gseaDotplotOptions, padj_cutoff: nextParams.padj_cutoff }
          : state.gseaDotplotOptions,
        staleFlags: {
          ...state.staleFlags,
          gsea: requiresRerun ? true : state.staleFlags.gsea,
        },
      };
    });
  },

  setCustomGmtPath: (customGmtPath) =>
    set((state) => ({
      customGmtPath,
      staleFlags: { ...state.staleFlags, gsea: true },
    })),

  addBatchToFormula: () => {
    set((state) => {
      const current = state.deseqParams.design_formula.trim() || '~ condition';
      if (/\bbatch\b/i.test(current)) {
        return state;
      }
      const stripped = current.replace(/^~\s*/, '');
      const nextFormula = stripped ? `~ batch + ${stripped}` : '~ batch + condition';
      return {
        deseqParams: {
          ...state.deseqParams,
          design_formula: nextFormula,
        },
        staleFlags: {
          ...state.staleFlags,
          deseq: true,
          heatmap: true,
          gsea: true,
        },
      };
    });
  },

  triggerInsightAction: (card) => {
    const payload = (card.action_payload ?? null) as Record<string, unknown> | null;
    const payloadAction =
      payload && typeof payload.action === 'string' ? payload.action : null;
    const target = card.action_target ?? '';

    if (
      payloadAction === 'add_batch_to_formula' ||
      target === 'add_batch' ||
      target === 'formula_add_batch'
    ) {
      get().addBatchToFormula();
      if (get().deseqResult) {
        set({
          activeSection: 'samples',
          toastMessage: 'Added + batch to DESeq2 design formula — re-running DESeq2...',
        });
        void get().runDeseqAnalysis();
      } else {
        set({
          activeSection: 'samples',
          toastMessage: 'Added + batch to DESeq2 design formula',
        });
      }
      return;
    }

    if (payloadAction === 'highlight_tf' || target.startsWith('tf:')) {
      const tfName =
        (payload && typeof payload.tf_name === 'string' && payload.tf_name) ||
        (target.startsWith('tf:') ? target.slice(3) : '');
      if (tfName) {
        get().highlightTfRegulonOnVolcano(tfName, true);
        set({ toastMessage: `Highlighted ${tfName} regulon targets on Volcano` });
      }
      return;
    }

    if (target.startsWith('beeswarm:') || target.startsWith('gene:')) {
      const gene = target.startsWith('beeswarm:')
        ? target.slice('beeswarm:'.length).trim()
        : target.slice('gene:'.length).trim();
      if (gene) {
        set({ activeSection: 'differential' });
        void get().selectGeneForBeeswarm(gene, true);
      }
      return;
    }

    if (target.startsWith('gsea_mountain:')) {
      const pathwayId = target.slice('gsea_mountain:'.length).trim();
      set({
        activeSection: 'gsea',
        activePathwaysTab: 'gsea',
        activeGseaTab: 'mountain',
      });
      if (pathwayId) {
        get().updateGseaMountainOptions({ mode: 'single', pathway_ids: [pathwayId] });
        void get().loadMountainCurves([pathwayId]);
      }
      return;
    }

    if (payloadAction === 'navigate' || target.startsWith('navigate:')) {
      const rawSection =
        (payload && typeof payload.section === 'string' && payload.section) ||
        (target.startsWith('navigate:') ? target.slice('navigate:'.length) : '');
      const chartHint =
        (payload && typeof payload.chart === 'string' && payload.chart) || '';
      const subtabHint =
        (payload && typeof payload.subtab === 'string' && payload.subtab) || '';
      const sectionMap: Record<string, WorkspaceSectionId> = {
        welcome: 'welcome',
        upstream_pipeline: 'upstream_pipeline',
        upstream: 'upstream_pipeline',
        pipeline: 'upstream_pipeline',
        fastq: 'upstream_pipeline',
        samples: 'samples',
        counts_pca: 'counts_pca',
        health: 'health_scorecard',
        health_scorecard: 'health_scorecard',
        differential: 'differential',
        differential_expression: 'differential',
        deseq: 'differential',
        volcano: 'differential',
        gsea: 'gsea',
        pathways: 'gsea',
        mechanisms: 'mechanisms',
        comparison: 'multi_contrast',
        multi_contrast: 'multi_contrast',
        compare: 'multi_contrast',
        validation: 'validation',
        shortlist: 'validation',
        housekeeping: 'validation',
        figure_studio: 'figure_studio',
        layout_studio: 'layout_studio',
        publish: 'publish',
      };
      const gseaCharts = new Set([
        'enrichment_map',
        'cnetplot',
        'ora_dotplot',
        'ora',
        'gsea_dotplot',
        'mountain',
        'gsea_mountain',
      ]);

      let mappedSection: WorkspaceSectionId =
        sectionMap[rawSection] ?? (rawSection as WorkspaceSectionId);
      if (gseaCharts.has(chartHint) || gseaCharts.has(subtabHint)) {
        mappedSection = 'gsea';
      }

      if (mappedSection === 'health_scorecard') {
        if (chartHint === 'salmon_mapping_qc' || subtabHint === 'upstream_qc') {
          set({ activeHealthTab: 'upstream_qc' });
        } else if (chartHint === 'sex_concordance' || subtabHint === 'sex') {
          set({ activeHealthTab: 'sex' });
        } else if (chartHint === 'contamination_bar' || subtabHint === 'contamination') {
          set({ activeHealthTab: 'contamination' });
        } else if (chartHint === 'variance_partitioning' || subtabHint === 'variance') {
          set({ activeHealthTab: 'variance' });
        } else if (
          chartHint === 'dispersion_mean' ||
          chartHint === 'cooks_boxplot' ||
          chartHint === 'pvalue_histogram' ||
          subtabHint === 'diagnostics'
        ) {
          const diagTab =
            chartHint === 'cooks_boxplot'
              ? 'cooks'
              : chartHint === 'pvalue_histogram'
              ? 'pval'
              : 'dispersion';
          set({ activeHealthTab: 'diagnostics', activeDiagChartTab: diagTab });
        }
      } else if (mappedSection === 'differential') {
        if (chartHint === 'ma') set({ activeDeChartTab: 'ma' });
        else if (chartHint === 'heatmap') set({ activeDeChartTab: 'heatmap' });
        else if (chartHint === 'volcano') set({ activeDeChartTab: 'volcano' });
      } else if (mappedSection === 'gsea') {
        if (chartHint === 'enrichment_map' || subtabHint === 'enrichment_map') {
          set({ activePathwaysTab: 'enrichment_map' });
        } else if (chartHint === 'cnetplot' || subtabHint === 'cnetplot') {
          set({ activePathwaysTab: 'cnetplot' });
        } else if (
          chartHint === 'ora_dotplot' ||
          chartHint === 'ora' ||
          subtabHint === 'ora'
        ) {
          set({ activePathwaysTab: 'ora' });
        } else if (
          chartHint === 'mountain' ||
          chartHint === 'gsea_mountain' ||
          subtabHint === 'mountain'
        ) {
          set({ activePathwaysTab: 'gsea', activeGseaTab: 'mountain' });
        } else if (
          chartHint === 'gsea_dotplot' ||
          chartHint === 'dotplot' ||
          subtabHint === 'dotplot' ||
          subtabHint === 'gsea'
        ) {
          set({ activePathwaysTab: 'gsea', activeGseaTab: 'dotplot' });
        }
      } else if (mappedSection === 'mechanisms') {
        if (chartHint === 'signaling_activity' || subtabHint === 'signaling') {
          set({ activeMechanismsTab: 'signaling' });
        } else if (chartHint === 'celltype_heatmap' || subtabHint === 'celltype') {
          set({ activeMechanismsTab: 'celltype' });
        } else if (chartHint === 'coexpression_trait' || subtabHint === 'coexpression') {
          set({ activeMechanismsTab: 'coexpression' });
        } else if (chartHint === 'tf_lollipop' || subtabHint === 'tf') {
          set({ activeMechanismsTab: 'tf' });
        }
      } else if (mappedSection === 'multi_contrast') {
        if (chartHint === 'upset_venn' || subtabHint === 'overlap') {
          set({ activeMultiContrastTab: 'overlap' });
        } else if (chartHint === 'quadrant_scatter' || subtabHint === 'quadrant') {
          set({ activeMultiContrastTab: 'quadrant' });
        }
      } else if (mappedSection === 'validation') {
        if (chartHint === 'housekeeping_stability' || subtabHint === 'housekeeping') {
          set({ activeValidationTab: 'housekeeping' });
        } else if (subtabHint === 'shortlist') {
          set({ activeValidationTab: 'shortlist' });
        }
      }

      if (mappedSection) {
        set({ activeSection: mappedSection });
      }
      return;
    }

    if (!target) return;

    if (target === 'flip_contrast') {
      get().flipContrastOrientation();
      set({ toastMessage: 'Flipped contrast orientation' });
      return;
    }
    if (target === 'pca' || target === 'counts_pca') {
      set({ activeSection: 'counts_pca' });
    } else if (target === 'health' || target === 'health_scorecard') {
      set({ activeSection: 'health_scorecard' });
    } else if (
      target === 'deseq' ||
      target === 'differential' ||
      target === 'differential_expression' ||
      target === 'volcano'
    ) {
      set({ activeSection: 'differential' });
    } else if (target === 'gsea' || target === 'pathways') {
      set({ activeSection: 'gsea' });
    } else if (target === 'mechanisms') {
      set({ activeSection: 'mechanisms' });
    } else if (
      target === 'comparison' ||
      target === 'multi_contrast' ||
      target === 'compare'
    ) {
      set({ activeSection: 'multi_contrast' });
    } else if (target === 'validation') {
      set({ activeSection: 'validation' });
    } else if (target === 'housekeeping') {
      set({ activeSection: 'validation', activeValidationTab: 'housekeeping' });
    } else if (target === 'shortlist') {
      set({ activeSection: 'validation', activeValidationTab: 'shortlist' });
    } else if (target === 'samples') {
      set({ activeSection: 'samples' });
    }
  },

  runExploratoryAnalysis: async () => {
    const state = get();
    if (!state.datasetSummary) return;
    if (state.datasetSummary.source_type === 'idep_deseq2') return;
    set({ busyTask: 'Running normalization, PCA & sample clustering...', errorBanner: null });
    try {
      const excluded = state.sampleMetadata
        .filter((s) => s.excluded)
        .map((s) => s.sample_id);
      const res = await sidecarApi.runExploratory({
        dataset_id: state.datasetSummary.dataset_id,
        excluded_samples: excluded,
        sample_metadata_overrides: state.sampleMetadata,
        ...state.exploratoryParams,
      });
      set((s) => ({
        exploratoryResult: res,
        staleFlags: { ...s.staleFlags, exploratory: false },
        busyTask: null,
      }));
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runDeseqAnalysis: async () => {
    const state = get();
    if (!state.datasetSummary || !state.activeContrast) return;
    const engine = state.deseqParams.engine ?? 'pydeseq2';
    set({
      busyTask:
        engine === 'bioconductor_r'
          ? `Running Bioconductor DESeq2 (${state.deseqParams.fit_mode} mode)...`
          : `Running PyDESeq2 (${state.deseqParams.fit_mode} mode)...`,
      errorBanner: null,
    });
    try {
      const excluded = state.sampleMetadata
        .filter((s) => s.excluded)
        .map((s) => s.sample_id);
      const res = await sidecarApi.runDeseq({
        dataset_id: state.datasetSummary.dataset_id,
        contrast: state.activeContrast,
        fit_mode: state.deseqParams.fit_mode,
        design_formula: state.deseqParams.design_formula,
        excluded_samples: excluded,
        sample_metadata_overrides: state.sampleMetadata,
        min_count: state.exploratoryParams.min_count,
        min_samples: state.exploratoryParams.min_samples,
        alpha: state.deseqParams.alpha,
        lfc_threshold: state.deseqParams.lfc_threshold,
        display_lfc_cutoff: state.deseqParams.display_lfc_cutoff,
        independent_filtering: state.deseqParams.independent_filtering,
        cooks_filter: state.deseqParams.cooks_filter,
        compute_shrinkage: state.deseqParams.compute_shrinkage,
        flip_contrast: false,
        compute_diagnostics: Boolean(state.deseqParams.compute_diagnostics),
        engine,
        r_runtime: state.deseqParams.r_runtime ?? 'auto',
        r_docker_image: state.deseqParams.r_docker_image ?? null,
      });
      set((s) => ({
        deseqResult: res,
        deseqDiagnostics: res.diagnostics ?? s.deseqDiagnostics,
        contrastAnalyses: {
          ...s.contrastAnalyses,
          [res.contrast.id]: res,
        },
        staleFlags: { ...s.staleFlags, deseq: false },
        busyTask: null,
      }));
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runDegHeatmap: async () => {
    const state = get();
    if (!state.datasetSummary) return;
    set({ busyTask: 'Clustering top DEGs for heatmap...', errorBanner: null });
    try {
      const excluded = state.sampleMetadata
        .filter((s) => s.excluded)
        .map((s) => s.sample_id);
      const res = await sidecarApi.runDegHeatmap({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult?.analysis_id ?? null,
        top_n: state.heatmapOptions.top_n,
        rank_by: state.heatmapOptions.rank_by,
        padj_cutoff: state.deseqParams.alpha,
        lfc_cutoff: state.deseqParams.display_lfc_cutoff,
        use_shrunk_lfc: state.volcanoOptions.use_shrunk_lfc,
        distance: state.heatmapOptions.distance,
        linkage: state.heatmapOptions.linkage,
        zscore_clip: state.heatmapOptions.vlim,
        excluded_samples: excluded,
      });
      set((s) => ({
        degHeatmapResult: res,
        staleFlags: { ...s.staleFlags, heatmap: false },
        busyTask: null,
      }));
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runGseaAnalysis: async () => {
    const state = get();
    if (!state.datasetSummary || !state.deseqResult) return;
    set({
      busyTask: `Running multilevel GSEA (${state.gseaParams.collection_id})...`,
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.runGsea({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult.analysis_id,
        collection_id: state.gseaParams.collection_id,
        custom_gmt_path: state.customGmtPath,
        ranking_metric: state.gseaParams.ranking_metric,
        min_size: state.gseaParams.min_size,
        max_size: state.gseaParams.max_size,
        n_perm: state.gseaParams.n_perm,
        seed: state.gseaParams.seed,
        padj_cutoff: state.gseaParams.padj_cutoff,
      });
      const defaultPathway =
        res.pathways.find((p) => p.padj <= state.gseaParams.padj_cutoff)?.pathway_id ??
        res.pathways[0]?.pathway_id;
      const selectedPathways = defaultPathway ? [defaultPathway] : [];

      set((s) => ({
        gseaResult: res,
        gseaMountainCurves: { ...res.top_curves },
        selectedPathways,
        gseaMountainOptions: {
          ...s.gseaMountainOptions,
          pathway_ids: selectedPathways,
        },
        staleFlags: { ...s.staleFlags, gsea: false },
        busyTask: null,
      }));
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  loadMountainCurves: async (pathwayIds) => {
    const state = get();
    if (!state.gseaResult || pathwayIds.length === 0) return;
    const missing = pathwayIds.filter((id) => !state.gseaMountainCurves[id]);
    if (missing.length === 0) {
      set((s) => ({
        selectedPathways: pathwayIds,
        gseaMountainOptions: { ...s.gseaMountainOptions, pathway_ids: pathwayIds },
      }));
      return;
    }
    try {
      const curves = await sidecarApi.getGseaMountain({
        gsea_id: state.gseaResult.gsea_id,
        pathway_ids: missing,
      });
      set((s) => {
        const nextMap = { ...s.gseaMountainCurves };
        for (const c of curves) {
          nextMap[c.pathway_id] = c;
        }
        return {
          gseaMountainCurves: nextMap,
          selectedPathways: pathwayIds,
          gseaMountainOptions: { ...s.gseaMountainOptions, pathway_ids: pathwayIds },
        };
      });
    } catch (err) {
      set({ errorBanner: err instanceof Error ? err.message : String(err) });
    }
  },

  selectGeneForBeeswarm: async (geneSymbolOrId, openDrawer = true) => {
    const clean = geneSymbolOrId.trim();
    if (!clean) return;
    set((s) => ({
      selectedGenes: [clean],
      beeswarmDrawerOpen: openDrawer ? true : s.beeswarmDrawerOpen,
      beeswarmOptions: { ...s.beeswarmOptions, genes: [clean] },
    }));
    await get().fetchBeeswarmExpression([clean]);
  },

  fetchBeeswarmExpression: async (genes) => {
    const state = get();
    if (!state.datasetSummary || genes.length === 0) return;
    try {
      const excluded = state.sampleMetadata
        .filter((s) => s.excluded)
        .map((s) => s.sample_id);
      const res = await sidecarApi.getGeneExpression({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult?.analysis_id ?? null,
        genes,
        unit: state.beeswarmOptions.unit,
        excluded_samples: excluded,
      });
      set((s) => ({
        beeswarmExpression: res,
        staleFlags: { ...s.staleFlags, beeswarm: false },
      }));
    } catch (err) {
      set({ errorBanner: err instanceof Error ? err.message : String(err) });
    }
  },

  // -------------------------------------------------------------------------
  // Phase 2 Backend Computations & Actions
  // -------------------------------------------------------------------------

  runHealthScorecard: async (includeLoo = true) => {
    const state = get();
    if (!state.datasetSummary) return;
    set({ busyTask: 'Computing Dataset Health Scorecard...', errorBanner: null });
    try {
      const excluded = state.sampleMetadata
        .filter((s) => s.excluded)
        .map((s) => s.sample_id);
      const res = await sidecarApi.getHealthScorecard({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult?.analysis_id ?? null,
        excluded_samples: excluded,
        sample_metadata_overrides: state.sampleMetadata,
        design_formula: state.deseqParams.design_formula,
        n_top_variable_genes: state.exploratoryParams.n_top_variable_genes,
        include_loo_fragility: includeLoo,
      });
      set({
        healthScorecard: res,
        deseqDiagnostics: res.de_diagnostics ?? state.deseqDiagnostics,
        busyTask: null,
      });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runDeseqDiagnostics: async () => {
    const state = get();
    if (!state.datasetSummary || !state.deseqResult) return;
    set({
      busyTask: 'Running DESeq2 LOO fragility & dispersion diagnostics...',
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.getDeseqDiagnostics({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult.analysis_id,
        top_n_loo: 25,
        n_dispersion_points: 1500,
        n_pval_bins: 20,
      });
      set({ deseqDiagnostics: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runGseaCollapse: async (jaccardThreshold) => {
    const state = get();
    if (!state.gseaResult) return;
    const threshold =
      jaccardThreshold ?? state.gseaDotplotOptions.jaccard_threshold ?? 0.5;
    set({
      busyTask: 'Clustering redundant GSEA pathways into Biological Themes...',
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.collapseGsea({
        gsea_id: state.gseaResult.gsea_id,
        padj_cutoff: state.gseaParams.padj_cutoff,
        jaccard_threshold: threshold,
        edge_min_jaccard: state.enrichmentMapOptions.edge_min_jaccard,
        max_pathways: state.enrichmentMapOptions.max_nodes,
        cnet_top_pathways: state.cnetplotOptions.top_pathways,
        cnet_max_genes: state.cnetplotOptions.max_genes,
      });
      set({ gseaCollapse: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  toggleGseaCollapseMode: async (enabled) => {
    const state = get();
    const next = enabled !== undefined ? enabled : !state.gseaCollapseMode;
    set((s) => ({
      gseaCollapseMode: next,
      gseaDotplotOptions: {
        ...s.gseaDotplotOptions,
        collapse_redundant: next,
        jaccard_threshold: s.gseaDotplotOptions.jaccard_threshold ?? 0.5,
      },
    }));
    if (next && state.gseaResult && !state.gseaCollapse) {
      await get().runGseaCollapse();
    }
  },

  runOraAnalysis: async (directionFilter, collectionId) => {
    const state = get();
    if (!state.datasetSummary || !state.deseqResult) return;
    const dir = directionFilter ?? state.oraDotplotOptions.direction_filter;
    const col = collectionId ?? state.gseaParams.collection_id;
    set({
      busyTask: `Running Fisher/Hypergeometric ORA (${dir} DEGs)...`,
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.runOra({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult.analysis_id,
        collection_id: col,
        custom_gmt_path: state.customGmtPath,
        direction_filter: dir,
        alpha: state.deseqParams.alpha,
        lfc_cutoff: state.deseqParams.display_lfc_cutoff,
        min_size: state.gseaParams.min_size,
        max_size: state.gseaParams.max_size,
        padj_cutoff: state.oraDotplotOptions.padj_cutoff,
      });
      set((s) => ({
        oraResult: res,
        oraDotplotOptions: { ...s.oraDotplotOptions, direction_filter: dir },
        busyTask: null,
      }));
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runMechanismsActivity: async (rankingMetric = 'wald_stat') => {
    const state = get();
    if (!state.datasetSummary || !state.deseqResult) return;
    set({
      busyTask: 'Computing ULM Transcription Factor & 14-Pathway Signaling activity...',
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.runMechanismsActivity({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult.analysis_id,
        ranking_metric: rankingMetric,
        min_targets: 5,
        top_n_tfs: 25,
      });
      set({ mechanismsActivity: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runCellTypeAnalysis: async (method = 'zscore', customSignaturePath = null) => {
    const state = get();
    if (!state.datasetSummary) return;
    set({
      busyTask: `Estimating cell-type composition (${method})...`,
      errorBanner: null,
    });
    try {
      const excluded = state.sampleMetadata
        .filter((s) => s.excluded)
        .map((s) => s.sample_id);
      const res = await sidecarApi.runCellTypeComposition({
        dataset_id: state.datasetSummary.dataset_id,
        contrast: state.activeContrast,
        excluded_samples: excluded,
        custom_signature_path: customSignaturePath,
        method,
      });
      set({ cellTypeResult: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runCoexpressionAnalysis: async (softPower = 6, minModuleSize = 20) => {
    const state = get();
    if (!state.datasetSummary) return;
    set({
      busyTask: 'Detecting signed co-expression modules & trait correlations...',
      errorBanner: null,
    });
    try {
      const excluded = state.sampleMetadata
        .filter((s) => s.excluded)
        .map((s) => s.sample_id);
      const res = await sidecarApi.runCoexpression({
        dataset_id: state.datasetSummary.dataset_id,
        excluded_samples: excluded,
        n_top_genes: 1500,
        soft_power: softPower,
        min_module_size: minModuleSize,
        max_modules: 10,
      });
      set({ coexpressionResult: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runValidationShortlist: async (overrides) => {
    const state = get();
    if (!state.datasetSummary || !state.deseqResult) return;
    set({
      busyTask: 'Ranking Monday-Morning Wet-Lab Validation Shortlist...',
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.runValidationShortlist({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult.analysis_id,
        gsea_id: state.gseaResult?.gsea_id ?? null,
        top_n: 30,
        min_base_mean: 50,
        min_tpm: 5,
        alpha: state.deseqParams.alpha,
        lfc_cutoff: state.deseqParams.display_lfc_cutoff,
        functional_filter: [],
        exclude_fragile: true,
        ...overrides,
      });
      set({ validationShortlist: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runHousekeepingCheck: async (customCandidates = []) => {
    const state = get();
    if (!state.datasetSummary) return;
    set({
      busyTask: 'Auditing RT-qPCR housekeeping gene stability...',
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.runHousekeepingCheck({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult?.analysis_id ?? null,
        custom_candidates: customCandidates,
        cv_warning_threshold_pct: state.housekeepingOptions.cv_threshold_pct,
        lfc_warning_threshold: state.housekeepingOptions.lfc_threshold,
        padj_warning_threshold: 0.05,
      });
      set({ housekeepingResult: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  ensureContrastAnalysis: async (contrast) => {
    const state = get();
    if (!state.datasetSummary) return null;
    const existing = state.contrastAnalyses[contrast.id];
    if (existing) return existing;
    if (state.deseqResult && state.deseqResult.contrast.id === contrast.id) {
      set((s) => ({
        contrastAnalyses: {
          ...s.contrastAnalyses,
          [contrast.id]: state.deseqResult!,
        },
      }));
      return state.deseqResult;
    }
    set({
      busyTask: `Fitting DESeq2 contrast: ${contrast.treatment} vs ${contrast.control}...`,
      errorBanner: null,
    });
    try {
      const excluded = state.sampleMetadata
        .filter((s) => s.excluded)
        .map((s) => s.sample_id);
      const res = await sidecarApi.runDeseq({
        dataset_id: state.datasetSummary.dataset_id,
        contrast,
        fit_mode: state.deseqParams.fit_mode,
        design_formula: state.deseqParams.design_formula,
        excluded_samples: excluded,
        sample_metadata_overrides: state.sampleMetadata,
        min_count: state.exploratoryParams.min_count,
        min_samples: state.exploratoryParams.min_samples,
        alpha: state.deseqParams.alpha,
        lfc_threshold: state.deseqParams.lfc_threshold,
        display_lfc_cutoff: state.deseqParams.display_lfc_cutoff,
        independent_filtering: state.deseqParams.independent_filtering,
        cooks_filter: state.deseqParams.cooks_filter,
        compute_shrinkage: state.deseqParams.compute_shrinkage,
        flip_contrast: false,
        engine: state.deseqParams.engine ?? 'pydeseq2',
        r_runtime: state.deseqParams.r_runtime ?? 'auto',
        r_docker_image: state.deseqParams.r_docker_image ?? null,
      });
      set((s) => ({
        contrastAnalyses: { ...s.contrastAnalyses, [contrast.id]: res },
        busyTask: null,
      }));
      return res;
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  runQuadrantCompare: async (analysisIdA, analysisIdB) => {
    const state = get();
    if (!state.datasetSummary) return;
    set({
      busyTask: 'Computing 4-Quadrant multi-contrast comparison...',
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.compareQuadrant({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id_a: analysisIdA,
        analysis_id_b: analysisIdB,
        alpha: state.quadrantOptions.alpha,
        lfc_cutoff: state.quadrantOptions.lfc_cutoff,
        use_shrunk_lfc: state.volcanoOptions.use_shrunk_lfc,
        top_n_labels: state.quadrantOptions.top_n_labels,
      });
      set({ quadrantResult: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  runContrastOverlap: async (analysisIds, directionFilter) => {
    const state = get();
    if (!state.datasetSummary || analysisIds.length < 2) return;
    const dir = directionFilter ?? 'All';
    set({
      busyTask: 'Computing multi-contrast DEG overlap sets...',
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.compareOverlap({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_ids: analysisIds,
        direction_filter: dir,
        alpha: state.deseqParams.alpha,
        lfc_cutoff: state.deseqParams.display_lfc_cutoff,
      });
      set({ overlapResult: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  fetchReviewerDefense: async (repositoryAccession = null) => {
    const state = get();
    if (!state.datasetSummary) return;
    set({
      busyTask: 'Generating Reviewer #2 Defense Card & Availability statements...',
      errorBanner: null,
    });
    try {
      const res = await sidecarApi.exportReviewerDefense({
        dataset_id: state.datasetSummary.dataset_id,
        analysis_id: state.deseqResult?.analysis_id ?? null,
        gsea_id: state.gseaResult?.gsea_id ?? null,
        repository_accession: repositoryAccession,
      });
      set({ reviewerDefense: res, busyTask: null });
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  highlightTfRegulonOnVolcano: (tfName, navigateToVolcano = false) => {
    set((s) => {
      if (!tfName) {
        return {
          activeTfRegulonHighlight: null,
          volcanoOptions: {
            ...s.volcanoOptions,
            label_mode:
              s.volcanoOptions.label_mode === 'tf_regulon'
                ? 'top_n_pi'
                : s.volcanoOptions.label_mode,
            highlight_tf_name: null,
            tf_regulon_targets: null,
          },
        };
      }
      const tfRow = s.mechanismsActivity?.tf_activities.find(
        (t) => t.tf_name.toLowerCase() === tfName.toLowerCase()
      );
      return {
        activeTfRegulonHighlight: tfRow?.tf_name ?? tfName,
        volcanoOptions: {
          ...s.volcanoOptions,
          label_mode: 'tf_regulon',
          highlight_tf_name: tfRow?.tf_name ?? tfName,
          tf_regulon_targets: tfRow?.targets ?? null,
        },
        ...(navigateToVolcano
          ? { activeSection: 'differential' as const, activeDeChartTab: 'volcano' as const }
          : {}),
      };
    });
  },

  setPhase2ChartStyle: (chartId, patch) => {
    set((state) => ({
      phase2ChartStyles: {
        ...state.phase2ChartStyles,
        [chartId]: {
          ...state.phase2ChartStyles[chartId],
          ...patch,
        },
      },
    }));
  },

  setChartStyle: (chartId, patch) => {
    set((state) => ({
      chartStyles: {
        ...state.chartStyles,
        [chartId]: {
          ...state.chartStyles[chartId],
          ...patch,
        },
      },
    }));
  },

  applyStyleToAllCharts: (patch) => {
    set((state) => {
      const next = { ...state.chartStyles };
      for (const key of Object.keys(next) as ChartTypeId[]) {
        next[key] = { ...next[key], ...patch };
      }
      const nextP3 = { ...state.phase3ChartStyles };
      for (const key of Object.keys(nextP3) as Phase3ChartTypeId[]) {
        nextP3[key] = { ...nextP3[key], ...patch };
      }
      return { chartStyles: next, phase3ChartStyles: nextP3 };
    });
  },

  applyJournalPreset: (chartId, presetId) => {
    const preset = JOURNAL_PRESETS[presetId];
    set((state) => {
      const current = state.chartStyles[chartId];
      const nextLabel =
        preset.panel_label_case === 'upper'
          ? current.panel_label.toUpperCase()
          : current.panel_label.toLowerCase();
      return {
        chartStyles: {
          ...state.chartStyles,
          [chartId]: {
            ...current,
            journal_preset: presetId,
            width_mm: preset.width_mm,
            height_mm: preset.height_mm,
            panel_label: nextLabel,
          },
        },
      };
    });
  },

  updatePcaOptions: (patch) =>
    set((s) => ({ pcaOptions: { ...s.pcaOptions, ...patch } })),
  updateMaOptions: (patch) =>
    set((s) => ({ maOptions: { ...s.maOptions, ...patch } })),
  updateVolcanoOptions: (patch) =>
    set((s) => ({ volcanoOptions: { ...s.volcanoOptions, ...patch } })),
  updateHeatmapOptions: (patch) =>
    set((s) => ({
      heatmapOptions: { ...s.heatmapOptions, ...patch },
      staleFlags: { ...s.staleFlags, heatmap: true },
    })),
  updateGseaDotplotOptions: (patch) =>
    set((s) => ({ gseaDotplotOptions: { ...s.gseaDotplotOptions, ...patch } })),
  updateGseaMountainOptions: (patch) =>
    set((s) => ({
      gseaMountainOptions: { ...s.gseaMountainOptions, ...patch },
    })),
  updateBeeswarmOptions: (patch) =>
    set((s) => ({
      beeswarmOptions: { ...s.beeswarmOptions, ...patch },
      staleFlags:
        patch.unit !== undefined && patch.unit !== s.beeswarmOptions.unit
          ? { ...s.staleFlags, beeswarm: true }
          : s.staleFlags,
    })),
  setSelectedPathways: (pathwayIds) =>
    set((s) => ({
      selectedPathways: pathwayIds,
      gseaMountainOptions: { ...s.gseaMountainOptions, pathway_ids: pathwayIds },
    })),

  updateQuadrantOptions: (patch) =>
    set((s) => ({ quadrantOptions: { ...s.quadrantOptions, ...patch } })),
  updateTfLollipopOptions: (patch) =>
    set((s) => ({ tfLollipopOptions: { ...s.tfLollipopOptions, ...patch } })),
  updateEnrichmentMapOptions: (patch) =>
    set((s) => ({ enrichmentMapOptions: { ...s.enrichmentMapOptions, ...patch } })),
  updateCnetplotOptions: (patch) =>
    set((s) => ({ cnetplotOptions: { ...s.cnetplotOptions, ...patch } })),
  updateOraDotplotOptions: (patch) =>
    set((s) => ({ oraDotplotOptions: { ...s.oraDotplotOptions, ...patch } })),
  updateHousekeepingOptions: (patch) =>
    set((s) => ({ housekeepingOptions: { ...s.housekeepingOptions, ...patch } })),
  updateOverlapOptions: (patch) =>
    set((s) => ({ overlapOptions: { ...s.overlapOptions, ...patch } })),

  setActiveLayoutId: (activeLayoutId) => set({ activeLayoutId }),

  addMultiPanelLayout: (presetId, name) => {
    const next = createPresetMultiPanelLayout(presetId, name);
    set((s) => ({
      multiPanelLayouts: [...s.multiPanelLayouts, next],
      activeLayoutId: next.layout_id,
    }));
  },

  updateMultiPanelLayout: (layoutId, patch) => {
    set((s) => ({
      multiPanelLayouts: s.multiPanelLayouts.map((l) =>
        l.layout_id === layoutId ? { ...l, ...patch } : l
      ),
    }));
  },

  removeMultiPanelLayout: (layoutId) => {
    set((s) => {
      const remaining = s.multiPanelLayouts.filter((l) => l.layout_id !== layoutId);
      const ensured =
        remaining.length > 0 ? remaining : createDefaultMultiPanelLayouts();
      return {
        multiPanelLayouts: ensured,
        activeLayoutId:
          s.activeLayoutId === layoutId ? ensured[0].layout_id : s.activeLayoutId,
      };
    });
  },

  updateLayoutSlot: (layoutId, slotId, patch) => {
    set((s) => ({
      multiPanelLayouts: s.multiPanelLayouts.map((l) =>
        l.layout_id === layoutId
          ? {
              ...l,
              panels: l.panels.map((p) =>
                p.slot_id === slotId ? { ...p, ...patch } : p
              ),
            }
          : l
      ),
    }));
  },

  addLayoutSlot: (layoutId, slot) => {
    set((s) => ({
      multiPanelLayouts: s.multiPanelLayouts.map((l) => {
        if (l.layout_id !== layoutId) return l;
        const idx = l.panels.length;
        const letter = String.fromCharCode(97 + (idx % 26));
        const tag = l.panel_tag_style === 'upper_bold' ? letter.toUpperCase() : letter;
        const newSlot: MultiPanelPanelSlot = {
          slot_id: slot.slot_id ?? `slot_${Date.now()}_${idx}`,
          panel_tag: slot.panel_tag ?? tag,
          chart_type: slot.chart_type ?? 'volcano',
          title_override: slot.title_override ?? null,
          x_mm: slot.x_mm ?? 2 + (idx % 2) * 88,
          y_mm: slot.y_mm ?? 2 + Math.floor(idx / 2) * 65,
          width_mm: slot.width_mm ?? 86,
          height_mm: slot.height_mm ?? 62,
          style_override: slot.style_override ?? null,
        };
        return { ...l, panels: [...l.panels, newSlot] };
      }),
    }));
  },

  removeLayoutSlot: (layoutId, slotId) => {
    set((s) => ({
      multiPanelLayouts: s.multiPanelLayouts.map((l) =>
        l.layout_id === layoutId
          ? { ...l, panels: l.panels.filter((p) => p.slot_id !== slotId) }
          : l
      ),
    }));
  },

  reorderLayoutSlots: (layoutId, fromIndex, toIndex) => {
    set((s) => ({
      multiPanelLayouts: s.multiPanelLayouts.map((l) => {
        if (l.layout_id !== layoutId) return l;
        if (
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= l.panels.length ||
          toIndex >= l.panels.length ||
          fromIndex === toIndex
        ) {
          return l;
        }
        const nextPanels = [...l.panels];
        const [moved] = nextPanels.splice(fromIndex, 1);
        nextPanels.splice(toIndex, 0, moved);
        // Swap geometric slots or re-tag sequentially
        const retagged = nextPanels.map((p, idx) => {
          const letter = String.fromCharCode(97 + (idx % 26));
          return {
            ...p,
            panel_tag:
              l.panel_tag_style === 'upper_bold' ? letter.toUpperCase() : letter,
          };
        });
        return { ...l, panels: retagged };
      }),
    }));
  },

  // -------------------------------------------------------------------------
  // Phase 3 Upstream Pipeline, Env Doctor, Ref Manager & R Bridge Actions
  // -------------------------------------------------------------------------

  checkEnvironmentDoctor: async () => {
    if (typeof window === 'undefined' || !window.seqanalyst?.envDoctorCheck) {
      return null;
    }
    set({ envDoctorLoading: true });
    try {
      const report = await window.seqanalyst.envDoctorCheck();
      set((state) => {
        const currentProfileValid = report.availableProfiles.includes(
          state.pipelineConfig.profile
        );
        const nextProfile =
          !currentProfileValid && report.recommendedProfile
            ? report.recommendedProfile
            : state.pipelineConfig.profile;
        const nextCpu =
          report.cpuCount > 0
            ? Math.max(1, report.cpuCount)
            : state.pipelineConfig.cpu_budget;
        const nextRam =
          report.totalRamMb > 0
            ? Math.max(2048, Math.floor(report.totalRamMb * 0.8))
            : state.pipelineConfig.ram_budget_mb;
        return {
          envDoctorReport: report,
          envDoctorLoading: false,
          pipelineConfig: {
            ...state.pipelineConfig,
            profile: nextProfile,
            cpu_budget: nextCpu,
            ram_budget_mb: nextRam,
            use_wsl2:
              state.pipelineConfig.use_wsl2 || Boolean(report.wsl2?.nextflowInWsl),
            wsl2_distro:
              state.pipelineConfig.wsl2_distro ?? report.wsl2?.defaultDistro ?? null,
          },
        };
      });
      await get().previewPipelineResourcePlan();
      return report;
    } catch (err) {
      set({
        envDoctorLoading: false,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  scanFastqFiles: async (paths) => {
    if (typeof window === 'undefined' || !window.seqanalyst?.fastqScanPair) {
      return null;
    }
    if (!paths || paths.length === 0) return null;
    set({ busyTask: 'Scanning & auto-pairing FASTQ files...', errorBanner: null });
    try {
      const res = await window.seqanalyst.fastqScanPair(paths);
      const rawPaths = Array.from(
        new Set(
          res.rows.flatMap((r) => [r.fastq_1, r.fastq_2].filter(Boolean))
        )
      );
      set((state) => ({
        fastqScanResult: res,
        fastqRows: res.rows,
        rawFastqPaths: rawPaths,
        pipelineConfig: {
          ...state.pipelineConfig,
          samples: res.rows,
        },
        busyTask: null,
      }));
      await get().previewPipelineResourcePlan();
      return res;
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  updateFastqRow: (rowIndexOrSampleId, patch) => {
    set((state) => {
      const nextRows = state.fastqRows.map((r, idx) =>
        typeof rowIndexOrSampleId === 'number'
          ? idx === rowIndexOrSampleId
            ? { ...r, ...patch }
            : r
          : r.sample_id === rowIndexOrSampleId
          ? { ...r, ...patch }
          : r
      );
      const rawPaths = Array.from(
        new Set(
          nextRows.flatMap((r) => [r.fastq_1, r.fastq_2].filter(Boolean))
        )
      );
      return {
        fastqRows: nextRows,
        rawFastqPaths: rawPaths,
        pipelineConfig: {
          ...state.pipelineConfig,
          samples: nextRows,
        },
      };
    });
  },

  removeFastqRow: (rowIndexOrSampleId) => {
    set((state) => {
      const nextRows = state.fastqRows.filter((r, idx) =>
        typeof rowIndexOrSampleId === 'number'
          ? idx !== rowIndexOrSampleId
          : r.sample_id !== rowIndexOrSampleId
      );
      const rawPaths = Array.from(
        new Set(
          nextRows.flatMap((r) => [r.fastq_1, r.fastq_2].filter(Boolean))
        )
      );
      return {
        fastqRows: nextRows,
        rawFastqPaths: rawPaths,
        pipelineConfig: {
          ...state.pipelineConfig,
          samples: nextRows,
        },
      };
    });
    void get().previewPipelineResourcePlan();
  },

  clearFastqRows: () => {
    set((state) => ({
      fastqScanResult: null,
      fastqRows: [],
      rawFastqPaths: [],
      pipelineConfig: {
        ...state.pipelineConfig,
        samples: [],
      },
    }));
  },

  computeFastqMd5s: async (paths) => {
    if (typeof window === 'undefined' || !window.seqanalyst?.fastqComputeMd5) {
      return null;
    }
    const state = get();
    const targetPaths =
      paths && paths.length > 0
        ? paths
        : Array.from(
            new Set(
              state.fastqRows.flatMap((r) =>
                [r.fastq_1, r.fastq_2].filter(Boolean)
              )
            )
          );
    if (targetPaths.length === 0) return null;
    set({ busyTask: 'Computing FASTQ MD5 checksums for NCBI GEO...', errorBanner: null });
    try {
      const res = await window.seqanalyst.fastqComputeMd5(targetPaths);
      set((s) => {
        const mergedMd5s = { ...s.fastqMd5s, ...res.checksums };
        const updatedRows = s.fastqRows.map((r) => ({
          ...r,
          md5_1: mergedMd5s[r.fastq_1] ?? r.md5_1 ?? null,
          md5_2: r.fastq_2 ? mergedMd5s[r.fastq_2] ?? r.md5_2 ?? null : null,
        }));
        return {
          fastqMd5Result: res,
          fastqMd5s: mergedMd5s,
          fastqRows: updatedRows,
          pipelineConfig: {
            ...s.pipelineConfig,
            samples: updatedRows,
          },
          busyTask: null,
          toastMessage: `Computed MD5 checksums for ${Object.keys(res.checksums).length} FASTQ file(s).`,
        };
      });
      return res;
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  loadReferenceBundles: async () => {
    if (typeof window === 'undefined' || !window.seqanalyst?.refListBundles) {
      return [];
    }
    try {
      const bundles = await window.seqanalyst.refListBundles();
      set({ referenceBundles: bundles });
      return bundles;
    } catch {
      return [];
    }
  },

  downloadReferenceBundle: async (req) => {
    if (typeof window === 'undefined' || !window.seqanalyst?.refDownloadBundle) {
      return;
    }
    set({
      busyTask: `Downloading reference bundle (${req.bundle_id})...`,
      errorBanner: null,
    });
    try {
      const res = await window.seqanalyst.refDownloadBundle(req);
      if (!res.ok) {
        throw new Error(res.error || 'Reference bundle download failed');
      }
      set((state) => ({
        busyTask: null,
        pipelineConfig: {
          ...state.pipelineConfig,
          fasta_path: res.fasta_path ?? state.pipelineConfig.fasta_path,
          gtf_path: res.gtf_path ?? state.pipelineConfig.gtf_path,
        },
        toastMessage: `Reference bundle ready: ${req.bundle_id}`,
      }));
      if (res.gtf_path) {
        await get().checkTx2GeneCache({ gtf_path: res.gtf_path });
      }
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
    }
  },

  buildSalmonIndexAction: async (req) => {
    if (typeof window === 'undefined' || !window.seqanalyst?.refBuildSalmonIndex) {
      return null;
    }
    set({
      busyTask: `Building Salmon index (k=${req.kmer_size})...`,
      errorBanner: null,
    });
    try {
      const res = await window.seqanalyst.refBuildSalmonIndex(req);
      set((state) => ({
        salmonIndexResult: res,
        busyTask: null,
        pipelineConfig: res.ok
          ? { ...state.pipelineConfig, salmon_index_dir: res.index_dir }
          : state.pipelineConfig,
        errorBanner: res.ok ? null : res.error || 'Salmon index build failed',
        toastMessage: res.ok ? `Salmon index built → ${res.index_dir}` : null,
      }));
      return res;
    } catch (err) {
      set({
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  checkTx2GeneCache: async (req) => {
    if (typeof window === 'undefined' || !window.seqanalyst?.refCheckTx2GeneCache) {
      return null;
    }
    try {
      const status = await window.seqanalyst.refCheckTx2GeneCache(req);
      set({ tx2geneStatus: status });
      return status;
    } catch {
      return null;
    }
  },

  updatePipelineConfig: (patch) => {
    set((state) => ({
      pipelineConfig: { ...state.pipelineConfig, ...patch },
    }));
    if (
      patch.cpu_budget !== undefined ||
      patch.ram_budget_mb !== undefined ||
      patch.samples !== undefined
    ) {
      void get().previewPipelineResourcePlan();
    }
  },

  updateSalmonParams: (patch) => {
    set((state) => ({
      pipelineConfig: {
        ...state.pipelineConfig,
        salmon: { ...state.pipelineConfig.salmon, ...patch },
      },
    }));
    if (patch.ramLimitGb !== undefined) {
      void get().previewPipelineResourcePlan();
    }
  },

  updateNfCoreParams: (patch) => {
    set((state) => ({
      pipelineConfig: {
        ...state.pipelineConfig,
        nfcore: { ...state.pipelineConfig.nfcore, ...patch },
      },
    }));
  },

  previewPipelineResourcePlan: async (overrides) => {
    if (typeof window === 'undefined' || !window.seqanalyst?.pipelinePlanResources) {
      return null;
    }
    const state = get();
    const nFilesCount = state.fastqRows.reduce(
      (acc, r) => acc + (r.fastq_1 ? 1 : 0) + (r.fastq_2 ? 1 : 0),
      0
    );
    const req: ResourcePlanRequest = {
      cpuBudget: overrides?.cpuBudget ?? state.pipelineConfig.cpu_budget,
      ramBudgetMb: overrides?.ramBudgetMb ?? state.pipelineConfig.ram_budget_mb,
      nFiles: overrides?.nFiles ?? Math.max(1, nFilesCount),
      ramLimitGb:
        overrides?.ramLimitGb !== undefined
          ? overrides.ramLimitGb
          : state.pipelineConfig.salmon.ramLimitGb ?? null,
    };
    try {
      const plan = await window.seqanalyst.pipelinePlanResources(req);
      set({ resourcePlan: plan });
      return plan;
    } catch {
      return null;
    }
  },

  setAutoImportPipelineRun: (autoImportPipelineRun) =>
    set({ autoImportPipelineRun }),

  startPipelineRun: async (resume = false) => {
    if (typeof window === 'undefined' || !window.seqanalyst) {
      return null;
    }
    const state = get();
    const runId =
      resume && state.pipelineConfig.run_id
        ? state.pipelineConfig.run_id
        : state.pipelineConfig.run_id || `run_${Date.now()}`;
    const cfg: PipelineRunConfig = {
      ...state.pipelineConfig,
      run_id: runId,
      resume,
      samples: state.fastqRows,
    };
    set({
      pipelineConfig: cfg,
      pipelineStatus: 'running',
      pipelineLogs: resume ? state.pipelineLogs : [],
      pipelineTelemetry: resume ? state.pipelineTelemetry : [],
      pipelineStageStatuses: resume ? state.pipelineStageStatuses : [],
      lastHandedOffRunId: null,
      handoffInFlightRunId: null,
      errorBanner: null,
    });
    try {
      const summary = resume
        ? await window.seqanalyst.pipelineResume(cfg)
        : await window.seqanalyst.pipelineStart(cfg);
      set({
        pipelineRunSummary: summary,
        pipelineStatus: summary.status,
        salmonMappingStats:
          summary.mapping_stats?.length > 0
            ? summary.mapping_stats
            : get().salmonMappingStats,
        pipelineStageStatuses: summary.stage_statuses ?? [],
      });
      if (summary.status === 'completed') {
        if (summary.multiqc_report_path) {
          void get().loadMultiqcReport(summary.multiqc_report_path);
        }
        if (
          get().autoImportPipelineRun &&
          !cfg.dry_run &&
          get().lastHandedOffRunId !== summary.run_id &&
          get().handoffInFlightRunId !== summary.run_id
        ) {
          await get().importCompletedPipelineRun();
        }
      } else if (summary.status === 'failed' && summary.error) {
        set({ errorBanner: summary.error });
      }
      return summary;
    } catch (err) {
      set({
        pipelineStatus: 'failed',
        errorBanner: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  cancelPipelineRun: async () => {
    if (typeof window === 'undefined' || !window.seqanalyst?.pipelineCancel) {
      return;
    }
    const runId =
      get().pipelineRunSummary?.run_id || get().pipelineConfig.run_id || '';
    try {
      const res = await window.seqanalyst.pipelineCancel(runId);
      if (res?.ok) {
        set({ pipelineStatus: 'cancelled' });
      }
    } catch (err) {
      set({ errorBanner: err instanceof Error ? err.message : String(err) });
    }
  },

  clearPipelineLogs: () => set({ pipelineLogs: [] }),

  loadMultiqcReport: async (reportPath) => {
    if (typeof window === 'undefined' || !window.seqanalyst?.pipelineReadMultiqc) {
      return null;
    }
    try {
      const res = await window.seqanalyst.pipelineReadMultiqc(reportPath);
      set({ multiqcReport: res });
      return res;
    } catch (err) {
      set({ errorBanner: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  initPipelineEventListeners: () => {
    if (typeof window === 'undefined' || !window.seqanalyst) {
      return () => {};
    }
    const unsubLog = window.seqanalyst.onPipelineLog((entry) => {
      set((s) => ({
        pipelineLogs: [...s.pipelineLogs.slice(-1999), entry],
      }));
    });
    const unsubTel = window.seqanalyst.onPipelineTelemetry((point) => {
      set((s) => ({
        pipelineTelemetry: [...s.pipelineTelemetry.slice(-299), point],
        pipelineStageStatuses:
          point.stage_statuses && point.stage_statuses.length > 0
            ? point.stage_statuses
            : s.pipelineStageStatuses,
      }));
    });
    const unsubStatus = window.seqanalyst.onPipelineStatus((evt) => {
      set((s) => ({
        pipelineStatus: evt.status,
        pipelineRunSummary: evt.summary ?? s.pipelineRunSummary,
        salmonMappingStats:
          evt.summary?.mapping_stats && evt.summary.mapping_stats.length > 0
            ? evt.summary.mapping_stats
            : s.salmonMappingStats,
        pipelineStageStatuses:
          evt.summary?.stage_statuses ?? s.pipelineStageStatuses,
        errorBanner:
          evt.status === 'failed' && evt.error ? evt.error : s.errorBanner,
      }));
      if (evt.status === 'completed' && evt.summary) {
        if (evt.summary.multiqc_report_path) {
          void get().loadMultiqcReport(evt.summary.multiqc_report_path);
        }
        if (
          get().autoImportPipelineRun &&
          !get().pipelineConfig.dry_run &&
          get().lastHandedOffRunId !== evt.summary.run_id &&
          get().handoffInFlightRunId !== evt.summary.run_id
        ) {
          void get().importCompletedPipelineRun();
        }
      }
    });
    const unsubRef = window.seqanalyst.onRefProgress((prog) => {
      set((s) => ({
        refDownloadProgress: prog,
        pipelineConfig:
          prog.stage === 'done'
            ? {
                ...s.pipelineConfig,
                fasta_path: prog.fasta_path ?? s.pipelineConfig.fasta_path,
                gtf_path: prog.gtf_path ?? s.pipelineConfig.gtf_path,
                salmon_index_dir:
                  prog.index_dir ?? s.pipelineConfig.salmon_index_dir,
              }
            : s.pipelineConfig,
      }));
    });
    return () => {
      unsubLog();
      unsubTel();
      unsubStatus();
      unsubRef();
    };
  },

  refreshRBridgeStatus: async (rRuntime, rDockerImage) => {
    try {
      const mode = rRuntime ?? get().deseqParams.r_runtime ?? 'auto';
      const img =
        rDockerImage !== undefined
          ? rDockerImage
          : get().deseqParams.r_docker_image ?? null;
      const status = await sidecarApi.rBridgeStatus(mode, img);
      set({ rBridgeStatus: status });
      return status;
    } catch {
      return null;
    }
  },

  setPhase3ChartStyle: (chartId, patch) => {
    set((state) => ({
      phase3ChartStyles: {
        ...state.phase3ChartStyles,
        [chartId]: {
          ...state.phase3ChartStyles[chartId],
          ...patch,
        },
      },
    }));
  },

  updateSalmonMappingOptions: (patch) => {
    set((s) => ({
      salmonMappingOptions: { ...s.salmonMappingOptions, ...patch },
    }));
  },

  importCompletedPipelineRun: async (overrides) => {
    const state = get();
    const summary = state.pipelineRunSummary;
    const outputDir =
      overrides?.outdir?.trim() ||
      summary?.outdir ||
      state.pipelineConfig.outdir.trim();
    if (!outputDir) return null;

    const runId = summary?.run_id || `import_${outputDir}`;
    if (
      !overrides?.force &&
      (state.lastHandedOffRunId === runId ||
        state.handoffInFlightRunId === runId)
    ) {
      return state.datasetSummary;
    }

    const prevHandedOffRunId = state.lastHandedOffRunId;
    const sampleMetadataOverrides: SampleMetadataRow[] = state.fastqRows.map(
      (r) => ({
        sample_id: r.sample_id,
        condition: r.condition || 'Control',
        batch: r.batch ?? null,
        sex: r.sex ?? 'Unknown',
        replicate: null,
        excluded: false,
        extra_factors: {},
      })
    );

    const rawFastqPaths = Array.from(
      new Set([
        ...state.rawFastqPaths,
        ...state.fastqRows.flatMap((r) => [r.fastq_1, r.fastq_2].filter(Boolean)),
      ])
    );

    set({
      handoffInFlightRunId: runId,
      lastHandedOffRunId: runId,
      busyTask: 'Importing upstream pipeline outputs into Scorecard & DESeq2...',
      errorBanner: null,
    });

    try {
      const imported = await sidecarApi.importPipelineRun({
        output_dir: outputDir,
        mode: overrides?.mode ?? summary?.mode ?? state.pipelineConfig.mode,
        gtf_path:
          overrides?.gtf_path !== undefined
            ? overrides.gtf_path
            : state.pipelineConfig.gtf_path ?? null,
        species: overrides?.species ?? state.pipelineConfig.species,
        counts_from_abundance: 'lengthScaledTPM',
        strip_ensembl_version: true,
        sample_metadata:
          sampleMetadataOverrides.length > 0 ? sampleMetadataOverrides : null,
        raw_fastq_paths: rawFastqPaths,
        fastq_md5s: state.fastqMd5s,
        pipeline_config: state.pipelineConfig,
      });

      const hasBatches = imported.batches.length > 1;
      const defaultFormula = hasBatches ? '~ batch + condition' : '~ condition';
      const defaultContrast = imported.available_contrasts[0] ?? null;
      const mergedStats =
        imported.salmon_mapping_stats && imported.salmon_mapping_stats.length > 0
          ? imported.salmon_mapping_stats
          : summary?.mapping_stats ?? state.salmonMappingStats;

      set({
        handoffInFlightRunId: null,
        lastHandedOffRunId: runId,
        datasetSummary: imported,
        projectName: imported.name,
        sampleMetadata: imported.samples,
        activeContrast: defaultContrast,
        deseqParams: {
          ...state.deseqParams,
          design_formula: defaultFormula,
        },
        gseaParams: {
          ...DEFAULT_GSEA_PARAMS,
          collection_id: defaultGseaCollectionForSpecies(imported.species),
        },
        salmonMappingStats: mergedStats,
        upstreamProvenance: imported.upstream_pipeline ?? state.upstreamProvenance,
        rawFastqPaths:
          imported.raw_fastq_paths && imported.raw_fastq_paths.length > 0
            ? imported.raw_fastq_paths
            : rawFastqPaths,
        fastqMd5s:
          imported.fastq_md5s && Object.keys(imported.fastq_md5s).length > 0
            ? imported.fastq_md5s
            : state.fastqMd5s,
        exploratoryResult: null,
        deseqResult: null,
        degHeatmapResult: null,
        gseaResult: null,
        gseaMountainCurves: {},
        beeswarmExpression: null,
        selectedGenes: [],
        beeswarmDrawerOpen: false,
        selectedPathways: [],
        healthScorecard: null,
        deseqDiagnostics: null,
        gseaCollapse: null,
        gseaCollapseMode: false,
        oraResult: null,
        mechanismsActivity: null,
        cellTypeResult: null,
        coexpressionResult: null,
        validationShortlist: null,
        housekeepingResult: null,
        quadrantResult: null,
        overlapResult: null,
        reviewerDefense: null,
        activeTfRegulonHighlight: null,
        contrastAnalyses: {},
        staleFlags: {
          exploratory: true,
          deseq: true,
          heatmap: true,
          gsea: true,
          beeswarm: false,
        },
        activeSection: 'health_scorecard',
        busyTask: null,
      });

      await get().refreshGseaCollections();
      await get().runExploratoryAnalysis();
      await get().runHealthScorecard(true);
      if (defaultContrast) {
        await get().runDeseqAnalysis();
      }
      set({
        toastMessage: `Imported upstream run (${imported.samples.length} samples, ${imported.n_genes_after_hygiene.toLocaleString()} genes) → Scorecard & DESeq2 ready.`,
      });
      return imported;
    } catch (err) {
      set((s) => ({
        handoffInFlightRunId:
          s.handoffInFlightRunId === runId ? null : s.handoffInFlightRunId,
        lastHandedOffRunId:
          s.lastHandedOffRunId === runId
            ? prevHandedOffRunId
            : s.lastHandedOffRunId,
        busyTask: null,
        errorBanner: err instanceof Error ? err.message : String(err),
      }));
      return null;
    }
  },

  toWorkspaceFile: (appVersion = '1.0.0') => {
    const s = get();
    return buildWorkspaceSnapshot({
      appVersion,
      projectName: s.projectName,
      datasetSummary: s.datasetSummary,
      sampleMetadata: s.sampleMetadata,
      activeContrast: s.activeContrast,
      deseqParams: s.deseqParams,
      gseaParams: s.gseaParams,
      chartStyles: s.chartStyles,
      selectedGenes: s.selectedGenes,
      selectedPathways: s.selectedPathways,
      cachedExploratory: s.exploratoryResult,
      cachedDeseq: s.deseqResult,
      cachedGsea: s.gseaResult,
      cachedHealthScorecard: s.healthScorecard,
      cachedMechanisms: s.mechanismsActivity,
      cachedHousekeeping: s.housekeepingResult,
      cachedShortlist: s.validationShortlist,
      phase2ChartStyles: s.phase2ChartStyles,
      multiPanelLayouts: s.multiPanelLayouts,
      upstreamPipeline: s.upstreamProvenance,
      rawFastqPaths: s.rawFastqPaths,
      fastqMd5s: s.fastqMd5s,
      salmonMappingStats: s.salmonMappingStats,
      upstreamPipelineConfig: s.pipelineConfig,
      phase3ChartStyles: s.phase3ChartStyles,
    });
  },

  exportWorkspaceZipBytes: async (appVersion = '1.0.0') => {
    const snapshot = get().toWorkspaceFile(appVersion);
    return serializeWorkspaceToZipBytes(snapshot);
  },

  importWorkspaceZipBytes: async (bytes) => {
    const ws = await deserializeWorkspaceFromZipBytes(bytes);
    await get().applyLoadedWorkspace(ws);
    return ws;
  },

  applyLoadedWorkspace: async (ws, filePath = null) => {
    const defaults = createDefaultChartStyles();
    const mergedStyles: Record<ChartTypeId, ChartStyleConfig> = {
      ...defaults,
    };
    for (const key of Object.keys(defaults) as ChartTypeId[]) {
      if (ws.chart_styles?.[key]) {
        mergedStyles[key] = { ...defaults[key], ...ws.chart_styles[key] };
      }
    }

    const p2Defaults = createDefaultPhase2ChartStyles();
    const mergedP2Styles: Record<Phase2ChartTypeId, ChartStyleConfig> = {
      ...p2Defaults,
    };
    for (const key of Object.keys(p2Defaults) as Phase2ChartTypeId[]) {
      if (ws.phase2_chart_styles?.[key]) {
        mergedP2Styles[key] = {
          ...p2Defaults[key],
          ...ws.phase2_chart_styles[key],
        };
      }
    }

    const layouts =
      ws.multi_panel_layouts && ws.multi_panel_layouts.length > 0
        ? ws.multi_panel_layouts
        : createDefaultMultiPanelLayouts();

    const p3Defaults = createDefaultPhase3ChartStyles();
    const mergedP3Styles: Record<Phase3ChartTypeId, ChartStyleConfig> = {
      ...p3Defaults,
    };
    for (const key of Object.keys(p3Defaults) as Phase3ChartTypeId[]) {
      if (ws.phase3_chart_styles?.[key]) {
        mergedP3Styles[key] = {
          ...p3Defaults[key],
          ...ws.phase3_chart_styles[key],
        };
      }
    }

    const defaultPipelineCfg = createDefaultPipelineConfig();
    const restoredPipelineConfig = ws.upstream_pipeline_config
      ? {
          ...defaultPipelineCfg,
          ...ws.upstream_pipeline_config,
          salmon: {
            ...defaultPipelineCfg.salmon,
            ...(ws.upstream_pipeline_config.salmon ?? {}),
          },
          nfcore: {
            ...defaultPipelineCfg.nfcore,
            ...(ws.upstream_pipeline_config.nfcore ?? {}),
          },
        }
      : defaultPipelineCfg;

    set((state) => ({
      projectName: ws.project_name || 'Restored Project',
      currentWorkspacePath: filePath ?? state.currentWorkspacePath,
      datasetSummary: ws.dataset_summary,
      sampleMetadata: ws.sample_metadata ?? [],
      activeContrast: ws.active_contrast,
      deseqParams: { ...DEFAULT_DESEQ_PARAMS, ...ws.deseq_params },
      gseaParams: { ...DEFAULT_GSEA_PARAMS, ...ws.gsea_params },
      chartStyles: mergedStyles,
      phase2ChartStyles: mergedP2Styles,
      phase3ChartStyles: mergedP3Styles,
      multiPanelLayouts: layouts,
      activeLayoutId: layouts[0].layout_id,
      upstreamProvenance:
        ws.upstream_pipeline ?? ws.dataset_summary?.upstream_pipeline ?? null,
      rawFastqPaths:
        ws.raw_fastq_paths && ws.raw_fastq_paths.length > 0
          ? ws.raw_fastq_paths
          : ws.dataset_summary?.raw_fastq_paths ?? [],
      fastqMd5s:
        ws.fastq_md5s && Object.keys(ws.fastq_md5s).length > 0
          ? ws.fastq_md5s
          : ws.dataset_summary?.fastq_md5s ?? {},
      salmonMappingStats:
        ws.salmon_mapping_stats && ws.salmon_mapping_stats.length > 0
          ? ws.salmon_mapping_stats
          : ws.dataset_summary?.salmon_mapping_stats ?? [],
      pipelineConfig: restoredPipelineConfig,
      fastqRows: restoredPipelineConfig.samples ?? [],
      selectedGenes: ws.selected_genes ?? [],
      selectedPathways: ws.selected_pathways ?? [],
      exploratoryResult: ws.cached_exploratory ?? null,
      deseqResult: ws.cached_deseq ?? null,
      gseaResult: ws.cached_gsea ?? null,
      healthScorecard: ws.cached_health_scorecard ?? null,
      mechanismsActivity: ws.cached_mechanisms ?? null,
      housekeepingResult: ws.cached_housekeeping ?? null,
      validationShortlist: ws.cached_shortlist ?? null,
      gseaMountainCurves: ws.cached_gsea?.top_curves ?? {},
      volcanoOptions: {
        ...state.volcanoOptions,
        padj_cutoff: ws.deseq_params?.alpha ?? DEFAULT_DESEQ_PARAMS.alpha,
        lfc_cutoff:
          ws.deseq_params?.display_lfc_cutoff ??
          DEFAULT_DESEQ_PARAMS.display_lfc_cutoff,
      },
      maOptions: {
        ...state.maOptions,
        padj_cutoff: ws.deseq_params?.alpha ?? DEFAULT_DESEQ_PARAMS.alpha,
        lfc_cutoff:
          ws.deseq_params?.display_lfc_cutoff ??
          DEFAULT_DESEQ_PARAMS.display_lfc_cutoff,
      },
      gseaDotplotOptions: {
        ...state.gseaDotplotOptions,
        padj_cutoff: ws.gsea_params?.padj_cutoff ?? DEFAULT_GSEA_PARAMS.padj_cutoff,
      },
      gseaMountainOptions: {
        ...state.gseaMountainOptions,
        pathway_ids: ws.selected_pathways ?? [],
      },
      beeswarmOptions: {
        ...state.beeswarmOptions,
        genes: ws.selected_genes ?? [],
      },
      staleFlags: {
        exploratory: false,
        deseq: false,
        heatmap: false,
        gsea: false,
        beeswarm: false,
      },
      activeSection: ws.cached_deseq
        ? 'differential'
        : ws.dataset_summary
        ? 'samples'
        : 'welcome',
    }));

    // Best-effort backend session restoration if sidecar is available
    try {
      await sidecarApi.restoreWorkspace({ workspace: ws });
    } catch {
      // Offline / unit-test mode without sidecar still restores UI cleanly
    }
  },

  resetWorkspace: () => {
    set({
      activeSection: 'welcome',
      activeDeChartTab: 'volcano',
      activeHealthTab: 'overview',
      activeDiagChartTab: 'dispersion',
      activePathwaysTab: 'gsea',
      activeGseaTab: 'dotplot',
      activeMechanismsTab: 'tf',
      activeMultiContrastTab: 'quadrant',
      activeValidationTab: 'shortlist',
      currentWorkspacePath: null,
      projectName: 'Untitled RNA-seq Project',
      datasetSummary: null,
      sampleMetadata: [],
      activeContrast: null,
      exploratoryParams: { ...DEFAULT_EXPLORATORY_PARAMS },
      deseqParams: { ...DEFAULT_DESEQ_PARAMS },
      gseaParams: { ...DEFAULT_GSEA_PARAMS },
      customGmtPath: null,
      exploratoryResult: null,
      deseqResult: null,
      degHeatmapResult: null,
      gseaResult: null,
      gseaMountainCurves: {},
      beeswarmExpression: null,
      selectedGenes: [],
      beeswarmDrawerOpen: false,
      selectedPathways: [],
      chartStyles: createDefaultChartStyles(),
      phase2ChartStyles: createDefaultPhase2ChartStyles(),
      multiPanelLayouts: createDefaultMultiPanelLayouts(),
      activeLayoutId: 'nature_183mm_4panel',
      healthScorecard: null,
      deseqDiagnostics: null,
      gseaCollapse: null,
      gseaCollapseMode: false,
      oraResult: null,
      mechanismsActivity: null,
      cellTypeResult: null,
      coexpressionResult: null,
      validationShortlist: null,
      housekeepingResult: null,
      quadrantResult: null,
      overlapResult: null,
      reviewerDefense: null,
      activeTfRegulonHighlight: null,
      contrastAnalyses: {},
      volcanoOptions: { ...DEFAULT_VOLCANO_OPTIONS },
      gseaDotplotOptions: { ...DEFAULT_GSEA_DOTPLOT_OPTIONS },
      envDoctorReport: null,
      envDoctorLoading: false,
      fastqScanResult: null,
      fastqRows: [],
      fastqMd5Result: null,
      rawFastqPaths: [],
      fastqMd5s: {},
      refDownloadProgress: null,
      tx2geneStatus: null,
      salmonIndexResult: null,
      pipelineConfig: createDefaultPipelineConfig(),
      resourcePlan: null,
      pipelineRunSummary: null,
      pipelineStatus: 'idle',
      pipelineLogs: [],
      pipelineTelemetry: [],
      pipelineStageStatuses: [],
      autoImportPipelineRun: true,
      lastHandedOffRunId: null,
      handoffInFlightRunId: null,
      multiqcReport: null,
      rBridgeStatus: null,
      upstreamProvenance: null,
      salmonMappingStats: [],
      phase3ChartStyles: createDefaultPhase3ChartStyles(),
      salmonMappingOptions: { ...DEFAULT_SALMON_MAPPING_OPTIONS },
      staleFlags: {
        exploratory: false,
        deseq: false,
        heatmap: false,
        gsea: false,
        beeswarm: false,
      },
      errorBanner: null,
      toastMessage: null,
    });
  },
}));
