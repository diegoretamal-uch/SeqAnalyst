import React, { useId, useMemo } from 'react';
import {
  CellTypeResult,
  ChartStyleConfig,
  ColormapId,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { computeDistanceMatrix, hierarchicalCluster } from './clustering';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor, getColormapGradientStops, PALETTES, sampleColormap } from './palettes';
import { resolveStyleConfig } from './theme';

export interface CellTypeHeatmapOptions {
  view: 'heatmap' | 'shifts';
  cluster_rows: boolean;
  show_significance_stars: boolean;
}

export interface CellTypeHeatmapChartProps {
  data: CellTypeResult | null;
  options?: Partial<CellTypeHeatmapOptions>;
  onCellTypeClick?: (cellType: string) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: CellTypeHeatmapOptions = {
  view: 'heatmap',
  cluster_rows: true,
  show_significance_stars: true,
};

export const CellTypeHeatmapChart = React.forwardRef<SVGSVGElement, CellTypeHeatmapChartProps>(
  function CellTypeHeatmapChart(
    { data, options: partialOpts, onCellTypeClick, style: partialStyle, className },
    ref
  ) {
    const opts = { ...DEFAULT_OPTIONS, ...partialOpts };
    const gradId = useId().replace(/:/g, '');
    const effectiveStyle: Partial<ChartStyleConfig> = {
      ...partialStyle,
      colormap: partialStyle?.colormap ?? 'RdYlBu_r',
    };
    const resolvedStyle = resolveStyleConfig(effectiveStyle);
    const colormapId: ColormapId = resolvedStyle.colormap;
    const gradientStops = useMemo(() => getColormapGradientStops(colormapId, 11), [colormapId]);

    return (
      <ChartFrame
        ref={ref}
        chartType="celltype_heatmap"
        style={effectiveStyle}
        className={className}
        extraDefs={
          <linearGradient id={`ct-cbar-${gradId}`} x1="0%" y1="100%" x2="0%" y2="0%">
            {gradientStops.map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </linearGradient>
        }
      >
        {({ style, theme, widthPt, heightPt }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (!data || data.cell_types.length === 0 || data.sample_ids.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No cell-type composition results available"
                fontFamily={fontFamily}
              />
            );
          }

          const pal = PALETTES[style.palette] ?? PALETTES.npg;
          const shiftByType = new Map(data.shifts.map((s) => [s.cell_type, s]));

          if (opts.view === 'shifts' && data.shifts.length > 0) {
            const shifts = [...data.shifts].sort((a, b) => b.diff_score - a.diff_score);
            const maxName = Math.max(8, ...shifts.map((s) => s.cell_type.length));
            const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
            const bottomPad = 28;
            const leftPad = Math.min(widthPt * 0.4, Math.max(58, maxName * 3.6 + 10));
            const rightPad = 22;
            const plot: PlotBox = {
              x: leftPad,
              y: topPad,
              width: Math.max(60, widthPt - leftPad - rightPad),
              height: Math.max(55, heightPt - topPad - bottomPad),
            };
            const diffs = shifts.map((s) => s.diff_score);
            const span = Math.max(0.5, Math.max(0, ...diffs) - Math.min(0, ...diffs));
            const xTicks = computeNiceTicks(
              Math.min(0, ...diffs) - span * 0.14,
              Math.max(0, ...diffs) + span * 0.14,
              5,
              true
            );
            const mapX = (v: number) =>
              linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);
            const zeroX = mapX(0);
            const rowH = plot.height / shifts.length;
            const barH = Math.max(2, rowH * 0.65);
            const labelFont = Math.min(6.4, Math.max(4.4, rowH * 0.54));

            return (
              <g>
                <AxisLayer
                  plot={plot}
                  xDomain={[xTicks.min, xTicks.max]}
                  xTicks={xTicks.ticks}
                  showYAxis={true}
                  yTicks={[]}
                  xTitle={`Cell-Type Shift Score (${data.method})`}
                  theme={theme}
                  style={style}
                />
                <line x1={zeroX} y1={plot.y} x2={zeroX} y2={plot.y + plot.height} stroke={pal.zeroLine} strokeWidth={0.7} strokeDasharray="3,2" />
                {shifts.map((s, idx) => {
                  const cy = plot.y + (idx + 0.5) * rowH;
                  const vx = mapX(s.diff_score);
                  const isPos = s.diff_score >= 0;
                  const star = opts.show_significance_stars
                    ? s.padj < 0.001
                      ? '***'
                      : s.padj < 0.01
                        ? '**'
                        : s.padj < 0.05
                          ? '*'
                          : ''
                    : '';
                  return (
                    <g
                      key={s.cell_type}
                      style={onCellTypeClick ? { cursor: 'pointer' } : undefined}
                      onClick={onCellTypeClick ? () => onCellTypeClick(s.cell_type) : undefined}
                    >
                      <title>{`${s.cell_type} (${s.category}): Δ=${s.diff_score.toFixed(2)}, padj=${s.padj.toExponential(2)}\nMarkers: ${s.matched_markers.join(', ')}`}</title>
                      <text x={plot.x - 4} y={cy + labelFont * 0.34} textAnchor="end" fontSize={labelFont} fill="#111111" fontFamily={fontFamily}>
                        {s.cell_type}
                      </text>
                      <rect
                        x={Math.min(zeroX, vx)}
                        y={cy - barH / 2}
                        width={Math.max(0.8, Math.abs(vx - zeroX))}
                        height={barH}
                        fill={isPos ? pal.up : pal.down}
                        stroke="#111111"
                        strokeWidth={0.4}
                      />
                      {star && (
                        <text x={isPos ? vx + 2.5 : vx - 2.5} y={cy + 2} textAnchor={isPos ? 'start' : 'end'} fontSize={6.0} fontWeight={700} fill="#111111" fontFamily={fontFamily}>
                          {star}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            );
          }

          // Sample × Cell-Type Composition Heatmap (default)
          const nRows = data.cell_types.length;
          const nCols = data.sample_ids.length;
          const rowOrder =
            opts.cluster_rows && nRows >= 3
              ? hierarchicalCluster(computeDistanceMatrix(data.score_matrix, 'euclidean'), 'average').leafOrder
              : Array.from({ length: nRows }, (_, i) => i);

          // Order samples by condition then original order
          const colOrder = Array.from({ length: nCols }, (_, i) => i).sort((a, b) =>
            (data.sample_conditions[a] || '').localeCompare(data.sample_conditions[b] || '') || a - b
          );

          const maxRowChars = Math.max(8, ...data.cell_types.map((c) => c.length));
          const topPad = style.custom_title || style.show_panel_label ? 22 : 14;
          const annotBarH = 5.5;
          const leftPad = Math.min(widthPt * 0.36, Math.max(54, maxRowChars * 3.4 + 12));
          const rightPad = style.legend_position !== 'none' ? 54 : 12;
          const bottomPad = 36;

          const gridX = leftPad;
          const gridY = topPad + annotBarH + 2;
          const gridW = Math.max(45, widthPt - gridX - rightPad);
          const gridH = Math.max(45, heightPt - gridY - bottomPad);

          const cellW = gridW / Math.max(1, nCols);
          const cellH = gridH / Math.max(1, nRows);

          let minV = Infinity;
          let maxV = -Infinity;
          for (const r of data.score_matrix) {
            for (const v of r) {
              if (Number.isFinite(v)) {
                minV = Math.min(minV, v);
                maxV = Math.max(maxV, v);
              }
            }
          }
          if (!Number.isFinite(minV)) {
            minV = -1;
            maxV = 1;
          }
          const absMax = Math.max(1e-3, Math.abs(minV), Math.abs(maxV));
          const vMin = minV < 0 ? -absMax : minV;
          const vMax = minV < 0 ? absMax : Math.max(minV + 1e-3, maxV);

          const uniqueConds = Array.from(new Set(data.sample_conditions));
          const condColor = new Map<string, string>();
          uniqueConds.forEach((c, idx) => condColor.set(c, getCategoricalColor(style.palette, idx)));

          const rowFont = Math.min(6.4, Math.max(4.2, cellH * 0.65));
          const colFont = Math.min(6.2, Math.max(4.0, cellW * 0.65));
          const cbarX = gridX + gridW + 8;
          const cbarY = gridY + 8;
          const cbarH = Math.min(48, gridH * 0.55);

          return (
            <g>
              {/* Condition annotation bar */}
              {colOrder.map((origC, cPos) => {
                const cond = data.sample_conditions[origC] ?? 'Sample';
                return (
                  <rect
                    key={`cond-${origC}`}
                    x={gridX + cPos * cellW}
                    y={topPad}
                    width={cellW + 0.15}
                    height={annotBarH}
                    fill={condColor.get(cond) ?? '#6B7280'}
                  >
                    <title>{`${data.sample_ids[origC]} (${cond})`}</title>
                  </rect>
                );
              })}

              {/* Matrix cells */}
              {rowOrder.map((origR, rPos) => {
                const ct = data.cell_types[origR];
                const vals = data.score_matrix[origR] ?? [];
                const shift = shiftByType.get(ct);
                const star =
                  opts.show_significance_stars && shift
                    ? shift.padj < 0.001
                      ? ' ***'
                      : shift.padj < 0.01
                        ? ' **'
                        : shift.padj < 0.05
                          ? ' *'
                          : ''
                    : '';

                return (
                  <g key={`row-${ct}`}>
                    {colOrder.map((origC, cPos) => {
                      const v = vals[origC] ?? 0;
                      const t = (v - vMin) / Math.max(1e-9, vMax - vMin);
                      return (
                        <rect
                          key={`c-${origR}-${origC}`}
                          x={gridX + cPos * cellW}
                          y={gridY + rPos * cellH}
                          width={cellW + 0.15}
                          height={cellH + 0.15}
                          fill={sampleColormap(colormapId, t)}
                        >
                          <title>{`${ct} | ${data.sample_ids[origC]} (${data.sample_conditions[origC]}): ${v.toFixed(3)}`}</title>
                        </rect>
                      );
                    })}
                    <text
                      x={gridX - 4}
                      y={gridY + (rPos + 0.5) * cellH + rowFont * 0.34}
                      textAnchor="end"
                      fontSize={rowFont}
                      fontWeight={star ? 700 : 400}
                      fill="#111111"
                      fontFamily={fontFamily}
                      style={onCellTypeClick ? { cursor: 'pointer' } : undefined}
                      onClick={onCellTypeClick ? () => onCellTypeClick(ct) : undefined}
                    >
                      {`${ct}${star}`}
                    </text>
                  </g>
                );
              })}

              <rect x={gridX} y={gridY} width={gridW} height={gridH} fill="none" stroke="#111111" strokeWidth={0.5} />

              {/* Sample names */}
              {colOrder.map((origC, cPos) => {
                const lx = gridX + (cPos + 0.5) * cellW;
                const ly = gridY + gridH + 3.5;
                return (
                  <text
                    key={`sm-${origC}`}
                    x={lx}
                    y={ly}
                    textAnchor="end"
                    fontSize={colFont}
                    fill="#111111"
                    fontFamily={fontFamily}
                    transform={`rotate(-45, ${lx}, ${ly})`}
                  >
                    {data.sample_ids[origC]}
                  </text>
                );
              })}

              {style.legend_position !== 'none' && (
                <g>
                  <text x={cbarX} y={cbarY - 4} fontSize={5.4} fontWeight={700} fill="#111111" fontFamily={fontFamily}>
                    Score
                  </text>
                  <rect x={cbarX} y={cbarY} width={6.5} height={cbarH} fill={`url(#ct-cbar-${gradId})`} stroke="#111111" strokeWidth={0.4} />
                  <text x={cbarX + 9} y={cbarY + 3.5} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                    {vMax.toFixed(1)}
                  </text>
                  <text x={cbarX + 9} y={cbarY + cbarH} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                    {vMin.toFixed(1)}
                  </text>
                  {uniqueConds.slice(0, 5).map((cond, idx) => {
                    const sy = cbarY + cbarH + 12 + idx * 8.5;
                    return (
                      <g key={cond}>
                        <rect x={cbarX} y={sy - 4} width={4.8} height={4.8} fill={condColor.get(cond) ?? '#6B7280'} />
                        <text x={cbarX + 7} y={sy} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                          {cond}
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
