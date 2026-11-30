import React, { useId, useMemo } from 'react';
import {
  BiologicalTheme,
  ChartStyleConfig,
  ColormapId,
  GseaDotplotOptions,
  GseaPathwayRow,
  GseaResult,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import {
  computeNiceTicks,
  linearMap,
  safeNegLog10Padj,
  wrapTextLines,
} from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getColormapGradientStops, PALETTES, sampleColormap } from './palettes';
import { resolveStyleConfig } from './theme';

export interface GSEADotplotChartProps {
  data: GseaResult | null;
  themes?: BiologicalTheme[] | null;
  options?: Partial<GseaDotplotOptions>;
  style?: Partial<ChartStyleConfig>;
  onPathwayClick?: (pathway: GseaPathwayRow) => void;
  onThemeClick?: (theme: BiologicalTheme) => void;
  className?: string;
}

const DEFAULT_DOTPLOT_OPTIONS: GseaDotplotOptions = {
  top_n: 15,
  direction_filter: 'Both',
  padj_cutoff: 0.25,
  qmax_clip: 10,
  wrap_width: 30,
  sort_by: 'nes',
  collapse_redundant: false,
  jaccard_threshold: 0.5,
};

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const g of a) {
    if (b.has(g)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Deterministic client-side Jaccard clustering fallback when `collapse_redundant`
 * is toggled without pre-computed `themes` from `/api/v1/gsea/collapse`.
 */
export function clusterPathwaysIntoThemes(
  pathways: GseaPathwayRow[],
  jaccardThreshold = 0.5
): BiologicalTheme[] {
  if (pathways.length === 0) return [];
  const sorted = [...pathways].sort((a, b) => a.padj - b.padj || Math.abs(b.nes) - Math.abs(a.nes));
  const geneSets = sorted.map((p) => new Set(p.leading_edge_genes.map((g) => g.toUpperCase())));
  const visited = new Array<boolean>(sorted.length).fill(false);
  const themes: BiologicalTheme[] = [];

  for (let i = 0; i < sorted.length; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const queue = [i];
    const members: number[] = [i];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (let j = 0; j < sorted.length; j++) {
        if (visited[j]) continue;
        if (sorted[curr].direction !== sorted[j].direction) continue;
        if (jaccardSimilarity(geneSets[curr], geneSets[j]) >= jaccardThreshold) {
          visited[j] = true;
          queue.push(j);
          members.push(j);
        }
      }
    }
    const rep = sorted[members[0]];
    const unionGenes = new Set<string>();
    for (const idx of members) {
      for (const g of sorted[idx].leading_edge_genes) unionGenes.add(g);
    }
    themes.push({
      theme_id: `theme_${rep.pathway_id}`,
      theme_name: rep.display_name || rep.pathway_id,
      representative_pathway_id: rep.pathway_id,
      representative_display_name: rep.display_name || rep.pathway_id,
      nes: rep.nes,
      padj: rep.padj,
      direction: rep.direction,
      member_pathway_ids: members.map((m) => sorted[m].pathway_id),
      member_display_names: members.map((m) => sorted[m].display_name || sorted[m].pathway_id),
      n_members: members.length,
      union_leading_edge_genes: Array.from(unionGenes),
    });
  }
  return themes;
}

export interface SizeLegendItem {
  size: number;
  radiusPt: number;
  cyOffsetPt: number;
}

/**
 * Computes bubble radii (area-proportional) and vertical centers with a strictly
 * constant edge-to-edge gap between consecutive circles in the size legend box.
 */
export function computeConstantGapSizeLegend(
  sizes: number[],
  minSize: number,
  maxSize: number,
  rMinPt = 2.0,
  rMaxPt = 5.6,
  edgeGapPt = 4.0
): { items: SizeLegendItem[]; totalHeightPt: number } {
  const uniqueSizes = Array.from(new Set(sizes.map((s) => Math.max(1, Math.round(s))))).sort(
    (a, b) => a - b
  );
  const span = Math.max(1, maxSize - minSize);

  const items: SizeLegendItem[] = [];
  let cursorY = 0;

  uniqueSizes.forEach((s, idx) => {
    const t = Math.max(0, Math.min(1, (s - minSize) / span));
    const r = rMinPt + (rMaxPt - rMinPt) * Math.sqrt(t);
    if (idx === 0) {
      cursorY = r;
    } else {
      const prev = items[idx - 1];
      cursorY = prev.cyOffsetPt + prev.radiusPt + edgeGapPt + r;
    }
    items.push({ size: s, radiusPt: r, cyOffsetPt: cursorY });
  });

  const last = items[items.length - 1];
  const totalHeightPt = last ? last.cyOffsetPt + last.radiusPt : 0;
  return { items, totalHeightPt };
}

export const GSEADotplotChart = React.forwardRef<SVGSVGElement, GSEADotplotChartProps>(
  function GSEADotplotChart(
    { data, themes: propThemes, options: partialOpts, style: partialStyle, onPathwayClick, onThemeClick, className },
    ref
  ) {
    const opts = { ...DEFAULT_DOTPLOT_OPTIONS, ...partialOpts };
    const gradId = useId().replace(/:/g, '');

    const effectiveStyleInput: Partial<ChartStyleConfig> = {
      ...partialStyle,
      colormap: partialStyle?.colormap ?? 'Viridis',
    };
    const resolvedStyle = resolveStyleConfig(effectiveStyleInput);
    const colormapId: ColormapId = resolvedStyle.colormap;
    const gradientStops = useMemo(() => getColormapGradientStops(colormapId, 11), [colormapId]);

    return (
      <ChartFrame
        ref={ref}
        chartType="gsea_dotplot"
        style={effectiveStyleInput}
        className={className}
        extraDefs={
          <linearGradient id={`gsea-cbar-${gradId}`} x1="0%" y1="100%" x2="0%" y2="0%">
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
                message="No GSEA pathway results loaded"
                fontFamily={fontFamily}
              />
            );
          }

          const pal = PALETTES[style.palette] ?? PALETTES.npg;

          const isCollapsed = Boolean(opts.collapse_redundant);
          const pathwayById = new Map<string, GseaPathwayRow>(
            data.pathways.map((p) => [p.pathway_id, p])
          );

          interface DotDisplayRow {
            id: string;
            label: string;
            nes: number;
            padj: number;
            neg_log10_padj: number;
            size: number;
            nMembers: number;
            memberNames: string[];
            pathway?: GseaPathwayRow;
            themeObj?: BiologicalTheme;
          }

          let displayRows: DotDisplayRow[] = [];
          let cutoffNotice = false;

          if (isCollapsed) {
            const sourceThemes =
              propThemes && propThemes.length > 0
                ? propThemes
                : clusterPathwaysIntoThemes(
                    data.pathways.filter((p) => Number.isFinite(p.padj) && p.padj <= opts.padj_cutoff),
                    opts.jaccard_threshold ?? 0.5
                  );

            let filteredThemes = sourceThemes.filter((t) => {
              if (!Number.isFinite(t.padj) || t.padj > opts.padj_cutoff) return false;
              if (opts.direction_filter === 'Pos') return t.nes > 0;
              if (opts.direction_filter === 'Neg') return t.nes < 0;
              return true;
            });

            if (filteredThemes.length === 0) {
              cutoffNotice = true;
              const fallbackSource =
                propThemes && propThemes.length > 0
                  ? propThemes
                  : clusterPathwaysIntoThemes(data.pathways, opts.jaccard_threshold ?? 0.5);
              filteredThemes = fallbackSource.filter((t) => {
                if (opts.direction_filter === 'Pos') return t.nes > 0;
                if (opts.direction_filter === 'Neg') return t.nes < 0;
                return true;
              });
            }

            const topThemes = [...filteredThemes]
              .sort((a, b) =>
                opts.sort_by === 'padj'
                  ? a.padj - b.padj
                  : Math.abs(b.nes) - Math.abs(a.nes)
              )
              .slice(0, Math.max(1, opts.top_n))
              .sort((a, b) => b.nes - a.nes);

            displayRows = topThemes.map((t) => {
              const rep = pathwayById.get(t.representative_pathway_id);
              return {
                id: t.theme_id,
                label: t.theme_name || t.representative_display_name || t.representative_pathway_id,
                nes: t.nes,
                padj: t.padj,
                neg_log10_padj: safeNegLog10Padj(t.padj),
                size: rep?.size ?? Math.max(1, t.union_leading_edge_genes.length),
                nMembers: t.n_members,
                memberNames: t.member_display_names,
                pathway: rep,
                themeObj: t,
              };
            });
          } else {
            let filtered = data.pathways.filter((p) => {
              if (!Number.isFinite(p.padj) || p.padj > opts.padj_cutoff) return false;
              if (opts.direction_filter === 'Pos') return p.nes > 0;
              if (opts.direction_filter === 'Neg') return p.nes < 0;
              return true;
            });

            // Fallback to top pathways by padj if none meet strict cutoff
            if (filtered.length === 0) {
              cutoffNotice = true;
              filtered = data.pathways.filter((p) => {
                if (opts.direction_filter === 'Pos') return p.nes > 0;
                if (opts.direction_filter === 'Neg') return p.nes < 0;
                return true;
              });
            }

            const topRows = [...filtered]
              .sort((a, b) =>
                opts.sort_by === 'padj'
                  ? a.padj - b.padj
                  : Math.abs(b.nes) - Math.abs(a.nes)
              )
              .slice(0, Math.max(1, opts.top_n))
              .sort((a, b) => b.nes - a.nes); // Highest NES at top

            displayRows = topRows.map((p) => ({
              id: p.pathway_id,
              label: p.display_name || p.pathway_id,
              nes: p.nes,
              padj: p.padj,
              neg_log10_padj: p.neg_log10_padj,
              size: p.size,
              nMembers: 1,
              memberNames: [p.display_name || p.pathway_id],
              pathway: p,
            }));
          }

          if (displayRows.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No pathways match selected GSEA filter"
                fontFamily={fontFamily}
              />
            );
          }

          const wrappedLabels = displayRows.map((p) =>
            wrapTextLines(p.label, opts.wrap_width, 2)
          );
          const maxLabelChars = Math.max(
            12,
            ...wrappedLabels.flatMap((lines) => lines.map((l) => l.length))
          );

          const topPad = style.custom_title || style.show_panel_label ? 18 : 10;
          const bottomPad = 28;
          const leftPad = Math.min(widthPt * 0.44, Math.max(66, maxLabelChars * 3.1 + 10));
          const rightPad = style.legend_position !== 'none' ? 56 : 12;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(55, widthPt - leftPad - rightPad),
            height: Math.max(55, heightPt - topPad - bottomPad),
          };

          const nesVals = displayRows.map((r) => r.nes);
          const minNes = Math.min(...nesVals);
          const maxNes = Math.max(...nesVals);
          const xPad = Math.max(0.25, (maxNes - minNes) * 0.14);
          const includeZero = opts.direction_filter === 'Both' || (minNes <= 0 && maxNes >= 0);
          const xTicks = computeNiceTicks(minNes - xPad, maxNes + xPad, 5, includeZero);

          const sizes = displayRows.map((r) => Math.max(1, r.size));
          const minSize = Math.min(...sizes);
          const maxSize = Math.max(...sizes);
          const rMinPt = 2.1;
          const rMaxPt = 5.8;

          const sizeToRadius = (sz: number): number => {
            if (maxSize <= minSize) return (rMinPt + rMaxPt) * 0.5;
            const t = Math.max(0, Math.min(1, (sz - minSize) / (maxSize - minSize)));
            return rMinPt + (rMaxPt - rMinPt) * Math.sqrt(t);
          };

          const qmax = Math.max(1, opts.qmax_clip);
          const mapX = (v: number) =>
            linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);

          const rowH = plot.height / displayRows.length;
          const yLabelFont = Math.min(6.4, Math.max(4.4, rowH * 0.42));

          // Size legend data (3 representative sizes with constant edge-to-edge gap)
          const midSize = Math.round((minSize + maxSize) / 2);
          const legendSizes =
            maxSize - minSize >= 4 ? [minSize, midSize, maxSize] : [minSize, maxSize];
          const sizeLegend = computeConstantGapSizeLegend(
            legendSizes,
            minSize,
            maxSize,
            rMinPt,
            rMaxPt,
            4.0
          );

          const legX = plot.x + plot.width + 8;
          const cbarY = plot.y + 10;
          const cbarW = 6.5;
          const cbarH = Math.min(44, plot.height * 0.34);

          const sizeBoxTop = cbarY + cbarH + 22;
          const sizeBoxW = 42;
          const sizeBoxH = sizeLegend.totalHeightPt + 14;

          return (
            <g>
              <AxisLayer
                plot={plot}
                xDomain={[xTicks.min, xTicks.max]}
                xTicks={xTicks.ticks}
                showYAxis={true}
                yTicks={[]}
                xTitle="Normalized Enrichment Score (NES)"
                theme={theme}
                style={style}
              />

              {/* Zero reference line */}
              {xTicks.min <= 0 && xTicks.max >= 0 && (
                <line
                  x1={mapX(0)}
                  y1={plot.y}
                  x2={mapX(0)}
                  y2={plot.y + plot.height}
                  stroke={pal.zeroLine}
                  strokeWidth={0.65}
                  strokeDasharray="3,2"
                />
              )}

              {/* Pathway / Collapsed Biological Theme rows, guides, bubbles, wrapped labels */}
              {displayRows.map((row, idx) => {
                const cy = plot.y + (idx + 0.5) * rowH;
                const cx = mapX(row.nes);
                const r = sizeToRadius(row.size);
                const negLogQ = Math.min(
                  qmax,
                  row.neg_log10_padj > 0 ? row.neg_log10_padj : safeNegLog10Padj(row.padj)
                );
                const fill = sampleColormap(colormapId, negLogQ / qmax);
                const lines = wrappedLabels[idx];
                const lineStep = yLabelFont * 1.15;
                const startY =
                  cy - ((lines.length - 1) * lineStep) / 2 + yLabelFont * 0.32;
                const clickable = Boolean(
                  (row.themeObj && onThemeClick) || (row.pathway && onPathwayClick)
                );
                const handleClick = clickable
                  ? () => {
                      if (row.themeObj && onThemeClick) onThemeClick(row.themeObj);
                      if (row.pathway && onPathwayClick) onPathwayClick(row.pathway);
                    }
                  : undefined;
                const badgeText = `${row.nMembers} pathways`;
                const badgeW = badgeText.length * 3.0 + 5;
                const placeBadgeLeft = cx + r + 3 + badgeW > plot.x + plot.width;
                const badgeX = placeBadgeLeft ? cx - r - 3 - badgeW : cx + r + 3;

                return (
                  <g key={row.id}>
                    <line
                      x1={plot.x}
                      y1={cy}
                      x2={plot.x + plot.width}
                      y2={cy}
                      stroke="#E5E7EB"
                      strokeWidth={0.35}
                    />
                    <line
                      x1={plot.x}
                      y1={cy}
                      x2={plot.x - 2.6}
                      y2={cy}
                      stroke={theme.tickColor}
                      strokeWidth={0.55}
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
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill={fill}
                      stroke="#111111"
                      strokeWidth={0.45}
                      style={clickable ? { cursor: 'pointer' } : undefined}
                      onClick={handleClick}
                    >
                      <title>
                        {isCollapsed
                          ? `${row.label} (${row.nMembers} pathways)\nNES=${row.nes.toFixed(2)}, padj=${row.padj.toExponential(2)}\nMembers: ${row.memberNames.join('; ')}`
                          : `${row.label}\nNES=${row.nes.toFixed(2)}, padj=${row.padj.toExponential(2)}, size=${row.size}`}
                      </title>
                    </circle>
                    {isCollapsed && row.nMembers > 1 && (
                      <g data-theme-badge="true">
                        <rect
                          x={badgeX}
                          y={cy - 4.0}
                          width={badgeW}
                          height={8.0}
                          rx={2}
                          fill="#F3F4F6"
                          stroke="#9CA3AF"
                          strokeWidth={0.35}
                        />
                        <text
                          x={badgeX + badgeW / 2}
                          y={cy + 1.6}
                          textAnchor="middle"
                          fontSize={4.6}
                          fontWeight={700}
                          fill="#374151"
                          fontFamily={fontFamily}
                        >
                          {badgeText}
                        </text>
                        <title>{`Collapsed theme members (${row.nMembers}):\n${row.memberNames.join('\n')}`}</title>
                      </g>
                    )}
                  </g>
                );
              })}

              {cutoffNotice && (
                <text
                  x={plot.x + 3}
                  y={plot.y + 7}
                  fontSize={5.2}
                  fill="#6B7280"
                  fontFamily={fontFamily}
                >
                  {`Showing top sets (none below FDR ${opts.padj_cutoff})`}
                </text>
              )}

              {/* Legends: Colorbar (-log10 q) + Constant Edge-to-Edge Gap Size Legend Box */}
              {style.legend_position !== 'none' && (
                <g>
                  <text
                    x={legX}
                    y={cbarY - 6}
                    fontSize={5.4}
                    fontWeight={700}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    −log₁₀(FDR)
                  </text>
                  <rect
                    x={legX}
                    y={cbarY}
                    width={cbarW}
                    height={cbarH}
                    fill={`url(#gsea-cbar-${gradId})`}
                    stroke="#111111"
                    strokeWidth={0.4}
                  />
                  <text
                    x={legX + cbarW + 2.5}
                    y={cbarY + 3.5}
                    fontSize={5.0}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {`≥${qmax}`}
                  </text>
                  <text
                    x={legX + cbarW + 2.5}
                    y={cbarY + cbarH}
                    fontSize={5.0}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    0
                  </text>

                  {/* Size Legend Box with constant edge-to-edge gap */}
                  <g data-size-legend-box="true">
                    <text
                      x={legX}
                      y={sizeBoxTop - 3}
                      fontSize={5.4}
                      fontWeight={700}
                      fill="#111111"
                      fontFamily={fontFamily}
                    >
                      Set Size
                    </text>
                    <rect
                      x={legX}
                      y={sizeBoxTop}
                      width={sizeBoxW}
                      height={sizeBoxH}
                      fill="#FFFFFF"
                      stroke="#D1D5DB"
                      strokeWidth={0.45}
                      rx={1.5}
                    />
                    {sizeLegend.items.map((item) => {
                      const cx = legX + 10;
                      const cy = sizeBoxTop + 6 + item.cyOffsetPt;
                      return (
                        <g key={`sz-${item.size}`}>
                          <circle
                            cx={cx}
                            cy={cy}
                            r={item.radiusPt}
                            fill="#9CA3AF"
                            fillOpacity={0.55}
                            stroke="#111111"
                            strokeWidth={0.45}
                          />
                          <text
                            x={legX + 20}
                            y={cy + 1.8}
                            fontSize={5.2}
                            fill="#111111"
                            fontFamily={fontFamily}
                          >
                            {item.size}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                </g>
              )}
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
