import React, { useId, useMemo } from 'react';
import {
  ChartStyleConfig,
  CnetplotNode,
  CnetplotOptions,
  ColormapId,
  GseaCollapseResult,
} from '@shared/types';
import { ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { linearMap } from './axes';
import { CollisionObstacleCircle, resolveLabelCollisions } from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getColormapGradientStops, sampleColormap } from './palettes';
import { resolveStyleConfig } from './theme';

export interface CnetplotChartProps {
  data: GseaCollapseResult | null;
  options?: Partial<CnetplotOptions>;
  onNodeClick?: (node: CnetplotNode) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: CnetplotOptions = {
  top_pathways: 5,
  max_genes: 30,
  show_gene_labels: true,
};

function computeBipartiteFallback(
  pathways: CnetplotNode[],
  genes: CnetplotNode[],
  edges: Array<{ pathway_id: string; gene_symbol: string }>
): Map<string, { x: number; y: number }> {
  const coords = new Map<string, { x: number; y: number }>();
  const all = [...pathways, ...genes];
  const needLayout = all.every((n) => Math.abs(n.x) < 1e-6 && Math.abs(n.y) < 1e-6);
  if (!needLayout) {
    for (const n of all) coords.set(n.id, { x: n.x, y: n.y });
    return coords;
  }

  // Place pathways on inner ring and genes weighted toward connected pathways
  const nP = Math.max(1, pathways.length);
  pathways.forEach((p, idx) => {
    const ang = (idx / nP) * Math.PI * 2 - Math.PI / 2;
    const rad = nP === 1 ? 0 : 0.45;
    coords.set(p.id, { x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
  });

  const pMap = new Map(pathways.map((p) => [p.id, coords.get(p.id)!]));
  genes.forEach((g, idx) => {
    const linked = edges.filter((e) => e.gene_symbol === g.label || e.gene_symbol === g.id);
    if (linked.length > 0) {
      let sx = 0;
      let sy = 0;
      let cnt = 0;
      for (const e of linked) {
        const pc = pMap.get(e.pathway_id);
        if (pc) {
          sx += pc.x;
          sy += pc.y;
          cnt++;
        }
      }
      if (cnt > 0) {
        const mx = sx / cnt;
        const my = sy / cnt;
        const baseAng = Math.atan2(my, mx) + ((idx % 7) - 3) * 0.22;
        const ring = cnt > 1 ? 0.65 + (idx % 3) * 0.12 : 0.95 + (idx % 4) * 0.1;
        coords.set(g.id, { x: Math.cos(baseAng) * ring, y: Math.sin(baseAng) * ring });
        return;
      }
    }
    const ang = (idx / Math.max(1, genes.length)) * Math.PI * 2;
    coords.set(g.id, { x: Math.cos(ang), y: Math.sin(ang) });
  });

  return coords;
}

export const CnetplotChart = React.forwardRef<SVGSVGElement, CnetplotChartProps>(
  function CnetplotChart(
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
        chartType="cnetplot"
        style={effectiveStyle}
        className={className}
        extraDefs={
          <linearGradient id={`cnet-cbar-${gradId}`} x1="0%" y1="100%" x2="0%" y2="0%">
            {gradientStops.map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </linearGradient>
        }
      >
        {({ style, widthPt, heightPt, clipId }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (!data || data.cnet_nodes.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No cnetplot bipartite network available"
                fontFamily={fontFamily}
              />
            );
          }

          const pathwayNodes = data.cnet_nodes
            .filter((n) => n.node_type === 'pathway')
            .sort((a, b) => a.padj - b.padj)
            .slice(0, Math.max(1, opts.top_pathways));
          const pathwayIds = new Set(pathwayNodes.map((n) => n.id));

          const activeEdges = data.cnet_edges.filter((e) => pathwayIds.has(e.pathway_id));
          const connectedGeneKeys = new Set(activeEdges.map((e) => e.gene_symbol));

          const geneNodes = data.cnet_nodes
            .filter(
              (n) =>
                n.node_type === 'gene' &&
                (connectedGeneKeys.has(n.label) || connectedGeneKeys.has(n.id))
            )
            .sort((a, b) => b.degree - a.degree || Math.abs(b.score) - Math.abs(a.score))
            .slice(0, Math.max(2, opts.max_genes));
          const geneKeys = new Set(geneNodes.flatMap((g) => [g.id, g.label]));

          const filteredEdges = activeEdges.filter((e) => geneKeys.has(e.gene_symbol));
          const coords = computeBipartiteFallback(pathwayNodes, geneNodes, filteredEdges);

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 12;
          const leftPad = 12;
          const rightPad = style.legend_position !== 'none' ? 54 : 12;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(80, widthPt - leftPad - rightPad),
            height: Math.max(70, heightPt - topPad - bottomPad),
          };

          const allNodes = [...pathwayNodes, ...geneNodes];
          const xs = allNodes.map((n) => coords.get(n.id)?.x ?? 0);
          const ys = allNodes.map((n) => coords.get(n.id)?.y ?? 0);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);
          const padX = Math.max(0.3, (maxX - minX) * 0.24);
          const padY = Math.max(0.3, (maxY - minY) * 0.24);

          const mapX = (v: number) =>
            linearMap(v, minX - padX, maxX + padX, plot.x, plot.x + plot.width);
          const mapY = (v: number) =>
            linearMap(v, minY - padY, maxY + padY, plot.y + plot.height, plot.y);

          const maxAbsLfc = Math.max(1.5, ...geneNodes.map((g) => Math.abs(g.score)));
          const geneLookup = new Map<string, CnetplotNode>();
          for (const g of geneNodes) {
            geneLookup.set(g.id, g);
            geneLookup.set(g.label, g);
          }

          const obstacles: CollisionObstacleCircle[] = allNodes.map((n) => {
            const c = coords.get(n.id)!;
            return {
              x: mapX(c.x),
              y: mapY(c.y),
              r: n.node_type === 'pathway' ? 5.2 : 2.6,
            };
          });

          const labelItems = [
            ...pathwayNodes.map((p) => {
              const c = coords.get(p.id)!;
              const txt = p.label.length > 24 ? `${p.label.slice(0, 22)}…` : p.label;
              return {
                id: `pw-${p.id}`,
                text: txt,
                anchorX: mapX(c.x),
                anchorY: mapY(c.y),
                fontSizePt: 5.8,
                italic: false,
                priority: 100 + p.degree,
              };
            }),
            ...(opts.show_gene_labels
              ? geneNodes.map((g) => {
                  const c = coords.get(g.id)!;
                  return {
                    id: `gn-${g.id}`,
                    text: g.label,
                    anchorX: mapX(c.x),
                    anchorY: mapY(c.y),
                    fontSizePt: 5.3,
                    italic: true,
                    priority: 10 + g.degree + Math.abs(g.score),
                  };
                })
              : []),
          ];

          const labels = resolveLabelCollisions(
            labelItems,
            {
              xMin: plot.x + 2,
              xMax: plot.x + plot.width - 2,
              yMin: plot.y + 2,
              yMax: plot.y + plot.height - 2,
            },
            {
              pointRadiusPt: 3.5,
              paddingPt: 1.1,
              obstacles,
              obstaclePaddingPt: 0.8,
              maxIterations: 220,
            }
          );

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
                {/* Bipartite edges */}
                {filteredEdges.map((e, idx) => {
                  const pc = coords.get(e.pathway_id);
                  const gNode = geneLookup.get(e.gene_symbol);
                  const gc = gNode ? coords.get(gNode.id) : undefined;
                  if (!pc || !gc) return null;
                  return (
                    <line
                      key={`ce-${idx}`}
                      x1={mapX(pc.x)}
                      y1={mapY(pc.y)}
                      x2={mapX(gc.x)}
                      y2={mapY(gc.y)}
                      stroke="#CBD5E1"
                      strokeWidth={0.65}
                    />
                  );
                })}

                {/* Gene nodes (colored by log2FC) */}
                {geneNodes.map((g) => {
                  const c = coords.get(g.id)!;
                  const t = (g.score + maxAbsLfc) / (2 * maxAbsLfc);
                  const fill = sampleColormap(colormapId, t);
                  return (
                    <circle
                      key={`g-${g.id}`}
                      cx={mapX(c.x)}
                      cy={mapY(c.y)}
                      r={2.5}
                      fill={fill}
                      stroke="#111111"
                      strokeWidth={0.45}
                      style={onNodeClick ? { cursor: 'pointer' } : undefined}
                      onClick={onNodeClick ? () => onNodeClick(g) : undefined}
                    >
                      <title>{`${g.label} (log₂FC=${g.score.toFixed(2)}, connected pathways=${g.degree})`}</title>
                    </circle>
                  );
                })}

                {/* Pathway hub nodes */}
                {pathwayNodes.map((p) => {
                  const c = coords.get(p.id)!;
                  const r = Math.min(7.5, Math.max(4.0, 3.2 + Math.sqrt(p.degree) * 0.85));
                  return (
                    <circle
                      key={`p-${p.id}`}
                      cx={mapX(c.x)}
                      cy={mapY(c.y)}
                      r={r}
                      fill="#E5C494"
                      stroke="#111111"
                      strokeWidth={0.85}
                      style={onNodeClick ? { cursor: 'pointer' } : undefined}
                      onClick={onNodeClick ? () => onNodeClick(p) : undefined}
                    >
                      <title>{`${p.label}\nNES=${p.score.toFixed(2)}, padj=${p.padj.toExponential(2)}, genes=${p.degree}`}</title>
                    </circle>
                  );
                })}

                {/* Labels */}
                {labels.map((lbl) =>
                  lbl.leaderNeeded ? (
                    <line
                      key={`ldr-${lbl.id}`}
                      x1={lbl.anchorX}
                      y1={lbl.anchorY}
                      x2={lbl.leaderX}
                      y2={lbl.leaderY}
                      stroke="#6B7280"
                      strokeWidth={0.4}
                    />
                  ) : null
                )}
                {labels.map((lbl) => {
                  const isPathway = lbl.id.startsWith('pw-');
                  return (
                    <text
                      key={`lbl-${lbl.id}`}
                      x={lbl.x + 1.5}
                      y={lbl.y + lbl.fontSizePt + 0.4}
                      fontSize={lbl.fontSizePt}
                      fontWeight={isPathway ? 700 : 400}
                      fontStyle={lbl.italic ? 'italic' : 'normal'}
                      fill="#111111"
                      fontFamily={fontFamily}
                    >
                      {lbl.text}
                    </text>
                  );
                })}
              </g>

              {/* Colorbar + Hub legend */}
              {style.legend_position !== 'none' && (
                <g>
                  <text
                    x={plot.x + plot.width + 6}
                    y={plot.y + 8}
                    fontSize={5.4}
                    fontWeight={700}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    log₂FC
                  </text>
                  <rect
                    x={plot.x + plot.width + 6}
                    y={plot.y + 13}
                    width={6.5}
                    height={Math.min(44, plot.height * 0.4)}
                    fill={`url(#cnet-cbar-${gradId})`}
                    stroke="#111111"
                    strokeWidth={0.4}
                  />
                  <text x={plot.x + plot.width + 15} y={plot.y + 16.5} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                    {`+${maxAbsLfc.toFixed(1)}`}
                  </text>
                  <text
                    x={plot.x + plot.width + 15}
                    y={plot.y + 13 + Math.min(44, plot.height * 0.4)}
                    fontSize={5.0}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {`-${maxAbsLfc.toFixed(1)}`}
                  </text>

                  <circle cx={plot.x + plot.width + 9} cy={plot.y + 72} r={3.5} fill="#E5C494" stroke="#111111" strokeWidth={0.7} />
                  <text x={plot.x + plot.width + 15} y={plot.y + 74} fontSize={5.2} fill="#111111" fontFamily={fontFamily}>
                    Pathway
                  </text>
                  <circle cx={plot.x + plot.width + 9} cy={plot.y + 83} r={2.2} fill="#9CA3AF" stroke="#111111" strokeWidth={0.45} />
                  <text x={plot.x + plot.width + 15} y={plot.y + 85} fontSize={5.2} fill="#111111" fontFamily={fontFamily}>
                    Gene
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
