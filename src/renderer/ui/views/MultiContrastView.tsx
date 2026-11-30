import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GitCompare, Play } from 'lucide-react';
import { OraDirectionFilter, QuadrantCategory } from '@shared/types';
import { OverlapVennUpsetChart, QuadrantScatterChart } from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from '../components/ChartExportButtons';
import { ChartWorkspaceSplit } from '../components/ChartWorkspaceSplit';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';
import { InsightBanner } from '../components/InsightBanner';

export const MultiContrastView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const contrastAnalyses = useSeqAnalystStore((s) => s.contrastAnalyses);
  const quadrantResult = useSeqAnalystStore((s) => s.quadrantResult);
  const overlapResult = useSeqAnalystStore((s) => s.overlapResult);
  const quadrantOptions = useSeqAnalystStore((s) => s.quadrantOptions);
  const overlapOptions = useSeqAnalystStore((s) => s.overlapOptions);
  const phase2ChartStyles = useSeqAnalystStore((s) => s.phase2ChartStyles);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const ensureContrastAnalysis = useSeqAnalystStore(
    (s) => s.ensureContrastAnalysis
  );
  const runQuadrantCompare = useSeqAnalystStore((s) => s.runQuadrantCompare);
  const runContrastOverlap = useSeqAnalystStore((s) => s.runContrastOverlap);
  const updateQuadrantOptions = useSeqAnalystStore(
    (s) => s.updateQuadrantOptions
  );
  const updateOverlapOptions = useSeqAnalystStore((s) => s.updateOverlapOptions);
  const selectGeneForBeeswarm = useSeqAnalystStore(
    (s) => s.selectGeneForBeeswarm
  );
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);

  const contrasts = useMemo(
    () => datasetSummary?.available_contrasts ?? [],
    [datasetSummary]
  );

  const tab = useSeqAnalystStore((s) => s.activeMultiContrastTab);
  const setTab = useSeqAnalystStore((s) => s.setActiveMultiContrastTab);
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const [contrastAId, setContrastAId] = useState<string>(contrasts[0]?.id ?? '');
  const [contrastBId, setContrastBId] = useState<string>(
    contrasts[1]?.id ?? contrasts[0]?.id ?? ''
  );
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | QuadrantCategory>(
    'Rescued_Opposite'
  );
  const [overlapIds, setOverlapIds] = useState<string[]>(
    contrasts.slice(0, 3).map((c) => c.id)
  );
  const [overlapDir, setOverlapDir] = useState<OraDirectionFilter>('All');
  const [selectedBucketId, setSelectedBucketId] = useState<string | null>(null);

  const quadrantRef = useRef<SVGSVGElement | null>(null);
  const overlapRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (contrasts.length >= 2) {
      if (!contrastAId) setContrastAId(contrasts[0].id);
      if (!contrastBId || contrastBId === contrastAId) {
        setContrastBId(contrasts[1].id);
      }
      if (overlapIds.length < 2) {
        setOverlapIds(contrasts.slice(0, 3).map((c) => c.id));
      }
    }
  }, [contrasts, contrastAId, contrastBId, overlapIds.length]);

  const filteredQuadrantPoints = useMemo(() => {
    if (!quadrantResult) return [];
    return quadrantResult.points
      .filter((p) => {
        if (categoryFilter === 'ALL') return p.category !== 'NS';
        return p.category === categoryFilter;
      })
      .sort(
        (a, b) =>
          Math.abs(b.lfc_a - b.lfc_b) +
          Math.abs(b.lfc_a) -
          (Math.abs(a.lfc_a - a.lfc_b) + Math.abs(a.lfc_a))
      )
      .slice(0, 200);
  }, [quadrantResult, categoryFilter]);

  if (!datasetSummary) {
    return (
      <div className="panel">
        <div className="panel-body">
          Load a multi-condition dataset first to compare contrasts in 4-Quadrant
          and Venn / UpSet views.
        </div>
      </div>
    );
  }

  if (contrasts.length < 2) {
    return (
      <div className="panel">
        <div className="panel-body">
          Multi-Contrast comparison requires at least 2 contrasts (3+ conditions).
          This dataset currently has {contrasts.length} contrast(s).
        </div>
      </div>
    );
  }

  const handleRunQuadrant = async () => {
    const cA = contrasts.find((c) => c.id === contrastAId);
    const cB = contrasts.find((c) => c.id === contrastBId);
    if (!cA || !cB) return;
    const resA = await ensureContrastAnalysis(cA);
    const resB = await ensureContrastAnalysis(cB);
    if (resA && resB) {
      await runQuadrantCompare(resA.analysis_id, resB.analysis_id);
    }
  };

  const handleRunOverlap = async () => {
    const selectedContrasts = contrasts.filter((c) => overlapIds.includes(c.id));
    if (selectedContrasts.length < 2) return;
    const analysisIds: string[] = [];
    for (const c of selectedContrasts.slice(0, 6)) {
      const res = await ensureContrastAnalysis(c);
      if (res) analysisIds.push(res.analysis_id);
    }
    if (analysisIds.length >= 2) {
      await runContrastOverlap(analysisIds, overlapDir);
    }
  };

  const activeBucket =
    overlapResult?.buckets.find((b) => b.bucket_id === selectedBucketId) ??
    overlapResult?.buckets[0] ??
    null;

  const insights = [
    ...(quadrantResult?.insight_cards ?? []),
    ...(overlapResult?.insight_cards ?? []),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="multi-contrast-view">
      {insights.length > 0 && (
        <InsightBanner
          cards={insights}
          title="Multi-Contrast Concordance & Rescue Insights"
        />
      )}

      {/* Mode Switcher */}
      <div className="panel">
        <div
          className="panel-header"
          style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'quadrant' ? 'btn-primary' : ''}`}
              onClick={() => setTab('quadrant')}
              data-testid="tab-quadrant"
            >
              <GitCompare size={11} />
              4-Quadrant Fold-Change Scatter
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'overlap' ? 'btn-primary' : ''}`}
              onClick={() => setTab('overlap')}
              data-testid="tab-overlap"
            >
              2–6 Contrast Venn / UpSet Overlap
            </button>
          </div>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Cached contrasts fitted: {Object.keys(contrastAnalyses).length} /{' '}
            {contrasts.length}
          </span>
        </div>
      </div>

      {/* 4-QUADRANT TAB */}
      {tab === 'quadrant' && (
        <>
          <div className="panel">
            <div
              className="panel-body"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Contrast A (X):
                  <select
                    className="select"
                    value={contrastAId}
                    onChange={(e) => setContrastAId(e.target.value)}
                    data-testid="quadrant-contrast-a"
                  >
                    {contrasts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.treatment} vs {c.control}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Contrast B (Y):
                  <select
                    className="select"
                    value={contrastBId}
                    onChange={(e) => setContrastBId(e.target.value)}
                    data-testid="quadrant-contrast-b"
                  >
                    {contrasts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.treatment} vs {c.control}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={quadrantOptions.highlight_rescued}
                    onChange={(e) =>
                      updateQuadrantOptions({ highlight_rescued: e.target.checked })
                    }
                  />
                  Highlight Rescued
                </label>
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(busyTask)}
                  onClick={() => void handleRunQuadrant()}
                  data-testid="run-quadrant-btn"
                >
                  <Play size={12} />
                  Compare Contrasts (4-Quadrant)
                </button>
                <ChartExportButtons
                  svgRef={quadrantRef}
                  filePrefix="quadrant_comparison"
                  styleConfig={phase2ChartStyles.quadrant_scatter}
                />
              </div>
            </div>
          </div>

          <ChartWorkspaceSplit
            defaultSplitPct={56}
            tableDrawerTitle={`Gene Classification Table (${filteredQuadrantPoints.length} genes)`}
            chartPanel={
              <div className="panel split-workspace-chart-panel">
                <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span>
                    4-Quadrant log₂FC Scatter{' '}
                    {quadrantResult &&
                      `(r = ${quadrantResult.pearson_r.toFixed(3)}, ρ = ${quadrantResult.spearman_rho.toFixed(3)})`}
                  </span>
                  <ChartZoomFocusControls showFocusToggle />
                </div>
                <div className="panel-body">
                  <div
                    className="figure-canvas-box"
                    data-testid="quadrant-canvas"
                    data-zoom-mode={chartPreviewZoom}
                  >
                    <QuadrantScatterChart
                      ref={quadrantRef}
                      data={quadrantResult}
                      options={quadrantOptions}
                      style={phase2ChartStyles.quadrant_scatter}
                      onGeneClick={(pt) => {
                        void selectGeneForBeeswarm(pt.symbol, true);
                        setActiveSection('differential');
                      }}
                    />
                    <FigureCanvasBadge
                      styleConfig={phase2ChartStyles.quadrant_scatter}
                    />
                  </div>
                </div>
              </div>
            }
            tablePanel={
              <div className="panel">
                <div className="panel-header" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <span>Gene Classification Table</span>
                  <select
                    className="select"
                    value={categoryFilter}
                    onChange={(e) =>
                      setCategoryFilter(
                        e.target.value as 'ALL' | QuadrantCategory
                      )
                    }
                  >
                    <option value="Rescued_Opposite">
                      Rescued / Opposite (
                      {quadrantResult?.counts_by_category?.Rescued_Opposite ?? 0})
                    </option>
                    <option value="Shared_Up">
                      Shared Up ({quadrantResult?.counts_by_category?.Shared_Up ?? 0})
                    </option>
                    <option value="Shared_Down">
                      Shared Down ({quadrantResult?.counts_by_category?.Shared_Down ?? 0})
                    </option>
                    <option value="ALL">All Significant</option>
                  </select>
                </div>
                <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Gene</th>
                        <th style={{ textAlign: 'right' }}>log₂FC A</th>
                        <th style={{ textAlign: 'right' }}>log₂FC B</th>
                        <th>Category</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredQuadrantPoints.map((pt) => (
                        <tr
                          key={pt.gene_id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            void selectGeneForBeeswarm(pt.symbol, true);
                            setActiveSection('differential');
                          }}
                        >
                          <td style={{ fontWeight: 600, fontStyle: 'italic' }}>
                            {pt.symbol}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {pt.lfc_a.toFixed(2)}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {pt.lfc_b.toFixed(2)}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                pt.is_rescued
                                  ? 'badge-warning'
                                  : pt.category === 'Shared_Up'
                                  ? 'badge-alert'
                                  : pt.category === 'Shared_Down'
                                  ? 'badge-info'
                                  : 'badge-neutral'
                              }`}
                            >
                              {pt.category}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            }
          />
        </>
      )}

      {/* VENN / UPSET OVERLAP TAB */}
      {tab === 'overlap' && (
        <>
          <div className="panel">
            <div
              className="panel-body"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 600 }}>Contrasts (2–6):</span>
                {contrasts.map((c) => {
                  const checked = overlapIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setOverlapIds((prev) =>
                            e.target.checked
                              ? [...prev, c.id].slice(0, 6)
                              : prev.filter((id) => id !== c.id)
                          );
                        }}
                      />
                      {c.treatment} vs {c.control}
                    </label>
                  );
                })}
                <select
                  className="select"
                  value={overlapDir}
                  onChange={(e) =>
                    setOverlapDir(e.target.value as OraDirectionFilter)
                  }
                >
                  <option value="All">All DEGs</option>
                  <option value="Up">Up-regulated</option>
                  <option value="Down">Down-regulated</option>
                </select>
                <select
                  className="select"
                  value={overlapOptions.mode}
                  onChange={(e) =>
                    updateOverlapOptions({
                      mode: e.target.value as 'auto' | 'venn' | 'upset',
                    })
                  }
                >
                  <option value="auto">Auto (Venn ≤3 / UpSet ≥4)</option>
                  <option value="venn">Venn Diagram</option>
                  <option value="upset">UpSet Matrix</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={overlapIds.length < 2 || Boolean(busyTask)}
                  onClick={() => void handleRunOverlap()}
                  data-testid="run-overlap-btn"
                >
                  <Play size={12} />
                  Compute Overlap
                </button>
                <ChartExportButtons
                  svgRef={overlapRef}
                  filePrefix="contrast_overlap"
                  styleConfig={phase2ChartStyles.upset_venn}
                />
              </div>
            </div>
          </div>

          <ChartWorkspaceSplit
            defaultSplitPct={56}
            tableDrawerTitle={`Intersection Buckets (${overlapResult?.buckets.length ?? 0} buckets)`}
            chartPanel={
              <div className="panel split-workspace-chart-panel">
                <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span>Multi-Contrast DEG Overlap</span>
                  <ChartZoomFocusControls showFocusToggle />
                </div>
                <div className="panel-body">
                  <div
                    className="figure-canvas-box"
                    data-testid="overlap-canvas"
                    data-zoom-mode={chartPreviewZoom}
                  >
                    <OverlapVennUpsetChart
                      ref={overlapRef}
                      data={overlapResult}
                      options={overlapOptions}
                      style={phase2ChartStyles.upset_venn}
                      onBucketClick={(bucket) => setSelectedBucketId(bucket.bucket_id)}
                    />
                    <FigureCanvasBadge styleConfig={phase2ChartStyles.upset_venn} />
                  </div>
                </div>
              </div>
            }
            tablePanel={
              <div className="panel">
                <div className="panel-header">
                  <span>
                    Intersection Buckets{' '}
                    {activeBucket ? `(${activeBucket.count} genes)` : ''}
                  </span>
                </div>
                <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Contrasts</th>
                        <th style={{ textAlign: 'right' }}>Count</th>
                        <th>Sample Genes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(overlapResult?.buckets ?? []).map((b) => (
                        <tr
                          key={b.bucket_id}
                          className={
                            b.bucket_id === activeBucket?.bucket_id
                              ? 'selected-row'
                              : undefined
                          }
                          style={{ cursor: 'pointer' }}
                          onClick={() => setSelectedBucketId(b.bucket_id)}
                        >
                          <td style={{ fontWeight: 600 }}>
                            {b.contrast_names.join(' ∩ ')}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {b.count}
                          </td>
                          <td className="mono" style={{ fontSize: 10.5 }}>
                            {b.genes.slice(0, 8).join(', ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            }
          />
        </>
      )}
    </div>
  );
};
