import React from 'react';
import {
  ChartStyleConfig,
  ExploratoryResult,
  PCAEllipse,
  PcaChartOptions,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, formatPValueCompact, linearMap } from './axes';
import { CollisionObstacleCircle, resolveLabelCollisions } from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor } from './palettes';

export interface PCAChartProps {
  data: ExploratoryResult | null;
  options?: Partial<PcaChartOptions>;
  style?: Partial<ChartStyleConfig>;
  onSampleClick?: (sampleId: string) => void;
  className?: string;
}

const DEFAULT_PCA_OPTIONS: PcaChartOptions = {
  pc_x: 1,
  pc_y: 2,
  show_ellipses: true,
  show_labels: true,
  show_scree: true,
  show_anova: true,
  shape_by: 'none',
  point_radius_pt: 3.4,
};

function renderShapeMarker(
  cx: number,
  cy: number,
  r: number,
  shapeIdx: number,
  fill: string,
  onClick?: () => void
): React.ReactNode {
  const common = {
    fill,
    stroke: '#FFFFFF',
    strokeWidth: 0.6,
    style: onClick ? { cursor: 'pointer' } : undefined,
    onClick,
  };
  const kind = shapeIdx % 4;
  if (kind === 1) {
    // Up triangle
    const h = r * 1.15;
    const pts = `${cx},${cy - h} ${cx + h},${cy + h * 0.8} ${cx - h},${cy + h * 0.8}`;
    return <polygon points={pts} {...common} />;
  }
  if (kind === 2) {
    // Square
    const s = r * 1.65;
    return <rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} {...common} />;
  }
  if (kind === 3) {
    // Diamond
    const d = r * 1.25;
    const pts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
    return <polygon points={pts} {...common} />;
  }
  return <circle cx={cx} cy={cy} r={r} {...common} />;
}

/**
 * Computes a fallback 95% confidence ellipse (chi-square df=2, 5.991) from (x, y) points
 * if the backend did not pre-populate the requested PC pair in ellipses_by_pc_pair.
 */
function computeFallbackEllipse(
  group: string,
  xs: number[],
  ys: number[]
): PCAEllipse | null {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= n - 1;
  syy /= n - 1;
  sxy /= n - 1;

  const trace = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, trace * trace * 0.25 - det));
  const l1 = Math.max(1e-9, trace * 0.5 + disc);
  const l2 = Math.max(1e-9, trace * 0.5 - disc);
  const chi2Scale = Math.sqrt(5.99146); // 95% CI
  const angleRad = Math.abs(sxy) < 1e-12 && sxx >= syy ? 0 : Math.atan2(l1 - sxx, sxy);

  return {
    group,
    center_x: mx,
    center_y: my,
    rx: chi2Scale * Math.sqrt(l1),
    ry: chi2Scale * Math.sqrt(l2),
    angle_deg: (angleRad * 180) / Math.PI,
    confidence: 0.95,
  };
}

export const PCAChart = React.forwardRef<SVGSVGElement, PCAChartProps>(function PCAChart(
  { data, options: partialOpts, style: partialStyle, onSampleClick, className },
  ref
) {
  const opts = { ...DEFAULT_PCA_OPTIONS, ...partialOpts };

  return (
    <ChartFrame ref={ref} chartType="pca" style={partialStyle} className={className}>
      {({ style, theme, widthPt, heightPt, clipId }) => {
        const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
        if (!data || data.pca_points.length === 0) {
          return (
            <EmptyChartState
              widthPt={widthPt}
              heightPt={heightPt}
              message="No PCA data loaded"
              fontFamily={fontFamily}
            />
          );
        }

        const nPcs = data.pca_points[0]?.scores.length || 2;
        const pcXIdx = Math.max(0, Math.min(nPcs - 1, opts.pc_x - 1));
        const pcYIdx = Math.max(0, Math.min(nPcs - 1, opts.pc_y - 1));

        const varX = (data.variance_explained_ratio[pcXIdx] ?? 0) * 100;
        const varY = (data.variance_explained_ratio[pcYIdx] ?? 0) * 100;

        const conditions = Array.from(new Set(data.pca_points.map((p) => p.condition)));
        const colorByCondition = new Map<string, string>();
        conditions.forEach((c, idx) => {
          colorByCondition.set(c, getCategoricalColor(style.palette, idx));
        });

        const hasSidePanels = opts.show_scree || opts.show_anova;
        const showLegend = style.legend_position !== 'none';
        const bottomPad = 28;
        const leftPad = 36;
        const maxCondLen = conditions.reduce((m, c) => Math.max(m, c.length), 0);
        const legendWidth =
          showLegend && !hasSidePanels ? Math.max(56, maxCondLen * 3.3 + 18) : 10;
        const sidePanelWidth = hasSidePanels ? Math.max(82, widthPt * 0.34) : 0;
        const mainPlotW = Math.max(
          60,
          widthPt - leftPad - legendWidth - sidePanelWidth - (hasSidePanels ? 14 : 6)
        );

        // Compute horizontal legend layout above main plot when side panels occupy the right column
        const legendStartY = style.custom_title ? 21 : 11;
        const topLegendItems: Array<{ cond: string; x: number; y: number }> = [];
        let topLegendRows = 0;
        if (showLegend && hasSidePanels && conditions.length > 0) {
          let cursorX = leftPad;
          let rowIdx = 0;
          const maxRowRight = leftPad + mainPlotW + 10;
          for (const cond of conditions) {
            const itemW = Math.max(24, cond.length * 3.35 + 14);
            if (cursorX > leftPad && cursorX + itemW > maxRowRight) {
              rowIdx++;
              cursorX = leftPad;
            }
            topLegendItems.push({
              cond,
              x: cursorX,
              y: legendStartY + rowIdx * 9.5,
            });
            cursorX += itemW;
          }
          topLegendRows = rowIdx + 1;
        }

        const baseTopPad = style.custom_title ? 20 : style.show_panel_label ? 15 : 8;
        const topPad =
          topLegendRows > 0 ? Math.max(baseTopPad, legendStartY + topLegendRows * 9.5 + 2) : baseTopPad;

        const mainPlot: PlotBox = {
          x: leftPad,
          y: topPad,
          width: mainPlotW,
          height: Math.max(55, heightPt - topPad - bottomPad),
        };

        const shapeCategories =
          opts.shape_by === 'none'
            ? []
            : Array.from(
                new Set(
                  data.pca_points.map((p) =>
                    opts.shape_by === 'batch' ? p.batch || 'NA' : p.sex || 'Unknown'
                  )
                )
              );
        const shapeMap = new Map<string, number>();
        shapeCategories.forEach((s, idx) => shapeMap.set(s, idx));

        const xs = data.pca_points.map((p) => p.scores[pcXIdx] ?? 0);
        const ys = data.pca_points.map((p) => p.scores[pcYIdx] ?? 0);

        const padX = Math.max(
          1e-3,
          (Math.max(...xs) - Math.min(...xs)) * (opts.show_ellipses || opts.show_labels ? 0.24 : 0.16)
        );
        const padY = Math.max(1e-3, (Math.max(...ys) - Math.min(...ys)) * 0.18);

        const xTickInfo = computeNiceTicks(Math.min(...xs) - padX, Math.max(...xs) + padX, 5);
        const yTickInfo = computeNiceTicks(Math.min(...ys) - padY, Math.max(...ys) + padY, 5);

        const mapX = (v: number) =>
          linearMap(v, xTickInfo.min, xTickInfo.max, mainPlot.x, mainPlot.x + mainPlot.width);
        const mapY = (v: number) =>
          linearMap(v, yTickInfo.min, yTickInfo.max, mainPlot.y + mainPlot.height, mainPlot.y);

        // Resolve ellipses for current PC pair
        const pairKeys = [
          `PC${opts.pc_x}_PC${opts.pc_y}`,
          `${opts.pc_x}_${opts.pc_y}`,
          `PC${opts.pc_x}-PC${opts.pc_y}`,
        ];
        let ellipses: PCAEllipse[] = [];
        for (const k of pairKeys) {
          if (data.ellipses_by_pc_pair?.[k]?.length) {
            ellipses = data.ellipses_by_pc_pair[k];
            break;
          }
        }
        if (opts.show_ellipses && ellipses.length === 0) {
          conditions.forEach((cond) => {
            const pts = data.pca_points.filter((p) => p.condition === cond);
            const ell = computeFallbackEllipse(
              cond,
              pts.map((p) => p.scores[pcXIdx] ?? 0),
              pts.map((p) => p.scores[pcYIdx] ?? 0)
            );
            if (ell) ellipses.push(ell);
          });
        }

        // Sample 95% confidence ellipse boundaries + sample points as obstacles for sample labels
        const pcaObstacles: CollisionObstacleCircle[] = [];
        if (opts.show_labels) {
          for (const p of data.pca_points) {
            pcaObstacles.push({
              x: mapX(p.scores[pcXIdx] ?? 0),
              y: mapY(p.scores[pcYIdx] ?? 0),
              r: opts.point_radius_pt + 0.5,
            });
          }
          if (opts.show_ellipses) {
            for (const ell of ellipses) {
              const cx = mapX(ell.center_x);
              const cy = mapY(ell.center_y);
              const rxPx = Math.max(1, Math.abs(mapX(ell.center_x + ell.rx) - cx));
              const ryPx = Math.max(1, Math.abs(mapY(ell.center_y + ell.ry) - cy));
              const rotRad = (-ell.angle_deg * Math.PI) / 180;
              const cosA = Math.cos(rotRad);
              const sinA = Math.sin(rotRad);
              const nSteps = 44;
              for (let s = 0; s < nSteps; s++) {
                const t = (s / nSteps) * Math.PI * 2;
                const lx = rxPx * Math.cos(t);
                const ly = ryPx * Math.sin(t);
                const px = cx + lx * cosA - ly * sinA;
                const py = cy + lx * sinA + ly * cosA;
                if (
                  px >= mainPlot.x - 4 &&
                  px <= mainPlot.x + mainPlot.width + 4 &&
                  py >= mainPlot.y - 4 &&
                  py <= mainPlot.y + mainPlot.height + 4
                ) {
                  pcaObstacles.push({ x: px, y: py, r: 0.7 });
                }
              }
            }
          }
        }

        // Collision-free sample labels
        const labels = opts.show_labels
          ? resolveLabelCollisions(
              data.pca_points.map((p, idx) => {
                const ax = mapX(p.scores[pcXIdx] ?? 0);
                const ay = mapY(p.scores[pcYIdx] ?? 0);
                const midX = mainPlot.x + mainPlot.width * 0.5;
                const midY = mainPlot.y + mainPlot.height * 0.5;
                const dx = ax - midX;
                const dy = ay - midY;
                const preferredAngle =
                  Math.abs(dx) > mainPlot.width * 0.18
                    ? dx < 0
                      ? Math.PI + (dy < 0 ? 0.25 : -0.25)
                      : dy < 0
                        ? -0.25
                        : 0.25
                    : idx % 2 === 0
                      ? Math.PI + (dy < 0 ? 0.2 : -0.2)
                      : dy < 0
                        ? -0.2
                        : 0.2;
                return {
                  id: p.sample_id,
                  text: p.sample_id,
                  anchorX: ax,
                  anchorY: ay,
                  fontSizePt: Math.max(5.5, (style.tick_label_pt || theme.tickLabelPt) - 0.5),
                  italic: false,
                  preferredAngle,
                };
              }),
              {
                xMin: mainPlot.x + 2,
                xMax: mainPlot.x + mainPlot.width - 2,
                yMin: mainPlot.y + 2,
                yMax: mainPlot.y + mainPlot.height - 2,
              },
              {
                pointRadiusPt: opts.point_radius_pt,
                paddingPt: 1.2,
                obstacles: pcaObstacles,
                obstaclePaddingPt: 0.55,
                maxIterations: 240,
              }
            )
          : [];

        // Side panel geometry (Scree + ANOVA)
        const sideX = mainPlot.x + mainPlot.width + 18;
        const sideW = Math.max(56, widthPt - sideX - 8);
        const screeHeight = opts.show_anova ? mainPlot.height * 0.42 : mainPlot.height * 0.72;
        const screePlot: PlotBox = {
          x: sideX + 18,
          y: mainPlot.y + 8,
          width: Math.max(36, sideW - 22),
          height: Math.max(28, screeHeight - 18),
        };
        const anovaTop = opts.show_scree ? screePlot.y + screePlot.height + 24 : mainPlot.y + 8;

        const screeRatios = data.variance_explained_ratio.slice(0, 6).map((r) => r * 100);
        const maxScree = Math.max(25, ...screeRatios);
        const screeYTicks = computeNiceTicks(0, maxScree, 3, true);

        const anovaRows = [...(data.factor_anova ?? [])]
          .sort((a, b) => a.p_value - b.p_value || b.r_squared - a.r_squared)
          .slice(0, 6);

        return (
          <g>
            <defs>
              <clipPath id={clipId}>
                <rect
                  x={mainPlot.x}
                  y={mainPlot.y}
                  width={mainPlot.width}
                  height={mainPlot.height}
                />
              </clipPath>
            </defs>

            <AxisLayer
              plot={mainPlot}
              xDomain={[xTickInfo.min, xTickInfo.max]}
              yDomain={[yTickInfo.min, yTickInfo.max]}
              xTicks={xTickInfo.ticks}
              yTicks={yTickInfo.ticks}
              xTitle={`PC${opts.pc_x} (${varX.toFixed(1)}% variance)`}
              yTitle={`PC${opts.pc_y} (${varY.toFixed(1)}% variance)`}
              theme={theme}
              style={style}
              xLabelOffsetPt={21}
              yLabelOffsetPt={25}
            />

            {/* Zero reference lines */}
            <g clipPath={`url(#${clipId})`}>
              {xTickInfo.min < 0 && xTickInfo.max > 0 && (
                <line
                  x1={mapX(0)}
                  y1={mainPlot.y}
                  x2={mapX(0)}
                  y2={mainPlot.y + mainPlot.height}
                  stroke="#D1D5DB"
                  strokeWidth={0.45}
                  strokeDasharray="2.5,2.5"
                />
              )}
              {yTickInfo.min < 0 && yTickInfo.max > 0 && (
                <line
                  x1={mainPlot.x}
                  y1={mapY(0)}
                  x2={mainPlot.x + mainPlot.width}
                  y2={mapY(0)}
                  stroke="#D1D5DB"
                  strokeWidth={0.45}
                  strokeDasharray="2.5,2.5"
                />
              )}

              {/* 95% confidence ellipses */}
              {opts.show_ellipses &&
                ellipses.map((ell) => {
                  const color = colorByCondition.get(ell.group) ?? '#4B5563';
                  const cx = mapX(ell.center_x);
                  const cy = mapY(ell.center_y);
                  const rxPx =
                    Math.abs(mapX(ell.center_x + ell.rx) - cx);
                  const ryPx =
                    Math.abs(mapY(ell.center_y + ell.ry) - cy);
                  return (
                    <ellipse
                      key={`ell-${ell.group}`}
                      cx={cx}
                      cy={cy}
                      rx={Math.max(1, rxPx)}
                      ry={Math.max(1, ryPx)}
                      transform={`rotate(${-ell.angle_deg}, ${cx}, ${cy})`}
                      fill={color}
                      fillOpacity={0.11}
                      stroke={color}
                      strokeWidth={0.75}
                      strokeDasharray="3,2"
                    />
                  );
                })}

              {/* Leader lines */}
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

              {/* Sample points */}
              {data.pca_points.map((pt) => {
                const cx = mapX(pt.scores[pcXIdx] ?? 0);
                const cy = mapY(pt.scores[pcYIdx] ?? 0);
                const fill = colorByCondition.get(pt.condition) ?? '#374151';
                const shapeKey =
                  opts.shape_by === 'batch'
                    ? pt.batch || 'NA'
                    : opts.shape_by === 'sex'
                      ? pt.sex || 'Unknown'
                      : 'default';
                const shapeIdx = shapeMap.get(shapeKey) ?? 0;
                return (
                  <g key={pt.sample_id}>
                    {renderShapeMarker(
                      cx,
                      cy,
                      opts.point_radius_pt,
                      shapeIdx,
                      fill,
                      onSampleClick ? () => onSampleClick(pt.sample_id) : undefined
                    )}
                  </g>
                );
              })}

              {/* Sample text labels */}
              {labels.map((lbl) => (
                <text
                  key={`txt-${lbl.id}`}
                  x={lbl.x + 1.5}
                  y={lbl.y + lbl.fontSizePt + 0.5}
                  fontSize={lbl.fontSizePt}
                  fill="#1F2937"
                  fontFamily={fontFamily}
                >
                  {lbl.text}
                </text>
              ))}
            </g>

            {/* Condition legend (horizontal above main plot when side panels are shown, else right margin) */}
            {showLegend && (
              <g>
                {hasSidePanels
                  ? topLegendItems.map((item) => (
                      <g key={`leg-${item.cond}`}>
                        <circle
                          cx={item.x + 2.5}
                          cy={item.y}
                          r={2.3}
                          fill={colorByCondition.get(item.cond) ?? '#374151'}
                        />
                        <text
                          x={item.x + 7}
                          y={item.y + 2.0}
                          fontSize={5.8}
                          fill="#111111"
                          fontFamily={fontFamily}
                        >
                          {item.cond}
                        </text>
                      </g>
                    ))
                  : conditions.map((cond, idx) => {
                      const lx = mainPlot.x + mainPlot.width + 8;
                      const ly = mainPlot.y + 6 + idx * 10;
                      return (
                        <g key={`leg-${cond}`}>
                          <circle
                            cx={lx + 3}
                            cy={ly}
                            r={2.4}
                            fill={colorByCondition.get(cond) ?? '#374151'}
                          />
                          <text
                            x={lx + 7.5}
                            y={ly + 2.1}
                            fontSize={5.8}
                            fill="#111111"
                            fontFamily={fontFamily}
                          >
                            {cond}
                          </text>
                        </g>
                      );
                    })}
              </g>
            )}

            {/* Scree Subplot */}
            {opts.show_scree && screeRatios.length > 0 && (
              <g>
                <text
                  x={screePlot.x + screePlot.width / 2}
                  y={screePlot.y - 3}
                  textAnchor="middle"
                  fontSize={6.5}
                  fontWeight={700}
                  fill="#111111"
                  fontFamily={fontFamily}
                >
                  Scree (% Var)
                </text>
                <AxisLayer
                  plot={screePlot}
                  yDomain={[0, screeYTicks.max]}
                  yTicks={screeYTicks.ticks}
                  xTicks={screeRatios.map((_, i) => i + 1)}
                  xTickLabels={screeRatios.map((_, i) => `P${i + 1}`)}
                  xPositions={screeRatios.map(
                    (_, i) =>
                      screePlot.x + ((i + 0.5) / screeRatios.length) * screePlot.width
                  )}
                  theme={theme}
                  style={{ ...style, tick_label_pt: 5.5, axis_line_pt: 0.5 }}
                  xLabelOffsetPt={14}
                  yLabelOffsetPt={18}
                />
                {screeRatios.map((pct, i) => {
                  const slotW = screePlot.width / screeRatios.length;
                  const barW = Math.max(3, slotW * 0.58);
                  const bx = screePlot.x + i * slotW + (slotW - barW) / 2;
                  const by = linearMap(
                    pct,
                    0,
                    screeYTicks.max,
                    screePlot.y + screePlot.height,
                    screePlot.y
                  );
                  return (
                    <rect
                      key={`scree-${i}`}
                      x={bx}
                      y={by}
                      width={barW}
                      height={Math.max(0.5, screePlot.y + screePlot.height - by)}
                      fill={getCategoricalColor(style.palette, 1)}
                      fillOpacity={0.85}
                    />
                  );
                })}
              </g>
            )}

            {/* Factor-PC ANOVA P-value Table */}
            {opts.show_anova && anovaRows.length > 0 && (
              <g>
                <text
                  x={sideX}
                  y={anovaTop}
                  fontSize={6.5}
                  fontWeight={700}
                  fill="#111111"
                  fontFamily={fontFamily}
                >
                  Factor–PC ANOVA
                </text>
                <line
                  x1={sideX}
                  y1={anovaTop + 2.5}
                  x2={widthPt - 6}
                  y2={anovaTop + 2.5}
                  stroke="#111111"
                  strokeWidth={0.5}
                />
                {anovaRows.map((row, i) => {
                  const ry = anovaTop + 10 + i * 8.5;
                  const sig = row.p_value < 0.05;
                  return (
                    <g key={`anova-${i}`}>
                      <text
                        x={sideX}
                        y={ry}
                        fontSize={5.5}
                        fill="#111111"
                        fontWeight={sig ? 700 : 400}
                        fontFamily={fontFamily}
                      >
                        {`${row.factor} (${row.pc})`}
                      </text>
                      <text
                        x={widthPt - 8}
                        y={ry}
                        textAnchor="end"
                        fontSize={5.5}
                        fill={sig ? getCategoricalColor(style.palette, 0) : '#4B5563'}
                        fontWeight={sig ? 700 : 400}
                        fontFamily={fontFamily}
                      >
                        {`${formatPValueCompact(row.p_value)} (R²=${row.r_squared.toFixed(2)})`}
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
