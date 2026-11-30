import React, { createContext, useContext, useEffect, useId } from 'react';
import { AnyChartTypeId, ChartStyleConfig } from '@shared/types';
import { ensureDocumentFontsLoaded, getSvgChartCss, LIBERATION_SANS_FONT_STACK } from './fonts';
import { COLORBLIND_MATRIX_VALUES } from './palettes';
import {
  CHART_THEMES,
  ChartThemeSpec,
  resolveChartDimensionsPt,
  resolvePanelTag,
  resolveStyleConfig,
} from './theme';
import { formatTickValue, linearMap } from './axes';

export interface CompositeSlotPlacement {
  xPt: number;
  yPt: number;
  widthPt: number;
  heightPt: number;
}

const CompositeSlotContext = createContext<CompositeSlotPlacement | null>(null);

export function CompositeSlotProvider({
  placement,
  children,
}: {
  placement: CompositeSlotPlacement;
  children: React.ReactNode;
}) {
  return <CompositeSlotContext.Provider value={placement}>{children}</CompositeSlotContext.Provider>;
}

export function useIsCompositeSvgSlot(): boolean {
  return useContext(CompositeSlotContext) !== null;
}

export interface PlotBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ChartFrameProps {
  chartType: AnyChartTypeId;
  style?: Partial<ChartStyleConfig>;
  className?: string;
  children: (ctx: {
    style: ChartStyleConfig;
    theme: ChartThemeSpec;
    widthPt: number;
    heightPt: number;
    clipId: string;
    filterAttr: string | undefined;
  }) => React.ReactNode;
  extraDefs?: React.ReactNode;
  overlayCanvas?: React.ReactNode;
}

export const ChartFrame = React.forwardRef<SVGSVGElement, ChartFrameProps>(
  function ChartFrame({ chartType, style: partialStyle, className, children, extraDefs, overlayCanvas }, ref) {
    const rawId = useId().replace(/:/g, '');
    const clipId = `seqanalyst-clip-${rawId}`;
    const cvdFilterId = `seqanalyst-cvd-${rawId}`;
    const compositeSlot = useContext(CompositeSlotContext);

    useEffect(() => {
      ensureDocumentFontsLoaded();
    }, []);

    const style = resolveStyleConfig(partialStyle);
    const theme = CHART_THEMES[style.theme] ?? CHART_THEMES.nature_pubr;
    const { widthMm, heightMm, widthPt, heightPt } = resolveChartDimensionsPt(style);
    const panelTag = resolvePanelTag(style.journal_preset, style.panel_label);
    const filterAttr = style.colorblind_mode !== 'normal' ? `url(#${cvdFilterId})` : undefined;

    const svgNode = (
      <svg
        ref={ref}
        className={compositeSlot ? undefined : 'seqanalyst-chart'}
        data-chart-type={chartType}
        data-width-mm={widthMm}
        data-height-mm={heightMm}
        x={compositeSlot ? compositeSlot.xPt.toFixed(2) : undefined}
        y={compositeSlot ? compositeSlot.yPt.toFixed(2) : undefined}
        width={compositeSlot ? compositeSlot.widthPt.toFixed(2) : undefined}
        height={compositeSlot ? compositeSlot.heightPt.toFixed(2) : undefined}
        viewBox={`0 0 ${widthPt.toFixed(2)} ${heightPt.toFixed(2)}`}
        style={
          compositeSlot
            ? { fontFamily: style.font_family || LIBERATION_SANS_FONT_STACK }
            : {
                width: '100%',
                height: 'auto',
                aspectRatio: `${widthPt} / ${heightPt}`,
                display: 'block',
                fontFamily: style.font_family || LIBERATION_SANS_FONT_STACK,
                position: 'relative',
                zIndex: 2,
              }
        }
      >
        <defs>
          {!compositeSlot && (
            <style type="text/css" data-seqanalyst-fonts="true">
              {getSvgChartCss()}
            </style>
          )}
          {style.colorblind_mode !== 'normal' && (
            <filter id={cvdFilterId} colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values={COLORBLIND_MATRIX_VALUES[style.colorblind_mode]}
              />
            </filter>
          )}
          {extraDefs}
        </defs>

        <rect
          data-bg-rect="true"
          x={0}
          y={0}
          width={widthPt}
          height={heightPt}
          fill={!compositeSlot && overlayCanvas ? 'none' : theme.panelBackground}
        />
        <g data-canvas-slot="true" />

        <g filter={filterAttr}>
          {style.show_panel_label && (
            <text
              x={6}
              y={panelTag.fontSizePt + 4}
              fontSize={panelTag.fontSizePt}
              fontWeight={700}
              fill="#111111"
              fontFamily={style.font_family || LIBERATION_SANS_FONT_STACK}
            >
              {panelTag.text}
            </text>
          )}

          {style.custom_title && (
            <text
              x={widthPt / 2}
              y={panelTag.fontSizePt + 4.5}
              textAnchor="middle"
              fontSize={Math.max(8, (style.axis_title_pt || theme.axisTitlePt) + 0.6)}
              fontWeight={700}
              fill="#111111"
              fontFamily={style.font_family || LIBERATION_SANS_FONT_STACK}
            >
              {style.custom_title}
            </text>
          )}

          {children({
            style,
            theme,
            widthPt,
            heightPt,
            clipId,
            filterAttr,
          })}
        </g>
      </svg>
    );

    if (compositeSlot) {
      return svgNode;
    }

    return (
      <div
        className={['seqanalyst-chart-paper', className].filter(Boolean).join(' ')}
        data-width-mm={widthMm}
        data-height-mm={heightMm}
        style={
          {
            position: 'relative',
            display: 'inline-block',
            width: `var(--seqanalyst-paper-w, ${widthMm}mm)`,
            maxWidth: 'var(--seqanalyst-paper-max-w, 100%)',
            backgroundColor: theme.panelBackground,
            lineHeight: 0,
            flexShrink: 0,
            '--chart-w-mm': `${widthMm}mm`,
            '--chart-h-mm': `${heightMm}mm`,
            '--chart-aspect': (widthPt / heightPt).toFixed(4),
          } as React.CSSProperties
        }
      >
        {overlayCanvas}
        {svgNode}
      </div>
    );
  }
);

export interface AxisLayerProps {
  plot: PlotBox;
  xDomain?: [number, number];
  yDomain?: [number, number];
  xTicks?: number[];
  yTicks?: number[];
  xTickLabels?: string[];
  yTickLabels?: string[];
  xPositions?: number[];
  yPositions?: number[];
  xTitle?: string;
  yTitle?: string;
  theme: ChartThemeSpec;
  style: ChartStyleConfig;
  showXAxis?: boolean;
  showYAxis?: boolean;
  xLabelOffsetPt?: number;
  yLabelOffsetPt?: number;
}

/**
 * Renders publication open-L / box axes, 3 pt outward ticks, tick labels, and axis titles.
 */
export const AxisLayer: React.FC<AxisLayerProps> = ({
  plot,
  xDomain,
  yDomain,
  xTicks = [],
  yTicks = [],
  xTickLabels,
  yTickLabels,
  xPositions,
  yPositions,
  xTitle,
  yTitle,
  theme,
  style,
  showXAxis = true,
  showYAxis = true,
  xLabelOffsetPt = 20,
  yLabelOffsetPt = 26,
}) => {
  const axisStroke = style.axis_line_pt > 0 ? style.axis_line_pt : theme.axisLinePt;
  const tickFont = style.tick_label_pt > 0 ? style.tick_label_pt : theme.tickLabelPt;
  const titleFont = style.axis_title_pt > 0 ? style.axis_title_pt : theme.axisTitlePt;
  const showGrid = style.show_gridlines ?? theme.defaultGridlines;
  const tickLen = theme.tickLengthPt;
  const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;

  const resolvedXCoords =
    xPositions ??
    (xDomain
      ? xTicks.map((t) => linearMap(t, xDomain[0], xDomain[1], plot.x, plot.x + plot.width))
      : []);

  const resolvedYCoords =
    yPositions ??
    (yDomain
      ? yTicks.map((t) => linearMap(t, yDomain[0], yDomain[1], plot.y + plot.height, plot.y))
      : []);

  return (
    <g className="seqanalyst-axes">
      {/* Optional background gridlines */}
      {showGrid &&
        resolvedXCoords.map((px, idx) => (
          <line
            key={`gx-${idx}`}
            x1={px}
            y1={plot.y}
            x2={px}
            y2={plot.y + plot.height}
            stroke={theme.gridColor}
            strokeWidth={theme.gridLinePt}
          />
        ))}
      {showGrid &&
        resolvedYCoords.map((py, idx) => (
          <line
            key={`gy-${idx}`}
            x1={plot.x}
            y1={py}
            x2={plot.x + plot.width}
            y2={py}
            stroke={theme.gridColor}
            strokeWidth={theme.gridLinePt}
          />
        ))}

      {/* Axis Spine Lines */}
      {showXAxis && (
        <line
          x1={plot.x}
          y1={plot.y + plot.height}
          x2={plot.x + plot.width}
          y2={plot.y + plot.height}
          stroke={theme.axisColor}
          strokeWidth={axisStroke}
          strokeLinecap="square"
        />
      )}
      {showYAxis && (
        <line
          x1={plot.x}
          y1={plot.y}
          x2={plot.x}
          y2={plot.y + plot.height}
          stroke={theme.axisColor}
          strokeWidth={axisStroke}
          strokeLinecap="square"
        />
      )}
      {theme.axisBoxMode === 'closed_box' && (
        <>
          <line
            x1={plot.x}
            y1={plot.y}
            x2={plot.x + plot.width}
            y2={plot.y}
            stroke={theme.axisColor}
            strokeWidth={axisStroke}
            strokeLinecap="square"
          />
          <line
            x1={plot.x + plot.width}
            y1={plot.y}
            x2={plot.x + plot.width}
            y2={plot.y + plot.height}
            stroke={theme.axisColor}
            strokeWidth={axisStroke}
            strokeLinecap="square"
          />
        </>
      )}

      {/* X Ticks & Labels */}
      {showXAxis &&
        resolvedXCoords.map((px, idx) => {
          if (px < plot.x - 0.5 || px > plot.x + plot.width + 0.5) return null;
          const label = xTickLabels ? xTickLabels[idx] : formatTickValue(xTicks[idx]);
          return (
            <g key={`xt-${idx}`}>
              <line
                x1={px}
                y1={plot.y + plot.height}
                x2={px}
                y2={plot.y + plot.height + tickLen}
                stroke={theme.tickColor}
                strokeWidth={axisStroke}
                strokeLinecap="square"
              />
              <text
                x={px}
                y={plot.y + plot.height + tickLen + tickFont + 1.4}
                textAnchor="middle"
                fontSize={tickFont}
                fill={theme.tickLabelColor}
                fontFamily={fontFamily}
              >
                {label}
              </text>
            </g>
          );
        })}

      {/* Y Ticks & Labels */}
      {showYAxis &&
        resolvedYCoords.map((py, idx) => {
          if (py < plot.y - 0.5 || py > plot.y + plot.height + 0.5) return null;
          const label = yTickLabels ? yTickLabels[idx] : formatTickValue(yTicks[idx]);
          return (
            <g key={`yt-${idx}`}>
              <line
                x1={plot.x}
                y1={py}
                x2={plot.x - tickLen}
                y2={py}
                stroke={theme.tickColor}
                strokeWidth={axisStroke}
                strokeLinecap="square"
              />
              <text
                x={plot.x - tickLen - 2.2}
                y={py + tickFont * 0.34}
                textAnchor="end"
                fontSize={tickFont}
                fill={theme.tickLabelColor}
                fontFamily={fontFamily}
              >
                {label}
              </text>
            </g>
          );
        })}

      {/* X Axis Title */}
      {xTitle && (
        <text
          x={plot.x + plot.width / 2}
          y={plot.y + plot.height + xLabelOffsetPt}
          textAnchor="middle"
          fontSize={titleFont}
          fontWeight={400}
          fill={theme.axisTitleColor}
          fontFamily={fontFamily}
        >
          {xTitle}
        </text>
      )}

      {/* Y Axis Title */}
      {yTitle && (
        <text
          x={plot.x - yLabelOffsetPt}
          y={plot.y + plot.height / 2}
          textAnchor="middle"
          fontSize={titleFont}
          fontWeight={400}
          fill={theme.axisTitleColor}
          fontFamily={fontFamily}
          transform={`rotate(-90, ${plot.x - yLabelOffsetPt}, ${plot.y + plot.height / 2})`}
        >
          {yTitle}
        </text>
      )}
    </g>
  );
};

/**
 * Helper to render an empty/placeholder SVG panel when no data is loaded yet.
 */
export const EmptyChartState: React.FC<{
  widthPt: number;
  heightPt: number;
  message: string;
  fontFamily: string;
}> = ({ widthPt, heightPt, message, fontFamily }) => (
  <text
    x={widthPt / 2}
    y={heightPt / 2}
    textAnchor="middle"
    fontSize={8}
    fill="#6B7280"
    fontFamily={fontFamily}
  >
    {message}
  </text>
);
