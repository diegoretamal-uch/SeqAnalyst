import React from 'react';
import {
  ChartStyleConfig,
  HousekeepingChartOptions,
  HousekeepingGeneRow,
  HousekeepingResult,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import {
  CollisionObstacleCircle,
  CollisionObstacleRect,
  resolveLabelCollisions,
} from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';

export interface HousekeepingStabilityChartProps {
  data: HousekeepingResult | null;
  options?: Partial<HousekeepingChartOptions>;
  onGeneClick?: (row: HousekeepingGeneRow) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: HousekeepingChartOptions = {
  cv_threshold_pct: 10,
  lfc_threshold: 0.5,
  show_labels: true,
};

export const HousekeepingStabilityChart = React.forwardRef<
  SVGSVGElement,
  HousekeepingStabilityChartProps
>(function HousekeepingStabilityChart(
  { data, options: partialOpts, onGeneClick, style: partialStyle, className },
  ref
) {
  const opts = { ...DEFAULT_OPTIONS, ...partialOpts };

  return (
    <ChartFrame
      ref={ref}
      chartType="housekeeping_stability"
      style={partialStyle}
      className={className}
    >
      {({ style, theme, widthPt, heightPt, clipId }) => {
        const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
        const rows = (data?.rows ?? []).filter((r) => r.found_in_dataset);

        if (!data || rows.length === 0) {
          return (
            <EmptyChartState
              widthPt={widthPt}
              heightPt={heightPt}
              message="No RT-qPCR housekeeping gene metrics available"
              fontFamily={fontFamily}
            />
          );
        }

        const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
        const bottomPad = 28;
        const leftPad = 38;
        const rightPad = style.legend_position !== 'none' ? 68 : 14;

        const plot: PlotBox = {
          x: leftPad,
          y: topPad,
          width: Math.max(60, widthPt - leftPad - rightPad),
          height: Math.max(55, heightPt - topPad - bottomPad),
        };

        const maxCv = Math.max(
          opts.cv_threshold_pct * 1.4,
          ...rows.map((r) => r.within_group_cv_pct)
        );
        const maxLfc = Math.max(
          opts.lfc_threshold * 1.5,
          ...rows.map((r) => r.abs_log2fc)
        );

        const xTicks = computeNiceTicks(0, maxCv * 1.12, 5, true);
        const yTicks = computeNiceTicks(0, maxLfc * 1.15, 5, true);

        const mapX = (v: number) =>
          linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);
        const mapY = (v: number) =>
          linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

        const safeColor = '#00A087';
        const acceptColor = '#3C5488';
        const unstableColor = '#DC2626';

        const statusColor = (status: HousekeepingGeneRow['status']) =>
          status === 'Recommended'
            ? safeColor
            : status === 'Acceptable'
              ? acceptColor
              : unstableColor;

        const safeX = mapX(Math.min(xTicks.max, opts.cv_threshold_pct));
        const safeY = mapY(Math.min(yTicks.max, opts.lfc_threshold));

        // Top-right inside shaded safe box (away from bottom-left invariant gene cluster)
        const safeBadgeW = 19 * 5.0 * 0.56 + 4;
        const safeBadgeH = 8.0;
        const safeZoneWide = safeX - plot.x >= safeBadgeW + 6;
        const safeBadgeTextX = safeZoneWide ? safeX - 3 : plot.x + 3;
        const safeBadgeAnchor: 'end' | 'start' = safeZoneWide ? 'end' : 'start';
        const safeBadgeY = Math.min(plot.y + plot.height - 4, safeY + 8);
        const safeBadgeRect: CollisionObstacleRect = {
          x: safeZoneWide ? safeBadgeTextX - safeBadgeW : safeBadgeTextX - 1,
          y: safeBadgeY - 6.5,
          width: safeBadgeW + 2,
          height: safeBadgeH,
        };

        const obstacles: CollisionObstacleCircle[] = rows.map((r) => ({
          x: mapX(r.within_group_cv_pct),
          y: mapY(r.abs_log2fc),
          r: r.status === 'Recommended' || r.status === 'Unstable' ? 5.0 : 3.4,
        }));

        // Fan bottom-zone labels upward/rightward based on sorted CV rank so tight bottom-left clusters separate cleanly
        const lowerRows = [...rows]
          .filter((r) => mapY(r.abs_log2fc) > plot.y + plot.height * 0.55)
          .sort((a, b) => a.within_group_cv_pct - b.within_group_cv_pct || a.abs_log2fc - b.abs_log2fc);
        const lowerRankMap = new Map<string, number>();
        lowerRows.forEach((r, idx) => lowerRankMap.set(r.gene_id || r.symbol, idx));

        const labels = opts.show_labels
          ? resolveLabelCollisions(
              rows.map((r) => {
                const key = r.gene_id || r.symbol;
                const lowerIdx = lowerRankMap.get(key);
                const preferredAngle =
                  lowerIdx !== undefined
                    ? -Math.PI * 0.72 +
                      (lowerRows.length > 1 ? lowerIdx / (lowerRows.length - 1) : 0.5) *
                        (Math.PI * 0.64)
                    : -Math.PI * 0.5;
                return {
                  id: key,
                  text:
                    r.status === 'Recommended'
                      ? `✓ ${r.symbol}`
                      : r.status === 'Unstable'
                        ? `⚠ ${r.symbol}`
                        : r.symbol,
                  anchorX: mapX(r.within_group_cv_pct),
                  anchorY: mapY(r.abs_log2fc),
                  fontSizePt: 6.0,
                  italic: true,
                  priority: r.status === 'Unstable' ? 100 : r.status === 'Recommended' ? 80 : 30,
                  preferredAngle,
                };
              }),
              {
                xMin: plot.x + 3,
                xMax: plot.x + plot.width - 3,
                yMin: plot.y + 8,
                yMax: plot.y + plot.height - 8,
              },
              {
                pointRadiusPt: 3.4,
                paddingPt: 1.8,
                obstacles,
                obstacleRects: [safeBadgeRect],
                obstaclePaddingPt: 1.2,
                maxIterations: 260,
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

            <AxisLayer
              plot={plot}
              xDomain={[xTicks.min, xTicks.max]}
              yDomain={[yTicks.min, yTicks.max]}
              xTicks={xTicks.ticks}
              yTicks={yTicks.ticks}
              xTitle="Within-Group CV (%)"
              yTitle="|log₂FC| Across Conditions"
              theme={theme}
              style={style}
            />

            <g clipPath={`url(#${clipId})`}>
              {/* Shaded Safe-Zone box */}
              <rect
                x={plot.x}
                y={safeY}
                width={Math.max(0, safeX - plot.x)}
                height={Math.max(0, plot.y + plot.height - safeY)}
                fill="#10B981"
                fillOpacity={0.11}
              />
              <line
                x1={safeX}
                y1={plot.y}
                x2={safeX}
                y2={plot.y + plot.height}
                stroke="#059669"
                strokeWidth={0.65}
                strokeDasharray="3,2"
              />
              <line
                x1={plot.x}
                y1={safeY}
                x2={plot.x + plot.width}
                y2={safeY}
                stroke="#059669"
                strokeWidth={0.65}
                strokeDasharray="3,2"
              />
              <text
                x={safeBadgeTextX}
                y={safeBadgeY}
                textAnchor={safeBadgeAnchor}
                fontSize={5.0}
                fontWeight={700}
                fill="#047857"
                fontFamily={fontFamily}
              >
                Safe Reference Zone
              </text>

              {/* Housekeeping points */}
              {rows.map((r) => {
                const cx = mapX(r.within_group_cv_pct);
                const cy = mapY(r.abs_log2fc);
                const fill = statusColor(r.status);
                const isUnstable = r.status === 'Unstable';
                const isRec = r.status === 'Recommended';

                return (
                  <g
                    key={r.symbol}
                    style={onGeneClick ? { cursor: 'pointer' } : undefined}
                    onClick={onGeneClick ? () => onGeneClick(r) : undefined}
                  >
                    <title>
                      {`${r.symbol} (${r.status}, Rank #${r.rank})\nWithin-group CV=${r.within_group_cv_pct.toFixed(1)}%, |log₂FC|=${r.abs_log2fc.toFixed(2)}, padj=${r.padj.toExponential(2)}${r.warning_message ? `\nWarning: ${r.warning_message}` : ''}`}
                    </title>
                    {(isUnstable || isRec) && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={4.8}
                        fill="none"
                        stroke={fill}
                        strokeWidth={0.85}
                        strokeDasharray={isUnstable ? '2,1.2' : undefined}
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={3.1}
                      fill={fill}
                      stroke="#FFFFFF"
                      strokeWidth={0.65}
                    />
                  </g>
                );
              })}

              {/* Leader lines & labels */}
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
              {labels.map((lbl) => {
                const isWarn = lbl.text.startsWith('⚠');
                const isOk = lbl.text.startsWith('✓');
                const clampedTextY = Math.max(
                  plot.y + 8 + lbl.fontSizePt * 0.8,
                  Math.min(plot.y + plot.height - 8, lbl.y + lbl.fontSizePt + 0.4)
                );
                return (
                  <text
                    key={`lbl-${lbl.id}`}
                    x={lbl.x + 1.5}
                    y={clampedTextY}
                    fontSize={lbl.fontSizePt}
                    fontWeight={isWarn || isOk ? 700 : 400}
                    fontStyle="italic"
                    fill={isWarn ? '#B91C1C' : isOk ? '#047857' : '#111111'}
                    fontFamily={fontFamily}
                  >
                    {lbl.text}
                  </text>
                );
              })}
            </g>

            {style.legend_position !== 'none' && (
              <g>
                {[
                  { label: 'Recommended', color: safeColor },
                  { label: 'Acceptable', color: acceptColor },
                  { label: 'Unstable (!)', color: unstableColor },
                ].map((item, idx) => {
                  const lx = plot.x + plot.width + 7;
                  const ly = plot.y + 10 + idx * 10.5;
                  return (
                    <g key={item.label}>
                      <circle cx={lx + 2.5} cy={ly} r={2.3} fill={item.color} />
                      <text x={lx + 7} y={ly + 1.8} fontSize={5.4} fill="#111111" fontFamily={fontFamily}>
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
