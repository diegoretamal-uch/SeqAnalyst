import React, { useId, useMemo } from 'react';
import {
  ChartStyleConfig,
  ColormapId,
  EnrichmentMapNode,
  EnrichmentMapOptions,
  GseaCollapseResult,
} from '@shared/types';
import { ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { linearMap } from './axes';
import { CollisionObstacleCircle, resolveLabelCollisions } from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor, getColormapGradientStops, sampleColormap } from './palettes';
import { resolveStyleConfig } from './theme';

export interface EnrichmentMapChartProps {
  data: GseaCollapseResult | null;
  options?: Partial<EnrichmentMapOptions>;
  onNodeClick?: (node: EnrichmentMapNode) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: EnrichmentMapOptions = {
  edge_min_jaccard: 0.25,
  show_theme_hulls: true,
  show_labels: true,
  max_nodes: 40,
};

function computeDeterministicForceCoords(
  nodes: EnrichmentMapNode[],
  edges: Array<{ source: string; target: string; jaccard: number }>
): Map<string, { x: number; y: number }> {
  const coords = new Map<string, { x: number; y: number }>();
  const n = nodes.length;
  if (n === 0) return coords;

  const needLayout = nodes.every(
    (nd) => Math.abs(nd.x) < 1e-6 && Math.abs(nd.y) < 1e-6
  );
  if (!needLayout) {
    for (const nd of nodes) coords.set(nd.pathway_id, { x: nd.x, y: nd.y });
    return coords;
  }

  // Deterministic initial circle grouped by theme_id
  const sorted = [...nodes].sort((a, b) => a.theme_id.localeCompare(b.theme_id) || a.pathway_id.localeCompare(b.pathway_id));
  const pos = sorted.map((_, i) => {
    const ang = (i / n) * Math.PI * 2;
    return { x: Math.cos(ang), y: Math.sin(ang) };
  });
  const idToIdx = new Map(sorted.map((nd, i) => [nd.pathway_id, i]));

  for (let iter = 0; iter < 90; iter++) {
    const cool = 0.15 * (1 - iter / 95);
    const fx = new Array<number>(n).fill(0);
    const fy = new Array<number>(n).fill(0);

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i].x - pos[j].x;
        const dy = pos[i].y - pos[j].y;
        const d2 = Math.max(0.01, dx * dx + dy * dy);
        const d = Math.sqrt(d2);
        const rep = 0.22 / d2;
        fx[i] += (dx / d) * rep;
        fy[i] += (dy / d) * rep;
        fx[j] -= (dx / d) * rep;
        fy[j] -= (dy / d) * rep;
      }
    }

    for (const e of edges) {
      const i = idToIdx.get(e.source);
      const j = idToIdx.get(e.target);
      if (i === undefined || j === undefined) continue;
      const dx = pos[j].x - pos[i].x;
      const dy = pos[j].y - pos[i].y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const attr = d * d * (0.4 + e.jaccard);
      fx[i] += (dx / d) * attr;
      fy[i] += (dy / d) * attr;
      fx[j] -= (dx / d) * attr;
      fy[j] -= (dy / d) * attr;
    }

    // Weak gravity to origin
    for (let i = 0; i < n; i++) {
      fx[i] -= pos[i].x * 0.08;
      fy[i] -= pos[i].y * 0.08;
      pos[i].x += Math.max(-0.25, Math.min(0.25, fx[i] * cool));
      pos[i].y += Math.max(-0.25, Math.min(0.25, fy[i] * cool));
    }
  }

  sorted.forEach((nd, i) => coords.set(nd.pathway_id, pos[i]));
  return coords;
}

export const EnrichmentMapChart = React.forwardRef<SVGSVGElement, EnrichmentMapChartProps>(
  function EnrichmentMapChart(
    { data, options: partialOpts, onNodeClick, style: partialStyle, className },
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
        chartType="enrichment_map"
        style={effectiveStyle}
        className={className}
        extraDefs={
          <linearGradient id={`emap-cbar-${gradId}`} x1="0%" y1="100%" x2="0%" y2="0%">
            {gradientStops.map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </linearGradient>
        }
      >
        {({ style, widthPt, heightPt, clipId }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (!data || data.enrichment_map_nodes.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No EnrichmentMap pathway network available"
                fontFamily={fontFamily}
              />
            );
          }

          const nodes = [...data.enrichment_map_nodes]
            .sort((a, b) => a.padj - b.padj)
            .slice(0, Math.max(2, opts.max_nodes));
          const nodeSet = new Set(nodes.map((n) => n.pathway_id));
          const edges = data.enrichment_map_edges.filter(
            (e) =>
              e.jaccard >= opts.edge_min_jaccard &&
              nodeSet.has(e.source) &&
              nodeSet.has(e.target)
          );

          const coords = computeDeterministicForceCoords(nodes, edges);

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 14;
          const leftPad = 14;
          const rightPad = style.legend_position !== 'none' ? 56 : 14;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(80, widthPt - leftPad - rightPad),
            height: Math.max(70, heightPt - topPad - bottomPad),
          };

          const xs = nodes.map((n) => coords.get(n.pathway_id)?.x ?? 0);
          const ys = nodes.map((n) => coords.get(n.pathway_id)?.y ?? 0);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);
          const padX = Math.max(0.25, (maxX - minX) * 0.22);
          const padY = Math.max(0.25, (maxY - minY) * 0.22);

          const mapX = (v: number) =>
            linearMap(v, minX - padX, maxX + padX, plot.x, plot.x + plot.width);
          const mapY = (v: number) =>
            linearMap(v, minY - padY, maxY + padY, plot.y + plot.height, plot.y);

          const sizes = nodes.map((n) => Math.max(1, n.size));
          const minSz = Math.min(...sizes);
          const maxSz = Math.max(...sizes);
          const nodeRadius = (sz: number) =>
            maxSz <= minSz
              ? 4.2
              : 2.8 + Math.sqrt((sz - minSz) / (maxSz - minSz)) * 4.4;

          const maxAbsNes = Math.max(2, ...nodes.map((n) => Math.abs(n.nes)));

          // Group nodes by theme_id for theme cluster hulls
          const themeGroups = new Map<string, EnrichmentMapNode[]>();
          for (const nd of nodes) {
            const arr = themeGroups.get(nd.theme_id) ?? [];
            arr.push(nd);
            themeGroups.set(nd.theme_id, arr);
          }

          const obstacles: CollisionObstacleCircle[] = nodes.map((nd) => {
            const c = coords.get(nd.pathway_id)!;
            return { x: mapX(c.x), y: mapY(c.y), r: nodeRadius(nd.size) + 0.8 };
          });

          const labelNodes = opts.show_labels
            ? nodes.filter((n) => n.is_representative || nodes.length <= 16).slice(0, 18)
            : [];

          const labels = opts.show_labels
            ? resolveLabelCollisions(
                labelNodes.map((nd) => {
                  const c = coords.get(nd.pathway_id)!;
                  const shortText =
                    nd.display_name.length > 26
                      ? `${nd.display_name.slice(0, 24)}…`
                      : nd.display_name;
                  return {
                    id: nd.pathway_id,
                    text: shortText,
                    anchorX: mapX(c.x),
                    anchorY: mapY(c.y),
                    fontSizePt: 5.5,
                    priority: (nd.is_representative ? 50 : 0) + nd.neg_log10_padj,
                  };
                }),
                {
                  xMin: plot.x + 2,
                  xMax: plot.x + plot.width - 2,
                  yMin: plot.y + 2,
                  yMax: plot.y + plot.height - 2,
                },
                {
                  pointRadiusPt: 4.5,
                  paddingPt: 1.2,
                  obstacles,
                  obstaclePaddingPt: 0.9,
                  maxIterations: 220,
                }
              )
            : [];

          return (
            <g>
              <defs>
                <clipPath id={clipId}>
                  <rect x={plot.x} y={plot.y} width={plot.width} height={plot.height} />
                </clipPath>
              </defs>

              <rect
                x={plot.x}
                y={plot.y}
                width={plot.width}
                height={plot.height}
                fill="#FFFFFF"
                stroke="#D1D5DB"
                strokeWidth={0.5}
              />

              <g clipPath={`url(#${clipId})`}>
                {/* Theme cluster halos */}
                {opts.show_theme_hulls &&
                  Array.from(themeGroups.entries()).map(([tid, members], tIdx) => {
                    if (members.length < 2) return null;
                    const pts = members.map((m) => {
                      const c = coords.get(m.pathway_id)!;
                      return { x: mapX(c.x), y: mapY(c.y) };
                    });
                    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
                    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
                    const maxD = Math.max(
                      12,
                      ...pts.map((p) => Math.hypot(p.x - cx, p.y - cy) + 8)
                    );
                    const color = getCategoricalColor(style.palette, tIdx);
                    return (
                      <circle
                        key={`hull-${tid}`}
                        cx={cx}
                        cy={cy}
                        r={maxD}
                        fill={color}
                        fillOpacity={0.09}
                        stroke={color}
                        strokeOpacity={0.35}
                        strokeWidth={0.6}
                        strokeDasharray="2.5,2"
                      />
                    );
                  })}

                {/* Jaccard edges */}
                {edges.map((e, idx) => {
                  const ca = coords.get(e.source);
                  const cb = coords.get(e.target);
                  if (!ca || !cb) return null;
                  return (
                    <line
                      key={`ed-${idx}`}
                      x1={mapX(ca.x)}
                      y1={mapY(ca.y)}
                      x2={mapX(cb.x)}
                      y2={mapY(cb.y)}
                      stroke="#9CA3AF"
                      strokeOpacity={Math.min(0.85, 0.3 + e.jaccard * 0.7)}
                      strokeWidth={Math.max(0.5, e.jaccard * 2.6)}
                    >
                      <title>{`Jaccard=${e.jaccard.toFixed(2)} (${e.n_shared} shared genes: ${e.shared_genes.slice(0, 8).join(', ')})`}</title>
                    </line>
                  );
                })}

                {/* Pathway nodes */}
                {nodes.map((nd) => {
                  const c = coords.get(nd.pathway_id)!;
                  const cx = mapX(c.x);
                  const cy = mapY(c.y);
                  const r = nodeRadius(nd.size);
                  const t = (nd.nes + maxAbsNes) / (2 * maxAbsNes);
                  const fill = sampleColormap(colormapId, t);

                  return (
                    <circle
                      key={nd.pathway_id}
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill={fill}
                      stroke={nd.is_representative ? '#111111' : '#FFFFFF'}
                      strokeWidth={nd.is_representative ? 0.9 : 0.55}
                      style={onNodeClick ? { cursor: 'pointer' } : undefined}
                      onClick={onNodeClick ? () => onNodeClick(nd) : undefined}
                    >
                      <title>
                        {`${nd.display_name}\nTheme: ${nd.theme_name}\nNES=${nd.nes.toFixed(2)}, padj=${nd.padj.toExponential(2)}, size=${nd.size}`}
                      </title>
                    </circle>
                  );
                })}

                {/* Leader lines & non-overlapping labels */}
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
                {labels.map((lbl) => (
                  <text
                    key={`lbl-${lbl.id}`}
                    x={lbl.x + 1.5}
                    y={lbl.y + lbl.fontSizePt + 0.4}
                    fontSize={lbl.fontSizePt}
                    fontWeight={600}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {lbl.text}
                  </text>
                ))}
              </g>

              {/* NES Colorbar */}
              {style.legend_position !== 'none' && (
                <g>
                  <text
                    x={plot.x + plot.width + 7}
                    y={plot.y + 8}
                    fontSize={5.5}
                    fontWeight={700}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    NES
                  </text>
                  <rect
                    x={plot.x + plot.width + 7}
                    y={plot.y + 13}
                    width={6.5}
                    height={Math.min(48, plot.height * 0.45)}
                    fill={`url(#emap-cbar-${gradId})`}
                    stroke="#111111"
                    strokeWidth={0.4}
                  />
                  <text
                    x={plot.x + plot.width + 16}
                    y={plot.y + 16.5}
                    fontSize={5.0}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {`+${maxAbsNes.toFixed(1)}`}
                  </text>
                  <text
                    x={plot.x + plot.width + 16}
                    y={plot.y + 13 + Math.min(48, plot.height * 0.45)}
                    fontSize={5.0}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {`-${maxAbsNes.toFixed(1)}`}
                  </text>
                  <text
                    x={plot.x + plot.width + 7}
                    y={plot.y + 74}
                    fontSize={4.8}
                    fill="#4B5563"
                    fontFamily={fontFamily}
                  >
                    {`Themes: ${data.n_themes}`}
                  </text>
                  <text
                    x={plot.x + plot.width + 7}
                    y={plot.y + 82}
                    fontSize={4.8}
                    fill="#4B5563"
                    fontFamily={fontFamily}
                  >
                    {`Jaccard ≥ ${opts.edge_min_jaccard.toFixed(2)}`}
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
