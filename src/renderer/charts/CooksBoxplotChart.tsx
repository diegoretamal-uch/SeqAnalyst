import React from 'react';
import {
  ChartStyleConfig,
  CooksSampleBox,
  DeseqDiagnosticsResult,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor } from './palettes';

export interface CooksBoxplotChartProps {
  data: DeseqDiagnosticsResult | { boxes: CooksSampleBox[]; threshold?: number } | null;
  style?: Partial<ChartStyleConfig>;
  onSampleClick?: (box: CooksSampleBox) => void;
  className?: string;
}

export const CooksBoxplotChart = React.forwardRef<SVGSVGElement, CooksBoxplotChartProps>(
  function CooksBoxplotChart({ data, style: partialStyle, onSampleClick, className }, ref) {
    return (
      <ChartFrame ref={ref} chartType="cooks_boxplot" style={partialStyle} className={className}>
        {({ style, theme, widthPt, heightPt }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          const boxes: CooksSampleBox[] = !data
            ? []
            : 'cooks_boxes' in data
              ? data.cooks_boxes
              : data.boxes;
          const threshold =
            !data
              ? 0
              : 'cooks_threshold' in data
                ? data.cooks_threshold
                : data.threshold ?? 0;

          if (boxes.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No Cook's distance boxplot data available"
                fontFamily={fontFamily}
              />
            );
          }

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 36;
          const leftPad = 38;
          const rightPad = 14;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(60, widthPt - leftPad - rightPad),
            height: Math.max(55, heightPt - topPad - bottomPad),
          };

          const conditions = Array.from(new Set(boxes.map((b) => b.condition)));
          const colorByCond = new Map<string, string>();
          conditions.forEach((c, idx) =>
            colorByCond.set(c, getCategoricalColor(style.palette, idx))
          );

          const maxVal = Math.max(
            threshold > 0 ? threshold * 1.15 : 0.5,
            ...boxes.map((b) => b.max)
          );
          const yTicks = computeNiceTicks(0, maxVal, 5, true);
          const mapY = (v: number) =>
            linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

          const slotW = plot.width / Math.max(1, boxes.length);
          const boxW = Math.max(4, Math.min(20, slotW * 0.56));
          const labelFont = Math.min(6.4, Math.max(4.2, slotW * 0.55));

          return (
            <g>
              <AxisLayer
                plot={plot}
                yDomain={[yTicks.min, yTicks.max]}
                yTicks={yTicks.ticks}
                xTicks={boxes.map((_, i) => i)}
                xTickLabels={boxes.map(() => '')}
                xPositions={boxes.map((_, i) => plot.x + (i + 0.5) * slotW)}
                yTitle="Cook's Distance"
                theme={theme}
                style={style}
              />

              {/* Cook's threshold dashed line */}
              {threshold > 0 && threshold <= yTicks.max && (
                <g>
                  <line
                    x1={plot.x}
                    y1={mapY(threshold)}
                    x2={plot.x + plot.width}
                    y2={mapY(threshold)}
                    stroke="#DC2626"
                    strokeWidth={0.7}
                    strokeDasharray="3,2"
                  />
                  <text
                    x={plot.x + plot.width - 2}
                    y={mapY(threshold) - 2}
                    textAnchor="end"
                    fontSize={5.2}
                    fontWeight={700}
                    fill="#DC2626"
                    fontFamily={fontFamily}
                  >
                    {`Cook's cutoff (${threshold.toFixed(2)})`}
                  </text>
                </g>
              )}

              {boxes.map((b, idx) => {
                const cx = plot.x + (idx + 0.5) * slotW;
                const isOutlier = b.n_outliers > 0 || (threshold > 0 && b.max > threshold);
                const fill = colorByCond.get(b.condition) ?? '#3B82F6';
                const yMin = mapY(b.min);
                const yQ25 = mapY(b.q25);
                const yMed = mapY(b.median);
                const yQ75 = mapY(b.q75);
                const yMax = mapY(b.max);

                return (
                  <g
                    key={b.sample_id}
                    style={onSampleClick ? { cursor: 'pointer' } : undefined}
                    onClick={onSampleClick ? () => onSampleClick(b) : undefined}
                  >
                    <title>
                      {`${b.sample_id} (${b.condition})\nmin=${b.min.toFixed(3)}, Q25=${b.q25.toFixed(3)}, median=${b.median.toFixed(3)}, Q75=${b.q75.toFixed(3)}, max=${b.max.toFixed(3)}\nOutliers: ${b.n_outliers}`}
                    </title>
                    {/* Whisker line */}
                    <line
                      x1={cx}
                      y1={yMax}
                      x2={cx}
                      y2={yMin}
                      stroke="#111111"
                      strokeWidth={0.6}
                    />
                    <line
                      x1={cx - boxW * 0.28}
                      y1={yMax}
                      x2={cx + boxW * 0.28}
                      y2={yMax}
                      stroke="#111111"
                      strokeWidth={0.6}
                    />
                    <line
                      x1={cx - boxW * 0.28}
                      y1={yMin}
                      x2={cx + boxW * 0.28}
                      y2={yMin}
                      stroke="#111111"
                      strokeWidth={0.6}
                    />
                    {/* Box */}
                    <rect
                      x={cx - boxW / 2}
                      y={yQ75}
                      width={boxW}
                      height={Math.max(0.8, yQ25 - yQ75)}
                      fill={fill}
                      fillOpacity={0.72}
                      stroke={isOutlier ? '#DC2626' : '#111111'}
                      strokeWidth={isOutlier ? 0.9 : 0.55}
                    />
                    {/* Median */}
                    <line
                      x1={cx - boxW / 2}
                      y1={yMed}
                      x2={cx + boxW / 2}
                      y2={yMed}
                      stroke="#111111"
                      strokeWidth={1.0}
                    />
                    {b.n_outliers > 0 && (
                      <text
                        x={cx}
                        y={Math.max(plot.y + 7, yMax - 2.5)}
                        textAnchor="middle"
                        fontSize={4.8}
                        fontWeight={700}
                        fill="#DC2626"
                        fontFamily={fontFamily}
                      >
                        {`${b.n_outliers}*`}
                      </text>
                    )}
                    <text
                      x={cx}
                      y={plot.y + plot.height + 5}
                      textAnchor="end"
                      fontSize={labelFont}
                      fontWeight={isOutlier ? 700 : 400}
                      fill={isOutlier ? '#B91C1C' : theme.tickLabelColor}
                      fontFamily={fontFamily}
                      transform={`rotate(-40, ${cx}, ${plot.y + plot.height + 5})`}
                    >
                      {b.sample_id}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
