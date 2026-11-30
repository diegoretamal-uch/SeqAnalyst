import React from 'react';
import {
  ChartStyleConfig,
  ContrastOverlapResult,
  OverlapChartOptions,
  OverlapIntersectionBucket,
} from '@shared/types';
import { AxisLayer, ChartFrame, EmptyChartState, PlotBox } from './ChartFrame';
import { computeNiceTicks, linearMap, wrapTextLines } from './axes';
import { LIBERATION_SANS_FONT_STACK } from './fonts';
import { getCategoricalColor } from './palettes';

export interface OverlapVennUpsetChartProps {
  data: ContrastOverlapResult | null;
  options?: Partial<OverlapChartOptions>;
  onBucketClick?: (bucket: OverlapIntersectionBucket) => void;
  style?: Partial<ChartStyleConfig>;
  className?: string;
}

const DEFAULT_OPTIONS: OverlapChartOptions = {
  mode: 'auto',
  max_intersections: 16,
};

function findBucketByMask(
  buckets: OverlapIntersectionBucket[],
  mask: number[]
): OverlapIntersectionBucket | undefined {
  return buckets.find(
    (b) =>
      b.binary_mask.length === mask.length &&
      b.binary_mask.every((v, idx) => (v > 0 ? 1 : 0) === mask[idx])
  );
}

export const OverlapVennUpsetChart = React.forwardRef<
  SVGSVGElement,
  OverlapVennUpsetChartProps
>(function OverlapVennUpsetChart(
  { data, options: partialOpts, onBucketClick, style: partialStyle, className },
  ref
) {
  const opts = { ...DEFAULT_OPTIONS, ...partialOpts };

  return (
    <ChartFrame ref={ref} chartType="upset_venn" style={partialStyle} className={className}>
      {({ style, theme, widthPt, heightPt }) => {
        const fontFamily = style.font_family || LIBERATION_SANS_FONT_STACK;
        if (!data || data.contrast_labels.length < 2) {
          return (
            <EmptyChartState
              widthPt={widthPt}
              heightPt={heightPt}
              message="Select 2 to 6 contrasts to compute DEG overlaps"
              fontFamily={fontFamily}
            />
          );
        }

        const nSets = data.contrast_labels.length;
        const useVenn =
          (opts.mode === 'venn' && nSets <= 3) ||
          (opts.mode === 'auto' && nSets <= 3);

        if (useVenn) {
          const topPad = style.custom_title || style.show_panel_label ? 24 : 14;
          const cx = widthPt / 2;
          const cy = topPad + (heightPt - topPad - 18) * 0.52;
          const colors = data.contrast_labels.map((_, i) => getCategoricalColor(style.palette, i));

          if (nSets === 2) {
            const s0 = data.set_sizes[data.contrast_labels[0]] ?? 0;
            const s1 = data.set_sizes[data.contrast_labels[1]] ?? 0;
            const maxS = Math.max(1, s0, s1);
            const r0 = Math.max(28, Math.min(54, 34 + Math.sqrt(s0 / maxS) * 18));
            const r1 = Math.max(28, Math.min(54, 34 + Math.sqrt(s1 / maxS) * 18));
            const offset = Math.min(r0, r1) * 0.62;

            const b10 = findBucketByMask(data.buckets, [1, 0]);
            const b01 = findBucketByMask(data.buckets, [0, 1]);
            const b11 = findBucketByMask(data.buckets, [1, 1]);

            const regions = [
              { x: cx - offset - r0 * 0.35, y: cy + 2, bucket: b10, count: b10?.count ?? 0 },
              { x: cx, y: cy + 2, bucket: b11, count: b11?.count ?? 0 },
              { x: cx + offset + r1 * 0.35, y: cy + 2, bucket: b01, count: b01?.count ?? 0 },
            ];

            const leftLbl = `${data.contrast_labels[0]} (${s0})`;
            const rightLbl = `${data.contrast_labels[1]} (${s1})`;
            const leftX = cx - offset - 8;
            const rightX = cx + offset + 8;
            const leftMaxChars = Math.max(12, Math.floor((leftX - 6) / (6.5 * 0.56)));
            const rightMaxChars = Math.max(12, Math.floor((widthPt - 6 - rightX) / (6.5 * 0.56)));
            const leftLines = wrapTextLines(leftLbl, leftMaxChars, 2);
            const rightLines = wrapTextLines(rightLbl, rightMaxChars, 2);

            return (
              <g data-overlap-mode="venn-2">
                <circle cx={cx - offset} cy={cy} r={r0} fill={colors[0]} fillOpacity={0.28} stroke={colors[0]} strokeWidth={1.1} />
                <circle cx={cx + offset} cy={cy} r={r1} fill={colors[1]} fillOpacity={0.28} stroke={colors[1]} strokeWidth={1.1} />

                {leftLines.map((line, li) => (
                  <text
                    key={`v2l-${li}`}
                    x={leftX}
                    y={cy - r0 - 6 - (leftLines.length - 1 - li) * 7.5}
                    textAnchor="end"
                    fontSize={6.5}
                    fontWeight={700}
                    fill={colors[0]}
                    fontFamily={fontFamily}
                  >
                    {line}
                  </text>
                ))}
                {rightLines.map((line, li) => (
                  <text
                    key={`v2r-${li}`}
                    x={rightX}
                    y={cy - r1 - 6 - (rightLines.length - 1 - li) * 7.5}
                    textAnchor="start"
                    fontSize={6.5}
                    fontWeight={700}
                    fill={colors[1]}
                    fontFamily={fontFamily}
                  >
                    {line}
                  </text>
                ))}

                {regions.map((reg, idx) => (
                  <text
                    key={`v2-${idx}`}
                    x={reg.x}
                    y={reg.y}
                    textAnchor="middle"
                    fontSize={8.5}
                    fontWeight={700}
                    fill="#111111"
                    fontFamily={fontFamily}
                    style={reg.bucket && onBucketClick ? { cursor: 'pointer' } : undefined}
                    onClick={reg.bucket && onBucketClick ? () => onBucketClick(reg.bucket!) : undefined}
                  >
                    <title>{reg.bucket ? `${reg.bucket.contrast_names.join(' ∩ ')}: ${reg.count} DEGs` : `${reg.count} DEGs`}</title>
                    {reg.count}
                  </text>
                ))}
                <text x={widthPt / 2} y={heightPt - 8} textAnchor="middle" fontSize={5.5} fill="#4B5563" fontFamily={fontFamily}>
                  {`Total unique ${data.direction_filter} DEGs: ${data.total_unique_degs}`}
                </text>
              </g>
            );
          }

          // 3-set Venn diagram
          const r = Math.min(44, Math.min(widthPt, heightPt) * 0.21);
          const dx = r * 0.62;
          const dyTop = -r * 0.42;
          const dyBot = r * 0.56;
          const centers = [
            { x: cx - dx, y: cy + dyTop },
            { x: cx + dx, y: cy + dyTop },
            { x: cx, y: cy + dyBot },
          ];
          const masks: Array<{ mask: [number, number, number]; x: number; y: number }> = [
            { mask: [1, 0, 0], x: cx - dx * 1.45, y: cy + dyTop - r * 0.25 },
            { mask: [0, 1, 0], x: cx + dx * 1.45, y: cy + dyTop - r * 0.25 },
            { mask: [0, 0, 1], x: cx, y: cy + dyBot + r * 0.45 },
            { mask: [1, 1, 0], x: cx, y: cy + dyTop - r * 0.15 },
            { mask: [1, 0, 1], x: cx - dx * 0.72, y: cy + dyBot * 0.35 },
            { mask: [0, 1, 1], x: cx + dx * 0.72, y: cy + dyBot * 0.35 },
            { mask: [1, 1, 1], x: cx, y: cy + 2 },
          ];

          const topLeftLbl = `${data.contrast_labels[0]} (${data.set_sizes[data.contrast_labels[0]] ?? 0})`;
          const topRightLbl = `${data.contrast_labels[1]} (${data.set_sizes[data.contrast_labels[1]] ?? 0})`;
          const topLeftX = centers[0].x - 12;
          const topRightX = centers[1].x + 12;
          const topLeftMaxChars = Math.max(12, Math.floor((topLeftX - 6) / (6.0 * 0.56)));
          const topRightMaxChars = Math.max(12, Math.floor((widthPt - 6 - topRightX) / (6.0 * 0.56)));
          const topLeftLines = wrapTextLines(topLeftLbl, topLeftMaxChars, 2);
          const topRightLines = wrapTextLines(topRightLbl, topRightMaxChars, 2);

          return (
            <g data-overlap-mode="venn-3">
              {centers.map((c, idx) => (
                <circle
                  key={`c3-${idx}`}
                  cx={c.x}
                  cy={c.y}
                  r={r}
                  fill={colors[idx]}
                  fillOpacity={0.25}
                  stroke={colors[idx]}
                  strokeWidth={1.0}
                />
              ))}
              {topLeftLines.map((line, li) => (
                <text
                  key={`v3tl-${li}`}
                  x={topLeftX}
                  y={centers[0].y - r - 5 - (topLeftLines.length - 1 - li) * 7.2}
                  textAnchor="end"
                  fontSize={6.0}
                  fontWeight={700}
                  fill={colors[0]}
                  fontFamily={fontFamily}
                >
                  {line}
                </text>
              ))}
              {topRightLines.map((line, li) => (
                <text
                  key={`v3tr-${li}`}
                  x={topRightX}
                  y={centers[1].y - r - 5 - (topRightLines.length - 1 - li) * 7.2}
                  textAnchor="start"
                  fontSize={6.0}
                  fontWeight={700}
                  fill={colors[1]}
                  fontFamily={fontFamily}
                >
                  {line}
                </text>
              ))}
              <text x={centers[2].x} y={centers[2].y + r + 9} textAnchor="middle" fontSize={6.0} fontWeight={700} fill={colors[2]} fontFamily={fontFamily}>
                {`${data.contrast_labels[2]} (${data.set_sizes[data.contrast_labels[2]] ?? 0})`}
              </text>

              {masks.map((m, idx) => {
                const b = findBucketByMask(data.buckets, m.mask);
                const cnt = b?.count ?? 0;
                return (
                  <text
                    key={`v3-${idx}`}
                    x={m.x}
                    y={m.y}
                    textAnchor="middle"
                    fontSize={7.2}
                    fontWeight={700}
                    fill="#111111"
                    fontFamily={fontFamily}
                    style={b && onBucketClick ? { cursor: 'pointer' } : undefined}
                    onClick={b && onBucketClick ? () => onBucketClick(b) : undefined}
                  >
                    <title>{b ? `${b.contrast_names.join(' ∩ ')}: ${cnt} DEGs` : `${cnt} DEGs`}</title>
                    {cnt}
                  </text>
                );
              })}
            </g>
          );
        }

        // UpSet Plot (2–6 contrasts)
        const buckets = [...data.buckets]
          .filter((b) => b.count > 0)
          .sort((a, b) => b.count - a.count)
          .slice(0, Math.max(1, opts.max_intersections));

        if (buckets.length === 0) {
          return (
            <EmptyChartState
              widthPt={widthPt}
              heightPt={heightPt}
              message="No overlapping DEGs across selected contrasts"
              fontFamily={fontFamily}
            />
          );
        }

        const topPad = style.custom_title || style.show_panel_label ? 20 : 12;
        const bottomPad = 12;
        const leftSetW = Math.min(widthPt * 0.36, 118);
        const setLabelW = 64;
        const setBarMaxW = Math.max(20, leftSetW - setLabelW - 8);
        const rightPad = 12;

        const matrixH = Math.max(36, Math.min(84, nSets * 13));
        const barPlotH = Math.max(46, heightPt - topPad - matrixH - bottomPad - 10);

        const barPlot: PlotBox = {
          x: leftSetW + 16,
          y: topPad,
          width: Math.max(60, widthPt - leftSetW - 16 - rightPad),
          height: barPlotH,
        };
        const matrixTop = barPlot.y + barPlot.height + 8;

        const maxInt = Math.max(1, ...buckets.map((b) => b.count));
        const yTicks = computeNiceTicks(0, maxInt * 1.15, 4, true);
        const mapY = (v: number) =>
          linearMap(v, yTicks.min, yTicks.max, barPlot.y + barPlot.height, barPlot.y);

        const colStep = barPlot.width / Math.max(1, buckets.length);
        const barW = Math.max(3.5, Math.min(16, colStep * 0.62));
        const rowStep = matrixH / Math.max(1, nSets);
        const dotR = Math.min(3.3, Math.max(2.0, rowStep * 0.28));

        const maxSetSize = Math.max(
          1,
          ...data.contrast_labels.map((lbl) => data.set_sizes[lbl] ?? 0)
        );
        const primaryColor = getCategoricalColor(style.palette, 0);
        const accentColor = getCategoricalColor(style.palette, 3);

        return (
          <g data-overlap-mode="upset">
            {/* Top Intersection Size Barplot */}
            <AxisLayer
              plot={barPlot}
              yDomain={[yTicks.min, yTicks.max]}
              yTicks={yTicks.ticks}
              showXAxis={true}
              xTicks={[]}
              yTitle="Intersection Size"
              theme={theme}
              style={style}
              yLabelOffsetPt={24}
            />

            {buckets.map((b, cIdx) => {
              const cx = barPlot.x + (cIdx + 0.5) * colStep;
              const topY = mapY(b.count);
              const bh = Math.max(0.5, mapY(0) - topY);

              // Connected dots indices
              const activeRows = b.binary_mask
                .map((bit, rIdx) => (bit > 0 ? rIdx : -1))
                .filter((rIdx) => rIdx >= 0);
              const minRow = activeRows.length ? Math.min(...activeRows) : -1;
              const maxRow = activeRows.length ? Math.max(...activeRows) : -1;

              return (
                <g
                  key={b.bucket_id}
                  style={onBucketClick ? { cursor: 'pointer' } : undefined}
                  onClick={onBucketClick ? () => onBucketClick(b) : undefined}
                >
                  <title>{`${b.contrast_names.join(' ∩ ')}: ${b.count} DEGs`}</title>
                  <rect
                    x={cx - barW / 2}
                    y={topY}
                    width={barW}
                    height={bh}
                    fill={activeRows.length > 1 ? accentColor : primaryColor}
                    fillOpacity={0.88}
                  />
                  <text
                    x={cx}
                    y={Math.max(barPlot.y + 5, topY - 2)}
                    textAnchor="middle"
                    fontSize={5.0}
                    fontWeight={700}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {b.count}
                  </text>

                  {/* Vertical stem connecting active dots */}
                  {minRow >= 0 && maxRow > minRow && (
                    <line
                      x1={cx}
                      y1={matrixTop + (minRow + 0.5) * rowStep}
                      x2={cx}
                      y2={matrixTop + (maxRow + 0.5) * rowStep}
                      stroke="#111111"
                      strokeWidth={1.1}
                    />
                  )}

                  {/* Matrix dots */}
                  {data.contrast_labels.map((_, rIdx) => {
                    const cy = matrixTop + (rIdx + 0.5) * rowStep;
                    const active = (b.binary_mask[rIdx] ?? 0) > 0;
                    return (
                      <circle
                        key={`dot-${cIdx}-${rIdx}`}
                        cx={cx}
                        cy={cy}
                        r={dotR}
                        fill={active ? '#111111' : '#E5E7EB'}
                      />
                    );
                  })}
                </g>
              );
            })}

            {/* Row stripe backgrounds & Set Size horizontal bars */}
            {data.contrast_labels.map((lbl, rIdx) => {
              const ry = matrixTop + rIdx * rowStep;
              const cy = ry + rowStep * 0.5;
              const sz = data.set_sizes[lbl] ?? 0;
              const sw = (sz / maxSetSize) * setBarMaxW;
              const shortLbl = lbl.length > 16 ? `${lbl.slice(0, 14)}…` : lbl;

              return (
                <g key={`set-${lbl}`}>
                  {rIdx % 2 === 1 && (
                    <rect
                      x={barPlot.x}
                      y={ry}
                      width={barPlot.width}
                      height={rowStep}
                      fill="#F3F4F6"
                      fillOpacity={0.5}
                    />
                  )}
                  <text
                    x={barPlot.x - 5}
                    y={cy + 2.0}
                    textAnchor="end"
                    fontSize={5.5}
                    fill="#111111"
                    fontFamily={fontFamily}
                  >
                    {shortLbl}
                  </text>
                  <rect
                    x={barPlot.x - setLabelW - sw - 4}
                    y={cy - rowStep * 0.28}
                    width={Math.max(0.8, sw)}
                    height={rowStep * 0.56}
                    fill={getCategoricalColor(style.palette, rIdx)}
                    fillOpacity={0.8}
                  />
                  <text
                    x={barPlot.x - setLabelW - sw - 6}
                    y={cy + 1.8}
                    textAnchor="end"
                    fontSize={4.8}
                    fill="#4B5563"
                    fontFamily={fontFamily}
                  >
                    {sz}
                  </text>
                </g>
              );
            })}
          </g>
        );
      }}
    </ChartFrame>
  );
});
