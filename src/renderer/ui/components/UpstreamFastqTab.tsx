import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  FolderOpen,
  Hash,
  Trash2,
  Upload,
} from 'lucide-react';
import { InferredSex, Strandedness } from '@shared/types';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

function basenameOf(p: string): string {
  if (!p) return '';
  const parts = p.split(/[/\\]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : p;
}

export const UpstreamFastqTab: React.FC = () => {
  const fastqScanResult = useSeqAnalystStore((s) => s.fastqScanResult);
  const fastqRows = useSeqAnalystStore((s) => s.fastqRows);
  const fastqMd5s = useSeqAnalystStore((s) => s.fastqMd5s);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const scanFastqFiles = useSeqAnalystStore((s) => s.scanFastqFiles);
  const updateFastqRow = useSeqAnalystStore((s) => s.updateFastqRow);
  const removeFastqRow = useSeqAnalystStore((s) => s.removeFastqRow);
  const clearFastqRows = useSeqAnalystStore((s) => s.clearFastqRows);
  const computeFastqMd5s = useSeqAnalystStore((s) => s.computeFastqMd5s);
  const setToastMessage = useSeqAnalystStore((s) => s.setToastMessage);
  const setErrorBanner = useSeqAnalystStore((s) => s.setErrorBanner);

  const [dragActive, setDragActive] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pastedPaths, setPastedPaths] = useState('');
  const [dropFallbackNotice, setDropFallbackNotice] = useState<string | null>(null);

  const handleBrowseFiles = async () => {
    if (!window.seqanalyst?.openFileDialog) return;
    const files = await window.seqanalyst.openFileDialog({
      title: 'Select Paired or Single-End FASTQ Files',
      filters: [{ name: 'FASTQ Reads', extensions: ['fastq', 'fq', 'gz'] }],
      multiSelect: true,
    });
    if (files && files.length > 0) {
      setDropFallbackNotice(null);
      await scanFastqFiles(files);
    }
  };

  const handleBrowseFolder = async () => {
    if (!window.seqanalyst?.openDirectoryDialog) return;
    const dir = await window.seqanalyst.openDirectoryDialog(
      'Select Directory Containing FASTQ Reads'
    );
    if (dir) {
      setDropFallbackNotice(null);
      await scanFastqFiles([dir]);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    setDropFallbackNotice(null);

    const extracted: string[] = [];
    const files = Array.from(e.dataTransfer.files ?? []);
    for (const f of files) {
      const legacyPath = (f as File & { path?: string }).path;
      if (legacyPath && typeof legacyPath === 'string') {
        extracted.push(legacyPath);
      }
    }

    if (extracted.length === 0) {
      const uriList =
        e.dataTransfer.getData('text/uri-list') ||
        e.dataTransfer.getData('text/plain') ||
        '';
      for (const rawLine of uriList.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        if (line.startsWith('file://')) {
          try {
            const decoded = decodeURIComponent(line.replace(/^file:\/\//, ''));
            extracted.push(decoded);
          } catch {
            extracted.push(line.replace(/^file:\/\//, ''));
          }
        } else if (line.startsWith('/') || /^[A-Za-z]:\\/.test(line)) {
          extracted.push(line);
        }
      }
    }

    if (extracted.length > 0) {
      await scanFastqFiles(extracted);
    } else {
      const msg =
        'Electron sandbox omitted OS file paths on drag-and-drop. Use "Browse FASTQ Files...", "Scan FASTQ Folder...", or "Paste Paths" below.';
      setDropFallbackNotice(msg);
      setPasteOpen(true);
      setToastMessage(msg);
    }
  };

  const handleScanPasted = async () => {
    const lines = pastedPaths
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
    if (lines.length === 0) {
      setErrorBanner('Paste one or more local FASTQ file or folder paths first.');
      return;
    }
    setDropFallbackNotice(null);
    await scanFastqFiles(lines);
  };

  const hasIssues =
    Boolean(fastqScanResult) &&
    (fastqScanResult!.orphans.length > 0 ||
      fastqScanResult!.unrecognized_files.length > 0 ||
      fastqScanResult!.warnings.length > 0 ||
      fastqScanResult!.detected_read_type === 'MIXED');

  const md5ReadyCount = fastqRows.reduce(
    (acc, r) =>
      acc +
      (r.md5_1 || fastqMd5s[r.fastq_1] ? 1 : 0) +
      (r.fastq_2 && (r.md5_2 || fastqMd5s[r.fastq_2]) ? 1 : 0),
    0
  );
  const totalFastqFiles = fastqRows.reduce(
    (acc, r) => acc + (r.fastq_1 ? 1 : 0) + (r.fastq_2 ? 1 : 0),
    0
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Scan / Drag-and-Drop Controls */}
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span>FASTQ Auto-Pairer &amp; Sample Sheet Builder</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {fastqScanResult && (
              <span
                className={`badge ${
                  fastqScanResult.valid ? 'badge-success' : 'badge-warning'
                } mono`}
                data-testid="fastq-read-type-badge"
              >
                {fastqScanResult.detected_read_type} • {fastqRows.length} sample(s)
              </span>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={Boolean(busyTask)}
              onClick={() => void handleBrowseFiles()}
              data-testid="fastq-browse-files-btn"
            >
              <Upload size={11} />
              Browse FASTQ Files...
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={Boolean(busyTask)}
              onClick={() => void handleBrowseFolder()}
              data-testid="fastq-browse-folder-btn"
            >
              <FolderOpen size={11} />
              Scan FASTQ Folder...
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setPasteOpen((v) => !v)}
              data-testid="fastq-toggle-paste-btn"
            >
              <FileSearch size={11} />
              {pasteOpen ? 'Hide Paste Paths' : 'Paste Paths'}
            </button>
          </div>
        </div>

        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div
            data-testid="fastq-dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => void handleDrop(e)}
            style={{
              border: dragActive
                ? '1px solid var(--accent-primary)'
                : '1px dashed var(--border-chrome)',
              background: dragActive
                ? 'var(--bg-selected)'
                : 'var(--bg-surface-muted)',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              borderRadius: 2,
            }}
          >
            <div>
              <div style={{ fontWeight: 600 }}>
                Drop FASTQ files or folders here, or use Browse / Scan Folder
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                Auto-pairs <span className="mono">_R1/_R2</span>,{' '}
                <span className="mono">_1/_2</span>,{' '}
                <span className="mono">.R1/.R2</span>, and{' '}
                <span className="mono">-R1/-R2</span> (`.fastq.gz`, `.fq.gz`,
                `.fastq`, `.fq`). Single-end reads supported automatically.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={fastqRows.length === 0 || Boolean(busyTask)}
                onClick={() => void computeFastqMd5s()}
                data-testid="compute-fastq-md5-btn"
              >
                <Hash size={11} />
                Compute FASTQ MD5 Checksums ({md5ReadyCount}/{totalFastqFiles})
              </button>
              {fastqRows.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => clearFastqRows()}
                >
                  <Trash2 size={11} />
                  Clear
                </button>
              )}
            </div>
          </div>

          {dropFallbackNotice && (
            <div
              className="badge badge-warning"
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px' }}
            >
              <AlertTriangle size={12} />
              <span>{dropFallbackNotice}</span>
            </div>
          )}

          {pasteOpen && (
            <div
              style={{
                border: '1px solid var(--border-subtle)',
                padding: 8,
                background: 'var(--bg-surface-muted)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 600 }}>
                Paste local FASTQ file or directory paths (one per line):
              </div>
              <textarea
                className="input mono"
                rows={4}
                placeholder={'/data/fastq/Ctrl_1_R1.fastq.gz\n/data/fastq/Ctrl_1_R2.fastq.gz'}
                value={pastedPaths}
                onChange={(e) => setPastedPaths(e.target.value)}
                data-testid="fastq-paste-textarea"
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyTask)}
                  onClick={() => void handleScanPasted()}
                  data-testid="fastq-scan-pasted-btn"
                >
                  Scan &amp; Pair Pasted Paths
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Orphan / PE-SE Validation Banner */}
      {hasIssues && fastqScanResult && (
        <div
          className="panel"
          style={{ borderColor: '#d97706' }}
          data-testid="fastq-orphan-banner"
        >
          <div className="panel-header" style={{ color: 'var(--badge-warn-fg)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={13} color="#d97706" />
              FASTQ Pairing &amp; Validation Warnings
            </span>
            <span className="badge badge-warning mono">
              {fastqScanResult.orphans.length} orphan(s)
            </span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5 }}>
            {fastqScanResult.warnings.map((w, idx) => (
              <div key={`w-${idx}`}>• {w}</div>
            ))}
            {fastqScanResult.orphans.length > 0 && (
              <div className="mono" style={{ fontSize: 11 }}>
                Orphan reads (missing R1/R2 mate):{' '}
                {fastqScanResult.orphans.map(basenameOf).join(', ')}
              </div>
            )}
            {fastqScanResult.unrecognized_files.length > 0 && (
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Ignored non-FASTQ files:{' '}
                {fastqScanResult.unrecognized_files.map(basenameOf).join(', ')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Editable Paired Samples Grid */}
      <div className="panel">
        <div className="panel-header">
          <span>Paired Samplesheet Grid ({fastqRows.length} samples)</span>
          {fastqRows.length > 0 && fastqScanResult?.valid && (
            <span className="badge badge-success">
              <CheckCircle2 size={11} />
              Ready for Pipeline
            </span>
          )}
        </div>
        <div style={{ maxHeight: 420, overflowY: 'auto' }}>
          {fastqRows.length === 0 ? (
            <div style={{ padding: 14, color: 'var(--text-muted)' }}>
              No FASTQ pairs loaded yet. Browse FASTQ files, scan a directory, or
              paste paths above to auto-pair samples.
            </div>
          ) : (
            <table className="data-table" data-testid="fastq-pairs-table">
              <thead>
                <tr>
                  <th>Sample ID</th>
                  <th>Type</th>
                  <th>FASTQ 1 (R1)</th>
                  <th>FASTQ 2 (R2)</th>
                  <th>Condition</th>
                  <th>Batch</th>
                  <th>Sex</th>
                  <th>Strandedness</th>
                  <th>MD5</th>
                  <th style={{ width: 44 }} />
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const fastq1Counts = new Map<string, number>();
                  return fastqRows.map((row, idx) => {
                    const baseKey = row.fastq_1 || `row_${idx}`;
                    const occ = fastq1Counts.get(baseKey) ?? 0;
                    fastq1Counts.set(baseKey, occ + 1);
                    const rowKey = `${baseKey}#${occ}`;
                    const md5_1 = row.md5_1 ?? fastqMd5s[row.fastq_1] ?? null;
                    const md5_2 = row.fastq_2
                      ? row.md5_2 ?? fastqMd5s[row.fastq_2] ?? null
                      : null;
                    return (
                      <tr key={rowKey} data-testid={`fastq-row-${row.sample_id}`}>
                        <td>
                          <input
                            className="input mono"
                            style={{ width: 120 }}
                            value={row.sample_id}
                            onChange={(e) =>
                              updateFastqRow(idx, {
                                sample_id: e.target.value,
                              })
                            }
                          />
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              row.read_type === 'PE' ? 'badge-info' : 'badge-neutral'
                            } mono`}
                          >
                            {row.read_type}
                          </span>
                        </td>
                        <td className="mono" title={row.fastq_1} style={{ fontSize: 11 }}>
                          {basenameOf(row.fastq_1)}
                        </td>
                        <td
                          className="mono"
                          title={row.fastq_2 || 'Single-end'}
                          style={{ fontSize: 11, color: row.fastq_2 ? undefined : 'var(--text-muted)' }}
                        >
                          {row.fastq_2 ? basenameOf(row.fastq_2) : '— (SE)'}
                        </td>
                        <td>
                          <input
                            className="input"
                            style={{ width: 96 }}
                            value={row.condition}
                            onChange={(e) =>
                              updateFastqRow(idx, {
                                condition: e.target.value,
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="input"
                            style={{ width: 64 }}
                            placeholder="—"
                            value={row.batch ?? ''}
                            onChange={(e) =>
                              updateFastqRow(idx, {
                                batch: e.target.value || null,
                              })
                            }
                          />
                        </td>
                        <td>
                          <select
                            className="select"
                            value={row.sex ?? 'Unknown'}
                            onChange={(e) =>
                              updateFastqRow(idx, {
                                sex: e.target.value as InferredSex,
                              })
                            }
                          >
                            <option value="Unknown">Unknown</option>
                            <option value="M">M</option>
                            <option value="F">F</option>
                          </select>
                        </td>
                        <td>
                          <select
                            className="select"
                            value={row.strandedness}
                            onChange={(e) =>
                              updateFastqRow(idx, {
                                strandedness: e.target.value as Strandedness,
                              })
                            }
                          >
                            <option value="auto">auto</option>
                            <option value="reverse">reverse</option>
                            <option value="forward">forward</option>
                            <option value="unstranded">unstranded</option>
                          </select>
                        </td>
                        <td
                          className="mono"
                          style={{ fontSize: 10.5 }}
                          title={
                            md5_1
                              ? `R1: ${md5_1}${md5_2 ? `\nR2: ${md5_2}` : ''}`
                              : 'Click Compute FASTQ MD5 Checksums'
                          }
                        >
                          {md5_1 ? (
                            <span className="badge badge-success mono">
                              {md5_1.slice(0, 8)}…
                            </span>
                          ) : (
                            <span className="badge badge-neutral">Pending</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            title={`Remove ${row.sample_id}`}
                            onClick={() => removeFastqRow(idx)}
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
