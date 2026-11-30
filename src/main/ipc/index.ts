import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import JSZip from 'jszip';
import {
  API_ROUTES,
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
import {
  buildSalmonIndex,
  checkTx2GeneCacheStatus,
  computeFastqMd5s,
  downloadReferenceBundle,
  listReferenceBundles,
  pipelineRunner,
  planPipelineResources,
  readMultiqcHtml,
  runEnvironmentDoctor,
  scanAndPairFastqs,
  translateWsl2Path,
} from '../pipeline';
import { renderSvgToRasterImage, renderSvgToVectorPdf } from './exportUtils';

export type SidecarInfoInput =
  | SessionConfig
  | { baseUrl: string; token: string; port?: number; pid?: number | null };

const MAX_RECENT_WORKSPACES = 10;

function getRecentWorkspacesPath(): string {
  return path.join(app.getPath('userData'), 'recent-workspaces.json');
}

async function readRecentWorkspaces(): Promise<RecentWorkspaceEntry[]> {
  const filePath = getRecentWorkspacesPath();
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const verified: RecentWorkspaceEntry[] = [];
    for (const entry of parsed) {
      if (
        entry &&
        typeof entry.path === 'string' &&
        typeof entry.name === 'string' &&
        typeof entry.saved_at_utc === 'string'
      ) {
        try {
          await fs.access(entry.path);
          verified.push(entry);
        } catch {
          // Skip missing files from recent list
        }
      }
    }
    return verified.slice(0, MAX_RECENT_WORKSPACES);
  } catch {
    return [];
  }
}

async function recordRecentWorkspace(entry: RecentWorkspaceEntry): Promise<void> {
  try {
    const existing = await readRecentWorkspaces();
    const filtered = existing.filter((item) => item.path !== entry.path);
    const updated = [entry, ...filtered].slice(0, MAX_RECENT_WORKSPACES);
    const filePath = getRecentWorkspacesPath();
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(updated, null, 2), 'utf8');
  } catch {
    // Non-fatal if userData is not writable
  }
}

function normalizeSessionConfig(info: SidecarInfoInput | null): SessionConfig {
  if (!info) {
    throw new Error('Analytics sidecar is not ready yet.');
  }
  let port = typeof info.port === 'number' && info.port > 0 ? info.port : 0;
  if (!port && info.baseUrl) {
    try {
      const parsed = new URL(info.baseUrl);
      port = parsed.port ? Number(parsed.port) : 0;
    } catch {
      port = 0;
    }
  }
  return {
    port,
    token: info.token,
    baseUrl: info.baseUrl,
    pid: info.pid ?? null,
  };
}

async function serializeWorkspaceToZipBuffer(
  workspace: SeqAnalystWorkspaceFile
): Promise<Buffer> {
  const zip = new JSZip();
  const savedAt = workspace.saved_at_utc || new Date().toISOString();
  const payload: SeqAnalystWorkspaceFile = {
    ...workspace,
    saved_at_utc: savedAt,
  };

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        format: 'seqanalyst-bundle',
        schema_version: payload.schema_version,
        app_version: payload.app_version,
        saved_at_utc: savedAt,
        project_name: payload.project_name,
        dataset_name: payload.dataset_summary?.name ?? null,
        species: payload.dataset_summary?.species ?? null,
      },
      null,
      2
    )
  );

  zip.file('workspace.json', JSON.stringify(payload));
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

async function deserializeWorkspaceFromBuffer(
  buf: Buffer
): Promise<SeqAnalystWorkspaceFile> {
  // Check ZIP local file header magic bytes ('PK')
  if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) {
    const zip = await JSZip.loadAsync(buf);
    const workspaceEntry = zip.file('workspace.json');
    if (!workspaceEntry) {
      throw new Error('Invalid .seqanalyst archive: missing workspace.json');
    }
    const jsonText = await workspaceEntry.async('string');
    return JSON.parse(jsonText) as SeqAnalystWorkspaceFile;
  }
  return JSON.parse(buf.toString('utf8')) as SeqAnalystWorkspaceFile;
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sendToMainWindow<T>(
  getMainWindow: () => BrowserWindow | null,
  channel: string,
  payload: T
): void {
  const win = getMainWindow();
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
    return;
  }
  try {
    win.webContents.send(channel, payload);
  } catch {
    // Ignore send errors if window is tearing down
  }
}

function buildFailedPipelineSummary(
  config: PipelineRunConfig | undefined,
  err: unknown
): PipelineRunSummary {
  const now = new Date().toISOString();
  return {
    run_id: config?.run_id ?? `run_error_${Date.now()}`,
    mode: config?.mode ?? 'salmonflow_dsl2',
    profile: config?.profile ?? 'docker',
    status: 'failed',
    started_at_utc: now,
    finished_at_utc: now,
    outdir: config?.outdir ?? '',
    samplesheet_path: null,
    params_json_path: null,
    nextflow_config_path: null,
    multiqc_report_path: null,
    execution_trace_path: null,
    cpu_usage_csv_path: null,
    run_summary_log_path: null,
    merged_counts_path: null,
    merged_tpm_path: null,
    quant_dirs: {},
    stage_statuses: [],
    trace_entries: [],
    mapping_stats: [],
    resource_plan: null,
    launch_command: null,
    exit_code: 1,
    error: toErrorMessage(err),
  };
}

export function registerIpcHandlers(
  getSidecarInfo: () => SidecarInfoInput | null,
  getMainWindow: () => BrowserWindow | null
): void {
  // Remove existing handlers safely to support idempotent re-registration
  for (const channel of Object.values(IPC_CHANNELS) as string[]) {
    ipcMain.removeHandler(channel);
  }

  ipcMain.handle(IPC_CHANNELS.GET_SIDECAR_CONFIG, async (): Promise<SessionConfig> => {
    return normalizeSessionConfig(getSidecarInfo());
  });

  ipcMain.handle(
    IPC_CHANNELS.CHECK_SIDECAR_HEALTH,
    async (): Promise<HealthResponse> => {
      const raw = getSidecarInfo();
      if (!raw) {
        return {
          status: 'degraded',
          version: '0.0.0',
          python_version: '',
          packages: {},
          bundled_assets_ok: false,
          msigdb_collections: [],
        };
      }
      const cfg = normalizeSessionConfig(raw);
      try {
        const resp = await fetch(`${cfg.baseUrl}${API_ROUTES.HEALTH}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cfg.token}`,
          },
          signal: AbortSignal.timeout(4000),
        });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        return (await resp.json()) as HealthResponse;
      } catch {
        return {
          status: 'degraded',
          version: '0.0.0',
          python_version: '',
          packages: {},
          bundled_assets_ok: false,
          msigdb_collections: [],
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.OPEN_FILE_DIALOG,
    async (_event, options: FileDialogOptions): Promise<string[] | null> => {
      const win = getMainWindow();
      const props: Array<'openFile' | 'multiSelections'> = ['openFile'];
      if (options?.multiSelect) {
        props.push('multiSelections');
      }
      const dialogOpts: Electron.OpenDialogOptions = {
        title: options?.title ?? 'Open File',
        filters: options?.filters,
        properties: props,
      };
      const result =
        win && !win.isDestroyed()
          ? await dialog.showOpenDialog(win, dialogOpts)
          : await dialog.showOpenDialog(dialogOpts);
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SAVE_FILE_DIALOG,
    async (_event, options: SaveDialogOptions): Promise<string | null> => {
      const win = getMainWindow();
      const dialogOpts: Electron.SaveDialogOptions = {
        title: options?.title ?? 'Save File',
        defaultPath: options?.defaultPath,
        filters: options?.filters,
      };
      const result =
        win && !win.isDestroyed()
          ? await dialog.showSaveDialog(win, dialogOpts)
          : await dialog.showSaveDialog(dialogOpts);
      if (result.canceled || !result.filePath) {
        return null;
      }
      return result.filePath;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.OPEN_DIRECTORY_DIALOG,
    async (_event, title?: string): Promise<string | null> => {
      const win = getMainWindow();
      const dialogOpts: Electron.OpenDialogOptions = {
        title: title ?? 'Select Directory',
        properties: ['openDirectory'],
      };
      const result =
        win && !win.isDestroyed()
          ? await dialog.showOpenDialog(win, dialogOpts)
          : await dialog.showOpenDialog(dialogOpts);
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0] ?? null;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPORT_VECTOR_PDF,
    async (
      _event,
      svgContent: string,
      outputPath: string,
      widthMm: number,
      heightMm: number
    ): Promise<ExportFileResult> => {
      try {
        await renderSvgToVectorPdf(svgContent, outputPath, widthMm, heightMm);
        return { ok: true, path: outputPath };
      } catch (err) {
        return {
          ok: false,
          path: outputPath,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPORT_RASTER_IMAGE,
    async (
      _event,
      svgContent: string,
      outputPath: string,
      format: 'png' | 'tiff',
      widthMm: number,
      heightMm: number,
      dpi: 300 | 600 | 1200
    ): Promise<ExportFileResult> => {
      try {
        await renderSvgToRasterImage(
          svgContent,
          outputPath,
          format,
          widthMm,
          heightMm,
          dpi
        );
        return { ok: true, path: outputPath };
      } catch (err) {
        return {
          ok: false,
          path: outputPath,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.WRITE_TEXT_FILE,
    async (
      _event,
      outputPath: string,
      content: string
    ): Promise<ExportFileResult> => {
      try {
        await fs.mkdir(path.dirname(outputPath), { recursive: true });
        await fs.writeFile(outputPath, content, 'utf8');
        return { ok: true, path: outputPath };
      } catch (err) {
        return {
          ok: false,
          path: outputPath,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SAVE_WORKSPACE_FILE,
    async (
      _event,
      outputPath: string,
      workspace: SeqAnalystWorkspaceFile
    ): Promise<ExportFileResult> => {
      try {
        const zipBuf = await serializeWorkspaceToZipBuffer(workspace);
        await fs.mkdir(path.dirname(outputPath), { recursive: true });
        await fs.writeFile(outputPath, zipBuf);
        await recordRecentWorkspace({
          path: outputPath,
          name: workspace.project_name || path.basename(outputPath, '.seqanalyst'),
          saved_at_utc: workspace.saved_at_utc || new Date().toISOString(),
        });
        return { ok: true, path: outputPath };
      } catch (err) {
        return {
          ok: false,
          path: outputPath,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.LOAD_WORKSPACE_FILE,
    async (_event, inputPath: string): Promise<SeqAnalystWorkspaceFile> => {
      const buf = await fs.readFile(inputPath);
      const workspace = await deserializeWorkspaceFromBuffer(buf);
      await recordRecentWorkspace({
        path: inputPath,
        name: workspace.project_name || path.basename(inputPath, '.seqanalyst'),
        saved_at_utc: workspace.saved_at_utc || new Date().toISOString(),
      });
      return workspace;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.GET_RECENT_WORKSPACES,
    async (): Promise<RecentWorkspaceEntry[]> => {
      return readRecentWorkspaces();
    }
  );

  ipcMain.handle(IPC_CHANNELS.GET_APP_VERSION, async (): Promise<string> => {
    return app.getVersion();
  });

  ipcMain.handle(
    IPC_CHANNELS.GET_PLATFORM,
    async (): Promise<NodeJS.Platform> => {
      return process.platform;
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.OPEN_PATH,
    async (_event, targetPath: string): Promise<ExportFileResult> => {
      try {
        if (!targetPath || typeof targetPath !== 'string') {
          return { ok: false, path: String(targetPath ?? ''), error: 'Invalid path' };
        }
        const errMessage = await shell.openPath(targetPath);
        if (errMessage) {
          return { ok: false, path: targetPath, error: errMessage };
        }
        return { ok: true, path: targetPath };
      } catch (err) {
        return {
          ok: false,
          path: targetPath,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.COPY_TO_CLIPBOARD,
    async (_event, text: string): Promise<{ ok: boolean }> => {
      try {
        clipboard.writeText(typeof text === 'string' ? text : String(text ?? ''));
        return { ok: true };
      } catch {
        return { ok: false };
      }
    }
  );

  // -------------------------------------------------------------------------
  // Phase 3: Environment Doctor, WSL2, FASTQ Scanner, Reference Manager, Pipeline
  // -------------------------------------------------------------------------

  ipcMain.handle(
    IPC_CHANNELS.ENV_DOCTOR_CHECK,
    async (): Promise<EnvironmentDoctorReport> => {
      try {
        return await runEnvironmentDoctor();
      } catch (err) {
        throw new Error(toErrorMessage(err));
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.WSL2_TRANSLATE_PATH,
    async (
      _event,
      inputPath: string,
      direction: 'win_to_wsl' | 'wsl_to_win'
    ): Promise<Wsl2PathTranslationResult> => {
      const safeDirection = direction === 'wsl_to_win' ? 'wsl_to_win' : 'win_to_wsl';
      try {
        return translateWsl2Path(
          typeof inputPath === 'string' ? inputPath : String(inputPath ?? ''),
          safeDirection
        );
      } catch (err) {
        return {
          inputPath: String(inputPath ?? ''),
          translatedPath: '',
          direction: safeDirection,
          valid: false,
          error: toErrorMessage(err),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.FASTQ_SCAN_PAIR,
    async (_event, paths: string[]): Promise<FastqScanResult> => {
      try {
        return await scanAndPairFastqs(Array.isArray(paths) ? paths : []);
      } catch (err) {
        return {
          rows: [],
          orphans: [],
          unrecognized_files: [],
          warnings: [toErrorMessage(err)],
          detected_read_type: 'EMPTY',
          valid: false,
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.FASTQ_COMPUTE_MD5,
    async (_event, paths: string[]): Promise<FastqMd5Result> => {
      const safePaths = Array.isArray(paths) ? paths : [];
      try {
        return await computeFastqMd5s(safePaths);
      } catch {
        return {
          checksums: {},
          missing_paths: safePaths,
          computed_at_utc: new Date().toISOString(),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.REF_LIST_BUNDLES,
    async (): Promise<ReferenceBundleSpec[]> => {
      try {
        return listReferenceBundles();
      } catch (err) {
        throw new Error(toErrorMessage(err));
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.REF_DOWNLOAD_BUNDLE,
    async (
      _event,
      req: ReferenceDownloadRequest
    ): Promise<{
      ok: boolean;
      job_id: string;
      fasta_path?: string;
      gtf_path?: string;
      error?: string;
    }> => {
      let jobId = `ref-${Date.now()}`;
      let emittedErrorProgress = false;
      try {
        const result = await downloadReferenceBundle(req, (prog) => {
          if (prog.job_id) {
            jobId = prog.job_id;
          }
          if (prog.stage === 'error') {
            emittedErrorProgress = true;
          }
          sendToMainWindow(getMainWindow, IPC_CHANNELS.REF_PROGRESS_EVENT, prog);
        });
        if (req?.verify_checksum && !result.checksumVerified) {
          return {
            ok: false,
            job_id: result.jobId || jobId,
            fasta_path: result.fastaPath,
            gtf_path: result.gtfPath,
            error: 'Reference checksum verification failed or checksum manifest was incomplete.',
          };
        }
        return {
          ok: true,
          job_id: result.jobId || jobId,
          fasta_path: result.fastaPath,
          gtf_path: result.gtfPath,
        };
      } catch (err) {
        const message = toErrorMessage(err);
        if (!emittedErrorProgress) {
          sendToMainWindow<ReferenceDownloadProgress>(
            getMainWindow,
            IPC_CHANNELS.REF_PROGRESS_EVENT,
            {
              job_id: jobId,
              bundle_id: req?.bundle_id ?? null,
              stage: 'error',
              bytes_downloaded: 0,
              total_bytes: null,
              percent: 0,
              message,
              error: message,
            }
          );
        }
        return {
          ok: false,
          job_id: jobId,
          error: message,
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.REF_BUILD_SALMON_INDEX,
    async (_event, req: SalmonIndexRequest): Promise<SalmonIndexResult> => {
      try {
        return await buildSalmonIndex(req, (entry) => {
          sendToMainWindow(getMainWindow, IPC_CHANNELS.PIPELINE_LOG_EVENT, entry);
        });
      } catch (err) {
        const message = toErrorMessage(err);
        sendToMainWindow<PipelineLogEntry>(getMainWindow, IPC_CHANNELS.PIPELINE_LOG_EVENT, {
          run_id: 'salmon_index',
          timestamp_utc: new Date().toISOString(),
          stream: 'stderr',
          stage: 'salmon_index',
          line: message,
        });
        return {
          ok: false,
          index_dir: req?.output_index_dir ?? '',
          kmer_size: req?.kmer_size ?? 31,
          decoy_aware: Boolean(req?.decoys_txt_path || req?.decoy_fasta_path),
          gencode_headers: Boolean(req?.gencode_headers),
          elapsed_seconds: 0,
          files_present: [],
          error: message,
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.REF_CHECK_TX2GENE_CACHE,
    async (_event, req: Tx2GeneCacheCheckRequest): Promise<Tx2GeneCacheStatus> => {
      try {
        return await checkTx2GeneCacheStatus(req);
      } catch (err) {
        return {
          gtf_path: String(req?.gtf_path ?? ''),
          gtf_exists: false,
          gtf_size_bytes: 0,
          gtf_mtime_ns: 0,
          cache_hit: false,
          cache_path: null,
          n_transcripts: null,
          n_genes: null,
          gencode_headers_detected: null,
          message: toErrorMessage(err),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_PLAN_RESOURCES,
    async (_event, req: ResourcePlanRequest): Promise<ResourcePlan> => {
      try {
        return planPipelineResources(req);
      } catch (err) {
        throw new Error(toErrorMessage(err));
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_START,
    async (_event, config: PipelineRunConfig): Promise<PipelineRunSummary> => {
      try {
        return await pipelineRunner.start(config, {
          onLog: (entry) => {
            sendToMainWindow(getMainWindow, IPC_CHANNELS.PIPELINE_LOG_EVENT, entry);
          },
          onTelemetry: (point) => {
            sendToMainWindow(getMainWindow, IPC_CHANNELS.PIPELINE_TELEMETRY_EVENT, point);
          },
          onStatus: (evt) => {
            sendToMainWindow(getMainWindow, IPC_CHANNELS.PIPELINE_STATUS_EVENT, evt);
          },
        });
      } catch (err) {
        return buildFailedPipelineSummary(config, err);
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_RESUME,
    async (_event, config: PipelineRunConfig): Promise<PipelineRunSummary> => {
      try {
        return await pipelineRunner.resume(config, {
          onLog: (entry) => {
            sendToMainWindow(getMainWindow, IPC_CHANNELS.PIPELINE_LOG_EVENT, entry);
          },
          onTelemetry: (point) => {
            sendToMainWindow(getMainWindow, IPC_CHANNELS.PIPELINE_TELEMETRY_EVENT, point);
          },
          onStatus: (evt) => {
            sendToMainWindow(getMainWindow, IPC_CHANNELS.PIPELINE_STATUS_EVENT, evt);
          },
        });
      } catch (err) {
        return buildFailedPipelineSummary(config, err);
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_CANCEL,
    async (
      _event,
      runId: string
    ): Promise<{ ok: boolean; run_id: string; message?: string }> => {
      const fallbackRunId = typeof runId === 'string' ? runId : '';
      try {
        const res = await pipelineRunner.cancel();
        return {
          ok: Boolean(res.cancelled),
          run_id: res.run_id ?? fallbackRunId,
          message: res.message,
        };
      } catch (err) {
        return {
          ok: false,
          run_id: fallbackRunId,
          message: toErrorMessage(err),
        };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_READ_MULTIQC,
    async (_event, reportPath: string): Promise<MultiqcReadResult> => {
      const safePath = typeof reportPath === 'string' ? reportPath : String(reportPath ?? '');
      try {
        return await readMultiqcHtml(safePath);
      } catch (err) {
        return {
          found: false,
          path: safePath,
          html: null,
          size_bytes: null,
          error: toErrorMessage(err),
        };
      }
    }
  );
}
