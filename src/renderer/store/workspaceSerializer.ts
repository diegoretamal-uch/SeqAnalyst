import JSZip from 'jszip';
import {
  ChartStyleConfig,
  ChartTypeId,
  ContrastSpec,
  DatasetSummary,
  DeseqParamsState,
  DeseqResult,
  ExploratoryResult,
  GseaParamsState,
  GseaResult,
  HealthScorecardResult,
  HousekeepingResult,
  MechanismsActivityResult,
  MultiPanelLayoutSpec,
  Phase2ChartTypeId,
  Phase3ChartTypeId,
  PipelineRunConfig,
  SalmonSampleMappingStat,
  SampleMetadataRow,
  SeqAnalystWorkspaceFile,
  UpstreamPipelineProvenance,
  ValidationShortlistResult,
} from '@shared/types';
import {
  createDefaultChartStyles,
  createDefaultMultiPanelLayouts,
  createDefaultPhase2ChartStyles,
  createDefaultPhase3ChartStyles,
  DEFAULT_DESEQ_PARAMS,
  DEFAULT_GSEA_PARAMS,
} from './defaults';

export const WORKSPACE_SCHEMA_VERSION = '1.0.0';

export interface WorkspaceBuildInput {
  appVersion?: string;
  projectName: string;
  datasetSummary: DatasetSummary | null;
  sampleMetadata: SampleMetadataRow[];
  activeContrast: ContrastSpec | null;
  deseqParams: DeseqParamsState;
  gseaParams: GseaParamsState;
  chartStyles: Partial<Record<ChartTypeId, ChartStyleConfig>>;
  selectedGenes: string[];
  selectedPathways: string[];
  cachedExploratory: ExploratoryResult | null;
  cachedDeseq: DeseqResult | null;
  cachedGsea: GseaResult | null;
  cachedHealthScorecard?: HealthScorecardResult | null;
  cachedMechanisms?: MechanismsActivityResult | null;
  cachedHousekeeping?: HousekeepingResult | null;
  cachedShortlist?: ValidationShortlistResult | null;
  phase2ChartStyles?: Partial<Record<Phase2ChartTypeId, ChartStyleConfig>>;
  multiPanelLayouts?: MultiPanelLayoutSpec[];
  upstreamPipeline?: UpstreamPipelineProvenance | null;
  rawFastqPaths?: string[];
  fastqMd5s?: Record<string, string>;
  salmonMappingStats?: SalmonSampleMappingStat[];
  upstreamPipelineConfig?: PipelineRunConfig | null;
  phase3ChartStyles?: Partial<Record<Phase3ChartTypeId, ChartStyleConfig>>;
}

export function buildWorkspaceSnapshot(
  input: WorkspaceBuildInput
): SeqAnalystWorkspaceFile {
  return {
    schema_version: WORKSPACE_SCHEMA_VERSION,
    app_version: input.appVersion ?? '1.0.0',
    saved_at_utc: new Date().toISOString(),
    project_name: input.projectName || input.datasetSummary?.name || 'Untitled Project',
    dataset_summary: input.datasetSummary,
    sample_metadata: input.sampleMetadata,
    active_contrast: input.activeContrast,
    deseq_params: input.deseqParams,
    gsea_params: input.gseaParams,
    chart_styles: input.chartStyles,
    selected_genes: input.selectedGenes,
    selected_pathways: input.selectedPathways,
    cached_exploratory: input.cachedExploratory,
    cached_deseq: input.cachedDeseq,
    cached_gsea: input.cachedGsea,
    cached_health_scorecard: input.cachedHealthScorecard ?? null,
    cached_mechanisms: input.cachedMechanisms ?? null,
    cached_housekeeping: input.cachedHousekeeping ?? null,
    cached_shortlist: input.cachedShortlist ?? null,
    phase2_chart_styles: input.phase2ChartStyles,
    multi_panel_layouts: input.multiPanelLayouts,
    upstream_pipeline: input.upstreamPipeline ?? null,
    raw_fastq_paths: Array.isArray(input.rawFastqPaths) ? input.rawFastqPaths : [],
    fastq_md5s:
      input.fastqMd5s && typeof input.fastqMd5s === 'object' && !Array.isArray(input.fastqMd5s)
        ? input.fastqMd5s
        : {},
    salmon_mapping_stats: Array.isArray(input.salmonMappingStats)
      ? input.salmonMappingStats
      : [],
    upstream_pipeline_config: input.upstreamPipelineConfig ?? null,
    phase3_chart_styles: input.phase3ChartStyles,
  };
}

export async function serializeWorkspaceToZipBytes(
  workspace: SeqAnalystWorkspaceFile
): Promise<Uint8Array> {
  const zip = new JSZip();
  const savedAt = workspace.saved_at_utc || new Date().toISOString();
  const normalized: SeqAnalystWorkspaceFile = {
    ...workspace,
    schema_version: workspace.schema_version || WORKSPACE_SCHEMA_VERSION,
    app_version: workspace.app_version || '1.0.0',
    saved_at_utc: savedAt,
  };

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        format: 'seqanalyst-bundle',
        schema_version: normalized.schema_version,
        app_version: normalized.app_version,
        saved_at_utc: savedAt,
        project_name: normalized.project_name,
        dataset_name: normalized.dataset_summary?.name ?? null,
        species: normalized.dataset_summary?.species ?? null,
        source_type: normalized.dataset_summary?.source_type ?? null,
        n_samples: normalized.sample_metadata.length,
      },
      null,
      2
    )
  );

  zip.file('workspace.json', JSON.stringify(normalized));

  zip.file(
    'provenance.json',
    JSON.stringify(
      {
        schema_version: normalized.schema_version,
        saved_at_utc: savedAt,
        active_contrast: normalized.active_contrast,
        deseq_params: normalized.deseq_params,
        gsea_params: normalized.gsea_params,
        excluded_samples: normalized.sample_metadata
          .filter((s) => s.excluded)
          .map((s) => s.sample_id),
        upstream_pipeline: normalized.upstream_pipeline ?? null,
        raw_fastq_paths: Array.isArray(normalized.raw_fastq_paths)
          ? normalized.raw_fastq_paths
          : [],
        fastq_md5s:
          normalized.fastq_md5s &&
          typeof normalized.fastq_md5s === 'object' &&
          !Array.isArray(normalized.fastq_md5s)
            ? normalized.fastq_md5s
            : {},
      },
      null,
      2
    )
  );

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

function mergeChartStyleMap<K extends string>(
  defaults: Record<K, ChartStyleConfig>,
  overrides?: Partial<Record<K, Partial<ChartStyleConfig>>> | null
): Record<K, ChartStyleConfig> {
  const merged = { ...defaults };
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return merged;
  }
  for (const key of Object.keys(defaults) as K[]) {
    const patch = overrides[key];
    if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
      merged[key] = { ...defaults[key], ...patch };
    }
  }
  return merged;
}

function validateAndNormalizeWorkspace(raw: unknown): SeqAnalystWorkspaceFile {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid .seqanalyst workspace payload: expected JSON object.');
  }
  const obj = raw as Partial<SeqAnalystWorkspaceFile>;
  if (typeof obj.schema_version !== 'string' || !obj.schema_version) {
    throw new Error('Invalid .seqanalyst workspace: missing schema_version.');
  }

  const defaultStyles = createDefaultChartStyles();
  const mergedStyles: Partial<Record<ChartTypeId, ChartStyleConfig>> =
    mergeChartStyleMap(defaultStyles, obj.chart_styles);

  const defaultPhase2Styles = createDefaultPhase2ChartStyles();
  const mergedPhase2Styles: Partial<Record<Phase2ChartTypeId, ChartStyleConfig>> =
    mergeChartStyleMap(defaultPhase2Styles, obj.phase2_chart_styles);

  const defaultPhase3Styles = createDefaultPhase3ChartStyles();
  const mergedPhase3Styles: Partial<Record<Phase3ChartTypeId, ChartStyleConfig>> =
    mergeChartStyleMap(defaultPhase3Styles, obj.phase3_chart_styles);

  const normalizedDatasetSummary: DatasetSummary | null =
    obj.dataset_summary &&
    typeof obj.dataset_summary === 'object' &&
    !Array.isArray(obj.dataset_summary)
      ? {
          ...obj.dataset_summary,
          raw_fastq_paths: Array.isArray(obj.dataset_summary.raw_fastq_paths)
            ? obj.dataset_summary.raw_fastq_paths
            : [],
          fastq_md5s:
            obj.dataset_summary.fastq_md5s &&
            typeof obj.dataset_summary.fastq_md5s === 'object' &&
            !Array.isArray(obj.dataset_summary.fastq_md5s)
              ? obj.dataset_summary.fastq_md5s
              : {},
          salmon_mapping_stats: Array.isArray(
            obj.dataset_summary.salmon_mapping_stats
          )
            ? obj.dataset_summary.salmon_mapping_stats
            : [],
        }
      : null;

  return {
    schema_version: obj.schema_version,
    app_version: obj.app_version ?? '1.0.0',
    saved_at_utc: obj.saved_at_utc ?? new Date().toISOString(),
    project_name: obj.project_name ?? 'Restored Workspace',
    dataset_summary: normalizedDatasetSummary,
    sample_metadata: Array.isArray(obj.sample_metadata) ? obj.sample_metadata : [],
    active_contrast: obj.active_contrast ?? null,
    deseq_params: {
      ...DEFAULT_DESEQ_PARAMS,
      ...(obj.deseq_params ?? {}),
    },
    gsea_params: {
      ...DEFAULT_GSEA_PARAMS,
      ...(obj.gsea_params ?? {}),
    },
    chart_styles: mergedStyles,
    selected_genes: Array.isArray(obj.selected_genes) ? obj.selected_genes : [],
    selected_pathways: Array.isArray(obj.selected_pathways)
      ? obj.selected_pathways
      : [],
    cached_exploratory: obj.cached_exploratory ?? null,
    cached_deseq: obj.cached_deseq ?? null,
    cached_gsea: obj.cached_gsea ?? null,
    cached_health_scorecard: obj.cached_health_scorecard ?? null,
    cached_mechanisms: obj.cached_mechanisms ?? null,
    cached_housekeeping: obj.cached_housekeeping ?? null,
    cached_shortlist: obj.cached_shortlist ?? null,
    phase2_chart_styles: mergedPhase2Styles,
    multi_panel_layouts:
      Array.isArray(obj.multi_panel_layouts) && obj.multi_panel_layouts.length > 0
        ? obj.multi_panel_layouts
        : createDefaultMultiPanelLayouts(),
    upstream_pipeline: obj.upstream_pipeline ?? null,
    raw_fastq_paths: Array.isArray(obj.raw_fastq_paths) ? obj.raw_fastq_paths : [],
    fastq_md5s:
      obj.fastq_md5s &&
      typeof obj.fastq_md5s === 'object' &&
      !Array.isArray(obj.fastq_md5s)
        ? obj.fastq_md5s
        : {},
    salmon_mapping_stats: Array.isArray(obj.salmon_mapping_stats)
      ? obj.salmon_mapping_stats
      : [],
    upstream_pipeline_config: obj.upstream_pipeline_config ?? null,
    phase3_chart_styles: mergedPhase3Styles,
  };
}

export async function deserializeWorkspaceFromZipBytes(
  input: Uint8Array | ArrayBuffer | string
): Promise<SeqAnalystWorkspaceFile> {
  if (typeof input === 'string') {
    return validateAndNormalizeWorkspace(JSON.parse(input));
  }

  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  if (!isZip) {
    const text = new TextDecoder('utf-8').decode(bytes);
    return validateAndNormalizeWorkspace(JSON.parse(text));
  }

  const zip = await JSZip.loadAsync(bytes);
  const entry = zip.file('workspace.json');
  if (!entry) {
    throw new Error('Invalid .seqanalyst archive: missing workspace.json.');
  }
  const text = await entry.async('string');
  return validateAndNormalizeWorkspace(JSON.parse(text));
}
