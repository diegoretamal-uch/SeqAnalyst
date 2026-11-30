import React from 'react';
import { ChartStyleConfig, VariancePartitioningResult } from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor } from './palettes';

export interface VariancePartitioningOptions {
  mode: 'auto' | 'violin' | 'bar';
  batch_warning_pct: number;
}

export interface VariancePartitioningChartProps {
  data: VariancePartitioningResult | null;
  options?: Partial<VariancePartitioningOptions>;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: VariancePartitioningOptions = {
  mode: 'auto',
  batch_warning_pct: 15,
};

function buildDensityPolygon(
  values: number[],
  centerX: number,
  maxHalfW: number,
  mapY: (v: number) => number
): string {
  if (values.length < 3) return '';
  const minV = Math.max(0, Math.min(...values));
  const maxV = Math.min(100, Math.max(...values));
  const span = maxV - minV;
  if (span < 1e-6) return '';

  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(
    values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, values.length - 1)
  );
  const bw = Math.max(span * 0.08, 1.06 * sd * Math.pow(values.length, -0.2), 1.0);
  const lo = Math.max(0, minV - bw * 0.6);
  const hi = Math.min(100, maxV + bw * 0.6);

  const steps = 24;
  const ys: number[] = [];
  const densities: number[] = [];
  // Subsample large arrays deterministically for fast KDE
  const stepIdx = Math.max(1, Math.floor(values.length / 250));
  const sampled: number[] = [];
  for (let i = 0; i < values.length; i += stepIdx) sampled.push(values[i]);

  for (let i = 0; i <= steps; i++) {
    const yVal = lo + ((hi - lo) * i) / steps;
    let dens = 0;
    for (const v of sampled) {
      const u = (yVal - v) / bw;
      dens += Math.exp(-0.5 * u * u);
    }
    ys.push(yVal);
    densities.push(dens);
  }
  const maxD = Math.max(1e-9, ...densities);
  const right = ys.map((yv, i) => `${(centerX + (densities[i] / maxD) * maxHalfW).toFixed(2)},${mapY(yv).toFixed(2)}`);
  const left = [...ys]
    .reverse()
    .map((yv, rIdx) => {
      const i = ys.length - 1 - rIdx;
      return `${(centerX - (densities[i] / maxD) * maxHalfW).toFixed(2)},${mapY(yv).toFixed(2)}`;
    });
  return [...right, ...left].join(' ');
}

export const VariancePartitioningChart = React.forwardRef<
  SVGSVGElement,
  VariancePartitioningChartProps
>(function VariancePartitioningChart({ data, options: partialOpts, style: partialStyle, className }, ref) {
  const opts = { ...DEFAULT_OPTIONS, ...partialOpts };

  return (
    <ChartFrame
      ref={ref}
      chartType="variance_partitioning"
      style={partialStyle}
      className={className}
    >
      {({ style, theme, widthPt, heightPt }) => {
        const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
        if (!data || data.factors.length === 0) {
          return (
            <EmptyChartState
              widthPt={widthPt}
              heightPt={heightPt}
              message="No variance partitioning data available"
              fontFamily={fontFamily}
            />
          );
        }

        const factors = data.factors;
        const hasGeneDist = Object.keys(data.per_factor_gene_pcts ?? {}).some(
          (k) => (data.per_factor_gene_pcts[k]?.length ?? 0) >= 5
        );
        const useViolin = opts.mode === 'violin' || (opts.mode === 'auto' && hasGeneDist);

        const maxY = Math.min(
          100,
          Math.max(
            30,
            opts.batch_warning_pct + 5,
            ...factors.map((f) => (useViolin ? f.max_pct : Math.max(f.mean_pct, f.q75_pct)))
          )
        );
        const yTicks = computeNiceTicks(0, maxY, 5, true);
        const showThreshold = opts.batch_warning_pct <= yTicks.max;
        const threshLabel = `Batch threshold (${opts.batch_warning_pct}%)`;
        const threshPillW = Math.max(48, threshLabel.length * 5.0 * 0.56 + 6);

        const baseTopPad = style.custom_title || style.show_panel_label ? 22 : 12;
        const topPad = data.add_batch_recommended ? baseTopPad + 11 : baseTopPad;
        const bottomPad = 32;
        const leftPad = 38;
        const rightPad = showThreshold ? threshPillW + 8 : 14;

        const plot: PlotBox = {
          x: leftPad,
          y: topPad,
          width: Math.max(60, widthPt - leftPad - rightPad),
          height: Math.max(55, heightPt - topPad - bottomPad),
        };

        const mapY = (v: number) =>
          linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

        const slotW = plot.width / Math.max(1, factors.length);
        const centers = factors.map((_, i) => plot.x + (i + 0.5) * slotW);

        return (
          <g>
            <AxisLayer
              plot={plot}
              yDomain={[yTicks.min, yTicks.max]}
              yTicks={yTicks.ticks}
              xTicks={factors.map((_, i) => i)}
              xTickLabels={factors.map((f) => f.factor)}
              xPositions={centers}
              yTitle="Variance Explained (%)"
              theme={theme}
              style={style}
            />

            {/* 15% Batch warning threshold dashed line + right-margin pill */}
            {showThreshold && (() => {
              const threshY = mapY(opts.batch_warning_pct);
              const pillH = 9.5;
              const pillX = plot.x + plot.width + 3;
              const pillY = Math.max(
                plot.y,
                Math.min(plot.y + plot.height - pillH, threshY - pillH / 2)
              );
              return (
                <g>
                  <line
                    x1={plot.x}
                    y1={threshY}
                    x2={plot.x + plot.width}
                    y2={threshY}
                    stroke="#DC2626"
                    strokeWidth={0.7}
                    strokeDasharray="3,2"
                  />
                  <rect
                    x={pillX}
                    y={pillY}
                    width={threshPillW}
                    height={pillH}
                    rx={2}
                    fill="#FEF2F2"
                    stroke="#FECACA"
                    strokeWidth={0.5}
                  />
                  <text
                    x={pillX + threshPillW / 2}
                    y={pillY + pillH / 2 + 1.7}
                    textAnchor="middle"
                    fontSize={5.0}
                    fontWeight={700}
                    fill="#DC2626"
                    fontFamily={fontFamily}
                  >
                    {threshLabel}
                  </text>
                </g>
              );
            })()}

            {factors.map((f, idx) => {
              const cx = centers[idx];
              const isResidual = f.factor.toLowerCase().includes('residual');
              const isBatch = f.factor.toLowerCase().includes('batch');
              const color = isResidual
                ? '#9CA3AF'
                : isBatch && data.add_batch_recommended
                  ? '#DC2626'
                  : getCategoricalColor(style.palette, idx);

              const rawPcts = data.per_factor_gene_pcts?.[f.factor] ?? [];
              const violinPts =
                useViolin && rawPcts.length >= 5
                  ? buildDensityPolygon(rawPcts, cx, slotW * 0.36, mapY)
                  : '';

              const barW = Math.min(26, slotW * 0.52);

              return (
                <g key={f.factor}>
                  <title>
                    {`${f.factor}\nMean: ${f.mean_pct.toFixed(1)}% | Median: ${f.median_pct.toFixed(1)}%\nIQR: ${f.q25_pct.toFixed(1)}%–${f.q75_pct.toFixed(1)}% (n=${f.n_genes_evaluated} genes)`}
                  </title>
                  {violinPts ? (
                    <>
                      <polygon
                        points={violinPts}
                        fill={color}
                        fillOpacity={0.28}
                        stroke={color}
                        strokeWidth={0.65}
                      />
                      {/* IQR Boxplot overlay inside violin */}
                      <line
                        x1={cx}
                        y1={mapY(Math.min(yTicks.max, f.max_pct))}
                        x2={cx}
                        y2={mapY(Math.max(yTicks.min, f.min_pct))}
                        stroke="#111111"
                        strokeWidth={0.6}
                      />
                      <rect
                        x={cx - Math.min(6, slotW * 0.14)}
                        y={mapY(f.q75_pct)}
                        width={Math.min(12, slotW * 0.28)}
                        height={Math.max(0.8, mapY(f.q25_pct) - mapY(f.q75_pct))}
                        fill={color}
                        fillOpacity={0.65}
                        stroke="#111111"
                        strokeWidth={0.55}
                      />
                      <line
                        x1={cx - Math.min(6, slotW * 0.14)}
                        y1={mapY(f.median_pct)}
                        x2={cx + Math.min(6, slotW * 0.14)}
                        y2={mapY(f.median_pct)}
                        stroke="#111111"
                        strokeWidth={1.1}
                      />
                    </>
                  ) : (
                    <>
                      <rect
                        x={cx - barW / 2}
                        y={mapY(f.mean_pct)}
                        width={barW}
                        height={Math.max(0.5, mapY(0) - mapY(f.mean_pct))}
                        fill={color}
                        fillOpacity={0.78}
                        stroke="#111111"
                        strokeWidth={0.5}
                      />
                      {/* IQR whisker */}
                      <line
                        x1={cx}
                        y1={mapY(f.q75_pct)}
                        x2={cx}
                        y2={mapY(f.q25_pct)}
                        stroke="#111111"
                        strokeWidth={0.7}
                      />
                    </>
                  )}
                  <text
                    x={cx}
                    y={Math.max(
                      plot.y + 7,
                      Math.min(
                        plot.y + plot.height - 4,
                        mapY(useViolin ? f.q75_pct : f.mean_pct) - 3
                      )
                    )}
                    textAnchor="middle"
                    fontSize={5.4}
                    fontWeight={700}
                    fill={isBatch && data.add_batch_recommended ? '#B91C1C' : '#111111'}
                    stroke="#FFFFFF"
                    strokeWidth={2.2}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    fontFamily={fontFamily}
                  >
                    {`${f.mean_pct.toFixed(1)}%`}
                  </text>
                </g>
              );
            })}

            {data.add_batch_recommended && (
              <text
                x={plot.x + 2}
                y={plot.y - 4}
                fontSize={5.4}
                fontWeight={700}
                fill="#B91C1C"
                fontFamily={fontFamily}
              >
                {`Batch explains ${data.batch_variance_pct.toFixed(1)}% variance (+ Batch recommended)`}
              </text>
            )}
          </g>
        );
      }}
    </ChartFrame>
  );
});
