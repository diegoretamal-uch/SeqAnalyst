import React, { useId, useMemo } from 'react';
import {
  ChartStyleConfig,
  ColormapId,
  CoexpressionResult,
  ModuleTraitCorrelationRow,
} from '@shared/types';
import { ChartFrame, EmptyChartState } from './ChartFrame';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getColormapGradientStops, sampleColormap } from './palettes';
import { resolveStyleConfig } from './theme';

export interface CoexpressionHeatmapChartProps {
  data: CoexpressionResult | null;
  onCellClick?: (row: ModuleTraitCorrelationRow) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

function formatCompactP(p: number): string {
  if (!Number.isFinite(p)) return 'NA';
  if (p < 0.001) return p.toExponential(0);
  if (p < 0.01) return p.toFixed(3);
  return p.toFixed(2);
}

function formatModuleLabel(mod: { module_name: string; n_genes: number }): string {
  const name = (mod.module_name || '').trim();
  if (name.includes('(') || /\bgenes?\b/i.test(name)) {
    return name;
  }
  return `${name} (${mod.n_genes})`;
}

export const CoexpressionHeatmapChart = React.forwardRef<
  SVGSVGElement,
  CoexpressionHeatmapChartProps
>(function CoexpressionHeatmapChart({ data, onCellClick, style: partialStyle, className }, ref) {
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
      chartType="coexpression_trait"
      style={effectiveStyle}
      className={className}
      extraDefs={
        <linearGradient id={`wgcna-cbar-${gradId}`} x1="0%" y1="100%" x2="0%" y2="0%">
          {gradientStops.map((s) => (
            <stop key={s.offset} offset={s.offset} stopColor={s.color} />
          ))}
        </linearGradient>
      }
    >
      {({ style, widthPt, heightPt }) => {
        const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
        if (!data || data.modules.length === 0 || data.traits.length === 0) {
          return (
            <EmptyChartState
              widthPt={widthPt}
              heightPt={heightPt}
              message="No co-expression module-trait correlations available"
              fontFamily={fontFamily}
            />
          );
        }

        const modules = data.modules;
        const traits = data.traits;
        const cellMap = new Map<string, ModuleTraitCorrelationRow>();
        for (const r of data.module_trait_rows) {
          cellMap.set(`${r.module_id}::${r.trait}`, r);
          cellMap.set(`${r.module_name}::${r.trait}`, r);
        }

        const maxModChars = Math.max(
          8,
          ...modules.map((m) => formatModuleLabel(m).length)
        );
        const topPad = style.custom_title || style.show_panel_label ? 22 : 12;
        const leftPad = Math.min(widthPt * 0.38, Math.max(62, maxModChars * 3.9 + 18));
        const rightPad = style.legend_position !== 'none' ? 46 : 12;
        const bottomPad = 34;

        const gridX = leftPad;
        const gridY = topPad;
        const gridW = Math.max(50, widthPt - gridX - rightPad);
        const gridH = Math.max(50, heightPt - gridY - bottomPad);

        const cellW = gridW / Math.max(1, traits.length);
        const cellH = gridH / Math.max(1, modules.length);
        const rowFont = Math.min(6.4, Math.max(4.4, cellH * 0.48));
        const colFont = Math.min(6.4, Math.max(4.4, cellW * 0.25));
        const valFont = Math.min(5.6, Math.max(3.8, Math.min(cellW * 0.19, cellH * 0.32)));

        const cbarX = gridX + gridW + 8;
        const cbarY = gridY + 8;
        const cbarH = Math.min(54, gridH * 0.65);

        return (
          <g>
            {modules.map((mod, rIdx) => {
              const ry = gridY + rIdx * cellH;
              const modLabel = formatModuleLabel(mod);

              return (
                <g key={mod.module_id}>
                  {/* Module color swatch */}
                  <rect
                    x={gridX - 9}
                    y={ry + 1}
                    width={6}
                    height={Math.max(2, cellH - 2)}
                    fill={mod.color_hex || '#6B7280'}
                    stroke="#111111"
                    strokeWidth={0.35}
                  />
                  <text
                    x={gridX - 12}
                    y={ry + cellH * 0.5 + rowFont * 0.34}
                    textAnchor="end"
                    fontSize={rowFont}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {modLabel}
                  </text>

                  {traits.map((trait, cIdx) => {
                    const row =
                      cellMap.get(`${mod.module_id}::${trait}`) ??
                      cellMap.get(`${mod.module_name}::${trait}`);
                    const corr = row?.correlation ?? 0;
                    const pval = row?.pvalue ?? 1;
                    const t = Math.max(0, Math.min(1, (corr + 1) / 2));
                    const fill = sampleColormap(colormapId, t);
                    const textColor = Math.abs(corr) > 0.58 ? '#FFFFFF' : '#111111';
                    const cx = gridX + cIdx * cellW;

                    return (
                      <g
                        key={`${mod.module_id}-${trait}`}
                        style={onCellClick && row ? { cursor: 'pointer' } : undefined}
                        onClick={onCellClick && row ? () => onCellClick(row) : undefined}
                      >
                        <title>
                          {`${mod.module_name} vs ${trait}\nr = ${corr.toFixed(3)}, p = ${pval.toExponential(2)}\nHub genes: ${mod.hub_genes.slice(0, 6).join(', ')}`}
                        </title>
                        <rect
                          x={cx}
                          y={ry}
                          width={cellW}
                          height={cellH}
                          fill={fill}
                          stroke="#FFFFFF"
                          strokeWidth={0.5}
                        />
                        {cellW >= 18 && cellH >= 11 && (
                          <>
                            <text
                              x={cx + cellW / 2}
                              y={ry + cellH * 0.44}
                              textAnchor="middle"
                              fontSize={valFont}
                              fontWeight={700}
                              fill={textColor}
                              fontFamily={fontFamily}
                            >
                              {corr.toFixed(2)}
                            </text>
                            <text
                              x={cx + cellW / 2}
                              y={ry + cellH * 0.78}
                              textAnchor="middle"
                              fontSize={Math.max(3.6, valFont - 0.6)}
                              fill={textColor}
                              fontFamily={fontFamily}
                            >
                              {`(${formatCompactP(pval)})`}
                            </text>
                          </>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}

            <rect x={gridX} y={gridY} width={gridW} height={gridH} fill="none" stroke="#111111" strokeWidth={0.55} />

            {/* Trait labels */}
            {traits.map((trait, cIdx) => {
              const lx = gridX + (cIdx + 0.5) * cellW;
              const ly = gridY + gridH + 4;
              return (
                <text
                  key={`tr-${trait}`}
                  x={lx}
                  y={ly}
                  textAnchor="end"
                  fontSize={colFont}
                  fill="#111111"
                  fontFamily={fontFamily}
                  transform={`rotate(-32, ${lx}, ${ly})`}
                >
                  {trait}
                </text>
              );
            })}

            {style.legend_position !== 'none' && (
              <g>
                <text x={cbarX} y={cbarY - 4} fontSize={5.4} fontWeight={700} fill="#111111" fontFamily={fontFamily}>
                  Pearson r
                </text>
                <rect x={cbarX} y={cbarY} width={6.5} height={cbarH} fill={`url(#wgcna-cbar-${gradId})`} stroke="#111111" strokeWidth={0.4} />
                <text x={cbarX + 9} y={cbarY + 3.5} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                  +1.0
                </text>
                <text x={cbarX + 9} y={cbarY + cbarH / 2 + 1.5} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                  0.0
                </text>
                <text x={cbarX + 9} y={cbarY + cbarH} fontSize={5.0} fill="#111111" fontFamily={fontFamily}>
                  -1.0
                </text>
              </g>
            )}
          </g>
        );
      }}
    </ChartFrame>
  );
});
