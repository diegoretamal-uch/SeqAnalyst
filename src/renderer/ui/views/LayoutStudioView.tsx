import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileSpreadsheet,
  LayoutGrid,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  AnyChartTypeId,
  ChartThemeId,
  ColorblindMode,
  JournalPresetId,
  PALETTES,
  PaletteId,
} from '@shared/types';
import {
  autoAssignPanelTags,
  MultiPanelComposer,
  MultiPanelDataBundle,
  serializeCompositeLayoutSvg,
} from '@charts/index';
import { sidecarApi } from '@store/apiClient';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import {
  ChartZoomFocusControls,
  FigureCanvasBadge,
} from '../components/ChartZoomFocusControls';

const ALL_CHART_CHOICES: Array<{ id: AnyChartTypeId; label: string }> = [
  { id: 'pca', label: 'PCA + Scree' },
  { id: 'ma', label: 'MA-Plot' },
  { id: 'volcano', label: 'Volcano Plot' },
  { id: 'heatmap', label: 'Clustered DEG Heatmap' },
  { id: 'gsea_dotplot', label: 'GSEA Dotplot' },
  { id: 'gsea_mountain', label: 'GSEA Mountain' },
  { id: 'beeswarm', label: 'Gene Beeswarm' },
  { id: 'sex_concordance', label: 'Sex Concordance' },
  { id: 'contamination_bar', label: 'Contamination Bar' },
  { id: 'variance_partitioning', label: 'Variance Partitioning' },
  { id: 'dispersion_mean', label: 'Dispersion-Mean' },
  { id: 'cooks_boxplot', label: "Cook's Boxplot" },
  { id: 'pvalue_histogram', label: 'P-value Histogram' },
  { id: 'tf_lollipop', label: 'Upstream TF Lollipop' },
  { id: 'signaling_activity', label: '14-Pathway Signaling' },
  { id: 'enrichment_map', label: 'EnrichmentMap Network' },
  { id: 'cnetplot', label: 'cnetplot Bipartite' },
  { id: 'ora_dotplot', label: 'ORA Dotplot' },
  { id: 'celltype_heatmap', label: 'Cell-Type Heatmap' },
  { id: 'coexpression_trait', label: 'Co-Expression Modules' },
  { id: 'housekeeping_stability', label: 'Housekeeping Stability' },
  { id: 'quadrant_scatter', label: '4-Quadrant Scatter' },
  { id: 'upset_venn', label: 'Venn / UpSet Overlap' },
  { id: 'salmon_mapping_qc', label: 'Salmon Mapping QC' },
];

export const LayoutStudioView: React.FC = () => {
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const chartPreviewZoom = useSeqAnalystStore((s) => s.chartPreviewZoom);
  const multiPanelLayouts = useSeqAnalystStore((s) => s.multiPanelLayouts);
  const activeLayoutId = useSeqAnalystStore((s) => s.activeLayoutId);
  const setActiveLayoutId = useSeqAnalystStore((s) => s.setActiveLayoutId);
  const addMultiPanelLayout = useSeqAnalystStore((s) => s.addMultiPanelLayout);
  const updateMultiPanelLayout = useSeqAnalystStore(
    (s) => s.updateMultiPanelLayout
  );
  const updateLayoutSlot = useSeqAnalystStore((s) => s.updateLayoutSlot);
  const addLayoutSlot = useSeqAnalystStore((s) => s.addLayoutSlot);
  const removeLayoutSlot = useSeqAnalystStore((s) => s.removeLayoutSlot);
  const reorderLayoutSlots = useSeqAnalystStore((s) => s.reorderLayoutSlots);
  const setToastMessage = useSeqAnalystStore((s) => s.setToastMessage);
  const setErrorBanner = useSeqAnalystStore((s) => s.setErrorBanner);

  // Data bundle for live multi-panel preview
  const exploratoryResult = useSeqAnalystStore((s) => s.exploratoryResult);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const degHeatmapResult = useSeqAnalystStore((s) => s.degHeatmapResult);
  const gseaResult = useSeqAnalystStore((s) => s.gseaResult);
  const gseaMountainCurves = useSeqAnalystStore((s) => s.gseaMountainCurves);
  const beeswarmExpression = useSeqAnalystStore((s) => s.beeswarmExpression);
  const healthScorecard = useSeqAnalystStore((s) => s.healthScorecard);
  const deseqDiagnostics = useSeqAnalystStore((s) => s.deseqDiagnostics);
  const gseaCollapse = useSeqAnalystStore((s) => s.gseaCollapse);
  const oraResult = useSeqAnalystStore((s) => s.oraResult);
  const mechanismsActivity = useSeqAnalystStore((s) => s.mechanismsActivity);
  const cellTypeResult = useSeqAnalystStore((s) => s.cellTypeResult);
  const coexpressionResult = useSeqAnalystStore((s) => s.coexpressionResult);
  const housekeepingResult = useSeqAnalystStore((s) => s.housekeepingResult);
  const quadrantResult = useSeqAnalystStore((s) => s.quadrantResult);
  const overlapResult = useSeqAnalystStore((s) => s.overlapResult);

  const pcaOptions = useSeqAnalystStore((s) => s.pcaOptions);
  const maOptions = useSeqAnalystStore((s) => s.maOptions);
  const volcanoOptions = useSeqAnalystStore((s) => s.volcanoOptions);
  const heatmapOptions = useSeqAnalystStore((s) => s.heatmapOptions);
  const gseaDotplotOptions = useSeqAnalystStore((s) => s.gseaDotplotOptions);
  const gseaMountainOptions = useSeqAnalystStore((s) => s.gseaMountainOptions);
  const beeswarmOptions = useSeqAnalystStore((s) => s.beeswarmOptions);
  const quadrantOptions = useSeqAnalystStore((s) => s.quadrantOptions);
  const tfLollipopOptions = useSeqAnalystStore((s) => s.tfLollipopOptions);
  const enrichmentMapOptions = useSeqAnalystStore(
    (s) => s.enrichmentMapOptions
  );
  const cnetplotOptions = useSeqAnalystStore((s) => s.cnetplotOptions);
  const oraDotplotOptions = useSeqAnalystStore((s) => s.oraDotplotOptions);
  const housekeepingOptions = useSeqAnalystStore((s) => s.housekeepingOptions);
  const overlapOptions = useSeqAnalystStore((s) => s.overlapOptions);
  const salmonMappingStats = useSeqAnalystStore((s) => s.salmonMappingStats);
  const salmonMappingOptions = useSeqAnalystStore((s) => s.salmonMappingOptions);
  const selectedGenes = useSeqAnalystStore((s) => s.selectedGenes);

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [exporting, setExporting] = useState(false);

  const composerRef = useRef<SVGSVGElement | null>(null);

  const activeLayout =
    multiPanelLayouts.find((l) => l.layout_id === activeLayoutId) ??
    multiPanelLayouts[0];

  const mountainCurvesList = gseaMountainOptions.pathway_ids
    .map((id) => gseaMountainCurves[id])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const dataBundle: MultiPanelDataBundle = {
    exploratory: exploratoryResult,
    deseq: deseqResult,
    heatmap: degHeatmapResult,
    gsea: gseaResult,
    gseaCurves: mountainCurvesList,
    beeswarm: beeswarmExpression,
    healthScorecard,
    deseqDiagnostics,
    gseaCollapse,
    ora: oraResult,
    mechanisms: mechanismsActivity,
    cellType: cellTypeResult,
    coexpression: coexpressionResult,
    housekeeping: housekeepingResult,
    quadrant: quadrantResult,
    overlap: overlapResult,
    pcaOptions,
    maOptions,
    volcanoOptions,
    heatmapOptions,
    gseaDotplotOptions,
    gseaMountainOptions,
    beeswarmOptions,
    quadrantOptions,
    tfLollipopOptions,
    enrichmentMapOptions,
    cnetplotOptions,
    oraDotplotOptions,
    housekeepingOptions,
    overlapOptions,
    salmonMappingStats:
      salmonMappingStats.length > 0
        ? salmonMappingStats
        : datasetSummary?.salmon_mapping_stats ?? null,
    salmonMappingOptions,
  };

  const applyJournalPresetToLayout = (presetId: JournalPresetId) => {
    if (!activeLayout) return;
    const isUpper = presetId.startsWith('cell') || presetId.startsWith('science');
    const tagStyle = isUpper ? 'upper_bold' : 'lower_bold';
    const widthMm =
      presetId === 'nature_1col'
        ? 89
        : presetId === 'nature_1_5col'
        ? 120
        : presetId === 'nature_2col'
        ? 183
        : presetId === 'cell_1col'
        ? 85
        : presetId === 'cell_2col'
        ? 174
        : presetId === 'science_1col'
        ? 55
        : presetId === 'science_2col'
        ? 180
        : activeLayout.canvas_width_mm;

    updateMultiPanelLayout(activeLayout.layout_id, {
      journal_preset: presetId,
      canvas_width_mm: widthMm,
      panel_tag_style: tagStyle,
      panels: autoAssignPanelTags(activeLayout.panels, tagStyle),
    });
  };

  const handleExportComposite = async (format: 'svg' | 'pdf' | 'png') => {
    if (!composerRef.current || !activeLayout) {
      setErrorBanner('Composite layout canvas is not rendered yet.');
      return;
    }
    setExporting(true);
    try {
      const svgString = serializeCompositeLayoutSvg(
        composerRef.current,
        activeLayout
      );
      const defaultName = `${activeLayout.name.replace(/[^\w.-]+/g, '_')}.${format}`;
      if (window.seqanalyst) {
        const outPath = await window.seqanalyst.saveFileDialog({
          title: `Export Multi-Panel Figure (${format.toUpperCase()})`,
          defaultPath: defaultName,
          filters: [{ name: `${format.toUpperCase()} File`, extensions: [format] }],
        });
        if (!outPath) return;
        if (format === 'svg') {
          const res = await window.seqanalyst.writeTextFile(outPath, svgString);
          if (!res.ok) throw new Error(res.error || 'SVG write failed');
          setToastMessage(`Exported Composite SVG → ${res.path}`);
        } else if (format === 'pdf') {
          const res = await window.seqanalyst.exportVectorPdf(
            svgString,
            outPath,
            activeLayout.canvas_width_mm,
            activeLayout.canvas_height_mm
          );
          if (!res.ok) throw new Error(res.error || 'Vector PDF export failed');
          setToastMessage(`Exported Composite Vector PDF → ${res.path}`);
        } else {
          const res = await window.seqanalyst.exportRasterImage(
            svgString,
            outPath,
            'png',
            activeLayout.canvas_width_mm,
            activeLayout.canvas_height_mm,
            activeLayout.dpi
          );
          if (!res.ok) throw new Error(res.error || 'PNG export failed');
          setToastMessage(`Exported Composite ${activeLayout.dpi} DPI PNG → ${res.path}`);
        }
      } else if (format === 'svg') {
        const blob = new Blob([svgString], {
          type: 'image/svg+xml;charset=utf-8',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleExportSourceData = async () => {
    if (!datasetSummary || !activeLayout) return;
    let outPath = `/tmp/${activeLayout.layout_id}_Source_Data.xlsx`;
    if (window.seqanalyst) {
      const picked = await window.seqanalyst.saveFileDialog({
        title: 'Save Multi-Panel Layout Source Data (.xlsx)',
        defaultPath: `${activeLayout.name.replace(/[^\w.-]+/g, '_')}_Source_Data.xlsx`,
        filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }],
      });
      if (!picked) return;
      outPath = picked;
    }
    setExporting(true);
    try {
      const res = await sidecarApi.exportLayoutSourceData({
        dataset_id: datasetSummary.dataset_id,
        analysis_id: deseqResult?.analysis_id ?? null,
        gsea_id: gseaResult?.gsea_id ?? null,
        output_path: outPath,
        layout: activeLayout,
        custom_genes: selectedGenes,
      });
      setToastMessage(
        `Exported Layout Source Data (${res.sheet_names.length} sheets) → ${res.xlsx_path}`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  if (!activeLayout) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="layout-studio-view">
      {/* Top Toolbar */}
      <div className="panel">
        <div
          className="panel-header"
          style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <LayoutGrid size={14} />
              Multi-Panel Figure Composer (Layout Studio)
            </span>
            <select
              className="select"
              value={activeLayout.layout_id}
              onChange={(e) => setActiveLayoutId(e.target.value)}
              data-testid="layout-selector"
            >
              {multiPanelLayouts.map((l) => (
                <option key={l.layout_id} value={l.layout_id}>
                  {l.name} ({l.canvas_width_mm}×{l.canvas_height_mm} mm)
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => addMultiPanelLayout('nature_2col')}
            >
              + New Nature 183mm
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => addMultiPanelLayout('cell_2col')}
            >
              + New Cell 174mm
            </button>
          </div>

          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={exporting}
              onClick={() => void handleExportComposite('svg')}
              data-testid="layout-export-svg-btn"
            >
              <Download size={11} />
              Export SVG
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={exporting}
              onClick={() => void handleExportComposite('pdf')}
              data-testid="layout-export-pdf-btn"
            >
              Export Vector PDF
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={exporting}
              onClick={() => void handleExportComposite('png')}
              data-testid="layout-export-png-btn"
            >
              Export {activeLayout.dpi} DPI PNG
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={exporting || !datasetSummary}
              onClick={() => void handleExportSourceData()}
              data-testid="layout-export-xlsx-btn"
            >
              <FileSpreadsheet size={11} />
              Source Data .xlsx
            </button>
          </div>
        </div>

        {/* Synchronized Style & Journal Presets */}
        <div
          className="panel-body"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            background: 'var(--bg-surface-muted)',
          }}
        >
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Journal Preset:
            <select
              className="select"
              value={activeLayout.journal_preset}
              onChange={(e) =>
                applyJournalPresetToLayout(e.target.value as JournalPresetId)
              }
              data-testid="layout-journal-preset"
            >
              <option value="nature_1col">Nature Single (89 mm)</option>
              <option value="nature_2col">Nature Double (183 mm)</option>
              <option value="cell_2col">Cell Full (174 mm)</option>
              <option value="science_2col">Science Full (180 mm)</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            W(mm):
            <input
              type="number"
              className="input mono"
              style={{ width: 58 }}
              value={activeLayout.canvas_width_mm}
              onChange={(e) =>
                updateMultiPanelLayout(activeLayout.layout_id, {
                  canvas_width_mm: Math.max(50, Number(e.target.value) || 183),
                })
              }
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            H(mm):
            <input
              type="number"
              className="input mono"
              style={{ width: 58 }}
              value={activeLayout.canvas_height_mm}
              onChange={(e) =>
                updateMultiPanelLayout(activeLayout.layout_id, {
                  canvas_height_mm: Math.max(50, Number(e.target.value) || 135),
                })
              }
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Palette:
            <select
              className="select"
              value={activeLayout.palette}
              onChange={(e) =>
                updateMultiPanelLayout(activeLayout.layout_id, {
                  palette: e.target.value as PaletteId,
                })
              }
            >
              {Object.entries(PALETTES).map(([id, pal]) => (
                <option key={id} value={id}>
                  {pal.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Theme:
            <select
              className="select"
              value={activeLayout.theme}
              onChange={(e) =>
                updateMultiPanelLayout(activeLayout.layout_id, {
                  theme: e.target.value as ChartThemeId,
                })
              }
            >
              <option value="nature_pubr">Nature / pubr</option>
              <option value="cell_cowplot">Cell / cowplot</option>
              <option value="science_aaas">Science / AAAS</option>
              <option value="ggplot2_bw">theme_bw</option>
              <option value="theme_minimal">theme_minimal</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            CVD:
            <select
              className="select"
              value={activeLayout.colorblind_mode}
              onChange={(e) =>
                updateMultiPanelLayout(activeLayout.layout_id, {
                  colorblind_mode: e.target.value as ColorblindMode,
                })
              }
            >
              <option value="normal">Normal</option>
              <option value="deuteranopia">Deuteranopia</option>
              <option value="protanopia">Protanopia</option>
              <option value="grayscale">Grayscale</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Tags:
            <select
              className="select"
              value={activeLayout.panel_tag_style}
              onChange={(e) => {
                const tagStyle = e.target.value as 'lower_bold' | 'upper_bold';
                updateMultiPanelLayout(activeLayout.layout_id, {
                  panel_tag_style: tagStyle,
                  panels: autoAssignPanelTags(activeLayout.panels, tagStyle),
                });
              }}
            >
              <option value="lower_bold">a, b, c (Nature)</option>
              <option value="upper_bold">A, B, C (Cell/Science)</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => setShowGrid(e.target.checked)}
            />
            mm Grid
          </label>
        </div>
      </div>

      {/* Main 2-column Composer + Slot Inspector */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(320px, 360px) 1fr',
          gap: 10,
          alignItems: 'start',
        }}
      >
        {/* Left: Slot List & Geometry Editor */}
        <div className="panel">
          <div className="panel-header">
            <span>Panel Slots ({activeLayout.panels.length})</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                addLayoutSlot(activeLayout.layout_id, { chart_type: 'volcano' })
              }
              data-testid="add-layout-slot-btn"
            >
              <Plus size={11} />
              Add Panel
            </button>
          </div>
          <div
            className="panel-body"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              maxHeight: 540,
              overflowY: 'auto',
            }}
          >
            {activeLayout.panels.map((slot, idx) => {
              const isSelected = slot.slot_id === selectedSlotId;
              return (
                <div
                  key={slot.slot_id}
                  onClick={() => setSelectedSlotId(slot.slot_id)}
                  style={{
                    border: isSelected
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-chrome)',
                    background: isSelected
                      ? 'var(--bg-selected)'
                      : 'var(--bg-surface-muted)',
                    padding: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <input
                        className="input mono"
                        style={{ width: 28, fontWeight: 700, textAlign: 'center' }}
                        value={slot.panel_tag}
                        onChange={(e) =>
                          updateLayoutSlot(activeLayout.layout_id, slot.slot_id, {
                            panel_tag: e.target.value,
                          })
                        }
                      />
                      <select
                        className="select"
                        style={{ width: 175 }}
                        value={slot.chart_type}
                        onChange={(e) =>
                          updateLayoutSlot(activeLayout.layout_id, slot.slot_id, {
                            chart_type: e.target.value as AnyChartTypeId,
                          })
                        }
                      >
                        {ALL_CHART_CHOICES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: 'flex', gap: 2 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          reorderLayoutSlots(activeLayout.layout_id, idx, idx - 1);
                        }}
                        title="Move up"
                      >
                        <ArrowUp size={10} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={idx === activeLayout.panels.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          reorderLayoutSlots(activeLayout.layout_id, idx, idx + 1);
                        }}
                        title="Move down"
                      >
                        <ArrowDown size={10} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeLayoutSlot(activeLayout.layout_id, slot.slot_id);
                        }}
                        title="Remove panel slot"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>
                  <div
                    className="mono"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, 1fr)',
                      gap: 4,
                      fontSize: 10.5,
                    }}
                  >
                    <label>
                      X:
                      <input
                        type="number"
                        className="input mono"
                        style={{ width: '100%' }}
                        value={slot.x_mm}
                        onChange={(e) =>
                          updateLayoutSlot(activeLayout.layout_id, slot.slot_id, {
                            x_mm: Number(e.target.value) || 0,
                          })
                        }
                      />
                    </label>
                    <label>
                      Y:
                      <input
                        type="number"
                        className="input mono"
                        style={{ width: '100%' }}
                        value={slot.y_mm}
                        onChange={(e) =>
                          updateLayoutSlot(activeLayout.layout_id, slot.slot_id, {
                            y_mm: Number(e.target.value) || 0,
                          })
                        }
                      />
                    </label>
                    <label>
                      W:
                      <input
                        type="number"
                        className="input mono"
                        style={{ width: '100%' }}
                        value={slot.width_mm}
                        onChange={(e) =>
                          updateLayoutSlot(activeLayout.layout_id, slot.slot_id, {
                            width_mm: Math.max(20, Number(e.target.value) || 40),
                          })
                        }
                      />
                    </label>
                    <label>
                      H:
                      <input
                        type="number"
                        className="input mono"
                        style={{ width: '100%' }}
                        value={slot.height_mm}
                        onChange={(e) =>
                          updateLayoutSlot(activeLayout.layout_id, slot.slot_id, {
                            height_mm: Math.max(20, Number(e.target.value) || 40),
                          })
                        }
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Live Multi-Panel Canvas */}
        <div className="panel">
          <div className="panel-header" style={{ flexWrap: 'wrap', gap: 6 }}>
            <span>
              Live Multi-Panel Preview ({activeLayout.canvas_width_mm} ×{' '}
              {activeLayout.canvas_height_mm} mm • Drag panels or resize corners)
            </span>
            <ChartZoomFocusControls />
          </div>
          <div className="panel-body">
            <div
              className="figure-canvas-box"
              data-testid="layout-composer-canvas"
              data-zoom-mode={chartPreviewZoom}
              style={{ minHeight: 460 }}
            >
              <MultiPanelComposer
                ref={composerRef}
                layout={activeLayout}
                data={dataBundle}
                selectedSlotId={selectedSlotId}
                interactive
                showGrid={showGrid}
                onSelectSlot={setSelectedSlotId}
                onChangeLayout={(next) =>
                  updateMultiPanelLayout(activeLayout.layout_id, next)
                }
              />
              <FigureCanvasBadge
                widthMm={activeLayout.canvas_width_mm}
                heightMm={activeLayout.canvas_height_mm}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
