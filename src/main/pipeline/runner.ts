import { ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  ExecutionTraceEntry,
  FastqPairRow,
  PipelineLogEntry,
  PipelineRunConfig,
  PipelineRunSummary,
  PipelineStageStatus,
  PipelineStatusEvent,
  PipelineTelemetryPoint,
  ResourcePlan,
} from '@shared/types';
import { writeRunConfigArtifacts } from './nfcoreGenerator';
import {
  mapProcessNameToStage,
  parseExecutionTrace,
  parseSalmonMetaAndFastp,
  resolvePipelineOutputArtifacts,
} from './parsers';
import { resolvePipelineConfig, resolvePipelineMainNf } from './pathResolver';
import { planPipelineResources, validatePipelineRunConfig } from './resourcePlanner';
import { PipelineTelemetryRecorder } from './telemetry';
import { quotePosixShellArg, translateWsl2Path } from './wsl2';

export interface PipelineRunnerCallbacks {
  onLog?: (entry: PipelineLogEntry) => void;
  onTelemetry?: (point: PipelineTelemetryPoint) => void;
  onStatus?: (evt: PipelineStatusEvent) => void;
}

interface ActiveRunState {
  runId: string;
  child: ChildProcess | null;
  containerNames: Set<string>;
  cancelled: boolean;
  recorder: PipelineTelemetryRecorder | null;
}

const NEXTFLOW_TASK_LINE_RE =
  /\[([0-9a-f]{2}\/[0-9a-f]+)\]\s+(?:process\s+>\s+)?([A-Za-z0-9_:]+)(?:\s+\(([^)]+)\))?.*?(?:\b(cached|submitted|running)\b|✔|✘)/i;

function makeLog(
  runId: string,
  stream: PipelineLogEntry['stream'],
  line: string,
  stage?: string | null
): PipelineLogEntry {
  return {
    run_id: runId,
    timestamp_utc: new Date().toISOString(),
    stream,
    stage: stage ?? null,
    line,
  };
}

function uniqueSampleIds(samples: FastqPairRow[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of samples) {
    if (!seen.has(s.sample_id)) {
      seen.add(s.sample_id);
      out.push(s.sample_id);
    }
  }
  return out;
}

function resolveNextflowExecutable(): string {
  if (process.platform !== 'win32') {
    const localNf = path.join(os.homedir(), '.local', 'bin', 'nextflow');
    if (fs.existsSync(localNf)) return localNf;
  }
  return 'nextflow';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function killChildProcessTree(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (!pid) return;

  if (process.platform === 'win32') {
    await new Promise<void>((resolve) => {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {
        resolve();
      });
    });
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore
    }
    return;
  }

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // already dead
    }
  }

  const exited = await new Promise<boolean>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => resolve(false), 2500);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

  if (!exited) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // already dead
      }
    }
  }
}

async function removeDockerContainers(containerNames: Set<string>): Promise<void> {
  if (containerNames.size === 0) return;
  const names = Array.from(containerNames);
  await Promise.all(
    names.map(
      (name) =>
        new Promise<void>((resolve) => {
          execFile('docker', ['rm', '-f', name], { timeout: 5000, windowsHide: true }, () => {
            resolve();
          });
        })
    )
  );
  containerNames.clear();
}

export class PipelineRunner {
  private activeRun: ActiveRunState | null = null;
  private startingRun = false;

  private buildInitialSummary(
    config: PipelineRunConfig,
    plan: ResourcePlan,
    startedAtUtc: string,
    artifacts: {
      samplesheetPath: string;
      paramsJsonPath: string;
      nextflowConfigPath: string | null;
    }
  ): PipelineRunSummary {
    const sampleIds = uniqueSampleIds(config.samples);
    return {
      run_id: config.run_id,
      mode: config.mode,
      profile: config.profile,
      status: 'running',
      started_at_utc: startedAtUtc,
      finished_at_utc: null,
      outdir: path.resolve(config.outdir),
      samplesheet_path: artifacts.samplesheetPath,
      params_json_path: artifacts.paramsJsonPath,
      nextflow_config_path: artifacts.nextflowConfigPath,
      multiqc_report_path: null,
      execution_trace_path: null,
      cpu_usage_csv_path: null,
      run_summary_log_path: null,
      merged_counts_path: null,
      merged_tpm_path: null,
      quant_dirs: {},
      stage_statuses: sampleIds.map((sample_id) => ({
        sample_id,
        stage: 'queued',
        status: 'pending',
        progress_pct: 0,
        message: 'Queued',
      })),
      trace_entries: [],
      mapping_stats: [],
      resource_plan: plan,
      launch_command: null,
      exit_code: null,
      error: null,
    };
  }

  public async start(
    config: PipelineRunConfig,
    callbacks: PipelineRunnerCallbacks = {}
  ): Promise<PipelineRunSummary> {
    return this.execute(config, false, callbacks);
  }

  public async resume(
    config: PipelineRunConfig,
    callbacks: PipelineRunnerCallbacks = {}
  ): Promise<PipelineRunSummary> {
    return this.execute({ ...config, resume: true }, true, callbacks);
  }

  public async cancel(): Promise<{ cancelled: boolean; message: string; run_id?: string }> {
    const run = this.activeRun;
    if (!run) {
      return { cancelled: false, message: 'No active pipeline run to cancel.' };
    }
    run.cancelled = true;
    const tasks: Promise<void>[] = [];
    if (run.child) {
      tasks.push(killChildProcessTree(run.child));
    }
    tasks.push(removeDockerContainers(run.containerNames));
    await Promise.all(tasks);
    return {
      cancelled: true,
      run_id: run.runId,
      message: `Cancellation requested for pipeline run ${run.runId}.`,
    };
  }

  public async shutdown(): Promise<void> {
    if (this.activeRun) {
      await this.cancel();
    }
  }

  private async execute(
    rawConfig: PipelineRunConfig,
    forceResume: boolean,
    callbacks: PipelineRunnerCallbacks
  ): Promise<PipelineRunSummary> {
    if (this.activeRun || this.startingRun) {
      throw new Error('A pipeline run is already in progress.');
    }
    this.startingRun = true;

    let config: PipelineRunConfig;
    let plan: ResourcePlan;
    let outdir: string;
    let artifacts: {
      samplesheetPath: string;
      paramsJsonPath: string;
      nextflowConfigPath: string | null;
    };
    let startedAtUtc: string;
    let summary: PipelineRunSummary;
    let recorder: PipelineTelemetryRecorder;
    let runState: ActiveRunState;

    try {
      config = {
        ...rawConfig,
        resume: forceResume || rawConfig.resume,
      };
      validatePipelineRunConfig(config);

      const nFiles = config.samples.reduce(
        (acc, row) => acc + (row.fastq_2 ? 2 : 1),
        0
      );
      plan = planPipelineResources({
        cpuBudget: config.cpu_budget,
        ramBudgetMb: config.ram_budget_mb,
        nFiles,
        ramLimitGb: config.salmon.ramLimitGb ?? null,
      });

      outdir = path.resolve(config.outdir);
      artifacts = await writeRunConfigArtifacts(config, plan);
      startedAtUtc = new Date().toISOString();
      summary = this.buildInitialSummary(config, plan, startedAtUtc, artifacts);

      recorder = new PipelineTelemetryRecorder(
        config.run_id,
        outdir,
        config.ram_budget_mb,
        uniqueSampleIds(config.samples).length
      );
      await recorder.init();
      summary.cpu_usage_csv_path = recorder.cpuUsageCsvPath;
      summary.run_summary_log_path = recorder.runSummaryLogPath;

      runState = {
        runId: config.run_id,
        child: null,
        containerNames: new Set<string>(),
        cancelled: false,
        recorder,
      };
      this.activeRun = runState;
    } finally {
      this.startingRun = false;
    }

    const stageMap = new Map<string, PipelineStageStatus>();
    for (const s of summary.stage_statuses) {
      stageMap.set(s.sample_id, s);
    }

    const syncStageStatuses = (): PipelineStageStatus[] => {
      const list = Array.from(stageMap.values());
      const doneCount = list.filter(
        (s) => s.stage === 'done' && (s.status === 'completed' || s.status === 'cached')
      ).length;
      const active = list.find((s) => s.status === 'running');
      recorder.updateState(
        active?.stage ?? 'running',
        active?.sample_id ?? null,
        doneCount,
        list
      );
      summary.stage_statuses = list;
      return list;
    };

    callbacks.onStatus?.({
      run_id: config.run_id,
      status: 'running',
      summary: { ...summary },
    });
    recorder.startPolling(callbacks.onTelemetry, 1500);

    try {
      let exitCode = 0;
      if (config.dry_run) {
        summary.launch_command = this.buildLaunchCommandPreview(config, artifacts);
        await this.runDrySimulation(config, stageMap, syncStageStatuses, callbacks, runState);
      } else if (config.profile === 'direct_docker') {
        summary.launch_command = `docker run --rm ${config.docker_image || 'seqanalyst-pipeline:latest'} (Mode 1 Direct Container Pipeline)`;
        exitCode = await this.runDirectDocker(
          config,
          plan,
          stageMap,
          syncStageStatuses,
          callbacks,
          runState
        );
      } else {
        const result = await this.runNextflow(
          config,
          artifacts,
          stageMap,
          syncStageStatuses,
          callbacks,
          runState
        );
        summary.launch_command = result.launchCommand;
        exitCode = result.exitCode;
      }

      summary.exit_code = exitCode;
      summary.finished_at_utc = new Date().toISOString();

      if (runState.cancelled) {
        summary.status = 'cancelled';
        summary.error = 'Pipeline run cancelled by user.';
      } else if (exitCode !== 0) {
        summary.status = 'failed';
        summary.error = `Pipeline exited with non-zero code ${exitCode}.`;
      } else {
        summary.status = 'completed';
        for (const [sampleId, st] of stageMap.entries()) {
          stageMap.set(sampleId, {
            ...st,
            stage: 'done',
            status: 'completed',
            progress_pct: 100,
            message: 'Completed',
          });
        }
        syncStageStatuses();
      }

      const outArtifacts = await resolvePipelineOutputArtifacts(outdir);
      summary.merged_counts_path = outArtifacts.mergedCountsPath;
      summary.merged_tpm_path = outArtifacts.mergedTpmPath;
      summary.multiqc_report_path = outArtifacts.multiqcReportPath;
      summary.execution_trace_path = outArtifacts.executionTracePath;

      if (outArtifacts.executionTracePath) {
        try {
          const traceText = await fsp.readFile(outArtifacts.executionTracePath, 'utf8');
          const parsedTrace: ExecutionTraceEntry[] = parseExecutionTrace(traceText);
          summary.trace_entries = parsedTrace;
        } catch {
          // ignore unreadable trace
        }
      }

      const { mappingStats, quantDirs } = await parseSalmonMetaAndFastp(outdir, config.samples);
      summary.mapping_stats = mappingStats;
      summary.quant_dirs = quantDirs;

      recorder.sampleNow(callbacks.onTelemetry);
      await recorder.close();
      await recorder.writeRunSummaryLog(summary, plan);

      const finalStatus: PipelineStatusEvent['status'] =
        summary.status === 'failed' || summary.status === 'cancelled'
          ? summary.status
          : 'completed';
      callbacks.onStatus?.({
        run_id: config.run_id,
        status: finalStatus,
        summary: { ...summary },
        error: summary.error,
      });

      return summary;
    } catch (err) {
      summary.finished_at_utc = new Date().toISOString();
      summary.status = runState.cancelled ? 'cancelled' : 'failed';
      summary.error = err instanceof Error ? err.message : String(err);
      await recorder.close().catch(() => undefined);
      await recorder.writeRunSummaryLog(summary, plan).catch(() => undefined);

      callbacks.onStatus?.({
        run_id: config.run_id,
        status: runState.cancelled ? 'cancelled' : 'failed',
        summary: { ...summary },
        error: summary.error,
      });
      return summary;
    } finally {
      await removeDockerContainers(runState.containerNames).catch(() => undefined);
      this.activeRun = null;
    }
  }

  private buildLaunchCommandPreview(
    config: PipelineRunConfig,
    artifacts: {
      samplesheetPath: string;
      paramsJsonPath: string;
      nextflowConfigPath: string | null;
    }
  ): string {
    const workDir = config.work_dir
      ? path.resolve(config.work_dir)
      : path.join(path.resolve(config.outdir), 'work');
    if (config.mode === 'nfcore_rnaseq') {
      const resumeFlag = config.resume ? ' -resume' : '';
      return `nextflow run nf-core/rnaseq -r ${config.nfcore.release} -profile ${config.profile} -params-file "${artifacts.paramsJsonPath}" -c "${artifacts.nextflowConfigPath ?? ''}" -w "${workDir}"${resumeFlag}`;
    }
    const mainNf = resolvePipelineMainNf();
    const resumeFlag = config.resume ? ' -resume' : '';
    return `nextflow run "${mainNf}" -profile ${config.profile} -params-file "${artifacts.paramsJsonPath}" -w "${workDir}"${resumeFlag}`;
  }

  private async runDrySimulation(
    config: PipelineRunConfig,
    stageMap: Map<string, PipelineStageStatus>,
    syncStageStatuses: () => PipelineStageStatus[],
    callbacks: PipelineRunnerCallbacks,
    runState: ActiveRunState
  ): Promise<void> {
    const stages: Array<{ stage: PipelineStageStatus['stage']; pct: number; label: string }> = [
      { stage: 'fastqc', pct: 15, label: 'FastQC read quality check (dry-run)' },
      { stage: 'fastp', pct: 35, label: 'fastp adapter & quality trimming (dry-run)' },
      { stage: 'salmon_index', pct: 50, label: 'Salmon index check (dry-run)' },
      { stage: 'salmon_quant', pct: 75, label: 'Salmon selective alignment (dry-run)' },
      { stage: 'tximport', pct: 90, label: 'tximport gene-level aggregation (dry-run)' },
      { stage: 'multiqc', pct: 97, label: 'MultiQC report aggregation (dry-run)' },
    ];

    callbacks.onLog?.(
      makeLog(config.run_id, 'system', `Starting dry-run simulation for ${stageMap.size} sample(s)...`)
    );

    for (const step of stages) {
      if (runState.cancelled) return;
      for (const sampleId of stageMap.keys()) {
        stageMap.set(sampleId, {
          sample_id: sampleId,
          stage: step.stage,
          status: 'running',
          progress_pct: step.pct,
          message: step.label,
        });
      }
      syncStageStatuses();
      callbacks.onLog?.(makeLog(config.run_id, 'stdout', `[dry-run] ${step.label}`, step.stage));
      await sleep(80);
    }
  }

  private async runNextflow(
    config: PipelineRunConfig,
    artifacts: {
      samplesheetPath: string;
      paramsJsonPath: string;
      nextflowConfigPath: string | null;
    },
    stageMap: Map<string, PipelineStageStatus>,
    syncStageStatuses: () => PipelineStageStatus[],
    callbacks: PipelineRunnerCallbacks,
    runState: ActiveRunState
  ): Promise<{ exitCode: number; launchCommand: string }> {
    const outdir = path.resolve(config.outdir);
    const workDir = config.work_dir
      ? path.resolve(config.work_dir)
      : path.join(outdir, 'work');
    await fsp.mkdir(workDir, { recursive: true });

    const useWsl2 = Boolean(config.use_wsl2 && process.platform === 'win32');
    const toExecPath = (p: string): string => {
      if (!useWsl2) return p;
      const tr = translateWsl2Path(p, 'win_to_wsl');
      if (!tr.valid) {
        throw new Error(`WSL2 path translation failed for "${p}": ${tr.error ?? 'invalid path'}`);
      }
      return tr.translatedPath;
    };

    const nfArgs: string[] = ['run'];
    if (config.mode === 'nfcore_rnaseq') {
      nfArgs.push('nf-core/rnaseq', '-r', config.nfcore.release || '3.x');
    } else {
      nfArgs.push(toExecPath(resolvePipelineMainNf()));
      nfArgs.push('-c', toExecPath(resolvePipelineConfig()));
    }

    nfArgs.push(
      '-profile',
      config.profile,
      '-params-file',
      toExecPath(artifacts.paramsJsonPath),
      '-w',
      toExecPath(workDir)
    );
    if (config.mode === 'nfcore_rnaseq' && artifacts.nextflowConfigPath) {
      nfArgs.push('-c', toExecPath(artifacts.nextflowConfigPath));
    }
    if (config.resume) {
      nfArgs.push('-resume');
    }

    let spawnCmd: string;
    let spawnArgs: string[];
    if (useWsl2) {
      const bashCmd = `export PATH="$HOME/.local/bin:$PATH"; nextflow ${nfArgs
        .map(quotePosixShellArg)
        .join(' ')}`;
      spawnCmd = 'wsl.exe';
      spawnArgs = [];
      if (config.wsl2_distro) {
        spawnArgs.push('-d', config.wsl2_distro);
      }
      spawnArgs.push('-e', 'bash', '-lc', bashCmd);
    } else {
      spawnCmd = resolveNextflowExecutable();
      spawnArgs = nfArgs;
    }

    const launchCommand = `${spawnCmd} ${spawnArgs.join(' ')}`;
    callbacks.onLog?.(makeLog(config.run_id, 'system', `Launching: ${launchCommand}`));

    const handleLine = (stream: 'stdout' | 'stderr', rawLine: string): void => {
      const clean = rawLine.replace(/\x1b\[[0-9;]*m/g, '').trim();
      if (!clean) return;

      const m = NEXTFLOW_TASK_LINE_RE.exec(clean);
      let stageTag: string | null = null;
      if (m) {
        const procName = m[2];
        const tag = m[3];
        const stage = mapProcessNameToStage(procName);
        stageTag = stage;
        const isCached = /cached/i.test(clean);
        const isDone = clean.includes('✔');
        const isErr = clean.includes('✘');

        const sortedIds = Array.from(stageMap.keys()).sort((a, b) => b.length - a.length);
        let targetSamples: string[];
        if (tag) {
          const matched = sortedIds.find(
            (sid) => tag === sid || tag.startsWith(`${sid}_L`)
          );
          targetSamples = matched ? [matched] : [];
        } else {
          targetSamples = sortedIds;
        }
        for (const sid of targetSamples) {
          stageMap.set(sid, {
            sample_id: sid,
            stage,
            status: isErr ? 'failed' : isCached ? 'cached' : isDone ? 'completed' : 'running',
            progress_pct: isDone || isCached ? 95 : 50,
            message: clean,
          });
        }
        syncStageStatuses();
      }
      callbacks.onLog?.(makeLog(config.run_id, stream, clean, stageTag));
    };

    const exitCode = await new Promise<number>((resolve, reject) => {
      const child = spawn(spawnCmd, spawnArgs, {
        cwd: outdir,
        detached: process.platform !== 'win32',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      runState.child = child;

      let outBuf = '';
      let errBuf = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        outBuf += chunk.toString('utf8');
        const lines = outBuf.split(/\r?\n/);
        outBuf = lines.pop() ?? '';
        for (const l of lines) handleLine('stdout', l);
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        errBuf += chunk.toString('utf8');
        const lines = errBuf.split(/\r?\n/);
        errBuf = lines.pop() ?? '';
        for (const l of lines) handleLine('stderr', l);
      });
      child.once('error', reject);
      child.once('close', (code) => {
        if (outBuf) handleLine('stdout', outBuf);
        if (errBuf) handleLine('stderr', errBuf);
        runState.child = null;
        resolve(code ?? 1);
      });
    });

    return { exitCode, launchCommand };
  }

  private async runDockerCmd(
    runState: ActiveRunState,
    dockerImage: string,
    containerName: string,
    mounts: Array<{ host: string; container: string; ro?: boolean }>,
    innerArgs: string[],
    stage: PipelineStageStatus['stage'],
    callbacks: PipelineRunnerCallbacks
  ): Promise<number> {
    if (runState.cancelled) return 130;
    const image = dockerImage || 'seqanalyst-pipeline:latest';
    const userFlags =
      process.platform !== 'win32' && typeof process.getuid === 'function' && typeof process.getgid === 'function'
        ? ['-u', `${process.getuid()}:${process.getgid()}`]
        : [];
    const mountArgs: string[] = [];
    for (const m of mounts) {
      mountArgs.push('-v', `${m.host}:${m.container}:${m.ro ? 'ro' : 'rw'}`);
    }
    const args = ['run', '--rm', '--name', containerName, ...userFlags, ...mountArgs, image, ...innerArgs];
    runState.containerNames.add(containerName);
    callbacks.onLog?.(makeLog(runState.runId, 'system', `docker ${args.join(' ')}`, stage));

    try {
      return await new Promise<number>((resolve, reject) => {
        const child = spawn('docker', args, {
          detached: process.platform !== 'win32',
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        runState.child = child;
        child.stdout?.on('data', (c: Buffer) => {
          for (const l of c.toString('utf8').split(/\r?\n/)) {
            if (l.trim()) callbacks.onLog?.(makeLog(runState.runId, 'stdout', l, stage));
          }
        });
        child.stderr?.on('data', (c: Buffer) => {
          for (const l of c.toString('utf8').split(/\r?\n/)) {
            if (l.trim()) callbacks.onLog?.(makeLog(runState.runId, 'stderr', l, stage));
          }
        });
        child.once('error', reject);
        child.once('close', (code) => {
          runState.child = null;
          resolve(code ?? 1);
        });
      });
    } finally {
      runState.containerNames.delete(containerName);
    }
  }

  private async runDirectDocker(
    config: PipelineRunConfig,
    plan: ResourcePlan,
    stageMap: Map<string, PipelineStageStatus>,
    syncStageStatuses: () => PipelineStageStatus[],
    callbacks: PipelineRunnerCallbacks,
    runState: ActiveRunState
  ): Promise<number> {
    const outdir = path.resolve(config.outdir);
    const dockerImage = config.docker_image || 'seqanalyst-pipeline:latest';
    const fastqcDir = path.join(outdir, 'fastqc');
    const fastpDir = path.join(outdir, 'fastp');
    const salmonDir = path.join(outdir, 'salmon');
    const tximportDir = path.join(outdir, 'tximport');
    const multiqcDir = path.join(outdir, 'multiqc');
    await Promise.all([
      fsp.mkdir(fastqcDir, { recursive: true }),
      fsp.mkdir(fastpDir, { recursive: true }),
      fsp.mkdir(salmonDir, { recursive: true }),
      fsp.mkdir(tximportDir, { recursive: true }),
      fsp.mkdir(multiqcDir, { recursive: true }),
    ]);

    const safeRunTag = config.run_id.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 24);
    const fastqcMem = Math.max(250, Math.min(10000, plan.fastqcMemoryMb));
    const fastpThreads = Math.max(1, Math.min(8, plan.fastpThreads));

    // Group lanes by sample_id
    const bySample = new Map<string, FastqPairRow[]>();
    for (const row of config.samples) {
      const list = bySample.get(row.sample_id) ?? [];
      list.push(row);
      bySample.set(row.sample_id, list);
    }

    // 1. FastQC & fastp per sample/lane
    const trimmedBySample = new Map<string, Array<{ r1: string; r2: string | null }>>();
    let stepIdx = 0;
    for (const [sampleId, rows] of bySample.entries()) {
      const trimmedLanes: Array<{ r1: string; r2: string | null }> = [];
      for (let laneIdx = 0; laneIdx < rows.length; laneIdx += 1) {
        if (runState.cancelled) return 130;
        stepIdx += 1;
        const row = rows[laneIdx];
        const prefix = `${sampleId}_L${laneIdx + 1}`;
        const r1Dir = path.dirname(path.resolve(row.fastq_1));
        const r1Base = path.basename(row.fastq_1);
        const r2Base = row.fastq_2 ? path.basename(row.fastq_2) : null;

        // FastQC
        stageMap.set(sampleId, {
          sample_id: sampleId,
          stage: 'fastqc',
          status: 'running',
          progress_pct: 15,
          message: `FastQC (${prefix})`,
        });
        syncStageStatuses();

        const fqcFiles = r2Base ? [`/in1/${r1Base}`, `/in2/${r2Base}`] : [`/in1/${r1Base}`];
        const fqcMounts = [
          { host: r1Dir, container: '/in1', ro: true },
          { host: fastqcDir, container: '/out' },
        ];
        if (row.fastq_2) {
          fqcMounts.push({ host: path.dirname(path.resolve(row.fastq_2)), container: '/in2', ro: true });
        }
        const fqcCode = await this.runDockerCmd(
          runState,
          dockerImage,
          `seqanalyst_${safeRunTag}_fastqc_${stepIdx}`,
          fqcMounts,
          [
            'fastqc',
            '--quiet',
            '--noextract',
            '--threads',
            String(plan.fastqcThreads),
            '--memory',
            String(fastqcMem),
            '--outdir',
            '/out',
            ...fqcFiles,
          ],
          'fastqc',
          callbacks
        );
        if (fqcCode !== 0) return fqcCode;

        // fastp
        stageMap.set(sampleId, {
          sample_id: sampleId,
          stage: 'fastp',
          status: 'running',
          progress_pct: 35,
          message: `fastp (${prefix})`,
        });
        syncStageStatuses();

        const fpMounts = [
          { host: r1Dir, container: '/in1', ro: true },
          { host: fastpDir, container: '/out' },
        ];
        if (row.fastq_2) {
          fpMounts.push({ host: path.dirname(path.resolve(row.fastq_2)), container: '/in2', ro: true });
        }

        const outR1Name = r2Base ? `${prefix}_R1.trimmed.fastq.gz` : `${prefix}.SE.trimmed.fastq.gz`;
        const outR2Name = r2Base ? `${prefix}_R2.trimmed.fastq.gz` : null;
        const fpArgs = [
          'fastp',
          '-i',
          `/in1/${r1Base}`,
          '-o',
          `/out/${outR1Name}`,
          '--thread',
          String(fastpThreads),
          '--json',
          `/out/${prefix}.fastp.json`,
          '--html',
          `/out/${prefix}.fastp.html`,
        ];
        if (r2Base && outR2Name) {
          fpArgs.push('-I', `/in2/${r2Base}`, '-O', `/out/${outR2Name}`, '--detect_adapter_for_pe');
        }
        const fpCode = await this.runDockerCmd(
          runState,
          dockerImage,
          `seqanalyst_${safeRunTag}_fastp_${stepIdx}`,
          fpMounts,
          fpArgs,
          'fastp',
          callbacks
        );
        if (fpCode !== 0) return fpCode;

        trimmedLanes.push({
          r1: outR1Name,
          r2: outR2Name,
        });
      }
      trimmedBySample.set(sampleId, trimmedLanes);
    }

    // 2. Salmon index (if not pre-built)
    let indexDir = config.salmon_index_dir ? path.resolve(config.salmon_index_dir) : null;
    if (!indexDir) {
      if (!config.fasta_path) {
        throw new Error('Either salmon_index_dir or fasta_path must be specified.');
      }
      indexDir = path.join(outdir, 'salmon_index');
      await fsp.mkdir(indexDir, { recursive: true });
      const firstSample = Array.from(stageMap.keys())[0];
      if (firstSample) {
        stageMap.set(firstSample, {
          sample_id: firstSample,
          stage: 'salmon_index',
          status: 'running',
          progress_pct: 50,
          message: 'Building Salmon index',
        });
        syncStageStatuses();
      }

      const fastaAbs = path.resolve(config.fasta_path);
      const idxMounts = [
        { host: path.dirname(fastaAbs), container: '/ref', ro: true },
        { host: indexDir, container: '/idx' },
      ];
      const idxArgs = [
        'salmon',
        'index',
        '-t',
        `/ref/${path.basename(fastaAbs)}`,
        '-i',
        '/idx',
        '-k',
        String(config.salmon.kmerSize),
        '-p',
        String(plan.salmonThreads),
      ];
      if (config.salmon.gencodeHeaders) idxArgs.push('--gencode');
      if (config.salmon.decoyAware && config.decoys_path) {
        const decAbs = path.resolve(config.decoys_path);
        idxMounts.push({ host: path.dirname(decAbs), container: '/dec', ro: true });
        idxArgs.push('-d', `/dec/${path.basename(decAbs)}`);
      }
      if (config.salmon.ramLimitGb != null && config.salmon.ramLimitGb > 0) {
        idxArgs.push('--ramLimit', String(Math.max(1, Math.ceil(config.salmon.ramLimitGb))));
      }
      const idxCode = await this.runDockerCmd(
        runState,
        dockerImage,
        `seqanalyst_${safeRunTag}_salmon_index`,
        idxMounts,
        idxArgs,
        'salmon_index',
        callbacks
      );
      if (idxCode !== 0) return idxCode;
    }

    // 3. Salmon quant per sample (NO --ramLimit; omit --minScoreFraction when --sketch)
    let qIdx = 0;
    for (const [sampleId, lanes] of trimmedBySample.entries()) {
      if (runState.cancelled) return 130;
      qIdx += 1;
      stageMap.set(sampleId, {
        sample_id: sampleId,
        stage: 'salmon_quant',
        status: 'running',
        progress_pct: 75,
        message: `Salmon quant (${sampleId})`,
      });
      syncStageStatuses();

      const isSingleEnd = lanes.every((l) => !l.r2);
      const row0 = bySample.get(sampleId)?.[0];
      let libType = config.salmon.libType || 'A';
      if (libType === 'A' && row0?.strandedness && row0.strandedness !== 'auto') {
        if (isSingleEnd) {
          libType =
            row0.strandedness === 'forward'
              ? 'SF'
              : row0.strandedness === 'reverse'
                ? 'SR'
                : 'U';
        } else {
          libType =
            row0.strandedness === 'forward'
              ? 'ISF'
              : row0.strandedness === 'reverse'
                ? 'ISR'
                : 'IU';
        }
      }

      const qArgs = [
        'salmon',
        'quant',
        '-i',
        '/idx',
        '-l',
        libType,
        ...(isSingleEnd
          ? ['-r', ...lanes.map((l) => `/reads/${l.r1}`)]
          : ['-1', ...lanes.map((l) => `/reads/${l.r1}`), '-2', ...lanes.map((l) => `/reads/${l.r2}`)]),
        '-p',
        String(plan.salmonThreads),
        '-o',
        `/out/${sampleId}`,
      ];
      if (config.salmon.alignmentMode === 'sketch') {
        qArgs.push('--sketch');
      } else {
        qArgs.push('--minScoreFraction', String(config.salmon.minScoreFraction));
      }
      if (config.salmon.gcBias) qArgs.push('--gcBias');
      if (config.salmon.seqBias) qArgs.push('--seqBias');
      if (config.salmon.numBootstraps > 0) {
        qArgs.push('--numBootstraps', String(config.salmon.numBootstraps));
      }
      if (config.salmon.deterministicRad) qArgs.push('--deterministic');

      const qCode = await this.runDockerCmd(
        runState,
        dockerImage,
        `seqanalyst_${safeRunTag}_salmon_quant_${qIdx}`,
        [
          { host: indexDir, container: '/idx', ro: true },
          { host: fastpDir, container: '/reads', ro: true },
          { host: salmonDir, container: '/out' },
        ],
        qArgs,
        'salmon_quant',
        callbacks
      );
      if (qCode !== 0) return qCode;
    }

    // 4. Optional tximport aggregation if GTF provided
    if (config.gtf_path && !runState.cancelled) {
      for (const sid of stageMap.keys()) {
        stageMap.set(sid, {
          sample_id: sid,
          stage: 'tximport',
          status: 'running',
          progress_pct: 90,
          message: 'Running tximport gene aggregation',
        });
      }
      syncStageStatuses();

      const gtfAbs = path.resolve(config.gtf_path);
      const safeGtfBase = path.basename(gtfAbs).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const txRScript = [
        `gtf <- "/gtf/${safeGtfBase}";`,
        'strip_ensembl <- function(x, strip_ver = TRUE) {',
        '  x <- sub("\\\\|.*$", "", trimws(as.character(x)));',
        '  if (strip_ver) x <- sub("\\\\.[0-9]+(_PAR_Y)?$", "\\\\1", x);',
        '  x',
        '};',
        'con <- if (grepl("\\\\.gz$", gtf, ignore.case = TRUE)) gzfile(gtf, "rt") else file(gtf, "rt");',
        'lines <- readLines(con, warn = FALSE); close(con);',
        'lines <- lines[!startsWith(lines, "#") & nzchar(lines)];',
        'lines <- lines[grepl("transcript_id", lines, fixed = TRUE) & grepl("gene_id", lines, fixed = TRUE)];',
        'lines <- lines[grepl("^(?:[^\\t]*\\t){8}", lines, perl = TRUE)];',
        'if (length(lines) > 0L) {',
        '  attrs <- sub("^(?:[^\\t]*\\t){8}", "", lines, perl = TRUE);',
        '  m_tx <- regexpr("(?:^|[;[:space:]])transcript_id[[:space:]]+\\"([^\\"]+)\\"", attrs, perl = TRUE);',
        '  m_gn <- regexpr("(?:^|[;[:space:]])gene_id[[:space:]]+\\"([^\\"]+)\\"", attrs, perl = TRUE);',
        '  valid <- (m_tx > 0L) & (m_gn > 0L);',
        '  if (any(valid)) {',
        '    tx_cs <- attr(m_tx, "capture.start")[valid, 1L];',
        '    tx_cl <- attr(m_tx, "capture.length")[valid, 1L];',
        '    gn_cs <- attr(m_gn, "capture.start")[valid, 1L];',
        '    gn_cl <- attr(m_gn, "capture.length")[valid, 1L];',
        '    attrs_v <- attrs[valid];',
        '    tx_raw <- substr(attrs_v, tx_cs, tx_cs + tx_cl - 1L);',
        '    gn_raw <- substr(attrs_v, gn_cs, gn_cs + gn_cl - 1L);',
        '    tx2gene <- unique(data.frame(TXNAME = strip_ensembl(tx_raw, TRUE), GENEID = strip_ensembl(gn_raw, TRUE), stringsAsFactors = FALSE));',
        '  } else {',
        '    tx2gene <- data.frame(TXNAME = character(0), GENEID = character(0), stringsAsFactors = FALSE);',
        '  }',
        '} else {',
        '  tx2gene <- data.frame(TXNAME = character(0), GENEID = character(0), stringsAsFactors = FALSE);',
        '};',
        'write.table(tx2gene, "/out/tx2gene.tsv", sep = "\\t", row.names = FALSE, quote = FALSE);',
        'qf <- sort(list.files("/salmon", pattern = "^quant\\\\.sf$", recursive = TRUE, full.names = TRUE));',
        'if (length(qf) == 0L) stop("No quant.sf files found in /salmon");',
        'snames <- basename(dirname(qf));',
        'norm_dir <- tempfile("quant_norm_");',
        'dir.create(norm_dir, recursive = TRUE, showWarnings = FALSE);',
        'norm_files <- character(length(qf));',
        'for (idx in seq_along(qf)) {',
        '  sdir <- file.path(norm_dir, snames[idx]);',
        '  dir.create(sdir, recursive = TRUE, showWarnings = FALSE);',
        '  qdf <- read.delim(qf[idx], sep = "\\t", header = TRUE, stringsAsFactors = FALSE, check.names = FALSE, comment.char = "");',
        '  qdf[["Name"]] <- strip_ensembl(qdf[["Name"]], TRUE);',
        '  if (anyDuplicated(qdf[["Name"]]) > 0L) {',
        '    ord <- unique(qdf[["Name"]]);',
        '    tpm_n <- as.numeric(qdf[["TPM"]]); elen_n <- as.numeric(qdf[["EffectiveLength"]]);',
        '    len_n <- as.numeric(qdf[["Length"]]); r_n <- as.numeric(qdf[["NumReads"]]);',
        '    tpm_s <- rowsum(tpm_n, qdf[["Name"]], reorder = FALSE)[, 1L];',
        '    r_s <- rowsum(r_n, qdf[["Name"]], reorder = FALSE)[, 1L];',
        '    w_e <- rowsum(tpm_n * elen_n, qdf[["Name"]], reorder = FALSE)[, 1L];',
        '    fac <- factor(qdf[["Name"]], levels = ord);',
        '    m_e <- as.numeric(tapply(elen_n, fac, mean));',
        '    m_l <- as.numeric(tapply(len_n, fac, mean));',
        '    avg_e <- ifelse(tpm_s[ord] > 0, w_e[ord] / tpm_s[ord], m_e);',
        '    qdf <- data.frame(Name = ord, Length = m_l, EffectiveLength = avg_e, TPM = as.numeric(tpm_s[ord]), NumReads = as.numeric(r_s[ord]), check.names = FALSE, stringsAsFactors = FALSE);',
        '  };',
        '  out_qf <- file.path(sdir, "quant.sf");',
        '  write.table(qdf, out_qf, sep = "\\t", row.names = FALSE, quote = FALSE);',
        '  norm_files[idx] <- out_qf;',
        '};',
        'names(norm_files) <- snames;',
        'txi1 <- tximport::tximport(norm_files, type = "salmon", tx2gene = tx2gene, ignoreTxVersion = FALSE, ignoreAfterBar = FALSE, countsFromAbundance = "lengthScaledTPM");',
        'txi0 <- tximport::tximport(norm_files, type = "salmon", tx2gene = tx2gene, ignoreTxVersion = FALSE, ignoreAfterBar = FALSE, countsFromAbundance = "no");',
        'unlink(norm_dir, recursive = TRUE);',
        'wm <- function(m, f) write.csv(data.frame(gene_id = rownames(m), m, check.names = FALSE, stringsAsFactors = FALSE), f, row.names = FALSE, quote = FALSE);',
        'wm(round(txi1[["counts"]]), "/out/merged_lengthScaledTPM.csv");',
        'wm(txi0[["counts"]], "/out/merged_counts.csv");',
        'wm(txi0[["abundance"]], "/out/merged_tpm.csv")',
      ].join(' ');

      const txCode = await this.runDockerCmd(
        runState,
        dockerImage,
        `seqanalyst_${safeRunTag}_tximport`,
        [
          { host: path.dirname(gtfAbs), container: '/gtf', ro: true },
          { host: salmonDir, container: '/salmon', ro: true },
          { host: tximportDir, container: '/out' },
        ],
        ['Rscript', '-e', txRScript],
        'tximport',
        callbacks
      );
      if (txCode !== 0) return txCode;
    }

    // 5. MultiQC
    if (runState.cancelled) return 130;
    for (const sid of stageMap.keys()) {
      stageMap.set(sid, {
        sample_id: sid,
        stage: 'multiqc',
        status: 'running',
        progress_pct: 95,
        message: 'Running MultiQC',
      });
    }
    syncStageStatuses();

    const mqcCode = await this.runDockerCmd(
      runState,
      dockerImage,
      `seqanalyst_${safeRunTag}_multiqc`,
      [
        { host: fastqcDir, container: '/qc/fastqc', ro: true },
        { host: fastpDir, container: '/qc/fastp', ro: true },
        { host: salmonDir, container: '/qc/salmon', ro: true },
        { host: multiqcDir, container: '/out' },
      ],
      ['multiqc', '--force', '--outdir', '/out', '/qc'],
      'multiqc',
      callbacks
    );
    return mqcCode;
  }
}

export const pipelineRunner = new PipelineRunner();
