/**
 * SeqAnalyst Publication Charts & Vector/Raster Styling Engine (SPEC.md §3).
 */

export * from './fonts';
export * from './palettes';
export * from './theme';
export * from './axes';
export * from './collision';
export * from './clustering';
export * from './export';
export * from './ChartFrame';

// Phase 1 Core Publication Charts
export { PCAChart, type PCAChartProps } from './PCAChart';
export { MAPlotChart, type MAPlotChartProps } from './MAPlotChart';
export { VolcanoChart, type VolcanoChartProps } from './VolcanoChart';
export { HeatmapChart, type HeatmapChartProps } from './HeatmapChart';
export {
  GSEADotplotChart,
  clusterPathwaysIntoThemes,
  computeConstantGapSizeLegend,
  type GSEADotplotChartProps,
  type SizeLegendItem,
} from './GSEADotplotChart';
export { GSEAMountainChart, type GSEAMountainChartProps } from './GSEAMountainChart';
export { BeeswarmChart, type BeeswarmChartProps } from './BeeswarmChart';

// Phase 2 Dataset Health & Diagnostic Charts (R1 / R3)
export {
  SexConcordanceChart,
  type SexConcordanceChartProps,
  type SexConcordanceOptions,
} from './SexConcordanceChart';
export {
  ContaminationBarChart,
  type ContaminationBarChartProps,
  type ContaminationBarOptions,
} from './ContaminationBarChart';
export {
  VariancePartitioningChart,
  type VariancePartitioningChartProps,
  type VariancePartitioningOptions,
} from './VariancePartitioningChart';
export {
  DispersionMeanChart,
  type DispersionMeanChartProps,
} from './DispersionMeanChart';
export {
  CooksBoxplotChart,
  type CooksBoxplotChartProps,
} from './CooksBoxplotChart';
export {
  PvalueHistogramChart,
  type PvalueHistogramChartProps,
} from './PvalueHistogramChart';

// Phase 2 Pathway, Mechanism & Wet-Lab Charts (R2 / R3)
export { TfLollipopChart, type TfLollipopChartProps } from './TfLollipopChart';
export {
  SignalingActivityChart,
  type SignalingActivityChartProps,
  type SignalingActivityOptions,
} from './SignalingActivityChart';
export {
  EnrichmentMapChart,
  type EnrichmentMapChartProps,
} from './EnrichmentMapChart';
export { CnetplotChart, type CnetplotChartProps } from './CnetplotChart';
export { OraDotplotChart, type OraDotplotChartProps } from './OraDotplotChart';
export {
  CellTypeHeatmapChart,
  type CellTypeHeatmapChartProps,
  type CellTypeHeatmapOptions,
} from './CellTypeHeatmapChart';
export {
  CoexpressionHeatmapChart,
  type CoexpressionHeatmapChartProps,
} from './CoexpressionHeatmapChart';
export {
  HousekeepingStabilityChart,
  type HousekeepingStabilityChartProps,
} from './HousekeepingStabilityChart';

// Phase 2 Multi-Contrast Charts (R3)
export {
  QuadrantScatterChart,
  type QuadrantScatterChartProps,
} from './QuadrantScatterChart';
export {
  OverlapVennUpsetChart,
  type OverlapVennUpsetChartProps,
} from './OverlapVennUpsetChart';

// Phase 3 Upstream Pipeline QC Charts
export {
  SalmonMappingChart,
  type SalmonMappingChartProps,
} from './SalmonMappingChart';

// Phase 2 Multi-Panel Figure Composer (R3)
export {
  MultiPanelComposer,
  COMPOSER_JOURNAL_PRESETS,
  createDefaultMultiPanelLayout,
  autoAssignPanelTags,
  serializeCompositeLayoutSvg,
  type MultiPanelComposerProps,
  type MultiPanelDataBundle,
} from './MultiPanelComposer';
