import { describe, expect, it } from 'vitest';
import {
  API_ROUTES,
  IPC_CHANNELS,
  JOURNAL_PRESETS,
  PALETTES,
  Phase2ChartTypeId,
  SeqAnalystWorkspaceFile,
} from '@shared/types';
import {
  createDefaultChartStyles,
  createDefaultMultiPanelLayouts,
  createDefaultPhase2ChartStyles,
  createPresetMultiPanelLayout,
  DEFAULT_DESEQ_PARAMS,
  DEFAULT_GSEA_PARAMS,
} from '@store/defaults';
import {
  deserializeWorkspaceFromZipBytes,
  serializeWorkspaceToZipBytes,
} from '@store/workspaceSerializer';

const ALL_PHASE2_CHART_IDS: Phase2ChartTypeId[] = [
  'sex_concordance',
  'contamination_bar',
  'variance_partitioning',
  'dispersion_mean',
  'cooks_boxplot',
  'pvalue_histogram',
  'tf_lollipop',
  'signaling_activity',
  'enrichment_map',
  'cnetplot',
  'ora_dotplot',
  'celltype_heatmap',
  'coexpression_trait',
  'housekeeping_stability',
  'quadrant_scatter',
  'upset_venn',
];

describe('Phase 2 Shared Contracts, Defaults & Workspace Backward Compatibility', () => {
  it('exposes all 18 Phase 1 + 15 Phase 2 API routes and IPC channels', () => {
    expect(API_ROUTES.HEALTH).toBe('/health');
    expect(API_ROUTES.HEALTH_SCORECARD).toBe('/api/v1/health/scorecard');
    expect(API_ROUTES.DESEQ_DIAGNOSTICS).toBe('/api/v1/deseq/diagnostics');
    expect(API_ROUTES.GSEA_COLLAPSE).toBe('/api/v1/gsea/collapse');
    expect(API_ROUTES.ORA_RUN).toBe('/api/v1/ora/run');
    expect(API_ROUTES.MECHANISMS_ACTIVITY).toBe('/api/v1/mechanisms/activity');
    expect(API_ROUTES.MECHANISMS_CELLTYPE).toBe('/api/v1/mechanisms/celltype');
    expect(API_ROUTES.MECHANISMS_COEXPRESSION).toBe('/api/v1/mechanisms/coexpression');
    expect(API_ROUTES.VALIDATION_SHORTLIST).toBe('/api/v1/validation/shortlist');
    expect(API_ROUTES.VALIDATION_HOUSEKEEPING).toBe('/api/v1/validation/housekeeping');
    expect(API_ROUTES.COMPARE_QUADRANT).toBe('/api/v1/compare/quadrant');
    expect(API_ROUTES.COMPARE_OVERLAP).toBe('/api/v1/compare/overlap');
    expect(API_ROUTES.EXPORT_SUPPLEMENTARY).toBe('/api/v1/export/supplementary');
    expect(API_ROUTES.EXPORT_GEO_PACK).toBe('/api/v1/export/geo-pack');
    expect(API_ROUTES.EXPORT_LAYOUT_SOURCE_DATA).toBe('/api/v1/export/layout-source-data');
    expect(API_ROUTES.EXPORT_REVIEWER_DEFENSE).toBe('/api/v1/export/reviewer-defense');

    expect(IPC_CHANNELS.OPEN_PATH).toBe('seqanalyst:open-path');
    expect(IPC_CHANNELS.COPY_TO_CLIPBOARD).toBe('seqanalyst:copy-to-clipboard');
  });

  it('validates journal column presets, palettes, and Phase 2 chart/layout defaults', () => {
    expect(JOURNAL_PRESETS.nature_1col.width_mm).toBe(89);
    expect(JOURNAL_PRESETS.nature_1_5col.width_mm).toBe(120);
    expect(JOURNAL_PRESETS.nature_2col.width_mm).toBe(183);
    expect(JOURNAL_PRESETS.nature_2col.panel_label_case).toBe('lower');
    expect(JOURNAL_PRESETS.nature_2col.panel_label_pt).toBe(8);

    expect(JOURNAL_PRESETS.cell_1col.width_mm).toBe(85);
    expect(JOURNAL_PRESETS.cell_2col.width_mm).toBe(174);
    expect(JOURNAL_PRESETS.cell_2col.panel_label_case).toBe('upper');
    expect(JOURNAL_PRESETS.cell_2col.panel_label_pt).toBe(10);

    expect(JOURNAL_PRESETS.science_1col.width_mm).toBe(55);
    expect(JOURNAL_PRESETS.science_2col.width_mm).toBe(120);
    expect(JOURNAL_PRESETS.science_2col.panel_label_case).toBe('upper');

    expect(Object.keys(PALETTES)).toEqual(['npg', 'ezplot', 'aaas', 'cell_nejm', 'okabe_ito']);

    const p2Styles = createDefaultPhase2ChartStyles();
    for (const id of ALL_PHASE2_CHART_IDS) {
      const cfg = p2Styles[id];
      expect(cfg).toBeDefined();
      expect(cfg.font_family).toBe('Liberation Sans');
      expect(cfg.axis_line_pt).toBe(0.65);
      expect(cfg.dpi).toBe(600);
      expect(cfg.theme).toBe('nature_pubr');
    }

    const defaultLayouts = createDefaultMultiPanelLayouts();
    expect(defaultLayouts.length).toBeGreaterThanOrEqual(1);
    const nature4 = defaultLayouts[0];
    expect(nature4.canvas_width_mm).toBe(183);
    expect(nature4.panel_tag_style).toBe('lower_bold');
    expect(nature4.panels).toHaveLength(4);
    expect(nature4.panels.map((p) => p.panel_tag)).toEqual(['a', 'b', 'c', 'd']);

    const cell4 = createPresetMultiPanelLayout('cell_2col');
    expect(cell4.canvas_width_mm).toBe(174);
    expect(cell4.panel_tag_style).toBe('upper_bold');
    expect(cell4.panels.map((p) => p.panel_tag)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('maintains Phase 1 workspace backward compatibility and round-trips Phase 2 cached fields', async () => {
    // 1. Phase 1 JSON payload lacking all Phase 2 fields
    const phase1LegacyJson = JSON.stringify({
      schema_version: '1.0.0',
      app_version: '1.0.0',
      saved_at_utc: '2026-11-20T00:00:00Z',
      project_name: 'Legacy Phase 1 Study',
      dataset_summary: null,
      sample_metadata: [],
      active_contrast: null,
      deseq_params: DEFAULT_DESEQ_PARAMS,
      gsea_params: DEFAULT_GSEA_PARAMS,
      chart_styles: createDefaultChartStyles(),
      selected_genes: ['GAPDH'],
      selected_pathways: [],
    });

    const upgraded = await deserializeWorkspaceFromZipBytes(phase1LegacyJson);
    expect(upgraded.project_name).toBe('Legacy Phase 1 Study');
    expect(upgraded.cached_health_scorecard).toBeNull();
    expect(upgraded.cached_mechanisms).toBeNull();
    expect(upgraded.cached_housekeeping).toBeNull();
    expect(upgraded.cached_shortlist).toBeNull();
    expect(upgraded.phase2_chart_styles?.tf_lollipop?.font_family).toBe('Liberation Sans');
    expect(upgraded.multi_panel_layouts?.length).toBeGreaterThanOrEqual(1);

    // 2. Full Phase 2 workspace payload ZIP round-trip
    const layout = createPresetMultiPanelLayout('nature_2col', 'Figure 1 Main');
    const phase2Ws: SeqAnalystWorkspaceFile = {
      schema_version: '1.0.0',
      app_version: '1.0.0',
      saved_at_utc: '2026-11-20T07:00:00Z',
      project_name: 'Phase 2 Complete Study',
      dataset_summary: null,
      sample_metadata: [],
      active_contrast: null,
      deseq_params: { ...DEFAULT_DESEQ_PARAMS, compute_diagnostics: true },
      gsea_params: DEFAULT_GSEA_PARAMS,
      chart_styles: createDefaultChartStyles(),
      selected_genes: ['TNF', 'STAT3'],
      selected_pathways: ['HALLMARK_TNFA_SIGNALING_VIA_NFKB'],
      cached_health_scorecard: {
        dataset_id: 'ds_1',
        overall_status: 'warn',
        health_score: 82.5,
        sex_concordance: {
          evaluated: true,
          species_supported: true,
          xist_gene_found: true,
          y_markers_found: ['DDX3Y', 'UTY'],
          n_male_inferred: 6,
          n_female_inferred: 6,
          n_unknown: 0,
          n_mismatches: 0,
          rows: [],
        },
        contamination: {
          mean_mt_pct: 2.5,
          max_mt_pct: 4.1,
          mean_rrna_pct: 0.8,
          mean_hemoglobin_pct: 0.4,
          mean_top5_pct: 18.2,
          flagged_samples: [],
          alerts: [],
          rows: [],
        },
        variance_partitioning: {
          factors: [],
          per_factor_gene_pcts: {},
          batch_variance_pct: 24.6,
          condition_variance_pct: 51.2,
          residual_variance_pct: 24.2,
          add_batch_recommended: true,
          recommendation_message: 'Batch explains 24.6% of variance',
        },
        design_guardrails: {
          design_formula: '~ condition',
          design_full_rank: true,
          matrix_rank: 2,
          n_columns: 2,
          confounded_pairs: [],
          min_group_size: 4,
          group_sizes: { Control: 4, Stimulated: 4 },
          low_replicate_warning: false,
          warnings: [],
        },
        de_diagnostics: null,
        insight_cards: [
          {
            id: 'batch_variance_alert',
            severity: 'warning',
            title: 'Batch explains 24.6% of variance',
            message: 'Include + batch in DESeq2 design formula.',
            action_label: 'Add + Batch',
            action_target: 'deseq',
            action_payload: { action: 'add_batch_to_formula' },
          },
        ],
      },
      cached_mechanisms: {
        dataset_id: 'ds_1',
        analysis_id: 'de_1',
        species: 'human',
        method: 'decoupler_ulm',
        tf_activities: [],
        signaling_activities: [],
        insight_cards: [],
      },
      cached_housekeeping: {
        dataset_id: 'ds_1',
        species: 'human',
        recommended_controls: ['RPLP0', 'HPRT1'],
        unstable_controls: ['GAPDH'],
        rows: [],
        insight_cards: [],
      },
      cached_shortlist: {
        dataset_id: 'ds_1',
        analysis_id: 'de_1',
        n_candidates_evaluated: 50,
        candidates: [],
        insight_cards: [],
      },
      phase2_chart_styles: createDefaultPhase2ChartStyles(),
      multi_panel_layouts: [layout],
    };

    const zipBytes = await serializeWorkspaceToZipBytes(phase2Ws);
    const restored = await deserializeWorkspaceFromZipBytes(zipBytes);
    expect(restored.project_name).toBe('Phase 2 Complete Study');
    expect(restored.cached_health_scorecard?.variance_partitioning.batch_variance_pct).toBeCloseTo(24.6);
    expect(restored.cached_health_scorecard?.insight_cards[0]?.action_payload).toEqual({
      action: 'add_batch_to_formula',
    });
    expect(restored.cached_mechanisms?.method).toBe('decoupler_ulm');
    expect(restored.cached_housekeeping?.recommended_controls).toEqual(['RPLP0', 'HPRT1']);
    expect(restored.cached_housekeeping?.unstable_controls).toEqual(['GAPDH']);
    expect(restored.cached_shortlist?.n_candidates_evaluated).toBe(50);
    expect(restored.multi_panel_layouts?.[0]?.name).toBe('Figure 1 Main');
  });
});
