/**
 * Publication Themes, Physical Journal Dimensions & Typography Defaults (SPEC.md §3.2).
 * Coordinates operate in exact typographic points (pt): 1 mm = 72 / 25.4 pt.
 */

import {
  ChartStyleConfig,
  ChartThemeId,
  JOURNAL_PRESETS,
  JournalPresetId,
} from '@shared/types';
import { LIBERATION_SANS_FONT_STACK } from './fonts';

export const PT_PER_INCH = 72;
export const MM_PER_INCH = 25.4;
export const PT_PER_MM = PT_PER_INCH / MM_PER_INCH; // ~2.834645669
export const PX_PER_INCH_CSS = 96;

export function mmToPt(mm: number): number {
  return mm * PT_PER_MM;
}

export function ptToMm(pt: number): number {
  return pt / PT_PER_MM;
}

export function mmToPxAtDpi(mm: number, dpi: number): number {
  return Math.max(1, Math.round((mm / MM_PER_INCH) * dpi));
}

export interface ChartThemeSpec {
  id: ChartThemeId;
  name: string;
  axisBoxMode: 'open_l' | 'closed_box' | 'bottom_left_minimal';
  axisColor: string;
  axisLinePt: number;
  tickColor: string;
  tickLengthPt: number;
  tickDirection: 'outward' | 'inward';
  axisTitlePt: number;
  axisTitleColor: string;
  tickLabelPt: number;
  tickLabelColor: string;
  gridColor: string;
  gridLinePt: number;
  defaultGridlines: boolean;
  panelBackground: string;
  plotBackground: string;
  legendBorder: boolean;
}

export const CHART_THEMES: Record<ChartThemeId, ChartThemeSpec> = {
  nature_pubr: {
    id: 'nature_pubr',
    name: 'Nature / theme_pubr',
    axisBoxMode: 'open_l',
    axisColor: '#111111',
    axisLinePt: 0.65,
    tickColor: '#111111',
    tickLengthPt: 3.0,
    tickDirection: 'outward',
    axisTitlePt: 8.0,
    axisTitleColor: '#111111',
    tickLabelPt: 6.8,
    tickLabelColor: '#222222',
    gridColor: '#E5E7EB',
    gridLinePt: 0.4,
    defaultGridlines: false,
    panelBackground: '#FFFFFF',
    plotBackground: '#FFFFFF',
    legendBorder: false,
  },
  cell_cowplot: {
    id: 'cell_cowplot',
    name: 'Cell / cowplot',
    axisBoxMode: 'open_l',
    axisColor: '#000000',
    axisLinePt: 0.75,
    tickColor: '#000000',
    tickLengthPt: 3.2,
    tickDirection: 'outward',
    axisTitlePt: 8.5,
    axisTitleColor: '#000000',
    tickLabelPt: 7.0,
    tickLabelColor: '#111111',
    gridColor: '#ECEFF1',
    gridLinePt: 0.4,
    defaultGridlines: false,
    panelBackground: '#FFFFFF',
    plotBackground: '#FFFFFF',
    legendBorder: false,
  },
  science_aaas: {
    id: 'science_aaas',
    name: 'Science / AAAS',
    axisBoxMode: 'open_l',
    axisColor: '#111111',
    axisLinePt: 0.6,
    tickColor: '#111111',
    tickLengthPt: 2.8,
    tickDirection: 'outward',
    axisTitlePt: 7.5,
    axisTitleColor: '#111111',
    tickLabelPt: 6.5,
    tickLabelColor: '#222222',
    gridColor: '#E5E7EB',
    gridLinePt: 0.35,
    defaultGridlines: false,
    panelBackground: '#FFFFFF',
    plotBackground: '#FFFFFF',
    legendBorder: false,
  },
  ggplot2_bw: {
    id: 'ggplot2_bw',
    name: 'ggplot2 theme_bw',
    axisBoxMode: 'closed_box',
    axisColor: '#333333',
    axisLinePt: 0.65,
    tickColor: '#333333',
    tickLengthPt: 3.0,
    tickDirection: 'outward',
    axisTitlePt: 8.0,
    axisTitleColor: '#111111',
    tickLabelPt: 6.8,
    tickLabelColor: '#222222',
    gridColor: '#E5E7EB',
    gridLinePt: 0.45,
    defaultGridlines: true,
    panelBackground: '#FFFFFF',
    plotBackground: '#FFFFFF',
    legendBorder: true,
  },
  theme_minimal: {
    id: 'theme_minimal',
    name: 'theme_minimal',
    axisBoxMode: 'bottom_left_minimal',
    axisColor: '#666666',
    axisLinePt: 0.5,
    tickColor: '#666666',
    tickLengthPt: 2.5,
    tickDirection: 'outward',
    axisTitlePt: 8.0,
    axisTitleColor: '#111111',
    tickLabelPt: 6.8,
    tickLabelColor: '#333333',
    gridColor: '#EAECEF',
    gridLinePt: 0.45,
    defaultGridlines: true,
    panelBackground: '#FFFFFF',
    plotBackground: '#FFFFFF',
    legendBorder: false,
  },
};

export const DEFAULT_CHART_STYLE: ChartStyleConfig = {
  theme: 'nature_pubr',
  palette: 'npg',
  colormap: 'Viridis',
  journal_preset: 'nature_1_5col',
  width_mm: JOURNAL_PRESETS.nature_1_5col.width_mm,
  height_mm: JOURNAL_PRESETS.nature_1_5col.height_mm,
  font_family: LIBERATION_SANS_FONT_STACK,
  axis_title_pt: 8.0,
  tick_label_pt: 6.8,
  axis_line_pt: 0.65,
  colorblind_mode: 'normal',
  show_panel_label: true,
  panel_label: 'a',
  dpi: 600,
  show_gridlines: false,
  legend_position: 'right',
  custom_title: null,
};

export function resolveStyleConfig(partial?: Partial<ChartStyleConfig>): ChartStyleConfig {
  const merged = { ...DEFAULT_CHART_STYLE, ...partial };
  if (partial?.journal_preset && partial.journal_preset !== 'custom') {
    const preset = JOURNAL_PRESETS[partial.journal_preset];
    if (partial.width_mm === undefined) merged.width_mm = preset.width_mm;
    if (partial.height_mm === undefined) merged.height_mm = preset.height_mm;
  }
  return merged;
}

export function resolvePanelTag(
  presetId: JournalPresetId,
  rawLabel: string
): { text: string; fontSizePt: number } {
  const preset = JOURNAL_PRESETS[presetId] ?? JOURNAL_PRESETS.nature_1_5col;
  const trimmed = (rawLabel || 'a').trim();
  const text = preset.panel_label_case === 'upper' ? trimmed.toUpperCase() : trimmed.toLowerCase();
  return {
    text,
    fontSizePt: preset.panel_label_pt,
  };
}

export function resolveChartDimensionsPt(style: ChartStyleConfig): {
  widthMm: number;
  heightMm: number;
  widthPt: number;
  heightPt: number;
} {
  const widthMm = Math.max(30, style.width_mm || 120);
  const heightMm = Math.max(30, style.height_mm || 90);
  return {
    widthMm,
    heightMm,
    widthPt: mmToPt(widthMm),
    heightPt: mmToPt(heightMm),
  };
}
