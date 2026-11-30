import React from 'react';
import {
  BeeswarmChartOptions,
  ChartStyleConfig,
  ExpressionUnit,
  GeneExpressionResult,
  SingleGeneExpression,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { computeBeeswarmOffsets } from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor } from './palettes';

export interface BeeswarmChartProps {
  data: GeneExpressionResult | null;
  options?: Partial<BeeswarmChartOptions>;
  style?: Partial<ChartStyleConfig>;
  onSampleClick?: (sampleId: string) => void;
  className?: string;
}

const DEFAULT_BEESWARM_OPTIONS: BeeswarmChartOptions = {
  genes: [],
  unit: 'vst',
  backdrop: 'violin',
  error_bar: 'sem',
  show_pvalue_brackets: true,
  point_radius_pt: 2.8,
};

function formatUnitLabel(unit: ExpressionUnit): string {
  switch (unit) {
    case 'vst':
      return 'VST Expression';
    case 'normalized_counts':
      return 'Normalized Counts';
    case 'tpm':
      return 'TPM';
    case 'log2_norm':
      return 'log₂(Norm + 1)';
    default:
      return String(unit);
  }
}

function buildViolinPolygonPoints(
  values: number[],
  centerX: number,
  maxHalfWidth: number,
  mapY: (v: number) => number
): string {
  if (values.length < 2) return '';
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const span = maxV - minV;
  if (span < 1e-9) return '';

  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(
    values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, values.length - 1)
  );
  const bw = Math.max(span * 0.12, 1.06 * sd * Math.pow(values.length, -0.2));
  const lo = minV - bw * 0.9;
  const hi = maxV + bw * 0.9;

  const steps = 22;
  const ys: number[] = [];
  const densities: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const yVal = lo + ((hi - lo) * i) / steps;
    let dens = 0;
    for (const v of values) {
      const u = (yVal - v) / bw;
      dens += Math.exp(-0.5 * u * u);
    }
    ys.push(yVal);
    densities.push(dens);
  }
  const maxD = Math.max(1e-9, ...densities);

  const rightPts = ys.map((yVal, i) => {
    const hw = (densities[i] / maxD) * maxHalfWidth;
    return `${(centerX + hw).toFixed(2)},${mapY(yVal).toFixed(2)}`;
  });
  const leftPts = [...ys]
    .reverse()
    .map((yVal, revIdx) => {
      const i = ys.length - 1 - revIdx;
      const hw = (densities[i] / maxD) * maxHalfWidth;
      return `${(centerX - hw).toFixed(2)},${mapY(yVal).toFixed(2)}`;
    });

  return [...rightPts, ...leftPts].join(' ');
}

export const BeeswarmChart = React.forwardRef<SVGSVGElement, BeeswarmChartProps>(
  function BeeswarmChart(
    { data, options: partialOpts, style: partialStyle, onSampleClick, className },
    ref
  ) {
    const opts = { ...DEFAULT_BEESWARM_OPTIONS, ...partialOpts };

    return (
      <ChartFrame ref={ref} chartType="beeswarm" style={partialStyle} className={className}>
        {({ style, theme, widthPt, heightPt }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (!data || data.genes.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="Select a gene to view expression beeswarm"
                fontFamily={fontFamily}
              />
            );
          }

          let geneList: SingleGeneExpression[] = data.genes;
          if (opts.genes.length > 0) {
            const wanted = new Set(opts.genes.map((g) => g.trim().toUpperCase()));
            const matched = data.genes.filter(
              (g) =>
                wanted.has(g.symbol.toUpperCase()) ||
                wanted.has(g.gene_id.toUpperCase())
            );
            if (matched.length > 0) geneList = matched;
          }
          geneList = geneList.slice(0, 6);

          const nFacets = geneList.length;
          const topPad = style.custom_title || style.show_panel_label ? 24 : 16;
          const bottomPad = 26;
          const leftPad = 38;
          const rightPad = 10;
          const facetGap = nFacets > 1 ? 16 : 0;
          const facetW = Math.max(
            42,
            (widthPt - leftPad - rightPad - facetGap * (nFacets - 1)) / nFacets
          );
          const facetH = Math.max(50, heightPt - topPad - bottomPad);

          const unitLabel = formatUnitLabel(data.unit || opts.unit);

          return (
            <g>
              {geneList.map((gene, fIdx) => {
                const plot: PlotBox = {
                  x: leftPad + fIdx * (facetW + facetGap),
                  y: topPad,
                  width: facetW,
                  height: facetH,
                };

                const groups =
                  gene.group_summaries.length > 0
                    ? gene.group_summaries.map((g) => g.condition)
                    : Array.from(new Set(gene.samples.map((s) => s.condition)));

                const allVals = gene.samples.map((s) => s.value).filter(Number.isFinite);
                if (allVals.length === 0) {
                  return null;
                }

                // Account for error bars & significance brackets in Y headroom
                let maxUpper = Math.max(...allVals);
                let minVal = Math.min(...allVals);
                for (const gs of gene.group_summaries) {
                  const err = opts.error_bar === 'sd' ? gs.sd : opts.error_bar === 'sem' ? gs.sem : 0;
                  maxUpper = Math.max(maxUpper, gs.mean + err);
                  minVal = Math.min(minVal, gs.mean - err);
                }

                const bracketCount = opts.show_pvalue_brackets
                  ? Math.min(3, gene.pairwise_stats.length)
                  : 0;
                const valSpan = Math.max(1e-3, maxUpper - minVal);
                const headroom = valSpan * (0.14 + bracketCount * 0.14);
                const includeZero =
                  data.unit === 'normalized_counts' ||
                  data.unit === 'tpm' ||
                  opts.backdrop === 'bar';
                const yTicks = computeNiceTicks(
                  includeZero ? Math.min(0, minVal) : minVal - valSpan * 0.08,
                  maxUpper + headroom,
                  4,
                  includeZero
                );

                const mapY = (v: number) =>
                  linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

                const slotW = plot.width / Math.max(1, groups.length);
                const groupCenters = groups.map((_, i) => plot.x + (i + 0.5) * slotW);

                const zeroY = mapY(Math.max(yTicks.min, 0));

                return (
                  <g key={`facet-${gene.gene_id}`}>
                    {/* Facet Gene Title (Italicized) */}
                    <text
                      x={plot.x + plot.width / 2}
                      y={plot.y - 5}
                      textAnchor="middle"
                      fontSize={7.6}
                      fontWeight={700}
                      fontStyle="italic"
                      fill="#111111"
                      fontFamily={fontFamily}
                    >
                      {gene.symbol || gene.gene_id}
                    </text>

                    <AxisLayer
                      plot={plot}
                      yDomain={[yTicks.min, yTicks.max]}
                      yTicks={yTicks.ticks}
                      xTicks={groups.map((_, i) => i)}
                      xTickLabels={groups}
                      xPositions={groupCenters}
                      yTitle={fIdx === 0 ? unitLabel : undefined}
                      theme={theme}
                      style={style}
                      yLabelOffsetPt={26}
                    />

                    {groups.map((grp, gIdx) => {
                      const cx = groupCenters[gIdx];
                      const color = getCategoricalColor(style.palette, gIdx);
                      const grpSamples = gene.samples.filter((s) => s.condition === grp);
                      const vals = grpSamples.map((s) => s.value);
                      const summary = gene.group_summaries.find((s) => s.condition === grp);
                      const mean =
                        summary?.mean ??
                        (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0);
                      const errVal =
                        opts.error_bar === 'sd'
                          ? summary?.sd ?? 0
                          : opts.error_bar === 'sem'
                            ? summary?.sem ?? 0
                            : 0;

                      const offsets = computeBeeswarmOffsets(
                        vals,
                        slotW * 0.58,
                        opts.point_radius_pt * 2
                      );

                      const violinPts =
                        opts.backdrop === 'violin'
                          ? buildViolinPolygonPoints(vals, cx, slotW * 0.36, mapY)
                          : '';

                      const barW = slotW * 0.48;
                      const meanY = mapY(mean);

                      return (
                        <g key={`grp-${grp}`}>
                          {/* Backdrop: Bar or Violin */}
                          {opts.backdrop === 'bar' && (
                            <rect
                              x={cx - barW / 2}
                              y={Math.min(meanY, zeroY)}
                              width={barW}
                              height={Math.max(0.5, Math.abs(zeroY - meanY))}
                              fill={color}
                              fillOpacity={0.22}
                              stroke={color}
                              strokeWidth={0.55}
                            />
                          )}
                          {opts.backdrop === 'violin' && violinPts && (
                            <polygon
                              points={violinPts}
                              fill={color}
                              fillOpacity={0.2}
                              stroke={color}
                              strokeWidth={0.55}
                            />
                          )}

                          {/* Beeswarm Points */}
                          {grpSamples.map((s, sIdx) => (
                            <circle
                              key={`pt-${s.sample_id}`}
                              cx={cx + (offsets[sIdx] ?? 0)}
                              cy={mapY(s.value)}
                              r={opts.point_radius_pt}
                              fill={color}
                              stroke="#FFFFFF"
                              strokeWidth={0.5}
                              style={onSampleClick ? { cursor: 'pointer' } : undefined}
                              onClick={
                                onSampleClick ? () => onSampleClick(s.sample_id) : undefined
                              }
                            />
                          ))}

                          {/* Mean crossbar + Error bar */}
                          {opts.error_bar !== 'none' && (
                            <g>
                              <line
                                x1={cx - slotW * 0.16}
                                y1={meanY}
                                x2={cx + slotW * 0.16}
                                y2={meanY}
                                stroke="#111111"
                                strokeWidth={0.9}
                              />
                              {errVal > 0 && (
                                <>
                                  <line
                                    x1={cx}
                                    y1={mapY(mean + errVal)}
                                    x2={cx}
                                    y2={mapY(mean - errVal)}
                                    stroke="#111111"
                                    strokeWidth={0.75}
                                  />
                                  <line
                                    x1={cx - 3}
                                    y1={mapY(mean + errVal)}
                                    x2={cx + 3}
                                    y2={mapY(mean + errVal)}
                                    stroke="#111111"
                                    strokeWidth={0.75}
                                  />
                                  <line
                                    x1={cx - 3}
                                    y1={mapY(mean - errVal)}
                                    x2={cx + 3}
                                    y2={mapY(mean - errVal)}
                                    stroke="#111111"
                                    strokeWidth={0.75}
                                  />
                                </>
                              )}
                            </g>
                          )}
                        </g>
                      );
                    })}

                    {/* Exact DESeq2 padj significance brackets */}
                    {opts.show_pvalue_brackets &&
                      gene.pairwise_stats.slice(0, 3).map((stat, bIdx) => {
                        const i1 = groups.indexOf(stat.group1);
                        const i2 = groups.indexOf(stat.group2);
                        if (i1 < 0 || i2 < 0 || i1 === i2) return null;
                        const x1 = groupCenters[Math.min(i1, i2)];
                        const x2 = groupCenters[Math.max(i1, i2)];
                        const bracketY =
                          mapY(maxUpper) - 7 - bIdx * 11;
                        const labelText =
                          stat.label ||
                          (stat.padj !== null && stat.padj !== undefined
                            ? `padj = ${stat.padj < 0.001 ? stat.padj.toExponential(1) : stat.padj.toFixed(3)}`
                            : 'NS');
                        return (
                          <g key={`brk-${bIdx}`}>
                            <polyline
                              points={`${x1},${bracketY + 3} ${x1},${bracketY} ${x2},${bracketY} ${x2},${bracketY + 3}`}
                              fill="none"
                              stroke="#111111"
                              strokeWidth={0.6}
                            />
                            <text
                              x={(x1 + x2) / 2}
                              y={bracketY - 1.8}
                              textAnchor="middle"
                              fontSize={5.4}
                              fill="#111111"
                              fontFamily={fontFamily}
                            >
                              {labelText}
                            </text>
                          </g>
                        );
                      })}
                  </g>
                );
              })}
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
