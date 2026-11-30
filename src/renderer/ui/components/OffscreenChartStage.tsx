import React from 'react';
import { ChartTypeId } from '@shared/types';
import {
  BeeswarmChart,
  GSEADotplotChart,
  GSEAMountainChart,
  HeatmapChart,
  MAPlotChart,
  PCAChart,
  VolcanoChart,
} from '@charts/index';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

interface OffscreenChartStageProps {
  chartRefs: React.MutableRefObject<Partial<Record<ChartTypeId, SVGSVGElement | null>>>;
}

/**
 * Keeps all 7 publication charts mounted in an offscreen white stage so
 * 1-Click Publish & Batch Export All (.zip) can serialize every available figure
 * cleanly regardless of which tab the user currently has open.
 */
export const OffscreenChartStage: React.FC<OffscreenChartStageProps> = ({
  chartRefs,
}) => {
  const exploratoryResult = useSeqAnalystStore((s) => s.exploratoryResult);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const degHeatmapResult = useSeqAnalystStore((s) => s.degHeatmapResult);
  const gseaResult = useSeqAnalystStore((s) => s.gseaResult);
  const gseaCollapse = useSeqAnalystStore((s) => s.gseaCollapse);
  const gseaMountainCurves = useSeqAnalystStore((s) => s.gseaMountainCurves);
  const beeswarmExpression = useSeqAnalystStore((s) => s.beeswarmExpression);
  const chartStyles = useSeqAnalystStore((s) => s.chartStyles);
  const pcaOptions = useSeqAnalystStore((s) => s.pcaOptions);
  const maOptions = useSeqAnalystStore((s) => s.maOptions);
  const volcanoOptions = useSeqAnalystStore((s) => s.volcanoOptions);
  const heatmapOptions = useSeqAnalystStore((s) => s.heatmapOptions);
  const gseaDotplotOptions = useSeqAnalystStore((s) => s.gseaDotplotOptions);
  const gseaMountainOptions = useSeqAnalystStore((s) => s.gseaMountainOptions);
  const beeswarmOptions = useSeqAnalystStore((s) => s.beeswarmOptions);

  const mountainCurvesList = gseaMountainOptions.pathway_ids
    .map((id) => gseaMountainCurves[id])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        left: -30000,
        top: 0,
        pointerEvents: 'none',
        opacity: 0,
        background: '#ffffff',
      }}
    >
      <PCAChart
        ref={(el) => {
          chartRefs.current.pca = el;
        }}
        data={exploratoryResult}
        options={pcaOptions}
        style={chartStyles.pca}
      />
      <MAPlotChart
        ref={(el) => {
          chartRefs.current.ma = el;
        }}
        data={deseqResult}
        options={maOptions}
        style={chartStyles.ma}
      />
      <VolcanoChart
        ref={(el) => {
          chartRefs.current.volcano = el;
        }}
        data={deseqResult}
        options={volcanoOptions}
        style={chartStyles.volcano}
      />
      <HeatmapChart
        ref={(el) => {
          chartRefs.current.heatmap = el;
        }}
        data={degHeatmapResult}
        exploratoryData={exploratoryResult}
        options={heatmapOptions}
        style={chartStyles.heatmap}
      />
      <GSEADotplotChart
        ref={(el) => {
          chartRefs.current.gsea_dotplot = el;
        }}
        data={gseaResult}
        themes={gseaCollapse?.themes ?? null}
        options={gseaDotplotOptions}
        style={chartStyles.gsea_dotplot}
      />
      <GSEAMountainChart
        ref={(el) => {
          chartRefs.current.gsea_mountain = el;
        }}
        data={gseaResult}
        curves={mountainCurvesList}
        options={gseaMountainOptions}
        style={chartStyles.gsea_mountain}
      />
      <BeeswarmChart
        ref={(el) => {
          chartRefs.current.beeswarm = el;
        }}
        data={beeswarmExpression}
        options={beeswarmOptions}
        style={chartStyles.beeswarm}
      />
    </div>
  );
};
