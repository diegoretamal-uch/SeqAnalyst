import React from 'react';
import {
  ChartStyleConfig,
  ContaminationSampleRow,
  ContaminationSummary,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor } from './palettes';

export interface ContaminationBarOptions {
  mt_warning_pct: number;
  rrna_warning_pct: number;
  show_threshold_lines: boolean;
}

export interface ContaminationBarChartProps {
  data: ContaminationSummary | null;
  options?: Partial<ContaminationBarOptions>;
  style?: Partial<ChartStyleConfig>;
  onSampleClick?: (sample: ContaminationSampleRow) => void;
  className?: string;
}

const DEFAULT_OPTIONS: ContaminationBarOptions = {
  mt_warning_pct: 15,
  rrna_warning_pct: 5,
  show_threshold_lines: true,
};

export const ContaminationBarChart = React.forwardRef<SVGSVGElement, ContaminationBarChartProps>(
  function ContaminationBarChart(
    { data, options: partialOpts, style: partialStyle, onSampleClick, className },
    ref
  ) {
    const opts = { ...DEFAULT_OPTIONS, ...partialOpts };

    return (
      <ChartFrame
        ref={ref}
        chartType="contamination_bar"
        style={partialStyle}
        className={className}
      >
        {({ style, theme, widthPt, heightPt }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (!data || data.rows.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No contamination audit data available"
                fontFamily={fontFamily}
              />
            );
          }

          const rows = data.rows;
          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 36;
          const leftPad = 36;
          const rightPad = style.legend_position !== 'none' ? 74 : 12;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(60, widthPt - leftPad - rightPad),
            height: Math.max(55, heightPt - topPad - bottomPad),
          };

          // Disjoint 100% library partition (top5_pct overlaps these and is rendered as a marker)
          const segments = [
            { key: 'mt_pct' as const, label: 'MT%', color: getCategoricalColor(style.palette, 0) },
            { key: 'rrna_pct' as const, label: 'rRNA%', color: getCategoricalColor(style.palette, 3) },
            { key: 'hemoglobin_pct' as const, label: 'HBA/HBB%', color: getCategoricalColor(style.palette, 4) },
            { key: 'other_pct' as const, label: 'Other%', color: '#D1D5DB' },
          ];
          const top5Color = getCategoricalColor(style.palette, 1);

          const yTicks = computeNiceTicks(0, 100, 5, true);
          const mapY = (v: number) =>
            linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

          const n = rows.length;
          const slotW = plot.width / Math.max(1, n);
          const barW = Math.max(3, Math.min(22, slotW * 0.68));
          const flaggedSet = new Set(data.flagged_samples ?? []);
          const sampleLabelFont = Math.min(6.4, Math.max(4.2, slotW * 0.55));

          return (
            <g>
              <AxisLayer
                plot={plot}
                yDomain={[yTicks.min, yTicks.max]}
                yTicks={yTicks.ticks}
                xTicks={rows.map((_, i) => i)}
                xTickLabels={rows.map(() => '')}
                xPositions={rows.map((_, i) => plot.x + (i + 0.5) * slotW)}
                yTitle="Library Composition (%)"
                theme={theme}
                style={style}
              />

              {/* Stacked Bars */}
              {rows.map((row, idx) => {
                const cx = plot.x + (idx + 0.5) * slotW;
                const bx = cx - barW / 2;
                const rawTotal =
                  Math.max(0, row.mt_pct) +
                  Math.max(0, row.rrna_pct) +
                  Math.max(0, row.hemoglobin_pct) +
                  Math.max(0, row.other_pct);
                const scale = rawTotal > 100 ? 100 / rawTotal : 1;
                let cumPct = 0;
                const isFlagged = flaggedSet.has(row.sample_id) || row.alerts.length > 0;
                const top5Val = Math.max(0, Math.min(100, row.top5_pct));
                const top5Y = mapY(top5Val);
                const dSize = Math.min(2.6, Math.max(1.7, barW * 0.24));

                return (
                  <g
                    key={row.sample_id}
                    style={onSampleClick ? { cursor: 'pointer' } : undefined}
                    onClick={onSampleClick ? () => onSampleClick(row) : undefined}
                  >
                    <title>
                      {`${row.sample_id} (${row.condition})\nMT: ${row.mt_pct.toFixed(1)}% | rRNA: ${row.rrna_pct.toFixed(1)}% | Hb: ${row.hemoglobin_pct.toFixed(1)}% | Other: ${row.other_pct.toFixed(1)}%\nTop-5 (${row.top5_pct.toFixed(1)}%): ${row.top5_genes.join(', ')}${row.alerts.length ? `\nAlerts: ${row.alerts.join('; ')}` : ''}`}
                    </title>
                    {segments.map((seg) => {
                      const val = Math.max(0, row[seg.key]) * scale;
                      if (val <= 0) return null;
                      const yBottom = mapY(cumPct);
                      cumPct = Math.min(100, cumPct + val);
                      const yTop = mapY(cumPct);
                      return (
                        <rect
                          key={`${row.sample_id}-${seg.key}`}
                          x={bx}
                          y={yTop}
                          width={barW}
                          height={Math.max(0.3, yBottom - yTop)}
                          fill={seg.color}
                          stroke="#FFFFFF"
                          strokeWidth={0.3}
                        />
                      );
                    })}
                    {/* Top-5% concentration overlay tick + diamond marker (does not inflate 100% stack) */}
                    <line
                      x1={bx - 0.8}
                      y1={top5Y}
                      x2={bx + barW + 0.8}
                      y2={top5Y}
                      stroke="#111111"
                      strokeWidth={0.75}
                    />
                    <polygon
                      data-top5-marker={row.sample_id}
                      points={`${cx},${top5Y - dSize} ${cx + dSize},${top5Y} ${cx},${top5Y + dSize} ${cx - dSize},${top5Y}`}
                      fill={top5Color}
                      stroke="#111111"
                      strokeWidth={0.55}
                    />
                    {isFlagged && (
                      <text
                        x={cx}
                        y={Math.max(6, mapY(cumPct) - 2)}
                        textAnchor="middle"
                        fontSize={6.5}
                        fontWeight={700}
                        fill="#DC2626"
                        fontFamily={fontFamily}
                      >
                        !
                      </text>
                    )}
                    <text
                      x={cx}
                      y={plot.y + plot.height + 5}
                      textAnchor="end"
                      fontSize={sampleLabelFont}
                      fontWeight={isFlagged ? 700 : 400}
                      fill={isFlagged ? '#B91C1C' : theme.tickLabelColor}
                      fontFamily={fontFamily}
                      transform={`rotate(-40, ${cx}, ${plot.y + plot.height + 5})`}
                    >
                      {row.sample_id}
                    </text>
                  </g>
                );
              })}

              {/* Warning Threshold Dashed Lines */}
              {opts.show_threshold_lines && (
                <g>
                  {opts.mt_warning_pct <= yTicks.max && (
                    <>
                      <line
                        x1={plot.x}
                        y1={mapY(opts.mt_warning_pct)}
                        x2={plot.x + plot.width}
                        y2={mapY(opts.mt_warning_pct)}
                        stroke="#DC2626"
                        strokeWidth={0.7}
                        strokeDasharray="3,2"
                      />
                      <text
                        x={plot.x + plot.width - 2}
                        y={mapY(opts.mt_warning_pct) - 2}
                        textAnchor="end"
                        fontSize={5.0}
                        fontWeight={700}
                        fill="#DC2626"
                        stroke="#FFFFFF"
                        strokeWidth={1.6}
                        paintOrder="stroke"
                        fontFamily={fontFamily}
                      >
                        {`MT warn (${opts.mt_warning_pct}%)`}
                      </text>
                    </>
                  )}
                </g>
              )}

              {/* Legend */}
              {style.legend_position !== 'none' && (
                <g>
                  {segments.map((seg, idx) => {
                    const lx = plot.x + plot.width + 7;
                    const ly = plot.y + 8 + idx * 10;
                    return (
                      <g key={seg.key}>
                        <rect x={lx} y={ly - 4} width={5.5} height={5.5} fill={seg.color} stroke="#111111" strokeWidth={0.25} />
                        <text
                          x={lx + 8}
                          y={ly + 1}
                          fontSize={5.5}
                          fill="#111111"
                          fontFamily={fontFamily}
                        >
                          {seg.label}
                        </text>
                      </g>
                    );
                  })}
                  {(() => {
                    const lx = plot.x + plot.width + 7;
                    const ly = plot.y + 8 + segments.length * 10;
                    const dcx = lx + 2.75;
                    const dcy = ly - 1.25;
                    const dr = 2.4;
                    return (
                      <g key="top5-marker-legend">
                        <line x1={lx - 0.5} y1={dcy} x2={lx + 6} y2={dcy} stroke="#111111" strokeWidth={0.75} />
                        <polygon
                          points={`${dcx},${dcy - dr} ${dcx + dr},${dcy} ${dcx},${dcy + dr} ${dcx - dr},${dcy}`}
                          fill={top5Color}
                          stroke="#111111"
                          strokeWidth={0.55}
                        />
                        <text
                          x={lx + 8}
                          y={ly + 1}
                          fontSize={5.5}
                          fill="#111111"
                          fontFamily={fontFamily}
                        >
                          Top-5% (marker)
                        </text>
                      </g>
                    );
                  })()}
                </g>
              )}
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
