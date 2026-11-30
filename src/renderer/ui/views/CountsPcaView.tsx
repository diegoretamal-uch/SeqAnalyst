import React, { useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  DistanceMetric,
  LinkageMethod,
  NormMethod,
} from '@shared/types';
import { HeatmapChart, PCAChart } from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from '../components/ChartExportButtons';
import { ChartWorkspaceSplit } from '../components/ChartWorkspaceSplit';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';
import { InsightBanner } from '../components/InsightBanner';

export const CountsPcaView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const exploratoryParams = useSeqAnalystStore((s) => s.exploratoryParams);
  const exploratoryResult = useSeqAnalystStore((s) => s.exploratoryResult);
  const pcaOptions = useSeqAnalystStore((s) => s.pcaOptions);
  const heatmapOptions = useSeqAnalystStore((s) => s.heatmapOptions);
  const chartStyles = useSeqAnalystStore((s) => s.chartStyles);
  const staleFlags = useSeqAnalystStore((s) => s.staleFlags);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const updateExploratoryParams = useSeqAnalystStore(
    (s) => s.updateExploratoryParams
  );
  const updatePcaOptions = useSeqAnalystStore((s) => s.updatePcaOptions);
  const runExploratoryAnalysis = useSeqAnalystStore(
    (s) => s.runExploratoryAnalysis
  );

  const [tab, setTab] = useState<'pca' | 'distance'>('pca');
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const pcaSvgRef = useRef<SVGSVGElement | null>(null);
  const distSvgRef = useRef<SVGSVGElement | null>(null);

  if (!datasetSummary) {
    return (
      <div className="panel">
        <div className="panel-body">
          Load a count matrix or Demo Dataset first to inspect normalization, PCA,
          and sample clustering.
        </div>
      </div>
    );
  }

  if (datasetSummary.source_type === 'idep_deseq2' && !exploratoryResult) {
    return (
      <div className="panel">
        <div className="panel-body">
          External DE results (Entry Point C) do not include a raw count matrix for
          PCA/VST computation. Proceed to Differential Expression or GSEA Explorer.
        </div>
      </div>
    );
  }

  const pc1Pct = exploratoryResult?.variance_explained_ratio?.[0]
    ? (exploratoryResult.variance_explained_ratio[0] * 100).toFixed(1)
    : '—';
  const pc2Pct = exploratoryResult?.variance_explained_ratio?.[1]
    ? (exploratoryResult.variance_explained_ratio[1] * 100).toFixed(1)
    : '—';

  const sizeFactors = exploratoryResult
    ? Object.entries(exploratoryResult.size_factors)
    : [];

  const topControls = (
    <div className="panel">
      <div
        className="panel-body"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          padding: '6px 10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Norm:
            <select
              className="select"
              value={exploratoryParams.norm_method}
              onChange={(e) =>
                updateExploratoryParams({
                  norm_method: e.target.value as NormMethod,
                })
              }
            >
              <option value="vst">VST (Variance Stabilizing)</option>
              <option value="deseq2_log2">DESeq2 log₂(norm+1)</option>
              <option value="log2_cpm">log₂(CPM + 1)</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Min count:
            <input
              type="number"
              className="input mono"
              style={{ width: 58 }}
              value={exploratoryParams.min_count}
              onChange={(e) =>
                updateExploratoryParams({
                  min_count: Math.max(0, Number(e.target.value) || 0),
                })
              }
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Min samples:
            <input
              type="number"
              className="input mono"
              style={{ width: 50 }}
              value={exploratoryParams.min_samples}
              onChange={(e) =>
                updateExploratoryParams({
                  min_samples: Math.max(1, Number(e.target.value) || 1),
                })
              }
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Top variable:
            <input
              type="number"
              className="input mono"
              style={{ width: 68 }}
              step="100"
              value={exploratoryParams.n_top_variable_genes}
              onChange={(e) =>
                updateExploratoryParams({
                  n_top_variable_genes: Math.max(50, Number(e.target.value) || 500),
                })
              }
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Dist:
            <select
              className="select"
              value={exploratoryParams.cluster_distance}
              onChange={(e) =>
                updateExploratoryParams({
                  cluster_distance: e.target.value as DistanceMetric,
                })
              }
            >
              <option value="euclidean">euclidean</option>
              <option value="correlation">correlation</option>
              <option value="cityblock">cityblock</option>
              <option value="cosine">cosine</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Linkage:
            <select
              className="select"
              value={exploratoryParams.cluster_linkage}
              onChange={(e) =>
                updateExploratoryParams({
                  cluster_linkage: e.target.value as LinkageMethod,
                })
              }
            >
              <option value="average">average</option>
              <option value="ward">ward</option>
              <option value="complete">complete</option>
              <option value="single">single</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          className={`btn ${staleFlags.exploratory ? 'btn-primary' : ''}`}
          disabled={Boolean(busyTask)}
          onClick={() => void runExploratoryAnalysis()}
          data-testid="run-exploratory-btn"
        >
          <RefreshCw size={12} />
          {staleFlags.exploratory ? 'Recompute PCA & QC' : 'Recompute'}
        </button>
      </div>
    </div>
  );

  const focusControls = (
    <>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontWeight: 600 }}>Normalization</span>
        <select
          className="select"
          value={exploratoryParams.norm_method}
          onChange={(e) =>
            updateExploratoryParams({
              norm_method: e.target.value as NormMethod,
            })
          }
        >
          <option value="vst">VST (Variance Stabilizing)</option>
          <option value="deseq2_log2">DESeq2 log₂(norm+1)</option>
          <option value="log2_cpm">log₂(CPM + 1)</option>
        </select>
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 600 }}>Min count</span>
        <input
          type="number"
          className="input mono"
          style={{ width: 72 }}
          value={exploratoryParams.min_count}
          onChange={(e) =>
            updateExploratoryParams({
              min_count: Math.max(0, Number(e.target.value) || 0),
            })
          }
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 600 }}>Min samples</span>
        <input
          type="number"
          className="input mono"
          style={{ width: 72 }}
          value={exploratoryParams.min_samples}
          onChange={(e) =>
            updateExploratoryParams({
              min_samples: Math.max(1, Number(e.target.value) || 1),
            })
          }
        />
      </label>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 600 }}>Top variable</span>
        <input
          type="number"
          className="input mono"
          style={{ width: 72 }}
          step="100"
          value={exploratoryParams.n_top_variable_genes}
          onChange={(e) =>
            updateExploratoryParams({
              n_top_variable_genes: Math.max(50, Number(e.target.value) || 500),
            })
          }
        />
      </label>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontWeight: 600 }}>Cluster Distance</span>
        <select
          className="select"
          value={exploratoryParams.cluster_distance}
          onChange={(e) =>
            updateExploratoryParams({
              cluster_distance: e.target.value as DistanceMetric,
            })
          }
        >
          <option value="euclidean">euclidean</option>
          <option value="correlation">correlation</option>
          <option value="cityblock">cityblock</option>
          <option value="cosine">cosine</option>
        </select>
      </label>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontWeight: 600 }}>Linkage</span>
        <select
          className="select"
          value={exploratoryParams.cluster_linkage}
          onChange={(e) =>
            updateExploratoryParams({
              cluster_linkage: e.target.value as LinkageMethod,
            })
          }
        >
          <option value="average">average</option>
          <option value="ward">ward</option>
          <option value="complete">complete</option>
          <option value="single">single</option>
        </select>
      </label>

      <button
        type="button"
        className={`btn ${staleFlags.exploratory ? 'btn-primary' : ''}`}
        disabled={Boolean(busyTask)}
        onClick={() => void runExploratoryAnalysis()}
        data-testid="run-exploratory-btn"
        style={{ justifyContent: 'center' }}
      >
        <RefreshCw size={12} />
        {staleFlags.exploratory ? 'Recompute PCA & QC' : 'Recompute'}
      </button>
    </>
  );

  const chartPanel = (
    <div className="panel split-workspace-chart-panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'pca' ? 'btn-primary' : ''}`}
            onClick={() => setTab('pca')}
          >
            PCA + Scree &amp; ANOVA
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'distance' ? 'btn-primary' : ''}`}
            onClick={() => setTab('distance')}
          >
            Sample Distance Heatmap
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {tab === 'pca' ? (
            <>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                X:
                <select
                  className="select"
                  value={pcaOptions.pc_x}
                  onChange={(e) =>
                    updatePcaOptions({ pc_x: Number(e.target.value) })
                  }
                >
                  {[1, 2, 3, 4, 5].map((pc) => (
                    <option key={pc} value={pc}>
                      PC{pc}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                Y:
                <select
                  className="select"
                  value={pcaOptions.pc_y}
                  onChange={(e) =>
                    updatePcaOptions({ pc_y: Number(e.target.value) })
                  }
                >
                  {[1, 2, 3, 4, 5].map((pc) => (
                    <option key={pc} value={pc}>
                      PC{pc}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                Shape:
                <select
                  className="select"
                  value={pcaOptions.shape_by}
                  onChange={(e) =>
                    updatePcaOptions({
                      shape_by: e.target.value as 'none' | 'batch' | 'sex',
                    })
                  }
                >
                  <option value="batch">Batch</option>
                  <option value="sex">Sex</option>
                  <option value="none">None</option>
                </select>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <input
                  type="checkbox"
                  checked={pcaOptions.show_ellipses}
                  onChange={(e) =>
                    updatePcaOptions({ show_ellipses: e.target.checked })
                  }
                />
                95% Ellipses
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <input
                  type="checkbox"
                  checked={pcaOptions.show_labels}
                  onChange={(e) =>
                    updatePcaOptions({ show_labels: e.target.checked })
                  }
                />
                Labels
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <input
                  type="checkbox"
                  checked={pcaOptions.show_scree}
                  onChange={(e) =>
                    updatePcaOptions({ show_scree: e.target.checked })
                  }
                />
                Scree
              </label>
              <ChartZoomFocusControls showFocusToggle />
              <ChartExportButtons
                svgRef={pcaSvgRef}
                filePrefix="pca_plot"
                styleConfig={chartStyles.pca}
              />
            </>
          ) : (
            <>
              <ChartZoomFocusControls showFocusToggle />
              <ChartExportButtons
                svgRef={distSvgRef}
                filePrefix="sample_distance_heatmap"
                styleConfig={chartStyles.heatmap}
              />
            </>
          )}
        </div>
      </div>

      <div className="panel-body">
        <div
          className="figure-canvas-box"
          data-testid="pca-figure-canvas"
          data-zoom-mode={chartPreviewZoom}
        >
          {tab === 'pca' ? (
            <PCAChart
              ref={pcaSvgRef}
              data={exploratoryResult}
              options={pcaOptions}
              style={chartStyles.pca}
            />
          ) : (
            <HeatmapChart
              ref={distSvgRef}
              data={null}
              exploratoryData={exploratoryResult}
              options={{ ...heatmapOptions, mode: 'sample_distance' }}
              style={chartStyles.heatmap}
            />
          )}
          <FigureCanvasBadge
            styleConfig={tab === 'pca' ? chartStyles.pca : chartStyles.heatmap}
          />
        </div>
      </div>
    </div>
  );

  const tablePanel = exploratoryResult ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Compact 2x2 Summary KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(120px, 1fr))',
          gap: 6,
        }}
      >
        <div className="panel">
          <div className="panel-body" style={{ padding: '6px 8px' }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Genes Passing Filter
            </div>
            <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
              {exploratoryResult.n_genes_after_filter.toLocaleString()} /{' '}
              {exploratoryResult.n_genes_before_filter.toLocaleString()}
            </div>
          </div>
        </div>
        <div className="panel">
          <div className="panel-body" style={{ padding: '6px 8px' }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              PC1 / PC2 Variance
            </div>
            <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
              {pc1Pct}% / {pc2Pct}%
            </div>
          </div>
        </div>
        <div className="panel">
          <div className="panel-body" style={{ padding: '6px 8px' }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Normalization
            </div>
            <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
              {exploratoryResult.norm_method.toUpperCase()}
            </div>
          </div>
        </div>
        <div className="panel">
          <div className="panel-body" style={{ padding: '6px 8px' }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Active Samples
            </div>
            <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
              {exploratoryResult.pca_points.length}
            </div>
          </div>
        </div>
      </div>

      {/* Factor-PC ANOVA */}
      <div className="panel">
        <div className="panel-header">
          <span>Factor vs. PC ANOVA (Variance Attribution)</span>
        </div>
        <div style={{ maxHeight: 210, overflowY: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Factor</th>
                <th>PC</th>
                <th style={{ textAlign: 'right' }}>F-stat</th>
                <th style={{ textAlign: 'right' }}>R²</th>
                <th style={{ textAlign: 'right' }}>P-value</th>
              </tr>
            </thead>
            <tbody>
              {exploratoryResult.factor_anova.map((row, idx) => (
                <tr key={`${row.factor}-${row.pc}-${idx}`}>
                  <td style={{ fontWeight: 600 }}>{row.factor}</td>
                  <td className="mono">{row.pc}</td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {row.f_stat.toFixed(2)}
                  </td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {(row.r_squared * 100).toFixed(1)}%
                  </td>
                  <td
                    className="mono"
                    style={{
                      textAlign: 'right',
                      fontWeight: row.p_value < 0.05 ? 700 : 400,
                    }}
                  >
                    {row.p_value < 0.001
                      ? row.p_value.toExponential(2)
                      : row.p_value.toFixed(4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Size Factors */}
      <div className="panel">
        <div className="panel-header">
          <span>DESeq2 Median-of-Ratios Size Factors</span>
        </div>
        <div style={{ maxHeight: 200, overflowY: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Sample ID</th>
                <th style={{ textAlign: 'right' }}>Size Factor</th>
              </tr>
            </thead>
            <tbody>
              {sizeFactors.map(([sampleId, sf]) => (
                <tr key={sampleId}>
                  <td className="mono">{sampleId}</td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {sf.toFixed(4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  ) : (
    <div className="panel">
      <div className="panel-body" style={{ color: 'var(--text-muted)' }}>
        Run PCA &amp; QC to inspect variance attribution and size factors.
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {exploratoryResult && <InsightBanner cards={exploratoryResult.insight_cards} />}
      <ChartWorkspaceSplit
        topControls={topControls}
        focusControls={focusControls}
        focusControlsTitle="PCA & QC Controls"
        chartPanel={chartPanel}
        tablePanel={tablePanel}
        tableDrawerTitle={`PCA Summary, Factor ANOVA & Size Factors (${sizeFactors.length} samples)`}
        defaultSplitPct={60}
      />
    </div>
  );
};
