import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  ContaminationBarChart,
  CooksBoxplotChart,
  DispersionMeanChart,
  PvalueHistogramChart,
  SalmonMappingChart,
  SexConcordanceChart,
  VariancePartitioningChart,
} from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from '../components/ChartExportButtons';
import { ChartWorkspaceSplit } from '../components/ChartWorkspaceSplit';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';
import { InsightBanner } from '../components/InsightBanner';

export const HealthScorecardView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const deseqParams = useSeqAnalystStore((s) => s.deseqParams);
  const healthScorecard = useSeqAnalystStore((s) => s.healthScorecard);
  const deseqDiagnostics = useSeqAnalystStore((s) => s.deseqDiagnostics);
  const activeHealthTab = useSeqAnalystStore((s) => s.activeHealthTab);
  const setActiveHealthTab = useSeqAnalystStore((s) => s.setActiveHealthTab);
  const phase2ChartStyles = useSeqAnalystStore((s) => s.phase2ChartStyles);
  const phase3ChartStyles = useSeqAnalystStore((s) => s.phase3ChartStyles);
  const salmonMappingStats = useSeqAnalystStore((s) => s.salmonMappingStats);
  const salmonMappingOptions = useSeqAnalystStore((s) => s.salmonMappingOptions);
  const pipelineRunSummary = useSeqAnalystStore((s) => s.pipelineRunSummary);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const runHealthScorecard = useSeqAnalystStore((s) => s.runHealthScorecard);
  const runDeseqDiagnostics = useSeqAnalystStore((s) => s.runDeseqDiagnostics);
  const addBatchToFormula = useSeqAnalystStore((s) => s.addBatchToFormula);
  const runDeseqAnalysis = useSeqAnalystStore((s) => s.runDeseqAnalysis);
  const selectGeneForBeeswarm = useSeqAnalystStore(
    (s) => s.selectGeneForBeeswarm
  );
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);
  const setToastMessage = useSeqAnalystStore((s) => s.setToastMessage);

  const [varianceMode, setVarianceMode] = useState<'auto' | 'bar' | 'violin'>('auto');
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const diagChartTab = useSeqAnalystStore((s) => s.activeDiagChartTab);
  const setDiagChartTab = useSeqAnalystStore((s) => s.setActiveDiagChartTab);

  const sexRef = useRef<SVGSVGElement | null>(null);
  const contamRef = useRef<SVGSVGElement | null>(null);
  const varRef = useRef<SVGSVGElement | null>(null);
  const dispRef = useRef<SVGSVGElement | null>(null);
  const cooksRef = useRef<SVGSVGElement | null>(null);
  const pvalRef = useRef<SVGSVGElement | null>(null);
  const salmonRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (
      datasetSummary &&
      datasetSummary.source_type !== 'idep_deseq2' &&
      !healthScorecard &&
      !busyTask
    ) {
      void runHealthScorecard(true);
    }
  }, [datasetSummary, healthScorecard, busyTask, runHealthScorecard]);

  if (!datasetSummary) {
    return (
      <div className="panel">
        <div className="panel-body">
          Load a dataset first to inspect the Dataset Health Scorecard, Sex
          Concordance, Contamination Audit, Variance Partitioning, and LOO Outlier
          Fragility.
        </div>
      </div>
    );
  }

  const diag = healthScorecard?.de_diagnostics ?? deseqDiagnostics;
  const hasBatchInFormula = /\bbatch\b/i.test(deseqParams.design_formula);
  const batchRecommended =
    healthScorecard?.variance_partitioning.add_batch_recommended ||
    (healthScorecard?.variance_partitioning.batch_variance_pct ?? 0) >= 15;

  const handleApplyBatchFix = async () => {
    addBatchToFormula();
    setToastMessage('Added + batch to DESeq2 formula — re-fitting DESeq2...');
    if (deseqResult) {
      await runDeseqAnalysis();
      await runHealthScorecard(true);
    }
  };

  const statusBadge =
    healthScorecard?.overall_status === 'fail'
      ? 'badge-alert'
      : healthScorecard?.overall_status === 'warn'
      ? 'badge-warning'
      : 'badge-success';

  const combinedInsights = [
    ...(healthScorecard?.insight_cards ?? []),
    ...(diag?.insight_cards ?? []),
  ];

  const mappingStats =
    salmonMappingStats.length > 0
      ? salmonMappingStats
      : datasetSummary.salmon_mapping_stats ??
        pipelineRunSummary?.mapping_stats ??
        [];
  const meanMappingPct =
    mappingStats.length > 0
      ? mappingStats.reduce((acc, r) => acc + r.percent_mapped, 0) /
        mappingStats.length
      : null;
  const minMappingPct =
    mappingStats.length > 0
      ? Math.min(...mappingStats.map((r) => r.percent_mapped))
      : null;
  const maxMappingPct =
    mappingStats.length > 0
      ? Math.max(...mappingStats.map((r) => r.percent_mapped))
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="health-scorecard-view">
      {combinedInsights.length > 0 && (
        <InsightBanner
          cards={combinedInsights}
          title="Dataset Health & Sample-Integrity Insights"
        />
      )}

      {/* Top Health Summary Header & Sub-Tabs */}
      <div className="panel">
        <div
          className="panel-header"
          style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {healthScorecard?.overall_status === 'pass' ? (
                <ShieldCheck size={15} color="#16a34a" />
              ) : (
                <ShieldAlert size={15} color="#d97706" />
              )}
              <span>Dataset Health Scorecard</span>
            </span>
            {healthScorecard && (
              <span className={`badge ${statusBadge} mono`} data-testid="health-score-badge">
                Score: {healthScorecard.health_score.toFixed(0)} / 100 (
                {healthScorecard.overall_status.toUpperCase()})
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={Boolean(busyTask)}
              onClick={() => void runHealthScorecard(true)}
              data-testid="run-health-scorecard-btn"
            >
              <RefreshCw size={11} />
              {healthScorecard ? 'Refresh Health Scorecard' : 'Run Health Scorecard'}
            </button>
            {deseqResult && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={Boolean(busyTask)}
                onClick={() => void runDeseqDiagnostics()}
                data-testid="run-deseq-diagnostics-btn"
              >
                Recompute DE Diagnostics
              </button>
            )}
          </div>
        </div>

        <div
          className="panel-body"
          style={{ display: 'flex', gap: 4, flexWrap: 'wrap', padding: '6px 10px' }}
        >
          {(
            [
              ['overview', 'Overview'],
              ['sex', 'Sex Concordance & Swaps'],
              ['contamination', 'Contamination & Composition'],
              ['variance', 'Variance Partitioning'],
              ['diagnostics', 'Design Guardrails & LOO Fragility'],
              [
                'upstream_qc',
                mappingStats.length > 0
                  ? `Salmon Mapping QC (${mappingStats.length})`
                  : 'Salmon Mapping QC',
              ],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`btn btn-sm ${activeHealthTab === id ? 'btn-primary' : ''}`}
              onClick={() => setActiveHealthTab(id)}
              data-testid={`health-tab-${id}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 1-Click Batch Variance Alert */}
      {batchRecommended && !hasBatchInFormula && (
        <div
          className="panel"
          style={{ borderColor: '#d97706' }}
          data-testid="batch-recommendation-banner"
        >
          <div
            className="panel-body"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={16} color="#d97706" />
              <div>
                <strong>
                  Batch explains{' '}
                  {healthScorecard?.variance_partitioning.batch_variance_pct.toFixed(1)}%
                  of transcriptome variance (≥ 15%)
                </strong>
                <div style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
                  {healthScorecard?.variance_partitioning.recommendation_message ||
                    'Include + batch in the DESeq2 design formula to remove technical batch confounding.'}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={Boolean(busyTask)}
              onClick={() => void handleApplyBatchFix()}
              data-testid="add-batch-from-variance-btn"
            >
              <Plus size={12} />
              Add + Batch to DESeq2 formula
            </button>
          </div>
        </div>
      )}

      {/* OVERVIEW TAB */}
      {activeHealthTab === 'overview' && healthScorecard && (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: 8,
            }}
          >
            <div className="panel">
              <div className="panel-body">
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Sex Concordance
                </div>
                <div className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
                  {healthScorecard.sex_concordance.n_mismatches === 0
                    ? 'All Concordant'
                    : `${healthScorecard.sex_concordance.n_mismatches} Swap/Mismatch(es)`}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Inferred: {healthScorecard.sex_concordance.n_male_inferred}M /{' '}
                  {healthScorecard.sex_concordance.n_female_inferred}F /{' '}
                  {healthScorecard.sex_concordance.n_unknown} Unk
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="panel-body">
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Mean MT% / rRNA% / HBB%
                </div>
                <div className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
                  {healthScorecard.contamination.mean_mt_pct.toFixed(1)}% /{' '}
                  {healthScorecard.contamination.mean_rrna_pct.toFixed(1)}% /{' '}
                  {healthScorecard.contamination.mean_hemoglobin_pct.toFixed(1)}%
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Flagged samples: {healthScorecard.contamination.flagged_samples.length}
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="panel-body">
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Variance Partitioning (Condition / Batch)
                </div>
                <div className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
                  {healthScorecard.variance_partitioning.condition_variance_pct.toFixed(1)}% /{' '}
                  {healthScorecard.variance_partitioning.batch_variance_pct.toFixed(1)}%
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Residual:{' '}
                  {healthScorecard.variance_partitioning.residual_variance_pct.toFixed(1)}%
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="panel-body">
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Design Rank &amp; LOO Fragile DEGs
                </div>
                <div className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
                  {healthScorecard.design_guardrails.design_full_rank
                    ? 'Full Rank'
                    : 'Rank Deficient'}{' '}
                  • {diag ? `${diag.n_fragile_degs} Fragile` : 'Pending DE'}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Min group n = {healthScorecard.design_guardrails.min_group_size}
                </div>
              </div>
            </div>

            {mappingStats.length > 0 && meanMappingPct !== null && (
              <div
                className="panel"
                style={{ cursor: 'pointer' }}
                onClick={() => setActiveHealthTab('upstream_qc')}
              >
                <div className="panel-body">
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Salmon Mapping Rate ({mappingStats.length} samples)
                  </div>
                  <div className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
                    {meanMappingPct.toFixed(1)}% mean
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Range: {minMappingPct?.toFixed(1)}%–{maxMappingPct?.toFixed(1)}%
                  </div>
                </div>
              </div>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
              gap: 10,
            }}
          >
            <div className="panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Sex Concordance (XIST vs. Y-chr)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ChartZoomFocusControls />
                  <ChartExportButtons
                    svgRef={sexRef}
                    filePrefix="health_sex_concordance"
                    styleConfig={phase2ChartStyles.sex_concordance}
                    compact
                  />
                </div>
              </div>
              <div className="panel-body">
                <div className="figure-canvas-box" data-zoom-mode={chartPreviewZoom}>
                  <SexConcordanceChart
                    ref={sexRef}
                    data={healthScorecard.sex_concordance}
                    style={phase2ChartStyles.sex_concordance}
                  />
                  <FigureCanvasBadge styleConfig={phase2ChartStyles.sex_concordance} />
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Variance Partitioning</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ChartZoomFocusControls />
                  <ChartExportButtons
                    svgRef={varRef}
                    filePrefix="health_variance_partitioning"
                    styleConfig={phase2ChartStyles.variance_partitioning}
                    compact
                  />
                </div>
              </div>
              <div className="panel-body">
                <div className="figure-canvas-box" data-zoom-mode={chartPreviewZoom}>
                  <VariancePartitioningChart
                    ref={varRef}
                    data={healthScorecard.variance_partitioning}
                    options={{ mode: varianceMode }}
                    style={phase2ChartStyles.variance_partitioning}
                  />
                  <FigureCanvasBadge
                    styleConfig={phase2ChartStyles.variance_partitioning}
                  />
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* SEX CONCORDANCE TAB */}
      {activeHealthTab === 'sex' && healthScorecard && (
        <ChartWorkspaceSplit
          defaultSplitPct={56}
          tableDrawerTitle={`Sample Sex Inference Table (${healthScorecard.sex_concordance.n_mismatches} swap alert(s))`}
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Sex Concordance Scatter (XIST vs. Y-Chr Markers)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ChartZoomFocusControls showFocusToggle />
                  <ChartExportButtons
                    svgRef={sexRef}
                    filePrefix="sex_concordance"
                    styleConfig={phase2ChartStyles.sex_concordance}
                  />
                </div>
              </div>
              <div className="panel-body">
                <div
                  className="figure-canvas-box"
                  data-testid="sex-concordance-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  <SexConcordanceChart
                    ref={sexRef}
                    data={healthScorecard.sex_concordance}
                    style={phase2ChartStyles.sex_concordance}
                  />
                  <FigureCanvasBadge styleConfig={phase2ChartStyles.sex_concordance} />
                </div>
                {healthScorecard.sex_concordance.sex_imbalance_warning && (
                  <div
                    className="badge badge-warning"
                    style={{ marginTop: 6, display: 'flex' }}
                  >
                    {healthScorecard.sex_concordance.sex_imbalance_warning}
                  </div>
                )}
              </div>
            </div>
          }
          tablePanel={
            <div className="panel">
              <div className="panel-header">
                <span>
                  Sample Sex Inference Table (
                  {healthScorecard.sex_concordance.n_mismatches} swap alert(s))
                </span>
              </div>
              <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Sample</th>
                      <th>Condition</th>
                      <th>Declared</th>
                      <th>Inferred</th>
                      <th style={{ textAlign: 'right' }}>XIST</th>
                      <th style={{ textAlign: 'right' }}>Y-Chr</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {healthScorecard.sex_concordance.rows.map((r) => (
                      <tr key={r.sample_id}>
                        <td className="mono" style={{ fontWeight: 600 }}>
                          {r.sample_id}
                        </td>
                        <td>{r.condition}</td>
                        <td className="mono">{r.declared_sex ?? '—'}</td>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {r.inferred_sex}
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {r.xist_expr.toFixed(2)}
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {r.y_chr_expr.toFixed(2)}
                        </td>
                        <td>
                          {r.swap_flag ? (
                            <span className="badge badge-alert" title={r.flag_reason ?? ''}>
                              Swap Alert
                            </span>
                          ) : r.concordant ? (
                            <span className="badge badge-success">Concordant</span>
                          ) : (
                            <span className="badge badge-warning">Mismatch</span>
                          )}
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

      {/* CONTAMINATION TAB */}
      {activeHealthTab === 'contamination' && healthScorecard && (
        <ChartWorkspaceSplit
          defaultSplitPct={54}
          tableDrawerTitle={`Per-Sample Contamination Audit (${healthScorecard.contamination.rows.length} samples)`}
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Library Composition &amp; Contamination Stacked Barplot</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ChartZoomFocusControls showFocusToggle />
                  <ChartExportButtons
                    svgRef={contamRef}
                    filePrefix="contamination_barplot"
                    styleConfig={phase2ChartStyles.contamination_bar}
                  />
                </div>
              </div>
              <div className="panel-body">
                <div
                  className="figure-canvas-box"
                  data-testid="contamination-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  <ContaminationBarChart
                    ref={contamRef}
                    data={healthScorecard.contamination}
                    style={phase2ChartStyles.contamination_bar}
                  />
                  <FigureCanvasBadge styleConfig={phase2ChartStyles.contamination_bar} />
                </div>
              </div>
            </div>
          }
          tablePanel={
            <div className="panel">
              <div className="panel-header">
                <span>Per-Sample Contamination Audit</span>
              </div>
              <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Sample</th>
                      <th>Condition</th>
                      <th style={{ textAlign: 'right' }}>Total Counts</th>
                      <th style={{ textAlign: 'right' }}>MT %</th>
                      <th style={{ textAlign: 'right' }}>rRNA %</th>
                      <th style={{ textAlign: 'right' }}>HBA/HBB %</th>
                      <th style={{ textAlign: 'right' }}>Top-5 %</th>
                      <th>Top-5 Genes</th>
                      <th>Alerts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {healthScorecard.contamination.rows.map((r) => (
                      <tr key={r.sample_id}>
                        <td className="mono" style={{ fontWeight: 600 }}>
                          {r.sample_id}
                        </td>
                        <td>{r.condition}</td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {r.total_counts.toLocaleString()}
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {r.mt_pct.toFixed(2)}%
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {r.rrna_pct.toFixed(2)}%
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {r.hemoglobin_pct.toFixed(2)}%
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {r.top5_pct.toFixed(1)}%
                        </td>
                        <td className="mono" style={{ fontSize: 10.5 }}>
                          {r.top5_genes.slice(0, 5).join(', ')}
                        </td>
                        <td>
                          {r.alerts.length === 0 ? (
                            <span className="badge badge-success">OK</span>
                          ) : (
                            <span className="badge badge-warning">
                              {r.alerts.join('; ')}
                            </span>
                          )}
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

      {/* VARIANCE PARTITIONING TAB */}
      {activeHealthTab === 'variance' && healthScorecard && (
        <ChartWorkspaceSplit
          defaultSplitPct={58}
          tableDrawerTitle={`Factor Variance Summary (${healthScorecard.variance_partitioning.factors.length} factors)`}
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Transcriptome Variance Partitioning (R² per Gene)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    value={varianceMode}
                    onChange={(e) =>
                      setVarianceMode(e.target.value as 'auto' | 'bar' | 'violin')
                    }
                  >
                    <option value="auto">Auto (Violin + Mean)</option>
                    <option value="violin">Violin Distribution</option>
                    <option value="bar">Mean ± IQR Bar</option>
                  </select>
                  <ChartZoomFocusControls showFocusToggle />
                  <ChartExportButtons
                    svgRef={varRef}
                    filePrefix="variance_partitioning"
                    styleConfig={phase2ChartStyles.variance_partitioning}
                  />
                </div>
              </div>
              <div className="panel-body">
                <div
                  className="figure-canvas-box"
                  data-testid="variance-partitioning-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  <VariancePartitioningChart
                    ref={varRef}
                    data={healthScorecard.variance_partitioning}
                    options={{ mode: varianceMode }}
                    style={phase2ChartStyles.variance_partitioning}
                  />
                  <FigureCanvasBadge
                    styleConfig={phase2ChartStyles.variance_partitioning}
                  />
                </div>
              </div>
            </div>
          }
          tablePanel={
            <div className="panel">
              <div className="panel-header">
                <span>Factor Variance Summary</span>
                {!hasBatchInFormula && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void handleApplyBatchFix()}
                  >
                    + Add Batch to Formula
                  </button>
                )}
              </div>
              <div className="panel-body" style={{ padding: 0 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Factor</th>
                      <th style={{ textAlign: 'right' }}>Mean %</th>
                      <th style={{ textAlign: 'right' }}>Median %</th>
                      <th style={{ textAlign: 'right' }}>IQR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {healthScorecard.variance_partitioning.factors.map((f) => (
                      <tr key={f.factor}>
                        <td style={{ fontWeight: 600 }}>{f.factor}</td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {f.mean_pct.toFixed(1)}%
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {f.median_pct.toFixed(1)}%
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {f.q25_pct.toFixed(1)}–{f.q75_pct.toFixed(1)}%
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

      {/* DESIGN GUARDRAILS & DE DIAGNOSTICS TAB */}
      {activeHealthTab === 'diagnostics' && (
        <ChartWorkspaceSplit
          defaultSplitPct={56}
          tableDrawerTitle={`Leave-One-Out (LOO) Outlier Fragility Audit${
            diag ? ` (${diag.n_fragile_degs} fragile / ${diag.n_genes_evaluated_loo} tested)` : ''
          }`}
          topControls={
            healthScorecard ? (
              <div className="panel" data-testid="design-guardrails-panel">
                <div className="panel-header">
                  <span>Design Matrix Guardrails</span>
                  <span
                    className={`badge ${
                      healthScorecard.design_guardrails.design_full_rank &&
                      !healthScorecard.design_guardrails.low_replicate_warning
                        ? 'badge-success'
                        : 'badge-warning'
                    }`}
                  >
                    {healthScorecard.design_guardrails.design_full_rank ? (
                      <CheckCircle2 size={11} />
                    ) : (
                      <AlertTriangle size={11} />
                    )}
                    Rank {healthScorecard.design_guardrails.matrix_rank}/
                    {healthScorecard.design_guardrails.n_columns}
                  </span>
                </div>
                <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '6px 9px' }}>
                  <div className="mono" style={{ fontSize: 11.5 }}>
                    Formula: <strong>{healthScorecard.design_guardrails.design_formula}</strong>{' '}
                    • Min Group Size:{' '}
                    <strong>{healthScorecard.design_guardrails.min_group_size}</strong> • Group
                    Sizes:{' '}
                    {Object.entries(healthScorecard.design_guardrails.group_sizes)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(', ')}
                  </div>
                  {healthScorecard.design_guardrails.warnings.map((w, i) => (
                    <div key={i} className="badge badge-warning">
                      <AlertTriangle size={11} />
                      {w}
                    </div>
                  ))}
                </div>
              </div>
            ) : undefined
          }
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      diagChartTab === 'dispersion' ? 'btn-primary' : ''
                    }`}
                    onClick={() => setDiagChartTab('dispersion')}
                  >
                    Dispersion-Mean Curve
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      diagChartTab === 'cooks' ? 'btn-primary' : ''
                    }`}
                    onClick={() => setDiagChartTab('cooks')}
                  >
                    Cook&apos;s Distance Boxplot
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      diagChartTab === 'pval' ? 'btn-primary' : ''
                    }`}
                    onClick={() => setDiagChartTab('pval')}
                  >
                    P-value Histogram
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ChartZoomFocusControls showFocusToggle />
                  {diagChartTab === 'dispersion' && (
                    <ChartExportButtons
                      svgRef={dispRef}
                      filePrefix="dispersion_mean"
                      styleConfig={phase2ChartStyles.dispersion_mean}
                    />
                  )}
                  {diagChartTab === 'cooks' && (
                    <ChartExportButtons
                      svgRef={cooksRef}
                      filePrefix="cooks_boxplot"
                      styleConfig={phase2ChartStyles.cooks_boxplot}
                    />
                  )}
                  {diagChartTab === 'pval' && (
                    <ChartExportButtons
                      svgRef={pvalRef}
                      filePrefix="pvalue_histogram"
                      styleConfig={phase2ChartStyles.pvalue_histogram}
                    />
                  )}
                </div>
              </div>
              <div className="panel-body">
                <div
                  className="figure-canvas-box"
                  data-testid="de-diagnostics-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  {diagChartTab === 'dispersion' && (
                    <DispersionMeanChart
                      ref={dispRef}
                      data={diag ?? null}
                      style={phase2ChartStyles.dispersion_mean}
                    />
                  )}
                  {diagChartTab === 'cooks' && (
                    <CooksBoxplotChart
                      ref={cooksRef}
                      data={diag ?? null}
                      style={phase2ChartStyles.cooks_boxplot}
                    />
                  )}
                  {diagChartTab === 'pval' && (
                    <PvalueHistogramChart
                      ref={pvalRef}
                      data={diag ?? null}
                      style={phase2ChartStyles.pvalue_histogram}
                    />
                  )}
                  <FigureCanvasBadge
                    styleConfig={
                      diagChartTab === 'dispersion'
                        ? phase2ChartStyles.dispersion_mean
                        : diagChartTab === 'cooks'
                        ? phase2ChartStyles.cooks_boxplot
                        : phase2ChartStyles.pvalue_histogram
                    }
                  />
                </div>
              </div>
            </div>
          }
          tablePanel={
            diag ? (
              <div className="panel" data-testid="loo-fragile-table-panel">
                <div className="panel-header">
                  <span>
                    Leave-One-Out (LOO) Outlier Fragility Audit ({diag.n_fragile_degs}{' '}
                    fragile / {diag.n_genes_evaluated_loo} tested)
                  </span>
                </div>
                <div style={{ maxHeight: 500, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Gene</th>
                        <th style={{ textAlign: 'right' }}>Full log₂FC</th>
                        <th style={{ textAlign: 'right' }}>Full padj</th>
                        <th style={{ textAlign: 'right' }}>Cook&apos;s max</th>
                        <th>Worst Sample</th>
                        <th style={{ textAlign: 'right' }}>LOO max padj</th>
                        <th style={{ textAlign: 'right' }}>Fragility</th>
                        <th>Status</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diag.fragile_degs.map((row) => (
                        <tr
                          key={row.gene_id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            void selectGeneForBeeswarm(row.symbol, true);
                            setActiveSection('differential');
                          }}
                        >
                          <td style={{ fontWeight: 600, fontStyle: 'italic' }}>
                            {row.symbol}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {row.full_log2fc.toFixed(2)}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {row.full_padj.toExponential(2)}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {row.cooks_max !== null && row.cooks_max !== undefined
                              ? row.cooks_max.toFixed(2)
                              : '—'}
                          </td>
                          <td className="mono">{row.worst_dropped_sample}</td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {row.loo_max_padj.toExponential(2)}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {row.fragility_score.toFixed(2)}
                          </td>
                          <td>
                            {row.is_fragile ? (
                              <span className="badge badge-warning">Fragile</span>
                            ) : (
                              <span className="badge badge-success">Robust</span>
                            )}
                          </td>
                          <td style={{ fontSize: 11 }}>{row.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="panel">
                <div className="panel-body" style={{ color: 'var(--text-muted)' }}>
                  Run PyDESeq2 diagnostics to audit LOO outlier fragility.
                </div>
              </div>
            )
          }
        />
      )}

      {/* UPSTREAM SALMON MAPPING QC TAB */}
      {activeHealthTab === 'upstream_qc' && (
        <ChartWorkspaceSplit
          defaultSplitPct={56}
          tableDrawerTitle={`Per-Sample Salmon Mapping QC (${mappingStats.length} samples)`}
          chartPanel={
            <div className="panel split-workspace-chart-panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span>Salmon Mapping Rate QC (70% Warn / 50% Low)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ChartZoomFocusControls showFocusToggle />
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
                  data-testid="salmon-mapping-canvas"
                  data-zoom-mode={chartPreviewZoom}
                >
                  <SalmonMappingChart
                    ref={salmonRef}
                    data={mappingStats}
                    options={salmonMappingOptions}
                    style={phase3ChartStyles.salmon_mapping_qc}
                  />
                  <FigureCanvasBadge
                    styleConfig={phase3ChartStyles.salmon_mapping_qc}
                  />
                </div>
              </div>
            </div>
          }
          tablePanel={
            mappingStats.length > 0 ? (
              <div className="panel" data-testid="salmon-mapping-table-panel">
                <div className="panel-header">
                  <span>Per-Sample Salmon &amp; fastp QC Metrics</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setActiveSection('upstream_pipeline')}
                  >
                    Open Upstream Pipeline / MultiQC
                  </button>
                </div>
                <div style={{ maxHeight: 500, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Sample</th>
                        <th>Condition</th>
                        <th style={{ textAlign: 'right' }}>Raw Reads</th>
                        <th style={{ textAlign: 'right' }}>Trimmed</th>
                        <th style={{ textAlign: 'right' }}>Processed</th>
                        <th style={{ textAlign: 'right' }}>Mapped</th>
                        <th style={{ textAlign: 'right' }}>% Mapped</th>
                        <th>LibType</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mappingStats.map((row) => {
                        const isLow =
                          row.percent_mapped <
                          salmonMappingOptions.low_threshold_pct;
                        const isWarn =
                          !isLow &&
                          row.percent_mapped <
                            salmonMappingOptions.warning_threshold_pct;
                        return (
                          <tr key={row.sample_id}>
                            <td className="mono" style={{ fontWeight: 600 }}>
                              {row.sample_id}
                            </td>
                            <td>{row.condition ?? '—'}</td>
                            <td className="mono" style={{ textAlign: 'right' }}>
                              {row.raw_reads !== null && row.raw_reads !== undefined
                                ? row.raw_reads.toLocaleString()
                                : '—'}
                            </td>
                            <td className="mono" style={{ textAlign: 'right' }}>
                              {row.trimmed_reads !== null &&
                              row.trimmed_reads !== undefined
                                ? row.trimmed_reads.toLocaleString()
                                : '—'}
                            </td>
                            <td className="mono" style={{ textAlign: 'right' }}>
                              {row.num_processed.toLocaleString()}
                            </td>
                            <td className="mono" style={{ textAlign: 'right' }}>
                              {row.num_mapped.toLocaleString()}
                            </td>
                            <td className="mono" style={{ textAlign: 'right', fontWeight: 700 }}>
                              {row.percent_mapped.toFixed(1)}%
                            </td>
                            <td className="mono">{row.library_type ?? '—'}</td>
                            <td>
                              {isLow ? (
                                <span className="badge badge-alert">Low</span>
                              ) : isWarn ? (
                                <span className="badge badge-warning">Warn</span>
                              ) : (
                                <span className="badge badge-success">Pass</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="panel">
                <div
                  className="panel-body"
                  style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <div style={{ color: 'var(--text-muted)' }}>
                    No upstream Salmon mapping statistics attached to this dataset
                    (loaded from count matrix or external DE table). Run the
                    Upstream FASTQ Pipeline or import a SalmonFlow / nf-core run
                    directory to inspect per-sample mapping rates and MultiQC.
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setActiveSection('upstream_pipeline')}
                    >
                      Go to Upstream FASTQ Pipeline
                    </button>
                  </div>
                </div>
              </div>
            )
          }
        />
      )}
    </div>
  );
};
