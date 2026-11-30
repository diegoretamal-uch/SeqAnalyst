import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, TestTube2 } from 'lucide-react';
import { FunctionalClassTag } from '@shared/types';
import { HousekeepingStabilityChart } from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from '../components/ChartExportButtons';
import { ChartWorkspaceSplit } from '../components/ChartWorkspaceSplit';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';
import { InsightBanner } from '../components/InsightBanner';

const FUNCTIONAL_CLASSES: FunctionalClassTag[] = [
  'TF',
  'Kinase',
  'Secreted',
  'SurfaceReceptor',
  'MetabolicEnzyme',
];

export const ValidationView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const validationShortlist = useSeqAnalystStore((s) => s.validationShortlist);
  const housekeepingResult = useSeqAnalystStore((s) => s.housekeepingResult);
  const housekeepingOptions = useSeqAnalystStore((s) => s.housekeepingOptions);
  const phase2ChartStyles = useSeqAnalystStore((s) => s.phase2ChartStyles);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const runValidationShortlist = useSeqAnalystStore(
    (s) => s.runValidationShortlist
  );
  const runHousekeepingCheck = useSeqAnalystStore((s) => s.runHousekeepingCheck);
  const selectGeneForBeeswarm = useSeqAnalystStore(
    (s) => s.selectGeneForBeeswarm
  );
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);

  const tab = useSeqAnalystStore((s) => s.activeValidationTab);
  const setTab = useSeqAnalystStore((s) => s.setActiveValidationTab);
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const [minBaseMean, setMinBaseMean] = useState(50);
  const [excludeFragile, setExcludeFragile] = useState(true);
  const [classFilter, setClassFilter] = useState<string[]>([]);
  const [customHkInput, setCustomHkInput] = useState('');

  const hkRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (datasetSummary && deseqResult && !validationShortlist && !busyTask) {
      void runValidationShortlist();
    }
    if (datasetSummary && !housekeepingResult && !busyTask) {
      void runHousekeepingCheck();
    }
  }, [
    datasetSummary,
    deseqResult,
    validationShortlist,
    housekeepingResult,
    busyTask,
    runValidationShortlist,
    runHousekeepingCheck,
  ]);

  const filteredCandidates = useMemo(() => {
    if (!validationShortlist) return [];
    if (classFilter.length === 0) return validationShortlist.candidates;
    return validationShortlist.candidates.filter((c) =>
      classFilter.some((tag) => c.functional_classes.includes(tag))
    );
  }, [validationShortlist, classFilter]);

  if (!datasetSummary) {
    return (
      <div className="panel">
        <div className="panel-body">
          Load a dataset and run PyDESeq2 first to generate the Monday-Morning
          Wet-Lab Validation Shortlist and RT-qPCR Housekeeping Stability Audit.
        </div>
      </div>
    );
  }

  const insights = [
    ...(validationShortlist?.insight_cards ?? []),
    ...(housekeepingResult?.insight_cards ?? []),
  ];

  const handleRunShortlist = () => {
    void runValidationShortlist({
      min_base_mean: minBaseMean,
      exclude_fragile: excludeFragile,
      functional_filter: classFilter,
    });
  };

  const handleRunHousekeeping = () => {
    const custom = customHkInput
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    void runHousekeepingCheck(custom);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="validation-view">
      {insights.length > 0 && (
        <InsightBanner
          cards={insights}
          title="Wet-Lab Validation & RT-qPCR Housekeeping Insights"
        />
      )}

      {/* Sub-Tabs */}
      <div className="panel">
        <div
          className="panel-header"
          style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'shortlist' ? 'btn-primary' : ''}`}
              onClick={() => setTab('shortlist')}
              data-testid="tab-validation-shortlist"
            >
              <TestTube2 size={11} />
              Monday-Morning Wet-Lab Shortlist
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'housekeeping' ? 'btn-primary' : ''}`}
              onClick={() => setTab('housekeeping')}
              data-testid="tab-housekeeping"
            >
              RT-qPCR Housekeeping Stability Checker
            </button>
          </div>

          {housekeepingResult && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {housekeepingResult.recommended_controls.length > 0 && (
                <span className="badge badge-success mono" data-testid="hk-recommended-badge">
                  Best Controls: {housekeepingResult.recommended_controls.slice(0, 3).join(', ')}
                </span>
              )}
              {housekeepingResult.unstable_controls.length > 0 && (
                <span className="badge badge-alert mono" data-testid="hk-unstable-badge">
                  Shifted/Unstable: {housekeepingResult.unstable_controls.join(', ')}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SHORTLIST TAB */}
      {tab === 'shortlist' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Min baseMean:
                  <input
                    type="number"
                    className="input mono"
                    style={{ width: 65 }}
                    value={minBaseMean}
                    onChange={(e) =>
                      setMinBaseMean(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={excludeFragile}
                    onChange={(e) => setExcludeFragile(e.target.checked)}
                  />
                  Exclude Fragile DEGs
                </label>
                <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                  {FUNCTIONAL_CLASSES.map((tag) => {
                    const active = classFilter.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                        onClick={() =>
                          setClassFilter((prev) =>
                            active ? prev.filter((t) => t !== tag) : [...prev, tag]
                          )
                        }
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                disabled={!deseqResult || Boolean(busyTask)}
                onClick={handleRunShortlist}
                data-testid="run-shortlist-btn"
              >
                <Play size={12} />
                Rank Validation Shortlist
              </button>
            </div>
          </div>

          <div className="panel" data-testid="validation-shortlist-table">
            <div className="panel-header">
              <span>
                Top Validation Candidates ({filteredCandidates.length} shown /{' '}
                {validationShortlist?.n_candidates_evaluated ?? 0} evaluated)
              </span>
            </div>
            <div style={{ maxHeight: 440, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Gene</th>
                    <th>Dir</th>
                    <th style={{ textAlign: 'right' }}>log₂FC</th>
                    <th style={{ textAlign: 'right' }}>padj</th>
                    <th style={{ textAlign: 'right' }}>baseMean</th>
                    <th style={{ textAlign: 'right' }}>CV%</th>
                    <th style={{ textAlign: 'right' }}>Score</th>
                    <th>Classes</th>
                    <th>Rationale</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCandidates.map((c) => (
                    <tr
                      key={c.gene_id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        void selectGeneForBeeswarm(c.symbol, true);
                        setActiveSection('differential');
                      }}
                    >
                      <td className="mono" style={{ fontWeight: 700 }}>
                        #{c.rank}
                      </td>
                      <td style={{ fontWeight: 700, fontStyle: 'italic' }}>
                        {c.symbol}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            c.direction === 'Up' ? 'badge-alert' : 'badge-info'
                          }`}
                        >
                          {c.direction}
                        </span>
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {c.log2FoldChange.toFixed(2)}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {c.padj.toExponential(2)}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {c.baseMean.toFixed(0)}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {c.within_group_cv_pct.toFixed(1)}%
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontWeight: 700 }}>
                        {c.composite_score.toFixed(2)}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                          {c.functional_classes.map((cls) => (
                            <span key={cls} className="badge badge-neutral">
                              {cls}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td style={{ fontSize: 11 }}>{c.rationale}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* HOUSEKEEPING TAB */}
      {tab === 'housekeeping' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
                <span style={{ fontWeight: 600 }}>Custom Reference Candidates:</span>
                <input
                  className="input mono"
                  style={{ flex: 1, maxWidth: 340 }}
                  placeholder="Optional extra symbols (e.g. UBC, YWHAZ, SDHA)"
                  value={customHkInput}
                  onChange={(e) => setCustomHkInput(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(busyTask)}
                  onClick={handleRunHousekeeping}
                  data-testid="run-housekeeping-btn"
                >
                  <Play size={12} />
                  Audit Housekeeping Stability
                </button>
                <ChartExportButtons
                  svgRef={hkRef}
                  filePrefix="housekeeping_stability"
                  styleConfig={phase2ChartStyles.housekeeping_stability}
                />
              </div>
            </div>
          </div>

          <ChartWorkspaceSplit
            defaultSplitPct={54}
            tableDrawerTitle={`RT-qPCR Reference Gene Audit (${
              housekeepingResult?.rows.length ?? 0
            } genes)`}
            chartPanel={
              <div className="panel split-workspace-chart-panel">
                <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <span>Housekeeping Stability Plot (CV% vs. |log₂FC|)</span>
                  <ChartZoomFocusControls showFocusToggle />
                </div>
                <div className="panel-body">
                  <div
                    className="figure-canvas-box"
                    data-testid="housekeeping-canvas"
                    data-zoom-mode={chartPreviewZoom}
                  >
                    <HousekeepingStabilityChart
                      ref={hkRef}
                      data={housekeepingResult}
                      options={housekeepingOptions}
                      style={phase2ChartStyles.housekeeping_stability}
                      onGeneClick={(row) => {
                        void selectGeneForBeeswarm(row.symbol, true);
                        setActiveSection('differential');
                      }}
                    />
                    <FigureCanvasBadge
                      styleConfig={phase2ChartStyles.housekeeping_stability}
                    />
                  </div>
                </div>
              </div>
            }
            tablePanel={
              <div className="panel" data-testid="housekeeping-table-panel">
                <div className="panel-header">
                  <span>RT-qPCR Reference Gene Audit</span>
                </div>
                <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Gene</th>
                        <th style={{ textAlign: 'right' }}>CV%</th>
                        <th style={{ textAlign: 'right' }}>log₂FC</th>
                        <th style={{ textAlign: 'right' }}>padj</th>
                        <th>Status</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(housekeepingResult?.rows ?? []).map((r) => (
                        <tr
                          key={r.symbol}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            if (r.found_in_dataset) {
                              void selectGeneForBeeswarm(r.symbol, true);
                              setActiveSection('differential');
                            }
                          }}
                        >
                          <td className="mono">{r.rank}</td>
                          <td style={{ fontWeight: 700, fontStyle: 'italic' }}>
                            {r.symbol}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {r.within_group_cv_pct.toFixed(1)}%
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {r.log2fc.toFixed(2)}
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            {r.padj.toExponential(2)}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                r.status === 'Recommended'
                                  ? 'badge-success'
                                  : r.status === 'Unstable'
                                  ? 'badge-alert'
                                  : 'badge-warning'
                              }`}
                            >
                              {r.status === 'Recommended' ? (
                                <CheckCircle2 size={10} />
                              ) : (
                                <AlertTriangle size={10} />
                              )}
                              {r.status}
                            </span>
                          </td>
                          <td style={{ fontSize: 10.5 }}>
                            {r.warning_message ?? (r.is_stable ? 'Invariant control' : '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            }
          />
        </div>
      )}
    </div>
  );
};
