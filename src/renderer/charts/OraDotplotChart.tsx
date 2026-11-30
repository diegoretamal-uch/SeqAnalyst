import React, { useId, useMemo } from 'react';
import {
  ChartStyleConfig,
  ColormapId,
  OraDotplotOptions,
  OraPathwayRow,
  OraResult,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap, safeNegLog10Padj, wrapTextLines } from './axes';
import { computeConstantGapSizeLegend } from './GSEADotplotChart';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getColormapGradientStops, sampleColormap } from './palettes';
import { resolveStyleConfig } from './theme';

export interface OraDotplotChartProps {
  data: OraResult | null;
  options?: Partial<OraDotplotOptions>;
  onPathwayClick?: (pathway: OraPathwayRow) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: OraDotplotOptions = {
  top_n: 15,
  direction_filter: 'All',
  padj_cutoff: 0.05,
  plot_mode: 'dot',
};

export const OraDotplotChart = React.forwardRef<SVGSVGElement, OraDotplotChartProps>(
  function OraDotplotChart(
    { data, options: partialOpts, onPathwayClick, style: partialStyle, className },
    ref
  ) {
    const opts = { ...DEFAULT_OPTIONS, ...partialOpts };
    const gradId = useId().replace(/:/g, '');
    const effectiveStyle: Partial<ChartStyleConfig> = {
      ...partialStyle,
      colormap: partialStyle?.colormap ?? 'Viridis',
    };
    const resolvedStyle = resolveStyleConfig(effectiveStyle);
    const colormapId: ColormapId = resolvedStyle.colormap;
    const gradientStops = useMemo(() => getColormapGradientStops(colormapId, 11), [colormapId]);

    return (
      <ChartFrame
        ref={ref}
        chartType="ora_dotplot"
        style={effectiveStyle}
        className={className}
        extraDefs={
          <linearGradient id={`ora-cbar-${gradId}`} x1="0%" y1="100%" x2="0%" y2="0%">
            {gradientStops.map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </linearGradient>
        }
      >
        {({ style, theme, widthPt, heightPt }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (!data || data.pathways.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No over-representation analysis (ORA) results loaded"
                fontFamily={fontFamily}
              />
            );
          }

          let filtered = data.pathways.filter(
            (p) => Number.isFinite(p.padj) && p.padj <= opts.padj_cutoff
          );
          let fallbackUsed = false;
          if (filtered.length === 0) {
            fallbackUsed = true;
            filtered = [...data.pathways];
          }

          const topRows = [...filtered]
            .sort((a, b) => a.padj - b.padj || b.overlap_count - a.overlap_count)
            .slice(0, Math.max(1, opts.top_n));

          const wrappedLabels = topRows.map((p) =>
            wrapTextLines(p.display_name || p.pathway_id, 30, 2)
          );
          const maxLabelChars = Math.max(
            12,
            ...wrappedLabels.flatMap((lines) => lines.map((l) => l.length))
          );

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 28;
          const leftPad = Math.min(widthPt * 0.44, Math.max(66, maxLabelChars * 3.1 + 10));
          const rightPad = style.legend_position !== 'none' ? 56 : 14;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(55, widthPt - leftPad - rightPad),
            height: Math.max(55, heightPt - topPad - bottomPad),
          };

          const negLogs = topRows.map((r) =>
            r.neg_log10_padj > 0 ? r.neg_log10_padj : safeNegLog10Padj(r.padj)
          );
          const maxNegLog = Math.max(2, ...negLogs);
          const qmax = Math.max(2, Math.ceil(maxNegLog));

          const isBar = opts.plot_mode === 'bar';
          const xVals = isBar ? negLogs : topRows.map((r) => r.gene_ratio);
          const minX = isBar ? 0 : Math.min(...xVals);
          const maxX = Math.max(1e-4, ...xVals);
          const xPad = isBar ? maxX * 0.14 : Math.max(0.02, (maxX - minX) * 0.16);
          const xTicks = computeNiceTicks(
            isBar ? 0 : Math.max(0, minX - xPad),
            maxX + xPad,
            5,
            isBar
          );
          const mapX = (v: number) =>
            linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);

          const rowH = plot.height / Math.max(1, topRows.length);
          const yLabelFont = Math.min(6.4, Math.max(4.4, rowH * 0.42));

          const counts = topRows.map((r) => Math.max(1, r.overlap_count));
          const minCnt = Math.min(...counts);
          const maxCnt = Math.max(...counts);
          const rMin = 2.2;
          const rMax = 5.6;
          const countToRadius = (c: number) => {
            if (maxCnt <= minCnt) return (rMin + rMax) * 0.5;
            const t = Math.max(0, Math.min(1, (c - minCnt) / (maxCnt - minCnt)));
            return rMin + (rMax - rMin) * Math.sqrt(t);
          };

          const midCnt = Math.round((minCnt + maxCnt) / 2);
          const legSizes = maxCnt - minCnt >= 4 ? [minCnt, midCnt, maxCnt] : [minCnt, maxCnt];
          const sizeLegend = computeConstantGapSizeLegend(
            legSizes,
            minCnt,
            maxCnt,
            rMin,
            rMax,
            3.8
          );

          const legX = plot.x + plot.width + 8;
          const cbarY = plot.y + 10;
          const cbarH = Math.min(40, plot.height * 0.34);
          const sizeBoxTop = cbarY + cbarH + 22;

          return (
            <g>
              <AxisLayer
                plot={plot}
                xDomain={[xTicks.min, xTicks.max]}
                xTicks={xTicks.ticks}
                showYAxis={true}
                yTicks={[]}
                xTitle={isBar ? '−log₁₀(FDR)' : `Gene Ratio (${data.direction_filter} DEGs)`}
                theme={theme}
                style={style}
              />

              {topRows.map((row, idx) => {
                const cy = plot.y + (idx + 0.5) * rowH;
                const negLog = negLogs[idx];
                const fill = sampleColormap(colormapId, Math.min(1, negLog / qmax));
                const lines = wrappedLabels[idx];
                const lineStep = yLabelFont * 1.15;
                const startY = cy - ((lines.length - 1) * lineStep) / 2 + yLabelFont * 0.32;

                return (
                  <g
                    key={row.pathway_id}
                    style={onPathwayClick ? { cursor: 'pointer' } : undefined}
                    onClick={onPathwayClick ? () => onPathwayClick(row) : undefined}
                  >
                    <title>
                      {`${row.display_name || row.pathway_id}\nOverlap: ${row.overlap_count}/${row.pathway_size} (GeneRatio=${row.gene_ratio.toFixed(3)}, OR=${row.odds_ratio.toFixed(2)})\npadj=${row.padj.toExponential(2)}\nGenes: ${row.overlap_genes.slice(0, 12).join(', ')}`}
                    </title>
                    <line
                      x1={plot.x}
                      y1={cy}
                      x2={plot.x + plot.width}
                      y2={cy}
                      stroke="#E5E7EB"
                      strokeWidth={0.35}
                    />
                    {lines.map((line, lIdx) => (
                      <text
                        key={`yl-${lIdx}`}
                        x={plot.x - 4.5}
                        y={startY + lIdx * lineStep}
                        textAnchor="end"
                        fontSize={yLabelFont}
                        fill={theme.tickLabelColor}
                        fontFamily={fontFamily}
                      >
                        {line}
                      </text>
                    ))}
                    {isBar ? (
                      <>
                        <rect
                          x={plot.x}
                          y={cy - Math.min(10, rowH * 0.65) / 2}
                          width={Math.max(1, mapX(negLog) - plot.x)}
                          height={Math.min(10, rowH * 0.65)}
                          fill={fill}
                          stroke="#111111"
                          strokeWidth={0.4}
                        />
                        <text
                          x={mapX(negLog) + 2.5}
                          y={cy + 1.8}
                          fontSize={4.8}
                          fill="#374151"
                          fontFamily={fontFamily}
                        >
                          {`${row.overlap_count}/${row.pathway_size}`}
                        </text>
                      </>
                    ) : (
                      <circle
                        cx={mapX(row.gene_ratio)}
                        cy={cy}
                        r={countToRadius(row.overlap_count)}
                        fill={fill}
                        stroke="#111111"
                        strokeWidth={0.45}
                      />
                    )}
                  </g>
                );
              })}

              {fallbackUsed && (
                <text x={plot.x + 3} y={plot.y + 7} fontSize={5.0} fill="#6B7280" fontFamily={fontFamily}>
                  {`Showing top ORA sets (none below FDR ${opts.padj_cutoff})`}
                </text>
              )}

              {style.legend_position !== 'none' && (
                <g>
                  <text x={legX} y={cbarY - 5} fontSize={5.4} fontWeight={700} fill="#111111" fontFamily={fontFamily}>
                    −log₁₀(FDR)
                  </text>
                  <rect
                    x={legX}
                    y={cbarY}
                    width={6.5}
                    height={cbarH}
                    fill={`url(#ora-cbar-${gradId})`}
                    stroke="#111111"
                    strokeWidth={0.4}
                  />
                  <text x={legX + 9} y={cbarY + 3.5} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                    {qmax}
                  </text>
                  <text x={legX + 9} y={cbarY + cbarH} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                    0
                  </text>

                  {!isBar && (
                    <g>
                      <text x={legX} y={sizeBoxTop - 3} fontSize={5.4} fontWeight={700} fill="#111111" fontFamily={fontFamily}>
                        Gene Count
                      </text>
                      <rect
                        x={legX}
                        y={sizeBoxTop}
                        width={42}
                        height={sizeLegend.totalHeightPt + 12}
                        fill="#FFFFFF"
                        stroke="#D1D5DB"
                        strokeWidth={0.45}
                        rx={1.5}
                      />
                      {sizeLegend.items.map((item) => (
                        <g key={item.size}>
                          <circle
                            cx={legX + 10}
                            cy={sizeBoxTop + 5 + item.cyOffsetPt}
                            r={item.radiusPt}
                            fill="#9CA3AF"
                            fillOpacity={0.55}
                            stroke="#111111"
                            strokeWidth={0.45}
                          />
                          <text
                            x={legX + 20}
                            y={sizeBoxTop + 5 + item.cyOffsetPt + 1.8}
                            fontSize={5.2}
                            fill="#111111"
                            fontFamily={fontFamily}
                          >
                            {item.size}
                          </text>
                        </g>
                      ))}
                    </g>
                  )}
                </g>
              )}
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
