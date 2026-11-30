import React from 'react';
import {
  ChartStyleConfig,
  MechanismsActivityResult,
  TfActivityRow,
  TfLollipopOptions,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap, safeNegLog10Padj } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { PALETTES } from './palettes';

export interface TfLollipopChartProps {
  data: MechanismsActivityResult | TfActivityRow[] | null;
  options?: Partial<TfLollipopOptions>;
  selectedTfName?: string | null;
  onSelectTf?: (tfName: string, row: TfActivityRow) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_TF_OPTIONS: TfLollipopOptions = {
  top_n: 20,
  padj_cutoff: 0.25,
  show_target_counts: true,
};

export const TfLollipopChart = React.forwardRef<SVGSVGElement, TfLollipopChartProps>(
  function TfLollipopChart(
    { data, options: partialOpts, selectedTfName, onSelectTf, style: partialStyle, className },
    ref
  ) {
    const opts = { ...DEFAULT_TF_OPTIONS, ...partialOpts };

    return (
      <ChartFrame ref={ref} chartType="tf_lollipop" style={partialStyle} className={className}>
        {({ style, theme, widthPt, heightPt }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          const allRows: TfActivityRow[] = Array.isArray(data)
            ? data
            : data?.tf_activities ?? [];

          if (allRows.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No upstream TF activity results available"
                fontFamily={fontFamily}
              />
            );
          }

          let filtered = allRows.filter((r) => Number.isFinite(r.padj) && r.padj <= opts.padj_cutoff);
          let fallbackUsed = false;
          if (filtered.length === 0) {
            fallbackUsed = true;
            filtered = [...allRows];
          }

          // Balance top activated & repressed TFs by |score|
          const half = Math.max(2, Math.ceil(opts.top_n / 2));
          const pos = filtered
            .filter((r) => r.score >= 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, half);
          const neg = filtered
            .filter((r) => r.score < 0)
            .sort((a, b) => a.score - b.score)
            .slice(0, half);

          const rows = [...pos, ...neg]
            .sort((a, b) => b.score - a.score)
            .slice(0, Math.max(2, opts.top_n));

          const pal = PALETTES[style.palette] ?? PALETTES.npg;
          const maxNameLen = Math.max(6, ...rows.map((r) => r.tf_name.length));

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 28;
          const leftPad = Math.min(widthPt * 0.34, Math.max(46, maxNameLen * 4.0 + 10));
          const rightPad = style.legend_position !== 'none' ? 54 : 16;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(60, widthPt - leftPad - rightPad),
            height: Math.max(55, heightPt - topPad - bottomPad),
          };

          const scores = rows.map((r) => r.score);
          const minS = Math.min(0, ...scores);
          const maxS = Math.max(0, ...scores);
          const span = Math.max(1, maxS - minS);
          const xTicks = computeNiceTicks(minS - span * 0.14, maxS + span * 0.14, 5, true);
          const mapX = (v: number) =>
            linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);

          const zeroX = mapX(0);
          const rowH = plot.height / Math.max(1, rows.length);
          const labelFont = Math.min(6.6, Math.max(4.4, rowH * 0.56));
          const negLogs = rows.map((r) => Math.min(12, safeNegLog10Padj(r.padj)));
          const maxNegLog = Math.max(2, ...negLogs);

          return (
            <g>
              <AxisLayer
                plot={plot}
                xDomain={[xTicks.min, xTicks.max]}
                xTicks={xTicks.ticks}
                showYAxis={true}
                yTicks={[]}
                xTitle="TF Activity Score (ULM)"
                theme={theme}
                style={style}
              />

              {/* Zero reference line */}
              <line
                x1={zeroX}
                y1={plot.y}
                x2={zeroX}
                y2={plot.y + plot.height}
                stroke={pal.zeroLine}
                strokeWidth={0.75}
                strokeDasharray="3,2"
              />

              {rows.map((row, idx) => {
                const cy = plot.y + (idx + 0.5) * rowH;
                const cx = mapX(row.score);
                const isPos = row.score >= 0;
                const color = isPos ? pal.up : pal.down;
                const isSelected =
                  Boolean(selectedTfName) &&
                  row.tf_name.toUpperCase() === selectedTfName!.toUpperCase();
                const negLog = Math.min(12, safeNegLog10Padj(row.padj));
                const r = 2.0 + (negLog / maxNegLog) * 2.8;
                const sigStar =
                  row.padj < 0.001 ? '***' : row.padj < 0.01 ? '**' : row.padj < 0.05 ? '*' : '';

                return (
                  <g
                    key={row.tf_name}
                    style={onSelectTf ? { cursor: 'pointer' } : undefined}
                    onClick={onSelectTf ? () => onSelectTf(row.tf_name, row) : undefined}
                  >
                    <title>
                      {`${row.tf_name} (${row.direction})\nULM score=${row.score.toFixed(2)}, padj=${row.padj.toExponential(2)}\nTargets: ${row.n_targets} (+${row.n_targets_activated} / -${row.n_targets_repressed}) — click to overlay on Volcano`}
                    </title>
                    {isSelected && (
                      <rect
                        x={plot.x}
                        y={cy - rowH * 0.45}
                        width={plot.width}
                        height={rowH * 0.9}
                        fill="#FEF3C7"
                        fillOpacity={0.75}
                      />
                    )}
                    <line
                      x1={plot.x}
                      y1={cy}
                      x2={plot.x + plot.width}
                      y2={cy}
                      stroke="#F3F4F6"
                      strokeWidth={0.35}
                    />
                    {/* TF Name on Y axis */}
                    <text
                      x={plot.x - 4}
                      y={cy + labelFont * 0.34}
                      textAnchor="end"
                      fontSize={labelFont}
                      fontWeight={isSelected ? 700 : 600}
                      fill={isSelected ? '#B45309' : theme.tickLabelColor}
                      fontFamily={fontFamily}
                    >
                      {row.tf_name}
                    </text>
                    {/* Lollipop Stem */}
                    <line
                      x1={zeroX}
                      y1={cy}
                      x2={cx}
                      y2={cy}
                      stroke={color}
                      strokeWidth={isSelected ? 1.8 : 1.15}
                    />
                    {/* Lollipop Head */}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill={color}
                      stroke={isSelected ? '#111111' : '#FFFFFF'}
                      strokeWidth={isSelected ? 1.0 : 0.55}
                    />
                    {/* Target count + significance star */}
                    {opts.show_target_counts && (
                      <text
                        x={isPos ? cx + r + 2.5 : cx - r - 2.5}
                        y={cy + 1.8}
                        textAnchor={isPos ? 'start' : 'end'}
                        fontSize={4.8}
                        fill="#4B5563"
                        fontFamily={fontFamily}
                      >
                        {`${row.n_targets}${sigStar}`}
                      </text>
                    )}
                  </g>
                );
              })}

              {fallbackUsed && (
                <text
                  x={plot.x + 3}
                  y={plot.y + 7}
                  fontSize={5.0}
                  fill="#6B7280"
                  fontFamily={fontFamily}
                >
                  {`Showing top TFs (none below FDR ${opts.padj_cutoff})`}
                </text>
              )}

              {style.legend_position !== 'none' && (
                <g>
                  {[
                    { label: 'Activated', color: pal.up },
                    { label: 'Repressed', color: pal.down },
                  ].map((item, idx) => {
                    const lx = plot.x + plot.width + 6;
                    const ly = plot.y + 10 + idx * 10;
                    return (
                      <g key={item.label}>
                        <circle cx={lx + 2.5} cy={ly} r={2.3} fill={item.color} />
                        <text
                          x={lx + 7}
                          y={ly + 1.8}
                          fontSize={5.4}
                          fill="#111111"
                          fontFamily={fontFamily}
                        >
                          {item.label}
                        </text>
                      </g>
                    );
                  })}
                  <text
                    x={plot.x + plot.width + 6}
                    y={plot.y + 34}
                    fontSize={4.9}
                    fill="#6B7280"
                    fontFamily={fontFamily}
                  >
                    Size = −log₁₀(q)
                  </text>
                  <text
                    x={plot.x + plot.width + 6}
                    y={plot.y + 42}
                    fontSize={4.9}
                    fill="#6B7280"
                    fontFamily={fontFamily}
                  >
                    Click TF → Volcano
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
