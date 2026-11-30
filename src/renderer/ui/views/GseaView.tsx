import React, { useMemo, useRef, useState } from 'react';
import { FolderOpen, Layers, Network, Play, Search, Share2 } from 'lucide-react';
import { GseaRankingMetric, OraDirectionFilter } from '@shared/types';
import {
  CnetplotChart,
  EnrichmentMapChart,
  GSEADotplotChart,
  GSEAMountainChart,
  OraDotplotChart,
} from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from '../components/ChartExportButtons';
import { ChartWorkspaceSplit } from '../components/ChartWorkspaceSplit';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';
import { InsightBanner } from '../components/InsightBanner';

const RANKING_LABELS: Record<GseaRankingMetric, string> = {
  wald_stat: 'DESeq2 Wald stat',
  log2fc: 'log₂FC (raw)',
  log2fc_shrunk: 'log₂FC (shrunk)',
  signed_neg_log10_p: 'Signed −log₁₀(P)',
};

export const GseaView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const gseaParams = useSeqAnalystStore((s) => s.gseaParams);
  const gseaCollections = useSeqAnalystStore((s) => s.gseaCollections);
  const gseaResult = useSeqAnalystStore((s) => s.gseaResult);
  const gseaMountainCurves = useSeqAnalystStore((s) => s.gseaMountainCurves);
  const customGmtPath = useSeqAnalystStore((s) => s.customGmtPath);
  const selectedPathways = useSeqAnalystStore((s) => s.selectedPathways);
  const gseaDotplotOptions = useSeqAnalystStore((s) => s.gseaDotplotOptions);
  const gseaMountainOptions = useSeqAnalystStore((s) => s.gseaMountainOptions);
  const gseaCollapse = useSeqAnalystStore((s) => s.gseaCollapse);
  const gseaCollapseMode = useSeqAnalystStore((s) => s.gseaCollapseMode);
  const oraResult = useSeqAnalystStore((s) => s.oraResult);
  const enrichmentMapOptions = useSeqAnalystStore(
    (s) => s.enrichmentMapOptions
  );
  const cnetplotOptions = useSeqAnalystStore((s) => s.cnetplotOptions);
  const oraDotplotOptions = useSeqAnalystStore((s) => s.oraDotplotOptions);
  const activePathwaysTab = useSeqAnalystStore((s) => s.activePathwaysTab);
  const setActivePathwaysTab = useSeqAnalystStore(
    (s) => s.setActivePathwaysTab
  );
  const chartStyles = useSeqAnalystStore((s) => s.chartStyles);
  const phase2ChartStyles = useSeqAnalystStore((s) => s.phase2ChartStyles);
  const staleFlags = useSeqAnalystStore((s) => s.staleFlags);
  const busyTask = useSeqAnalystStore((s) => s.busyTask);

  const updateGseaParams = useSeqAnalystStore((s) => s.updateGseaParams);
  const setCustomGmtPath = useSeqAnalystStore((s) => s.setCustomGmtPath);
  const updateGseaDotplotOptions = useSeqAnalystStore(
    (s) => s.updateGseaDotplotOptions
  );
  const updateGseaMountainOptions = useSeqAnalystStore(
    (s) => s.updateGseaMountainOptions
  );
  const updateOraDotplotOptions = useSeqAnalystStore(
    (s) => s.updateOraDotplotOptions
  );
  const runGseaAnalysis = useSeqAnalystStore((s) => s.runGseaAnalysis);
  const runGseaCollapse = useSeqAnalystStore((s) => s.runGseaCollapse);
  const toggleGseaCollapseMode = useSeqAnalystStore(
    (s) => s.toggleGseaCollapseMode
  );
  const runOraAnalysis = useSeqAnalystStore((s) => s.runOraAnalysis);
  const loadMountainCurves = useSeqAnalystStore((s) => s.loadMountainCurves);
  const selectGeneForBeeswarm = useSeqAnalystStore(
    (s) => s.selectGeneForBeeswarm
  );
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);

  const activeGseaTab = useSeqAnalystStore((s) => s.activeGseaTab);
  const setActiveGseaTab = useSeqAnalystStore((s) => s.setActiveGseaTab);
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const [pathwaySearch, setPathwaySearch] = useState('');
  const dotplotRef = useRef<SVGSVGElement | null>(null);
  const mountainRef = useRef<SVGSVGElement | null>(null);
  const enrichmentMapRef = useRef<SVGSVGElement | null>(null);
  const cnetRef = useRef<SVGSVGElement | null>(null);
  const oraRef = useRef<SVGSVGElement | null>(null);

  const filteredPathways = useMemo(() => {
    if (!gseaResult) return [];
    const q = pathwaySearch.trim().toLowerCase();
    return gseaResult.pathways.filter((p) => {
      if (!q) return true;
      return (
        p.display_name.toLowerCase().includes(q) ||
        p.pathway_id.toLowerCase().includes(q)
      );
    });
  }, [gseaResult, pathwaySearch]);

  if (!datasetSummary || !deseqResult) {
    return (
      <div className="panel">
        <div className="panel-body">
          Run PyDESeq2 (or import external DE results) before running preranked
          GSEA.
        </div>
      </div>
    );
  }

  const activePathwayId =
    selectedPathways[0] ?? gseaResult?.pathways[0]?.pathway_id ?? null;
  const activePathwayRow = gseaResult?.pathways.find(
    (p) => p.pathway_id === activePathwayId
  );

  const mountainCurves = (
    gseaMountainOptions.mode === 'multi'
      ? selectedPathways.slice(0, 6)
      : activePathwayId
      ? [activePathwayId]
      : []
  )
    .map((id) => gseaMountainCurves[id])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const handleBrowseGmt = async () => {
    if (!window.seqanalyst) return;
    const files = await window.seqanalyst.openFileDialog({
      title: 'Select Custom .gmt / .gmt.gz Gene Set File',
      filters: [{ name: 'GMT Gene Sets', extensions: ['gmt', 'gz'] }],
      multiSelect: false,
    });
    if (files?.[0]) {
      setCustomGmtPath(files[0]);
    }
  };

  const handleSelectSinglePathway = (pathwayId: string) => {
    updateGseaMountainOptions({ mode: 'single', pathway_ids: [pathwayId] });
    void loadMountainCurves([pathwayId]);
  };

  const handleToggleMultiPathway = (pathwayId: string) => {
    const exists = selectedPathways.includes(pathwayId);
    const next = exists
      ? selectedPathways.filter((id) => id !== pathwayId)
      : [...selectedPathways, pathwayId].slice(0, 6);
    if (next.length > 0) {
      updateGseaMountainOptions({
        mode: next.length > 1 ? 'multi' : 'single',
        pathway_ids: next,
      });
      void loadMountainCurves(next);
    }
  };

  const pathwayInsights = [
    ...(gseaResult?.insight_cards ?? []),
    ...(gseaCollapse?.insight_cards ?? []),
    ...(oraResult?.insight_cards ?? []),
  ];

  const handleOpenCollapseTab = (tab: 'enrichment_map' | 'cnetplot') => {
    setActivePathwaysTab(tab);
    if (gseaResult && !gseaCollapse && !busyTask) {
      void runGseaCollapse();
    }
  };

  const handleOpenOraTab = () => {
    setActivePathwaysTab('ora');
    if (!oraResult && !busyTask) {
      void runOraAnalysis();
    }
  };

  const activeChartStyle =
    activePathwaysTab === 'gsea' && activeGseaTab === 'dotplot'
      ? chartStyles.gsea_dotplot
      : activePathwaysTab === 'gsea' && activeGseaTab === 'mountain'
      ? chartStyles.gsea_mountain
      : activePathwaysTab === 'enrichment_map'
      ? phase2ChartStyles.enrichment_map
      : activePathwaysTab === 'cnetplot'
      ? phase2ChartStyles.cnetplot
      : phase2ChartStyles.ora_dotplot;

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
          <span className="badge badge-info" data-testid="gsea-ranking-badge">
            Ranked by: {RANKING_LABELS[gseaParams.ranking_metric]}
          </span>

          <select
            className="select"
            value={gseaParams.ranking_metric}
            onChange={(e) =>
              updateGseaParams({
                ranking_metric: e.target.value as GseaRankingMetric,
              })
            }
            data-testid="gsea-ranking-select"
          >
            <option value="wald_stat">DESeq2 Wald stat (default)</option>
            <option value="log2fc">log₂FC</option>
            <option value="log2fc_shrunk">log₂FC (shrunk)</option>
            <option value="signed_neg_log10_p">Signed −log₁₀(P)</option>
          </select>

          <select
            className="select"
            value={gseaParams.collection_id}
            onChange={(e) => {
              setCustomGmtPath(null);
              updateGseaParams({ collection_id: e.target.value });
            }}
            data-testid="gsea-collection-select"
          >
            {gseaCollections.length > 0 ? (
              gseaCollections.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name} ({col.n_sets} sets)
                </option>
              ))
            ) : (
              <>
                <option value="human_hallmark">MSigDB Human Hallmark</option>
                <option value="human_go_bp">MSigDB Human GO BP</option>
                <option value="human_reactome">MSigDB Human Reactome</option>
                <option value="mouse_hallmark">MSigDB Mouse Hallmark</option>
              </>
            )}
          </select>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleBrowseGmt()}
          >
            <FolderOpen size={11} />
            {customGmtPath ? 'Custom GMT Loaded' : 'Custom .gmt...'}
          </button>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            FDR ≤
            <input
              type="number"
              className="input mono"
              style={{ width: 58 }}
              step="0.01"
              value={gseaParams.padj_cutoff}
              onChange={(e) =>
                updateGseaParams({
                  padj_cutoff: Math.max(0.001, Number(e.target.value) || 0.05),
                })
              }
            />
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            Perm:
            <input
              type="number"
              className="input mono"
              style={{ width: 64 }}
              step="500"
              min={100}
              value={gseaParams.n_perm}
              onChange={(e) =>
                updateGseaParams({
                  n_perm: Math.max(100, Number(e.target.value) || 2000),
                })
              }
            />
          </label>
        </div>

        <button
          type="button"
          className={`btn ${staleFlags.gsea || !gseaResult ? 'btn-primary' : ''}`}
          disabled={Boolean(busyTask)}
          onClick={() => void runGseaAnalysis()}
          data-testid="run-gsea-btn"
        >
          <Play size={12} />
          Run Multilevel GSEA
        </button>
      </div>
    </div>
  );

  const focusControls = (
    <>
      <span className="badge badge-info" data-testid="gsea-ranking-badge">
        Ranked by: {RANKING_LABELS[gseaParams.ranking_metric]}
      </span>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontWeight: 600 }}>Ranking Metric</span>
        <select
          className="select"
          value={gseaParams.ranking_metric}
          onChange={(e) =>
            updateGseaParams({
              ranking_metric: e.target.value as GseaRankingMetric,
            })
          }
          data-testid="gsea-ranking-select"
        >
          <option value="wald_stat">DESeq2 Wald stat (default)</option>
          <option value="log2fc">log₂FC</option>
          <option value="log2fc_shrunk">log₂FC (shrunk)</option>
          <option value="signed_neg_log10_p">Signed −log₁₀(P)</option>
        </select>
      </label>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontWeight: 600 }}>Gene Set Collection</span>
        <select
          className="select"
          value={gseaParams.collection_id}
          onChange={(e) => {
            setCustomGmtPath(null);
            updateGseaParams({ collection_id: e.target.value });
          }}
          data-testid="gsea-collection-select"
        >
          {gseaCollections.length > 0 ? (
            gseaCollections.map((col) => (
              <option key={col.id} value={col.id}>
                {col.name} ({col.n_sets} sets)
              </option>
            ))
          ) : (
            <>
              <option value="human_hallmark">MSigDB Human Hallmark</option>
              <option value="human_go_bp">MSigDB Human GO BP</option>
              <option value="human_reactome">MSigDB Human Reactome</option>
              <option value="mouse_hallmark">MSigDB Mouse Hallmark</option>
            </>
          )}
        </select>
      </label>

      <button
        type="button"
        className="btn btn-sm"
        onClick={() => void handleBrowseGmt()}
        style={{ justifyContent: 'center' }}
      >
        <FolderOpen size={11} />
        {customGmtPath ? 'Custom GMT Loaded' : 'Custom .gmt...'}
      </button>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 600 }}>FDR q ≤</span>
          <input
            type="number"
            className="input mono"
            style={{ width: 64 }}
            step="0.01"
            value={gseaParams.padj_cutoff}
            onChange={(e) =>
              updateGseaParams({
                padj_cutoff: Math.max(0.001, Number(e.target.value) || 0.05),
              })
            }
          />
        </div>
        <input
          type="range"
          min="0.005"
          max="0.25"
          step="0.005"
          value={Math.min(0.25, gseaParams.padj_cutoff)}
          onChange={(e) =>
            updateGseaParams({ padj_cutoff: Number(e.target.value) })
          }
          style={{ width: '100%' }}
        />
      </div>

      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 600 }}>Permutations</span>
        <input
          type="number"
          className="input mono"
          style={{ width: 72 }}
          step="500"
          min={100}
          value={gseaParams.n_perm}
          onChange={(e) =>
            updateGseaParams({
              n_perm: Math.max(100, Number(e.target.value) || 2000),
            })
          }
        />
      </label>

      <button
        type="button"
        className={`btn ${staleFlags.gsea || !gseaResult ? 'btn-primary' : ''}`}
        disabled={Boolean(busyTask)}
        onClick={() => void runGseaAnalysis()}
        data-testid="run-gsea-btn"
        style={{ justifyContent: 'center' }}
      >
        <Play size={12} />
        Run Multilevel GSEA
      </button>
    </>
  );

  const chartPanel = (
    <div className="panel split-workspace-chart-panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${
              activePathwaysTab === 'gsea' && activeGseaTab === 'dotplot'
                ? 'btn-primary'
                : ''
            }`}
            onClick={() => {
              setActivePathwaysTab('gsea');
              setActiveGseaTab('dotplot');
            }}
            data-testid="tab-gsea-dotplot"
          >
            GSEA Summary Dotplot
          </button>
          <button
            type="button"
            className={`btn btn-sm ${
              activePathwaysTab === 'gsea' && activeGseaTab === 'mountain'
                ? 'btn-primary'
                : ''
            }`}
            onClick={() => {
              setActivePathwaysTab('gsea');
              setActiveGseaTab('mountain');
            }}
            data-testid="tab-gsea-mountain"
          >
            GSEA Mountain / Enrichment Plot
          </button>
          <button
            type="button"
            className={`btn btn-sm ${
              activePathwaysTab === 'enrichment_map' ? 'btn-primary' : ''
            }`}
            onClick={() => handleOpenCollapseTab('enrichment_map')}
            data-testid="tab-enrichment-map"
          >
            <Network size={11} />
            EnrichmentMap
          </button>
          <button
            type="button"
            className={`btn btn-sm ${
              activePathwaysTab === 'cnetplot' ? 'btn-primary' : ''
            }`}
            onClick={() => handleOpenCollapseTab('cnetplot')}
            data-testid="tab-cnetplot"
          >
            <Share2 size={11} />
            cnetplot
          </button>
          <button
            type="button"
            className={`btn btn-sm ${
              activePathwaysTab === 'ora' ? 'btn-primary' : ''
            }`}
            onClick={handleOpenOraTab}
            data-testid="tab-ora"
          >
            Fisher ORA (Up/Down/All)
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {activePathwaysTab === 'gsea' && activeGseaTab === 'dotplot' ? (
            <>
              <button
                type="button"
                className={`btn btn-sm ${gseaCollapseMode ? 'btn-primary' : ''}`}
                disabled={!gseaResult || Boolean(busyTask)}
                onClick={() => void toggleGseaCollapseMode()}
                data-testid="gsea-collapse-toggle"
                title="Group overlapping pathways (>50% leading-edge Jaccard similarity) into Biological Themes"
              >
                <Layers size={11} />
                Collapse Redundant (&gt;50% Jaccard)
              </button>
              <select
                className="select"
                value={gseaDotplotOptions.direction_filter}
                onChange={(e) =>
                  updateGseaDotplotOptions({
                    direction_filter: e.target.value as 'Both' | 'Pos' | 'Neg',
                  })
                }
              >
                <option value="Both">Activated &amp; Suppressed</option>
                <option value="Pos">Activated Only (NES &gt; 0)</option>
                <option value="Neg">Suppressed Only (NES &lt; 0)</option>
              </select>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                Top N:
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 48 }}
                  min={3}
                  max={40}
                  value={gseaDotplotOptions.top_n}
                  onChange={(e) =>
                    updateGseaDotplotOptions({
                      top_n: Math.max(3, Number(e.target.value) || 15),
                    })
                  }
                />
              </label>
              <ChartZoomFocusControls showFocusToggle />
              <ChartExportButtons
                svgRef={dotplotRef}
                filePrefix="gsea_dotplot"
                styleConfig={chartStyles.gsea_dotplot}
              />
            </>
          ) : activePathwaysTab === 'gsea' && activeGseaTab === 'mountain' ? (
            <>
              <select
                className="select"
                value={gseaMountainOptions.mode}
                onChange={(e) =>
                  updateGseaMountainOptions({
                    mode: e.target.value as 'single' | 'multi',
                  })
                }
              >
                <option value="single">Single-Pathway (with callouts)</option>
                <option value="multi">Multi-Pathway Overlay (up to 6)</option>
              </select>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <input
                  type="checkbox"
                  checked={gseaMountainOptions.show_leading_edge_labels}
                  onChange={(e) =>
                    updateGseaMountainOptions({
                      show_leading_edge_labels: e.target.checked,
                    })
                  }
                />
                Leading-Edge Callouts
              </label>
              <ChartZoomFocusControls showFocusToggle />
              <ChartExportButtons
                svgRef={mountainRef}
                filePrefix="gsea_mountain"
                styleConfig={chartStyles.gsea_mountain}
              />
            </>
          ) : activePathwaysTab === 'enrichment_map' ? (
            <>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!gseaResult || Boolean(busyTask)}
                onClick={() => void runGseaCollapse()}
              >
                Recompute Themes &amp; Network
              </button>
              <ChartZoomFocusControls showFocusToggle />
              <ChartExportButtons
                svgRef={enrichmentMapRef}
                filePrefix="enrichment_map"
                styleConfig={phase2ChartStyles.enrichment_map}
              />
            </>
          ) : activePathwaysTab === 'cnetplot' ? (
            <>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!gseaResult || Boolean(busyTask)}
                onClick={() => void runGseaCollapse()}
              >
                Recompute cnetplot
              </button>
              <ChartZoomFocusControls showFocusToggle />
              <ChartExportButtons
                svgRef={cnetRef}
                filePrefix="cnetplot"
                styleConfig={phase2ChartStyles.cnetplot}
              />
            </>
          ) : (
            <>
              <select
                className="select"
                value={oraDotplotOptions.direction_filter}
                onChange={(e) => {
                  const dir = e.target.value as OraDirectionFilter;
                  updateOraDotplotOptions({ direction_filter: dir });
                  void runOraAnalysis(dir);
                }}
                data-testid="ora-direction-select"
              >
                <option value="All">All DEGs</option>
                <option value="Up">Up-regulated DEGs</option>
                <option value="Down">Down-regulated DEGs</option>
              </select>
              <select
                className="select"
                value={oraDotplotOptions.plot_mode}
                onChange={(e) =>
                  updateOraDotplotOptions({
                    plot_mode: e.target.value as 'dot' | 'bar',
                  })
                }
              >
                <option value="dot">Dotplot</option>
                <option value="bar">Barplot</option>
              </select>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={Boolean(busyTask)}
                onClick={() => void runOraAnalysis()}
                data-testid="run-ora-btn"
              >
                Run Fisher ORA
              </button>
              <ChartZoomFocusControls showFocusToggle />
              <ChartExportButtons
                svgRef={oraRef}
                filePrefix="ora_enrichment"
                styleConfig={phase2ChartStyles.ora_dotplot}
              />
            </>
          )}
        </div>
      </div>

      <div className="panel-body">
        <div
          className="figure-canvas-box"
          data-testid="gsea-figure-canvas"
          data-zoom-mode={chartPreviewZoom}
        >
          {activePathwaysTab === 'gsea' && activeGseaTab === 'dotplot' && (
            <GSEADotplotChart
              ref={dotplotRef}
              data={gseaResult}
              themes={gseaCollapse?.themes ?? null}
              options={{
                ...gseaDotplotOptions,
                collapse_redundant: gseaCollapseMode,
              }}
              style={chartStyles.gsea_dotplot}
              onPathwayClick={(pathway) => {
                handleSelectSinglePathway(pathway.pathway_id);
                setActiveGseaTab('mountain');
              }}
              onThemeClick={(theme) => {
                handleSelectSinglePathway(theme.representative_pathway_id);
                setActiveGseaTab('mountain');
              }}
            />
          )}
          {activePathwaysTab === 'gsea' && activeGseaTab === 'mountain' && (
            <GSEAMountainChart
              ref={mountainRef}
              data={gseaResult}
              curves={mountainCurves}
              options={gseaMountainOptions}
              style={chartStyles.gsea_mountain}
              onGeneClick={(sym) => {
                void selectGeneForBeeswarm(sym, true);
                setActiveSection('differential');
              }}
            />
          )}
          {activePathwaysTab === 'enrichment_map' && (
            <EnrichmentMapChart
              ref={enrichmentMapRef}
              data={gseaCollapse}
              options={enrichmentMapOptions}
              style={phase2ChartStyles.enrichment_map}
              onNodeClick={(node) => {
                setActivePathwaysTab('gsea');
                handleSelectSinglePathway(node.pathway_id);
                setActiveGseaTab('mountain');
              }}
            />
          )}
          {activePathwaysTab === 'cnetplot' && (
            <CnetplotChart
              ref={cnetRef}
              data={gseaCollapse}
              options={cnetplotOptions}
              style={phase2ChartStyles.cnetplot}
              onNodeClick={(node) => {
                if (node.node_type === 'gene') {
                  void selectGeneForBeeswarm(node.label, true);
                  setActiveSection('differential');
                }
              }}
            />
          )}
          {activePathwaysTab === 'ora' && (
            <OraDotplotChart
              ref={oraRef}
              data={oraResult}
              options={oraDotplotOptions}
              style={phase2ChartStyles.ora_dotplot}
            />
          )}
          <FigureCanvasBadge styleConfig={activeChartStyle} />
        </div>
      </div>
    </div>
  );

  const tablePanel = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Biological Themes Summary (when Collapse Redundant Pathways is active) */}
      {gseaCollapseMode && gseaCollapse && gseaCollapse.themes.length > 0 && (
        <div className="panel" data-testid="gsea-themes-panel">
          <div className="panel-header">
            <span>
              Collapsed Biological Themes ({gseaCollapse.n_themes} themes from{' '}
              {gseaCollapse.n_significant_input} sig • Jaccard ≥{' '}
              {gseaCollapse.jaccard_threshold.toFixed(2)})
            </span>
          </div>
          <div style={{ maxHeight: 210, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Biological Theme</th>
                  <th>Representative</th>
                  <th style={{ textAlign: 'right' }}>Sets</th>
                  <th style={{ textAlign: 'right' }}>NES</th>
                  <th style={{ textAlign: 'right' }}>FDR q</th>
                </tr>
              </thead>
              <tbody>
                {gseaCollapse.themes.map((t) => (
                  <tr
                    key={t.theme_id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setActivePathwaysTab('gsea');
                      handleSelectSinglePathway(t.representative_pathway_id);
                      setActiveGseaTab('mountain');
                    }}
                  >
                    <td style={{ fontWeight: 600 }}>{t.theme_name}</td>
                    <td>{t.representative_display_name}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {t.n_members}
                    </td>
                    <td
                      className="mono"
                      style={{
                        textAlign: 'right',
                        fontWeight: 700,
                        color: t.nes >= 0 ? '#b91c1c' : '#1d4ed8',
                      }}
                    >
                      {t.nes.toFixed(2)}
                    </td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {t.padj < 0.001 ? t.padj.toExponential(2) : t.padj.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ORA Results Table (when ORA tab is active) */}
      {activePathwaysTab === 'ora' && oraResult && (
        <div className="panel" data-testid="ora-table-panel">
          <div className="panel-header">
            <span>
              Fisher ORA ({oraResult.n_significant} sig /{' '}
              {oraResult.n_pathways_tested} tested • {oraResult.n_query_genes}{' '}
              {oraResult.direction_filter} DEGs)
            </span>
          </div>
          <div style={{ maxHeight: 260, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Pathway</th>
                  <th style={{ textAlign: 'right' }}>Overlap</th>
                  <th style={{ textAlign: 'right' }}>OR</th>
                  <th style={{ textAlign: 'right' }}>FDR q</th>
                  <th>Genes</th>
                </tr>
              </thead>
              <tbody>
                {oraResult.pathways.slice(0, 50).map((row) => (
                  <tr key={row.pathway_id}>
                    <td style={{ fontWeight: 600 }}>{row.display_name}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {row.overlap_count}/{row.pathway_size}
                    </td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {row.odds_ratio.toFixed(2)}
                    </td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {row.padj < 0.001 ? row.padj.toExponential(2) : row.padj.toFixed(4)}
                    </td>
                    <td className="mono" style={{ fontSize: 10.5 }}>
                      {row.overlap_genes.slice(0, 6).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pathways Table + Leading-Edge Gene Table */}
      {gseaResult ? (
        <>
          <div className="panel">
            <div className="panel-header" style={{ gap: 6, flexWrap: 'wrap' }}>
              <span>
                Pathways ({gseaResult.n_significant} sig /{' '}
                {gseaResult.n_pathways_tested})
              </span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Search size={12} />
                <input
                  className="input"
                  style={{ width: 155 }}
                  placeholder="Search pathways..."
                  value={pathwaySearch}
                  onChange={(e) => setPathwaySearch(e.target.value)}
                />
              </div>
            </div>
            <div style={{ maxHeight: 300, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 26 }}>Cmp</th>
                    <th>Pathway</th>
                    <th style={{ textAlign: 'right' }}>Size</th>
                    <th style={{ textAlign: 'right' }}>NES</th>
                    <th style={{ textAlign: 'right' }}>FDR q</th>
                    <th style={{ textAlign: 'right' }}>LE</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPathways.map((row) => {
                    const isPrimary = row.pathway_id === activePathwayId;
                    const inOverlay = selectedPathways.includes(row.pathway_id);
                    return (
                      <tr
                        key={row.pathway_id}
                        className={isPrimary ? 'selected-row' : undefined}
                        style={{ cursor: 'pointer' }}
                        onClick={() => handleSelectSinglePathway(row.pathway_id)}
                      >
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={inOverlay}
                            onChange={() => handleToggleMultiPathway(row.pathway_id)}
                            title="Include in multi-pathway Mountain overlay (max 6)"
                          />
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{row.display_name}</div>
                          <div
                            className="mono"
                            style={{ fontSize: 10, color: 'var(--text-muted)' }}
                          >
                            {row.pathway_id}
                          </div>
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {row.size}
                        </td>
                        <td
                          className="mono"
                          style={{
                            textAlign: 'right',
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            color: row.nes >= 0 ? '#b91c1c' : '#1d4ed8',
                          }}
                        >
                          {row.nes.toFixed(2)}
                        </td>
                        <td className="mono" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {row.padj < 0.001
                            ? row.padj.toExponential(2)
                            : row.padj.toFixed(4)}
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          {row.leading_edge_count}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <span>
                Leading-Edge Genes{' '}
                {activePathwayRow ? `(${activePathwayRow.leading_edge_count})` : ''}
              </span>
            </div>
            <div style={{ maxHeight: 220, overflowY: 'auto' }}>
              {!activePathwayRow ? (
                <div style={{ padding: 10, color: 'var(--text-muted)' }}>
                  Click any pathway row to inspect its leading-edge genes.
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Leading-Edge Symbol</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activePathwayRow.leading_edge_genes.map((gene, idx) => (
                      <tr key={gene}>
                        <td className="mono" style={{ color: 'var(--text-muted)' }}>
                          {idx + 1}
                        </td>
                        <td style={{ fontWeight: 600, fontStyle: 'italic' }}>
                          {gene}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              void selectGeneForBeeswarm(gene, true);
                              setActiveSection('differential');
                            }}
                          >
                            Beeswarm
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="panel">
          <div className="panel-body" style={{ color: 'var(--text-muted)' }}>
            Click <strong>Run Multilevel GSEA</strong> to rank enriched pathways and inspect leading-edge genes.
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {(gseaResult || oraResult) && <InsightBanner cards={pathwayInsights} />}
      <ChartWorkspaceSplit
        topControls={topControls}
        focusControls={focusControls}
        focusControlsTitle="GSEA Controls"
        chartPanel={chartPanel}
        tablePanel={tablePanel}
        tableDrawerTitle={`GSEA Pathways & Leading-Edge Table (${
          gseaResult ? `${gseaResult.n_significant} sig / ${gseaResult.n_pathways_tested}` : 'not run'
        })`}
        defaultSplitPct={56}
      />
    </div>
  );
};
