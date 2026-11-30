import React from 'react';
import {
  ChartStyleConfig,
  DeseqDiagnosticsResult,
  PvalueHistogramBin,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor, PALETTES } from './palettes';

export interface PvalueHistogramChartProps {
  data: DeseqDiagnosticsResult | PvalueHistogramBin[] | null;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

export const PvalueHistogramChart = React.forwardRef<SVGSVGElement, PvalueHistogramChartProps>(
  function PvalueHistogramChart({ data, style: partialStyle, className }, ref) {
    return (
      <ChartFrame
        ref={ref}
        chartType="pvalue_histogram"
        style={partialStyle}
        className={className}
      >
        {({ style, theme, widthPt, heightPt }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          const bins: PvalueHistogramBin[] = Array.isArray(data)
            ? data
            : data?.pvalue_histogram ?? [];

          if (bins.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No raw p-value histogram data available"
                fontFamily={fontFamily}
              />
            );
          }

          const pal = PALETTES[style.palette] ?? PALETTES.npg;
          const enrichColor = getCategoricalColor(style.palette, 0);
          const nullColor = getCategoricalColor(style.palette, 1);

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 28;
          const leftPad = 40;
          const rightPad = 14;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(60, widthPt - leftPad - rightPad),
            height: Math.max(55, heightPt - topPad - bottomPad),
          };

          const maxCount = Math.max(5, ...bins.map((b) => b.count));
          const xTicks = computeNiceTicks(0, 1, 5, true);
          const yTicks = computeNiceTicks(0, maxCount * 1.1, 5, true);

          const mapX = (v: number) => linearMap(v, 0, 1, plot.x, plot.x + plot.width);
          const mapY = (v: number) =>
            linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

          // Estimate uniform null baseline from bins with bin_start >= 0.25
          const nullTail = bins
            .filter((b) => b.bin_start >= 0.25)
            .map((b) => b.count)
            .sort((a, b) => a - b);
          const nullBaseline =
            nullTail.length > 0 ? nullTail[Math.floor(nullTail.length / 2)] : 0;

          return (
            <g>
              <AxisLayer
                plot={plot}
                xDomain={[0, 1]}
                yDomain={[yTicks.min, yTicks.max]}
                xTicks={xTicks.ticks}
                yTicks={yTicks.ticks}
                xTitle="Raw P-value"
                yTitle="Gene Count"
                theme={theme}
                style={style}
              />

              {bins.map((bin, idx) => {
                const bx = mapX(bin.bin_start);
                const bw = Math.max(1, mapX(bin.bin_end) - bx - 0.6);
                const by = mapY(bin.count);
                const bh = Math.max(0.4, mapY(0) - by);
                const isNearZero = bin.bin_start < 0.051;

                return (
                  <rect
                    key={`bin-${idx}`}
                    x={bx + 0.3}
                    y={by}
                    width={bw}
                    height={bh}
                    fill={isNearZero ? enrichColor : nullColor}
                    fillOpacity={isNearZero ? 0.9 : 0.65}
                    stroke="#111111"
                    strokeWidth={0.4}
                  >
                    <title>{`p ∈ [${bin.bin_start.toFixed(2)}, ${bin.bin_end.toFixed(2)}): ${bin.count} genes`}</title>
                  </rect>
                );
              })}

              {/* Uniform null baseline */}
              {nullBaseline > 0 && (
                <g>
                  <line
                    x1={plot.x}
                    y1={mapY(nullBaseline)}
                    x2={plot.x + plot.width}
                    y2={mapY(nullBaseline)}
                    stroke={pal.zeroLine}
                    strokeWidth={0.75}
                    strokeDasharray="3,2"
                  />
                  <text
                    x={plot.x + plot.width - 2}
                    y={mapY(nullBaseline) - 2.5}
                    textAnchor="end"
                    fontSize={5.2}
                    fontWeight={700}
                    fill={pal.zeroLine}
                    fontFamily={fontFamily}
                  >
                    {`Uniform null (~${Math.round(nullBaseline)}/bin)`}
                  </text>
                </g>
              )}
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
