import React, { useEffect, useMemo, useRef } from 'react';
import {
  ChartStyleConfig,
  QuadrantCategory,
  QuadrantChartOptions,
  QuadrantCompareResult,
  QuadrantGenePoint,
} from '@shared/types';
import {
  AxisLayer,
  ChartFrame,
  EmptyChartState,
  PlotBox,
  useIsCompositeSvgSlot,
} from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import {
  CollisionObstacleCircle,
  CollisionObstacleRect,
  resolveLabelCollisions,
} from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor, PALETTES, simulateColorblindHex } from './palettes';
import { resolveChartDimensionsPt, resolveStyleConfig } from './theme';

export interface QuadrantScatterChartProps {
  data: QuadrantCompareResult | null;
  options?: Partial<QuadrantChartOptions>;
  onGeneClick?: (point: QuadrantGenePoint) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: QuadrantChartOptions = {
  alpha: 0.05,
  lfc_cutoff: 1.0,
  top_n_labels: 14,
  show_regression_line: true,
  show_quadrant_counts: true,
  highlight_rescued: true,
};

export const QuadrantScatterChart = React.forwardRef<
  SVGSVGElement,
  QuadrantScatterChartProps
>(function QuadrantScatterChart(
  { data, options: partialOpts, onGeneClick, style: partialStyle, className },
  ref
) {
  const opts = { ...DEFAULT_OPTIONS, ...partialOpts };
  const style = resolveStyleConfig(partialStyle);
  const { widthPt, heightPt } = resolveChartDimensionsPt(style);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isCompositeSlot = useIsCompositeSvgSlot();

  const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
  const bottomPad = 28;
  const leftPad = 38;
  const rightPad = style.legend_position !== 'none' ? 68 : 14;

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
    if (!data || data.points.length === 0) return null;

    const pal = PALETTES[style.palette] ?? PALETTES.npg;
    const catColors: Record<QuadrantCategory, string> = {
      Shared_Up: pal.up,
      Shared_Down: pal.down,
      Rescued_Opposite: getCategoricalColor(style.palette, 2),
      Contrast_A_Only: getCategoricalColor(style.palette, 4),
      Contrast_B_Only: getCategoricalColor(style.palette, 3),
      NS: pal.ns,
    };

    const nsPoints: QuadrantGenePoint[] = [];
    const sigPoints: QuadrantGenePoint[] = [];

    let maxAbs = Math.max(2, opts.lfc_cutoff * 1.5);
    for (const pt of data.points) {
      if (!Number.isFinite(pt.lfc_a) || !Number.isFinite(pt.lfc_b)) continue;
      maxAbs = Math.max(maxAbs, Math.abs(pt.lfc_a), Math.abs(pt.lfc_b));
      if (pt.category === 'NS') {
        nsPoints.push(pt);
      } else {
        sigPoints.push(pt);
      }
    }

    const bound = maxAbs * 1.1;
    const xTicks = computeNiceTicks(-bound, bound, 5, true);
    const yTicks = computeNiceTicks(-bound, bound, 5, true);
    const useCanvasForNs = !isCompositeSlot && nsPoints.length > 3000;

    return {
      pal,
      catColors,
      nsPoints,
      sigPoints,
      xTicks,
      yTicks,
      useCanvasForNs,
    };
  }, [data, opts.lfc_cutoff, style.palette, isCompositeSlot]);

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
    ctx.globalAlpha = 0.55;
    const rPx = 0.9 * scaleFactor;
    const xSpan = Math.max(1e-9, prepared.xTicks.max - prepared.xTicks.min);
    const ySpan = Math.max(1e-9, prepared.yTicks.max - prepared.yTicks.min);

    for (const pt of prepared.nsPoints) {
      const cx = ((pt.lfc_a - prepared.xTicks.min) / xSpan) * pxW;
      const cy = pxH - ((pt.lfc_b - prepared.yTicks.min) / ySpan) * pxH;
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [prepared, plot, style.colorblind_mode]);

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
      chartType="quadrant_scatter"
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
              message="Select two contrasts to view 4-quadrant comparison"
              fontFamily={fontFamily}
            />
          );
        }

        const { catColors, nsPoints, sigPoints, xTicks, yTicks, useCanvasForNs } = prepared;
        const mapX = (v: number) =>
          linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);
        const mapY = (v: number) =>
          linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

        // Select top rescued & shared genes for collision-free labeling
        const suggestedSet = new Set(
          (data.suggested_labels ?? []).map((s) => s.trim().toUpperCase())
        );
        const candidates = [...sigPoints]
          .sort((a, b) => {
            const aSugg = suggestedSet.has(a.symbol.toUpperCase()) ? 1000 : 0;
            const bSugg = suggestedSet.has(b.symbol.toUpperCase()) ? 1000 : 0;
            const aRes = a.is_rescued ? 200 : a.is_concordant ? 80 : 0;
            const bRes = b.is_rescued ? 200 : b.is_concordant ? 80 : 0;
            return (
              bSugg +
              bRes +
              Math.hypot(b.lfc_a, b.lfc_b) -
              (aSugg + aRes + Math.hypot(a.lfc_a, a.lfc_b))
            );
          })
          .slice(0, Math.max(0, opts.top_n_labels));

        const obstacles: CollisionObstacleCircle[] = sigPoints.map((p) => ({
          x: mapX(p.lfc_a),
          y: mapY(p.lfc_b),
          r: p.is_rescued ? 2.5 : 1.9,
        }));

        const cornerBoxes: CollisionObstacleRect[] = opts.show_quadrant_counts
          ? [
              { x: plot.x + 2, y: plot.y + 2, width: 58, height: 14 },
              { x: plot.x + plot.width - 60, y: plot.y + 2, width: 58, height: 14 },
              { x: plot.x + 2, y: plot.y + plot.height - 16, width: 58, height: 14 },
              { x: plot.x + plot.width - 60, y: plot.y + plot.height - 16, width: 58, height: 14 },
            ]
          : [];

        const labels = resolveLabelCollisions(
          candidates.map((pt) => ({
            id: pt.gene_id,
            text: pt.symbol || pt.gene_id,
            anchorX: mapX(pt.lfc_a),
            anchorY: mapY(pt.lfc_b),
            fontSizePt: 6.0,
            italic: true,
            priority: (pt.is_rescued ? 50 : 10) + Math.hypot(pt.lfc_a, pt.lfc_b),
          })),
          {
            xMin: plot.x + 2,
            xMax: plot.x + plot.width - 2,
            yMin: plot.y + 2,
            yMax: plot.y + plot.height - 2,
          },
          {
            pointRadiusPt: 2.2,
            paddingPt: 1.2,
            obstacles,
            obstacleRects: cornerBoxes,
            obstaclePaddingPt: 1.0,
            maxIterations: 250,
          }
        );

        // Regression line y = slope * x + intercept (Pearson OLS)
        let regSlope = 0;
        let regIntercept = 0;
        if (opts.show_regression_line && data.points.length >= 2) {
          let sx = 0;
          let sy = 0;
          let cnt = 0;
          for (const p of data.points) {
            if (Number.isFinite(p.lfc_a) && Number.isFinite(p.lfc_b)) {
              sx += p.lfc_a;
              sy += p.lfc_b;
              cnt++;
            }
          }
          if (cnt >= 2) {
            const mx = sx / cnt;
            const my = sy / cnt;
            let sxx = 0;
            let sxy = 0;
            for (const p of data.points) {
              if (Number.isFinite(p.lfc_a) && Number.isFinite(p.lfc_b)) {
                sxx += (p.lfc_a - mx) * (p.lfc_a - mx);
                sxy += (p.lfc_a - mx) * (p.lfc_b - my);
              }
            }
            if (sxx > 1e-9) {
              regSlope = sxy / sxx;
              regIntercept = my - regSlope * mx;
            }
          }
        }

        const counts = data.counts_by_category ?? {};
        const qSharedUp = counts.Shared_Up ?? data.points.filter((p) => p.category === 'Shared_Up').length;
        const qSharedDown = counts.Shared_Down ?? data.points.filter((p) => p.category === 'Shared_Down').length;
        const qRescued = counts.Rescued_Opposite ?? data.points.filter((p) => p.is_rescued).length;
        const qRescuedPosNeg = data.points.filter((p) => p.is_rescued && p.lfc_a > 0 && p.lfc_b < 0).length;
        const qRescuedNegPos = data.points.filter((p) => p.is_rescued && p.lfc_a < 0 && p.lfc_b > 0).length;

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
              xTitle={`log₂FC (${data.contrast_a_label})`}
              yTitle={`log₂FC (${data.contrast_b_label})`}
              theme={theme}
              style={resolvedStyle}
            />

            <g clipPath={`url(#${clipId})`}>
              {/* Dashed zero axes */}
              <line
                x1={mapX(0)}
                y1={plot.y}
                x2={mapX(0)}
                y2={plot.y + plot.height}
                stroke="#374151"
                strokeWidth={0.65}
                strokeDasharray="3,2"
              />
              <line
                x1={plot.x}
                y1={mapY(0)}
                x2={plot.x + plot.width}
                y2={mapY(0)}
                stroke="#374151"
                strokeWidth={0.65}
                strokeDasharray="3,2"
              />

              {/* Optional OLS regression line */}
              {opts.show_regression_line && (
                <line
                  x1={mapX(xTicks.min)}
                  y1={mapY(regSlope * xTicks.min + regIntercept)}
                  x2={mapX(xTicks.max)}
                  y2={mapY(regSlope * xTicks.max + regIntercept)}
                  stroke="#111111"
                  strokeWidth={0.75}
                  strokeOpacity={0.55}
                />
              )}

              {/* NS points */}
              {!useCanvasForNs &&
                nsPoints.slice(0, isCompositeSlot ? 4000 : nsPoints.length).map((pt) => (
                  <circle
                    key={`ns-${pt.gene_id}`}
                    cx={mapX(pt.lfc_a)}
                    cy={mapY(pt.lfc_b)}
                    r={1.2}
                    fill={catColors.NS}
                    fillOpacity={0.55}
                  />
                ))}

              {/* Significant / categorized points */}
              {sigPoints.map((pt) => {
                const isRescued = opts.highlight_rescued && pt.is_rescued;
                const fill = catColors[pt.category] ?? catColors.Contrast_A_Only;
                return (
                  <circle
                    key={`pt-${pt.gene_id}`}
                    cx={mapX(pt.lfc_a)}
                    cy={mapY(pt.lfc_b)}
                    r={isRescued ? 2.3 : 1.75}
                    fill={fill}
                    stroke={isRescued ? '#111111' : '#FFFFFF'}
                    strokeWidth={isRescued ? 0.65 : 0.4}
                    style={onGeneClick ? { cursor: 'pointer' } : undefined}
                    onClick={onGeneClick ? () => onGeneClick(pt) : undefined}
                  >
                    <title>
                      {`${pt.symbol || pt.gene_id} (${pt.category.replace(/_/g, ' ')})\n${data.contrast_a_label}: log₂FC=${pt.lfc_a.toFixed(2)}, padj=${pt.padj_a.toExponential(2)}\n${data.contrast_b_label}: log₂FC=${pt.lfc_b.toFixed(2)}, padj=${pt.padj_b.toExponential(2)}`}
                    </title>
                  </circle>
                );
              })}

              {/* Leader lines & italicized gene labels */}
              {labels.map((lbl) =>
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

            {/* Quadrant corner counts & Pearson r */}
            {opts.show_quadrant_counts && (
              <g>
                <text
                  x={plot.x + plot.width - 4}
                  y={plot.y + 9}
                  textAnchor="end"
                  fontSize={5.5}
                  fontWeight={700}
                  fill={catColors.Shared_Up}
                  fontFamily={fontFamily}
                >
                  {`Shared Up: ${qSharedUp}`}
                </text>
                <text
                  x={plot.x + 4}
                  y={plot.y + plot.height - 4}
                  fontSize={5.5}
                  fontWeight={700}
                  fill={catColors.Shared_Down}
                  fontFamily={fontFamily}
                >
                  {`Shared Down: ${qSharedDown}`}
                </text>
                <text
                  x={plot.x + 4}
                  y={plot.y + 9}
                  fontSize={5.5}
                  fontWeight={700}
                  fill={catColors.Rescued_Opposite}
                  fontFamily={fontFamily}
                >
                  {`Rescued (−/+): ${qRescuedNegPos}`}
                </text>
                <text
                  x={plot.x + plot.width - 4}
                  y={plot.y + plot.height - 4}
                  textAnchor="end"
                  fontSize={5.5}
                  fontWeight={700}
                  fill={catColors.Rescued_Opposite}
                  fontFamily={fontFamily}
                >
                  {`Rescued (+/−): ${qRescuedPosNeg}`}
                </text>
              </g>
            )}

            {/* Correlation summary & Legend */}
            {resolvedStyle.legend_position !== 'none' && (
              <g>
                <text
                  x={plot.x + plot.width + 6}
                  y={plot.y + 8}
                  fontSize={5.5}
                  fontWeight={700}
                  fill="#111111"
                  fontFamily={fontFamily}
                >
                  {`r = ${data.pearson_r.toFixed(2)}`}
                </text>
                <text
                  x={plot.x + plot.width + 6}
                  y={plot.y + 16}
                  fontSize={5.2}
                  fill="#4B5563"
                  fontFamily={fontFamily}
                >
                  {`ρ = ${data.spearman_rho.toFixed(2)}`}
                </text>
                {[
                  { label: `Shared Up (${qSharedUp})`, color: catColors.Shared_Up },
                  { label: `Shared Dn (${qSharedDown})`, color: catColors.Shared_Down },
                  { label: `Rescued (${qRescued})`, color: catColors.Rescued_Opposite },
                  {
                    label: `A only (${counts.Contrast_A_Only ?? 0})`,
                    color: catColors.Contrast_A_Only,
                  },
                  {
                    label: `B only (${counts.Contrast_B_Only ?? 0})`,
                    color: catColors.Contrast_B_Only,
                  },
                ].map((item, idx) => {
                  const lx = plot.x + plot.width + 6;
                  const ly = plot.y + 28 + idx * 10;
                  return (
                    <g key={item.label}>
                      <circle cx={lx + 2.2} cy={ly} r={2.0} fill={item.color} />
                      <text
                        x={lx + 6.2}
                        y={ly + 1.8}
                        fontSize={5.1}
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
});
