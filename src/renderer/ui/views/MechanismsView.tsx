import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Crosshair, FolderOpen, Play } from 'lucide-react';
import {
  CellTypeHeatmapChart,
  CoexpressionHeatmapChart,
  SignalingActivityChart,
  TfLollipopChart,
} from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from '../components/ChartExportButtons';
import { ChartWorkspaceSplit } from '../components/ChartWorkspaceSplit';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';
import { InsightBanner } from '../components/InsightBanner';

export const MechanismsView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const mechanismsActivity = useSeqAnalystStore((s) => s.mechanismsActivity);
  const cellTypeResult = useSeqAnalystStore((s) => s.cellTypeResult);
  const coexpressionResult = useSeqAnalystStore((s) => s.coexpressionResult);
  const activeMechanismsTab = useSeqAnalystStore((s) => s.activeMechanismsTab);
  const setActiveMechanismsTab = useSeqAnalystStore(
    (s) => s.setActiveMechanismsTab
  );
  const activeTfRegulonHighlight = useSeqAnalystStore(
    (s) => s.activeTfRegulonHighlight
  );
  const tfLollipopOptions = useSeqAnalystStore((s) => s.tfLollipopOptions);
  const phase2ChartStyles = useSeqAnalystStore((s) => s.phase2ChartStyles);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const runMechanismsActivity = useSeqAnalystStore(
    (s) => s.runMechanismsActivity
  );
  const runCellTypeAnalysis = useSeqAnalystStore((s) => s.runCellTypeAnalysis);
  const runCoexpressionAnalysis = useSeqAnalystStore(
    (s) => s.runCoexpressionAnalysis
  );
  const highlightTfRegulonOnVolcano = useSeqAnalystStore(
    (s) => s.highlightTfRegulonOnVolcano
  );
  const selectGeneForBeeswarm = useSeqAnalystStore(
    (s) => s.selectGeneForBeeswarm
  );
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);

  const [selectedTf, setSelectedTf] = useState<string | null>(null);
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const [signalingMode, setSignalingMode] = useState<'bar' | 'heatmap'>('bar');
  const [cellTypeMethod, setCellTypeMethod] = useState<'zscore' | 'ssgsea' | 'nnls'>(
    'zscore'
  );
  const [cellTypeView, setCellTypeView] = useState<'heatmap' | 'shifts'>('heatmap');
  const [customSigPath, setCustomSigPath] = useState('');
  const [softPower, setSoftPower] = useState(6);

  const tfRef = useRef<SVGSVGElement | null>(null);
  const sigRef = useRef<SVGSVGElement | null>(null);
  const cellRef = useRef<SVGSVGElement | null>(null);
  const coexpRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (deseqResult && !mechanismsActivity && !busyTask) {
      void runMechanismsActivity();
    }
  }, [deseqResult, mechanismsActivity, busyTask, runMechanismsActivity]);

  if (!datasetSummary) {
    return (
      <div className="panel">
        <div className="panel-body">
          Load a dataset and run PyDESeq2 first to compute Upstream TF Activity,
          14-Pathway Signaling, Cell-Type Composition, and Co-Expression Modules.
        </div>
      </div>
    );
  }

  const activeTfName =
    selectedTf ??
    activeTfRegulonHighlight ??
    mechanismsActivity?.tf_activities?.[0]?.tf_name ??
    null;
  const activeTfRow = mechanismsActivity?.tf_activities.find(
    (t) => t.tf_name === activeTfName
  );

  const handleBrowseCustomSignature = async () => {
    if (!window.seqanalyst) return;
    const files = await window.seqanalyst.openFileDialog({
      title: 'Select Custom Cell-Type Signature Matrix (.csv / .tsv)',
      filters: [{ name: 'Signature Table', extensions: ['csv', 'tsv', 'txt'] }],
      multiSelect: false,
    });
    if (files?.[0]) {
      setCustomSigPath(files[0]);
      setCellTypeMethod('nnls');
      void runCellTypeAnalysis('nnls', files[0]);
    }
  };

  const insights = [
    ...(mechanismsActivity?.insight_cards ?? []),
    ...(cellTypeResult?.insight_cards ?? []),
    ...(coexpressionResult?.insight_cards ?? []),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="mechanisms-view">
      {insights.length > 0 && (
        <InsightBanner
          cards={insights}
          title="Upstream Regulatory, Signaling & Composition Insights"
        />
      )}

      {/* Sub-Tab & Run Bar */}
      <div className="panel">
        <div
          className="panel-header"
          style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${
                activeMechanismsTab === 'tf' ? 'btn-primary' : ''
              }`}
              onClick={() => setActiveMechanismsTab('tf')}
              data-testid="mech-tab-tf"
            >
              <Cpu size={11} />
              Upstream TF Activity (ULM)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${
                activeMechanismsTab === 'signaling' ? 'btn-primary' : ''
              }`}
              onClick={() => setActiveMechanismsTab('signaling')}
              data-testid="mech-tab-signaling"
            >
              14-Pathway Signaling
            </button>
            <button
              type="button"
              className={`btn btn-sm ${
                activeMechanismsTab === 'celltype' ? 'btn-primary' : ''
              }`}
              onClick={() => {
                setActiveMechanismsTab('celltype');
                if (!cellTypeResult && !busyTask) {
                  void runCellTypeAnalysis(cellTypeMethod, customSigPath || null);
                }
              }}
              data-testid="mech-tab-celltype"
            >
              Cell-Type Composition
            </button>
            <button
              type="button"
              className={`btn btn-sm ${
                activeMechanismsTab === 'coexpression' ? 'btn-primary' : ''
              }`}
              onClick={() => {
                setActiveMechanismsTab('coexpression');
                if (!coexpressionResult && !busyTask) {
                  void runCoexpressionAnalysis(softPower);
                }
              }}
              data-testid="mech-tab-coexpression"
            >
              Co-Expression Modules
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!deseqResult || Boolean(busyTask)}
              onClick={() => void runMechanismsActivity()}
              data-testid="run-mechanisms-btn"
            >
              <Play size={11} />
              Compute TF &amp; Signaling
            </button>
          </div>
        </div>
      </div>

      {/* UPSTREAM TF ACTIVITY TAB */}
      {activeMechanismsTab === 'tf' && (
        <ChartWorkspaceSplit
          defaultSplitPct={56}
          tableDrawerTitle={`Top Upstream TFs & Regulon Targets (${
            mechanismsActivity?.tf_activities.length ?? 0
          } TFs)`}
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Upstream Transcription Factor Activity (ULM)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {activeTfName && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => highlightTfRegulonOnVolcano(activeTfName, true)}
                      data-testid="tf-highlight-volcano-btn"
                    >
                      <Crosshair size={11} />
                      Highlight {activeTfName} Targets on Volcano
                    </button>
                  )}
                  <ChartZoomFocusControls showFocusToggle />
                  <ChartExportButtons
                    svgRef={tfRef}
                    filePrefix="tf_lollipop"
                    styleConfig={phase2ChartStyles.tf_lollipop}
                  />
                </div>
              </div>
              <div className="panel-body">
                <div
                  className="figure-canvas-box"
                  data-testid="tf-lollipop-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  <TfLollipopChart
                    ref={tfRef}
                    data={mechanismsActivity}
                    options={tfLollipopOptions}
                    selectedTfName={activeTfName}
                    onSelectTf={(tfName) => {
                      setSelectedTf(tfName);
                      highlightTfRegulonOnVolcano(tfName, false);
                    }}
                    style={phase2ChartStyles.tf_lollipop}
                  />
                  <FigureCanvasBadge styleConfig={phase2ChartStyles.tf_lollipop} />
                </div>
              </div>
            </div>
          }
          tablePanel={
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="panel">
                <div className="panel-header">
                  <span>
                    Top TFs (Click row to inspect targets / highlight Volcano)
                  </span>
                </div>
                <div style={{ maxHeight: 270, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>TF</th>
                        <th style={{ textAlign: 'right' }}>ULM Score</th>
                        <th style={{ textAlign: 'right' }}>padj</th>
                        <th style={{ textAlign: 'right' }}>Targets</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(mechanismsActivity?.tf_activities ?? []).map((tf) => (
                        <tr
                          key={tf.tf_name}
                          className={tf.tf_name === activeTfName ? 'selected-row' : undefined}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            setSelectedTf(tf.tf_name);
                            highlightTfRegulonOnVolcano(tf.tf_name, false);
                          }}
                        >
                          <td style={{ fontWeight: 700 }}>{tf.tf_name}</td>
                          <td
                            className="mono"
                            style={{
                              textAlign: 'right',
                              fontWeight: 700,
                              color: tf.score >= 0 ? '#b91c1c' : '#1d4ed8',
                            }}
                          >
                            {tf.score.toFixed(2)}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {tf.padj.toExponential(2)}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {tf.n_targets}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                highlightTfRegulonOnVolcano(tf.tf_name, true);
                              }}
                            >
                              Volcano
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {activeTfRow && (
                <div className="panel" data-testid="tf-targets-panel">
                  <div className="panel-header">
                    <span>
                      {activeTfRow.tf_name} Regulon Targets ({activeTfRow.targets.length})
                    </span>
                  </div>
                  <div style={{ maxHeight: 230, overflowY: 'auto' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Target</th>
                          <th style={{ textAlign: 'right' }}>MoA</th>
                          <th style={{ textAlign: 'right' }}>log₂FC</th>
                          <th style={{ textAlign: 'right' }}>padj</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeTfRow.targets.slice(0, 40).map((t) => (
                          <tr
                            key={t.target}
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                              void selectGeneForBeeswarm(t.target, true);
                              setActiveSection('differential');
                            }}
                          >
                            <td style={{ fontWeight: 600, fontStyle: 'italic' }}>
                              {t.target}
                            </td>
                            <td className="mono" style={{ textAlign: 'right' }}>
                              {t.weight > 0 ? '+1 (Act)' : '−1 (Rep)'}
                            </td>
                            <td className="mono" style={{ textAlign: 'right' }}>
                              {t.log2fc !== null && t.log2fc !== undefined
                                ? t.log2fc.toFixed(2)
                                : '—'}
                            </td>
                            <td className="mono" style={{ textAlign: 'right' }}>
                              {t.padj !== null && t.padj !== undefined
                                ? t.padj.toExponential(2)
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          }
        />
      )}

      {/* 14-PATHWAY SIGNALING ACTIVITY TAB */}
      {activeMechanismsTab === 'signaling' && (
        <ChartWorkspaceSplit
          defaultSplitPct={56}
          tableDrawerTitle={`Pathway Activity Scores & Top Drivers (${
            mechanismsActivity?.signaling_activities.length ?? 0
          } pathways)`}
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>14 Canonical Signaling Pathways (PROGENy-style ULM)</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    value={signalingMode}
                    onChange={(e) =>
                      setSignalingMode(e.target.value as 'bar' | 'heatmap')
                    }
                  >
                    <option value="bar">Diverging Bars</option>
                    <option value="heatmap">Activity Tile Heatmap</option>
                  </select>
                  <ChartZoomFocusControls showFocusToggle />
                  <ChartExportButtons
                    svgRef={sigRef}
                    filePrefix="signaling_activity"
                    styleConfig={phase2ChartStyles.signaling_activity}
                  />
                </div>
              </div>
              <div className="panel-body">
                <div
                  className="figure-canvas-box"
                  data-testid="signaling-activity-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  <SignalingActivityChart
                    ref={sigRef}
                    data={mechanismsActivity}
                    options={{ mode: signalingMode }}
                    style={phase2ChartStyles.signaling_activity}
                  />
                  <FigureCanvasBadge
                    styleConfig={phase2ChartStyles.signaling_activity}
                  />
                </div>
              </div>
            </div>
          }
          tablePanel={
            <div className="panel">
              <div className="panel-header">
                <span>Pathway Activity Scores &amp; Top Drivers</span>
              </div>
              <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Pathway</th>
                      <th style={{ textAlign: 'right' }}>Score</th>
                      <th style={{ textAlign: 'right' }}>padj</th>
                      <th>Top Contributing Genes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(mechanismsActivity?.signaling_activities ?? []).map((p) => (
                      <tr key={p.pathway_name}>
                        <td style={{ fontWeight: 700 }}>{p.pathway_name}</td>
                        <td
                          className="mono"
                          style={{
                            textAlign: 'right',
                            fontWeight: 700,
                            color: p.score >= 0 ? '#b91c1c' : '#1d4ed8',
                          }}
                        >
                          {p.score.toFixed(2)}
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {p.padj.toExponential(2)}
                        </td>
                        <td className="mono" style={{ fontSize: 10.5 }}>
                          {p.top_contributing_genes
                            .slice(0, 5)
                            .map((g) => g.target)
                            .join(', ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          }
        />
      )}

      {/* CELL-TYPE COMPOSITION TAB */}
      {activeMechanismsTab === 'celltype' && (
        <ChartWorkspaceSplit
          defaultSplitPct={56}
          tableDrawerTitle={`Cell-Type Signature Shifts (${cellTypeResult?.shifts.length ?? 0} types)`}
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Bulk Tissue Cell-Type Composition &amp; Infiltration Check</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    value={cellTypeMethod}
                    onChange={(e) =>
                      setCellTypeMethod(
                        e.target.value as 'zscore' | 'ssgsea' | 'nnls'
                      )
                    }
                  >
                    <option value="zscore">Marker Z-Score</option>
                    <option value="ssgsea">ssGSEA</option>
                    <option value="nnls">NNLS Deconvolution</option>
                  </select>
                  <select
                    className="select"
                    value={cellTypeView}
                    onChange={(e) =>
                      setCellTypeView(e.target.value as 'heatmap' | 'shifts')
                    }
                  >
                    <option value="heatmap">Sample × Cell-Type Heatmap</option>
                    <option value="shifts">Condition Shift Bars</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleBrowseCustomSignature()}
                  >
                    <FolderOpen size={11} />
                    {customSigPath ? 'Custom Signature Loaded' : 'Upload Signature'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={Boolean(busyTask)}
                    onClick={() =>
                      void runCellTypeAnalysis(cellTypeMethod, customSigPath || null)
                    }
                    data-testid="run-celltype-btn"
                  >
                    Run Cell-Type Check
                  </button>
                  <ChartZoomFocusControls showFocusToggle />
                  <ChartExportButtons
                    svgRef={cellRef}
                    filePrefix="celltype_composition"
                    styleConfig={phase2ChartStyles.celltype_heatmap}
                  />
                </div>
              </div>
              <div className="panel-body">
                <div
                  className="figure-canvas-box"
                  data-testid="celltype-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  <CellTypeHeatmapChart
                    ref={cellRef}
                    data={cellTypeResult}
                    options={{ view: cellTypeView }}
                    style={phase2ChartStyles.celltype_heatmap}
                  />
                  <FigureCanvasBadge
                    styleConfig={phase2ChartStyles.celltype_heatmap}
                  />
                </div>
              </div>
            </div>
          }
          tablePanel={
            cellTypeResult ? (
              <div className="panel">
                <div className="panel-header">
                  <span>Cell-Type Signature Shifts ({cellTypeResult.method})</span>
                </div>
                <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Cell Type</th>
                        <th>Category</th>
                        <th style={{ textAlign: 'right' }}>Markers</th>
                        <th style={{ textAlign: 'right' }}>Diff Score</th>
                        <th style={{ textAlign: 'right' }}>padj</th>
                        <th>Direction</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cellTypeResult.shifts.map((s) => (
                        <tr key={s.cell_type}>
                          <td style={{ fontWeight: 600 }}>{s.cell_type}</td>
                          <td>{s.category}</td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {s.n_markers_matched}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {s.diff_score.toFixed(2)}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {s.padj.toExponential(2)}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                s.direction === 'Enriched'
                                  ? 'badge-alert'
                                  : s.direction === 'Depleted'
                                  ? 'badge-info'
                                  : 'badge-neutral'
                              }`}
                            >
                              {s.direction}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="panel">
                <div className="panel-body" style={{ color: 'var(--text-muted)' }}>
                  Click <strong>Run Cell-Type Check</strong> to estimate immune and tissue infiltration.
                </div>
              </div>
            )
          }
        />
      )}

      {/* CO-EXPRESSION MODULES TAB */}
      {activeMechanismsTab === 'coexpression' && (
        <ChartWorkspaceSplit
          defaultSplitPct={56}
          tableDrawerTitle={`Detected Co-Expression Modules (${
            coexpressionResult?.modules.length ?? 0
          })`}
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Co-Expression Module–Trait Correlation Heatmap</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    Power:
                    <input
                      type="number"
                      className="input mono"
                      style={{ width: 48 }}
                      min={1}
                      max={20}
                      value={softPower}
                      onChange={(e) => setSoftPower(Math.max(1, Number(e.target.value) || 6))}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={Boolean(busyTask)}
                    onClick={() => void runCoexpressionAnalysis(softPower)}
                  >
                    Run Modules
                  </button>
                  <ChartZoomFocusControls showFocusToggle />
                  <ChartExportButtons
                    svgRef={coexpRef}
                    filePrefix="coexpression_modules"
                    styleConfig={phase2ChartStyles.coexpression_trait}
                  />
                </div>
              </div>
              <div className="panel-body">
                <div
                  className="figure-canvas-box"
                  data-testid="coexpression-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  <CoexpressionHeatmapChart
                    ref={coexpRef}
                    data={coexpressionResult}
                    style={phase2ChartStyles.coexpression_trait}
                  />
                  <FigureCanvasBadge
                    styleConfig={phase2ChartStyles.coexpression_trait}
                  />
                </div>
              </div>
            </div>
          }
          tablePanel={
            <div className="panel">
              <div className="panel-header">
                <span>
                  Detected Co-Expression Modules (
                  {coexpressionResult?.modules.length ?? 0})
                </span>
              </div>
              <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Module</th>
                      <th style={{ textAlign: 'right' }}>Genes</th>
                      <th>Hub Genes</th>
                      <th>Top Term</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(coexpressionResult?.modules ?? []).map((m) => (
                      <tr key={m.module_id}>
                        <td style={{ fontWeight: 600 }}>
                          <span
                            style={{
                              display: 'inline-block',
                              width: 10,
                              height: 10,
                              background: m.color_hex,
                              marginRight: 6,
                              border: '1px solid rgba(0,0,0,0.2)',
                            }}
                          />
                          {m.module_name}
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {m.n_genes}
                        </td>
                        <td className="mono" style={{ fontSize: 10.5 }}>
                          {m.hub_genes.slice(0, 5).join(', ')}
                        </td>
                        <td style={{ fontSize: 11 }}>
                          {m.top_enriched_term ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          }
        />
      )}
    </div>
  );
};
