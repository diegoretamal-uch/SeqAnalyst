import React, { useRef } from 'react';
import { Eye, Layers, Palette } from 'lucide-react';
import {
  ChartStyleConfig,
  ChartThemeId,
  ChartTypeId,
  ColorblindMode,
  ColormapId,
  JOURNAL_PRESETS,
  JournalPresetId,
  PALETTES,
  PaletteId,
  Phase3ChartTypeId,
} from '@shared/types';
import {
  BeeswarmChart,
  GSEADotplotChart,
  GSEAMountainChart,
  HeatmapChart,
  MAPlotChart,
  PCAChart,
  SalmonMappingChart,
  VolcanoChart,
} from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { ChartExportButtons } from '../components/ChartExportButtons';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';

const CHART_LABELS: Array<{ id: ChartTypeId | Phase3ChartTypeId; label: string }> = [
  { id: 'pca', label: '1. PCA' },
  { id: 'ma', label: '2. MA-Plot' },
  { id: 'volcano', label: '3. Volcano' },
  { id: 'heatmap', label: '4. Heatmap' },
  { id: 'gsea_dotplot', label: '5. GSEA Dotplot' },
  { id: 'gsea_mountain', label: '6. GSEA Mountain' },
  { id: 'beeswarm', label: '7. Beeswarm' },
  { id: 'salmon_mapping_qc', label: '8. Salmon Mapping QC' },
];

export const FigureStudioView: React.FC = () => {
  const activeStudioChart = useSeqAnalystStore((s) => s.activeStudioChart);
  const setActiveStudioChart = useSeqAnalystStore((s) => s.setActiveStudioChart);
  const chartStyles = useSeqAnalystStore((s) => s.chartStyles);
  const phase3ChartStyles = useSeqAnalystStore((s) => s.phase3ChartStyles);
  const setChartStyle = useSeqAnalystStore((s) => s.setChartStyle);
  const setPhase3ChartStyle = useSeqAnalystStore((s) => s.setPhase3ChartStyle);
  const applyStyleToAllCharts = useSeqAnalystStore(
    (s) => s.applyStyleToAllCharts
  );
  const applyJournalPreset = useSeqAnalystStore((s) => s.applyJournalPreset);
  const setToastMessage = useSeqAnalystStore((s) => s.setToastMessage);
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const chartFocusMode = useSeqAnalystStore((s) => s.chartFocusMode);

  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const pipelineRunSummary = useSeqAnalystStore((s) => s.pipelineRunSummary);
  const exploratoryResult = useSeqAnalystStore((s) => s.exploratoryResult);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const degHeatmapResult = useSeqAnalystStore((s) => s.degHeatmapResult);
  const gseaResult = useSeqAnalystStore((s) => s.gseaResult);
  const gseaCollapse = useSeqAnalystStore((s) => s.gseaCollapse);
  const gseaMountainCurves = useSeqAnalystStore((s) => s.gseaMountainCurves);
  const beeswarmExpression = useSeqAnalystStore((s) => s.beeswarmExpression);
  const salmonMappingStats = useSeqAnalystStore((s) => s.salmonMappingStats);

  const pcaOptions = useSeqAnalystStore((s) => s.pcaOptions);
  const maOptions = useSeqAnalystStore((s) => s.maOptions);
  const volcanoOptions = useSeqAnalystStore((s) => s.volcanoOptions);
  const heatmapOptions = useSeqAnalystStore((s) => s.heatmapOptions);
  const gseaDotplotOptions = useSeqAnalystStore((s) => s.gseaDotplotOptions);
  const gseaMountainOptions = useSeqAnalystStore((s) => s.gseaMountainOptions);
  const beeswarmOptions = useSeqAnalystStore((s) => s.beeswarmOptions);
  const salmonMappingOptions = useSeqAnalystStore((s) => s.salmonMappingOptions);

  const studioSvgRef = useRef<SVGSVGElement | null>(null);
  const style =
    activeStudioChart === 'salmon_mapping_qc'
      ? phase3ChartStyles.salmon_mapping_qc
      : chartStyles[activeStudioChart];

  const mappingStats =
    salmonMappingStats.length > 0
      ? salmonMappingStats
      : datasetSummary?.salmon_mapping_stats ??
        pipelineRunSummary?.mapping_stats ??
        null;

  const updateStudioStyle = (patch: Partial<ChartStyleConfig>) => {
    if (activeStudioChart === 'salmon_mapping_qc') {
      setPhase3ChartStyle('salmon_mapping_qc', patch);
    } else {
      setChartStyle(activeStudioChart, patch);
    }
  };

  const applyStudioJournalPreset = (presetId: JournalPresetId) => {
    if (activeStudioChart === 'salmon_mapping_qc') {
      const preset = JOURNAL_PRESETS[presetId];
      const nextLabel =
        preset.panel_label_case === 'upper'
          ? style.panel_label.toUpperCase()
          : style.panel_label.toLowerCase();
      setPhase3ChartStyle('salmon_mapping_qc', {
        journal_preset: presetId,
        width_mm: preset.width_mm,
        height_mm: preset.height_mm,
        panel_label: nextLabel,
      });
    } else {
      applyJournalPreset(activeStudioChart, presetId);
    }
  };

  const mountainCurves = gseaMountainOptions.pathway_ids
    .map((id) => gseaMountainCurves[id])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const handleApplyAll = () => {
    const {
      theme,
      palette,
      colormap,
      colorblind_mode,
      font_family,
      axis_title_pt,
      tick_label_pt,
      axis_line_pt,
      dpi,
      show_gridlines,
      legend_position,
    } = style;
    applyStyleToAllCharts({
      theme,
      palette,
      colormap,
      colorblind_mode,
      font_family,
      axis_title_pt,
      tick_label_pt,
      axis_line_pt,
      dpi,
      show_gridlines,
      legend_position,
    });
    setToastMessage('Applied typography, palette, and theme to all 8 figures.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Chart Tabs */}
      <div className="panel">
        <div
          className="panel-header"
          style={{ flexWrap: 'wrap', gap: 6, justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {CHART_LABELS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`btn btn-sm ${
                  activeStudioChart === c.id ? 'btn-primary' : ''
                }`}
                onClick={() => setActiveStudioChart(c.id)}
                data-testid={`studio-chart-${c.id}`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <ChartZoomFocusControls showFocusToggle />
            <ChartExportButtons
              svgRef={studioSvgRef}
              filePrefix={`seqanalyst_${activeStudioChart}`}
              styleConfig={style}
            />
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'stretch',
            minHeight: 540,
            height: 'calc(100vh - 178px)',
          }}
        >
          {/* Left: Drafting Mat Publication Canvas */}
          <div
            className="panel-body figure-studio-stage"
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              padding: 6,
            }}
          >
            <div
              className="figure-canvas-box"
              style={{
                flex: 1,
                minHeight: 420,
                ['--figure-max-scale' as string]: chartFocusMode ? '2.75' : '2.45',
              }}
              data-testid="figure-studio-canvas"
              data-zoom-mode={chartPreviewZoom}
            >
              {activeStudioChart === 'pca' && (
                <PCAChart
                  ref={studioSvgRef}
                  data={exploratoryResult}
                  options={pcaOptions}
                  style={style}
                />
              )}
              {activeStudioChart === 'ma' && (
                <MAPlotChart
                  ref={studioSvgRef}
                  data={deseqResult}
                  options={maOptions}
                  style={style}
                />
              )}
              {activeStudioChart === 'volcano' && (
                <VolcanoChart
                  ref={studioSvgRef}
                  data={deseqResult}
                  options={volcanoOptions}
                  style={style}
                />
              )}
              {activeStudioChart === 'heatmap' && (
                <HeatmapChart
                  ref={studioSvgRef}
                  data={degHeatmapResult}
                  exploratoryData={exploratoryResult}
                  options={heatmapOptions}
                  style={style}
                />
              )}
              {activeStudioChart === 'gsea_dotplot' && (
                <GSEADotplotChart
                  ref={studioSvgRef}
                  data={gseaResult}
                  themes={gseaCollapse?.themes ?? null}
                  options={gseaDotplotOptions}
                  style={style}
                />
              )}
              {activeStudioChart === 'gsea_mountain' && (
                <GSEAMountainChart
                  ref={studioSvgRef}
                  data={gseaResult}
                  curves={mountainCurves}
                  options={gseaMountainOptions}
                  style={style}
                />
              )}
              {activeStudioChart === 'beeswarm' && (
                <BeeswarmChart
                  ref={studioSvgRef}
                  data={beeswarmExpression}
                  options={beeswarmOptions}
                  style={style}
                />
              )}
              {activeStudioChart === 'salmon_mapping_qc' && (
                <SalmonMappingChart
                  ref={studioSvgRef}
                  data={mappingStats}
                  options={salmonMappingOptions}
                  style={style}
                />
              )}
              <FigureCanvasBadge styleConfig={style} />
            </div>
          </div>

          {/* Right: Live Styling Inspector (hidden in Focus mode) */}
          {!chartFocusMode && (
            <div
              className="panel-body"
              style={{
                width: 310,
                minWidth: 280,
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                background: 'var(--bg-surface-muted)',
                borderLeft: '1px solid var(--border-chrome)',
                overflowY: 'auto',
              }}
            >
          {/* Theme & Palette */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Palette size={12} />
              Theme &amp; Palette
            </div>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span>Theme</span>
              <select
                className="select"
                style={{ width: 145 }}
                value={style.theme}
                onChange={(e) =>
                  updateStudioStyle({
                    theme: e.target.value as ChartThemeId,
                  })
                }
                data-testid="studio-theme-select"
              >
                <option value="nature_pubr">Nature / theme_pubr</option>
                <option value="cell_cowplot">Cell / cowplot</option>
                <option value="science_aaas">Science / AAAS</option>
                <option value="ggplot2_bw">ggplot2 theme_bw</option>
                <option value="theme_minimal">theme_minimal</option>
              </select>
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span>Palette</span>
              <select
                className="select"
                style={{ width: 145 }}
                value={style.palette}
                onChange={(e) =>
                  updateStudioStyle({
                    palette: e.target.value as PaletteId,
                  })
                }
                data-testid="studio-palette-select"
              >
                {Object.entries(PALETTES).map(([id, pal]) => (
                  <option key={id} value={id}>
                    {pal.name}
                  </option>
                ))}
              </select>
            </label>
            <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
              {PALETTES[style.palette].categorical.slice(0, 7).map((hex) => (
                <span
                  key={hex}
                  title={hex}
                  style={{
                    width: 14,
                    height: 14,
                    background: hex,
                    border: '1px solid rgba(0,0,0,0.2)',
                    display: 'inline-block',
                  }}
                />
              ))}
            </div>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span>Colormap</span>
              <select
                className="select"
                style={{ width: 145 }}
                value={style.colormap}
                onChange={(e) =>
                  updateStudioStyle({
                    colormap: e.target.value as ColormapId,
                  })
                }
              >
                <option value="RdYlBu_r">RdYlBu_r (Diverging)</option>
                <option value="RdBu_r">RdBu_r (Diverging)</option>
                <option value="Viridis">Viridis (Sequential)</option>
                <option value="Magma">Magma</option>
                <option value="Plasma">Plasma</option>
                <option value="Cividis">Cividis</option>
              </select>
            </label>
          </div>

          {/* Journal Column Presets & Dimensions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Layers size={12} />
              Journal Width &amp; Panel
            </div>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span>Preset</span>
              <select
                className="select"
                style={{ width: 150 }}
                value={style.journal_preset}
                onChange={(e) =>
                  applyStudioJournalPreset(e.target.value as JournalPresetId)
                }
                data-testid="studio-journal-preset"
              >
                {Object.entries(JOURNAL_PRESETS).map(([id, preset]) => (
                  <option key={id} value={id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
                W(mm):
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 58 }}
                  min={40}
                  max={300}
                  value={style.width_mm}
                  onChange={(e) =>
                    updateStudioStyle({
                      journal_preset: 'custom',
                      width_mm: Math.max(40, Number(e.target.value) || 120),
                    })
                  }
                />
              </label>
              <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
                H(mm):
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 58 }}
                  min={40}
                  max={300}
                  value={style.height_mm}
                  onChange={(e) =>
                    updateStudioStyle({
                      journal_preset: 'custom',
                      height_mm: Math.max(40, Number(e.target.value) || 90),
                    })
                  }
                />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={style.show_panel_label}
                  onChange={(e) =>
                    updateStudioStyle({
                      show_panel_label: e.target.checked,
                    })
                  }
                />
                Panel Tag
              </label>
              <input
                className="input mono"
                style={{ width: 42 }}
                value={style.panel_label}
                onChange={(e) =>
                  updateStudioStyle({
                    panel_label: e.target.value,
                  })
                }
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                DPI:
                <select
                  className="select"
                  value={style.dpi}
                  onChange={(e) =>
                    updateStudioStyle({
                      dpi: Number(e.target.value) as 300 | 600 | 1200,
                    })
                  }
                >
                  <option value={300}>300</option>
                  <option value={600}>600</option>
                  <option value={1200}>1200</option>
                </select>
              </label>
            </div>
          </div>

          {/* Colorblindness Simulator & Typography */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Eye size={12} />
              Colorblindness &amp; Axes
            </div>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span>Simulator</span>
              <select
                className="select"
                style={{ width: 145 }}
                value={style.colorblind_mode}
                onChange={(e) =>
                  updateStudioStyle({
                    colorblind_mode: e.target.value as ColorblindMode,
                  })
                }
                data-testid="studio-colorblind-select"
              >
                <option value="normal">Normal Vision</option>
                <option value="deuteranopia">Deuteranopia (Red-Green)</option>
                <option value="protanopia">Protanopia (Red-Weak)</option>
                <option value="grayscale">Grayscale Print</option>
              </select>
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 3 }}>
                Title pt:
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 48 }}
                  step="0.5"
                  min={5}
                  max={16}
                  value={style.axis_title_pt}
                  onChange={(e) =>
                    updateStudioStyle({
                      axis_title_pt: Number(e.target.value) || 8,
                    })
                  }
                />
              </label>
              <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 3 }}>
                Tick pt:
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 48 }}
                  step="0.5"
                  min={4}
                  max={14}
                  value={style.tick_label_pt}
                  onChange={(e) =>
                    updateStudioStyle({
                      tick_label_pt: Number(e.target.value) || 7,
                    })
                  }
                />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="checkbox"
                  checked={style.show_gridlines}
                  onChange={(e) =>
                    updateStudioStyle({
                      show_gridlines: e.target.checked,
                    })
                  }
                />
                Gridlines
              </label>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleApplyAll}
              >
                Apply to All 8 Charts
              </button>
            </div>
          </div>

          {/* Title & Legend */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontWeight: 700 }}>Title &amp; Legend</div>
            <input
              className="input"
              placeholder="Optional custom figure title..."
              value={style.custom_title ?? ''}
              onChange={(e) =>
                updateStudioStyle({
                  custom_title: e.target.value || null,
                })
              }
            />
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span>Legend</span>
              <select
                className="select"
                style={{ width: 135 }}
                value={style.legend_position}
                onChange={(e) =>
                  updateStudioStyle({
                    legend_position: e.target.value as
                      | 'right'
                      | 'top'
                      | 'bottom'
                      | 'none',
                  })
                }
              >
                <option value="right">Right</option>
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="none">Hidden</option>
              </select>
            </label>
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Font: {style.font_family} • Axis {style.axis_line_pt} pt
            </div>
          </div>
        </div>
          )}
        </div>
      </div>
    </div>
  );
};
