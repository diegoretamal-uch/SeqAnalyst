import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AnyChartTypeId,
  BeeswarmChartOptions,
  CellTypeResult,
  ChartStyleConfig,
  CnetplotOptions,
  CoexpressionResult,
  ContrastOverlapResult,
  DegHeatmapResult,
  DeseqDiagnosticsResult,
  DeseqResult,
  EnrichmentMapOptions,
  ExploratoryResult,
  GeneExpressionResult,
  GseaCollapseResult,
  GseaDotplotOptions,
  GseaMountainCurve,
  GseaMountainOptions,
  GseaResult,
  HealthScorecardResult,
  HeatmapChartOptions,
  HousekeepingChartOptions,
  HousekeepingResult,
  MaChartOptions,
  MechanismsActivityResult,
  MultiPanelLayoutSpec,
  MultiPanelPanelSlot,
  OraDotplotOptions,
  OraResult,
  OverlapChartOptions,
  PcaChartOptions,
  QuadrantChartOptions,
  QuadrantCompareResult,
  SalmonMappingChartOptions,
  SalmonSampleMappingStat,
  TfLollipopOptions,
  VolcanoChartOptions,
} from '@shared/types';
import { BeeswarmChart } from './BeeswarmChart';
import { CellTypeHeatmapChart } from './CellTypeHeatmapChart';
import { CompositeSlotProvider } from './ChartFrame';
import { CnetplotChart } from './CnetplotChart';
import { CoexpressionHeatmapChart } from './CoexpressionHeatmapChart';
import { ContaminationBarChart } from './ContaminationBarChart';
import { CooksBoxplotChart } from './CooksBoxplotChart';
import { DispersionMeanChart } from './DispersionMeanChart';
import { EnrichmentMapChart } from './EnrichmentMapChart';
import { GSEADotplotChart } from './GSEADotplotChart';
import { GSEAMountainChart } from './GSEAMountainChart';
import { HeatmapChart } from './HeatmapChart';
import { HousekeepingStabilityChart } from './HousekeepingStabilityChart';
import { MAPlotChart } from './MAPlotChart';
import { OraDotplotChart } from './OraDotplotChart';
import { OverlapVennUpsetChart } from './OverlapVennUpsetChart';
import { PCAChart } from './PCAChart';
import { PvalueHistogramChart } from './PvalueHistogramChart';
import { QuadrantScatterChart } from './QuadrantScatterChart';
import { SalmonMappingChart } from './SalmonMappingChart';
import { SexConcordanceChart } from './SexConcordanceChart';
import { SignalingActivityChart } from './SignalingActivityChart';
import { TfLollipopChart } from './TfLollipopChart';
import { VariancePartitioningChart } from './VariancePartitioningChart';
import { VolcanoChart } from './VolcanoChart';
import { getSvgChartCss, LIBERATION_SANS_FONT_STACK } from './fonts';
import { mmToPt } from './theme';

export const COMPOSER_JOURNAL_PRESETS: Array<{
  id: string;
  label: string;
  journal_preset: MultiPanelLayoutSpec['journal_preset'];
  width_mm: number;
  height_mm: number;
  panel_tag_style: MultiPanelLayoutSpec['panel_tag_style'];
}> = [
  {
    id: 'nature_single',
    label: 'Nature Single (89 mm)',
    journal_preset: 'nature_1col',
    width_mm: 89,
    height_mm: 120,
    panel_tag_style: 'lower_bold',
  },
  {
    id: 'nature_double',
    label: 'Nature Double (183 mm)',
    journal_preset: 'nature_2col',
    width_mm: 183,
    height_mm: 145,
    panel_tag_style: 'lower_bold',
  },
  {
    id: 'cell_double',
    label: 'Cell Full Width (174 mm)',
    journal_preset: 'cell_2col',
    width_mm: 174,
    height_mm: 145,
    panel_tag_style: 'upper_bold',
  },
  {
    id: 'science_double',
    label: 'Science Full Width (180 mm)',
    journal_preset: 'science_2col',
    width_mm: 180,
    height_mm: 145,
    panel_tag_style: 'upper_bold',
  },
];

export function createDefaultMultiPanelLayout(
  presetId: 'nature_single' | 'nature_double' | 'cell_double' | 'science_double' = 'nature_double'
): MultiPanelLayoutSpec {
  const preset =
    COMPOSER_JOURNAL_PRESETS.find((p) => p.id === presetId) ?? COMPOSER_JOURNAL_PRESETS[1];
  const w = preset.width_mm;
  const h = preset.height_mm;
  const isSingle = w <= 100;
  const pad = 2;

  const panels: MultiPanelPanelSlot[] = isSingle
    ? [
        {
          slot_id: 'slot-1',
          panel_tag: preset.panel_tag_style === 'lower_bold' ? 'a' : 'A',
          chart_type: 'volcano',
          x_mm: pad,
          y_mm: pad,
          width_mm: w - pad * 2,
          height_mm: Math.round((h - pad * 3) / 2),
        },
        {
          slot_id: 'slot-2',
          panel_tag: preset.panel_tag_style === 'lower_bold' ? 'b' : 'B',
          chart_type: 'gsea_dotplot',
          x_mm: pad,
          y_mm: Math.round((h - pad * 3) / 2) + pad * 2,
          width_mm: w - pad * 2,
          height_mm: Math.round((h - pad * 3) / 2),
        },
      ]
    : [
        {
          slot_id: 'slot-1',
          panel_tag: preset.panel_tag_style === 'lower_bold' ? 'a' : 'A',
          chart_type: 'pca',
          x_mm: pad,
          y_mm: pad,
          width_mm: Math.round((w - pad * 3) / 2),
          height_mm: Math.round((h - pad * 3) / 2),
        },
        {
          slot_id: 'slot-2',
          panel_tag: preset.panel_tag_style === 'lower_bold' ? 'b' : 'B',
          chart_type: 'volcano',
          x_mm: Math.round((w - pad * 3) / 2) + pad * 2,
          y_mm: pad,
          width_mm: Math.round((w - pad * 3) / 2),
          height_mm: Math.round((h - pad * 3) / 2),
        },
        {
          slot_id: 'slot-3',
          panel_tag: preset.panel_tag_style === 'lower_bold' ? 'c' : 'C',
          chart_type: 'gsea_dotplot',
          x_mm: pad,
          y_mm: Math.round((h - pad * 3) / 2) + pad * 2,
          width_mm: Math.round((w - pad * 3) / 2),
          height_mm: Math.round((h - pad * 3) / 2),
        },
        {
          slot_id: 'slot-4',
          panel_tag: preset.panel_tag_style === 'lower_bold' ? 'd' : 'D',
          chart_type: 'tf_lollipop',
          x_mm: Math.round((w - pad * 3) / 2) + pad * 2,
          y_mm: Math.round((h - pad * 3) / 2) + pad * 2,
          width_mm: Math.round((w - pad * 3) / 2),
          height_mm: Math.round((h - pad * 3) / 2),
        },
      ];

  return {
    layout_id: `layout_${preset.id}`,
    name: preset.label,
    journal_preset: preset.journal_preset,
    canvas_width_mm: w,
    canvas_height_mm: h,
    palette: 'npg',
    theme: 'nature_pubr',
    colorblind_mode: 'normal',
    dpi: 600,
    panel_tag_style: preset.panel_tag_style,
    panels,
  };
}

export function autoAssignPanelTags(
  panels: MultiPanelPanelSlot[],
  tagStyle: MultiPanelLayoutSpec['panel_tag_style']
): MultiPanelPanelSlot[] {
  return panels.map((slot, idx) => {
    const letter = String.fromCharCode(65 + (idx % 26));
    return {
      ...slot,
      panel_tag: tagStyle === 'lower_bold' ? letter.toLowerCase() : letter.toUpperCase(),
    };
  });
}

export function serializeCompositeLayoutSvg(
  svgElement: SVGSVGElement,
  layout: MultiPanelLayoutSpec,
  embeddedFontCss?: string
): string {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', `${layout.canvas_width_mm}mm`);
  clone.setAttribute('height', `${layout.canvas_height_mm}mm`);
  clone.removeAttribute('class');

  // Strip non-export gridlines if any
  clone.querySelectorAll('[data-composer-grid="true"]').forEach((el) => el.remove());

  let defs = clone.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    clone.insertBefore(defs, clone.firstChild);
  }
  const existing = defs.querySelector('style[data-seqanalyst-fonts="true"]');
  if (existing) existing.remove();

  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.setAttribute('type', 'text/css');
  styleEl.setAttribute('data-seqanalyst-fonts', 'true');
  styleEl.textContent = getSvgChartCss(embeddedFontCss);
  defs.insertBefore(styleEl, defs.firstChild);

  const serializer = new XMLSerializer();
  return `<?xml version="1.0" encoding="UTF-8"?>\n${serializer.serializeToString(clone)}`;
}

export interface MultiPanelDataBundle {
  exploratory?: ExploratoryResult | null;
  deseq?: DeseqResult | null;
  heatmap?: DegHeatmapResult | null;
  gsea?: GseaResult | null;
  gseaCurves?: GseaMountainCurve[];
  beeswarm?: GeneExpressionResult | null;
  healthScorecard?: HealthScorecardResult | null;
  deseqDiagnostics?: DeseqDiagnosticsResult | null;
  gseaCollapse?: GseaCollapseResult | null;
  ora?: OraResult | null;
  mechanisms?: MechanismsActivityResult | null;
  cellType?: CellTypeResult | null;
  coexpression?: CoexpressionResult | null;
  housekeeping?: HousekeepingResult | null;
  quadrant?: QuadrantCompareResult | null;
  overlap?: ContrastOverlapResult | null;
  pcaOptions?: Partial<PcaChartOptions>;
  maOptions?: Partial<MaChartOptions>;
  volcanoOptions?: Partial<VolcanoChartOptions>;
  heatmapOptions?: Partial<HeatmapChartOptions>;
  gseaDotplotOptions?: Partial<GseaDotplotOptions>;
  gseaMountainOptions?: Partial<GseaMountainOptions>;
  beeswarmOptions?: Partial<BeeswarmChartOptions>;
  quadrantOptions?: Partial<QuadrantChartOptions>;
  tfLollipopOptions?: Partial<TfLollipopOptions>;
  enrichmentMapOptions?: Partial<EnrichmentMapOptions>;
  cnetplotOptions?: Partial<CnetplotOptions>;
  oraDotplotOptions?: Partial<OraDotplotOptions>;
  housekeepingOptions?: Partial<HousekeepingChartOptions>;
  overlapOptions?: Partial<OverlapChartOptions>;
  salmonMappingStats?: SalmonSampleMappingStat[] | null;
  salmonMappingOptions?: Partial<SalmonMappingChartOptions>;
}

export interface MultiPanelComposerProps {
  layout: MultiPanelLayoutSpec;
  data: MultiPanelDataBundle;
  selectedSlotId?: string | null;
  interactive?: boolean;
  showGrid?: boolean;
  onSelectSlot?: (slotId: string | null) => void;
  onChangeLayout?: (next: MultiPanelLayoutSpec) => void;
  className?: string;
}

function renderSlotChart(
  chartType: AnyChartTypeId,
  style: Partial<ChartStyleConfig>,
  data: MultiPanelDataBundle
): React.ReactNode {
  switch (chartType) {
    case 'pca':
      return <PCAChart data={data.exploratory ?? null} options={data.pcaOptions} style={style} />;
    case 'ma':
      return <MAPlotChart data={data.deseq ?? null} options={data.maOptions} style={style} />;
    case 'volcano':
      return <VolcanoChart data={data.deseq ?? null} options={data.volcanoOptions} style={style} />;
    case 'heatmap':
      return (
        <HeatmapChart
          data={data.heatmap ?? null}
          exploratoryData={data.exploratory ?? null}
          options={data.heatmapOptions}
          style={style}
        />
      );
    case 'gsea_dotplot':
      return (
        <GSEADotplotChart
          data={data.gsea ?? null}
          themes={data.gseaCollapse?.themes ?? null}
          options={data.gseaDotplotOptions}
          style={style}
        />
      );
    case 'gsea_mountain':
      return (
        <GSEAMountainChart
          data={data.gsea ?? null}
          curves={data.gseaCurves ?? Object.values(data.gsea?.top_curves ?? {})}
          options={data.gseaMountainOptions}
          style={style}
        />
      );
    case 'beeswarm':
      return <BeeswarmChart data={data.beeswarm ?? null} options={data.beeswarmOptions} style={style} />;
    case 'sex_concordance':
      return <SexConcordanceChart data={data.healthScorecard?.sex_concordance ?? null} style={style} />;
    case 'contamination_bar':
      return <ContaminationBarChart data={data.healthScorecard?.contamination ?? null} style={style} />;
    case 'variance_partitioning':
      return (
        <VariancePartitioningChart
          data={data.healthScorecard?.variance_partitioning ?? null}
          style={style}
        />
      );
    case 'dispersion_mean':
      return (
        <DispersionMeanChart
          data={data.deseqDiagnostics ?? data.healthScorecard?.de_diagnostics ?? null}
          style={style}
        />
      );
    case 'cooks_boxplot':
      return (
        <CooksBoxplotChart
          data={data.deseqDiagnostics ?? data.healthScorecard?.de_diagnostics ?? null}
          style={style}
        />
      );
    case 'pvalue_histogram':
      return (
        <PvalueHistogramChart
          data={data.deseqDiagnostics ?? data.healthScorecard?.de_diagnostics ?? null}
          style={style}
        />
      );
    case 'tf_lollipop':
      return <TfLollipopChart data={data.mechanisms ?? null} options={data.tfLollipopOptions} style={style} />;
    case 'signaling_activity':
      return <SignalingActivityChart data={data.mechanisms ?? null} style={style} />;
    case 'enrichment_map':
      return <EnrichmentMapChart data={data.gseaCollapse ?? null} options={data.enrichmentMapOptions} style={style} />;
    case 'cnetplot':
      return <CnetplotChart data={data.gseaCollapse ?? null} options={data.cnetplotOptions} style={style} />;
    case 'ora_dotplot':
      return <OraDotplotChart data={data.ora ?? null} options={data.oraDotplotOptions} style={style} />;
    case 'celltype_heatmap':
      return <CellTypeHeatmapChart data={data.cellType ?? null} style={style} />;
    case 'coexpression_trait':
      return <CoexpressionHeatmapChart data={data.coexpression ?? null} style={style} />;
    case 'housekeeping_stability':
      return (
        <HousekeepingStabilityChart
          data={data.housekeeping ?? null}
          options={data.housekeepingOptions}
          style={style}
        />
      );
    case 'quadrant_scatter':
      return <QuadrantScatterChart data={data.quadrant ?? null} options={data.quadrantOptions} style={style} />;
    case 'upset_venn':
      return <OverlapVennUpsetChart data={data.overlap ?? null} options={data.overlapOptions} style={style} />;
    case 'salmon_mapping_qc':
      return (
        <SalmonMappingChart
          data={data.salmonMappingStats ?? null}
          options={data.salmonMappingOptions}
          style={style}
        />
      );
    default:
      return null;
  }
}

export const MultiPanelComposer = React.forwardRef<SVGSVGElement, MultiPanelComposerProps>(
  function MultiPanelComposer(
    {
      layout,
      data,
      selectedSlotId,
      interactive = true,
      showGrid = false,
      onSelectSlot,
      onChangeLayout,
      className,
    },
    ref
  ) {
    const rawId = useId().replace(/:/g, '');
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [dragOverSlotId, setDragOverSlotId] = useState<string | null>(null);
    const [draggedSlotId, setDraggedSlotId] = useState<string | null>(null);

    const dragStateRef = useRef<{
      slotId: string;
      mode: 'move' | 'resize';
      startX: number;
      startY: number;
      origXMm: number;
      origYMm: number;
      origWMm: number;
      origHMm: number;
    } | null>(null);

    const canvasWMm = Math.max(40, layout.canvas_width_mm || 183);
    const canvasHMm = Math.max(40, layout.canvas_height_mm || 120);
    const totalWPt = mmToPt(canvasWMm);
    const totalHPt = mmToPt(canvasHMm);

    const handlePointerMove = useCallback(
      (ev: PointerEvent) => {
        const drag = dragStateRef.current;
        const el = containerRef.current;
        if (!drag || !el || !onChangeLayout) return;

        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const dxMm = ((ev.clientX - drag.startX) / rect.width) * canvasWMm;
        const dyMm = ((ev.clientY - drag.startY) / rect.height) * canvasHMm;

        const nextPanels = layout.panels.map((slot) => {
          if (slot.slot_id !== drag.slotId) return slot;
          if (drag.mode === 'move') {
            const nx = Math.round(Math.max(0, Math.min(canvasWMm - slot.width_mm, drag.origXMm + dxMm)));
            const ny = Math.round(Math.max(0, Math.min(canvasHMm - slot.height_mm, drag.origYMm + dyMm)));
            return { ...slot, x_mm: nx, y_mm: ny };
          }
          const nw = Math.round(Math.max(30, Math.min(canvasWMm - slot.x_mm, drag.origWMm + dxMm)));
          const nh = Math.round(Math.max(30, Math.min(canvasHMm - slot.y_mm, drag.origHMm + dyMm)));
          return { ...slot, width_mm: nw, height_mm: nh };
        });
        onChangeLayout({ ...layout, panels: nextPanels });
      },
      [layout, canvasWMm, canvasHMm, onChangeLayout]
    );

    const handlePointerUp = useCallback(() => {
      dragStateRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    }, [handlePointerMove]);

    useEffect(() => {
      return () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
      };
    }, [handlePointerMove, handlePointerUp]);

    const startSlotDrag = (
      ev: React.PointerEvent,
      slot: MultiPanelPanelSlot,
      mode: 'move' | 'resize'
    ) => {
      if (!interactive || !onChangeLayout) return;
      ev.stopPropagation();
      ev.preventDefault();
      onSelectSlot?.(slot.slot_id);
      dragStateRef.current = {
        slotId: slot.slot_id,
        mode,
        startX: ev.clientX,
        startY: ev.clientY,
        origXMm: slot.x_mm,
        origYMm: slot.y_mm,
        origWMm: slot.width_mm,
        origHMm: slot.height_mm,
      };
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
    };

    const swapPanelPositions = (sourceId: string, targetId: string) => {
      if (!onChangeLayout || sourceId === targetId) return;
      const srcIdx = layout.panels.findIndex((p) => p.slot_id === sourceId);
      const tgtIdx = layout.panels.findIndex((p) => p.slot_id === targetId);
      if (srcIdx < 0 || tgtIdx < 0) return;

      const src = layout.panels[srcIdx];
      const tgt = layout.panels[tgtIdx];
      const next = [...layout.panels];
      // Swap geometry & order so tags stay sequential a, b, c...
      next[srcIdx] = {
        ...tgt,
        x_mm: src.x_mm,
        y_mm: src.y_mm,
        width_mm: src.width_mm,
        height_mm: src.height_mm,
      };
      next[tgtIdx] = {
        ...src,
        x_mm: tgt.x_mm,
        y_mm: tgt.y_mm,
        width_mm: tgt.width_mm,
        height_mm: tgt.height_mm,
      };
      onChangeLayout({
        ...layout,
        panels: autoAssignPanelTags(next, layout.panel_tag_style),
      });
    };

    const tagPreset = layout.panel_tag_style === 'lower_bold' ? 'nature_2col' : 'cell_2col';

    return (
      <div
        ref={containerRef}
        className={['seqanalyst-chart-paper', className].filter(Boolean).join(' ')}
        data-multi-panel-composer="true"
        data-canvas-width-mm={canvasWMm}
        data-canvas-height-mm={canvasHMm}
        style={
          {
            position: 'relative',
            width: `var(--seqanalyst-paper-w, ${canvasWMm}mm)`,
            maxWidth: 'var(--seqanalyst-paper-max-w, 100%)',
            aspectRatio: `${canvasWMm} / ${canvasHMm}`,
            backgroundColor: '#FFFFFF',
            border: interactive ? '1px solid #CBD5E1' : undefined,
            userSelect: interactive ? 'none' : undefined,
            '--chart-w-mm': `${canvasWMm}mm`,
            '--chart-h-mm': `${canvasHMm}mm`,
            '--chart-aspect': (canvasWMm / canvasHMm).toFixed(4),
          } as React.CSSProperties
        }
        onClick={() => interactive && onSelectSlot?.(null)}
      >
        <svg
          ref={ref}
          id={`seqanalyst-composer-${rawId}`}
          className="seqanalyst-composite-figure"
          data-layout-id={layout.layout_id}
          data-width-mm={canvasWMm}
          data-height-mm={canvasHMm}
          viewBox={`0 0 ${totalWPt.toFixed(2)} ${totalHPt.toFixed(2)}`}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            fontFamily: LIBERATION_SANS_FONT_STACK,
          }}
        >
          <defs>
            <style type="text/css" data-seqanalyst-fonts="true">
              {getSvgChartCss()}
            </style>
          </defs>

          {/* Pure white figure canvas */}
          <rect
            data-bg-rect="true"
            x={0}
            y={0}
            width={totalWPt}
            height={totalHPt}
            fill="#FFFFFF"
          />

          {/* Live-linked child chart panels */}
          {layout.panels.map((slot, idx) => {
            const fallbackTag = String.fromCharCode(65 + (idx % 26));
            const rawTag = slot.panel_tag || fallbackTag;
            const formattedTag =
              layout.panel_tag_style === 'lower_bold'
                ? rawTag.toLowerCase()
                : rawTag.toUpperCase();

            const slotStyle: Partial<ChartStyleConfig> = {
              ...slot.style_override,
              theme: slot.style_override?.theme ?? layout.theme,
              palette: slot.style_override?.palette ?? layout.palette,
              colorblind_mode: slot.style_override?.colorblind_mode ?? layout.colorblind_mode,
              dpi: layout.dpi,
              journal_preset: tagPreset,
              width_mm: Math.max(30, slot.width_mm),
              height_mm: Math.max(30, slot.height_mm),
              show_panel_label: true,
              panel_label: formattedTag,
              custom_title: slot.title_override ?? slot.style_override?.custom_title ?? null,
            };

            return (
              <CompositeSlotProvider
                key={slot.slot_id}
                placement={{
                  xPt: mmToPt(slot.x_mm),
                  yPt: mmToPt(slot.y_mm),
                  widthPt: mmToPt(Math.max(30, slot.width_mm)),
                  heightPt: mmToPt(Math.max(30, slot.height_mm)),
                }}
              >
                {renderSlotChart(slot.chart_type, slotStyle, data)}
              </CompositeSlotProvider>
            );
          })}
        </svg>

        {/* Interactive mm-grid & drag/resize overlay (not part of exported <svg>) */}
        {interactive && (
          <div
            data-composer-overlay="true"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              backgroundImage: showGrid
                ? `linear-gradient(to right, rgba(59,130,246,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(59,130,246,0.12) 1px, transparent 1px)`
                : undefined,
              backgroundSize: showGrid
                ? `${(10 / canvasWMm) * 100}% ${(10 / canvasHMm) * 100}%`
                : undefined,
            }}
          >
            {layout.panels.map((slot) => {
              const isSelected = selectedSlotId === slot.slot_id;
              const isDragTarget = dragOverSlotId === slot.slot_id;
              return (
                <div
                  key={`ov-${slot.slot_id}`}
                  data-slot-id={slot.slot_id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverSlotId(slot.slot_id);
                  }}
                  onDragLeave={() => setDragOverSlotId(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverSlotId(null);
                    const src = draggedSlotId || e.dataTransfer.getData('text/plain');
                    if (src) swapPanelPositions(src, slot.slot_id);
                    setDraggedSlotId(null);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSlot?.(slot.slot_id);
                  }}
                  onPointerDown={(e) => startSlotDrag(e, slot, 'move')}
                  style={{
                    position: 'absolute',
                    left: `${(slot.x_mm / canvasWMm) * 100}%`,
                    top: `${(slot.y_mm / canvasHMm) * 100}%`,
                    width: `${(slot.width_mm / canvasWMm) * 100}%`,
                    height: `${(slot.height_mm / canvasHMm) * 100}%`,
                    pointerEvents: 'auto',
                    cursor: onChangeLayout ? 'move' : 'pointer',
                    border: isDragTarget
                      ? '2px dashed #10B981'
                      : isSelected
                        ? '1.5px solid #2563EB'
                        : '1px dashed rgba(107,114,128,0.35)',
                    boxSizing: 'border-box',
                  }}
                >
                  {onChangeLayout && (
                    <div
                      title="Drag onto another panel to swap order"
                      draggable
                      onPointerDown={(e) => e.stopPropagation()}
                      onDragStart={(e) => {
                        setDraggedSlotId(slot.slot_id);
                        e.dataTransfer.setData('text/plain', slot.slot_id);
                      }}
                      style={{
                        position: 'absolute',
                        top: 2,
                        right: 4,
                        fontSize: 9,
                        fontWeight: 600,
                        color: isSelected ? '#1D4ED8' : '#4B5563',
                        backgroundColor: 'rgba(255,255,255,0.9)',
                        border: '1px solid rgba(156,163,175,0.5)',
                        padding: '0 4px',
                        borderRadius: 2,
                        cursor: 'grab',
                      }}
                    >
                      {`⋮⋮ ${slot.panel_tag}: ${slot.width_mm}×${slot.height_mm}mm`}
                    </div>
                  )}
                  {!onChangeLayout && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 2,
                        right: 4,
                        fontSize: 9,
                        fontWeight: 600,
                        color: isSelected ? '#1D4ED8' : '#6B7280',
                        backgroundColor: 'rgba(255,255,255,0.85)',
                        padding: '0 3px',
                        borderRadius: 2,
                        pointerEvents: 'none',
                      }}
                    >
                      {`${slot.panel_tag}: ${slot.width_mm}×${slot.height_mm}mm`}
                    </span>
                  )}
                  {onChangeLayout && (
                    <div
                      title="Drag to resize panel"
                      onPointerDown={(e) => startSlotDrag(e, slot, 'resize')}
                      style={{
                        position: 'absolute',
                        right: -3,
                        bottom: -3,
                        width: 9,
                        height: 9,
                        backgroundColor: isSelected ? '#2563EB' : '#6B7280',
                        border: '1px solid #FFFFFF',
                        cursor: 'nwse-resize',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);
