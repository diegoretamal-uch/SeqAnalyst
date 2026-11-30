import React, { useId, useMemo } from 'react';
import {
  ChartStyleConfig,
  GseaMountainCurve,
  GseaMountainOptions,
  GseaResult,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import {
  computeNiceTicks,
  formatPValueScientific,
  linearMap,
} from './axes';
import {
  CollisionObstacleCircle,
  CollisionObstacleRect,
  resolveLabelCollisions,
} from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor, PALETTES } from './palettes';

export interface GSEAMountainChartProps {
  data: GseaResult | null;
  curves?: GseaMountainCurve[];
  options?: Partial<GseaMountainOptions>;
  style?: Partial<ChartStyleConfig>;
  onGeneClick?: (symbol: string) => void;
  className?: string;
}

const DEFAULT_MOUNTAIN_OPTIONS: GseaMountainOptions = {
  mode: 'single',
  pathway_ids: [],
  show_leading_edge_labels: true,
  max_leading_edge_labels: 8,
  show_stats_box: true,
};

function interpolateCurveY(curve: GseaMountainCurve, rankIdx: number): number {
  const xs = curve.curve_x;
  const ys = curve.curve_y;
  if (xs.length === 0) return 0;
  if (rankIdx <= xs[0]) return ys[0];
  if (rankIdx >= xs[xs.length - 1]) return ys[ys.length - 1];

  // Binary search in sorted curve_x
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= rankIdx) lo = mid;
    else hi = mid;
  }
  const span = xs[hi] - xs[lo];
  if (span <= 0) return ys[lo];
  const t = (rankIdx - xs[lo]) / span;
  return ys[lo] + (ys[hi] - ys[lo]) * t;
}

export const GSEAMountainChart = React.forwardRef<SVGSVGElement, GSEAMountainChartProps>(
  function GSEAMountainChart(
    { data, curves: propCurves, options: partialOpts, style: partialStyle, onGeneClick, className },
    ref
  ) {
    const opts = { ...DEFAULT_MOUNTAIN_OPTIONS, ...partialOpts };
    const gradId = useId().replace(/:/g, '');

    const activeCurves = useMemo<GseaMountainCurve[]>(() => {
      const curveMap = new Map<string, GseaMountainCurve>();
      if (data?.top_curves) {
        Object.entries(data.top_curves).forEach(([k, c]) => {
          curveMap.set(k, c);
          curveMap.set(c.pathway_id, c);
        });
      }
      if (propCurves) {
        propCurves.forEach((c) => curveMap.set(c.pathway_id, c));
      }

      const maxCurves = opts.mode === 'multi' ? 6 : 1;
      const selected: GseaMountainCurve[] = [];

      if (opts.pathway_ids.length > 0) {
        for (const pid of opts.pathway_ids) {
          const found = curveMap.get(pid);
          if (found) selected.push(found);
          if (selected.length >= maxCurves) break;
        }
      }

      if (selected.length === 0 && data?.pathways?.length) {
        for (const row of data.pathways) {
          const found = curveMap.get(row.pathway_id);
          if (found) selected.push(found);
          if (selected.length >= maxCurves) break;
        }
      }

      if (selected.length === 0) {
        for (const c of curveMap.values()) {
          if (!selected.some((s) => s.pathway_id === c.pathway_id)) {
            selected.push(c);
          }
          if (selected.length >= maxCurves) break;
        }
      }

      return selected;
    }, [data, propCurves, opts.mode, opts.pathway_ids]);

    return (
      <ChartFrame
        ref={ref}
        chartType="gsea_mountain"
        style={partialStyle}
        className={className}
        extraDefs={
          <linearGradient id={`gsea-rank-grad-${gradId}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#DC2626" stopOpacity={0.75} />
            <stop offset="50%" stopColor="#E5E7EB" stopOpacity={0.55} />
            <stop offset="100%" stopColor="#2563EB" stopOpacity={0.75} />
          </linearGradient>
        }
      >
        {({ style, theme, widthPt, heightPt, clipId }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (activeCurves.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="Select a GSEA pathway to render Mountain plot"
                fontFamily={fontFamily}
              />
            );
          }

          const pal = PALETTES[style.palette] ?? PALETTES.npg;
          const isSingle = opts.mode === 'single' || activeCurves.length === 1;
          const primary = activeCurves[0];
          const nGenes = Math.max(10, primary.n_ranked_genes || 1000);

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 24;
          const leftPad = 36;
          const rightPad = 12;
          const totalPlotW = Math.max(60, widthPt - leftPad - rightPad);
          const totalAvailH = Math.max(70, heightPt - topPad - bottomPad);

          const barcodeTracks = isSingle ? 1 : activeCurves.length;
          const barcodeH = isSingle ? Math.max(12, totalAvailH * 0.14) : Math.min(totalAvailH * 0.3, barcodeTracks * 7 + 4);
          const rankH = Math.max(16, totalAvailH * 0.2);
          const gap1 = 3;
          const gap2 = 3;
          const esH = Math.max(34, totalAvailH - barcodeH - rankH - gap1 - gap2);

          const esPlot: PlotBox = { x: leftPad, y: topPad, width: totalPlotW, height: esH };
          const barPlot: PlotBox = {
            x: leftPad,
            y: esPlot.y + esPlot.height + gap1,
            width: totalPlotW,
            height: barcodeH,
          };
          const rankPlot: PlotBox = {
            x: leftPad,
            y: barPlot.y + barPlot.height + gap2,
            width: totalPlotW,
            height: rankH,
          };

          const allEsVals = activeCurves.flatMap((c) => c.curve_y);
          const minEs = Math.min(0, ...allEsVals);
          const maxEs = Math.max(0, ...allEsVals);
          const esTicks = computeNiceTicks(minEs * 1.12, maxEs * 1.15, 4, true);

          const mapRankX = (idx: number) =>
            linearMap(idx, 0, nGenes, esPlot.x, esPlot.x + esPlot.width);
          const mapEsY = (es: number) =>
            linearMap(es, esTicks.min, esTicks.max, esPlot.y + esPlot.height, esPlot.y);

          const statsBoxRect: CollisionObstacleRect | null =
            isSingle && opts.show_stats_box
              ? {
                  x: primary.nes >= 0 ? esPlot.x + esPlot.width - 74 : esPlot.x + 6,
                  y: primary.nes >= 0 ? esPlot.y + 4 : esPlot.y + esPlot.height - 32,
                  width: 70,
                  height: 28,
                }
              : null;

          // Single-pathway non-overlapping leading-edge gene callouts along running ES curve
          const leadingLabels = (() => {
            if (!isSingle || !opts.show_leading_edge_labels) return [];
            const leIndices = primary.leading_edge_indices ?? [];
            const leGenes = primary.leading_edge_genes ?? [];
            const count = Math.min(leIndices.length, leGenes.length);
            if (count === 0) return [];

            const target = Math.max(1, Math.min(opts.max_leading_edge_labels, count));
            const picked: Array<{ idx: number; gene: string; x: number; y: number }> = [];
            for (let k = 0; k < target; k++) {
              const pos =
                target === 1 ? 0 : Math.round((k / (target - 1)) * (count - 1));
              const rankIdx = leIndices[pos];
              const gene = leGenes[pos];
              const esVal = interpolateCurveY(primary, rankIdx);
              picked.push({
                idx: rankIdx,
                gene,
                x: mapRankX(rankIdx),
                y: mapEsY(esVal),
              });
            }

            // Sample ES curve densely + peak dot as obstacles so callouts never cross the curve
            const curveObstacles: CollisionObstacleCircle[] = [];
            const cxArr = primary.curve_x;
            const cyArr = primary.curve_y;
            for (let i = 1; i < cxArr.length; i++) {
              const x0 = mapRankX(cxArr[i - 1]);
              const y0 = mapEsY(cyArr[i - 1] ?? 0);
              const x1 = mapRankX(cxArr[i]);
              const y1 = mapEsY(cyArr[i] ?? 0);
              const segLen = Math.hypot(x1 - x0, y1 - y0);
              const steps = Math.max(1, Math.ceil(segLen / 2.5));
              for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                curveObstacles.push({
                  x: x0 + (x1 - x0) * t,
                  y: y0 + (y1 - y0) * t,
                  r: 2.1,
                });
              }
            }
            const peakPxX = mapRankX(primary.peak_index);
            const peakPxY = mapEsY(primary.peak_es);
            curveObstacles.push({ x: peakPxX, y: peakPxY, r: 3.4 });

            const peakOnLeft = peakPxX < esPlot.x + esPlot.width * 0.5;
            const isPositive = primary.nes >= 0;

            return resolveLabelCollisions(
              picked.map((p, i) => {
                const nearPeak = Math.hypot(p.x - peakPxX, p.y - peakPxY) < 4.5;
                let preferredAngle: number;
                if (isPositive) {
                  preferredAngle = nearPeak
                    ? peakOnLeft
                      ? -0.55
                      : Math.PI + 0.55
                    : peakOnLeft
                      ? 0.25
                      : Math.PI - 0.25;
                } else {
                  preferredAngle = nearPeak
                    ? peakOnLeft
                      ? 0.55
                      : Math.PI - 0.55
                    : peakOnLeft
                      ? -0.25
                      : Math.PI + 0.25;
                }
                return {
                  id: `le-${i}-${p.gene}`,
                  text: p.gene,
                  anchorX: p.x,
                  anchorY: p.y,
                  fontSizePt: 5.8,
                  italic: true,
                  priority: target - i,
                  preferredAngle,
                };
              }),
              {
                xMin: esPlot.x + 2,
                xMax: esPlot.x + esPlot.width - 2,
                yMin: esPlot.y + 2,
                yMax: esPlot.y + esPlot.height - 2,
              },
              {
                pointRadiusPt: 1.8,
                paddingPt: 1.2,
                obstacles: curveObstacles,
                obstacleRects: statsBoxRect ? [statsBoxRect] : [],
                obstaclePaddingPt: 1.2,
                maxIterations: 260,
              }
            );
          })();

          // Ranked metric panel scales
          const rankYVals = primary.ranked_metric_sampled_y ?? [];
          const rankXCoords = primary.ranked_metric_sampled_x ?? [];
          const minRankY = rankYVals.length ? Math.min(0, ...rankYVals) : -2;
          const maxRankY = rankYVals.length ? Math.max(0, ...rankYVals) : 2;
          const rankYTicks = computeNiceTicks(minRankY, maxRankY, 3, true);
          const rankXTicks = computeNiceTicks(0, nGenes, 5, true);

          const mapRankMetricY = (v: number) =>
            linearMap(v, rankYTicks.min, rankYTicks.max, rankPlot.y + rankPlot.height, rankPlot.y);

          // Zero-crossing rank index
          let zeroCrossX: number | null = null;
          for (let i = 1; i < rankYVals.length; i++) {
            if (
              (rankYVals[i - 1] >= 0 && rankYVals[i] <= 0) ||
              (rankYVals[i - 1] <= 0 && rankYVals[i] >= 0)
            ) {
              zeroCrossX = mapRankX(rankXCoords[i]);
              break;
            }
          }

          const rankAreaPath = (() => {
            if (rankXCoords.length < 2) return '';
            const zeroY = mapRankMetricY(0);
            const pts = rankXCoords.map(
              (rx, i) => `${mapRankX(rx).toFixed(2)},${mapRankMetricY(rankYVals[i] ?? 0).toFixed(2)}`
            );
            return `M ${mapRankX(rankXCoords[0]).toFixed(2)},${zeroY.toFixed(2)} L ${pts.join(' L ')} L ${mapRankX(rankXCoords[rankXCoords.length - 1]).toFixed(2)},${zeroY.toFixed(2)} Z`;
          })();

          return (
            <g>
              <defs>
                <clipPath id={clipId}>
                  <rect x={esPlot.x} y={esPlot.y} width={esPlot.width} height={esPlot.height} />
                </clipPath>
              </defs>

              {/* Title in Single mode if no custom_title */}
              {!style.custom_title && isSingle && (
                <text
                  x={esPlot.x + esPlot.width / 2}
                  y={esPlot.y - 4}
                  textAnchor="middle"
                  fontSize={7.2}
                  fontWeight={700}
                  fill="#111111"
                  fontFamily={fontFamily}
                >
                  {primary.display_name || primary.pathway_id}
                </text>
              )}

              {/* Panel 1: Running Enrichment Score */}
              <AxisLayer
                plot={esPlot}
                yDomain={[esTicks.min, esTicks.max]}
                yTicks={esTicks.ticks}
                showXAxis={false}
                yTitle="Enrichment Score"
                theme={theme}
                style={style}
                yLabelOffsetPt={25}
              />

              <g clipPath={`url(#${clipId})`}>
                {/* y = 0 line */}
                <line
                  x1={esPlot.x}
                  y1={mapEsY(0)}
                  x2={esPlot.x + esPlot.width}
                  y2={mapEsY(0)}
                  stroke="#9CA3AF"
                  strokeWidth={0.5}
                  strokeDasharray="2.5,2"
                />

                {/* Peak line in single-pathway mode */}
                {isSingle && (
                  <>
                    <line
                      x1={mapRankX(primary.peak_index)}
                      y1={esPlot.y}
                      x2={mapRankX(primary.peak_index)}
                      y2={esPlot.y + esPlot.height}
                      stroke={pal.up}
                      strokeWidth={0.6}
                      strokeDasharray="2.5,2"
                    />
                    <circle
                      cx={mapRankX(primary.peak_index)}
                      cy={mapEsY(primary.peak_es)}
                      r={2.3}
                      fill={pal.up}
                      stroke="#FFFFFF"
                      strokeWidth={0.5}
                    />
                  </>
                )}

                {/* Running ES curves */}
                {activeCurves.map((curve, idx) => {
                  const color = isSingle
                    ? pal.treatment
                    : getCategoricalColor(style.palette, idx);
                  const d = curve.curve_x
                    .map((cx, i) => {
                      const cmd = i === 0 ? 'M' : 'L';
                      return `${cmd} ${mapRankX(cx).toFixed(2)},${mapEsY(curve.curve_y[i] ?? 0).toFixed(2)}`;
                    })
                    .join(' ');
                  return (
                    <path
                      key={`es-${curve.pathway_id}`}
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeWidth={isSingle ? 1.3 : 1.1}
                    />
                  );
                })}

                {/* Leading-edge gene callouts along curve */}
                {isSingle &&
                  leadingLabels.map((lbl) => (
                    <g key={lbl.id}>
                      <circle cx={lbl.anchorX} cy={lbl.anchorY} r={1.3} fill="#111111" />
                      {lbl.leaderNeeded && (
                        <line
                          x1={lbl.anchorX}
                          y1={lbl.anchorY}
                          x2={lbl.leaderX}
                          y2={lbl.leaderY}
                          stroke="#4B5563"
                          strokeWidth={0.45}
                        />
                      )}
                      <text
                        x={lbl.x + 1.4}
                        y={lbl.y + lbl.fontSizePt + 0.3}
                        fontSize={lbl.fontSizePt}
                        fontStyle="italic"
                        fill="#111111"
                        fontFamily={fontFamily}
                        style={onGeneClick ? { cursor: 'pointer' } : undefined}
                        onClick={onGeneClick ? () => onGeneClick(lbl.text) : undefined}
                      >
                        {lbl.text}
                      </text>
                    </g>
                  ))}
              </g>

              {/* Single-Pathway Stats Box */}
              {statsBoxRect && (
                <g>
                  <rect
                    x={statsBoxRect.x}
                    y={statsBoxRect.y}
                    width={statsBoxRect.width}
                    height={statsBoxRect.height}
                    fill="#FFFFFF"
                    fillOpacity={0.9}
                    stroke="#D1D5DB"
                    strokeWidth={0.45}
                    rx={1.5}
                  />
                  <text x={statsBoxRect.x + 4} y={statsBoxRect.y + 8} fontSize={5.5} fontWeight={700} fill="#111111" fontFamily={fontFamily}>
                    {`NES = ${primary.nes.toFixed(2)}`}
                  </text>
                  <text x={statsBoxRect.x + 4} y={statsBoxRect.y + 15.5} fontSize={5.2} fill="#374151" fontFamily={fontFamily}>
                    {`P = ${formatPValueScientific(primary.pval)}`}
                  </text>
                  <text x={statsBoxRect.x + 4} y={statsBoxRect.y + 23} fontSize={5.2} fill="#374151" fontFamily={fontFamily}>
                    {`FDR q = ${formatPValueScientific(primary.padj)}`}
                  </text>
                </g>
              )}

              {/* Multi-Pathway Legend */}
              {!isSingle && (() => {
                const entries = activeCurves.map((curve, idx) => {
                  const rawName = curve.display_name || curve.pathway_id;
                  const labelName =
                    rawName.length > 48 ? `${rawName.slice(0, 47)}…` : rawName;
                  return {
                    id: curve.pathway_id,
                    color: getCategoricalColor(style.palette, idx),
                    text: `${labelName} (${curve.nes.toFixed(2)})`,
                  };
                });
                const maxChars = Math.max(18, ...entries.map((e) => e.text.length));
                const maxAvailW = esPlot.width * 0.78;
                const legendFontPt = Math.min(
                  5.0,
                  Math.max(4.2, (maxAvailW - 18) / (maxChars * 0.58))
                );
                const estLegW = Math.min(maxAvailW, maxChars * legendFontPt * 0.58 + 16);
                const lx = Math.max(esPlot.x + 6, esPlot.x + esPlot.width - estLegW - 2);
                return (
                  <g>
                    {entries.map((entry, idx) => {
                      const ly = esPlot.y + 6 + idx * 7.5;
                      return (
                        <g key={`mleg-${entry.id}`}>
                          <line x1={lx} y1={ly} x2={lx + 8} y2={ly} stroke={entry.color} strokeWidth={1.2} />
                          <text
                            x={lx + 11}
                            y={ly + 1.8}
                            fontSize={legendFontPt}
                            fill="#111111"
                            fontFamily={fontFamily}
                          >
                            {entry.text}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()}

              {/* Panel 2: Hit Barcode(s) */}
              <rect
                x={barPlot.x}
                y={barPlot.y}
                width={barPlot.width}
                height={barPlot.height}
                fill="#FAFAFA"
                stroke="#D1D5DB"
                strokeWidth={0.4}
              />
              {activeCurves.map((curve, cIdx) => {
                const trackH = barPlot.height / activeCurves.length;
                const y0 = barPlot.y + cIdx * trackH + 1;
                const y1 = barPlot.y + (cIdx + 1) * trackH - 1;
                const color = isSingle
                  ? '#111111'
                  : getCategoricalColor(style.palette, cIdx);
                const leSet = new Set(curve.leading_edge_indices ?? []);
                return (
                  <g key={`bc-${curve.pathway_id}`}>
                    {curve.hit_indices.map((hitIdx, hI) => {
                      const hx = mapRankX(hitIdx);
                      const isLe = isSingle && leSet.has(hitIdx);
                      return (
                        <line
                          key={`h-${hI}`}
                          x1={hx}
                          y1={y0}
                          x2={hx}
                          y2={y1}
                          stroke={isLe ? pal.up : color}
                          strokeWidth={isLe ? 0.65 : 0.4}
                          strokeOpacity={isLe ? 0.95 : 0.65}
                        />
                      );
                    })}
                  </g>
                );
              })}

              {/* Panel 3: Ranked Metric Gradient */}
              <AxisLayer
                plot={rankPlot}
                xDomain={[0, nGenes]}
                yDomain={[rankYTicks.min, rankYTicks.max]}
                xTicks={rankXTicks.ticks}
                yTicks={[rankYTicks.min, 0, rankYTicks.max]}
                xTitle="Rank in Ordered Dataset (Treatment → Control)"
                yTitle="Metric"
                theme={theme}
                style={{ ...style, tick_label_pt: 5.5, axis_title_pt: 6.8 }}
                xLabelOffsetPt={18}
                yLabelOffsetPt={25}
              />

              {rankAreaPath && (
                <path
                  d={rankAreaPath}
                  fill={`url(#gsea-rank-grad-${gradId})`}
                  stroke="#6B7280"
                  strokeWidth={0.45}
                />
              )}

              {zeroCrossX !== null && (
                <line
                  x1={zeroCrossX}
                  y1={rankPlot.y}
                  x2={zeroCrossX}
                  y2={rankPlot.y + rankPlot.height}
                  stroke="#374151"
                  strokeWidth={0.5}
                  strokeDasharray="2,2"
                />
              )}
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
