import React, { useId, useMemo } from 'react';
import {
  ChartStyleConfig,
  ColormapId,
  DegHeatmapResult,
  ExploratoryResult,
  HeatmapChartOptions,
} from '@shared/types';
import { ChartFrame, EmptyChartState } from './ChartFrame';
import {
  buildDendrogramSegments,
  computeDistanceMatrix,
  computeRowZScores,
  hierarchicalCluster,
} from './clustering';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor, getColormapGradientStops, sampleColormap } from './palettes';
import { resolveChartDimensionsPt, resolveStyleConfig } from './theme';

export interface HeatmapChartProps {
  data: DegHeatmapResult | null;
  exploratoryData?: ExploratoryResult | null;
  options?: Partial<HeatmapChartOptions>;
  style?: Partial<ChartStyleConfig>;
  onGeneClick?: (symbol: string, geneId: string) => void;
  onSampleClick?: (sampleId: string) => void;
  className?: string;
}

const DEFAULT_HEATMAP_OPTIONS: HeatmapChartOptions = {
  mode: 'deg',
  top_n: 40,
  rank_by: 'padj',
  distance: 'euclidean',
  linkage: 'average',
  vlim: 2.5,
  show_row_dendrogram: true,
  show_col_dendrogram: true,
  show_gene_names: true,
  show_sample_names: true,
};

export const HeatmapChart = React.forwardRef<SVGSVGElement, HeatmapChartProps>(
  function HeatmapChart(
    {
      data,
      exploratoryData,
      options: partialOpts,
      style: partialStyle,
      onGeneClick,
      onSampleClick,
      className,
    },
    ref
  ) {
    const opts = { ...DEFAULT_HEATMAP_OPTIONS, ...partialOpts };
    const gradId = useId().replace(/:/g, '');

    // Heatmap defaults to RdYlBu_r unless caller explicitly specifies another colormap
    const effectiveStyleInput: Partial<ChartStyleConfig> = {
      ...partialStyle,
      colormap: partialStyle?.colormap ?? 'RdYlBu_r',
    };
    const resolvedStyle = resolveStyleConfig(effectiveStyleInput);
    const { widthPt, heightPt } = resolveChartDimensionsPt(resolvedStyle);

    const prepared = useMemo(() => {
      if (opts.mode === 'sample_distance') {
        const sdm = exploratoryData?.sample_distance_heatmap;
        if (!sdm || sdm.sample_ids.length === 0 || sdm.matrix.length === 0) return null;

        const n = sdm.sample_ids.length;
        const pointMeta = new Map(
          (exploratoryData?.pca_points ?? []).map((p) => [p.sample_id, p])
        );
        const conditions = sdm.sample_ids.map((id) => pointMeta.get(id)?.condition ?? 'Sample');
        const batches = sdm.sample_ids.map((id) => pointMeta.get(id)?.batch ?? null);

        const order =
          sdm.leaf_order.length === n
            ? sdm.leaf_order
            : Array.from({ length: n }, (_, i) => i);
        const linkage = sdm.linkage_matrix ?? [];

        let maxVal = 0;
        for (const row of sdm.matrix) {
          for (const v of row) {
            if (Number.isFinite(v)) maxVal = Math.max(maxVal, v);
          }
        }
        maxVal = Math.max(1e-6, maxVal);

        return {
          mode: 'sample_distance' as const,
          rowIds: sdm.sample_ids,
          rowLabels: sdm.sample_ids,
          sampleIds: sdm.sample_ids,
          conditions,
          batches,
          matrix: sdm.matrix,
          rowOrder: order,
          colOrder: order,
          rowLinkage: linkage,
          colLinkage: linkage,
          minVal: 0,
          maxVal,
          colorTitle: 'Distance',
          italicRows: false,
        };
      }

      if (!data || data.gene_ids.length === 0 || data.sample_ids.length === 0) return null;

      const vlim = Math.max(0.5, opts.vlim || data.vlim || 2.5);
      const hasRaw =
        data.raw_norm_matrix &&
        data.raw_norm_matrix.length === data.gene_ids.length &&
        data.raw_norm_matrix[0]?.length === data.sample_ids.length;

      const zMat = hasRaw
        ? computeRowZScores(data.raw_norm_matrix, vlim, 1)
        : data.z_matrix.map((row) =>
            row.map((v) => Math.max(-vlim, Math.min(vlim, Number.isFinite(v) ? v : 0)))
          );

      // Limit rows to top_n if matrix is larger
      const limitRows = Math.min(zMat.length, Math.max(2, opts.top_n));
      const slicedZ = zMat.slice(0, limitRows);
      const slicedIds = data.gene_ids.slice(0, limitRows);
      const slicedSymbols = data.symbols.slice(0, limitRows);

      let rowOrder: number[];
      let colOrder: number[];
      let rowLinkage: number[][];
      let colLinkage: number[][];

      const useBackendOrders =
        limitRows === data.gene_ids.length &&
        data.row_order.length === limitRows &&
        data.col_order.length === data.sample_ids.length &&
        opts.distance === 'euclidean' &&
        opts.linkage === 'average';

      if (useBackendOrders) {
        rowOrder = data.row_order;
        colOrder = data.col_order;
        rowLinkage = data.row_linkage;
        colLinkage = data.col_linkage;
      } else {
        const rowD = computeDistanceMatrix(slicedZ, opts.distance);
        const rowClust = hierarchicalCluster(rowD, opts.linkage);
        rowOrder = rowClust.leafOrder;
        rowLinkage = rowClust.linkageMatrix;

        // Transpose for column clustering
        const nCols = data.sample_ids.length;
        const colsAsRows = Array.from({ length: nCols }, (_, c) =>
          slicedZ.map((r) => r[c] ?? 0)
        );
        const colD = computeDistanceMatrix(colsAsRows, opts.distance);
        const colClust = hierarchicalCluster(colD, opts.linkage);
        colOrder = colClust.leafOrder;
        colLinkage = colClust.linkageMatrix;
      }

      return {
        mode: 'deg' as const,
        rowIds: slicedIds,
        rowLabels: slicedSymbols,
        sampleIds: data.sample_ids,
        conditions: data.sample_conditions,
        batches: data.sample_batches,
        matrix: slicedZ,
        rowOrder,
        colOrder,
        rowLinkage,
        colLinkage,
        minVal: -vlim,
        maxVal: vlim,
        colorTitle: 'Row Z-score',
        italicRows: true,
      };
    }, [data, exploratoryData, opts.mode, opts.top_n, opts.vlim, opts.distance, opts.linkage]);

    const colormapId: ColormapId = resolvedStyle.colormap;
    const gradientStops = useMemo(() => getColormapGradientStops(colormapId, 11), [colormapId]);

    return (
      <ChartFrame
        ref={ref}
        chartType="heatmap"
        style={effectiveStyleInput}
        className={className}
        extraDefs={
          <linearGradient id={`hm-cbar-${gradId}`} x1="0%" y1="100%" x2="0%" y2="0%">
            {gradientStops.map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </linearGradient>
        }
      >
        {({ style, widthPt: wPt, heightPt: hPt }) => {
          const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
          if (!prepared) {
            return (
              <EmptyChartState
                widthPt={wPt}
                heightPt={hPt}
                message="No heatmap matrix loaded"
                fontFamily={fontFamily}
              />
            );
          }

          const {
            rowIds,
            rowLabels,
            sampleIds,
            conditions,
            batches,
            matrix,
            rowOrder,
            colOrder,
            rowLinkage,
            colLinkage,
            minVal,
            maxVal,
            colorTitle,
            italicRows,
          } = prepared;

          const nRows = rowOrder.length;
          const nCols = colOrder.length;
          const hasBatch = batches.some((b) => b !== null && b !== undefined && b !== '');

          const uniqueConditions = Array.from(new Set(conditions));
          const maxCondChars = uniqueConditions
            .slice(0, 5)
            .reduce((m, c) => Math.max(m, c.length), 0);
          const condLegendFontPt = 5.2;
          const estCondTextW = maxCondChars * condLegendFontPt * 0.6;

          const topMargin = style.custom_title || style.show_panel_label ? 16 : 8;
          const colDendroH = opts.show_col_dendrogram && colLinkage.length > 0 ? 22 : 0;
          const annotBarH = 5;
          const annotGap = 1.5;
          const totalAnnotH = annotBarH + (hasBatch ? annotBarH + annotGap : 0) + 2;

          const rowDendroW = opts.show_row_dendrogram && rowLinkage.length > 0 ? 24 : 0;
          const leftMargin = 8;
          const rightGeneLabelW = opts.show_gene_names ? 42 : 4;
          const legendW =
            style.legend_position !== 'none'
              ? Math.min(wPt * 0.32, Math.max(54, 19 + estCondTextW))
              : 8;
          const bottomSampleH = opts.show_sample_names ? 36 : 8;

          const gridX = leftMargin + rowDendroW;
          const gridY = topMargin + colDendroH + totalAnnotH;
          const gridW = Math.max(40, wPt - gridX - rightGeneLabelW - legendW);
          const gridH = Math.max(40, hPt - gridY - bottomSampleH);

          const cellW = gridW / Math.max(1, nCols);
          const cellH = gridH / Math.max(1, nRows);

          const colDendroSegs = opts.show_col_dendrogram
            ? buildDendrogramSegments(colLinkage, colOrder)
            : [];
          const rowDendroSegs = opts.show_row_dendrogram
            ? buildDendrogramSegments(rowLinkage, rowOrder)
            : [];

          const condColorMap = new Map<string, string>();
          uniqueConditions.forEach((c, idx) =>
            condColorMap.set(c, getCategoricalColor(style.palette, idx))
          );

          const uniqueBatches = Array.from(
            new Set(batches.filter((b): b is string => Boolean(b)))
          );
          const batchColorMap = new Map<string, string>();
          uniqueBatches.forEach((b, idx) =>
            batchColorMap.set(b, getCategoricalColor(style.palette, idx + 4))
          );

          const rowFontPt = Math.min(6.4, Math.max(3.6, cellH * 0.78));
          const colFontPt = Math.min(6.4, Math.max(4.0, cellW * 0.7));

          // Colorbar coordinates
          const cbarX = gridX + gridW + rightGeneLabelW + 6;
          const cbarY = gridY + 10;
          const cbarW = 7;
          const cbarH = Math.min(54, gridH * 0.55);

          return (
            <g>
              {/* Column Dendrogram */}
              {colDendroSegs.map((seg, idx) => (
                <line
                  key={`cd-${idx}`}
                  x1={gridX + seg.x1 * gridW}
                  y1={topMargin + colDendroH * (1 - seg.y1)}
                  x2={gridX + seg.x2 * gridW}
                  y2={topMargin + colDendroH * (1 - seg.y2)}
                  stroke="#374151"
                  strokeWidth={0.5}
                />
              ))}

              {/* Row Dendrogram */}
              {rowDendroSegs.map((seg, idx) => (
                <line
                  key={`rd-${idx}`}
                  x1={leftMargin + rowDendroW * (1 - seg.y1)}
                  y1={gridY + seg.x1 * gridH}
                  x2={leftMargin + rowDendroW * (1 - seg.y2)}
                  y2={gridY + seg.x2 * gridH}
                  stroke="#374151"
                  strokeWidth={0.5}
                />
              ))}

              {/* Top Condition & Batch Annotation Bars */}
              {colOrder.map((origColIdx, cPos) => {
                const cond = conditions[origColIdx] ?? 'Sample';
                const batch = batches[origColIdx];
                const bx = gridX + cPos * cellW;
                const condY = topMargin + colDendroH + 1;
                return (
                  <g key={`ann-${origColIdx}`}>
                    <rect
                      x={bx}
                      y={condY}
                      width={cellW + 0.15}
                      height={annotBarH}
                      fill={condColorMap.get(cond) ?? '#6B7280'}
                    />
                    {hasBatch && (
                      <rect
                        x={bx}
                        y={condY + annotBarH + annotGap}
                        width={cellW + 0.15}
                        height={annotBarH}
                        fill={batch ? batchColorMap.get(batch) ?? '#9CA3AF' : '#E5E7EB'}
                      />
                    )}
                  </g>
                );
              })}

              {/* Heatmap Cells */}
              {rowOrder.map((origRowIdx, rPos) => {
                const rowVals = matrix[origRowIdx] ?? [];
                const ry = gridY + rPos * cellH;
                return colOrder.map((origColIdx, cPos) => {
                  const val = rowVals[origColIdx] ?? 0;
                  const t = (val - minVal) / Math.max(1e-9, maxVal - minVal);
                  const fill = sampleColormap(colormapId, t);
                  return (
                    <rect
                      key={`cell-${origRowIdx}-${origColIdx}`}
                      x={gridX + cPos * cellW}
                      y={ry}
                      width={cellW + 0.15}
                      height={cellH + 0.15}
                      fill={fill}
                    />
                  );
                });
              })}

              {/* Crisp Outer Frame around Matrix */}
              <rect
                x={gridX}
                y={gridY}
                width={gridW}
                height={gridH}
                fill="none"
                stroke="#111111"
                strokeWidth={0.5}
              />

              {/* Row (Gene) Labels */}
              {opts.show_gene_names &&
                nRows <= 80 &&
                rowOrder.map((origRowIdx, rPos) => {
                  const label = rowLabels[origRowIdx] || rowIds[origRowIdx];
                  const ly = gridY + (rPos + 0.5) * cellH + rowFontPt * 0.34;
                  return (
                    <text
                      key={`rl-${origRowIdx}`}
                      x={gridX + gridW + 3}
                      y={ly}
                      fontSize={rowFontPt}
                      fontStyle={italicRows ? 'italic' : 'normal'}
                      fill="#111111"
                      fontFamily={fontFamily}
                      style={onGeneClick ? { cursor: 'pointer' } : undefined}
                      onClick={
                        onGeneClick
                          ? () => onGeneClick(label, rowIds[origRowIdx])
                          : undefined
                      }
                    >
                      {label}
                    </text>
                  );
                })}

              {/* Column (Sample) Labels */}
              {opts.show_sample_names &&
                colOrder.map((origColIdx, cPos) => {
                  const sid = sampleIds[origColIdx] ?? `S${origColIdx + 1}`;
                  const lx = gridX + (cPos + 0.5) * cellW;
                  const ly = gridY + gridH + 3;
                  return (
                    <text
                      key={`cl-${origColIdx}`}
                      x={lx}
                      y={ly}
                      fontSize={colFontPt}
                      textAnchor="end"
                      fill="#111111"
                      fontFamily={fontFamily}
                      transform={`rotate(-45, ${lx}, ${ly})`}
                      style={onSampleClick ? { cursor: 'pointer' } : undefined}
                      onClick={onSampleClick ? () => onSampleClick(sid) : undefined}
                    >
                      {sid}
                    </text>
                  );
                })}

              {/* Colorbar & Condition Legend */}
              {style.legend_position !== 'none' && (
                <g>
                  <text
                    x={cbarX}
                    y={cbarY - 6}
                    fontSize={5.5}
                    fontWeight={700}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {colorTitle}
                  </text>
                  <rect
                    x={cbarX}
                    y={cbarY}
                    width={cbarW}
                    height={cbarH}
                    fill={`url(#hm-cbar-${gradId})`}
                    stroke="#111111"
                    strokeWidth={0.4}
                  />
                  <text
                    x={cbarX + cbarW + 2.5}
                    y={cbarY + 3.5}
                    fontSize={5.2}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {maxVal.toFixed(1)}
                  </text>
                  {minVal < 0 && (
                    <text
                      x={cbarX + cbarW + 2.5}
                      y={cbarY + cbarH / 2 + 1.8}
                      fontSize={5.2}
                      fill="#111111"
                      fontFamily={fontFamily}
                    >
                      0
                    </text>
                  )}
                  <text
                    x={cbarX + cbarW + 2.5}
                    y={cbarY + cbarH}
                    fontSize={5.2}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {minVal.toFixed(1)}
                  </text>

                  {/* Condition swatches below colorbar */}
                  {uniqueConditions.slice(0, 5).map((cond, idx) => {
                    const sy = cbarY + cbarH + 12 + idx * 8.5;
                    return (
                      <g key={`cleg-${cond}`}>
                        <rect
                          x={cbarX}
                          y={sy - 4.2}
                          width={5}
                          height={5}
                          fill={condColorMap.get(cond) ?? '#6B7280'}
                        />
                        <text
                          x={cbarX + 7}
                          y={sy}
                          fontSize={condLegendFontPt}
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
            </g>
          );
        }}
      </ChartFrame>
    );
  }
);
