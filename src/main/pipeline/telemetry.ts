import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  PipelineRunSummary,
  PipelineStageStatus,
  PipelineTelemetryPoint,
  ResourcePlan,
} from '@shared/types';

interface CpuTimesSnapshot {
  idle: number;
  total: number;
}

function captureCpuTimes(): CpuTimesSnapshot {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

function csvField(v: string | number | null | undefined): string {
  const str = v == null ? '' : String(v);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class PipelineTelemetryRecorder {
  public readonly cpuUsageCsvPath: string;
  public readonly runSummaryLogPath: string;

  private prevCpu: CpuTimesSnapshot = captureCpuTimes();
  private timer: NodeJS.Timeout | null = null;
  private writeStream: fs.WriteStream | null = null;
  private currentStage = 'queued';
  private activeSample: string | null = null;
  private completedSamples = 0;
  private totalSamples = 0;
  private stageStatuses: PipelineStageStatus[] = [];

  constructor(
    private readonly runId: string,
    private readonly outdir: string,
    private readonly ramLimitMb: number,
    totalSamples: number
  ) {
    this.totalSamples = totalSamples;
    const infoDir = path.join(outdir, 'pipeline_info');
    this.cpuUsageCsvPath = path.join(infoDir, 'cpu_usage.csv');
    this.runSummaryLogPath = path.join(infoDir, 'run_summary.log');
  }

  public async init(): Promise<void> {
    await fsp.mkdir(path.dirname(this.cpuUsageCsvPath), { recursive: true });
    await fsp.writeFile(
      this.cpuUsageCsvPath,
      'timestamp_utc,stage,active_sample,cpu_pct,ram_used_mb,ram_limit_mb,completed_samples,total_samples\n',
      'utf8'
    );
    this.writeStream = fs.createWriteStream(this.cpuUsageCsvPath, { flags: 'a' });
  }

  public updateState(
    stage: string,
    activeSample: string | null,
    completedSamples: number,
    stageStatuses: PipelineStageStatus[]
  ): void {
    this.currentStage = stage;
    this.activeSample = activeSample;
    this.completedSamples = completedSamples;
    this.stageStatuses = stageStatuses;
  }

  public sampleNow(onTelemetry?: (pt: PipelineTelemetryPoint) => void): PipelineTelemetryPoint {
    const curr = captureCpuTimes();
    const dTotal = curr.total - this.prevCpu.total;
    const dIdle = curr.idle - this.prevCpu.idle;
    this.prevCpu = curr;

    const cpuPct =
      dTotal > 0 ? Number(Math.max(0, Math.min(100, ((dTotal - dIdle) / dTotal) * 100)).toFixed(1)) : 0;
    const ramUsedMb = Math.round((os.totalmem() - os.freemem()) / (1024 * 1024));

    const point: PipelineTelemetryPoint = {
      run_id: this.runId,
      timestamp_utc: new Date().toISOString(),
      stage: this.currentStage,
      active_sample: this.activeSample,
      cpu_pct: cpuPct,
      ram_used_mb: ramUsedMb,
      ram_limit_mb: this.ramLimitMb,
      completed_samples: this.completedSamples,
      total_samples: this.totalSamples,
      stage_statuses: this.stageStatuses.map((s) => ({ ...s })),
    };

    if (this.writeStream && !this.writeStream.destroyed) {
      const row = [
        csvField(point.timestamp_utc),
        csvField(point.stage),
        csvField(point.active_sample ?? ''),
        csvField(point.cpu_pct),
        csvField(point.ram_used_mb),
        csvField(point.ram_limit_mb),
        csvField(point.completed_samples),
        csvField(point.total_samples),
      ].join(',');
      this.writeStream.write(`${row}\n`);
    }

    onTelemetry?.(point);
    return point;
  }

  public startPolling(
    onTelemetry?: (pt: PipelineTelemetryPoint) => void,
    intervalMs = 1500
  ): void {
    this.stopPolling();
    this.sampleNow(onTelemetry);
    this.timer = setInterval(() => {
      this.sampleNow(onTelemetry);
    }, intervalMs);
  }

  public stopPolling(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async close(): Promise<void> {
    this.stopPolling();
    if (this.writeStream && !this.writeStream.destroyed) {
      await new Promise<void>((resolve) => {
        this.writeStream?.end(() => resolve());
      });
    }
    this.writeStream = null;
  }

  public async writeRunSummaryLog(
    summary: PipelineRunSummary,
    plan: ResourcePlan
  ): Promise<void> {
    await fsp.mkdir(path.dirname(this.runSummaryLogPath), { recursive: true });
    const lines = [
      `SeqAnalyst Upstream Pipeline Run Summary`,
      `========================================`,
      `Run ID        : ${summary.run_id}`,
      `Mode          : ${summary.mode}`,
      `Profile       : ${summary.profile}`,
      `Status        : ${summary.status}`,
      `Started UTC   : ${summary.started_at_utc ?? ''}`,
      `Finished UTC  : ${summary.finished_at_utc ?? ''}`,
      `Exit Code     : ${String(summary.exit_code ?? '')}`,
      `Outdir        : ${summary.outdir}`,
      `Launch Cmd    : ${summary.launch_command ?? ''}`,
      ``,
      `Resource Plan:`,
      `  CPU Budget             : ${plan.cpuBudget}`,
      `  RAM Budget (MB)        : ${plan.ramBudgetMb}`,
      `  FASTQ Files            : ${plan.nFiles}`,
      `  FastQC Threads / Mem   : ${plan.fastqcThreads} x ${plan.fastqcMemoryMb} MB`,
      `  fastp Threads          : ${plan.fastpThreads}`,
      `  Salmon Threads         : ${plan.salmonThreads}`,
      `  Overlap FastQC+Salmon  : ${plan.overlapFastqcWithSalmon}`,
      ``,
      `Artifacts:`,
      `  Samplesheet     : ${summary.samplesheet_path ?? 'n/a'}`,
      `  Params JSON     : ${summary.params_json_path ?? 'n/a'}`,
      `  Merged Counts   : ${summary.merged_counts_path ?? 'n/a'}`,
      `  Merged TPM      : ${summary.merged_tpm_path ?? 'n/a'}`,
      `  MultiQC Report  : ${summary.multiqc_report_path ?? 'n/a'}`,
      `  Execution Trace : ${summary.execution_trace_path ?? 'n/a'}`,
      `  CPU Usage CSV   : ${this.cpuUsageCsvPath}`,
      ``,
      `Sample Mapping Summary (${summary.mapping_stats.length} samples):`,
      ...summary.mapping_stats.map(
        (m) =>
          `  - ${m.sample_id}: ${m.num_mapped}/${m.num_processed} (${m.percent_mapped.toFixed(1)}%)`
      ),
    ];
    if (summary.error) {
      lines.push('', `Error: ${summary.error}`);
    }
    await fsp.writeFile(this.runSummaryLogPath, `${lines.join('\n')}\n`, 'utf8');
  }
}
