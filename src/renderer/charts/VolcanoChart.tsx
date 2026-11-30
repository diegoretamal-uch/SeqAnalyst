import React, { useEffect, useMemo, useRef } from 'react';
import {
  ChartStyleConfig,
  DeseqGeneRow,
  DeseqResult,
  TfTargetEdge,
  VolcanoChartOptions,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox, useIsCompositeSvgSlot } from './ChartFrame';
import {
  computeNiceTicks,
  computeSafePadjFloor,
  linearMap,
  safeNegLog10Padj,
} from './axes';
import { CollisionObstacleCircle, resolveLabelCollisions } from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { PALETTES, simulateColorblindHex } from './palettes';
import { resolveChartDimensionsPt, resolveStyleConfig } from './theme';

export interface VolcanoChartProps {
  data: DeseqResult | null;
  options?: Partial<VolcanoChartOptions>;
  style?: Partial<ChartStyleConfig>;
  onGeneClick?: (gene: DeseqGeneRow) => void;
  className?: string;
}

const DEFAULT_VOLCANO_OPTIONS: VolcanoChartOptions = {
  use_shrunk_lfc: false,
  padj_cutoff: 0.05,
  lfc_cutoff: 1.0,
  symmetric_x: true,
  label_mode: 'top_n_pi',
  top_n_labels: 16,
  custom_labels: [],
  show_count_badges: true,
  show_leader_lines: true,
};

export const VolcanoChart = React.forwardRef<SVGSVGElement, VolcanoChartProps>(
  function VolcanoChart(
    { data, options: partialOpts, style: partialStyle, onGeneClick, className },
    ref
  ) {
    const opts = { ...DEFAULT_VOLCANO_OPTIONS, ...partialOpts };
    const style = resolveStyleConfig(partialStyle);
    const { widthPt, heightPt } = resolveChartDimensionsPt(style);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const isCompositeSlot = useIsCompositeSvgSlot();

    const tfTargetMap = useMemo(() => {
      const map = new Map<string, TfTargetEdge>();
      const active =
        opts.label_mode === 'tf_regulon' ||
        (Boolean(opts.highlight_tf_name) && Boolean(opts.tf_regulon_targets?.length));
      if (!active || !opts.tf_regulon_targets) return map;
      for (const edge of opts.tf_regulon_targets) {
        const key = edge.target.trim().toUpperCase();
        if (key) map.set(key, edge);
      }
      return map;
    }, [opts.label_mode, opts.highlight_tf_name, opts.tf_regulon_targets]);

    const isRegulonMode = opts.label_mode === 'tf_regulon' || tfTargetMap.size > 0;

    const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
    const bottomPad = 28;
    const leftPad = 36;
    const rightPad = style.legend_position === 'right' ? 50 : 12;

    const plot: PlotBox = useMemo(
      () => ({
        x: leftPad,
        y: topPad,
        width: Math.max(60, widthPt - leftPad - rightPad),
        height: Math.max(55, heightPt - topPad - bottomPad),
      }),
      [leftPad, topPad, rightPad, bottomPad, widthPt, heightPt]
    );

    const prepared = useMemo(() => {
      if (!data || data.rows.length === 0) return null;

      const pal = PALETTES[style.palette] ?? PALETTES.npg;
      const zeroFloor = computeSafePadjFloor(data.rows.map((r) => r.padj));

      const upRows: Array<{ row: DeseqGeneRow; x: number; y: number }> = [];
      const downRows: Array<{ row: DeseqGeneRow; x: number; y: number }> = [];
      const nsRows: Array<{ row: DeseqGeneRow; x: number; y: number }> = [];

      let minX = Infinity;
      let maxX = -Infinity;
      let maxY = 0;

      for (const row of data.rows) {
        const lfc =
          opts.use_shrunk_lfc &&
          row.log2FoldChange_shrunk !== null &&
          row.log2FoldChange_shrunk !== undefined
            ? row.log2FoldChange_shrunk
            : row.log2FoldChange;
        if (!Number.isFinite(lfc) || !Number.isFinite(row.padj)) continue;

        const yVal = safeNegLog10Padj(row.padj, zeroFloor);
        minX = Math.min(minX, lfc);
        maxX = Math.max(maxX, lfc);
        maxY = Math.max(maxY, yVal);

        const isSig = row.padj <= opts.padj_cutoff;
        if (isSig && lfc >= opts.lfc_cutoff) {
          upRows.push({ row, x: lfc, y: yVal });
        } else if (isSig && lfc <= -opts.lfc_cutoff) {
          downRows.push({ row, x: lfc, y: yVal });
        } else {
          nsRows.push({ row, x: lfc, y: yVal });
        }
      }

      if (!Number.isFinite(minX)) return null;

      const xBound = opts.symmetric_x
        ? Math.max(2, opts.lfc_cutoff * 1.4, Math.abs(minX), Math.abs(maxX)) * 1.08
        : Math.max(Math.abs(minX), Math.abs(maxX)) * 1.08;
      const xTicks = opts.symmetric_x
        ? computeNiceTicks(-xBound, xBound, 5, true)
        : computeNiceTicks(minX * 1.08, maxX * 1.08, 5, true);

      const negLogCutoff = safeNegLog10Padj(opts.padj_cutoff, zeroFloor);
      const yMaxTarget = Math.max(3, negLogCutoff * 1.25, maxY * 1.1);
      const yTicks = computeNiceTicks(0, yMaxTarget, 5, true);

      // Use Canvas layer for NS points when count > 3000 for 60fps interaction (unless in composite SVG slot)
      const useCanvasForNs = !isCompositeSlot && nsRows.length > 3000;

      return {
        pal,
        zeroFloor,
        negLogCutoff,
        upRows,
        downRows,
        nsRows,
        xTicks,
        yTicks,
        useCanvasForNs,
      };
    }, [
      data,
      opts.use_shrunk_lfc,
      opts.padj_cutoff,
      opts.lfc_cutoff,
      opts.symmetric_x,
      style.palette,
      isCompositeSlot,
    ]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas || !prepared || !prepared.useCanvasForNs) return;

      const scaleFactor = 3;
      const pxW = Math.max(1, Math.round(plot.width * scaleFactor));
      const pxH = Math.max(1, Math.round(plot.height * scaleFactor));
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, pxW, pxH);

      ctx.fillStyle = simulateColorblindHex(prepared.pal.ns, style.colorblind_mode);
      ctx.globalAlpha = isRegulonMode ? 0.2 : 0.6;
      const rPx = 0.9 * scaleFactor;
      const xSpan = Math.max(1e-9, prepared.xTicks.max - prepared.xTicks.min);
      const ySpan = Math.max(1e-9, prepared.yTicks.max - prepared.yTicks.min);

      for (let i = 0; i < prepared.nsRows.length; i++) {
        const pt = prepared.nsRows[i];
        const cx = ((pt.x - prepared.xTicks.min) / xSpan) * pxW;
        const cy = pxH - ((pt.y - prepared.yTicks.min) / ySpan) * pxH;
        ctx.beginPath();
        ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
        ctx.fill();
      }
    }, [prepared, plot, style.colorblind_mode, isRegulonMode]);

    const canvasOverlay =
      prepared && prepared.useCanvasForNs ? (
        <canvas
          ref={canvasRef}
          data-chart-bg="true"
          data-plot-x={plot.x.toFixed(2)}
          data-plot-y={plot.y.toFixed(2)}
          data-plot-width={plot.width.toFixed(2)}
          data-plot-height={plot.height.toFixed(2)}
          style={{
            position: 'absolute',
            left: `${(plot.x / widthPt) * 100}%`,
            top: `${(plot.y / heightPt) * 100}%`,
            width: `${(plot.width / widthPt) * 100}%`,
            height: `${(plot.height / heightPt) * 100}%`,
            zIndex: 1,
            pointerEvents: 'none',
          }}
        />
      ) : undefined;

    return (
      <ChartFrame
        ref={ref}
        chartType="volcano"
        style={partialStyle}
        className={className}
        overlayCanvas={canvasOverlay}
      >
        {({ style: resolvedStyle, theme, clipId }) => {
          const fontFamily = resolvedStyle.font_family || LIBERATION_SANS_FONT_STACK;
          if (!prepared || !data) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No differential expression results loaded"
                fontFamily={fontFamily}
              />
            );
          }

          const { pal, negLogCutoff, upRows, downRows, nsRows, xTicks, yTicks, useCanvasForNs } =
            prepared;
          const mapX = (v: number) =>
            linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);
          const mapY = (v: number) =>
            linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

          // Select labels based on label_mode
          const sigItems = [...upRows, ...downRows];
          const allItems = [...sigItems, ...nsRows];
          let chosen: Array<{ row: DeseqGeneRow; x: number; y: number; priority: number }> = [];

          const findTargetEdge = (row: DeseqGeneRow): TfTargetEdge | undefined =>
            tfTargetMap.get((row.symbol || '').trim().toUpperCase()) ??
            tfTargetMap.get(row.gene_id.trim().toUpperCase());

          const regulonTargets = isRegulonMode
            ? allItems
                .map((item) => ({ item, edge: findTargetEdge(item.row) }))
                .filter((pair): pair is { item: typeof allItems[number]; edge: TfTargetEdge } =>
                  Boolean(pair.edge)
                )
            : [];

          if (opts.label_mode === 'tf_regulon') {
            chosen = regulonTargets
              .map(({ item }) => ({
                ...item,
                priority:
                  item.y * (Math.abs(item.x) + 0.5) +
                  (item.row.padj <= opts.padj_cutoff ? 15 : 0),
              }))
              .sort((a, b) => b.priority - a.priority)
              .slice(0, opts.top_n_labels);
          } else if (opts.label_mode === 'custom') {
            const wanted = new Set(
              opts.custom_labels.map((s) => s.trim().toUpperCase()).filter(Boolean)
            );
            chosen = allItems
              .filter(
                (item) =>
                  wanted.has(item.row.symbol.toUpperCase()) ||
                  wanted.has(item.row.gene_id.toUpperCase())
              )
              .map((item) => ({ ...item, priority: item.y * Math.abs(item.x) }));
          } else if (opts.label_mode === 'top_n_padj') {
            chosen = sigItems
              .sort((a, b) => a.row.padj - b.row.padj)
              .slice(0, opts.top_n_labels)
              .map((item) => ({ ...item, priority: item.y }));
          } else if (opts.label_mode === 'top_n_lfc') {
            chosen = sigItems
              .sort((a, b) => Math.abs(b.x) - Math.abs(a.x))
              .slice(0, opts.top_n_labels)
              .map((item) => ({ ...item, priority: Math.abs(item.x) }));
          } else {
            // 'significant' or 'top_n_pi'
            chosen = sigItems
              .sort(
                (a, b) =>
                  Math.abs(b.row.pi_score) - Math.abs(a.row.pi_score) ||
                  b.y * Math.abs(b.x) - a.y * Math.abs(a.x)
              )
              .slice(0, opts.top_n_labels)
              .map((item) => ({ ...item, priority: Math.abs(item.row.pi_score) }));
          }

          const labelInputs = chosen.map((c) => ({
            id: c.row.gene_id,
            text: c.row.symbol || c.row.gene_id,
            anchorX: mapX(c.x),
            anchorY: mapY(c.y),
            fontSizePt: 6.2,
            italic: true,
            priority: c.priority,
          }));

          const volcanoObstacles: CollisionObstacleCircle[] = sigItems.map((item) => ({
            x: mapX(item.x),
            y: mapY(item.y),
            r: 1.85,
          }));
          if (labelInputs.length > 0) {
            for (const ns of nsRows) {
              const nx = mapX(ns.x);
              const ny = mapY(ns.y);
              if (
                labelInputs.some(
                  (lbl) => Math.abs(nx - lbl.anchorX) < 55 && Math.abs(ny - lbl.anchorY) < 55
                )
              ) {
                volcanoObstacles.push({ x: nx, y: ny, r: 1.3 });
              }
            }
          }

          const labels = resolveLabelCollisions(
            labelInputs,
            {
              xMin: plot.x + 2,
              xMax: plot.x + plot.width - 2,
              yMin: plot.y + (opts.show_count_badges ? 14 : 2),
              yMax: plot.y + plot.height - 2,
            },
            {
              pointRadiusPt: 2.0,
              paddingPt: 1.3,
              obstacles: volcanoObstacles,
              obstaclePaddingPt: 1.0,
              maxIterations: 260,
            }
          );

          const xTitle = opts.use_shrunk_lfc
            ? `log₂FC shrunk (${data.contrast.treatment} vs ${data.contrast.control})`
            : `log₂FC (${data.contrast.treatment} vs ${data.contrast.control})`;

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
                xTitle={xTitle}
                yTitle="−log₁₀(FDR)"
                theme={theme}
                style={resolvedStyle}
              />

              <g clipPath={`url(#${clipId})`}>
                {/* Threshold dashed guides */}
                <line
                  x1={plot.x}
                  y1={mapY(negLogCutoff)}
                  x2={plot.x + plot.width}
                  y2={mapY(negLogCutoff)}
                  stroke="#6B7280"
                  strokeWidth={0.55}
                  strokeDasharray="3,2"
                />
                {opts.lfc_cutoff > 0 && (
                  <>
                    <line
                      x1={mapX(-opts.lfc_cutoff)}
                      y1={plot.y}
                      x2={mapX(-opts.lfc_cutoff)}
                      y2={plot.y + plot.height}
                      stroke="#6B7280"
                      strokeWidth={0.55}
                      strokeDasharray="3,2"
                    />
                    <line
                      x1={mapX(opts.lfc_cutoff)}
                      y1={plot.y}
                      x2={mapX(opts.lfc_cutoff)}
                      y2={plot.y + plot.height}
                      stroke="#6B7280"
                      strokeWidth={0.55}
                      strokeDasharray="3,2"
                    />
                  </>
                )}

                {/* NS points (SVG fallback when <= 3000 or inside composite slot) */}
                {!useCanvasForNs &&
                  nsRows.slice(0, isCompositeSlot ? 4000 : nsRows.length).map(({ row, x, y }) => {
                    const edge = isRegulonMode ? findTargetEdge(row) : undefined;
                    if (edge) return null; // Rendered in highlighted regulon layer
                    return (
                      <circle
                        key={`ns-${row.gene_id}`}
                        cx={mapX(x)}
                        cy={mapY(y)}
                        r={1.3}
                        fill={pal.ns}
                        fillOpacity={isRegulonMode ? 0.22 : 0.68}
                      />
                    );
                  })}

                {/* Downregulated */}
                {downRows.map(({ row, x, y }) => {
                  const edge = isRegulonMode ? findTargetEdge(row) : undefined;
                  if (edge) return null;
                  return (
                    <circle
                      key={`dn-${row.gene_id}`}
                      cx={mapX(x)}
                      cy={mapY(y)}
                      r={isRegulonMode ? 1.45 : 1.85}
                      fill={pal.down}
                      fillOpacity={isRegulonMode ? 0.2 : 1}
                      stroke="#FFFFFF"
                      strokeWidth={0.45}
                      strokeOpacity={isRegulonMode ? 0.25 : 1}
                      style={onGeneClick ? { cursor: 'pointer' } : undefined}
                      onClick={onGeneClick ? () => onGeneClick(row) : undefined}
                    >
                      <title>{`${row.symbol || row.gene_id}: log2FC=${x.toFixed(2)}, padj=${row.padj.toExponential(2)}`}</title>
                    </circle>
                  );
                })}

                {/* Upregulated */}
                {upRows.map(({ row, x, y }) => {
                  const edge = isRegulonMode ? findTargetEdge(row) : undefined;
                  if (edge) return null;
                  return (
                    <circle
                      key={`up-${row.gene_id}`}
                      cx={mapX(x)}
                      cy={mapY(y)}
                      r={isRegulonMode ? 1.45 : 1.85}
                      fill={pal.up}
                      fillOpacity={isRegulonMode ? 0.2 : 1}
                      stroke="#FFFFFF"
                      strokeWidth={0.45}
                      strokeOpacity={isRegulonMode ? 0.25 : 1}
                      style={onGeneClick ? { cursor: 'pointer' } : undefined}
                      onClick={onGeneClick ? () => onGeneClick(row) : undefined}
                    >
                      <title>{`${row.symbol || row.gene_id}: log2FC=${x.toFixed(2)}, padj=${row.padj.toExponential(2)}`}</title>
                    </circle>
                  );
                })}

                {/* Highlighted TF Regulon Targets (weight > 0 activated ▲, weight < 0 repressed ▼) */}
                {isRegulonMode &&
                  regulonTargets.map(({ item: { row, x, y }, edge }) => {
                    const cx = mapX(x);
                    const cy = mapY(y);
                    const isActivated = edge.weight >= 0;
                    const fill = isActivated ? pal.up : pal.down;
                    const s = 2.9;
                    const pts = isActivated
                      ? `${cx},${cy - s} ${cx + s * 0.9},${cy + s * 0.75} ${cx - s * 0.9},${cy + s * 0.75}`
                      : `${cx},${cy + s} ${cx + s * 0.9},${cy - s * 0.75} ${cx - s * 0.9},${cy - s * 0.75}`;
                    return (
                      <polygon
                        key={`tf-${row.gene_id}`}
                        data-tf-target={isActivated ? 'activated' : 'repressed'}
                        points={pts}
                        fill={fill}
                        stroke="#111111"
                        strokeWidth={0.55}
                        style={onGeneClick ? { cursor: 'pointer' } : undefined}
                        onClick={onGeneClick ? () => onGeneClick(row) : undefined}
                      >
                        <title>
                          {`${row.symbol || row.gene_id} (${opts.highlight_tf_name || 'TF'} ${isActivated ? 'activated' : 'repressed'} target, w=${edge.weight > 0 ? '+' : ''}${edge.weight}): log2FC=${x.toFixed(2)}, padj=${row.padj.toExponential(2)}`}
                        </title>
                      </polygon>
                    );
                  })}

                {/* Leader lines & italicized gene symbols */}
                {opts.show_leader_lines &&
                  labels.map((lbl) =>
                    lbl.leaderNeeded ? (
                      <line
                        key={`ldr-${lbl.id}`}
                        x1={lbl.anchorX}
                        y1={lbl.anchorY}
                        x2={lbl.leaderX}
                        y2={lbl.leaderY}
                        stroke="#4B5563"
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
                    fontStyle="italic"
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {lbl.text}
                  </text>
                ))}
              </g>

              {/* Up/Down/NS Count Badges or TF Regulon Badge */}
              {opts.show_count_badges && (
                <g>
                  <text
                    x={plot.x + 4}
                    y={plot.y + 9}
                    fontSize={6.2}
                    fontWeight={700}
                    fill={pal.down}
                    fontFamily={fontFamily}
                  >
                    {`Down: ${downRows.length}`}
                  </text>
                  {isRegulonMode && opts.highlight_tf_name && (
                    <text
                      x={plot.x + plot.width / 2}
                      y={plot.y + 9}
                      textAnchor="middle"
                      fontSize={6.0}
                      fontWeight={700}
                      fill="#111111"
                      fontFamily={fontFamily}
                    >
                      {`TF: ${opts.highlight_tf_name} (${regulonTargets.length} targets)`}
                    </text>
                  )}
                  <text
                    x={plot.x + plot.width - 4}
                    y={plot.y + 9}
                    textAnchor="end"
                    fontSize={6.2}
                    fontWeight={700}
                    fill={pal.up}
                    fontFamily={fontFamily}
                  >
                    {`Up: ${upRows.length}`}
                  </text>
                </g>
              )}

              {/* Legend */}
              {resolvedStyle.legend_position !== 'none' && (
                <g>
                  {isRegulonMode ? (
                    <>
                      {[
                        {
                          label: `Act. (${regulonTargets.filter((t) => t.edge.weight >= 0).length})`,
                          color: pal.up,
                          kind: 'up' as const,
                        },
                        {
                          label: `Rep. (${regulonTargets.filter((t) => t.edge.weight < 0).length})`,
                          color: pal.down,
                          kind: 'down' as const,
                        },
                        { label: 'Other', color: pal.ns, kind: 'other' as const },
                      ].map((item, idx) => {
                        const lx = plot.x + plot.width + 6;
                        const ly = plot.y + 8 + idx * 10;
                        return (
                          <g key={item.label}>
                            {item.kind === 'up' && (
                              <polygon
                                points={`${lx + 2.5},${ly - 2.5} ${lx + 4.8},${ly + 1.8} ${lx + 0.2},${ly + 1.8}`}
                                fill={item.color}
                                stroke="#111111"
                                strokeWidth={0.4}
                              />
                            )}
                            {item.kind === 'down' && (
                              <polygon
                                points={`${lx + 2.5},${ly + 2.5} ${lx + 4.8},${ly - 1.8} ${lx + 0.2},${ly - 1.8}`}
                                fill={item.color}
                                stroke="#111111"
                                strokeWidth={0.4}
                              />
                            )}
                            {item.kind === 'other' && (
                              <circle cx={lx + 2.5} cy={ly} r={2.0} fill={item.color} fillOpacity={0.5} />
                            )}
                            <text
                              x={lx + 6.8}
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
                    </>
                  ) : (
                    [
                      { label: `Up (${upRows.length})`, color: pal.up },
                      { label: `Down (${downRows.length})`, color: pal.down },
                      { label: `NS (${nsRows.length})`, color: pal.ns },
                    ].map((item, idx) => {
                      const lx = plot.x + plot.width + 6;
                      const ly = plot.y + 8 + idx * 10;
                      return (
                        <g key={item.label}>
                          <circle cx={lx + 2.5} cy={ly} r={2.2} fill={item.color} />
                          <text
                            x={lx + 6.5}
                            y={ly + 2}
                            fontSize={5.8}
                            fill="#111111"
                            fontFamily={fontFamily}
                          >
                            {item.label}
                          </text>
                        </g>
                      );
                    })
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
