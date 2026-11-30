import React, { useId, useMemo } from 'react';
import {
  ChartStyleConfig,
  ColormapId,
  MechanismsActivityResult,
  SignalingActivityRow,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getColormapGradientStops, PALETTES, sampleColormap } from './palettes';
import { resolveStyleConfig } from './theme';

export interface SignalingActivityOptions {
  mode: 'bar' | 'heatmap';
  padj_cutoff: number;
}

export interface SignalingActivityChartProps {
  data: MechanismsActivityResult | SignalingActivityRow[] | null;
  options?: Partial<SignalingActivityOptions>;
  onSelectPathway?: (row: SignalingActivityRow) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: SignalingActivityOptions = {
  mode: 'bar',
  padj_cutoff: 0.05,
};

export const SignalingActivityChart = React.forwardRef<
  SVGSVGElement,
  SignalingActivityChartProps
>(function SignalingActivityChart(
  { data, options: partialOpts, onSelectPathway, style: partialStyle, className },
  ref
) {
  const opts = { ...DEFAULT_OPTIONS, ...partialOpts };
  const gradId = useId().replace(/:/g, '');
  const effectiveStyle: Partial<ChartStyleConfig> = {
    ...partialStyle,
    colormap: partialStyle?.colormap ?? 'RdBu_r',
  };
  const resolvedStyle = resolveStyleConfig(effectiveStyle);
  const colormapId: ColormapId = resolvedStyle.colormap;
  const gradientStops = useMemo(() => getColormapGradientStops(colormapId, 11), [colormapId]);

  return (
    <ChartFrame
      ref={ref}
      chartType="signaling_activity"
      style={effectiveStyle}
      className={className}
      extraDefs={
        <linearGradient id={`sig-cbar-${gradId}`} x1="0%" y1="100%" x2="0%" y2="0%">
          {gradientStops.map((s) => (
            <stop key={s.offset} offset={s.offset} stopColor={s.color} />
          ))}
        </linearGradient>
      }
    >
      {({ style, theme, widthPt, heightPt }) => {
        const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
        const rawRows: SignalingActivityRow[] = Array.isArray(data)
          ? data
          : data?.signaling_activities ?? [];

        if (rawRows.length === 0) {
          return (
            <EmptyChartState
              widthPt={widthPt}
              heightPt={heightPt}
              message="No canonical signaling pathway activity available"
              fontFamily={fontFamily}
            />
          );
        }

        const rows = [...rawRows].sort((a, b) => b.score - a.score);
        const pal = PALETTES[style.palette] ?? PALETTES.npg;

        const maxNameLen = Math.max(8, ...rows.map((r) => r.pathway_name.length));
        const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
        const bottomPad = 28;
        const leftPad = Math.min(widthPt * 0.34, Math.max(52, maxNameLen * 4.0 + 10));
        const rightPad = style.legend_position !== 'none' ? 68 : 14;

        const plot: PlotBox = {
          x: leftPad,
          y: topPad,
          width: Math.max(60, widthPt - leftPad - rightPad),
          height: Math.max(55, heightPt - topPad - bottomPad),
        };

        const rowH = plot.height / Math.max(1, rows.length);
        const labelFont = Math.min(6.6, Math.max(4.6, rowH * 0.56));
        const maxAbs = Math.max(2, ...rows.map((r) => Math.abs(r.score)));

        if (opts.mode === 'heatmap') {
          const cellW = Math.min(48, plot.width * 0.55);
          const cellX = plot.x + 8;
          const cbarX = cellX + cellW + 18;
          const cbarY = plot.y + 8;
          const cbarH = Math.min(54, plot.height * 0.6);

          return (
            <g>
              {rows.map((row, idx) => {
                const cy = plot.y + idx * rowH;
                const t = (row.score + maxAbs) / (2 * maxAbs);
                const fill = sampleColormap(colormapId, t);
                const star =
                  row.padj < 0.001 ? '***' : row.padj < 0.01 ? '**' : row.padj < opts.padj_cutoff ? '*' : '';
                const textColor = Math.abs(t - 0.5) > 0.32 ? '#FFFFFF' : '#111111';

                return (
                  <g
                    key={row.pathway_name}
                    style={onSelectPathway ? { cursor: 'pointer' } : undefined}
                    onClick={onSelectPathway ? () => onSelectPathway(row) : undefined}
                  >
                    <title>
                      {`${row.pathway_name}: score=${row.score.toFixed(2)}, padj=${row.padj.toExponential(2)}\nTop genes: ${row.top_contributing_genes.slice(0, 5).map((g) => g.target).join(', ')}`}
                    </title>
                    <text
                      x={plot.x + 3}
                      y={cy + rowH * 0.5 + labelFont * 0.34}
                      textAnchor="end"
                      fontSize={labelFont}
                      fontWeight={star ? 700 : 400}
                      fill="#111111"
                      fontFamily={fontFamily}
                    >
                      {row.pathway_name}
                    </text>
                    <rect
                      x={cellX}
                      y={cy + 0.5}
                      width={cellW}
                      height={Math.max(2, rowH - 1)}
                      fill={fill}
                      stroke="#FFFFFF"
                      strokeWidth={0.5}
                    />
                    <text
                      x={cellX + cellW / 2}
                      y={cy + rowH * 0.5 + 1.8}
                      textAnchor="middle"
                      fontSize={Math.min(6.0, rowH * 0.52)}
                      fontWeight={700}
                      fill={textColor}
                      fontFamily={fontFamily}
                    >
                      {`${row.score.toFixed(2)}${star}`}
                    </text>
                  </g>
                );
              })}

              {style.legend_position !== 'none' && (
                <g>
                  <text x={cbarX} y={cbarY - 4} fontSize={5.4} fontWeight={700} fill="#111111" fontFamily={fontFamily}>
                    Activity
                  </text>
                  <rect
                    x={cbarX}
                    y={cbarY}
                    width={7}
                    height={cbarH}
                    fill={`url(#sig-cbar-${gradId})`}
                    stroke="#111111"
                    strokeWidth={0.4}
                  />
                  <text x={cbarX + 9.5} y={cbarY + 3.5} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                    {`+${maxAbs.toFixed(1)}`}
                  </text>
                  <text x={cbarX + 9.5} y={cbarY + cbarH} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                    {`-${maxAbs.toFixed(1)}`}
                  </text>
                </g>
              )}
            </g>
          );
        }

        // Diverging barplot mode (default)
        const scores = rows.map((r) => r.score);
        const minS = Math.min(0, ...scores);
        const maxS = Math.max(0, ...scores);
        const span = Math.max(1, maxS - minS);
        const xTicks = computeNiceTicks(minS - span * 0.14, maxS + span * 0.14, 5, true);
        const mapX = (v: number) =>
          linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);
        const zeroX = mapX(0);
        const barH = Math.max(2, rowH * 0.68);

        return (
          <g>
            <AxisLayer
              plot={plot}
              xDomain={[xTicks.min, xTicks.max]}
              xTicks={xTicks.ticks}
              showYAxis={true}
              yTicks={[]}
              xTitle="Canonical Pathway Activity Score (PROGENy)"
              theme={theme}
              style={style}
            />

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
              const valX = mapX(row.score);
              const isPos = row.score >= 0;
              const isSig = row.padj <= opts.padj_cutoff;
              const fill = isPos ? pal.up : pal.down;
              const star =
                row.padj < 0.001 ? '***' : row.padj < 0.01 ? '**' : row.padj < opts.padj_cutoff ? '*' : '';

              return (
                <g
                  key={row.pathway_name}
                  style={onSelectPathway ? { cursor: 'pointer' } : undefined}
                  onClick={onSelectPathway ? () => onSelectPathway(row) : undefined}
                >
                  <title>
                    {`${row.pathway_name} (${row.direction})\nScore=${row.score.toFixed(2)}, padj=${row.padj.toExponential(2)}, targets=${row.n_targets}\nTop drivers: ${row.top_contributing_genes.slice(0, 6).map((g) => g.target).join(', ')}`}
                  </title>
                  <text
                    x={plot.x - 4}
                    y={cy + labelFont * 0.34}
                    textAnchor="end"
                    fontSize={labelFont}
                    fontWeight={isSig ? 700 : 400}
                    fill={theme.tickLabelColor}
                    fontFamily={fontFamily}
                  >
                    {row.pathway_name}
                  </text>
                  <rect
                    x={Math.min(zeroX, valX)}
                    y={cy - barH / 2}
                    width={Math.max(0.8, Math.abs(valX - zeroX))}
                    height={barH}
                    fill={fill}
                    fillOpacity={isSig ? 0.9 : 0.42}
                    stroke="#111111"
                    strokeWidth={0.4}
                  />
                  {star && (
                    <text
                      x={isPos ? valX + 2.5 : valX - 2.5}
                      y={cy + 2.2}
                      textAnchor={isPos ? 'start' : 'end'}
                      fontSize={6.0}
                      fontWeight={700}
                      fill="#111111"
                      fontFamily={fontFamily}
                    >
                      {star}
                    </text>
                  )}
                </g>
              );
            })}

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
                      <rect x={lx} y={ly - 3.5} width={5.5} height={5.5} fill={item.color} />
                      <text x={lx + 8} y={ly + 1.5} fontSize={5.4} fill="#111111" fontFamily={fontFamily}>
                        {item.label}
                      </text>
                    </g>
                  );
                })}
                <text x={plot.x + plot.width + 6} y={plot.y + 33} fontSize={4.8} fill="#6B7280" fontFamily={fontFamily}>
                  * q&lt;0.05
                </text>
                <text x={plot.x + plot.width + 6} y={plot.y + 41} fontSize={4.8} fill="#6B7280" fontFamily={fontFamily}>
                  ** q&lt;0.01
                </text>
              </g>
            )}
          </g>
        );
      }}
    </ChartFrame>
  );
});
