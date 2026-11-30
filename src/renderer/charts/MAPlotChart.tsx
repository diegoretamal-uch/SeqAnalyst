import React, { useEffect, useMemo, useRef } from 'react';
import {
  ChartStyleConfig,
  DeseqGeneRow,
  DeseqResult,
  MaChartOptions,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox, useIsCompositeSvgSlot } from './ChartFrame';
import { computeNiceTicks, linearMap } from './axes';
import { CollisionObstacleCircle, resolveLabelCollisions } from './collision';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { PALETTES, simulateColorblindHex } from './palettes';
import { resolveChartDimensionsPt, resolveStyleConfig } from './theme';

export interface MAPlotChartProps {
  data: DeseqResult | null;
  options?: Partial<MaChartOptions>;
  style?: Partial<ChartStyleConfig>;
  onGeneClick?: (gene: DeseqGeneRow) => void;
  className?: string;
}

const DEFAULT_MA_OPTIONS: MaChartOptions = {
  use_shrunk_lfc: true,
  padj_cutoff: 0.05,
  lfc_cutoff: 1.0,
  top_n_labels: 14,
  show_labels: true,
  custom_labels: [],
};

export const MAPlotChart = React.forwardRef<SVGSVGElement, MAPlotChartProps>(function MAPlotChart(
  { data, options: partialOpts, style: partialStyle, onGeneClick, className },
  ref
) {
  const opts = { ...DEFAULT_MA_OPTIONS, ...partialOpts };
  const style = resolveStyleConfig(partialStyle);
  const { widthPt, heightPt } = resolveChartDimensionsPt(style);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isCompositeSlot = useIsCompositeSvgSlot();

  const topPad = style.custom_title || style.show_panel_label ? 18 : 10;
  const bottomPad = 28;
  const leftPad = 36;
  const rightPad = style.legend_position === 'right' ? 54 : 12;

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
    const upRows: Array<{ row: DeseqGeneRow; x: number; y: number }> = [];
    const downRows: Array<{ row: DeseqGeneRow; x: number; y: number }> = [];
    const nsRows: Array<{ row: DeseqGeneRow; x: number; y: number }> = [];

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const row of data.rows) {
      if (!Number.isFinite(row.baseMean) || row.baseMean <= 0) continue;
      const lfc =
        opts.use_shrunk_lfc && row.log2FoldChange_shrunk !== null && row.log2FoldChange_shrunk !== undefined
          ? row.log2FoldChange_shrunk
          : row.log2FoldChange;
      if (!Number.isFinite(lfc)) continue;

      const xVal = Math.log10(Math.max(1e-2, row.baseMean));
      minX = Math.min(minX, xVal);
      maxX = Math.max(maxX, xVal);
      minY = Math.min(minY, lfc);
      maxY = Math.max(maxY, lfc);

      const isSig = Number.isFinite(row.padj) && row.padj <= opts.padj_cutoff;
      if (isSig && lfc >= opts.lfc_cutoff) {
        upRows.push({ row, x: xVal, y: lfc });
      } else if (isSig && lfc <= -opts.lfc_cutoff) {
        downRows.push({ row, x: xVal, y: lfc });
      } else {
        nsRows.push({ row, x: xVal, y: lfc });
      }
    }

    if (!Number.isFinite(minX)) return null;

    const xTicks = computeNiceTicks(minX - 0.15, maxX + 0.15, 5);
    const absMaxY = Math.max(2, opts.lfc_cutoff * 1.5, Math.abs(minY), Math.abs(maxY));
    const yTicks = computeNiceTicks(-absMaxY * 1.08, absMaxY * 1.08, 5, true);

    return { pal, upRows, downRows, nsRows, xTicks, yTicks };
  }, [data, opts.use_shrunk_lfc, opts.padj_cutoff, opts.lfc_cutoff, style.palette]);

  // Paint >15k NS background points onto high-DPI Canvas layer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !prepared) return;

    const scaleFactor = 3; // Crisp sub-pixel resolution for preview & SVG embedding
    const pxW = Math.max(1, Math.round(plot.width * scaleFactor));
    const pxH = Math.max(1, Math.round(plot.height * scaleFactor));
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, pxW, pxH);

    const nsColor = simulateColorblindHex(prepared.pal.ns, style.colorblind_mode);
    ctx.fillStyle = nsColor;
    ctx.globalAlpha = prepared.nsRows.length > 10000 ? 0.55 : 0.72;

    const rPx = (prepared.nsRows.length > 12000 ? 0.85 : 1.15) * scaleFactor;
    const xMin = prepared.xTicks.min;
    const xMax = prepared.xTicks.max;
    const yMin = prepared.yTicks.min;
    const yMax = prepared.yTicks.max;
    const xSpan = Math.max(1e-9, xMax - xMin);
    const ySpan = Math.max(1e-9, yMax - yMin);

    for (let i = 0; i < prepared.nsRows.length; i++) {
      const pt = prepared.nsRows[i];
      const cx = ((pt.x - xMin) / xSpan) * pxW;
      const cy = pxH - ((pt.y - yMin) / ySpan) * pxH;
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [prepared, plot, style.colorblind_mode]);

  const canvasOverlay =
    prepared && !isCompositeSlot ? (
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
      chartType="ma"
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

        const { pal, upRows, downRows, nsRows, xTicks, yTicks } = prepared;
        const mapX = (v: number) => linearMap(v, xTicks.min, xTicks.max, plot.x, plot.x + plot.width);
        const mapY = (v: number) => linearMap(v, yTicks.min, yTicks.max, plot.y + plot.height, plot.y);

        // Select top genes + custom genes for non-overlapping labels
        const labelCandidates: Array<{ row: DeseqGeneRow; x: number; y: number; score: number }> = [];
        const customSet = new Set(opts.custom_labels.map((s) => s.trim().toUpperCase()).filter(Boolean));

        if (opts.show_labels) {
          if (customSet.size > 0) {
            for (const item of [...upRows, ...downRows]) {
              if (
                customSet.has(item.row.symbol.toUpperCase()) ||
                customSet.has(item.row.gene_id.toUpperCase())
              ) {
                labelCandidates.push({ ...item, score: Math.abs(item.row.pi_score) });
              }
            }
          }
          const ranked = [...upRows, ...downRows]
            .sort((a, b) => Math.abs(b.row.pi_score) - Math.abs(a.row.pi_score))
            .slice(0, Math.max(0, opts.top_n_labels));
          const seen = new Set(labelCandidates.map((c) => c.row.gene_id));
          for (const item of ranked) {
            if (!seen.has(item.row.gene_id)) {
              labelCandidates.push({ ...item, score: Math.abs(item.row.pi_score) });
            }
          }
        }

        const labelInputs = labelCandidates.map((c) => ({
          id: c.row.gene_id,
          text: c.row.symbol || c.row.gene_id,
          anchorX: mapX(c.x),
          anchorY: mapY(c.y),
          fontSizePt: 6.2,
          italic: true,
          priority: c.score,
        }));

        const maObstacles: CollisionObstacleCircle[] = [];
        if (opts.show_labels && labelInputs.length > 0) {
          for (const item of [...upRows, ...downRows]) {
            maObstacles.push({
              x: mapX(item.x),
              y: mapY(item.y),
              r: 1.85,
            });
          }
          for (const ns of nsRows) {
            const nx = mapX(ns.x);
            const ny = mapY(ns.y);
            if (
              labelInputs.some(
                (lbl) => Math.abs(nx - lbl.anchorX) < 55 && Math.abs(ny - lbl.anchorY) < 55
              )
            ) {
              maObstacles.push({ x: nx, y: ny, r: 1.15 });
            }
          }
        }

        const labels = opts.show_labels
          ? resolveLabelCollisions(
              labelInputs,
              {
                xMin: plot.x + 2,
                xMax: plot.x + plot.width - 2,
                yMin: plot.y + 2,
                yMax: plot.y + plot.height - 2,
              },
              {
                pointRadiusPt: 2.0,
                paddingPt: 1.3,
                obstacles: maObstacles,
                obstaclePaddingPt: 1.0,
                maxIterations: 260,
              }
            )
          : [];

        const yTitle = opts.use_shrunk_lfc
          ? 'log₂ fold change (shrunk)'
          : 'log₂ fold change (raw)';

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
              xTitle="log₁₀(baseMean)"
              yTitle={yTitle}
              theme={theme}
              style={resolvedStyle}
            />

            <g clipPath={`url(#${clipId})`}>
              {/* y = 0 & +-LFC guides */}
              <line
                x1={plot.x}
                y1={mapY(0)}
                x2={plot.x + plot.width}
                y2={mapY(0)}
                stroke={pal.zeroLine}
                strokeWidth={0.7}
              />
              {opts.lfc_cutoff > 0 && (
                <>
                  <line
                    x1={plot.x}
                    y1={mapY(opts.lfc_cutoff)}
                    x2={plot.x + plot.width}
                    y2={mapY(opts.lfc_cutoff)}
                    stroke="#6B7280"
                    strokeWidth={0.55}
                    strokeDasharray="3,2"
                  />
                  <line
                    x1={plot.x}
                    y1={mapY(-opts.lfc_cutoff)}
                    x2={plot.x + plot.width}
                    y2={mapY(-opts.lfc_cutoff)}
                    stroke="#6B7280"
                    strokeWidth={0.55}
                    strokeDasharray="3,2"
                  />
                </>
              )}

              {/* NS points fallback inside composite SVG slots */}
              {isCompositeSlot &&
                nsRows.slice(0, 4000).map(({ row, x, y }) => (
                  <circle
                    key={`ns-${row.gene_id}`}
                    cx={mapX(x)}
                    cy={mapY(y)}
                    r={1.0}
                    fill={pal.ns}
                    fillOpacity={0.55}
                  />
                ))}

              {/* Downregulated with white halo */}
              {downRows.map(({ row, x, y }) => (
                <circle
                  key={`dn-${row.gene_id}`}
                  cx={mapX(x)}
                  cy={mapY(y)}
                  r={1.85}
                  fill={pal.down}
                  stroke="#FFFFFF"
                  strokeWidth={0.45}
                  style={onGeneClick ? { cursor: 'pointer' } : undefined}
                  onClick={onGeneClick ? () => onGeneClick(row) : undefined}
                />
              ))}

              {/* Upregulated with white halo */}
              {upRows.map(({ row, x, y }) => (
                <circle
                  key={`up-${row.gene_id}`}
                  cx={mapX(x)}
                  cy={mapY(y)}
                  r={1.85}
                  fill={pal.up}
                  stroke="#FFFFFF"
                  strokeWidth={0.45}
                  style={onGeneClick ? { cursor: 'pointer' } : undefined}
                  onClick={onGeneClick ? () => onGeneClick(row) : undefined}
                />
              ))}

              {/* Leader lines & italicized gene symbols */}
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

            {/* Right legend */}
            {resolvedStyle.legend_position !== 'none' && (
              <g>
                {[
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
                })}
              </g>
            )}
          </g>
        );
      }}
    </ChartFrame>
  );
});
