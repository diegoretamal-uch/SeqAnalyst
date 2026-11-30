import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import {
  API_ROUTES,
  ChartTypeId,
  DatasetSummary,
  DeseqResult,
  EnvironmentDoctorReport,
  ExploratoryResult,
  FastqPairRow,
  FastqScanResult,
  HealthScorecardResult,
  IPC_CHANNELS,
  PipelineLogEntry,
  PipelineRunSummary,
  PipelineStatusEvent,
  PipelineTelemetryPoint,
  PreloadAPI,
  ReferenceBundleSpec,
  ReferenceDownloadProgress,
  ResourcePlan,
  SalmonSampleMappingStat,
  SampleMetadataRow,
  ToolProbeStatus,
} from '@shared/types';
import { SalmonMappingChart } from '@charts/index';
import { sidecarApi } from '@store/apiClient';
import {
  createDefaultChartStyles,
  createDefaultPhase3ChartStyles,
  createDefaultPipelineConfig,
  DEFAULT_DESEQ_PARAMS,
  DEFAULT_GSEA_PARAMS,
  DEFAULT_NFCORE_PARAMS,
  DEFAULT_SALMON_MAPPING_OPTIONS,
  DEFAULT_SALMON_PARAMS,
} from '@store/defaults';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { deserializeWorkspaceFromZipBytes } from '@store/workspaceSerializer';
import { UpstreamConfigTab } from '@ui/components/UpstreamConfigTab';
import { UpstreamFastqTab } from '@ui/components/UpstreamFastqTab';
import { UpstreamMonitorTab } from '@ui/components/UpstreamMonitorTab';
import { UpstreamQcTab } from '@ui/components/UpstreamQcTab';
import { DifferentialView } from '@ui/views/DifferentialView';
import { PublishView } from '@ui/views/PublishView';
import { SamplesDesignView } from '@ui/views/SamplesDesignView';
import { UpstreamPipelineView } from '@ui/views/UpstreamPipelineView';
import { WelcomeHub } from '@ui/views/WelcomeHub';

const globalWithAct = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const hasPriorActEnv = Object.prototype.hasOwnProperty.call(
  globalWithAct,
  'IS_REACT_ACT_ENVIRONMENT'
);
const priorActEnv = globalWithAct.IS_REACT_ACT_ENVIRONMENT;
globalWithAct.IS_REACT_ACT_ENVIRONMENT = true;

afterAll(() => {
  if (hasPriorActEnv) {
    globalWithAct.IS_REACT_ACT_ENVIRONMENT = priorActEnv;
  } else {
    delete globalWithAct.IS_REACT_ACT_ENVIRONMENT;
  }
});

function makeTool(
  name: string,
  available: boolean,
  ready: boolean,
  version: string | null = null
): ToolProbeStatus {
  return {
    name,
    available,
    ready,
    version,
    path: ready ? `/usr/bin/${name}` : null,
    details: null,
    guidance: ready ? null : `${name} not installed`,
  };
}

function makeEnvReport(
  overrides: Partial<EnvironmentDoctorReport> = {}
): EnvironmentDoctorReport {
  return {
    platform: 'linux',
    checkedAtUtc: '2026-11-25T07:00:00Z',
    cpuCount: 8,
    totalRamMb: 16384,
    docker: makeTool('docker', true, true, '27.1.0'),
    podman: makeTool('podman', false, false),
    singularity: makeTool('singularity', false, false),
    apptainer: makeTool('apptainer', false, false),
    conda: makeTool('conda', false, false),
    mamba: makeTool('mamba', false, false),
    nextflow: makeTool('nextflow', true, true, '24.10.0'),
    java: makeTool('java', true, true, '21.0.3'),
    r_bioconductor: makeTool('r_bioconductor', false, false),
    wsl2: {
      applicable: false,
      available: false,
      distros: [],
      defaultDistro: null,
      nextflowInWsl: false,
      nextflowVersion: null,
      details: null,
    },
    seqanalystImageAvailable: true,
    directDockerAvailable: true,
    recommendedProfile: 'docker',
    availableProfiles: ['docker', 'direct_docker'],
    rPackages: { DESeq2: false, apeglm: false, fgsea: false, tximport: false },
    warnings: [],
    ...overrides,
  };
}

function makeFastqRows(): FastqPairRow[] {
  return [
    {
      sample_id: 'Ctrl_1',
      fastq_1: '/data/fastq/Ctrl_1_R1.fastq.gz',
      fastq_2: '/data/fastq/Ctrl_1_R2.fastq.gz',
      read_type: 'PE',
      lane: null,
      condition: 'Control',
      batch: 'B1',
      sex: 'M',
      strandedness: 'auto',
      size_bytes_1: 1024,
      size_bytes_2: 1024,
      md5_1: null,
      md5_2: null,
      warnings: [],
    },
    {
      sample_id: 'Stim_1',
      fastq_1: '/data/fastq/Stim_1_R1.fastq.gz',
      fastq_2: '/data/fastq/Stim_1_R2.fastq.gz',
      read_type: 'PE',
      lane: null,
      condition: 'Stimulated',
      batch: 'B1',
      sex: 'F',
      strandedness: 'reverse',
      size_bytes_1: 1024,
      size_bytes_2: 1024,
      md5_1: null,
      md5_2: null,
      warnings: [],
    },
  ];
}

function makeMappingStats(): SalmonSampleMappingStat[] {
  return [
    {
      sample_id: 'Ctrl_1',
      condition: 'Control',
      num_processed: 25_000_000,
      num_mapped: 21_500_000,
      percent_mapped: 86.0,
      num_decoy_fragments: 400_000,
      percent_trimmed: 2.1,
      raw_reads: 25_500_000,
      trimmed_reads: 25_000_000,
      library_type: 'ISR',
      salmon_version: '2.11.0',
      gc_bias: true,
      seq_bias: true,
    },
    {
      sample_id: 'Stim_1',
      condition: 'Stimulated',
      num_processed: 20_000_000,
      num_mapped: 12_800_000,
      percent_mapped: 64.0,
      num_decoy_fragments: 300_000,
      percent_trimmed: 3.4,
      raw_reads: 20_700_000,
      trimmed_reads: 20_000_000,
      library_type: 'ISR',
      salmon_version: '2.11.0',
      gc_bias: true,
      seq_bias: true,
    },
    {
      sample_id: 'Drug_1',
      condition: 'Drug',
      num_processed: 18_000_000,
      num_mapped: 7_560_000,
      percent_mapped: 42.0,
      num_decoy_fragments: 250_000,
      percent_trimmed: 4.8,
      raw_reads: 18_900_000,
      trimmed_reads: 18_000_000,
      library_type: 'ISR',
      salmon_version: '2.11.0',
      gc_bias: true,
      seq_bias: true,
    },
  ];
}

function makeBundles(): ReferenceBundleSpec[] {
  return [
    {
      id: 'gencode_human_grch38',
      name: 'Human GRCh38 (GENCODE v47)',
      species: 'human',
      assembly: 'GRCh38',
      source: 'gencode',
      release: 'v47',
      fasta_url: 'https://example.org/gencode.fa.gz',
      gtf_url: 'https://example.org/gencode.gtf.gz',
      checksum_url: 'https://example.org/MD5SUMS',
      fasta_filename: 'gencode.v47.transcripts.fa.gz',
      gtf_filename: 'gencode.v47.annotation.gtf.gz',
      expected_fasta_md5: '0123456789abcdef0123456789abcdef',
      expected_gtf_md5: 'fedcba9876543210fedcba9876543210',
      gencode_headers: true,
      approx_size_mb: 980,
    },
    {
      id: 'ensembl_mouse_grcm39',
      name: 'Mouse GRCm39 (Ensembl 116)',
      species: 'mouse',
      assembly: 'GRCm39',
      source: 'ensembl',
      release: '116',
      fasta_url: 'https://example.org/mouse.fa.gz',
      gtf_url: 'https://example.org/mouse.gtf.gz',
      checksum_url: 'https://example.org/CHECKSUMS',
      fasta_filename: 'Mus_musculus.GRCm39.cdna.all.fa.gz',
      gtf_filename: 'Mus_musculus.GRCm39.116.gtf.gz',
      expected_fasta_md5: null,
      expected_gtf_md5: null,
      gencode_headers: false,
      approx_size_mb: 720,
    },
  ];
}

function makeDatasetSummary(overrides: Partial<DatasetSummary> = {}): DatasetSummary {
  const samples: SampleMetadataRow[] = [
    { sample_id: 'Ctrl_1', condition: 'Control', batch: 'B1', sex: 'M', replicate: 'R1', excluded: false, extra_factors: {} },
    { sample_id: 'Ctrl_2', condition: 'Control', batch: 'B2', sex: 'F', replicate: 'R2', excluded: false, extra_factors: {} },
    { sample_id: 'Stim_1', condition: 'Stimulated', batch: 'B1', sex: 'M', replicate: 'R1', excluded: false, extra_factors: {} },
    { sample_id: 'Stim_2', condition: 'Stimulated', batch: 'B2', sex: 'F', replicate: 'R2', excluded: false, extra_factors: {} },
  ];
  return {
    dataset_id: 'ds_p3_1',
    name: 'Phase 3 Upstream Study',
    source_type: 'quant_sf',
    species: 'human',
    n_genes_raw: 150,
    n_genes_after_hygiene: 145,
    duplicates_collapsed: 5,
    par_y_genes_preserved: ['ENSG00000182378_PAR_Y'],
    tx2gene_cache_hit: true,
    samples,
    conditions: ['Control', 'Stimulated'],
    batches: ['B1', 'B2'],
    factor_columns: ['condition', 'batch', 'sex'],
    available_contrasts: [
      {
        id: 'Stimulated_vs_Control',
        name: 'Stimulated vs. Control',
        factor: 'condition',
        treatment: 'Stimulated',
        control: 'Control',
      },
    ],
    contrast_verification: null,
    warnings: [],
    insight_cards: [],
    raw_fastq_paths: ['/data/fastq/Ctrl_1_R1.fastq.gz', '/data/fastq/Ctrl_1_R2.fastq.gz'],
    fastq_md5s: {
      '/data/fastq/Ctrl_1_R1.fastq.gz': 'aaaa1111bbbb2222cccc3333dddd4444',
      '/data/fastq/Ctrl_1_R2.fastq.gz': 'eeee5555ffff6666aaaa7777bbbb8888',
    },
    salmon_mapping_stats: makeMappingStats(),
    ...overrides,
  };
}

interface MockPreloadListeners {
  logCbs: Array<(e: PipelineLogEntry) => void>;
  telCbs: Array<(p: PipelineTelemetryPoint) => void>;
  statusCbs: Array<(s: PipelineStatusEvent) => void>;
  refCbs: Array<(p: ReferenceDownloadProgress) => void>;
}

function installMockPreload(overrides: Partial<PreloadAPI> = {}): {
  api: PreloadAPI;
  listeners: MockPreloadListeners;
} {
  const listeners: MockPreloadListeners = {
    logCbs: [],
    telCbs: [],
    statusCbs: [],
    refCbs: [],
  };

  const defaultPlan: ResourcePlan = {
    cpuBudget: 8,
    ramBudgetMb: 13107,
    nFiles: 4,
    fastqcThreads: 4,
    fastqcMemoryMb: 2048,
    fastpThreads: 8,
    salmonThreads: 8,
    overlapFastqcWithSalmon: true,
    notes: ['Mocked plan'],
  };

  const api: PreloadAPI = {
    getSidecarConfig: vi.fn(async () => ({
      port: 18999,
      token: 'tok',
      baseUrl: 'http://127.0.0.1:18999',
      pid: 1234,
    })),
    checkSidecarHealth: vi.fn(async () => ({
      status: 'ok',
      version: '1.0.0',
      python_version: '3.12',
      packages: { pydeseq2: '0.4.12' },
      bundled_assets_ok: true,
      msigdb_collections: ['human_hallmark'],
    })),
    openFileDialog: vi.fn(async () => null),
    saveFileDialog: vi.fn(async () => '/tmp/mock_export/out.txt'),
    openDirectoryDialog: vi.fn(async () => '/tmp/mock_export'),
    exportVectorPdf: vi.fn(async (_s, p) => ({ ok: true, path: p })),
    exportRasterImage: vi.fn(async (_s, p) => ({ ok: true, path: p })),
    writeTextFile: vi.fn(async (p) => ({ ok: true, path: p })),
    saveWorkspaceFile: vi.fn(async (p) => ({ ok: true, path: p })),
    loadWorkspaceFile: vi.fn(async () => {
      throw new Error('not mocked');
    }),
    getRecentWorkspaces: vi.fn(async () => []),
    getAppVersion: vi.fn(async () => '1.0.0'),
    getPlatform: vi.fn(async () => 'linux'),
    openPath: vi.fn(async (p) => ({ ok: true, path: p })),
    copyToClipboard: vi.fn(async () => ({ ok: true })),
    envDoctorCheck: vi.fn(async () => makeEnvReport()),
    wsl2TranslatePath: vi.fn(async (inputPath, direction) => ({
      inputPath,
      translatedPath: inputPath,
      direction,
      valid: true,
      error: null,
    })),
    fastqScanPair: vi.fn(async () => ({
      rows: makeFastqRows(),
      orphans: [],
      unrecognized_files: [],
      warnings: [],
      detected_read_type: 'PE',
      valid: true,
    })),
    fastqComputeMd5: vi.fn(async (paths) => ({
      checksums: Object.fromEntries(
        paths.map((p, idx) => [p, `${String(idx + 1).repeat(8)}abcdef0123456789abcdef01`])
      ),
      missing_paths: [],
      computed_at_utc: '2026-11-25T07:00:00Z',
    })),
    refListBundles: vi.fn(async () => makeBundles()),
    refDownloadBundle: vi.fn(async (req) => ({
      ok: true,
      job_id: 'job_1',
      fasta_path: `${req.dest_dir}/ref.fa.gz`,
      gtf_path: `${req.dest_dir}/ref.gtf.gz`,
    })),
    refBuildSalmonIndex: vi.fn(async (req) => ({
      ok: true,
      index_dir: req.output_index_dir,
      kmer_size: req.kmer_size,
      decoy_aware: true,
      gencode_headers: req.gencode_headers,
      elapsed_seconds: 1.5,
      files_present: ['info.json', 'mphf.bin'],
      error: null,
    })),
    refCheckTx2GeneCache: vi.fn(async (req) => ({
      gtf_path: req.gtf_path,
      gtf_exists: true,
      gtf_size_bytes: 76639,
      gtf_mtime_ns: 123456789,
      cache_hit: true,
      cache_path: '/tmp/tx2gene_gencode_76639_123456789.tsv.gz',
      n_transcripts: 631,
      n_genes: 150,
      gencode_headers_detected: true,
      message: 'Cache hit',
    })),
    pipelinePlanResources: vi.fn(async (req) => ({
      ...defaultPlan,
      cpuBudget: req.cpuBudget,
      ramBudgetMb: req.ramBudgetMb,
      nFiles: req.nFiles,
    })),
    pipelineStart: vi.fn(async (cfg): Promise<PipelineRunSummary> => ({
      run_id: cfg.run_id,
      mode: cfg.mode,
      profile: cfg.profile,
      status: 'completed',
      outdir: cfg.outdir,
      quant_dirs: {},
      stage_statuses: cfg.samples.map((s) => ({
        sample_id: s.sample_id,
        stage: 'done',
        status: 'completed',
        progress_pct: 100,
        message: 'Done',
      })),
      trace_entries: [],
      mapping_stats: [],
      multiqc_report_path: cfg.dry_run ? null : `${cfg.outdir}/multiqc/multiqc_report.html`,
    })),
    pipelineResume: vi.fn(async (cfg): Promise<PipelineRunSummary> => ({
      run_id: cfg.run_id,
      mode: cfg.mode,
      profile: cfg.profile,
      status: 'completed',
      outdir: cfg.outdir,
      quant_dirs: {},
      stage_statuses: [],
      trace_entries: [],
      mapping_stats: [],
    })),
    pipelineCancel: vi.fn(async (runId) => ({ ok: true, run_id: runId })),
    pipelineReadMultiqc: vi.fn(async (reportPath) => ({
      found: true,
      path: reportPath,
      html: '<html><body><h1>MultiQC Report</h1></body></html>',
      size_bytes: 2048,
      error: null,
    })),
    onPipelineLog: vi.fn((cb) => {
      listeners.logCbs.push(cb);
      return () => {
        const i = listeners.logCbs.indexOf(cb);
        if (i >= 0) listeners.logCbs.splice(i, 1);
      };
    }),
    onPipelineTelemetry: vi.fn((cb) => {
      listeners.telCbs.push(cb);
      return () => {
        const i = listeners.telCbs.indexOf(cb);
        if (i >= 0) listeners.telCbs.splice(i, 1);
      };
    }),
    onPipelineStatus: vi.fn((cb) => {
      listeners.statusCbs.push(cb);
      return () => {
        const i = listeners.statusCbs.indexOf(cb);
        if (i >= 0) listeners.statusCbs.splice(i, 1);
      };
    }),
    onRefProgress: vi.fn((cb) => {
      listeners.refCbs.push(cb);
      return () => {
        const i = listeners.refCbs.indexOf(cb);
        if (i >= 0) listeners.refCbs.splice(i, 1);
      };
    }),
    ...overrides,
  };

  window.seqanalyst = api;
  return { api, listeners };
}

function mountIntoJsdom(element: React.ReactElement): {
  container: HTMLDivElement;
  root: Root;
  unmount: () => void;
} {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  return {
    container,
    root,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function setControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Phase 3 Contracts, Zustand Store, Workspace Compatibility, SalmonMappingChart & UI', () => {
  beforeEach(() => {
    useSeqAnalystStore.getState().resetWorkspace();
    vi.restoreAllMocks();
    vi.spyOn(sidecarApi, 'rBridgeStatus').mockResolvedValue({
      available: false,
      mode: 'none',
      r_version: null,
      packages: { DESeq2: false, apeglm: false, fgsea: false, tximport: false },
      docker_image: null,
      message: 'Local R and seqanalyst-pipeline Docker image unavailable.',
    });
  });

  afterEach(() => {
    delete window.seqanalyst;
    vi.restoreAllMocks();
    useSeqAnalystStore.getState().resetWorkspace();
    document.body.innerHTML = '';
  });

  // =========================================================================
  // 1. Phase 3 Contracts & Defaults
  // =========================================================================
  it('exposes Phase 3 API_ROUTES, IPC_CHANNELS, and default configs/styles', () => {
    expect(API_ROUTES.R_BRIDGE_STATUS).toBe('/api/v1/r-bridge/status');
    expect(API_ROUTES.IMPORT_PIPELINE_RUN).toBe('/api/v1/import/pipeline-run');
    expect(API_ROUTES.EXPORT_NEXTFLOW_BUNDLE).toBe('/api/v1/export/nextflow-bundle');

    expect(IPC_CHANNELS.ENV_DOCTOR_CHECK).toBe('seqanalyst:env-doctor-check');
    expect(IPC_CHANNELS.WSL2_TRANSLATE_PATH).toBe('seqanalyst:wsl2-translate-path');
    expect(IPC_CHANNELS.FASTQ_SCAN_PAIR).toBe('seqanalyst:fastq-scan-pair');
    expect(IPC_CHANNELS.FASTQ_COMPUTE_MD5).toBe('seqanalyst:fastq-compute-md5');
    expect(IPC_CHANNELS.REF_LIST_BUNDLES).toBe('seqanalyst:ref-list-bundles');
    expect(IPC_CHANNELS.REF_DOWNLOAD_BUNDLE).toBe('seqanalyst:ref-download-bundle');
    expect(IPC_CHANNELS.REF_BUILD_SALMON_INDEX).toBe('seqanalyst:ref-build-salmon-index');
    expect(IPC_CHANNELS.REF_CHECK_TX2GENE_CACHE).toBe('seqanalyst:ref-check-tx2gene-cache');
    expect(IPC_CHANNELS.PIPELINE_PLAN_RESOURCES).toBe('seqanalyst:pipeline-plan-resources');
    expect(IPC_CHANNELS.PIPELINE_START).toBe('seqanalyst:pipeline-start');
    expect(IPC_CHANNELS.PIPELINE_RESUME).toBe('seqanalyst:pipeline-resume');
    expect(IPC_CHANNELS.PIPELINE_CANCEL).toBe('seqanalyst:pipeline-cancel');
    expect(IPC_CHANNELS.PIPELINE_READ_MULTIQC).toBe('seqanalyst:pipeline-read-multiqc');
    expect(IPC_CHANNELS.PIPELINE_LOG_EVENT).toBe('seqanalyst:pipeline-log-event');
    expect(IPC_CHANNELS.PIPELINE_TELEMETRY_EVENT).toBe('seqanalyst:pipeline-telemetry-event');
    expect(IPC_CHANNELS.PIPELINE_STATUS_EVENT).toBe('seqanalyst:pipeline-status-event');
    expect(IPC_CHANNELS.REF_PROGRESS_EVENT).toBe('seqanalyst:ref-progress-event');

    const p3Styles = createDefaultPhase3ChartStyles();
    expect(p3Styles.salmon_mapping_qc.width_mm).toBe(130);
    expect(p3Styles.salmon_mapping_qc.height_mm).toBe(88);
    expect(p3Styles.salmon_mapping_qc.font_family).toBe('Liberation Sans');
    expect(p3Styles.salmon_mapping_qc.axis_line_pt).toBe(0.65);
    expect(p3Styles.salmon_mapping_qc.dpi).toBe(600);

    expect(DEFAULT_SALMON_MAPPING_OPTIONS).toEqual({
      warning_threshold_pct: 70,
      low_threshold_pct: 50,
      show_read_counts: true,
      sort_by: 'sample',
    });

    expect(DEFAULT_SALMON_PARAMS.kmerSize).toBe(31);
    expect(DEFAULT_SALMON_PARAMS.deterministicRad).toBe(true);
    expect(DEFAULT_SALMON_PARAMS.libType).toBe('A');
    expect(DEFAULT_SALMON_PARAMS.alignmentMode).toBe('selective');
    expect(DEFAULT_SALMON_PARAMS.gcBias).toBe(true);
    expect(DEFAULT_SALMON_PARAMS.seqBias).toBe(true);
    expect(DEFAULT_NFCORE_PARAMS.aligner).toBe('star_salmon');
    expect(DEFAULT_DESEQ_PARAMS.engine).toBe('pydeseq2');
    expect(DEFAULT_DESEQ_PARAMS.r_runtime).toBe('auto');

    const cfg = createDefaultPipelineConfig();
    expect(cfg.mode).toBe('salmonflow_dsl2');
    expect(cfg.profile).toBe('docker');
    expect(cfg.salmon).toEqual(DEFAULT_SALMON_PARAMS);
    expect(cfg.nfcore).toEqual(DEFAULT_NFCORE_PARAMS);
  });

  // =========================================================================
  // 2. Zustand Store Phase 3 Actions & Staleness
  // =========================================================================
  it('checkEnvironmentDoctor auto-selects recommendedProfile, updates budgets & resourcePlan', async () => {
    installMockPreload({
      envDoctorCheck: vi.fn(async () =>
        makeEnvReport({
          cpuCount: 16,
          totalRamMb: 32768,
          docker: makeTool('docker', false, false),
          podman: makeTool('podman', true, true, '5.0.0'),
          availableProfiles: ['podman'],
          recommendedProfile: 'podman',
          wsl2: {
            applicable: true,
            available: true,
            distros: ['Ubuntu'],
            defaultDistro: 'Ubuntu',
            nextflowInWsl: true,
            nextflowVersion: '24.10.0',
            details: null,
          },
        })
      ),
    });

    const report = await useSeqAnalystStore.getState().checkEnvironmentDoctor();
    expect(report?.recommendedProfile).toBe('podman');

    const state = useSeqAnalystStore.getState();
    expect(state.envDoctorLoading).toBe(false);
    expect(state.pipelineConfig.profile).toBe('podman');
    expect(state.pipelineConfig.cpu_budget).toBe(16);
    expect(state.pipelineConfig.ram_budget_mb).toBe(Math.floor(32768 * 0.8));
    expect(state.pipelineConfig.use_wsl2).toBe(true);
    expect(state.pipelineConfig.wsl2_distro).toBe('Ubuntu');
    expect(state.resourcePlan?.cpuBudget).toBe(16);
  });

  it('scanFastqFiles, updateFastqRow, removeFastqRow, and computeFastqMd5s synchronize store state', async () => {
    installMockPreload();
    const store = useSeqAnalystStore.getState();

    const scanRes = await store.scanFastqFiles(['/data/fastq']);
    expect(scanRes?.rows).toHaveLength(2);
    expect(useSeqAnalystStore.getState().rawFastqPaths).toHaveLength(4);
    expect(useSeqAnalystStore.getState().pipelineConfig.samples).toHaveLength(2);

    useSeqAnalystStore.getState().updateFastqRow(0, { condition: 'Vehicle', batch: 'B2' });
    useSeqAnalystStore.getState().updateFastqRow('Stim_1', { strandedness: 'forward' });
    expect(useSeqAnalystStore.getState().fastqRows[0].condition).toBe('Vehicle');
    expect(useSeqAnalystStore.getState().fastqRows[1].strandedness).toBe('forward');
    expect(useSeqAnalystStore.getState().pipelineConfig.samples[0].batch).toBe('B2');

    const md5Res = await useSeqAnalystStore.getState().computeFastqMd5s();
    expect(Object.keys(md5Res?.checksums ?? {})).toHaveLength(4);
    const sAfterMd5 = useSeqAnalystStore.getState();
    expect(Object.keys(sAfterMd5.fastqMd5s)).toHaveLength(4);
    expect(sAfterMd5.fastqRows[0].md5_1).toBeTruthy();
    expect(sAfterMd5.fastqRows[0].md5_2).toBeTruthy();

    useSeqAnalystStore.getState().removeFastqRow('Ctrl_1');
    expect(useSeqAnalystStore.getState().fastqRows).toHaveLength(1);
    expect(useSeqAnalystStore.getState().rawFastqPaths).toHaveLength(2);
    expect(useSeqAnalystStore.getState().pipelineConfig.samples).toHaveLength(1);
  });

  it('initPipelineEventListeners buffers events, auto-imports non-dry completed runs, and unsubscribes', async () => {
    const { listeners } = installMockPreload();
    const importSpy = vi
      .spyOn(useSeqAnalystStore.getState(), 'importCompletedPipelineRun')
      .mockResolvedValue(null);

    useSeqAnalystStore.getState().updatePipelineConfig({
      outdir: '/tmp/run_out',
      dry_run: false,
    });
    const unsub = useSeqAnalystStore.getState().initPipelineEventListeners();
    expect(listeners.logCbs).toHaveLength(1);
    expect(listeners.telCbs).toHaveLength(1);
    expect(listeners.statusCbs).toHaveLength(1);
    expect(listeners.refCbs).toHaveLength(1);

    // Log cap (2000) & Telemetry cap (300)
    for (let i = 0; i < 5; i++) {
      listeners.logCbs[0]({
        run_id: 'r1',
        timestamp_utc: '2026-11-25T07:00:00Z',
        stream: 'stdout',
        stage: 'fastqc',
        line: `log-${i}`,
      });
    }
    listeners.telCbs[0]({
      run_id: 'r1',
      timestamp_utc: '2026-11-25T07:00:01Z',
      stage: 'salmon_quant',
      active_sample: 'Ctrl_1',
      cpu_pct: 64.5,
      ram_used_mb: 2048,
      ram_limit_mb: 8192,
      completed_samples: 1,
      total_samples: 2,
      stage_statuses: [
        { sample_id: 'Ctrl_1', stage: 'salmon_quant', status: 'running', progress_pct: 50 },
      ],
    });
    listeners.refCbs[0]({
      job_id: 'j1',
      bundle_id: 'gencode_human_grch38',
      stage: 'done',
      bytes_downloaded: 100,
      total_bytes: 100,
      percent: 100,
      message: 'Done',
      fasta_path: '/refs/gencode.fa.gz',
      gtf_path: '/refs/gencode.gtf.gz',
      index_dir: '/refs/salmon_idx',
    });

    let s = useSeqAnalystStore.getState();
    expect(s.pipelineLogs).toHaveLength(5);
    expect(s.pipelineTelemetry).toHaveLength(1);
    expect(s.pipelineStageStatuses[0].stage).toBe('salmon_quant');
    expect(s.pipelineConfig.fasta_path).toBe('/refs/gencode.fa.gz');
    expect(s.pipelineConfig.salmon_index_dir).toBe('/refs/salmon_idx');

    // Completed status with !dry_run triggers auto-import & multiqc load
    listeners.statusCbs[0]({
      run_id: 'r1',
      status: 'completed',
      summary: {
        run_id: 'r1',
        mode: 'salmonflow_dsl2',
        profile: 'docker',
        status: 'completed',
        outdir: '/tmp/run_out',
        multiqc_report_path: '/tmp/run_out/multiqc/multiqc_report.html',
        quant_dirs: {},
        stage_statuses: [],
        trace_entries: [],
        mapping_stats: makeMappingStats(),
      },
    });
    await flushMicrotasks();

    s = useSeqAnalystStore.getState();
    expect(s.pipelineStatus).toBe('completed');
    expect(s.salmonMappingStats).toHaveLength(3);
    expect(s.multiqcReport?.found).toBe(true);
    expect(importSpy).toHaveBeenCalledTimes(1);

    // Dry-run completed status must NOT auto-import
    importSpy.mockClear();
    useSeqAnalystStore.getState().updatePipelineConfig({ dry_run: true });
    listeners.statusCbs[0]({
      run_id: 'r2',
      status: 'completed',
      summary: {
        run_id: 'r2',
        mode: 'salmonflow_dsl2',
        profile: 'docker',
        status: 'completed',
        outdir: '/tmp/run_out',
        quant_dirs: {},
        stage_statuses: [],
        trace_entries: [],
        mapping_stats: [],
      },
    });
    await flushMicrotasks();
    expect(importSpy).not.toHaveBeenCalled();

    unsub();
    expect(listeners.logCbs).toHaveLength(0);
    expect(listeners.telCbs).toHaveLength(0);
    expect(listeners.statusCbs).toHaveLength(0);
    expect(listeners.refCbs).toHaveLength(0);
  });

  it('importCompletedPipelineRun transitions to health_scorecard, runs downstream steps, and deduplicates repeat calls', async () => {
    const summary = makeDatasetSummary({
      upstream_pipeline: {
        mode: 'salmonflow_dsl2',
        profile: 'docker',
        tool_versions: { salmon: '2.11.0', fastp: '1.3.6' },
        mapping_stats: makeMappingStats(),
        fastq_md5s: { '/data/fastq/Ctrl_1_R1.fastq.gz': 'aaaa1111bbbb2222cccc3333dddd4444' },
        r_bridge_used: false,
        r_bridge_mode: null,
      },
    });
    const expRes: ExploratoryResult = {
      dataset_id: summary.dataset_id,
      n_genes_before_filter: 150,
      n_genes_after_filter: 145,
      norm_method: 'vst',
      size_factors: { Ctrl_1: 1, Ctrl_2: 1, Stim_1: 1, Stim_2: 1 },
      pca_points: [],
      variance_explained_ratio: [0.5, 0.2],
      ellipses_by_pc_pair: {},
      factor_anova: [],
      sample_distance_heatmap: { sample_ids: [], matrix: [], linkage_matrix: [], leaf_order: [] },
      insight_cards: [],
    };
    const healthRes: HealthScorecardResult = {
      dataset_id: summary.dataset_id,
      overall_status: 'pass',
      health_score: 92,
      sex_concordance: {
        evaluated: true,
        species_supported: true,
        xist_gene_found: true,
        y_markers_found: ['DDX3Y'],
        n_male_inferred: 2,
        n_female_inferred: 2,
        n_unknown: 0,
        n_mismatches: 0,
        rows: [],
      },
      contamination: {
        mean_mt_pct: 1.5,
        max_mt_pct: 2.0,
        mean_rrna_pct: 0.4,
        mean_hemoglobin_pct: 0.1,
        mean_top5_pct: 12.0,
        flagged_samples: [],
        alerts: [],
        rows: [],
      },
      variance_partitioning: {
        factors: [],
        per_factor_gene_pcts: {},
        batch_variance_pct: 5,
        condition_variance_pct: 70,
        residual_variance_pct: 25,
        add_batch_recommended: false,
      },
      design_guardrails: {
        design_formula: '~ batch + condition',
        design_full_rank: true,
        matrix_rank: 3,
        n_columns: 3,
        confounded_pairs: [],
        min_group_size: 2,
        group_sizes: { Control: 2, Stimulated: 2 },
        low_replicate_warning: false,
        warnings: [],
      },
      de_diagnostics: null,
      insight_cards: [],
    };
    const deRes: DeseqResult = {
      analysis_id: 'de_p3_1',
      dataset_id: summary.dataset_id,
      contrast: summary.available_contrasts[0],
      fit_summary: {
        fit_mode: 'global',
        design_formula: '~ batch + condition',
        samples_included: ['Ctrl_1', 'Ctrl_2', 'Stim_1', 'Stim_2'],
        samples_excluded: [],
        n_samples_total: 4,
        n_treatment: 2,
        n_control: 2,
        n_genes_tested: 145,
        n_genes_filtered_low_count: 5,
        n_genes_filtered_independent: 0,
        lfc_threshold: 0,
        independent_filtering: true,
        shrinkage_method: 'apeglm/MAP',
        contrast_orientation_label: 'Positive log2FC = higher in Stimulated than Control',
      },
      alpha: 0.05,
      display_lfc_cutoff: 1.0,
      n_up: 10,
      n_down: 5,
      n_ns: 130,
      rows: [],
      insight_cards: [],
    };

    const importSpy = vi.spyOn(sidecarApi, 'importPipelineRun').mockResolvedValue(summary);
    vi.spyOn(sidecarApi, 'listGseaCollections').mockResolvedValue([
      {
        id: 'human_hallmark',
        name: 'Hallmark',
        species: 'human',
        n_gene_sets: 50,
        description: 'MSigDB Hallmark',
      },
    ]);
    vi.spyOn(sidecarApi, 'runExploratory').mockResolvedValue(expRes);
    vi.spyOn(sidecarApi, 'getHealthScorecard').mockResolvedValue(healthRes);
    vi.spyOn(sidecarApi, 'runDeseq').mockResolvedValue(deRes);

    useSeqAnalystStore.setState({
      pipelineRunSummary: {
        run_id: 'run_dedup_1',
        mode: 'salmonflow_dsl2',
        profile: 'docker',
        status: 'completed',
        outdir: '/tmp/completed_run',
        quant_dirs: {},
        stage_statuses: [],
        trace_entries: [],
        mapping_stats: makeMappingStats(),
      },
    });

    const first = await useSeqAnalystStore.getState().importCompletedPipelineRun();
    expect(first?.dataset_id).toBe('ds_p3_1');
    expect(importSpy).toHaveBeenCalledTimes(1);

    const s = useSeqAnalystStore.getState();
    expect(s.activeSection).toBe('health_scorecard');
    expect(s.salmonMappingStats).toHaveLength(3);
    expect(s.upstreamProvenance?.tool_versions.salmon).toBe('2.11.0');
    expect(s.healthScorecard?.health_score).toBe(92);
    expect(s.deseqResult?.analysis_id).toBe('de_p3_1');

    // Second call with same run_id and no force is deduplicated
    const second = await useSeqAnalystStore.getState().importCompletedPipelineRun();
    expect(second?.dataset_id).toBe('ds_p3_1');
    expect(importSpy).toHaveBeenCalledTimes(1);

    // With force: true, re-imports
    await useSeqAnalystStore.getState().importCompletedPipelineRun({ force: true });
    expect(importSpy).toHaveBeenCalledTimes(2);
  });

  it('updateDeseqParams marks staleFlags on engine/r_runtime/r_docker_image and applyStyleToAllCharts updates phase3ChartStyles', () => {
    const clearStale = () =>
      useSeqAnalystStore.setState({
        staleFlags: {
          exploratory: false,
          deseq: false,
          heatmap: false,
          gsea: false,
          beeswarm: false,
        },
      });

    clearStale();
    useSeqAnalystStore.getState().updateDeseqParams({ engine: 'bioconductor_r' });
    let flags = useSeqAnalystStore.getState().staleFlags;
    expect(flags.deseq).toBe(true);
    expect(flags.heatmap).toBe(true);
    expect(flags.gsea).toBe(true);

    clearStale();
    useSeqAnalystStore.getState().updateDeseqParams({ r_runtime: 'docker' });
    flags = useSeqAnalystStore.getState().staleFlags;
    expect(flags.deseq).toBe(true);
    expect(flags.heatmap).toBe(true);
    expect(flags.gsea).toBe(true);

    clearStale();
    useSeqAnalystStore.getState().updateDeseqParams({ r_docker_image: 'custom/r:4.4' });
    flags = useSeqAnalystStore.getState().staleFlags;
    expect(flags.deseq).toBe(true);
    expect(flags.heatmap).toBe(true);
    expect(flags.gsea).toBe(true);

    useSeqAnalystStore.getState().applyStyleToAllCharts({
      palette: 'okabe_ito',
      theme: 'cell_cowplot',
    });
    const p3 = useSeqAnalystStore.getState().phase3ChartStyles.salmon_mapping_qc;
    expect(p3.palette).toBe('okabe_ito');
    expect(p3.theme).toBe('cell_cowplot');
  });

  // =========================================================================
  // 3. Workspace .seqanalyst Backward Compatibility & Phase 3 Round-Trip
  // =========================================================================
  it('upgrades Phase 1 & Phase 2 .seqanalyst payloads and round-trips full Phase 3 ZIP state', async () => {
    const phase1Json = JSON.stringify({
      schema_version: '1.0.0',
      app_version: '1.0.0',
      saved_at_utc: '2026-11-20T00:00:00Z',
      project_name: 'Legacy Phase 1',
      dataset_summary: null,
      sample_metadata: [],
      active_contrast: null,
      deseq_params: DEFAULT_DESEQ_PARAMS,
      gsea_params: DEFAULT_GSEA_PARAMS,
      chart_styles: createDefaultChartStyles(),
      selected_genes: [],
      selected_pathways: [],
    });

    const p1Upgraded = await deserializeWorkspaceFromZipBytes(phase1Json);
    expect(p1Upgraded.raw_fastq_paths).toEqual([]);
    expect(p1Upgraded.fastq_md5s).toEqual({});
    expect(p1Upgraded.salmon_mapping_stats).toEqual([]);
    expect(p1Upgraded.upstream_pipeline).toBeNull();
    expect(p1Upgraded.upstream_pipeline_config).toBeNull();
    expect(p1Upgraded.phase3_chart_styles?.salmon_mapping_qc?.font_family).toBe('Liberation Sans');

    const phase2WithDataset = JSON.stringify({
      schema_version: '1.0.0',
      app_version: '1.0.0',
      saved_at_utc: '2026-11-22T00:00:00Z',
      project_name: 'Legacy Phase 2',
      dataset_summary: {
        dataset_id: 'ds_p2',
        name: 'Phase 2 Demo',
        source_type: 'demo',
        species: 'human',
        n_genes_raw: 100,
        n_genes_after_hygiene: 100,
        duplicates_collapsed: 0,
        par_y_genes_preserved: [],
        samples: [],
        conditions: ['Control', 'Stimulated'],
        batches: [],
        factor_columns: ['condition'],
        available_contrasts: [],
        warnings: [],
        insight_cards: [],
      },
      sample_metadata: [],
      active_contrast: null,
      deseq_params: DEFAULT_DESEQ_PARAMS,
      gsea_params: DEFAULT_GSEA_PARAMS,
      chart_styles: createDefaultChartStyles(),
      selected_genes: [],
      selected_pathways: [],
    });

    const p2Upgraded = await deserializeWorkspaceFromZipBytes(phase2WithDataset);
    expect(p2Upgraded.dataset_summary?.raw_fastq_paths).toEqual([]);
    expect(p2Upgraded.dataset_summary?.fastq_md5s).toEqual({});
    expect(p2Upgraded.dataset_summary?.salmon_mapping_stats).toEqual([]);
    expect(p2Upgraded.phase3_chart_styles?.salmon_mapping_qc?.axis_line_pt).toBe(0.65);

    // Full Phase 3 round-trip via store
    const fastqs = makeFastqRows();
    const stats = makeMappingStats();
    const md5s = {
      [fastqs[0].fastq_1]: '11112222333344445555666677778888',
      [fastqs[0].fastq_2]: '99990000aaaabbbbccccddddeeeeffff',
    };
    const cfg = {
      ...createDefaultPipelineConfig(),
      run_id: 'run_p3_rt',
      mode: 'nfcore_rnaseq' as const,
      profile: 'podman' as const,
      outdir: '/tmp/p3_out',
      samples: fastqs,
    };
    const prov = {
      mode: 'nfcore_rnaseq' as const,
      profile: 'podman' as const,
      tool_versions: { salmon: '2.11.0', nextflow: '24.10.0' },
      mapping_stats: stats,
      fastq_md5s: md5s,
      r_bridge_used: true,
      r_bridge_mode: 'docker_r' as const,
    };

    useSeqAnalystStore.setState({
      projectName: 'Phase 3 Roundtrip',
      datasetSummary: makeDatasetSummary({ upstream_pipeline: prov }),
      fastqRows: fastqs,
      rawFastqPaths: [fastqs[0].fastq_1, fastqs[0].fastq_2],
      fastqMd5s: md5s,
      salmonMappingStats: stats,
      upstreamProvenance: prov,
      pipelineConfig: cfg,
    });
    useSeqAnalystStore.getState().setPhase3ChartStyle('salmon_mapping_qc', {
      palette: 'okabe_ito',
      colorblind_mode: 'protanopia',
    });

    const zipBytes = await useSeqAnalystStore.getState().exportWorkspaceZipBytes('1.0.0');
    const zip = await JSZip.loadAsync(zipBytes);
    const provJson = JSON.parse(await zip.file('provenance.json')!.async('string'));
    expect(provJson.upstream_pipeline.mode).toBe('nfcore_rnaseq');
    expect(provJson.raw_fastq_paths).toEqual([fastqs[0].fastq_1, fastqs[0].fastq_2]);
    expect(provJson.fastq_md5s).toEqual(md5s);

    vi.spyOn(sidecarApi, 'restoreWorkspace').mockRejectedValueOnce(new Error('offline unit test'));
    useSeqAnalystStore.getState().resetWorkspace();
    expect(useSeqAnalystStore.getState().salmonMappingStats).toEqual([]);

    await useSeqAnalystStore.getState().importWorkspaceZipBytes(zipBytes);
    const restored = useSeqAnalystStore.getState();
    expect(restored.projectName).toBe('Phase 3 Roundtrip');
    expect(restored.upstreamProvenance?.tool_versions.salmon).toBe('2.11.0');
    expect(restored.rawFastqPaths).toEqual([fastqs[0].fastq_1, fastqs[0].fastq_2]);
    expect(restored.fastqMd5s).toEqual(md5s);
    expect(restored.salmonMappingStats).toHaveLength(3);
    expect(restored.pipelineConfig.mode).toBe('nfcore_rnaseq');
    expect(restored.fastqRows).toHaveLength(2);
    expect(restored.phase3ChartStyles.salmon_mapping_qc.palette).toBe('okabe_ito');
    expect(restored.phase3ChartStyles.salmon_mapping_qc.colorblind_mode).toBe('protanopia');
  });

  // =========================================================================
  // 4. SalmonMappingChart SVG Contract & Interactivity
  // =========================================================================
  it('SalmonMappingChart honors SVG/CVD/sorting/empty contracts and fires onSampleClick', () => {
    const stats = makeMappingStats();
    const markup = renderToStaticMarkup(<SalmonMappingChart data={stats} />);
    expect(markup).toContain('<svg');
    expect(markup).toContain('data-chart-type="salmon_mapping_qc"');
    expect(markup).toContain('Liberation Sans');
    expect(markup).toContain('stroke-width="0.65"');
    expect(markup).toContain('stroke-linecap="square"');
    expect(markup).toContain('data-sample-bar="Ctrl_1"');
    expect(markup).toContain('data-sample-bar="Stim_1"');
    expect(markup).toContain('data-sample-bar="Drug_1"');
    expect(markup).toContain('data-threshold-line="warning"');
    expect(markup).toContain('data-threshold-line="low"');

    // CVD filters
    for (const mode of ['deuteranopia', 'protanopia', 'grayscale'] as const) {
      const cvdMarkup = renderToStaticMarkup(
        <SalmonMappingChart data={stats} style={{ colorblind_mode: mode }} />
      );
      expect(cvdMarkup).toContain('<filter');
      expect(cvdMarkup).toContain('<feColorMatrix');
      expect(cvdMarkup).toContain('filter="url(#');
    }

    // sort_by: 'percent_mapped' places Drug_1 (42%) leftmost, then Stim_1 (64%), then Ctrl_1 (86%)
    const sortedMarkup = renderToStaticMarkup(
      <SalmonMappingChart data={stats} options={{ sort_by: 'percent_mapped' }} />
    );
    const extractBarX = (sid: string): number => {
      const m = sortedMarkup.match(
        new RegExp(`data-sample-bar="${sid}"[^>]*x="([\\d.]+)"`)
      );
      expect(m).not.toBeNull();
      return Number(m![1]);
    };
    expect(extractBarX('Drug_1')).toBeLessThan(extractBarX('Stim_1'));
    expect(extractBarX('Stim_1')).toBeLessThan(extractBarX('Ctrl_1'));

    // Empty state
    for (const emptyData of [null, []] as Array<SalmonSampleMappingStat[] | null>) {
      const emptyMarkup = renderToStaticMarkup(<SalmonMappingChart data={emptyData} />);
      expect(emptyMarkup).toContain('No Salmon mapping QC statistics available');
      expect(emptyMarkup).not.toContain('data-sample-bar=');
    }

    // Interactive click in jsdom
    const onSampleClick = vi.fn();
    const { container, unmount } = mountIntoJsdom(
      <SalmonMappingChart data={stats} onSampleClick={onSampleClick} />
    );
    try {
      const drugBar = container.querySelector('[data-sample-bar="Drug_1"]') as SVGRectElement;
      expect(drugBar).not.toBeNull();
      act(() => {
        drugBar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(onSampleClick).toHaveBeenCalledTimes(1);
      expect(onSampleClick.mock.calls[0][0].sample_id).toBe('Drug_1');
    } finally {
      unmount();
    }
  });

  // =========================================================================
  // 5. Phase 3 UI Components & Views (jsdom)
  // =========================================================================
  it('WelcomeHub renders Entry Point A, Environment Doctor pill variants, and launches Upstream view', async () => {
    installMockPreload({
      envDoctorCheck: vi.fn(async () =>
        makeEnvReport({
          nextflow: makeTool('nextflow', false, false),
          availableProfiles: ['direct_docker'],
          recommendedProfile: 'direct_docker',
        })
      ),
    });

    const { container, unmount } = mountIntoJsdom(
      <WelcomeHub
        onOpenWorkspaceDialog={async () => {}}
        onOpenWorkspacePath={async () => {}}
      />
    );
    try {
      await flushMicrotasks();
      expect(container.querySelector('[data-testid="entry-point-a-card"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="env-doctor-pill"]')?.textContent).toContain(
        'Direct Docker Ready'
      );

      // Update envDoctorReport to Nextflow (docker)
      act(() => {
        useSeqAnalystStore.setState({ envDoctorReport: makeEnvReport() });
      });
      expect(container.querySelector('[data-testid="env-doctor-pill"]')?.textContent).toContain(
        'Nextflow (docker) Ready'
      );

      const launchBtn = container.querySelector(
        '[data-testid="launch-upstream-pipeline-btn"]'
      ) as HTMLButtonElement;
      act(() => {
        launchBtn.click();
      });
      expect(useSeqAnalystStore.getState().activeSection).toBe('upstream_pipeline');
    } finally {
      unmount();
    }
  });

  it('UpstreamPipelineView switches all 4 tabs and UpstreamFastqTab scans pasted paths & orphan banners', async () => {
    const fastqRows = makeFastqRows();
    const scanWithOrphan: FastqScanResult = {
      rows: fastqRows,
      orphans: ['/data/fastq/Orphan_R1.fastq.gz'],
      unrecognized_files: ['/data/fastq/notes.txt'],
      warnings: ['Unpaired read detected for Orphan_R1.fastq.gz'],
      detected_read_type: 'PE',
      valid: false,
    };
    installMockPreload({
      fastqScanPair: vi.fn(async () => scanWithOrphan),
    });

    const { container, unmount } = mountIntoJsdom(<UpstreamPipelineView />);
    try {
      await flushMicrotasks();
      expect(container.querySelector('[data-testid="upstream-pipeline-view"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="fastq-dropzone"]')).not.toBeNull();

      for (const tabId of ['config', 'monitor', 'qc', 'fastq'] as const) {
        const btn = container.querySelector(
          `[data-testid="upstream-tab-${tabId}"]`
        ) as HTMLButtonElement;
        act(() => {
          btn.click();
        });
        await flushMicrotasks();
        if (tabId === 'config') {
          expect(container.querySelector('[data-testid="env-doctor-panel"]')).not.toBeNull();
        } else if (tabId === 'monitor') {
          expect(container.querySelector('[data-testid="resource-planner-panel"]')).not.toBeNull();
        } else if (tabId === 'qc') {
          expect(container.querySelector('[data-testid="multiqc-viewer-panel"]')).not.toBeNull();
        } else {
          expect(container.querySelector('[data-testid="fastq-dropzone"]')).not.toBeNull();
        }
      }

      // Exercise UpstreamFastqTab paste-paths scan + orphan banner + MD5
      const togglePaste = container.querySelector(
        '[data-testid="fastq-toggle-paste-btn"]'
      ) as HTMLButtonElement;
      act(() => {
        togglePaste.click();
      });

      const textarea = container.querySelector(
        '[data-testid="fastq-paste-textarea"]'
      ) as HTMLTextAreaElement;
      act(() => {
        setControlValue(
          textarea,
          '/data/fastq/Ctrl_1_R1.fastq.gz\n/data/fastq/Ctrl_1_R2.fastq.gz\n/data/fastq/Orphan_R1.fastq.gz'
        );
      });

      const scanBtn = container.querySelector(
        '[data-testid="fastq-scan-pasted-btn"]'
      ) as HTMLButtonElement;
      await act(async () => {
        scanBtn.click();
        await Promise.resolve();
      });
      await flushMicrotasks();

      expect(container.querySelector('[data-testid="fastq-pairs-table"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="fastq-row-Ctrl_1"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="fastq-orphan-banner"]')?.textContent).toContain(
        'Orphan_R1.fastq.gz'
      );

      const md5Btn = container.querySelector(
        '[data-testid="compute-fastq-md5-btn"]'
      ) as HTMLButtonElement;
      await act(async () => {
        md5Btn.click();
        await Promise.resolve();
      });
      await flushMicrotasks();
      expect(Object.keys(useSeqAnalystStore.getState().fastqMd5s)).toHaveLength(4);
    } finally {
      unmount();
    }
  });

  it('UpstreamConfigTab switches Mode 1/2, toggles Salmon advanced panel, and shows Env Doctor, tx2gene & ref progress', async () => {
    installMockPreload();
    useSeqAnalystStore.setState({
      pipelineConfig: {
        ...createDefaultPipelineConfig(),
        gtf_path: '/refs/demo.gtf',
      },
      refDownloadProgress: {
        job_id: 'j_ref',
        bundle_id: 'gencode_human_grch38',
        stage: 'downloading_gtf',
        file_name: 'gencode.v47.annotation.gtf.gz',
        bytes_downloaded: 50,
        total_bytes: 100,
        percent: 50,
        speed_mb_s: 12.5,
        message: 'Downloading GTF...',
      },
    });

    const { container, unmount } = mountIntoJsdom(<UpstreamConfigTab />);
    try {
      await flushMicrotasks();
      expect(container.querySelector('[data-testid="env-doctor-panel"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="tx2gene-cache-badge"]')?.textContent).toContain(
        'tx2gene Cached'
      );
      expect(container.querySelector('[data-testid="ref-download-progress"]')?.textContent).toContain(
        'downloading_gtf'
      );

      expect(container.querySelector('[data-testid="salmon-advanced-panel"]')).toBeNull();
      const advToggle = container.querySelector(
        '[data-testid="toggle-salmon-advanced"]'
      ) as HTMLButtonElement;
      act(() => {
        advToggle.click();
      });
      expect(container.querySelector('[data-testid="salmon-advanced-panel"]')).not.toBeNull();

      const mode2Btn = container.querySelector(
        '[data-testid="pipeline-mode-nfcore_rnaseq"]'
      ) as HTMLButtonElement;
      act(() => {
        mode2Btn.click();
      });
      expect(useSeqAnalystStore.getState().pipelineConfig.mode).toBe('nfcore_rnaseq');
      expect(container.textContent).toContain('nf-core/rnaseq Release');
    } finally {
      unmount();
    }
  });

  it('UpstreamMonitorTab triggers dry-run and renders log stream + stage pills, and UpstreamQcTab renders SalmonMappingChart + MultiQC iframe', async () => {
    const fastqRows = makeFastqRows();
    const { api } = installMockPreload({
      pipelineStart: vi.fn(async (cfg): Promise<PipelineRunSummary> => {
        useSeqAnalystStore.setState({
          pipelineLogs: [
            {
              run_id: cfg.run_id,
              timestamp_utc: '2026-11-25T07:05:00Z',
              stream: 'system',
              stage: 'dry_run',
              line: '[dry-run] MultiQC report aggregation verified',
            },
          ],
        });
        return {
          run_id: cfg.run_id,
          mode: cfg.mode,
          profile: cfg.profile,
          status: 'completed',
          outdir: cfg.outdir,
          quant_dirs: {},
          stage_statuses: fastqRows.map((r) => ({
            sample_id: r.sample_id,
            stage: 'done',
            status: 'completed',
            progress_pct: 100,
          })),
          trace_entries: [],
          mapping_stats: [],
        };
      }),
    });

    useSeqAnalystStore.setState({
      fastqRows,
      pipelineConfig: {
        ...createDefaultPipelineConfig(),
        outdir: '/tmp/dryrun_out',
        samples: fastqRows,
      },
    });

    const monitorMount = mountIntoJsdom(<UpstreamMonitorTab />);
    try {
      await flushMicrotasks();
      const dryRunBtn = monitorMount.container.querySelector(
        '[data-testid="pipeline-dryrun-btn"]'
      ) as HTMLButtonElement;
      await act(async () => {
        dryRunBtn.click();
        await Promise.resolve();
      });
      await flushMicrotasks();

      expect(api.pipelineStart).toHaveBeenCalledTimes(1);
      expect(
        monitorMount.container.querySelector('[data-testid="pipeline-status-badge"]')?.textContent
      ).toBe('COMPLETED');
      expect(
        monitorMount.container.querySelector('[data-testid="pipeline-log-stream"]')?.textContent
      ).toContain('[dry-run] MultiQC report aggregation verified');
      expect(
        monitorMount.container.querySelector('[data-testid="pipeline-stage-pills"]')?.textContent
      ).toContain('Ctrl_1');
    } finally {
      monitorMount.unmount();
    }

    useSeqAnalystStore.setState({
      salmonMappingStats: makeMappingStats(),
      pipelineRunSummary: {
        run_id: 'run_qc',
        mode: 'salmonflow_dsl2',
        profile: 'docker',
        status: 'completed',
        outdir: '/tmp/qc_out',
        multiqc_report_path: '/tmp/qc_out/multiqc/multiqc_report.html',
        quant_dirs: {},
        stage_statuses: [],
        trace_entries: [],
        mapping_stats: makeMappingStats(),
      },
    });

    const qcMount = mountIntoJsdom(<UpstreamQcTab />);
    try {
      await flushMicrotasks();
      expect(
        qcMount.container.querySelector(
          '[data-testid="upstream-salmon-mapping-canvas"] svg[data-chart-type="salmon_mapping_qc"]'
        )
      ).not.toBeNull();
      const iframe = qcMount.container.querySelector(
        '[data-testid="multiqc-iframe"]'
      ) as HTMLIFrameElement;
      expect(iframe).not.toBeNull();
      expect(iframe.getAttribute('srcdoc')).toContain('MultiQC Report');
    } finally {
      qcMount.unmount();
    }
  });

  it('SamplesDesignView & DifferentialView enforce Bioconductor R-bridge disabled/enabled states', async () => {
    installMockPreload();
    useSeqAnalystStore.setState({
      datasetSummary: makeDatasetSummary({ source_type: 'quant_sf' }),
      sampleMetadata: makeDatasetSummary().samples,
      rBridgeStatus: {
        available: false,
        mode: 'none',
        r_version: null,
        packages: { DESeq2: false, apeglm: false, fgsea: false, tximport: false },
        docker_image: null,
        message: 'R unavailable',
      },
    });

    // 1. Disabled when R bridge is unavailable
    const sd1 = mountIntoJsdom(<SamplesDesignView />);
    const dv1 = mountIntoJsdom(<DifferentialView />);
    try {
      await flushMicrotasks();
      const rBtnDisabled = sd1.container.querySelector(
        '[data-testid="deseq-engine-bioconductor_r"]'
      ) as HTMLButtonElement;
      expect(rBtnDisabled.disabled).toBe(true);

      const deSelect1 = dv1.container.querySelector(
        '[data-testid="de-engine-select"]'
      ) as HTMLSelectElement;
      const rOption1 = deSelect1.querySelector(
        'option[value="bioconductor_r"]'
      ) as HTMLOptionElement;
      expect(rOption1.disabled).toBe(true);
    } finally {
      sd1.unmount();
      dv1.unmount();
    }

    // 2. Enabled when R bridge is available on quant_sf, still disabled on idep_deseq2
    useSeqAnalystStore.setState({
      rBridgeStatus: {
        available: true,
        mode: 'docker_r',
        r_version: '4.4.1',
        packages: { DESeq2: true, apeglm: true, fgsea: true, tximport: true },
        docker_image: 'seqanalyst-pipeline:latest',
        message: 'Docker R ready',
      },
    });

    const sd2 = mountIntoJsdom(<SamplesDesignView />);
    const dv2 = mountIntoJsdom(<DifferentialView />);
    try {
      await flushMicrotasks();
      const rBtnEnabled = sd2.container.querySelector(
        '[data-testid="deseq-engine-bioconductor_r"]'
      ) as HTMLButtonElement;
      expect(rBtnEnabled.disabled).toBe(false);
      act(() => {
        rBtnEnabled.click();
      });
      expect(useSeqAnalystStore.getState().deseqParams.engine).toBe('bioconductor_r');

      const deSelect2 = dv2.container.querySelector(
        '[data-testid="de-engine-select"]'
      ) as HTMLSelectElement;
      const rOption2 = deSelect2.querySelector(
        'option[value="bioconductor_r"]'
      ) as HTMLOptionElement;
      expect(rOption2.disabled).toBe(false);

      // idep_deseq2 forces disabled even when R bridge is available
      act(() => {
        useSeqAnalystStore.setState({
          datasetSummary: makeDatasetSummary({ source_type: 'idep_deseq2' }),
        });
      });
      expect(rBtnEnabled.disabled).toBe(true);
      expect(rOption2.disabled).toBe(true);
    } finally {
      sd2.unmount();
      dv2.unmount();
    }
  });

  it('PublishView shows GEO FASTQ/MD5 summary, forwards raw_fastq_paths, and previews/exports Nextflow bundle', async () => {
    installMockPreload();
    const summary = makeDatasetSummary({
      raw_fastq_paths: [
        '/data/fastq/Ctrl_1_R1.fastq.gz',
        '/data/fastq/Ctrl_1_R2.fastq.gz',
      ],
      fastq_md5s: {
        '/data/fastq/Ctrl_1_R1.fastq.gz': 'aaaa1111bbbb2222cccc3333dddd4444',
        '/data/fastq/Ctrl_1_R2.fastq.gz': 'eeee5555ffff6666aaaa7777bbbb8888',
      },
    });

    const geoSpy = vi.spyOn(sidecarApi, 'exportGeoPack').mockResolvedValue({
      output_dir: '/tmp/mock_export',
      processed_counts_path: '/tmp/mock_export/processed_counts.tsv',
      processed_tpm_path: '/tmp/mock_export/processed_tpm.tsv',
      md5_table_path: '/tmp/mock_export/fastq_md5_checksums.tsv',
      metadata_xlsx_path: '/tmp/mock_export/geo_metadata.xlsx',
      included_files: ['fastq_md5_checksums.tsv', 'geo_metadata.xlsx'],
    });
    const nfSpy = vi.spyOn(sidecarApi, 'exportNextflowBundle').mockImplementation(async (req) => ({
      samplesheet_csv: 'sample,fastq_1,fastq_2,strandedness\nCtrl_1,/data/fastq/Ctrl_1_R1.fastq.gz,/data/fastq/Ctrl_1_R2.fastq.gz,auto\n',
      params_json: JSON.stringify({ input: 'samplesheet.csv', mode: req.mode }, null, 2),
      nextflow_config: `profiles { ${req.profile} {} }`,
      launch_command: `nextflow run main.nf -profile ${req.profile} -params-file params.json`,
      written_files: req.output_dir
        ? [
            `${req.output_dir}/samplesheet.csv`,
            `${req.output_dir}/params.json`,
            `${req.output_dir}/nextflow.config`,
          ]
        : [],
    }));

    useSeqAnalystStore.setState({
      datasetSummary: summary,
      sampleMetadata: summary.samples,
    });

    const chartRefs: React.MutableRefObject<Partial<Record<ChartTypeId, SVGSVGElement | null>>> = {
      current: {},
    };
    const { container, unmount } = mountIntoJsdom(<PublishView chartRefs={chartRefs} />);
    try {
      await flushMicrotasks();
      const geoPanel = container.querySelector('[data-testid="publish-geo-panel"]')!;
      expect(geoPanel.textContent).toContain('Attached FASTQs: 2');
      expect(geoPanel.textContent).toContain('Precomputed MD5s: 2');

      const geoBtn = container.querySelector(
        '[data-testid="publish-geo-pack-btn"]'
      ) as HTMLButtonElement;
      await act(async () => {
        geoBtn.click();
        await Promise.resolve();
      });
      await flushMicrotasks();

      expect(geoSpy).toHaveBeenCalledTimes(1);
      expect(geoSpy.mock.calls[0][0].raw_fastq_paths).toEqual([
        '/data/fastq/Ctrl_1_R1.fastq.gz',
        '/data/fastq/Ctrl_1_R2.fastq.gz',
      ]);

      const previewBtn = container.querySelector(
        '[data-testid="preview-nextflow-bundle-btn"]'
      ) as HTMLButtonElement;
      await act(async () => {
        previewBtn.click();
        await Promise.resolve();
      });
      await flushMicrotasks();

      expect(nfSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          dataset_id: 'ds_p3_1',
          output_dir: null,
        })
      );
      const nfPanel = container.querySelector('[data-testid="publish-nextflow-bundle-panel"]')!;
      expect(nfPanel.textContent).toContain('Launch Command:');
      expect(nfPanel.textContent).toContain('sample,fastq_1,fastq_2,strandedness');

      const exportNfBtn = container.querySelector(
        '[data-testid="publish-nextflow-bundle-btn"]'
      ) as HTMLButtonElement;
      await act(async () => {
        exportNfBtn.click();
        await Promise.resolve();
      });
      await flushMicrotasks();
      expect(nfSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          dataset_id: 'ds_p3_1',
          output_dir: '/tmp/mock_export',
        })
      );
      expect(nfPanel.textContent).toContain('samplesheet.csv');
    } finally {
      unmount();
    }
  });
});
