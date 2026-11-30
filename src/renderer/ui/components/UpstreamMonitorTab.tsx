import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  FolderOpen,
  Play,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { PipelineStageStatus } from '@shared/types';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

const STAGE_TRACK: Array<{ key: PipelineStageStatus['stage']; label: string }> = [
  { key: 'queued', label: 'Queued' },
  { key: 'fastqc', label: 'FastQC' },
  { key: 'fastp', label: 'fastp' },
  { key: 'salmon_quant', label: 'Salmon' },
  { key: 'tximport', label: 'tximport' },
  { key: 'multiqc', label: 'MultiQC' },
  { key: 'done', label: 'Done' },
];

export const UpstreamMonitorTab: React.FC = () => {
  const fastqRows = useSeqAnalystStore((s) => s.fastqRows);
  const pipelineConfig = useSeqAnalystStore((s) => s.pipelineConfig);
  const resourcePlan = useSeqAnalystStore((s) => s.resourcePlan);
  const pipelineRunSummary = useSeqAnalystStore((s) => s.pipelineRunSummary);
  const pipelineStatus = useSeqAnalystStore((s) => s.pipelineStatus);
  const pipelineLogs = useSeqAnalystStore((s) => s.pipelineLogs);
  const pipelineTelemetry = useSeqAnalystStore((s) => s.pipelineTelemetry);
  const pipelineStageStatuses = useSeqAnalystStore(
    (s) => s.pipelineStageStatuses
  );
  const autoImportPipelineRun = useSeqAnalystStore(
    (s) => s.autoImportPipelineRun
  );
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const updatePipelineConfig = useSeqAnalystStore((s) => s.updatePipelineConfig);
  const previewPipelineResourcePlan = useSeqAnalystStore(
    (s) => s.previewPipelineResourcePlan
  );
  const setAutoImportPipelineRun = useSeqAnalystStore(
    (s) => s.setAutoImportPipelineRun
  );
  const startPipelineRun = useSeqAnalystStore((s) => s.startPipelineRun);
  const cancelPipelineRun = useSeqAnalystStore((s) => s.cancelPipelineRun);
  const clearPipelineLogs = useSeqAnalystStore((s) => s.clearPipelineLogs);
  const importCompletedPipelineRun = useSeqAnalystStore(
    (s) => s.importCompletedPipelineRun
  );
  const setErrorBanner = useSeqAnalystStore((s) => s.setErrorBanner);

  const [autoScroll, setAutoScroll] = useState(true);
  const [manualOutdir, setManualOutdir] = useState<string | null>(null);
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!resourcePlan && window.seqanalyst?.pipelinePlanResources) {
      void previewPipelineResourcePlan();
    }
  }, [resourcePlan, previewPipelineResourcePlan]);

  useEffect(() => {
    if (autoScroll && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [pipelineLogs, autoScroll]);

  const isRunning = pipelineStatus === 'running';
  const latestTelemetry =
    pipelineTelemetry.length > 0
      ? pipelineTelemetry[pipelineTelemetry.length - 1]
      : null;

  const cpuPct = Math.max(0, Math.min(100, latestTelemetry?.cpu_pct ?? 0));
  const ramUsedMb = latestTelemetry?.ram_used_mb ?? 0;
  const ramLimitMb = Math.max(
    1,
    latestTelemetry?.ram_limit_mb ?? pipelineConfig.ram_budget_mb
  );
  const ramPct = Math.max(0, Math.min(100, (ramUsedMb / ramLimitMb) * 100));

  const effectiveOutdir = (
    manualOutdir ?? (pipelineRunSummary?.outdir || pipelineConfig.outdir)
  ).trim();

  const handleStart = async (dryRun: boolean, resume: boolean) => {
    if (!dryRun && fastqRows.length === 0) {
      setErrorBanner('Add or scan FASTQ pairs in Tab 1 before starting the pipeline.');
      return;
    }
    if (!pipelineConfig.outdir.trim() && !dryRun) {
      setErrorBanner('Specify an Output Directory (`outdir`) in Tab 2 first.');
      return;
    }
    updatePipelineConfig({ dry_run: dryRun });
    await startPipelineRun(resume);
  };

  const handleManualImport = async () => {
    let targetDir = effectiveOutdir;
    if (!targetDir && window.seqanalyst?.openDirectoryDialog) {
      const picked = await window.seqanalyst.openDirectoryDialog(
        'Select Completed Pipeline Output Directory'
      );
      if (!picked) return;
      targetDir = picked;
      setManualOutdir(picked);
    }
    if (!targetDir) {
      setErrorBanner('Provide or browse a completed pipeline output directory.');
      return;
    }
    await importCompletedPipelineRun({ outdir: targetDir, force: true });
  };

  // Group stage statuses by sample_id
  const sampleIds = Array.from(
    new Set([
      ...fastqRows.map((r) => r.sample_id),
      ...pipelineStageStatuses.map((s) => s.sample_id),
    ])
  );

  const stageBySample = new Map<string, PipelineStageStatus>();
  for (const st of pipelineStageStatuses) {
    stageBySample.set(st.sample_id, st);
  }

  // Telemetry sparkline points
  const sparkW = 220;
  const sparkH = 38;
  const recentTel = pipelineTelemetry.slice(-40);
  const cpuLinePoints =
    recentTel.length > 1
      ? recentTel
          .map((pt, idx) => {
            const x = (idx / (recentTel.length - 1)) * sparkW;
            const y =
              sparkH - (Math.max(0, Math.min(100, pt.cpu_pct)) / 100) * (sparkH - 4) - 2;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Smart Resource Planner Preview */}
      <div className="panel" data-testid="resource-planner-panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span>Smart Per-Tool Resource Planner</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ fontSize: 11 }}>CPU Budget:</span>
              <input
                type="number"
                min={1}
                max={256}
                className="input mono"
                style={{ width: 60 }}
                value={pipelineConfig.cpu_budget}
                onChange={(e) =>
                  updatePipelineConfig({
                    cpu_budget: Math.max(1, Number(e.target.value) || 1),
                  })
                }
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ fontSize: 11 }}>RAM Budget (MB):</span>
              <input
                type="number"
                min={512}
                step={512}
                className="input mono"
                style={{ width: 84 }}
                value={pipelineConfig.ram_budget_mb}
                onChange={(e) =>
                  updatePipelineConfig({
                    ram_budget_mb: Math.max(512, Number(e.target.value) || 4096),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void previewPipelineResourcePlan()}
            >
              Recalculate Plan
            </button>
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {resourcePlan ? (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="badge badge-neutral mono">
                  FastQC: {resourcePlan.fastqcThreads} threads ×{' '}
                  {resourcePlan.fastqcMemoryMb} MB (JVM guard ≥250 MB/file)
                </span>
                <span className="badge badge-neutral mono">
                  fastp: {resourcePlan.fastpThreads} threads (capped ≤8)
                </span>
                <span className="badge badge-neutral mono">
                  Salmon: {resourcePlan.salmonThreads} threads
                </span>
                <span
                  className={`badge ${
                    resourcePlan.overlapFastqcWithSalmon
                      ? 'badge-info'
                      : 'badge-neutral'
                  } mono`}
                >
                  FastQC + Salmon overlap:{' '}
                  {resourcePlan.overlapFastqcWithSalmon ? 'Enabled' : 'Sequential'}
                </span>
              </div>
              {resourcePlan.notes.length > 0 && (
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {resourcePlan.notes.join(' • ')}
                </div>
              )}
            </>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
              Resource plan calculates stage-specific FastQC JVM heap, fastp thread
              caps, and Salmon concurrency automatically.
            </div>
          )}
        </div>
      </div>

      {/* Execution Control Bar & Manual Import */}
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Activity size={13} />
            Pipeline Execution &amp; Post-Run Handoff
          </span>
          <span
            className={`badge ${
              pipelineStatus === 'completed'
                ? 'badge-success'
                : pipelineStatus === 'running'
                ? 'badge-info'
                : pipelineStatus === 'failed'
                ? 'badge-alert'
                : 'badge-neutral'
            } mono`}
            data-testid="pipeline-status-badge"
          >
            {pipelineStatus.toUpperCase()}
          </span>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isRunning || Boolean(busyTask)}
              onClick={() => void handleStart(false, false)}
              data-testid="pipeline-start-btn"
            >
              <Play size={12} />
              Start Pipeline
            </button>
            <button
              type="button"
              className="btn"
              disabled={isRunning || Boolean(busyTask)}
              onClick={() => void handleStart(true, false)}
              data-testid="pipeline-dryrun-btn"
            >
              Dry-Run / Validate
            </button>
            <button
              type="button"
              className="btn"
              disabled={isRunning || Boolean(busyTask)}
              onClick={() => void handleStart(false, true)}
              data-testid="pipeline-resume-btn"
            >
              <RotateCcw size={12} />
              Resume (-resume)
            </button>
            <button
              type="button"
              className="btn"
              disabled={!isRunning}
              onClick={() => void cancelPipelineRun()}
              data-testid="pipeline-cancel-btn"
            >
              <Square size={12} />
              Cancel / Stop
            </button>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                marginLeft: 'auto',
              }}
            >
              <input
                type="checkbox"
                checked={autoImportPipelineRun}
                onChange={(e) => setAutoImportPipelineRun(e.target.checked)}
              />
              Auto-import into Scorecard &amp; DESeq2 on completion
            </label>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexWrap: 'wrap',
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 8,
            }}
          >
            <input
              className="input mono"
              style={{ flex: 1, minWidth: 220 }}
              placeholder="Completed pipeline output directory (for explicit import)..."
              value={manualOutdir ?? (pipelineRunSummary?.outdir || pipelineConfig.outdir)}
              onChange={(e) => setManualOutdir(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                if (!window.seqanalyst?.openDirectoryDialog) return;
                const d = await window.seqanalyst.openDirectoryDialog(
                  'Select Completed Pipeline Output Directory'
                );
                if (d) setManualOutdir(d);
              }}
            >
              <FolderOpen size={11} />
              Browse Outdir...
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={Boolean(busyTask)}
              onClick={() => void handleManualImport()}
              data-testid="pipeline-import-run-btn"
            >
              <Upload size={11} />
              Import Completed Run -&gt; Scorecard &amp; DESeq2
            </button>
          </div>
        </div>
      </div>

      {/* Real-Time Telemetry Meters + Per-Sample Stage Pills */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(280px, 1fr) minmax(360px, 1.4fr)',
          gap: 10,
          alignItems: 'start',
        }}
      >
        <div className="panel" data-testid="pipeline-telemetry-meters">
          <div className="panel-header">
            <span>Live CPU &amp; RAM Telemetry</span>
            <span className="mono" style={{ fontSize: 11 }}>
              {latestTelemetry
                ? `${latestTelemetry.completed_samples}/${latestTelemetry.total_samples} samples`
                : 'Idle'}
            </span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <div
                className="mono"
                style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}
              >
                <span>CPU Utilization</span>
                <strong>{cpuPct.toFixed(1)}%</strong>
              </div>
              <div
                style={{
                  height: 7,
                  background: 'var(--bg-surface-muted)',
                  border: '1px solid var(--border-subtle)',
                  marginTop: 2,
                }}
              >
                <div
                  style={{
                    width: `${cpuPct}%`,
                    height: '100%',
                    background: 'var(--accent-primary)',
                  }}
                />
              </div>
            </div>

            <div>
              <div
                className="mono"
                style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}
              >
                <span>RAM Usage</span>
                <strong>
                  {Math.round(ramUsedMb).toLocaleString()} /{' '}
                  {Math.round(ramLimitMb).toLocaleString()} MB
                </strong>
              </div>
              <div
                style={{
                  height: 7,
                  background: 'var(--bg-surface-muted)',
                  border: '1px solid var(--border-subtle)',
                  marginTop: 2,
                }}
              >
                <div
                  style={{
                    width: `${ramPct}%`,
                    height: '100%',
                    background: ramPct > 88 ? '#dc2626' : '#16a34a',
                  }}
                />
              </div>
            </div>

            {cpuLinePoints && (
              <div
                style={{
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-muted)',
                  padding: 4,
                }}
              >
                <svg
                  width={sparkW}
                  height={sparkH}
                  viewBox={`0 0 ${sparkW} ${sparkH}`}
                  style={{ width: '100%', height: 38, display: 'block' }}
                >
                  <polyline
                    fill="none"
                    stroke="var(--accent-primary)"
                    strokeWidth={1.5}
                    points={cpuLinePoints}
                  />
                </svg>
              </div>
            )}
          </div>
        </div>

        <div className="panel" data-testid="pipeline-stage-pills">
          <div className="panel-header">
            <span>Per-Sample Stage Track</span>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {sampleIds.length} sample(s)
            </span>
          </div>
          <div style={{ maxHeight: 210, overflowY: 'auto' }}>
            {sampleIds.length === 0 ? (
              <div style={{ padding: 10, color: 'var(--text-muted)' }}>
                No samples queued yet.
              </div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Sample</th>
                    <th>Pipeline Stages</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sampleIds.map((sid) => {
                    const st = stageBySample.get(sid);
                    const activeStage = st?.stage ?? 'queued';
                    const activeStatus = st?.status ?? 'pending';
                    const activeIdx = STAGE_TRACK.findIndex(
                      (s) => s.key === activeStage
                    );
                    return (
                      <tr key={sid}>
                        <td className="mono" style={{ fontWeight: 600 }}>
                          {sid}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                            {STAGE_TRACK.map((step, idx) => {
                              const isCurrent = step.key === activeStage;
                              const isPassed =
                                activeStage === 'done' ||
                                (activeIdx > idx && activeStatus !== 'failed');
                              const cls =
                                isCurrent && activeStatus === 'failed'
                                  ? 'badge-alert'
                                  : isCurrent && activeStatus === 'cached'
                                  ? 'badge-neutral'
                                  : isCurrent && activeStatus === 'running'
                                  ? 'badge-info'
                                  : isPassed ||
                                    (isCurrent && activeStatus === 'completed')
                                  ? 'badge-success'
                                  : 'badge-neutral';
                              return (
                                <span
                                  key={step.key}
                                  className={`badge ${cls}`}
                                  style={{ fontSize: 9.5, padding: '1px 4px' }}
                                >
                                  {step.label}
                                </span>
                              );
                            })}
                          </div>
                        </td>
                        <td>
                          {activeStage === 'failed' || activeStatus === 'failed' ? (
                            <span className="badge badge-alert">Failed</span>
                          ) : activeStage === 'done' || activeStatus === 'completed' ? (
                            <span className="badge badge-success">
                              <CheckCircle2 size={10} />
                              Done
                            </span>
                          ) : activeStatus === 'cached' ? (
                            <span className="badge badge-neutral">Cached</span>
                          ) : (
                            <span className="badge badge-info">{activeStatus}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Live Log Stream */}
      <div className="panel">
        <div className="panel-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Terminal size={13} />
            Live Nextflow / Docker Log Stream ({pipelineLogs.length} lines)
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
              />
              Auto-scroll
            </label>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => clearPipelineLogs()}
            >
              <Trash2 size={11} />
              Clear
            </button>
          </div>
        </div>
        <div
          ref={logBoxRef}
          className="mono selectable"
          data-testid="pipeline-log-stream"
          style={{
            height: 240,
            overflowY: 'auto',
            padding: 8,
            background: 'var(--bg-surface-muted)',
            borderTop: '1px solid var(--border-subtle)',
            fontSize: 11,
            lineHeight: 1.45,
          }}
        >
          {pipelineLogs.length === 0 ? (
            <div style={{ color: 'var(--text-muted)' }}>
              Pipeline logs will stream here in real time when a run or dry-run
              starts.
            </div>
          ) : (
            pipelineLogs.map((entry, idx) => (
              <div
                key={idx}
                style={{
                  color:
                    entry.stream === 'stderr'
                      ? '#dc2626'
                      : entry.stream === 'system'
                      ? 'var(--accent-primary)'
                      : 'var(--text-primary)',
                  whiteSpace: 'pre-wrap',
                }}
              >
                <span style={{ color: 'var(--text-muted)' }}>
                  [{entry.timestamp_utc.slice(11, 19)}]
                  {entry.stage ? ` [${entry.stage}]` : ''}{' '}
                </span>
                {entry.line}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
