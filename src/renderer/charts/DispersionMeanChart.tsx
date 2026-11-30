import React from 'react';
import {
  ChartStyleConfig,
  DeseqDiagnosticsResult,
  DispersionMeanPoint,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor, PALETTES } from './palettes';

export interface DispersionMeanChartProps {
  data: DeseqDiagnosticsResult | DispersionMeanPoint[] | null;
  style?: Partial<ChartStyleConfig>;
  onGeneClick?: (pt: DispersionMeanPoint) => void;
  className?: string;
}

export const DispersionMeanChart = React.forwardRef<SVGSVGElement, DispersionMeanChartProps>(
  function DispersionMeanChart({ data, style: partialStyle, onGeneClick, className }, ref) {
    return (
      <ChartFrame
        ref={ref}
        chartType="dispersion_mean"
        style={partialStyle}
        className={className}
      >
        {({ style, theme, widthPt, heightPt, clipId }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          const rawPoints: DispersionMeanPoint[] = Array.isArray(data)
            ? data
            : data?.dispersion_points ?? [];

          const pts = rawPoints.filter(
            (p) =>
              Number.isFinite(p.baseMean) &&
              p.baseMean > 0 &&
              Number.isFinite(p.dispersion_raw) &&
              p.dispersion_raw > 0 &&
              Number.isFinite(p.dispersion_fitted) &&
              p.dispersion_fitted > 0 &&
              Number.isFinite(p.dispersion_map) &&
              p.dispersion_map > 0
          );

          if (pts.length === 0) {
            return (
              <EmptyChartState
                widthPt={widthPt}
                heightPt={heightPt}
                message="No dispersion-mean diagnostic points available"
                fontFamily={fontFamily}
              />
            );
          }

          const pal = PALETTES[style.palette] ?? PALETTES.npg;
          const colorRaw = '#6B7280';
          const colorMap = getCategoricalColor(style.palette, 1);
          const colorFit = pal.up;

          const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
          const bottomPad = 28;
          const leftPad = 38;
          const rightPad = style.legend_position !== 'none' ? 56 : 12;

          const plot: PlotBox = {
            x: leftPad,
            y: topPad,
            width: Math.max(60, widthPt - leftPad - rightPad),
            height: Math.max(55, heightPt - topPad - bottomPad),
          };

          const transformed = pts
            .map((p) => ({
              p,
              lx: Math.log10(p.baseMean),
              lyRaw: Math.log10(p.dispersion_raw),
              lyFit: Math.log10(p.dispersion_fitted),
              lyMap: Math.log10(p.dispersion_map),
            }))
            .sort((a, b) => a.lx - b.lx);

          const minX = transformed[0].lx;
          const maxX = transformed[transformed.length - 1].lx;
          let minY = Infinity;
          let maxY = -Infinity;
          for (const t of transformed) {
            minY = Math.min(minY, t.lyRaw, t.lyFit, t.lyMap);
            maxY = Math.max(maxY, t.lyRaw, t.lyFit, t.lyMap);
          }

          const xTicks = computeNiceTicks(minX - 0.15, maxX + 0.15, 5);
          const yTicks = computeNiceTicks(minY - 0.2, maxY + 0.2, 5);

          const mapX = (v: number) =>
            linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);
          const mapY = (v: number) =>
            linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

          // Sample points down gently if huge while keeping curve dense
          const stride = transformed.length > 2000 ? Math.ceil(transformed.length / 2000) : 1;
          const sampled = transformed.filter((_, i) => i % stride === 0);
          const fittedPath = transformed
            .filter((_, i) => i % Math.max(1, Math.floor(transformed.length / 250)) === 0 || i === transformed.length - 1)
            .map((t) => `${mapX(t.lx).toFixed(2)},${mapY(t.lyFit).toFixed(2)}`)
            .join(' ');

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
                xTitle="log₁₀(Mean of Normalized Counts)"
                yTitle="log₁₀(Dispersion)"
                theme={theme}
                style={style}
              />

              <g clipPath={`url(#${clipId})`}>
                {/* Gene-wise raw dispersions */}
                {sampled.map((t) => (
                  <circle
                    key={`raw-${t.p.gene_id}`}
                    cx={mapX(t.lx)}
                    cy={mapY(t.lyRaw)}
                    r={1.1}
                    fill={colorRaw}
                    fillOpacity={0.45}
                  />
                ))}

                {/* MAP / shrunk dispersions */}
                {sampled.map((t) => (
                  <circle
                    key={`map-${t.p.gene_id}`}
                    cx={mapX(t.lx)}
                    cy={mapY(t.lyMap)}
                    r={1.35}
                    fill={colorMap}
                    fillOpacity={0.78}
                    style={onGeneClick ? { cursor: 'pointer' } : undefined}
                    onClick={onGeneClick ? () => onGeneClick(t.p) : undefined}
                  >
                    <title>
                      {`${t.p.symbol || t.p.gene_id}\nbaseMean=${t.p.baseMean.toFixed(1)}\nraw=${t.p.dispersion_raw.toFixed(4)}, MAP=${t.p.dispersion_map.toFixed(4)}, fit=${t.p.dispersion_fitted.toFixed(4)}`}
                    </title>
                  </circle>
                ))}

                {/* Fitted trend line */}
                {fittedPath && (
                  <polyline
                    points={fittedPath}
                    fill="none"
                    stroke={colorFit}
                    strokeWidth={1.35}
                  />
                )}
              </g>

              {/* Legend */}
              {style.legend_position !== 'none' && (
                <g>
                  {[
                    { label: 'Gene-wise', color: colorRaw, line: false },
                    { label: 'Final (MAP)', color: colorMap, line: false },
                    { label: 'Fitted', color: colorFit, line: true },
                  ].map((item, idx) => {
                    const lx = plot.x + plot.width + 6;
                    const ly = plot.y + 8 + idx * 10;
                    return (
                      <g key={item.label}>
                        {item.line ? (
                          <line
                            x1={lx}
                            y1={ly}
                            x2={lx + 6}
                            y2={ly}
                            stroke={item.color}
                            strokeWidth={1.4}
                          />
                        ) : (
                          <circle cx={lx + 3} cy={ly} r={2.0} fill={item.color} />
                        )}
                        <text
                          x={lx + 8}
                          y={ly + 2}
                          fontSize={5.5}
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
  }
);
