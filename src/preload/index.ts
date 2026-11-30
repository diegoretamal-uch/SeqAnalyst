import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  EnvironmentDoctorReport,
  ExportFileResult,
  FastqMd5Result,
  FastqScanResult,
  FileDialogOptions,
  HealthResponse,
  IPC_CHANNELS,
  MultiqcReadResult,
  PipelineLogEntry,
  PipelineRunConfig,
  PipelineRunSummary,
  PipelineStatusEvent,
  PipelineTelemetryPoint,
  PreloadAPI,
  RecentWorkspaceEntry,
  ReferenceBundleSpec,
  ReferenceDownloadProgress,
  ReferenceDownloadRequest,
  ResourcePlan,
  ResourcePlanRequest,
  SalmonIndexRequest,
  SalmonIndexResult,
  SaveDialogOptions,
  SeqAnalystWorkspaceFile,
  SessionConfig,
  Tx2GeneCacheCheckRequest,
  Tx2GeneCacheStatus,
  Wsl2PathTranslationResult,
} from '@shared/types';

const api: PreloadAPI = {
  getSidecarConfig(): Promise<SessionConfig> {
    return ipcRenderer.invoke(IPC_CHANNELS.GET_SIDECAR_CONFIG);
  },

  checkSidecarHealth(): Promise<HealthResponse> {
    return ipcRenderer.invoke(IPC_CHANNELS.CHECK_SIDECAR_HEALTH);
  },

  openFileDialog(options: FileDialogOptions): Promise<string[] | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.OPEN_FILE_DIALOG, options);
  },

  saveFileDialog(options: SaveDialogOptions): Promise<string | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.SAVE_FILE_DIALOG, options);
  },

  openDirectoryDialog(title?: string): Promise<string | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.OPEN_DIRECTORY_DIALOG, title);
  },

  exportVectorPdf(
    svgContent: string,
    outputPath: string,
    widthMm: number,
    heightMm: number
  ): Promise<ExportFileResult> {
    return ipcRenderer.invoke(
      IPC_CHANNELS.EXPORT_VECTOR_PDF,
      svgContent,
      outputPath,
      widthMm,
      heightMm
    );
  },

  exportRasterImage(
    svgContent: string,
    outputPath: string,
    format: 'png' | 'tiff',
    widthMm: number,
    heightMm: number,
    dpi: 300 | 600 | 1200
  ): Promise<ExportFileResult> {
    return ipcRenderer.invoke(
      IPC_CHANNELS.EXPORT_RASTER_IMAGE,
      svgContent,
      outputPath,
      format,
      widthMm,
      heightMm,
      dpi
    );
  },

  writeTextFile(outputPath: string, content: string): Promise<ExportFileResult> {
    return ipcRenderer.invoke(IPC_CHANNELS.WRITE_TEXT_FILE, outputPath, content);
  },

  saveWorkspaceFile(
    outputPath: string,
    workspace: SeqAnalystWorkspaceFile
  ): Promise<ExportFileResult> {
    return ipcRenderer.invoke(
      IPC_CHANNELS.SAVE_WORKSPACE_FILE,
      outputPath,
      workspace
    );
  },

  loadWorkspaceFile(inputPath: string): Promise<SeqAnalystWorkspaceFile> {
    return ipcRenderer.invoke(IPC_CHANNELS.LOAD_WORKSPACE_FILE, inputPath);
  },

  getRecentWorkspaces(): Promise<RecentWorkspaceEntry[]> {
    return ipcRenderer.invoke(IPC_CHANNELS.GET_RECENT_WORKSPACES);
  },

  getAppVersion(): Promise<string> {
    return ipcRenderer.invoke(IPC_CHANNELS.GET_APP_VERSION);
  },

  getPlatform(): Promise<NodeJS.Platform> {
    return ipcRenderer.invoke(IPC_CHANNELS.GET_PLATFORM);
  },

  openPath(targetPath: string): Promise<ExportFileResult> {
    return ipcRenderer.invoke(IPC_CHANNELS.OPEN_PATH, targetPath);
  },

  copyToClipboard(text: string): Promise<{ ok: boolean }> {
    return ipcRenderer.invoke(IPC_CHANNELS.COPY_TO_CLIPBOARD, text);
  },

  envDoctorCheck(): Promise<EnvironmentDoctorReport> {
    return ipcRenderer.invoke(IPC_CHANNELS.ENV_DOCTOR_CHECK);
  },

  wsl2TranslatePath(
    inputPath: string,
    direction: 'win_to_wsl' | 'wsl_to_win'
  ): Promise<Wsl2PathTranslationResult> {
    return ipcRenderer.invoke(IPC_CHANNELS.WSL2_TRANSLATE_PATH, inputPath, direction);
  },

  fastqScanPair(paths: string[]): Promise<FastqScanResult> {
    return ipcRenderer.invoke(IPC_CHANNELS.FASTQ_SCAN_PAIR, paths);
  },

  fastqComputeMd5(paths: string[]): Promise<FastqMd5Result> {
    return ipcRenderer.invoke(IPC_CHANNELS.FASTQ_COMPUTE_MD5, paths);
  },

  refListBundles(): Promise<ReferenceBundleSpec[]> {
    return ipcRenderer.invoke(IPC_CHANNELS.REF_LIST_BUNDLES);
  },

  refDownloadBundle(req: ReferenceDownloadRequest): Promise<{
    ok: boolean;
    job_id: string;
    fasta_path?: string;
    gtf_path?: string;
    error?: string;
  }> {
    return ipcRenderer.invoke(IPC_CHANNELS.REF_DOWNLOAD_BUNDLE, req);
  },

  refBuildSalmonIndex(req: SalmonIndexRequest): Promise<SalmonIndexResult> {
    return ipcRenderer.invoke(IPC_CHANNELS.REF_BUILD_SALMON_INDEX, req);
  },

  refCheckTx2GeneCache(req: Tx2GeneCacheCheckRequest): Promise<Tx2GeneCacheStatus> {
    return ipcRenderer.invoke(IPC_CHANNELS.REF_CHECK_TX2GENE_CACHE, req);
  },

  pipelinePlanResources(req: ResourcePlanRequest): Promise<ResourcePlan> {
    return ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_PLAN_RESOURCES, req);
  },

  pipelineStart(config: PipelineRunConfig): Promise<PipelineRunSummary> {
    return ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_START, config);
  },

  pipelineResume(config: PipelineRunConfig): Promise<PipelineRunSummary> {
    return ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_RESUME, config);
  },

  pipelineCancel(runId: string): Promise<{ ok: boolean; run_id: string; message?: string }> {
    return ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_CANCEL, runId);
  },

  pipelineReadMultiqc(reportPath: string): Promise<MultiqcReadResult> {
    return ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_READ_MULTIQC, reportPath);
  },

  onPipelineLog(cb: (entry: PipelineLogEntry) => void): () => void {
    const listener = (_event: IpcRendererEvent, entry: PipelineLogEntry) => {
      cb(entry);
    };
    ipcRenderer.on(IPC_CHANNELS.PIPELINE_LOG_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.PIPELINE_LOG_EVENT, listener);
    };
  },

  onPipelineTelemetry(cb: (point: PipelineTelemetryPoint) => void): () => void {
    const listener = (_event: IpcRendererEvent, point: PipelineTelemetryPoint) => {
      cb(point);
    };
    ipcRenderer.on(IPC_CHANNELS.PIPELINE_TELEMETRY_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.PIPELINE_TELEMETRY_EVENT, listener);
    };
  },

  onPipelineStatus(cb: (evt: PipelineStatusEvent) => void): () => void {
    const listener = (_event: IpcRendererEvent, evt: PipelineStatusEvent) => {
      cb(evt);
    };
    ipcRenderer.on(IPC_CHANNELS.PIPELINE_STATUS_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.PIPELINE_STATUS_EVENT, listener);
    };
  },

  onRefProgress(cb: (prog: ReferenceDownloadProgress) => void): () => void {
    const listener = (_event: IpcRendererEvent, prog: ReferenceDownloadProgress) => {
      cb(prog);
    };
    ipcRenderer.on(IPC_CHANNELS.REF_PROGRESS_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.REF_PROGRESS_EVENT, listener);
    };
  },
};

contextBridge.exposeInMainWorld('seqanalyst', api);
contextBridge.exposeInMainWorld('seqanalystAPI', api);
