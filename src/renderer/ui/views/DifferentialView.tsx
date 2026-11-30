import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Play, RefreshCw, ShieldAlert, X } from 'lucide-react';
import {
  DeseqEngine,
  DeseqGeneRow,
  DistanceMetric,
  ExpressionUnit,
  HeatmapRankingMethod,
  LinkageMethod,
  LooFragileGeneRow,
  VolcanoLabelMode,
} from '@shared/types';
import {
  BeeswarmChart,
  HeatmapChart,
  MAPlotChart,
  VolcanoChart,
} from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from '../components/ChartExportButtons';
import { ChartWorkspaceSplit } from '../components/ChartWorkspaceSplit';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';
import { InsightBanner } from '../components/InsightBanner';
import { VirtualizedDeseqTable } from '../components/VirtualizedDeseqTable';

export const DifferentialView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const deseqParams = useSeqAnalystStore((s) => s.deseqParams);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const degHeatmapResult = useSeqAnalystStore((s) => s.degHeatmapResult);
  const exploratoryResult = useSeqAnalystStore((s) => s.exploratoryResult);
  const activeDeChartTab = useSeqAnalystStore((s) => s.activeDeChartTab);
  const selectedGenes = useSeqAnalystStore((s) => s.selectedGenes);
  const beeswarmDrawerOpen = useSeqAnalystStore((s) => s.beeswarmDrawerOpen);
  const beeswarmExpression = useSeqAnalystStore((s) => s.beeswarmExpression);
  const volcanoOptions = useSeqAnalystStore((s) => s.volcanoOptions);
  const maOptions = useSeqAnalystStore((s) => s.maOptions);
  const heatmapOptions = useSeqAnalystStore((s) => s.heatmapOptions);
  const beeswarmOptions = useSeqAnalystStore((s) => s.beeswarmOptions);
  const chartStyles = useSeqAnalystStore((s) => s.chartStyles);
  const staleFlags = useSeqAnalystStore((s) => s.staleFlags);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);
  const deseqDiagnostics = useSeqAnalystStore((s) => s.deseqDiagnostics);
  const rBridgeStatus = useSeqAnalystStore((s) => s.rBridgeStatus);
  const mechanismsActivity = useSeqAnalystStore((s) => s.mechanismsActivity);
  const activeTfRegulonHighlight = useSeqAnalystStore(
    (s) => s.activeTfRegulonHighlight
  );
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const chartFocusMode = useSeqAnalystStore((s) => s.chartFocusMode);

  const setActiveDeChartTab = useSeqAnalystStore((s) => s.setActiveDeChartTab);
  const setBeeswarmDrawerOpen = useSeqAnalystStore(
    (s) => s.setBeeswarmDrawerOpen
  );
  const updateDeseqParams = useSeqAnalystStore((s) => s.updateDeseqParams);
  const updateVolcanoOptions = useSeqAnalystStore((s) => s.updateVolcanoOptions);
  const updateMaOptions = useSeqAnalystStore((s) => s.updateMaOptions);
  const updateHeatmapOptions = useSeqAnalystStore((s) => s.updateHeatmapOptions);
  const updateBeeswarmOptions = useSeqAnalystStore(
    (s) => s.updateBeeswarmOptions
  );
  const runDeseqAnalysis = useSeqAnalystStore((s) => s.runDeseqAnalysis);
  const refreshRBridgeStatus = useSeqAnalystStore(
    (s) => s.refreshRBridgeStatus
  );
  const runDegHeatmap = useSeqAnalystStore((s) => s.runDegHeatmap);

  useEffect(() => {
    if (rBridgeStatus === null) {
      void refreshRBridgeStatus();
    }
  }, [rBridgeStatus, refreshRBridgeStatus]);
  const runDeseqDiagnostics = useSeqAnalystStore((s) => s.runDeseqDiagnostics);
  const runMechanismsActivity = useSeqAnalystStore(
    (s) => s.runMechanismsActivity
  );
  const highlightTfRegulonOnVolcano = useSeqAnalystStore(
    (s) => s.highlightTfRegulonOnVolcano
  );
  const selectGeneForBeeswarm = useSeqAnalystStore(
    (s) => s.selectGeneForBeeswarm
  );
  const fetchBeeswarmExpression = useSeqAnalystStore(
    (s) => s.fetchBeeswarmExpression
  );

  const fragileGeneMap = useMemo(() => {
    const map: Record<string, LooFragileGeneRow> = {};
    if (!deseqDiagnostics?.fragile_degs) return map;
    for (const row of deseqDiagnostics.fragile_degs) {
      if (row.is_fragile) {
        map[row.gene_id] = row;
        map[row.symbol] = row;
      }
    }
    return map;
  }, [deseqDiagnostics]);

  const [multiGeneInput, setMultiGeneInput] = useState('');
  const volcanoRef = useRef<SVGSVGElement | null>(null);
  const maRef = useRef<SVGSVGElement | null>(null);
  const heatmapRef = useRef<SVGSVGElement | null>(null);
  const beeswarmRef = useRef<SVGSVGElement | null>(null);

  if (!datasetSummary) {
    return (
      <div className="panel">
        <div className="panel-body">
          Load a dataset first to explore differential expression.
        </div>
      </div>
    );
  }

  const handleRowOrPointGeneClick = (rowOrSymbol: DeseqGeneRow | string) => {
    const symbol = typeof rowOrSymbol === 'string' ? rowOrSymbol : rowOrSymbol.symbol;
    setMultiGeneInput(symbol);
    void selectGeneForBeeswarm(symbol, true);
  };

  const handleFetchMultiGenes = () => {
    const list = multiGeneInput
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length === 0) return;
    updateBeeswarmOptions({ genes: list });
    void fetchBeeswarmExpression(list);
  };

  const activeChartRef =
    activeDeChartTab === 'volcano'
      ? volcanoRef
      : activeDeChartTab === 'ma'
      ? maRef
      : heatmapRef;

  const activeChartStyle =
    activeDeChartTab === 'volcano'
      ? chartStyles.volcano
      : activeDeChartTab === 'ma'
      ? chartStyles.ma
      : chartStyles.heatmap;

  const handleToggleTfRegulonMode = async (enabled: boolean) => {
    if (!enabled) {
      highlightTfRegulonOnVolcano(null, false);
      return;
    }
    let mech = mechanismsActivity;
    if (!mech && deseqResult) {
      await runMechanismsActivity();
      mech = useSeqAnalystStore.getState().mechanismsActivity;
    }
    const firstTf =
      activeTfRegulonHighlight ?? mech?.tf_activities?.[0]?.tf_name ?? null;
    if (firstTf) {
      highlightTfRegulonOnVolcano(firstTf, false);
    } else {
      updateVolcanoOptions({ label_mode: 'tf_regulon' });
    }
  };

  const deInsights = [
    ...(deseqResult?.insight_cards ?? []),
    ...(deseqDiagnostics?.insight_cards ?? []),
  ];

  const topControls = (
    <div className="panel">
      <div
        className="panel-body"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          padding: '6px 10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span>FDR ≤</span>
            <input
              type="range"
              min="0.001"
              max="0.25"
              step="0.005"
              value={deseqParams.alpha}
              onChange={(e) =>
                updateDeseqParams({ alpha: Number(e.target.value) })
              }
              data-testid="fdr-threshold-slider"
            />
            <input
              type="number"
              step="0.01"
              min="0.0001"
              max="0.5"
              className="input mono"
              style={{ width: 64 }}
              value={deseqParams.alpha}
              onChange={(e) =>
                updateDeseqParams({
                  alpha: Math.max(1e-6, Number(e.target.value) || 0.05),
                })
              }
            />
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span>|log₂FC| ≥</span>
            <input
              type="range"
              min="0"
              max="4"
              step="0.25"
              value={deseqParams.display_lfc_cutoff}
              onChange={(e) =>
                updateDeseqParams({
                  display_lfc_cutoff: Number(e.target.value),
                })
              }
              data-testid="lfc-threshold-slider"
            />
            <input
              type="number"
              step="0.25"
              min="0"
              className="input mono"
              style={{ width: 58 }}
              value={deseqParams.display_lfc_cutoff}
              onChange={(e) =>
                updateDeseqParams({
                  display_lfc_cutoff: Math.max(0, Number(e.target.value) || 0),
                })
              }
            />
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input
              type="checkbox"
              checked={volcanoOptions.use_shrunk_lfc}
              onChange={(e) => {
                updateVolcanoOptions({ use_shrunk_lfc: e.target.checked });
                updateMaOptions({ use_shrunk_lfc: e.target.checked });
              }}
            />
            Shrunken LFC
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {deseqResult && (
            <div style={{ display: 'inline-flex', gap: 4 }} data-testid="deg-count-badges">
              <span className="badge badge-alert">
                Up: {deseqResult.n_up.toLocaleString()}
              </span>
              <span className="badge badge-info">
                Down: {deseqResult.n_down.toLocaleString()}
              </span>
              <span className="badge badge-neutral">
                NS: {deseqResult.n_ns.toLocaleString()}
              </span>
            </div>
          )}
          <select
            className="select"
            value={deseqParams.engine ?? 'pydeseq2'}
            onChange={(e) =>
              updateDeseqParams({ engine: e.target.value as DeseqEngine })
            }
            data-testid="de-engine-select"
            title={
              rBridgeStatus?.available
                ? 'Select statistical DE backend'
                : rBridgeStatus?.message ||
                  'Bioconductor R unavailable: install local R or pull seqanalyst-pipeline Docker.'
            }
          >
            <option value="pydeseq2">PyDESeq2 (Offline)</option>
            <option
              value="bioconductor_r"
              disabled={
                rBridgeStatus?.available !== true ||
                datasetSummary.source_type === 'idep_deseq2'
              }
            >
              Bioconductor DESeq2 (R / Container)
            </option>
          </select>
          <button
            type="button"
            className={`btn ${staleFlags.deseq ? 'btn-primary' : ''}`}
            disabled={Boolean(busyTask)}
            onClick={() => void runDeseqAnalysis()}
          >
            <Play size={12} />
            {(deseqParams.engine ?? 'pydeseq2') === 'bioconductor_r'
              ? deseqResult
                ? 'Re-run R DESeq2'
                : 'Run R DESeq2'
              : deseqResult
              ? 'Re-run PyDESeq2'
              : 'Run PyDESeq2'}
          </button>
        </div>
      </div>
    </div>
  );

  const focusControls = (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 600 }}>FDR ≤</span>
          <input
            type="number"
            step="0.01"
            min="0.0001"
            max="0.5"
            className="input mono"
            style={{ width: 68 }}
            value={deseqParams.alpha}
            onChange={(e) =>
              updateDeseqParams({
                alpha: Math.max(1e-6, Number(e.target.value) || 0.05),
              })
            }
          />
        </div>
        <input
          type="range"
          min="0.001"
          max="0.25"
          step="0.005"
          value={deseqParams.alpha}
          onChange={(e) => updateDeseqParams({ alpha: Number(e.target.value) })}
          data-testid="fdr-threshold-slider"
          style={{ width: '100%' }}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 600 }}>|log₂FC| ≥</span>
          <input
            type="number"
            step="0.25"
            min="0"
            className="input mono"
            style={{ width: 68 }}
            value={deseqParams.display_lfc_cutoff}
            onChange={(e) =>
              updateDeseqParams({
                display_lfc_cutoff: Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </div>
        <input
          type="range"
          min="0"
          max="4"
          step="0.25"
          value={deseqParams.display_lfc_cutoff}
          onChange={(e) =>
            updateDeseqParams({
              display_lfc_cutoff: Number(e.target.value),
            })
          }
          data-testid="lfc-threshold-slider"
          style={{ width: '100%' }}
        />
      </div>

      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <input
          type="checkbox"
          checked={volcanoOptions.use_shrunk_lfc}
          onChange={(e) => {
            updateVolcanoOptions({ use_shrunk_lfc: e.target.checked });
            updateMaOptions({ use_shrunk_lfc: e.target.checked });
          }}
        />
        Shrunken LFC
      </label>

      {deseqResult && (
        <div
          style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}
          data-testid="deg-count-badges"
        >
          <span className="badge badge-alert">
            Up: {deseqResult.n_up.toLocaleString()}
          </span>
          <span className="badge badge-info">
            Down: {deseqResult.n_down.toLocaleString()}
          </span>
          <span className="badge badge-neutral">
            NS: {deseqResult.n_ns.toLocaleString()}
          </span>
        </div>
      )}

      <select
        className="select"
        value={deseqParams.engine ?? 'pydeseq2'}
        onChange={(e) =>
          updateDeseqParams({ engine: e.target.value as DeseqEngine })
        }
        title={
          rBridgeStatus?.available
            ? 'Select statistical DE backend'
            : rBridgeStatus?.message ||
              'Bioconductor R unavailable: install local R or pull seqanalyst-pipeline Docker.'
        }
      >
        <option value="pydeseq2">PyDESeq2 (Offline)</option>
        <option
          value="bioconductor_r"
          disabled={
            rBridgeStatus?.available !== true ||
            datasetSummary.source_type === 'idep_deseq2'
          }
        >
          Bioconductor DESeq2 (R / Container)
        </option>
      </select>

      <button
        type="button"
        className={`btn ${staleFlags.deseq ? 'btn-primary' : ''}`}
        disabled={Boolean(busyTask)}
        onClick={() => void runDeseqAnalysis()}
        style={{ justifyContent: 'center' }}
      >
        <Play size={12} />
        {(deseqParams.engine ?? 'pydeseq2') === 'bioconductor_r'
          ? deseqResult
            ? 'Re-run R DESeq2'
            : 'Run R DESeq2'
          : deseqResult
          ? 'Re-run PyDESeq2'
          : 'Run PyDESeq2'}
      </button>

      <div
        style={{
          borderTop: '1px solid var(--border-subtle)',
          paddingTop: 8,
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
          <ShieldAlert size={12} />
          <span>LOO Fragility</span>
        </div>
        <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
          {deseqDiagnostics
            ? `${deseqDiagnostics.n_fragile_degs} fragile / ${deseqDiagnostics.n_genes_evaluated_loo} checked`
            : 'Not computed yet'}
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={Boolean(busyTask)}
          onClick={() => void runDeseqDiagnostics()}
          data-testid="run-loo-diagnostics-btn"
          style={{ justifyContent: 'center' }}
        >
          {deseqDiagnostics ? 'Refresh LOO Fragility' : 'Run LOO Fragility'}
        </button>
      </div>
    </>
  );

  const chartPanel = (
    <div className="panel split-workspace-chart-panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className={`btn btn-sm ${
              activeDeChartTab === 'volcano' ? 'btn-primary' : ''
            }`}
            onClick={() => setActiveDeChartTab('volcano')}
            data-testid="tab-volcano"
          >
            Volcano Plot
          </button>
          <button
            type="button"
            className={`btn btn-sm ${
              activeDeChartTab === 'ma' ? 'btn-primary' : ''
            }`}
            onClick={() => setActiveDeChartTab('ma')}
            data-testid="tab-ma"
          >
            MA-Plot
          </button>
          <button
            type="button"
            className={`btn btn-sm ${
              activeDeChartTab === 'heatmap' ? 'btn-primary' : ''
            }`}
            onClick={() => {
              setActiveDeChartTab('heatmap');
              if (!degHeatmapResult || staleFlags.heatmap) {
                void runDegHeatmap();
              }
            }}
            data-testid="tab-deg-heatmap"
          >
            Clustered DEG Heatmap
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {activeDeChartTab === 'volcano' && (
            <>
              <select
                className="select"
                value={volcanoOptions.label_mode}
                onChange={(e) =>
                  updateVolcanoOptions({
                    label_mode: e.target.value as VolcanoLabelMode,
                  })
                }
              >
                <option value="top_n_pi">Top N (π-score)</option>
                <option value="top_n_padj">Top N (FDR)</option>
                <option value="top_n_lfc">Top N (|log₂FC|)</option>
                <option value="significant">Significant</option>
                <option value="tf_regulon">TF Regulon Targets</option>
                <option value="custom">Custom</option>
              </select>
              <button
                type="button"
                className={`btn btn-sm ${
                  volcanoOptions.label_mode === 'tf_regulon' ? 'btn-primary' : ''
                }`}
                disabled={!deseqResult || Boolean(busyTask)}
                onClick={() =>
                  void handleToggleTfRegulonMode(
                    volcanoOptions.label_mode !== 'tf_regulon'
                  )
                }
                data-testid="volcano-tf-regulon-toggle"
                title="Overlay Transcription Factor regulon targets directly onto Volcano"
              >
                <Crosshair size={11} />
                Highlight TF Regulon Targets
              </button>
              {volcanoOptions.label_mode === 'tf_regulon' &&
                mechanismsActivity &&
                mechanismsActivity.tf_activities.length > 0 && (
                  <select
                    className="select"
                    value={
                      activeTfRegulonHighlight ??
                      mechanismsActivity.tf_activities[0].tf_name
                    }
                    onChange={(e) =>
                      highlightTfRegulonOnVolcano(e.target.value, false)
                    }
                    data-testid="volcano-tf-selector"
                  >
                    {mechanismsActivity.tf_activities.map((tf) => (
                      <option key={tf.tf_name} value={tf.tf_name}>
                        {tf.tf_name} ({tf.score >= 0 ? '+' : ''}
                        {tf.score.toFixed(2)}, {tf.n_targets} targets)
                      </option>
                    ))}
                  </select>
                )}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                Labels:
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 46 }}
                  min={0}
                  max={40}
                  value={volcanoOptions.top_n_labels}
                  onChange={(e) =>
                    updateVolcanoOptions({
                      top_n_labels: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </label>
            </>
          )}

          {activeDeChartTab === 'heatmap' && (
            <>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                Top N:
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 50 }}
                  min={5}
                  max={200}
                  value={heatmapOptions.top_n}
                  onChange={(e) =>
                    updateHeatmapOptions({
                      top_n: Math.max(5, Number(e.target.value) || 40),
                    })
                  }
                />
              </label>
              <select
                className="select"
                value={heatmapOptions.rank_by}
                onChange={(e) =>
                  updateHeatmapOptions({
                    rank_by: e.target.value as HeatmapRankingMethod,
                  })
                }
              >
                <option value="padj">Rank by padj</option>
                <option value="abs_lfc">Rank by |log₂FC|</option>
                <option value="pi_score">Rank by π-score</option>
              </select>
              <select
                className="select"
                value={heatmapOptions.distance}
                onChange={(e) =>
                  updateHeatmapOptions({
                    distance: e.target.value as DistanceMetric,
                  })
                }
              >
                <option value="euclidean">euclidean</option>
                <option value="correlation">correlation</option>
                <option value="cityblock">cityblock</option>
                <option value="cosine">cosine</option>
              </select>
              <select
                className="select"
                value={heatmapOptions.linkage}
                onChange={(e) =>
                  updateHeatmapOptions({
                    linkage: e.target.value as LinkageMethod,
                  })
                }
              >
                <option value="average">average</option>
                <option value="ward">ward</option>
                <option value="complete">complete</option>
                <option value="single">single</option>
              </select>
              <button
                type="button"
                className="btn btn-sm"
                disabled={Boolean(busyTask)}
                onClick={() => void runDegHeatmap()}
              >
                <RefreshCw size={11} />
                Cluster
              </button>
            </>
          )}

          <ChartZoomFocusControls showFocusToggle />
          <ChartExportButtons
            svgRef={activeChartRef}
            filePrefix={`deseq_${activeDeChartTab}`}
            styleConfig={activeChartStyle}
          />
        </div>
      </div>

      <div className="panel-body">
        <div
          className="figure-canvas-box"
          data-testid="de-figure-canvas"
          data-zoom-mode={chartPreviewZoom}
        >
          {activeDeChartTab === 'volcano' && (
            <VolcanoChart
              ref={volcanoRef}
              data={deseqResult}
              options={volcanoOptions}
              style={chartStyles.volcano}
              onGeneClick={(row) => handleRowOrPointGeneClick(row)}
            />
          )}
          {activeDeChartTab === 'ma' && (
            <MAPlotChart
              ref={maRef}
              data={deseqResult}
              options={maOptions}
              style={chartStyles.ma}
              onGeneClick={(row) => handleRowOrPointGeneClick(row)}
            />
          )}
          {activeDeChartTab === 'heatmap' && (
            <HeatmapChart
              ref={heatmapRef}
              data={degHeatmapResult}
              exploratoryData={exploratoryResult}
              options={{ ...heatmapOptions, mode: 'deg' }}
              style={chartStyles.heatmap}
              onGeneClick={(symbol) => handleRowOrPointGeneClick(symbol)}
            />
          )}
          <FigureCanvasBadge styleConfig={activeChartStyle} />
        </div>
      </div>
    </div>
  );

  const tablePanel = deseqResult ? (
    <>
      {!chartFocusMode && (
        <div
          className="panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '5px 8px',
            gap: 6,
            flexWrap: 'wrap',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldAlert size={13} />
            <span style={{ fontWeight: 600 }}>LOO Fragility:</span>
            {deseqDiagnostics ? (
              <span className="mono" style={{ fontSize: 11 }}>
                {deseqDiagnostics.n_fragile_degs} fragile /{' '}
                {deseqDiagnostics.n_genes_evaluated_loo} checked
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                Not computed yet
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={Boolean(busyTask)}
            onClick={() => void runDeseqDiagnostics()}
            data-testid="run-loo-diagnostics-btn"
          >
            {deseqDiagnostics ? 'Refresh LOO' : 'Run LOO Check'}
          </button>
        </div>
      )}
      <VirtualizedDeseqTable
        rows={deseqResult.rows}
        selectedGene={selectedGenes[0] ?? null}
        onSelectGene={(row) => handleRowOrPointGeneClick(row)}
        heightPx={260}
        fillHeight={!chartFocusMode}
        fragileGeneMap={fragileGeneMap}
      />
    </>
  ) : (
    <div className="panel">
      <div className="panel-body" style={{ color: 'var(--text-muted)' }}>
        Run PyDESeq2 to populate the differential expression table.
      </div>
    </div>
  );

  const beeswarmDrawer = beeswarmDrawerOpen ? (
    <div
      className="panel"
      data-testid="beeswarm-drawer"
      style={{
        width: 390,
        minWidth: 360,
        position: 'sticky',
        top: 0,
        alignSelf: 'flex-start',
      }}
    >
      <div className="panel-header">
        <span>
          Gene Expression Beeswarm{' '}
          {selectedGenes.length > 0 && `(${selectedGenes.join(', ')})`}
        </span>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setBeeswarmDrawerOpen(false)}
          title="Close Beeswarm Drawer"
        >
          <X size={12} />
        </button>
      </div>
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', gap: 4 }}>
          <input
            className="input mono"
            style={{ flex: 1 }}
            placeholder="Gene(s): e.g. GAPDH, RPLP0"
            value={multiGeneInput}
            onChange={(e) => setMultiGeneInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleFetchMultiGenes();
            }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleFetchMultiGenes}
          >
            Plot
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <select
            className="select"
            value={beeswarmOptions.unit}
            onChange={(e) => {
              const unit = e.target.value as ExpressionUnit;
              updateBeeswarmOptions({ unit });
              const genes =
                beeswarmOptions.genes.length > 0
                  ? beeswarmOptions.genes
                  : selectedGenes;
              if (genes.length > 0) {
                setTimeout(() => void fetchBeeswarmExpression(genes), 0);
              }
            }}
          >
            <option value="vst">VST</option>
            <option value="normalized_counts">Normalized Counts</option>
            <option value="log2_norm">log₂(norm + 1)</option>
            <option value="tpm">TPM</option>
          </select>

          <select
            className="select"
            value={beeswarmOptions.backdrop}
            onChange={(e) =>
              updateBeeswarmOptions({
                backdrop: e.target.value as 'bar' | 'violin' | 'none',
              })
            }
          >
            <option value="bar">Translucent Bars</option>
            <option value="violin">Violin</option>
            <option value="none">Points Only</option>
          </select>

          <select
            className="select"
            value={beeswarmOptions.error_bar}
            onChange={(e) =>
              updateBeeswarmOptions({
                error_bar: e.target.value as 'sem' | 'sd' | 'none',
              })
            }
          >
            <option value="sem">Mean ± SEM</option>
            <option value="sd">Mean ± SD</option>
            <option value="none">No Error Bar</option>
          </select>
        </div>

        <div className="figure-canvas-box" data-zoom-mode={chartPreviewZoom}>
          <BeeswarmChart
            ref={beeswarmRef}
            data={beeswarmExpression}
            options={beeswarmOptions}
            style={chartStyles.beeswarm}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <ChartExportButtons
            svgRef={beeswarmRef}
            filePrefix={`beeswarm_${selectedGenes.join('_') || 'gene'}`}
            styleConfig={chartStyles.beeswarm}
          />
        </div>
      </div>
    </div>
  ) : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {deseqResult && <InsightBanner cards={deInsights} />}
      <ChartWorkspaceSplit
        topControls={topControls}
        focusControls={focusControls}
        focusControlsTitle="DE Plot Controls"
        chartPanel={chartPanel}
        tablePanel={tablePanel}
        tableDrawerTitle={`DE Results Table (${
          deseqResult ? deseqResult.rows.length.toLocaleString() : 0
        } genes)`}
        defaultSplitPct={58}
        sideDrawer={beeswarmDrawer}
      />
    </div>
  );
};
