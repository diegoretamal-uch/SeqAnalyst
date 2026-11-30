import React, { useEffect, useState } from 'react';
import {
  Database,
  FileSpreadsheet,
  FolderOpen,
  Play,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  DemoVariant,
  DetectedFileInfo,
  QuantMode,
  Species,
} from '@shared/types';
import { sidecarApi } from '@store/apiClient';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

interface WelcomeHubProps {
  onOpenWorkspaceDialog: () => Promise<void>;
  onOpenWorkspacePath: (filePath: string) => Promise<void>;
}

export const WelcomeHub: React.FC<WelcomeHubProps> = ({
  onOpenWorkspaceDialog,
  onOpenWorkspacePath,
}) => {
  const loadDemoDataset = useSeqAnalystStore((s) => s.loadDemoDataset);
  const importMatrixDataset = useSeqAnalystStore((s) => s.importMatrixDataset);
  const importTximportDataset = useSeqAnalystStore((s) => s.importTximportDataset);
  const importExternalDeDataset = useSeqAnalystStore(
    (s) => s.importExternalDeDataset
  );
  const recentWorkspaces = useSeqAnalystStore((s) => s.recentWorkspaces);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);
  const envDoctorReport = useSeqAnalystStore((s) => s.envDoctorReport);
  const envDoctorLoading = useSeqAnalystStore((s) => s.envDoctorLoading);
  const checkEnvironmentDoctor = useSeqAnalystStore(
    (s) => s.checkEnvironmentDoctor
  );
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);

  useEffect(() => {
    if (!envDoctorReport && window.seqanalyst?.envDoctorCheck) {
      void checkEnvironmentDoctor();
    }
  }, [envDoctorReport, checkEnvironmentDoctor]);

  const [demoVariant, setDemoVariant] = useState<DemoVariant>('counts');

  // Entry Point B state
  const [entryBMode, setEntryBMode] = useState<'matrix' | 'tximport'>('matrix');
  const [countsPath, setCountsPath] = useState('');
  const [metadataPath, setMetadataPath] = useState('');
  const [matrixSpecies, setMatrixSpecies] = useState<Species>('human');
  const [matrixStripEnsembl, setMatrixStripEnsembl] = useState(true);
  const [detectedMatrixInfo, setDetectedMatrixInfo] =
    useState<DetectedFileInfo | null>(null);

  // Entry Point B tximport state
  const [gtfPath, setGtfPath] = useState('');
  const [quantDirs, setQuantDirs] = useState<Array<{ sample: string; dir: string }>>(
    []
  );
  const [quantMode, setQuantMode] = useState<QuantMode>('lengthScaledTPM');
  const [txSpecies, setTxSpecies] = useState<Species>('human');
  const [txStripEnsembl, setTxStripEnsembl] = useState(true);

  // Entry Point C state
  const [dePath, setDePath] = useState('');
  const [deHeatmapPath, setDeHeatmapPath] = useState('');
  const [treatmentLabel, setTreatmentLabel] = useState('Treatment');
  const [controlLabel, setControlLabel] = useState('Control');
  const [deSpecies, setDeSpecies] = useState<Species>('human');
  const [deStripEnsembl, setDeStripEnsembl] = useState(true);
  const [detectedDeInfo, setDetectedDeInfo] = useState<DetectedFileInfo | null>(
    null
  );

  const pickFile = async (
    title: string,
    extensions: string[]
  ): Promise<string | null> => {
    if (!window.seqanalyst) return null;
    const files = await window.seqanalyst.openFileDialog({
      title,
      filters: [{ name: title, extensions }],
      multiSelect: false,
    });
    return files?.[0] ?? null;
  };

  const handleBrowseMatrix = async () => {
    const p = await pickFile('Select Count Matrix (CSV/TSV/XLSX)', [
      'csv',
      'tsv',
      'txt',
      'xlsx',
    ]);
    if (!p) return;
    setCountsPath(p);
    try {
      const info = await sidecarApi.detectFile({ path: p });
      setDetectedMatrixInfo(info);
    } catch {
      setDetectedMatrixInfo(null);
    }
  };

  const handleBrowseMetadata = async () => {
    const p = await pickFile('Select Sample Metadata (CSV/TSV)', [
      'csv',
      'tsv',
      'txt',
    ]);
    if (p) setMetadataPath(p);
  };

  const handleBrowseGtf = async () => {
    const p = await pickFile('Select GTF Annotation', ['gtf', 'gz']);
    if (p) setGtfPath(p);
  };

  const handleAddQuantDir = async () => {
    if (!window.seqanalyst) return;
    const dir = await window.seqanalyst.openDirectoryDialog(
      'Select Salmon Sample Directory (containing quant.sf)'
    );
    if (!dir) return;
    const baseName = dir.split(/[/\\]/).filter(Boolean).pop() || `Sample_${quantDirs.length + 1}`;
    setQuantDirs((prev) => [...prev, { sample: baseName, dir }]);
  };

  const handleBrowseExternalDe = async () => {
    const p = await pickFile('Select iDEP / DESeq2 Results CSV', ['csv', 'tsv', 'txt']);
    if (!p) return;
    setDePath(p);
    try {
      const info = await sidecarApi.detectFile({ path: p });
      setDetectedDeInfo(info);
    } catch {
      setDetectedDeInfo(null);
    }
  };

  const handleBrowseDeHeatmap = async () => {
    const p = await pickFile('Select Optional DEG_Heatmap_Data.csv', [
      'csv',
      'tsv',
      'txt',
    ]);
    if (p) setDeHeatmapPath(p);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Top Quick-Launch Banner */}
      <div className="panel">
        <div className="panel-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>
              SeqAnalyst Scientific Workbench
            </div>
            <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
              Offline bulk RNA-seq statistical engine (tximport, PyDESeq2, multilevel
              GSEA) + Nature/Cell/Science vector publication studio.
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <select
              className="select"
              value={demoVariant}
              onChange={(e) => setDemoVariant(e.target.value as DemoVariant)}
              aria-label="Demo dataset variant"
            >
              <option value="counts">Demo: 12-Sample Counts Matrix</option>
              <option value="quant_sf">Demo: Salmon quant.sf + GTF</option>
              <option value="idep_csv">Demo: iDEP DESeq2 CSV</option>
            </select>
            <button
              type="button"
              className="btn btn-primary"
              disabled={Boolean(busyTask)}
              onClick={() => void loadDemoDataset(demoVariant)}
              data-testid="load-demo-btn"
            >
              <Sparkles size={13} />
              Load Bundled Demo RNA-seq Dataset
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void onOpenWorkspaceDialog()}
              data-testid="open-workspace-btn"
            >
              <FolderOpen size={13} />
              Open .seqanalyst...
            </button>
          </div>
        </div>
      </div>

      {/* 3 Entry Point Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
          gap: 10,
          alignItems: 'stretch',
        }}
      >
        {/* Entry Point A — Active Upstream Raw FASTQ Pipeline */}
        <div className="panel" data-testid="entry-point-a-card">
          <div className="panel-header">
            <span>Entry Point A — Raw FASTQ Reads</span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span
                className={`badge ${
                  envDoctorLoading
                    ? 'badge-neutral'
                    : envDoctorReport?.recommendedProfile === 'direct_docker'
                    ? 'badge-info'
                    : envDoctorReport?.recommendedProfile
                    ? 'badge-success'
                    : 'badge-warning'
                }`}
                data-testid="env-doctor-pill"
                title={
                  envDoctorReport
                    ? [
                        `Nextflow: ${envDoctorReport.nextflow.ready ? envDoctorReport.nextflow.version || 'ready' : 'missing'}`,
                        `Docker: ${envDoctorReport.docker.ready ? envDoctorReport.docker.version || 'ready' : 'missing'}`,
                        `Podman: ${envDoctorReport.podman.ready ? envDoctorReport.podman.version || 'ready' : 'missing'}`,
                        `Singularity: ${envDoctorReport.singularity.ready ? envDoctorReport.singularity.version || 'ready' : 'missing'}`,
                        `Conda: ${envDoctorReport.conda.ready ? envDoctorReport.conda.version || 'ready' : 'missing'}`,
                        envDoctorReport.wsl2.applicable
                          ? `WSL2: ${envDoctorReport.wsl2.defaultDistro || 'unavailable'}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' | ')
                    : 'Probing container & Nextflow runners...'
                }
              >
                {envDoctorLoading
                  ? 'Checking Runners...'
                  : envDoctorReport?.recommendedProfile === 'direct_docker'
                  ? 'Direct Docker Ready'
                  : envDoctorReport?.recommendedProfile
                  ? `${envDoctorReport.wsl2.nextflowInWsl ? 'WSL2 + ' : ''}Nextflow (${envDoctorReport.recommendedProfile}) Ready`
                  : 'No Runner Detected'}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                aria-label="Refresh Environment Doctor"
                title="Refresh Environment Doctor"
                disabled={envDoctorLoading}
                onClick={() => void checkEnvironmentDoctor()}
              >
                <RefreshCw size={10} />
              </button>
            </div>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ color: 'var(--text-secondary)' }}>
              Upstream paired/single-end FASTQ execution via dual-mode Nextflow DSL2
              (<span className="mono">SeqAnalyst Fast-Track SalmonFlow</span> or{' '}
              <span className="mono">nf-core/rnaseq</span> v3) with FastQC, fastp,
              Salmon 2.11, and MultiQC telemetry.
            </div>
            <div
              style={{
                border: '1px solid var(--border-subtle)',
                padding: 8,
                background: 'var(--bg-surface-muted)',
                fontSize: 11,
                color: 'var(--text-secondary)',
              }}
            >
              • FASTQ Auto-Pairer (<span className="mono">_R1/_R2</span>,{' '}
              <span className="mono">_1/_2</span>, PE/SE) &amp; MD5 checksums
              <br />
              • Reference Genome Manager (GRCh38 / GRCm39) &amp; Salmon index builder
              <br />• Automatic handoff into Health Scorecard &amp; DESeq2
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setActiveSection('upstream_pipeline')}
              data-testid="launch-upstream-pipeline-btn"
            >
              <Play size={12} />
              Run Raw FASTQ Pipeline
            </button>
          </div>
        </div>

        {/* Entry Point B — Active Quantification / Count Matrices */}
        <div className="panel" data-testid="entry-point-b-card">
          <div className="panel-header">
            <span>Entry Point B — Counts &amp; quant.sf</span>
            <span className="badge badge-success">100% Offline Active</span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className={`btn btn-sm ${entryBMode === 'matrix' ? 'btn-primary' : ''}`}
                onClick={() => setEntryBMode('matrix')}
              >
                <FileSpreadsheet size={11} />
                Count Matrix / SalmonFlow / nf-core
              </button>
              <button
                type="button"
                className={`btn btn-sm ${entryBMode === 'tximport' ? 'btn-primary' : ''}`}
                onClick={() => setEntryBMode('tximport')}
              >
                <Database size={11} />
                Salmon quant.sf + GTF
              </button>
            </div>

            {entryBMode === 'matrix' ? (
              <>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    className="input mono"
                    style={{ flex: 1 }}
                    placeholder="Path to merged_lengthScaledTPM.csv / counts.tsv / .xlsx"
                    value={countsPath}
                    onChange={(e) => setCountsPath(e.target.value)}
                  />
                  <button type="button" className="btn" onClick={() => void handleBrowseMatrix()}>
                    Browse...
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    className="input mono"
                    style={{ flex: 1 }}
                    placeholder="Optional sample metadata CSV/TSV"
                    value={metadataPath}
                    onChange={(e) => setMetadataPath(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleBrowseMetadata()}
                  >
                    Browse...
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Species:
                    <select
                      className="select"
                      value={matrixSpecies}
                      onChange={(e) => setMatrixSpecies(e.target.value as Species)}
                    >
                      <option value="human">Human (GRCh38)</option>
                      <option value="mouse">Mouse (GRCm39)</option>
                      <option value="rat">Rat</option>
                      <option value="zebrafish">Zebrafish</option>
                    </select>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={matrixStripEnsembl}
                      onChange={(e) => setMatrixStripEnsembl(e.target.checked)}
                    />
                    Strip Ensembl versions (_PAR_Y-safe)
                  </label>
                </div>
                {detectedMatrixInfo && (
                  <div
                    className="mono"
                    style={{
                      fontSize: 11,
                      padding: 6,
                      background: 'var(--bg-surface-muted)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    Detected: <strong>{detectedMatrixInfo.detected_format}</strong> •{' '}
                    {detectedMatrixInfo.n_rows} rows ×{' '}
                    {detectedMatrixInfo.sample_columns.length} samples
                    {detectedMatrixInfo.has_par_y && ' • _PAR_Y preserved'}
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!countsPath.trim() || Boolean(busyTask)}
                  onClick={() =>
                    void importMatrixDataset({
                      counts_path: countsPath.trim(),
                      metadata_path: metadataPath.trim() || null,
                      species: matrixSpecies,
                      strip_ensembl_version: matrixStripEnsembl,
                    })
                  }
                >
                  <Upload size={12} />
                  Import Count Matrix
                </button>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    className="input mono"
                    style={{ flex: 1 }}
                    placeholder="Path to GTF annotation (.gtf / .gtf.gz)"
                    value={gtfPath}
                    onChange={(e) => setGtfPath(e.target.value)}
                  />
                  <button type="button" className="btn" onClick={() => void handleBrowseGtf()}>
                    GTF...
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>Sample quant.sf folders ({quantDirs.length}):</span>
                  <button type="button" className="btn btn-sm" onClick={() => void handleAddQuantDir()}>
                    + Add quant.sf Folder
                  </button>
                </div>
                {quantDirs.length > 0 && (
                  <div
                    style={{
                      maxHeight: 80,
                      overflowY: 'auto',
                      border: '1px solid var(--border-subtle)',
                      padding: 4,
                      fontSize: 11,
                    }}
                  >
                    {quantDirs.map((qd, idx) => (
                      <div key={idx} className="mono" style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>{qd.sample}: {qd.dir}</span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            setQuantDirs((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    value={quantMode}
                    onChange={(e) => setQuantMode(e.target.value as QuantMode)}
                  >
                    <option value="lengthScaledTPM">lengthScaledTPM (tximport)</option>
                    <option value="scaledTPM">scaledTPM</option>
                    <option value="counts">Raw counts</option>
                  </select>
                  <select
                    className="select"
                    value={txSpecies}
                    onChange={(e) => setTxSpecies(e.target.value as Species)}
                  >
                    <option value="human">Human</option>
                    <option value="mouse">Mouse</option>
                  </select>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={txStripEnsembl}
                      onChange={(e) => setTxStripEnsembl(e.target.checked)}
                    />
                    Strip .N
                  </label>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!gtfPath.trim() || quantDirs.length < 2 || Boolean(busyTask)}
                  onClick={() =>
                    void importTximportDataset({
                      quant_dirs: Object.fromEntries(
                        quantDirs.map((q) => [q.sample, q.dir])
                      ),
                      gtf_path: gtfPath.trim(),
                      counts_from_abundance: quantMode,
                      strip_ensembl_version: txStripEnsembl,
                      species: txSpecies,
                    })
                  }
                >
                  <Play size={12} />
                  Run tximport &amp; Import
                </button>
              </>
            )}
          </div>
        </div>

        {/* Entry Point C — Active External DE Results */}
        <div className="panel" data-testid="entry-point-c-card">
          <div className="panel-header">
            <span>Entry Point C — External DE / iDEP CSV</span>
            <span className="badge badge-success">100% Offline Active</span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <input
                className="input mono"
                style={{ flex: 1 }}
                placeholder="Results_full_DESeq2.csv / DE_matrix.csv"
                value={dePath}
                onChange={(e) => setDePath(e.target.value)}
              />
              <button type="button" className="btn" onClick={() => void handleBrowseExternalDe()}>
                Browse...
              </button>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <input
                className="input mono"
                style={{ flex: 1 }}
                placeholder="Optional DEG_Heatmap_Data.csv"
                value={deHeatmapPath}
                onChange={(e) => setDeHeatmapPath(e.target.value)}
              />
              <button type="button" className="btn" onClick={() => void handleBrowseDeHeatmap()}>
                Browse...
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Treatment (+) Label
                </span>
                <input
                  className="input"
                  value={treatmentLabel}
                  onChange={(e) => setTreatmentLabel(e.target.value)}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Control (−) Label
                </span>
                <input
                  className="input"
                  value={controlLabel}
                  onChange={(e) => setControlLabel(e.target.value)}
                />
              </label>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <select
                className="select"
                value={deSpecies}
                onChange={(e) => setDeSpecies(e.target.value as Species)}
              >
                <option value="human">Human</option>
                <option value="mouse">Mouse</option>
                <option value="rat">Rat</option>
                <option value="zebrafish">Zebrafish</option>
              </select>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={deStripEnsembl}
                  onChange={(e) => setDeStripEnsembl(e.target.checked)}
                />
                Strip Ensembl .N
              </label>
            </div>
            {detectedDeInfo && (
              <div
                className="mono"
                style={{
                  fontSize: 11,
                  padding: 6,
                  background: 'var(--bg-surface-muted)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                Detected: <strong>{detectedDeInfo.detected_format}</strong> •{' '}
                {detectedDeInfo.n_rows} genes
              </div>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!dePath.trim() || Boolean(busyTask)}
              onClick={() =>
                void importExternalDeDataset({
                  de_path: dePath.trim(),
                  heatmap_data_path: deHeatmapPath.trim() || null,
                  treatment_label: treatmentLabel.trim() || 'Treatment',
                  control_label: controlLabel.trim() || 'Control',
                  species: deSpecies,
                  strip_ensembl_version: deStripEnsembl,
                })
              }
            >
              <Upload size={12} />
              Import External DE &amp; Verify Sign
            </button>
          </div>
        </div>
      </div>

      {/* Recent .seqanalyst Workspaces */}
      <div className="panel">
        <div className="panel-header">
          <span>Recent .seqanalyst Projects</span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {recentWorkspaces.length} saved
          </span>
        </div>
        <div className="panel-body" style={{ padding: 0 }}>
          {recentWorkspaces.length === 0 ? (
            <div style={{ padding: 10, color: 'var(--text-muted)' }}>
              No recent <span className="mono">.seqanalyst</span> workspaces yet. Save
              any session via File → Save Workspace.
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Project Name</th>
                  <th>File Path</th>
                  <th>Saved (UTC)</th>
                  <th style={{ width: 90 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {recentWorkspaces.map((entry) => (
                  <tr key={entry.path}>
                    <td style={{ fontWeight: 600 }}>{entry.name}</td>
                    <td className="mono" style={{ color: 'var(--text-muted)' }}>
                      {entry.path}
                    </td>
                    <td className="mono">{entry.saved_at_utc}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void onOpenWorkspacePath(entry.path)}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
