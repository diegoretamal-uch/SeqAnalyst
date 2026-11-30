import React from 'react';
import {
  ChartStyleConfig,
  SalmonMappingChartOptions,
  SalmonSampleMappingStat,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor } from './palettes';

export interface SalmonMappingChartProps {
  data: SalmonSampleMappingStat[] | null;
  options?: Partial<SalmonMappingChartOptions>;
  style?: Partial<ChartStyleConfig>;
  onSampleClick?: (row: SalmonSampleMappingStat) => void;
  className?: string;
}

const DEFAULT_OPTIONS: SalmonMappingChartOptions = {
  warning_threshold_pct: 70,
  low_threshold_pct: 50,
  show_read_counts: true,
  sort_by: 'sample',
};

function formatCompactReads(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}k`;
  return String(Math.round(n));
}

export const SalmonMappingChart = React.forwardRef<
  SVGSVGElement,
  SalmonMappingChartProps
>(function SalmonMappingChart(
  { data, options: partialOpts, style: partialStyle, onSampleClick, className },
  ref
) {
  const opts: SalmonMappingChartOptions = { ...DEFAULT_OPTIONS, ...partialOpts };

  return (
    <ChartFrame
      ref={ref}
      chartType="salmon_mapping_qc"
      style={partialStyle}
      className={className}
    >
      {({ style, theme, widthPt, heightPt }) => {
        const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
        if (!data || data.length === 0) {
          return (
            <EmptyChartState
              widthPt={widthPt}
              heightPt={heightPt}
              message="No Salmon mapping QC statistics available"
              fontFamily={fontFamily}
            />
          );
        }

        const safePct = (v: number): number => (Number.isFinite(v) ? v : 0);

        const rows = [...data].sort((a, b) => {
          if (opts.sort_by === 'percent_mapped') {
            const pctA = safePct(a.percent_mapped);
            const pctB = safePct(b.percent_mapped);
            if (pctA !== pctB) {
              return pctA - pctB;
            }
          }
          return a.sample_id.localeCompare(b.sample_id);
        });

        const topPad = style.custom_title || style.show_panel_label ? 22 : 14;
        const bottomPad = 38;
        const leftPad = 36;
        const rightPad = style.legend_position !== 'none' ? 78 : 12;

        const plot: PlotBox = {
          x: leftPad,
          y: topPad,
          width: Math.max(60, widthPt - leftPad - rightPad),
          height: Math.max(55, heightPt - topPad - bottomPad),
        };

        const yTicks = computeNiceTicks(0, 100, 5, true);
        const mapY = (v: number) =>
          linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);
        const yZero = mapY(0);

        const n = rows.length;
        const slotW = plot.width / Math.max(1, n);
        const barW = Math.max(4, Math.min(24, slotW * 0.64));
        const sampleLabelFont = Math.min(6.4, Math.max(4.2, slotW * 0.55));

        const passColor = getCategoricalColor(style.palette, 2);
        const warnColor = '#D97706';
        const lowColor = '#DC2626';

        const meanPct =
          rows.reduce((acc, r) => acc + safePct(r.percent_mapped), 0) / rows.length;
        const totalMapped = rows.reduce(
          (acc, r) => acc + (Number.isFinite(r.num_mapped) ? r.num_mapped : 0),
          0
        );
        const totalProcessed = rows.reduce(
          (acc, r) => acc + (Number.isFinite(r.num_processed) ? r.num_processed : 0),
          0
        );

        const warnY = mapY(
          Math.max(yTicks.min, Math.min(yTicks.max, opts.warning_threshold_pct))
        );
        const lowY = mapY(
          Math.max(yTicks.min, Math.min(yTicks.max, opts.low_threshold_pct))
        );

        return (
          <g>
            <AxisLayer
              plot={plot}
              yDomain={[yTicks.min, yTicks.max]}
              yTicks={yTicks.ticks}
              xTicks={rows.map((_, i) => i)}
              xTickLabels={rows.map(() => '')}
              xPositions={rows.map((_, i) => plot.x + (i + 0.5) * slotW)}
              yTitle="Salmon Mapping Rate (%)"
              theme={theme}
              style={style}
            />

            {/* Bars */}
            {rows.map((row, idx) => {
              const pct = safePct(row.percent_mapped);
              const numMappedSafe = Number.isFinite(row.num_mapped)
                ? row.num_mapped
                : 0;
              const numProcessedSafe = Number.isFinite(row.num_processed)
                ? row.num_processed
                : 0;
              const cx = plot.x + (idx + 0.5) * slotW;
              const bx = cx - barW / 2;
              const clampedPct = Math.max(0, Math.min(100, pct));
              const barTop = mapY(clampedPct);
              const barH = Math.max(0.5, yZero - barTop);

              const isLow = pct < opts.low_threshold_pct;
              const isWarn = !isLow && pct < opts.warning_threshold_pct;
              const barFill = isLow
                ? lowColor
                : isWarn
                ? warnColor
                : passColor;

              const statusLabel = isLow
                ? `LOW (<${opts.low_threshold_pct}%)`
                : isWarn
                ? `WARN (<${opts.warning_threshold_pct}%)`
                : 'PASS';

              const tooltipParts = [
                `${row.sample_id}${row.condition ? ` (${row.condition})` : ''}`,
                `Mapped: ${pct.toFixed(1)}% [${statusLabel}]`,
                `Processed: ${numProcessedSafe.toLocaleString()} | Mapped: ${numMappedSafe.toLocaleString()}`,
              ];
              if (row.raw_reads !== null && row.raw_reads !== undefined) {
                tooltipParts.push(
                  `Raw reads: ${row.raw_reads.toLocaleString()}${
                    row.trimmed_reads !== null && row.trimmed_reads !== undefined
                      ? ` | Trimmed: ${row.trimmed_reads.toLocaleString()}`
                      : ''
                  }`
                );
              }
              if (
                row.num_decoy_fragments !== null &&
                row.num_decoy_fragments !== undefined
              ) {
                tooltipParts.push(
                  `Decoy fragments: ${row.num_decoy_fragments.toLocaleString()}`
                );
              }
              if (row.library_type) {
                tooltipParts.push(
                  `LibType: ${row.library_type}${
                    row.salmon_version ? ` | Salmon ${row.salmon_version}` : ''
                  }`
                );
              }

              const readLabel = formatCompactReads(numMappedSafe);
              const pctFont = Math.min(5.6, Math.max(4.0, slotW * 0.34));

              return (
                <g
                  key={`${row.sample_id}-${idx}`}
                  style={onSampleClick ? { cursor: 'pointer' } : undefined}
                  onClick={onSampleClick ? () => onSampleClick(row) : undefined}
                >
                  <title>{tooltipParts.join('\n')}</title>
                  <rect
                    data-sample-bar={row.sample_id}
                    x={bx}
                    y={barTop}
                    width={barW}
                    height={barH}
                    fill={barFill}
                    stroke="#111111"
                    strokeWidth={0.35}
                  />

                  {/* Percentage label above bar */}
                  {slotW >= 15 && (
                    <text
                      x={cx}
                      y={Math.max(plot.y + 6, barTop - 2.4)}
                      textAnchor="middle"
                      fontSize={pctFont}
                      fontWeight={isLow || isWarn ? 700 : 400}
                      fill={isLow ? '#B91C1C' : isWarn ? '#B45309' : '#111111'}
                      stroke="#FFFFFF"
                      strokeWidth={1.4}
                      paintOrder="stroke"
                      fontFamily={fontFamily}
                    >
                      {`${pct.toFixed(1)}%`}
                    </text>
                  )}

                  {/* Read count annotation inside tall bar */}
                  {opts.show_read_counts && slotW >= 20 && barH >= 14 && (
                    <text
                      x={cx}
                      y={barTop + Math.min(10.5, barH * 0.5 + 2)}
                      textAnchor="middle"
                      fontSize={Math.min(5.0, Math.max(3.8, barW * 0.32))}
                      fontWeight={600}
                      fill="#FFFFFF"
                      fontFamily={fontFamily}
                    >
                      {readLabel}
                    </text>
                  )}

                  {/* Rotated sample ID X label */}
                  <text
                    x={cx}
                    y={plot.y + plot.height + 5}
                    textAnchor="end"
                    fontSize={sampleLabelFont}
                    fontWeight={isLow || isWarn ? 700 : 400}
                    fill={isLow || isWarn ? '#B91C1C' : theme.tickLabelColor}
                    fontFamily={fontFamily}
                    transform={`rotate(-40, ${cx}, ${plot.y + plot.height + 5})`}
                  >
                    {row.sample_id}
                  </text>
                </g>
              );
            })}

            {/* 70% Warning Threshold Dashed Line */}
            {opts.warning_threshold_pct >= yTicks.min &&
              opts.warning_threshold_pct <= yTicks.max && (
                <g data-threshold-line="warning">
                  <line
                    x1={plot.x}
                    y1={warnY}
                    x2={plot.x + plot.width}
                    y2={warnY}
                    stroke={warnColor}
                    strokeWidth={0.7}
                    strokeDasharray="3,2"
                  />
                  <text
                    x={plot.x + plot.width - 2}
                    y={warnY - 2}
                    textAnchor="end"
                    fontSize={5.0}
                    fontWeight={700}
                    fill={warnColor}
                    stroke="#FFFFFF"
                    strokeWidth={1.6}
                    paintOrder="stroke"
                    fontFamily={fontFamily}
                  >
                    {`Warn (${opts.warning_threshold_pct}%)`}
                  </text>
                </g>
              )}

            {/* 50% Low QC Threshold Dashed Line */}
            {opts.low_threshold_pct >= yTicks.min &&
              opts.low_threshold_pct <= yTicks.max && (
                <g data-threshold-line="low">
                  <line
                    x1={plot.x}
                    y1={lowY}
                    x2={plot.x + plot.width}
                    y2={lowY}
                    stroke={lowColor}
                    strokeWidth={0.7}
                    strokeDasharray="3,2"
                  />
                  <text
                    x={plot.x + plot.width - 2}
                    y={lowY - 2}
                    textAnchor="end"
                    fontSize={5.0}
                    fontWeight={700}
                    fill={lowColor}
                    stroke="#FFFFFF"
                    strokeWidth={1.6}
                    paintOrder="stroke"
                    fontFamily={fontFamily}
                  >
                    {`Low (${opts.low_threshold_pct}%)`}
                  </text>
                </g>
              )}

            {/* Frameless Right Legend */}
            {style.legend_position !== 'none' && (
              <g>
                {[
                  {
                    label: `Pass (≥${opts.warning_threshold_pct}%)`,
                    color: passColor,
                  },
                  {
                    label: `Warn (${opts.low_threshold_pct}–${opts.warning_threshold_pct}%)`,
                    color: warnColor,
                  },
                  {
                    label: `Low (<${opts.low_threshold_pct}%)`,
                    color: lowColor,
                  },
                ].map((item, idx) => {
                  const lx = plot.x + plot.width + 7;
                  const ly = plot.y + 8 + idx * 10;
                  return (
                    <g key={item.label}>
                      <rect
                        x={lx}
                        y={ly - 4}
                        width={5.5}
                        height={5.5}
                        fill={item.color}
                        stroke="#111111"
                        strokeWidth={0.25}
                      />
                      <text
                        x={lx + 8}
                        y={ly + 1}
                        fontSize={5.3}
                        fill="#111111"
                        fontFamily={fontFamily}
                      >
                        {item.label}
                      </text>
                    </g>
                  );
                })}

                {opts.show_read_counts && (
                  <g>
                    <text
                      x={plot.x + plot.width + 7}
                      y={plot.y + 44}
                      fontSize={5.1}
                      fontWeight={700}
                      fill="#111111"
                      fontFamily={fontFamily}
                    >
                      {`Mean: ${meanPct.toFixed(1)}%`}
                    </text>
                    <text
                      x={plot.x + plot.width + 7}
                      y={plot.y + 53}
                      fontSize={4.8}
                      fill="#4B5563"
                      fontFamily={fontFamily}
                    >
                      {`Mapped: ${formatCompactReads(totalMapped)}`}
                    </text>
                    <text
                      x={plot.x + plot.width + 7}
                      y={plot.y + 61}
                      fontSize={4.8}
                      fill="#4B5563"
                      fontFamily={fontFamily}
                    >
                      {`Reads: ${formatCompactReads(totalProcessed)}`}
                    </text>
                  </g>
                )}
              </g>
            )}
          </g>
        );
      }}
    </ChartFrame>
  );
});
