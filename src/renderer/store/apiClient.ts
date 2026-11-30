import {
  API_ROUTES,
  BatchExportRequest,
  BatchExportResult,
  CellTypeRequest,
  CellTypeResult,
  CodeExportResponse,
  CoexpressionRequest,
  CoexpressionResult,
  ContrastOverlapRequest,
  ContrastOverlapResult,
  DatasetSummary,
  DegHeatmapRequest,
  DegHeatmapResult,
  DeseqDiagnosticsRequest,
  DeseqDiagnosticsResult,
  DeseqRequest,
  DeseqResult,
  DetectedFileInfo,
  DetectFileRequest,
  ExploratoryRequest,
  ExploratoryResult,
  GeneExpressionRequest,
  GeneExpressionResult,
  GeoPackExportRequest,
  GeoPackExportResult,
  GseaCollapseRequest,
  GseaCollapseResult,
  GseaCollection,
  GseaMountainCurve,
  GseaMountainRequest,
  GseaRequest,
  GseaResult,
  HealthResponse,
  HealthScorecardRequest,
  HealthScorecardResult,
  HousekeepingRequest,
  HousekeepingResult,
  ImportExternalDERequest,
  ImportMatrixRequest,
  LayoutSourceDataRequest,
  LoadDemoRequest,
  ManuscriptTextResponse,
  MechanismsActivityRequest,
  MechanismsActivityResult,
  NextflowBundleExportRequest,
  NextflowBundleExportResponse,
  OraRequest,
  OraResult,
  PipelineRunImportRequest,
  QuadrantCompareRequest,
  QuadrantCompareResult,
  RBridgeStatusResponse,
  ReviewerDefenseRequest,
  ReviewerDefenseResponse,
  RRuntimeMode,
  SessionConfig,
  SourceDataResponse,
  Species,
  SubmissionExportRequest,
  SupplementaryExportRequest,
  SupplementaryExportResult,
  TximportRequest,
  ValidationShortlistRequest,
  ValidationShortlistResult,
  WorkspaceRestoreRequest,
} from '@shared/types';

export class SidecarApiError extends Error {
  readonly status: number;
  readonly route: string;

  constructor(message: string, status: number, route: string) {
    super(message);
    this.name = 'SidecarApiError';
    this.status = status;
    this.route = route;
  }
}

let overrideConfig: SessionConfig | null = null;

export function setSidecarConnectionOverride(config: SessionConfig | null): void {
  overrideConfig = config;
}

export async function resolveSidecarConfig(): Promise<SessionConfig> {
  if (overrideConfig) {
    return overrideConfig;
  }
  if (typeof window !== 'undefined' && window.seqanalyst) {
    return window.seqanalyst.getSidecarConfig();
  }
  throw new Error('SeqAnalyst preload bridge is unavailable.');
}

async function requestJson<TResponse>(
  route: string,
  method: 'GET' | 'POST',
  body?: unknown
): Promise<TResponse> {
  const cfg = await resolveSidecarConfig();
  const url = `${cfg.baseUrl.replace(/\/$/, '')}${route}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.token}`,
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const resp = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const payload = (await resp.json()) as { detail?: unknown; message?: string };
      if (typeof payload.detail === 'string') {
        detail = payload.detail;
      } else if (Array.isArray(payload.detail)) {
        detail = payload.detail.map((item) => JSON.stringify(item)).join('; ');
      } else if (payload.message) {
        detail = payload.message;
      }
    } catch {
      const text = await resp.text().catch(() => '');
      if (text) detail = text;
    }
    throw new SidecarApiError(detail, resp.status, route);
  }

  return (await resp.json()) as TResponse;
}

export const sidecarApi = {
  health(): Promise<HealthResponse> {
    return requestJson<HealthResponse>(API_ROUTES.HEALTH, 'GET');
  },

  detectFile(req: DetectFileRequest): Promise<DetectedFileInfo> {
    return requestJson<DetectedFileInfo>(API_ROUTES.IMPORT_DETECT, 'POST', req);
  },

  importTximport(req: TximportRequest): Promise<DatasetSummary> {
    return requestJson<DatasetSummary>(API_ROUTES.IMPORT_TXIMPORT, 'POST', req);
  },

  importMatrix(req: ImportMatrixRequest): Promise<DatasetSummary> {
    return requestJson<DatasetSummary>(API_ROUTES.IMPORT_MATRIX, 'POST', req);
  },

  importExternalDe(req: ImportExternalDERequest): Promise<DatasetSummary> {
    return requestJson<DatasetSummary>(API_ROUTES.IMPORT_EXTERNAL_DE, 'POST', req);
  },

  importDemo(req: LoadDemoRequest): Promise<DatasetSummary> {
    return requestJson<DatasetSummary>(API_ROUTES.IMPORT_DEMO, 'POST', req);
  },

  runExploratory(req: ExploratoryRequest): Promise<ExploratoryResult> {
    return requestJson<ExploratoryResult>(API_ROUTES.EXPLORATORY_RUN, 'POST', req);
  },

  runDeseq(req: DeseqRequest): Promise<DeseqResult> {
    return requestJson<DeseqResult>(API_ROUTES.DESEQ_RUN, 'POST', req);
  },

  runDegHeatmap(req: DegHeatmapRequest): Promise<DegHeatmapResult> {
    return requestJson<DegHeatmapResult>(API_ROUTES.HEATMAP_DEG, 'POST', req);
  },

  listGseaCollections(species?: Species): Promise<GseaCollection[]> {
    const query = species ? `?species=${encodeURIComponent(species)}` : '';
    return requestJson<GseaCollection[]>(
      `${API_ROUTES.GSEA_COLLECTIONS}${query}`,
      'GET'
    );
  },

  runGsea(req: GseaRequest): Promise<GseaResult> {
    return requestJson<GseaResult>(API_ROUTES.GSEA_RUN, 'POST', req);
  },

  getGseaMountain(req: GseaMountainRequest): Promise<GseaMountainCurve[]> {
    return requestJson<GseaMountainCurve[]>(API_ROUTES.GSEA_MOUNTAIN, 'POST', req);
  },

  getGeneExpression(req: GeneExpressionRequest): Promise<GeneExpressionResult> {
    return requestJson<GeneExpressionResult>(
      API_ROUTES.EXPRESSION_GENES,
      'POST',
      req
    );
  },

  exportSourceData(req: SubmissionExportRequest): Promise<SourceDataResponse> {
    return requestJson<SourceDataResponse>(
      API_ROUTES.EXPORT_SOURCE_DATA,
      'POST',
      req
    );
  },

  exportManuscriptText(
    req: SubmissionExportRequest
  ): Promise<ManuscriptTextResponse> {
    return requestJson<ManuscriptTextResponse>(
      API_ROUTES.EXPORT_MANUSCRIPT_TEXT,
      'POST',
      req
    );
  },

  exportScripts(req: SubmissionExportRequest): Promise<CodeExportResponse> {
    return requestJson<CodeExportResponse>(API_ROUTES.EXPORT_SCRIPTS, 'POST', req);
  },

  exportBatchZip(req: BatchExportRequest): Promise<BatchExportResult> {
    return requestJson<BatchExportResult>(
      API_ROUTES.EXPORT_BATCH_ZIP,
      'POST',
      req
    );
  },

  restoreWorkspace(
    req: WorkspaceRestoreRequest
  ): Promise<{ restored: boolean; dataset_id?: string | null }> {
    return requestJson<{ restored: boolean; dataset_id?: string | null }>(
      API_ROUTES.WORKSPACE_RESTORE,
      'POST',
      req
    );
  },

  // -------------------------------------------------------------------------
  // Phase 2 Routes (R1 - R4)
  // -------------------------------------------------------------------------

  getHealthScorecard(
    req: HealthScorecardRequest
  ): Promise<HealthScorecardResult> {
    return requestJson<HealthScorecardResult>(
      API_ROUTES.HEALTH_SCORECARD,
      'POST',
      req
    );
  },

  getDeseqDiagnostics(
    req: DeseqDiagnosticsRequest
  ): Promise<DeseqDiagnosticsResult> {
    return requestJson<DeseqDiagnosticsResult>(
      API_ROUTES.DESEQ_DIAGNOSTICS,
      'POST',
      req
    );
  },

  collapseGsea(req: GseaCollapseRequest): Promise<GseaCollapseResult> {
    return requestJson<GseaCollapseResult>(
      API_ROUTES.GSEA_COLLAPSE,
      'POST',
      req
    );
  },

  runOra(req: OraRequest): Promise<OraResult> {
    return requestJson<OraResult>(API_ROUTES.ORA_RUN, 'POST', req);
  },

  runMechanismsActivity(
    req: MechanismsActivityRequest
  ): Promise<MechanismsActivityResult> {
    return requestJson<MechanismsActivityResult>(
      API_ROUTES.MECHANISMS_ACTIVITY,
      'POST',
      req
    );
  },

  runCellTypeComposition(req: CellTypeRequest): Promise<CellTypeResult> {
    return requestJson<CellTypeResult>(
      API_ROUTES.MECHANISMS_CELLTYPE,
      'POST',
      req
    );
  },

  runCoexpression(req: CoexpressionRequest): Promise<CoexpressionResult> {
    return requestJson<CoexpressionResult>(
      API_ROUTES.MECHANISMS_COEXPRESSION,
      'POST',
      req
    );
  },

  runValidationShortlist(
    req: ValidationShortlistRequest
  ): Promise<ValidationShortlistResult> {
    return requestJson<ValidationShortlistResult>(
      API_ROUTES.VALIDATION_SHORTLIST,
      'POST',
      req
    );
  },

  runHousekeepingCheck(
    req: HousekeepingRequest
  ): Promise<HousekeepingResult> {
    return requestJson<HousekeepingResult>(
      API_ROUTES.VALIDATION_HOUSEKEEPING,
      'POST',
      req
    );
  },

  compareQuadrant(
    req: QuadrantCompareRequest
  ): Promise<QuadrantCompareResult> {
    return requestJson<QuadrantCompareResult>(
      API_ROUTES.COMPARE_QUADRANT,
      'POST',
      req
    );
  },

  compareOverlap(req: ContrastOverlapRequest): Promise<ContrastOverlapResult> {
    return requestJson<ContrastOverlapResult>(
      API_ROUTES.COMPARE_OVERLAP,
      'POST',
      req
    );
  },

  exportSupplementary(
    req: SupplementaryExportRequest
  ): Promise<SupplementaryExportResult> {
    return requestJson<SupplementaryExportResult>(
      API_ROUTES.EXPORT_SUPPLEMENTARY,
      'POST',
      req
    );
  },

  exportGeoPack(req: GeoPackExportRequest): Promise<GeoPackExportResult> {
    return requestJson<GeoPackExportResult>(
      API_ROUTES.EXPORT_GEO_PACK,
      'POST',
      req
    );
  },

  exportLayoutSourceData(
    req: LayoutSourceDataRequest
  ): Promise<SourceDataResponse> {
    return requestJson<SourceDataResponse>(
      API_ROUTES.EXPORT_LAYOUT_SOURCE_DATA,
      'POST',
      req
    );
  },

  exportReviewerDefense(
    req: ReviewerDefenseRequest
  ): Promise<ReviewerDefenseResponse> {
    return requestJson<ReviewerDefenseResponse>(
      API_ROUTES.EXPORT_REVIEWER_DEFENSE,
      'POST',
      req
    );
  },

  // -------------------------------------------------------------------------
  // Phase 3 Routes (Upstream Pipeline, R Bridge & Nextflow Bundle)
  // -------------------------------------------------------------------------

  rBridgeStatus(
    rRuntime?: RRuntimeMode,
    rDockerImage?: string | null
  ): Promise<RBridgeStatusResponse> {
    const params = new URLSearchParams();
    if (rRuntime) params.set('r_runtime', rRuntime);
    if (rDockerImage) params.set('r_docker_image', rDockerImage);
    const qs = params.toString();
    return requestJson<RBridgeStatusResponse>(
      `${API_ROUTES.R_BRIDGE_STATUS}${qs ? `?${qs}` : ''}`,
      'GET'
    );
  },

  importPipelineRun(req: PipelineRunImportRequest): Promise<DatasetSummary> {
    return requestJson<DatasetSummary>(
      API_ROUTES.IMPORT_PIPELINE_RUN,
      'POST',
      req
    );
  },

  exportNextflowBundle(
    req: NextflowBundleExportRequest
  ): Promise<NextflowBundleExportResponse> {
    return requestJson<NextflowBundleExportResponse>(
      API_ROUTES.EXPORT_NEXTFLOW_BUNDLE,
      'POST',
      req
    );
  },
};
