import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, FolderOpen, RefreshCw } from 'lucide-react';
import { SalmonMappingChart } from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from './ChartExportButtons';
import { ChartZoomFocusControls, FigureCanvasBadge } from './ChartZoomFocusControls';

export const UpstreamQcTab: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const pipelineRunSummary = useSeqAnalystStore((s) => s.pipelineRunSummary);
  const salmonMappingStats = useSeqAnalystStore((s) => s.salmonMappingStats);
  const salmonMappingOptions = useSeqAnalystStore((s) => s.salmonMappingOptions);
  const phase3ChartStyles = useSeqAnalystStore((s) => s.phase3ChartStyles);
  const multiqcReport = useSeqAnalystStore((s) => s.multiqcReport);
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);

  const updateSalmonMappingOptions = useSeqAnalystStore(
    (s) => s.updateSalmonMappingOptions
  );
  const loadMultiqcReport = useSeqAnalystStore((s) => s.loadMultiqcReport);
  const setErrorBanner = useSeqAnalystStore((s) => s.setErrorBanner);

  const [reportPath, setReportPath] = useState(
    pipelineRunSummary?.multiqc_report_path ??
      datasetSummary?.upstream_pipeline?.multiqc_report_path ??
      ''
  );
  const lastCandidateRef = useRef<string>('');
  const salmonRef = useRef<SVGSVGElement | null>(null);

  const effectiveStats =
    salmonMappingStats.length > 0
      ? salmonMappingStats
      : datasetSummary?.salmon_mapping_stats ??
        pipelineRunSummary?.mapping_stats ??
        [];

  useEffect(() => {
    const candidate =
      pipelineRunSummary?.multiqc_report_path ??
      datasetSummary?.upstream_pipeline?.multiqc_report_path ??
      '';
    if (candidate && candidate !== lastCandidateRef.current) {
      lastCandidateRef.current = candidate;
      setReportPath(candidate);
      if (!multiqcReport?.found || multiqcReport.path !== candidate) {
        void loadMultiqcReport(candidate);
      }
    }
  }, [
    pipelineRunSummary?.multiqc_report_path,
    datasetSummary?.upstream_pipeline?.multiqc_report_path,
    multiqcReport?.found,
    multiqcReport?.path,
    loadMultiqcReport,
  ]);

  const handleBrowseMultiqc = async () => {
    if (!window.seqanalyst?.openFileDialog) return;
    const files = await window.seqanalyst.openFileDialog({
      title: 'Select MultiQC HTML Report',
      filters: [{ name: 'HTML Report', extensions: ['html', 'htm'] }],
      multiSelect: false,
    });
    if (files?.[0]) {
      setReportPath(files[0]);
      await loadMultiqcReport(files[0]);
    }
  };

  const handleOpenExternal = async () => {
    const target = multiqcReport?.path || reportPath.trim();
    if (!target || !window.seqanalyst?.openPath) return;
    const res = await window.seqanalyst.openPath(target);
    if (!res.ok && res.error) {
      setErrorBanner(res.error);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Salmon Mapping Rate QC Chart */}
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
          <span>Salmon Mapping Rate &amp; Read Depth QC</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <select
              className="select"
              value={salmonMappingOptions.sort_by}
              onChange={(e) =>
                updateSalmonMappingOptions({
                  sort_by: e.target.value as 'sample' | 'percent_mapped',
                })
              }
            >
              <option value="sample">Sort: Sample ID</option>
              <option value="percent_mapped">Sort: % Mapped (Lowest First)</option>
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={salmonMappingOptions.show_read_counts}
                onChange={(e) =>
                  updateSalmonMappingOptions({ show_read_counts: e.target.checked })
                }
              />
              Read Counts
            </label>
            <ChartZoomFocusControls />
            <ChartExportButtons
              svgRef={salmonRef}
              filePrefix="salmon_mapping_qc"
              styleConfig={phase3ChartStyles.salmon_mapping_qc}
            />
          </div>
        </div>
        <div className="panel-body">
          <div
            className="figure-canvas-box"
            data-testid="upstream-salmon-mapping-canvas"
            data-zoom-mode={chartPreviewZoom}
          >
            <SalmonMappingChart
              ref={salmonRef}
              data={effectiveStats}
              options={salmonMappingOptions}
              style={phase3ChartStyles.salmon_mapping_qc}
            />
            <FigureCanvasBadge styleConfig={phase3ChartStyles.salmon_mapping_qc} />
          </div>
        </div>
      </div>

      {/* Embedded MultiQC HTML Viewer */}
      <div className="panel" data-testid="multiqc-viewer-panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <FileText size={13} />
            Embedded MultiQC HTML Report Viewer
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {multiqcReport?.found && multiqcReport.size_bytes !== undefined && (
              <span className="badge badge-success mono">
                Loaded ({Math.round((multiqcReport.size_bytes ?? 0) / 1024)} KB)
              </span>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handleBrowseMultiqc()}
            >
              <FolderOpen size={11} />
              Browse HTML...
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!reportPath.trim()}
              onClick={() => void loadMultiqcReport(reportPath.trim())}
            >
              <RefreshCw size={11} />
              Load / Refresh
            </button>
            {window.seqanalyst?.openPath && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={!reportPath.trim()}
                onClick={() => void handleOpenExternal()}
              >
                <ExternalLink size={11} />
                Open External
              </button>
            )}
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <input
            className="input mono"
            placeholder="Path to multiqc_report.html..."
            value={reportPath}
            onChange={(e) => setReportPath(e.target.value)}
          />
          {multiqcReport?.found && multiqcReport.html ? (
            <iframe
              title="MultiQC Report"
              sandbox="allow-scripts"
              srcDoc={multiqcReport.html}
              data-testid="multiqc-iframe"
              style={{
                width: '100%',
                height: 520,
                border: '1px solid var(--border-chrome)',
                background: '#ffffff',
              }}
            />
          ) : (
            <div style={{ padding: 12, color: 'var(--text-muted)' }}>
              {multiqcReport?.error
                ? `MultiQC load error: ${multiqcReport.error}`
                : 'Run the upstream pipeline or browse a local multiqc_report.html file to inspect FastQC, fastp, and Salmon QC metrics inline.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
