import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  Download,
  FolderOpen,
  Hammer,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  ContainerProfile,
  PipelineMode,
  SalmonLibType,
  Species,
  ToolProbeStatus,
} from '@shared/types';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

export const UpstreamConfigTab: React.FC = () => {
  const envDoctorReport = useSeqAnalystStore((s) => s.envDoctorReport);
  const envDoctorLoading = useSeqAnalystStore((s) => s.envDoctorLoading);
  const pipelineConfig = useSeqAnalystStore((s) => s.pipelineConfig);
  const referenceBundles = useSeqAnalystStore((s) => s.referenceBundles);
  const refDownloadProgress = useSeqAnalystStore((s) => s.refDownloadProgress);
  const tx2geneStatus = useSeqAnalystStore((s) => s.tx2geneStatus);
  const salmonIndexResult = useSeqAnalystStore((s) => s.salmonIndexResult);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const checkEnvironmentDoctor = useSeqAnalystStore(
    (s) => s.checkEnvironmentDoctor
  );
  const loadReferenceBundles = useSeqAnalystStore((s) => s.loadReferenceBundles);
  const downloadReferenceBundle = useSeqAnalystStore(
    (s) => s.downloadReferenceBundle
  );
  const buildSalmonIndexAction = useSeqAnalystStore(
    (s) => s.buildSalmonIndexAction
  );
  const checkTx2GeneCache = useSeqAnalystStore((s) => s.checkTx2GeneCache);
  const updatePipelineConfig = useSeqAnalystStore((s) => s.updatePipelineConfig);
  const updateSalmonParams = useSeqAnalystStore((s) => s.updateSalmonParams);
  const updateNfCoreParams = useSeqAnalystStore((s) => s.updateNfCoreParams);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [selectedBundleId, setSelectedBundleId] = useState('');
  const [refDestDir, setRefDestDir] = useState('');
  const [verifyChecksum, setVerifyChecksum] = useState(true);
  const [wslPreview, setWslPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!envDoctorReport && window.seqanalyst?.envDoctorCheck) {
      void checkEnvironmentDoctor();
    }
    if (referenceBundles.length === 0 && window.seqanalyst?.refListBundles) {
      void loadReferenceBundles();
    }
  }, [
    envDoctorReport,
    referenceBundles.length,
    checkEnvironmentDoctor,
    loadReferenceBundles,
  ]);

  useEffect(() => {
    if (referenceBundles.length > 0 && !selectedBundleId) {
      const match =
        referenceBundles.find((b) => b.species === pipelineConfig.species) ??
        referenceBundles[0];
      setSelectedBundleId(match.id);
    }
  }, [referenceBundles, selectedBundleId, pipelineConfig.species]);

  useEffect(() => {
    const gtf = pipelineConfig.gtf_path?.trim();
    if (gtf && window.seqanalyst?.refCheckTx2GeneCache) {
      void checkTx2GeneCache({ gtf_path: gtf });
    }
  }, [pipelineConfig.gtf_path, checkTx2GeneCache]);

  useEffect(() => {
    if (
      envDoctorReport?.wsl2?.applicable &&
      pipelineConfig.outdir &&
      window.seqanalyst?.wsl2TranslatePath
    ) {
      void window.seqanalyst
        .wsl2TranslatePath(pipelineConfig.outdir, 'win_to_wsl')
        .then((res) => {
          setWslPreview(res.valid ? res.translatedPath : null);
        })
        .catch(() => setWslPreview(null));
    } else {
      setWslPreview(null);
    }
  }, [envDoctorReport?.wsl2?.applicable, pipelineConfig.outdir]);

  const pickFile = async (
    title: string,
    extensions: string[]
  ): Promise<string | null> => {
    if (!window.seqanalyst?.openFileDialog) return null;
    const files = await window.seqanalyst.openFileDialog({
      title,
      filters: [{ name: title, extensions }],
      multiSelect: false,
    });
    return files?.[0] ?? null;
  };

  const pickDir = async (title: string): Promise<string | null> => {
    if (!window.seqanalyst?.openDirectoryDialog) return null;
    return window.seqanalyst.openDirectoryDialog(title);
  };

  const toolList: ToolProbeStatus[] = envDoctorReport
    ? [
        envDoctorReport.nextflow,
        envDoctorReport.docker,
        envDoctorReport.podman,
        envDoctorReport.singularity,
        envDoctorReport.apptainer,
        envDoctorReport.conda,
        envDoctorReport.mamba,
        envDoctorReport.java,
        envDoctorReport.r_bioconductor,
      ]
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Pipeline Mode Selector + Run Directories */}
      <div className="panel">
        <div className="panel-header">
          <span>Pipeline Mode &amp; Execution Profile</span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {pipelineConfig.mode === 'salmonflow_dsl2'
              ? 'SeqAnalyst Fast-Track DSL2'
              : 'nf-core/rnaseq v3.x Standard'}
          </span>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {(
              [
                {
                  mode: 'salmonflow_dsl2' as PipelineMode,
                  title: 'Mode 1 — SeqAnalyst Fast-Track (SalmonFlow-DSL2)',
                  desc: 'FastQC 0.12.1 → fastp 1.3.6 → Salmon 2.11.0 → tximport → MultiQC. Low memory footprint & direct-Docker fallback.',
                },
                {
                  mode: 'nfcore_rnaseq' as PipelineMode,
                  title: 'Mode 2 — nf-core/rnaseq v3 Standard',
                  desc: 'Generates strict 4-column samplesheet.csv, params.json, and nextflow.config for nf-core/rnaseq v3.x.',
                },
              ] as const
            ).map((item) => {
              const active = pipelineConfig.mode === item.mode;
              return (
                <button
                  key={item.mode}
                  type="button"
                  onClick={() => updatePipelineConfig({ mode: item.mode })}
                  data-testid={`pipeline-mode-${item.mode}`}
                  style={{
                    textAlign: 'left',
                    padding: 8,
                    border: active
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-chrome)',
                    background: active ? 'var(--bg-selected)' : 'var(--bg-surface)',
                    borderRadius: 2,
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 12 }}>{item.title}</div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--text-secondary)',
                      marginTop: 3,
                    }}
                  >
                    {item.desc}
                  </div>
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 8,
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>Project Name</span>
              <input
                className="input"
                value={pipelineConfig.project_name}
                onChange={(e) =>
                  updatePipelineConfig({ project_name: e.target.value })
                }
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>Container / Runner Profile</span>
              <select
                className="select"
                value={pipelineConfig.profile}
                onChange={(e) =>
                  updatePipelineConfig({
                    profile: e.target.value as ContainerProfile,
                  })
                }
                data-testid="pipeline-profile-select"
              >
                <option value="docker">Docker (Nextflow -profile docker)</option>
                <option value="direct_docker">Direct Docker (No Nextflow required)</option>
                <option value="podman">Podman</option>
                <option value="singularity">Singularity</option>
                <option value="apptainer">Apptainer</option>
                <option value="conda">Conda / Mamba</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>Species</span>
              <select
                className="select"
                value={pipelineConfig.species}
                onChange={(e) =>
                  updatePipelineConfig({
                    species: e.target.value as 'human' | 'mouse',
                  })
                }
              >
                <option value="human">Human (GRCh38)</option>
                <option value="mouse">Mouse (GRCm39)</option>
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>Output Directory (`outdir`)</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  className="input mono"
                  style={{ flex: 1 }}
                  placeholder="/path/to/pipeline_outdir"
                  value={pipelineConfig.outdir}
                  onChange={(e) =>
                    updatePipelineConfig({ outdir: e.target.value })
                  }
                  data-testid="pipeline-outdir-input"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const d = await pickDir('Select Pipeline Output Directory');
                    if (d) updatePipelineConfig({ outdir: d });
                  }}
                >
                  <FolderOpen size={11} />
                  Browse...
                </button>
              </div>
              {wslPreview && (
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  WSL2 path: {wslPreview}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>
                Nextflow Work Directory (Optional, for `-resume`)
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  className="input mono"
                  style={{ flex: 1 }}
                  placeholder="Default: <outdir>/work"
                  value={pipelineConfig.work_dir ?? ''}
                  onChange={(e) =>
                    updatePipelineConfig({
                      work_dir: e.target.value || null,
                    })
                  }
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const d = await pickDir('Select Nextflow Work Directory');
                    if (d) updatePipelineConfig({ work_dir: d });
                  }}
                >
                  <FolderOpen size={11} />
                  Browse...
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Environment Doctor + Reference Manager Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: 10,
          alignItems: 'start',
        }}
      >
        {/* Environment Doctor Diagnostic Panel */}
        <div className="panel" data-testid="env-doctor-panel">
          <div className="panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Cpu size={13} />
              Environment Doctor &amp; WSL2 / Docker Probe
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={envDoctorLoading}
              onClick={() => void checkEnvironmentDoctor()}
              data-testid="run-env-doctor-btn"
            >
              <RefreshCw size={11} />
              {envDoctorLoading ? 'Scanning...' : 'Re-scan Environment'}
            </button>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!envDoctorReport ? (
              <div style={{ color: 'var(--text-muted)' }}>
                Click &quot;Re-scan Environment&quot; to inspect Docker, Podman,
                Singularity, Conda, Nextflow, R/Bioconductor, and WSL2 availability.
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="badge badge-neutral mono">
                    {envDoctorReport.platform} • {envDoctorReport.cpuCount} CPUs •{' '}
                    {(envDoctorReport.totalRamMb / 1024).toFixed(1)} GB RAM
                  </span>
                  {envDoctorReport.directDockerAvailable &&
                    !envDoctorReport.nextflow.ready && (
                      <span className="badge badge-info">
                        Direct Docker Fallback Ready
                      </span>
                    )}
                  {envDoctorReport.wsl2.applicable && (
                    <span
                      className={`badge ${
                        envDoctorReport.wsl2.nextflowInWsl
                          ? 'badge-success'
                          : 'badge-warning'
                      }`}
                    >
                      WSL2: {envDoctorReport.wsl2.defaultDistro || 'Unavailable'}
                      {envDoctorReport.wsl2.nextflowInWsl ? ' (Nextflow OK)' : ''}
                    </span>
                  )}
                  <span
                    className={`badge ${
                      envDoctorReport.seqanalystImageAvailable
                        ? 'badge-success'
                        : 'badge-neutral'
                    }`}
                  >
                    seqanalyst-pipeline image:{' '}
                    {envDoctorReport.seqanalystImageAvailable ? 'Local' : 'Not pulled'}
                  </span>
                </div>

                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Tool</th>
                      <th>Status</th>
                      <th>Version / Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {toolList.map((t) => (
                      <tr key={t.name} title={t.guidance ?? t.details ?? ''}>
                        <td style={{ fontWeight: 600 }}>{t.name}</td>
                        <td>
                          {t.ready ? (
                            <span className="badge badge-success">Ready</span>
                          ) : t.available ? (
                            <span className="badge badge-warning">Detected</span>
                          ) : (
                            <span className="badge badge-neutral">Missing</span>
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: 11 }}>
                          {t.version || t.guidance || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {envDoctorReport.warnings.length > 0 && (
                  <div
                    style={{
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--badge-warn-bg)',
                      color: 'var(--badge-warn-fg)',
                      padding: 6,
                      fontSize: 11,
                    }}
                  >
                    {envDoctorReport.warnings.map((w, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                        <ShieldAlert size={11} />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Reference Genome Manager */}
        <div className="panel" data-testid="reference-manager-panel">
          <div className="panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Database size={13} />
              Reference Genome Manager (GRCh38 / GRCm39)
            </span>
            {tx2geneStatus && (
              <span
                className={`badge ${
                  tx2geneStatus.cache_hit ? 'badge-success' : 'badge-neutral'
                } mono`}
                data-testid="tx2gene-cache-badge"
                title={tx2geneStatus.message}
              >
                {tx2geneStatus.cache_hit
                  ? `tx2gene Cached (${tx2geneStatus.n_transcripts ?? '?'} tx / ${
                      tx2geneStatus.n_genes ?? '?'
                    } genes)`
                  : 'tx2gene Not Cached'}
                {tx2geneStatus.gencode_headers_detected ? ' • GENCODE |' : ''}
              </span>
            )}
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* Local Reference Pickers */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  className="input mono"
                  style={{ flex: 1 }}
                  placeholder="Transcriptome FASTA (.fa / .fa.gz)"
                  value={pipelineConfig.fasta_path ?? ''}
                  onChange={(e) =>
                    updatePipelineConfig({ fasta_path: e.target.value || null })
                  }
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const p = await pickFile('Select Transcriptome FASTA', [
                      'fa',
                      'fasta',
                      'fna',
                      'gz',
                    ]);
                    if (p) updatePipelineConfig({ fasta_path: p });
                  }}
                >
                  FASTA...
                </button>
              </div>

              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  className="input mono"
                  style={{ flex: 1 }}
                  placeholder="Gene Annotation GTF (.gtf / .gtf.gz)"
                  value={pipelineConfig.gtf_path ?? ''}
                  onChange={(e) =>
                    updatePipelineConfig({ gtf_path: e.target.value || null })
                  }
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const p = await pickFile('Select GTF Annotation', ['gtf', 'gz']);
                    if (p) updatePipelineConfig({ gtf_path: p });
                  }}
                >
                  GTF...
                </button>
              </div>

              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  className="input mono"
                  style={{ flex: 1 }}
                  placeholder="Salmon Index Directory (optional if building from FASTA)"
                  value={pipelineConfig.salmon_index_dir ?? ''}
                  onChange={(e) =>
                    updatePipelineConfig({
                      salmon_index_dir: e.target.value || null,
                    })
                  }
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const d = await pickDir('Select Salmon Index Directory');
                    if (d) updatePipelineConfig({ salmon_index_dir: d });
                  }}
                >
                  Index...
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!pipelineConfig.fasta_path || Boolean(busyTask)}
                  onClick={async () => {
                    const fasta = pipelineConfig.fasta_path?.trim();
                    if (!fasta) return;
                    const outIdx =
                      pipelineConfig.salmon_index_dir?.trim() ||
                      (await pickDir('Select Output Directory for Salmon Index'));
                    if (!outIdx) return;
                    await buildSalmonIndexAction({
                      fasta_path: fasta,
                      output_index_dir: outIdx,
                      decoys_txt_path: pipelineConfig.decoys_path ?? null,
                      kmer_size: pipelineConfig.salmon.kmerSize,
                      gencode_headers: pipelineConfig.salmon.gencodeHeaders,
                      threads: pipelineConfig.cpu_budget,
                      ram_limit_gb: pipelineConfig.salmon.ramLimitGb ?? null,
                      profile: pipelineConfig.profile,
                      docker_image: pipelineConfig.docker_image ?? null,
                    });
                  }}
                  data-testid="build-salmon-index-btn"
                >
                  <Hammer size={11} />
                  Build Index
                </button>
              </div>

              {salmonIndexResult && (
                <div
                  className="mono"
                  style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}
                >
                  Index {salmonIndexResult.ok ? 'ready' : 'error'}:{' '}
                  {salmonIndexResult.index_dir} (k={salmonIndexResult.kmer_size},{' '}
                  {salmonIndexResult.elapsed_seconds.toFixed(1)}s)
                </div>
              )}
            </div>

            {/* 1-Click Guided Official Bundle Downloader */}
            <div
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 11.5 }}>
                1-Click Ensembl / GENCODE Reference Downloader
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 200 }}
                  value={selectedBundleId}
                  onChange={(e) => setSelectedBundleId(e.target.value)}
                  data-testid="ref-bundle-select"
                >
                  {referenceBundles.length === 0 ? (
                    <option value="">Loading official GRCh38 / GRCm39 bundles...</option>
                  ) : (
                    referenceBundles.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.source.toUpperCase()} {b.release}, ~
                        {b.approx_size_mb} MB)
                      </option>
                    ))
                  )}
                </select>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={verifyChecksum}
                    onChange={(e) => setVerifyChecksum(e.target.checked)}
                  />
                  Verify Checksum
                </label>
              </div>

              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  className="input mono"
                  style={{ flex: 1 }}
                  placeholder="Destination folder for downloaded FASTA + GTF"
                  value={refDestDir}
                  onChange={(e) => setRefDestDir(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={async () => {
                    const d = await pickDir('Select Reference Download Folder');
                    if (d) setRefDestDir(d);
                  }}
                >
                  Dest...
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!selectedBundleId || Boolean(busyTask)}
                  onClick={async () => {
                    const dest =
                      refDestDir.trim() ||
                      (await pickDir('Select Reference Download Folder'));
                    if (!dest) return;
                    setRefDestDir(dest);
                    await downloadReferenceBundle({
                      bundle_id: selectedBundleId,
                      dest_dir: dest,
                      verify_checksum: verifyChecksum,
                    });
                  }}
                  data-testid="ref-download-btn"
                >
                  <Download size={11} />
                  Download Bundle
                </button>
              </div>

              {refDownloadProgress && (
                <div
                  style={{
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface-muted)',
                    padding: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                  data-testid="ref-download-progress"
                >
                  <div
                    className="mono"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 10.5,
                    }}
                  >
                    <span>
                      {refDownloadProgress.stage}
                      {refDownloadProgress.file_name
                        ? ` (${refDownloadProgress.file_name})`
                        : ''}
                    </span>
                    <span>
                      {refDownloadProgress.percent.toFixed(1)}%
                      {refDownloadProgress.speed_mb_s
                        ? ` • ${refDownloadProgress.speed_mb_s.toFixed(1)} MB/s`
                        : ''}
                    </span>
                  </div>
                  <div
                    style={{
                      height: 6,
                      background: 'var(--border-subtle)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.max(0, Math.min(100, refDownloadProgress.percent))}%`,
                        height: '100%',
                        background:
                          refDownloadProgress.stage === 'error'
                            ? '#dc2626'
                            : refDownloadProgress.stage === 'done'
                            ? '#16a34a'
                            : 'var(--accent-primary)',
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {refDownloadProgress.stage === 'done' && (
                      <CheckCircle2
                        size={11}
                        color="#16a34a"
                        style={{ marginRight: 4, verticalAlign: 'middle' }}
                      />
                    )}
                    {refDownloadProgress.message}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Salmon Standard + Collapsible Advanced Options (or nf-core Params) */}
      <div className="panel">
        <div className="panel-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Wrench size={13} />
            {pipelineConfig.mode === 'salmonflow_dsl2'
              ? 'Salmon 2.11.0 Quantification Parameters'
              : 'nf-core/rnaseq v3 Parameters & Salmon Settings'}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setAdvancedOpen((v) => !v)}
            data-testid="toggle-salmon-advanced"
          >
            {advancedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            Advanced Salmon Options
          </button>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Standard Salmon Options */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>Library Type (`-l`)</span>
              <select
                className="select mono"
                value={pipelineConfig.salmon.libType}
                onChange={(e) =>
                  updateSalmonParams({ libType: e.target.value as SalmonLibType })
                }
              >
                <option value="A">A — Auto-detect (Recommended)</option>
                <option value="ISR">ISR — Inward Stranded Reverse (Illumina TruSeq)</option>
                <option value="ISF">ISF — Inward Stranded Forward</option>
                <option value="IU">IU — Inward Unstranded</option>
                <option value="SR">SR — Single-End Reverse</option>
                <option value="SF">SF — Single-End Forward</option>
                <option value="U">U — Single-End Unstranded</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>Alignment Mode</span>
              <select
                className="select"
                value={pipelineConfig.salmon.alignmentMode}
                onChange={(e) =>
                  updateSalmonParams({
                    alignmentMode: e.target.value as 'selective' | 'sketch',
                  })
                }
              >
                <option value="selective">Selective Alignment (--validateMappings)</option>
                <option value="sketch">Fast Sketch Mode (--sketch)</option>
              </select>
            </label>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', paddingTop: 14 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={pipelineConfig.salmon.gcBias}
                  onChange={(e) =>
                    updateSalmonParams({ gcBias: e.target.checked })
                  }
                />
                <span className="mono">--gcBias</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={pipelineConfig.salmon.seqBias}
                  onChange={(e) =>
                    updateSalmonParams({ seqBias: e.target.checked })
                  }
                />
                <span className="mono">--seqBias</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={pipelineConfig.salmon.deterministicRad}
                  onChange={(e) =>
                    updateSalmonParams({ deterministicRad: e.target.checked })
                  }
                />
                Deterministic RAD
              </label>
            </div>
          </div>

          {/* Collapsible Advanced Salmon Options */}
          {advancedOpen && (
            <div
              style={{
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface-muted)',
                padding: 8,
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: 8,
              }}
              data-testid="salmon-advanced-panel"
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11 }}>k-mer Size (`-k`, odd 11–63)</span>
                <input
                  type="number"
                  min={11}
                  max={63}
                  step={2}
                  className="input mono"
                  value={pipelineConfig.salmon.kmerSize}
                  onChange={(e) => {
                    const v = Math.max(11, Math.min(63, Number(e.target.value) || 31));
                    updateSalmonParams({ kmerSize: v % 2 === 0 ? v + 1 : v });
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11 }}>Bootstraps (`--numBootstraps`)</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  className="input mono"
                  value={pipelineConfig.salmon.numBootstraps}
                  onChange={(e) =>
                    updateSalmonParams({
                      numBootstraps: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11 }}>Min Score Fraction</span>
                <input
                  type="number"
                  min={0.1}
                  max={1}
                  step={0.05}
                  className="input mono"
                  value={pipelineConfig.salmon.minScoreFraction}
                  onChange={(e) =>
                    updateSalmonParams({
                      minScoreFraction: Math.max(
                        0.1,
                        Math.min(1, Number(e.target.value) || 0.65)
                      ),
                    })
                  }
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11 }}>RAM Limit GB (`--ramLimit`, optional)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  placeholder="Auto"
                  className="input mono"
                  value={pipelineConfig.salmon.ramLimitGb ?? ''}
                  onChange={(e) =>
                    updateSalmonParams({
                      ramLimitGb: e.target.value
                        ? Math.max(1, Number(e.target.value))
                        : null,
                    })
                  }
                />
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, justifyContent: 'center' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={pipelineConfig.salmon.decoyAware}
                    onChange={(e) =>
                      updateSalmonParams({ decoyAware: e.target.checked })
                    }
                  />
                  Decoy-aware index (`sshash` v3)
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={pipelineConfig.salmon.gencodeHeaders}
                    onChange={(e) =>
                      updateSalmonParams({ gencodeHeaders: e.target.checked })
                    }
                  />
                  GENCODE `|` header parsing (`--gencode`)
                </label>
              </div>
            </div>
          )}

          {/* nf-core/rnaseq specific options */}
          {pipelineConfig.mode === 'nfcore_rnaseq' && (
            <div
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 8,
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: 8,
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11 }}>nf-core/rnaseq Release</span>
                <input
                  className="input mono"
                  value={pipelineConfig.nfcore.release}
                  onChange={(e) =>
                    updateNfCoreParams({ release: e.target.value })
                  }
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11 }}>Aligner / Quantifier</span>
                <select
                  className="select mono"
                  value={pipelineConfig.nfcore.aligner}
                  onChange={(e) =>
                    updateNfCoreParams({
                      aligner: e.target.value as 'star_salmon' | 'salmon',
                    })
                  }
                >
                  <option value="star_salmon">star_salmon (STAR + Salmon)</option>
                  <option value="salmon">salmon (Pseudo-alignment only)</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11 }}>Extra Salmon Args</span>
                <input
                  className="input mono"
                  placeholder="--gcBias --seqBias"
                  value={pipelineConfig.nfcore.extraSalmonArgs}
                  onChange={(e) =>
                    updateNfCoreParams({ extraSalmonArgs: e.target.value })
                  }
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, paddingTop: 14 }}>
                <input
                  type="checkbox"
                  checked={pipelineConfig.nfcore.skipAlignment}
                  onChange={(e) =>
                    updateNfCoreParams({ skipAlignment: e.target.checked })
                  }
                />
                Skip Alignment (`--skip_alignment`)
              </label>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
