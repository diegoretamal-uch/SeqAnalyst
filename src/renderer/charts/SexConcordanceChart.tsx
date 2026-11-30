import React from 'react';
import {
  ChartStyleConfig,
  SexConcordanceRow,
  SexConcordanceSummary,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { CollisionObstacleCircle, resolveLabelCollisions } from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor, PALETTES } from './palettes';

export interface SexConcordanceOptions {
  show_labels: boolean;
  label_swaps_only: boolean;
  point_radius_pt: number;
}

export interface SexConcordanceChartProps {
  data: SexConcordanceSummary | null;
  options?: Partial<SexConcordanceOptions>;
  style?: Partial<ChartStyleConfig>;
  onSampleClick?: (row: SexConcordanceRow) => void;
  className?: string;
}

const DEFAULT_OPTIONS: SexConcordanceOptions = {
  show_labels: true,
  label_swaps_only: false,
  point_radius_pt: 3.2,
};

export const SexConcordanceChart = React.forwardRef<SVGSVGElement, SexConcordanceChartProps>(
  function SexConcordanceChart(
    { data, options: partialOpts, style: partialStyle, onSampleClick, className },
    ref
  ) {
    const opts = { ...DEFAULT_OPTIONS, ...partialOpts };

    return (
      <ChartFrame ref={ref} chartType="sex_concordance" style={partialStyle} className={className}>
        {({ style, theme, widthPt, heightPt, clipId }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (!data || data.rows.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No sex concordance data available"
                fontFamily={fontFamily}
              />
            );
          }

          const pal = PALETTES[style.palette] ?? PALETTES.npg;
          const colorF = getCategoricalColor(style.palette, 0);
          const colorM = getCategoricalColor(style.palette, 1);
          const colorUnk = '#6B7280';

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 28;
          const leftPad = 38;
          const rightPad = style.legend_position !== 'none' ? 68 : 12;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(60, widthPt - leftPad - rightPad),
            height: Math.max(55, heightPt - topPad - bottomPad),
          };

          const xs = data.rows.map((r) => r.xist_expr).filter(Number.isFinite);
          const ys = data.rows.map((r) => r.y_chr_expr).filter(Number.isFinite);
          const minX = xs.length ? Math.min(...xs) : 0;
          const maxX = xs.length ? Math.max(...xs) : 1;
          const minY = ys.length ? Math.min(...ys) : 0;
          const maxY = ys.length ? Math.max(...ys) : 1;

          const xPad = Math.max(0.4, (maxX - minX) * 0.16);
          const yPad = Math.max(0.4, (maxY - minY) * 0.16);
          const xTicks = computeNiceTicks(Math.min(0, minX) - xPad * 0.25, maxX + xPad, 5, false);
          const yTicks = computeNiceTicks(Math.min(0, minY) - yPad * 0.25, maxY + yPad, 5, false);

          const mapX = (v: number) =>
            linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);
          const mapY = (v: number) =>
            linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

          const sexColor = (sex: string | null | undefined): string => {
            const s = (sex || '').toUpperCase();
            if (s === 'F' || s === 'FEMALE') return colorF;
            if (s === 'M' || s === 'MALE') return colorM;
            return colorUnk;
          };

          const toLabel = opts.show_labels
            ? data.rows.filter((r) =>
                opts.label_swaps_only ? r.swap_flag || !r.concordant : r.swap_flag || !r.concordant || data.rows.length <= 24
              )
            : [];

          const obstacles: CollisionObstacleCircle[] = data.rows.map((r) => ({
            x: mapX(r.xist_expr),
            y: mapY(r.y_chr_expr),
            r: opts.point_radius_pt + (r.swap_flag || !r.concordant ? 2.2 : 0.6),
          }));

          const labels = resolveLabelCollisions(
            toLabel.map((r) => ({
              id: r.sample_id,
              text: r.swap_flag || !r.concordant ? `${r.sample_id} (!)` : r.sample_id,
              anchorX: mapX(r.xist_expr),
              anchorY: mapY(r.y_chr_expr),
              fontSizePt: 5.8,
              priority: r.swap_flag || !r.concordant ? 100 : 10,
            })),
            {
              xMin: plot.x + 2,
              xMax: plot.x + plot.width - 2,
              yMin: plot.y + 12,
              yMax: plot.y + plot.height - 2,
            },
            {
              pointRadiusPt: opts.point_radius_pt + 0.5,
              paddingPt: 1.2,
              obstacles,
              obstaclePaddingPt: 0.9,
              maxIterations: 240,
            }
          );

          const swapCount = data.rows.filter((r) => r.swap_flag || !r.concordant).length;

          return (
            <g>
              <defs>
                <clipPath id={clipId}>
                  <rect x={plot.x} y={plot.y} width={plot.width} height={plot.height} />
                </clipPath>
              </defs>

              <AxisLayer
                plot={plot}
                xDomain={[xTicks.min, xTicks.max]}
                yDomain={[yTicks.min, yTicks.max]}
                xTicks={xTicks.ticks}
                yTicks={yTicks.ticks}
                xTitle="XIST Expression (log₂)"
                yTitle="Y-Chr Marker Score (log₂)"
                theme={theme}
                style={style}
              />

              <g clipPath={`url(#${clipId})`}>
                {/* Quadrant / sex separation guides */}
                {data.rows.length >= 2 && (
                  <>
                    <line
                      x1={mapX((minX + maxX) / 2)}
                      y1={plot.y}
                      x2={mapX((minX + maxX) / 2)}
                      y2={plot.y + plot.height}
                      stroke="#D1D5DB"
                      strokeWidth={0.5}
                      strokeDasharray="2.5,2.5"
                    />
                    <line
                      x1={plot.x}
                      y1={mapY((minY + maxY) / 2)}
                      x2={plot.x + plot.width}
                      y2={mapY((minY + maxY) / 2)}
                      stroke="#D1D5DB"
                      strokeWidth={0.5}
                      strokeDasharray="2.5,2.5"
                    />
                  </>
                )}

                {/* Sample points */}
                {data.rows.map((row) => {
                  const cx = mapX(row.xist_expr);
                  const cy = mapY(row.y_chr_expr);
                  const fill = sexColor(row.declared_sex || row.inferred_sex);
                  const isFlagged = row.swap_flag || !row.concordant;
                  return (
                    <g key={row.sample_id}>
                      {isFlagged && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={opts.point_radius_pt + 2.4}
                          fill="none"
                          stroke="#DC2626"
                          strokeWidth={1.1}
                          strokeDasharray="2,1.2"
                        />
                      )}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={opts.point_radius_pt}
                        fill={fill}
                        stroke={isFlagged ? '#DC2626' : '#FFFFFF'}
                        strokeWidth={isFlagged ? 0.9 : 0.6}
                        style={onSampleClick ? { cursor: 'pointer' } : undefined}
                        onClick={onSampleClick ? () => onSampleClick(row) : undefined}
                      >
                        <title>
                          {`${row.sample_id} (${row.condition})\nDeclared: ${row.declared_sex || 'NA'} | Inferred: ${row.inferred_sex}\nXIST=${row.xist_expr.toFixed(2)}, Y-chr=${row.y_chr_expr.toFixed(2)}${row.flag_reason ? `\nFlag: ${row.flag_reason}` : ''}`}
                        </title>
                      </circle>
                    </g>
                  );
                })}

                {/* Leader lines & collision-free labels */}
                {labels.map((lbl) =>
                  lbl.leaderNeeded ? (
                    <line
                      key={`ldr-${lbl.id}`}
                      x1={lbl.anchorX}
                      y1={lbl.anchorY}
                      x2={lbl.leaderX}
                      y2={lbl.leaderY}
                      stroke="#6B7280"
                      strokeWidth={0.45}
                    />
                  ) : null
                )}
                {labels.map((lbl) => {
                  const flagged = lbl.text.endsWith('(!)');
                  return (
                    <text
                      key={`lbl-${lbl.id}`}
                      x={lbl.x + 1.5}
                      y={lbl.y + lbl.fontSizePt + 0.4}
                      fontSize={lbl.fontSizePt}
                      fontWeight={flagged ? 700 : 400}
                      fill={flagged ? '#B91C1C' : '#1F2937'}
                      fontFamily={fontFamily}
                    >
                      {lbl.text}
                    </text>
                  );
                })}
              </g>

              {/* Status badge */}
              <text
                x={plot.x + plot.width - 3}
                y={plot.y + 8}
                textAnchor="end"
                fontSize={5.8}
                fontWeight={700}
                fill={swapCount > 0 ? '#DC2626' : pal.zeroLine}
                fontFamily={fontFamily}
              >
                {swapCount > 0 ? `Suspected swaps: ${swapCount}` : 'All samples concordant'}
              </text>

              {/* Legend */}
              {style.legend_position !== 'none' && (
                <g>
                  {[
                    { label: `Female (${data.n_female_inferred})`, color: colorF, ring: false },
                    { label: `Male (${data.n_male_inferred})`, color: colorM, ring: false },
                    ...(data.n_unknown > 0
                      ? [{ label: `Unknown (${data.n_unknown})`, color: colorUnk, ring: false }]
                      : []),
                    ...(swapCount > 0
                      ? [{ label: `Swap flag (${swapCount})`, color: '#DC2626', ring: true }]
                      : []),
                  ].map((item, idx) => {
                    const lx = plot.x + plot.width + 7;
                    const ly = plot.y + 10 + idx * 10.5;
                    return (
                      <g key={item.label}>
                        {item.ring ? (
                          <circle
                            cx={lx + 2.5}
                            cy={ly}
                            r={2.8}
                            fill="none"
                            stroke="#DC2626"
                            strokeWidth={1.0}
                            strokeDasharray="1.8,1"
                          />
                        ) : (
                          <circle cx={lx + 2.5} cy={ly} r={2.3} fill={item.color} />
                        )}
                        <text
                          x={lx + 7.5}
                          y={ly + 2}
                          fontSize={5.6}
                          fill="#111111"
                          fontFamily={fontFamily}
                        >
                          {item.label}
                        </text>
                      </g>
                    );
                  })}
                </g>
              )}
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
