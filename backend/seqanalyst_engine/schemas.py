"""
SeqAnalyst Phase 1 + Phase 2 + Phase 3 — LOCKED Shared Interface Contract
-------------------------------------------------------------------------
Exact field-for-field Pydantic v2 mirror of `src/shared/types.ts`.
Do NOT modify without Phase 0 / Architect coordination.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

API_ROUTES: dict[str, str] = {
    "HEALTH": "/health",
    "IMPORT_DETECT": "/api/v1/import/detect",
    "IMPORT_TXIMPORT": "/api/v1/import/tximport",
    "IMPORT_MATRIX": "/api/v1/import/matrix",
    "IMPORT_EXTERNAL_DE": "/api/v1/import/external-de",
    "IMPORT_DEMO": "/api/v1/import/demo",
    "EXPLORATORY_RUN": "/api/v1/exploratory/run",
    "DESEQ_RUN": "/api/v1/deseq/run",
    "HEATMAP_DEG": "/api/v1/heatmap/deg",
    "GSEA_COLLECTIONS": "/api/v1/gsea/collections",
    "GSEA_RUN": "/api/v1/gsea/run",
    "GSEA_MOUNTAIN": "/api/v1/gsea/mountain",
    "EXPRESSION_GENES": "/api/v1/expression/genes",
    "EXPORT_SOURCE_DATA": "/api/v1/export/source-data",
    "EXPORT_MANUSCRIPT_TEXT": "/api/v1/export/manuscript-text",
    "EXPORT_SCRIPTS": "/api/v1/export/scripts",
    "EXPORT_BATCH_ZIP": "/api/v1/export/batch-zip",
    "WORKSPACE_RESTORE": "/api/v1/workspace/restore",
    # Phase 2 Routes (R1 - R4)
    "HEALTH_SCORECARD": "/api/v1/health/scorecard",
    "DESEQ_DIAGNOSTICS": "/api/v1/deseq/diagnostics",
    "GSEA_COLLAPSE": "/api/v1/gsea/collapse",
    "ORA_RUN": "/api/v1/ora/run",
    "MECHANISMS_ACTIVITY": "/api/v1/mechanisms/activity",
    "MECHANISMS_CELLTYPE": "/api/v1/mechanisms/celltype",
    "MECHANISMS_COEXPRESSION": "/api/v1/mechanisms/coexpression",
    "VALIDATION_SHORTLIST": "/api/v1/validation/shortlist",
    "VALIDATION_HOUSEKEEPING": "/api/v1/validation/housekeeping",
    "COMPARE_QUADRANT": "/api/v1/compare/quadrant",
    "COMPARE_OVERLAP": "/api/v1/compare/overlap",
    "EXPORT_SUPPLEMENTARY": "/api/v1/export/supplementary",
    "EXPORT_GEO_PACK": "/api/v1/export/geo-pack",
    "EXPORT_LAYOUT_SOURCE_DATA": "/api/v1/export/layout-source-data",
    "EXPORT_REVIEWER_DEFENSE": "/api/v1/export/reviewer-defense",
    # Phase 3 Routes (Upstream Pipeline, R Bridge & Reproducibility Bundle)
    "R_BRIDGE_STATUS": "/api/v1/r-bridge/status",
    "IMPORT_PIPELINE_RUN": "/api/v1/import/pipeline-run",
    "EXPORT_NEXTFLOW_BUNDLE": "/api/v1/export/nextflow-bundle",
}

# ---------------------------------------------------------------------------
# Core Enumerations & Literals
# ---------------------------------------------------------------------------

InputSourceType = Literal[
    "quant_sf",
    "salmonflow_merged",
    "nfcore_merged",
    "counts_matrix",
    "idep_deseq2",
    "demo",
]

Species = Literal["human", "mouse", "rat", "zebrafish"]

QuantMode = Literal["lengthScaledTPM", "scaledTPM", "counts"]

NormMethod = Literal["vst", "deseq2_log2", "log2_cpm"]

DeseqFitMode = Literal["global", "pairwise"]

DistanceMetric = Literal["euclidean", "correlation", "cityblock", "cosine"]

LinkageMethod = Literal["average", "ward", "complete", "single"]

HeatmapRankingMethod = Literal["padj", "abs_lfc", "pi_score"]

GseaRankingMetric = Literal[
    "wald_stat",
    "log2fc",
    "log2fc_shrunk",
    "signed_neg_log10_p",
]

ExpressionUnit = Literal["vst", "normalized_counts", "tpm", "log2_norm"]

GeneDirection = Literal["Up", "Down", "NS"]

GseaDirection = Literal["Activated", "Suppressed"]

InsightSeverity = Literal["info", "success", "warning", "alert"]

ContrastConfidence = Literal["high", "medium", "low", "unavailable"]

DemoVariant = Literal["counts", "quant_sf", "idep_csv"]

ChartTypeId = Literal[
    "pca",
    "ma",
    "volcano",
    "heatmap",
    "gsea_dotplot",
    "gsea_mountain",
    "beeswarm",
]

Phase2ChartTypeId = Literal[
    "sex_concordance",
    "contamination_bar",
    "variance_partitioning",
    "dispersion_mean",
    "cooks_boxplot",
    "pvalue_histogram",
    "tf_lollipop",
    "signaling_activity",
    "enrichment_map",
    "cnetplot",
    "ora_dotplot",
    "celltype_heatmap",
    "coexpression_trait",
    "housekeeping_stability",
    "quadrant_scatter",
    "upset_venn",
]

Phase3ChartTypeId = Literal["salmon_mapping_qc"]

AnyChartTypeId = ChartTypeId | Phase2ChartTypeId | Phase3ChartTypeId

PipelineMode = Literal["salmonflow_dsl2", "nfcore_rnaseq"]

ContainerProfile = Literal[
    "docker",
    "podman",
    "singularity",
    "apptainer",
    "conda",
    "direct_docker",
]

Strandedness = Literal["auto", "forward", "reverse", "unstranded"]

SalmonLibType = Literal["A", "ISR", "ISF", "IU", "SR", "SF", "U"]

DeseqEngine = Literal["pydeseq2", "bioconductor_r"]

RRuntimeMode = Literal["auto", "local", "docker"]

InferredSex = Literal["M", "F", "Unknown"]

OraDirectionFilter = Literal["Up", "Down", "All"]

FunctionalClassTag = Literal[
    "TF",
    "Kinase",
    "Secreted",
    "SurfaceReceptor",
    "MetabolicEnzyme",
]

QuadrantCategory = Literal[
    "Shared_Up",
    "Shared_Down",
    "Rescued_Opposite",
    "Contrast_A_Only",
    "Contrast_B_Only",
    "NS",
]

PaletteId = Literal["npg", "ezplot", "aaas", "cell_nejm", "okabe_ito"]

ColormapId = Literal["RdYlBu_r", "RdBu_r", "Viridis", "Magma", "Plasma", "Cividis"]

ChartThemeId = Literal[
    "nature_pubr",
    "cell_cowplot",
    "science_aaas",
    "ggplot2_bw",
    "theme_minimal",
]

JournalPresetId = Literal[
    "nature_1col",
    "nature_1_5col",
    "nature_2col",
    "cell_1col",
    "cell_2col",
    "science_1col",
    "science_2col",
    "custom",
]

ColorblindMode = Literal["normal", "deuteranopia", "protanopia", "grayscale"]


# ---------------------------------------------------------------------------
# Sidecar & Health
# ---------------------------------------------------------------------------


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    version: str
    python_version: str
    packages: dict[str, str] = Field(default_factory=dict)
    bundled_assets_ok: bool
    msigdb_collections: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Insight Cards
# ---------------------------------------------------------------------------


class InsightCard(BaseModel):
    id: str
    severity: InsightSeverity
    title: str
    message: str
    action_label: str | None = None
    action_target: str | None = None
    action_payload: dict[str, Any] | None = None


# ---------------------------------------------------------------------------
# Ingestion, Metadata, Contrasts & Demo
# ---------------------------------------------------------------------------


class SampleMetadataRow(BaseModel):
    sample_id: str
    condition: str
    batch: str | None = None
    sex: Literal["M", "F", "Unknown"] | None = None
    replicate: str | None = None
    excluded: bool = False
    extra_factors: dict[str, str] = Field(default_factory=dict)


class ContrastSpec(BaseModel):
    id: str
    name: str
    factor: str = "condition"
    treatment: str
    control: str


class DetectFileRequest(BaseModel):
    path: str


class DetectedFileInfo(BaseModel):
    path: str
    detected_format: InputSourceType
    delimiter: str
    n_rows: int
    n_cols: int
    sample_columns: list[str]
    has_ensembl_versions: bool
    has_par_y: bool
    par_y_genes: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class TximportRequest(BaseModel):
    quant_dirs: dict[str, str]
    gtf_path: str
    counts_from_abundance: QuantMode = "lengthScaledTPM"
    strip_ensembl_version: bool = True
    species: Species = "human"
    sample_metadata: list[SampleMetadataRow] | None = None


class ImportMatrixRequest(BaseModel):
    counts_path: str
    metadata_path: str | None = None
    format_hint: InputSourceType | None = None
    species: Species = "human"
    strip_ensembl_version: bool = True


class ImportExternalDERequest(BaseModel):
    de_path: str
    heatmap_data_path: str | None = None
    treatment_label: str | None = None
    control_label: str | None = None
    species: Species = "human"
    strip_ensembl_version: bool = True


class LoadDemoRequest(BaseModel):
    variant: DemoVariant = "counts"


class ContrastOrientationCheck(BaseModel):
    verified: bool
    is_flipped: bool
    pearson_r: float
    spearman_rho: float
    n_genes_checked: int
    confidence: ContrastConfidence
    detected_treatment: str | None = None
    detected_control: str | None = None
    message: str


class DatasetSummary(BaseModel):
    dataset_id: str
    name: str
    source_type: InputSourceType
    species: Species
    n_genes_raw: int
    n_genes_after_hygiene: int
    duplicates_collapsed: int
    par_y_genes_preserved: list[str] = Field(default_factory=list)
    tx2gene_cache_hit: bool | None = None
    samples: list[SampleMetadataRow]
    conditions: list[str]
    batches: list[str] = Field(default_factory=list)
    factor_columns: list[str] = Field(default_factory=list)
    available_contrasts: list[ContrastSpec] = Field(default_factory=list)
    contrast_verification: ContrastOrientationCheck | None = None
    warnings: list[str] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)
    upstream_pipeline: UpstreamPipelineProvenance | None = None
    raw_fastq_paths: list[str] = Field(default_factory=list)
    fastq_md5s: dict[str, str] = Field(default_factory=dict)
    salmon_mapping_stats: list[SalmonSampleMappingStat] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Exploratory, Normalization & PCA
# ---------------------------------------------------------------------------


class ExploratoryRequest(BaseModel):
    dataset_id: str
    excluded_samples: list[str] = Field(default_factory=list)
    sample_metadata_overrides: list[SampleMetadataRow] | None = None
    min_count: int = 10
    min_samples: int = 2
    n_top_variable_genes: int = 500
    norm_method: NormMethod = "vst"
    n_pcs: int = 5
    cluster_distance: DistanceMetric = "euclidean"
    cluster_linkage: LinkageMethod = "average"


class PCAPoint(BaseModel):
    sample_id: str
    condition: str
    batch: str | None = None
    sex: str | None = None
    scores: list[float]
    library_size: float
    detected_genes: int


class PCAEllipse(BaseModel):
    group: str
    center_x: float
    center_y: float
    rx: float
    ry: float
    angle_deg: float
    confidence: float = 0.95


class FactorPCAnovaRow(BaseModel):
    factor: str
    pc: str
    f_stat: float
    p_value: float
    r_squared: float


class SampleDistanceHeatmap(BaseModel):
    sample_ids: list[str]
    matrix: list[list[float]]
    linkage_matrix: list[list[float]]
    leaf_order: list[int]


class ExploratoryResult(BaseModel):
    dataset_id: str
    n_genes_before_filter: int
    n_genes_after_filter: int
    norm_method: NormMethod
    size_factors: dict[str, float]
    pca_points: list[PCAPoint]
    variance_explained_ratio: list[float]
    ellipses_by_pc_pair: dict[str, list[PCAEllipse]]
    factor_anova: list[FactorPCAnovaRow]
    sample_distance_heatmap: SampleDistanceHeatmap
    insight_cards: list[InsightCard] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Differential Expression (PyDESeq2 Global & Pairwise)
# ---------------------------------------------------------------------------


class DeseqRequest(BaseModel):
    dataset_id: str
    contrast: ContrastSpec
    fit_mode: DeseqFitMode = "global"
    design_formula: str = "~ condition"
    excluded_samples: list[str] = Field(default_factory=list)
    sample_metadata_overrides: list[SampleMetadataRow] | None = None
    min_count: int = 10
    min_samples: int = 2
    alpha: float = 0.05
    lfc_threshold: float = 0.0
    display_lfc_cutoff: float = 1.0
    independent_filtering: bool = True
    cooks_filter: bool = True
    compute_shrinkage: bool = True
    flip_contrast: bool = False
    compute_diagnostics: bool = False
    engine: DeseqEngine = "pydeseq2"
    r_runtime: RRuntimeMode = "auto"
    r_docker_image: str | None = None


class FitModeSummary(BaseModel):
    fit_mode: DeseqFitMode
    design_formula: str
    samples_included: list[str]
    samples_excluded: list[str]
    n_samples_total: int
    n_treatment: int
    n_control: int
    n_genes_tested: int
    n_genes_filtered_low_count: int
    n_genes_filtered_independent: int
    lfc_threshold: float
    independent_filtering: bool
    shrinkage_method: str
    contrast_orientation_label: str


class DeseqGeneRow(BaseModel):
    gene_id: str
    symbol: str
    biotype: str | None = None
    description: str | None = None
    baseMean: float
    log2FoldChange: float
    log2FoldChange_shrunk: float | None = None
    lfcSE: float
    stat: float
    pvalue: float
    padj: float
    cooks_max: float | None = None
    dispersion: float | None = None
    pi_score: float
    direction: GeneDirection


class DeseqResult(BaseModel):
    analysis_id: str
    dataset_id: str
    contrast: ContrastSpec
    fit_summary: FitModeSummary
    alpha: float
    display_lfc_cutoff: float
    n_up: int
    n_down: int
    n_ns: int
    rows: list[DeseqGeneRow]
    contrast_verification: ContrastOrientationCheck | None = None
    insight_cards: list[InsightCard] = Field(default_factory=list)
    design_guardrails: DesignGuardrails | None = None
    diagnostics: DeseqDiagnosticsResult | None = None


# ---------------------------------------------------------------------------
# Clustered DEG Heatmap
# ---------------------------------------------------------------------------


class DegHeatmapRequest(BaseModel):
    dataset_id: str
    analysis_id: str | None = None
    top_n: int = 50
    rank_by: HeatmapRankingMethod = "padj"
    padj_cutoff: float = 0.05
    lfc_cutoff: float = 0.0
    use_shrunk_lfc: bool = False
    distance: DistanceMetric = "euclidean"
    linkage: LinkageMethod = "average"
    zscore_clip: float = 2.5
    custom_genes: list[str] | None = None
    excluded_samples: list[str] = Field(default_factory=list)


class DegHeatmapResult(BaseModel):
    gene_ids: list[str]
    symbols: list[str]
    sample_ids: list[str]
    sample_conditions: list[str]
    sample_batches: list[str | None]
    z_matrix: list[list[float]]
    raw_norm_matrix: list[list[float]]
    row_linkage: list[list[float]]
    col_linkage: list[list[float]]
    row_order: list[int]
    col_order: list[int]
    vlim: float


# ---------------------------------------------------------------------------
# GSEA (Validated fgsea-equivalent Multilevel Splitting)
# ---------------------------------------------------------------------------


class GseaCollection(BaseModel):
    id: str
    name: str
    species: Species
    source: str
    n_sets: int


class GseaRequest(BaseModel):
    dataset_id: str
    analysis_id: str
    collection_id: str = "human_hallmark"
    custom_gmt_path: str | None = None
    ranking_metric: GseaRankingMetric = "wald_stat"
    min_size: int = 15
    max_size: int = 500
    n_perm: int = 2000
    seed: int = 42
    padj_cutoff: float = 0.05


class GseaPathwayRow(BaseModel):
    pathway_id: str
    display_name: str
    collection_id: str
    size: int
    es: float
    nes: float
    pval: float
    padj: float
    leading_edge_count: int
    leading_edge_genes: list[str]
    direction: GseaDirection
    neg_log10_padj: float


class GseaMountainCurve(BaseModel):
    pathway_id: str
    display_name: str
    nes: float
    es: float
    pval: float
    padj: float
    n_ranked_genes: int
    curve_x: list[int]
    curve_y: list[float]
    hit_indices: list[int]
    hit_genes: list[str]
    leading_edge_indices: list[int]
    leading_edge_genes: list[str]
    peak_index: int
    peak_es: float
    ranked_metric_sampled_x: list[int]
    ranked_metric_sampled_y: list[float]


class GseaResult(BaseModel):
    gsea_id: str
    analysis_id: str
    collection_id: str
    ranking_metric: GseaRankingMetric
    seed: int
    n_perm: int
    n_ranked_genes: int
    n_pathways_tested: int
    n_significant: int
    contrast_orientation_label: str
    pathways: list[GseaPathwayRow]
    top_curves: dict[str, GseaMountainCurve]
    insight_cards: list[InsightCard] = Field(default_factory=list)


class GseaMountainRequest(BaseModel):
    gsea_id: str
    pathway_ids: list[str]


# ---------------------------------------------------------------------------
# Single / Multi-Gene Beeswarm Expression
# ---------------------------------------------------------------------------


class GeneExpressionRequest(BaseModel):
    dataset_id: str
    analysis_id: str | None = None
    genes: list[str]
    unit: ExpressionUnit = "vst"
    excluded_samples: list[str] = Field(default_factory=list)


class GeneSampleValue(BaseModel):
    sample_id: str
    condition: str
    batch: str | None = None
    value: float


class GeneGroupSummary(BaseModel):
    condition: str
    mean: float
    sd: float
    sem: float
    median: float
    n: int


class GenePairwiseStat(BaseModel):
    group1: str
    group2: str
    padj: float | None = None
    pvalue: float | None = None
    log2fc: float | None = None
    label: str


class SingleGeneExpression(BaseModel):
    gene_id: str
    symbol: str
    unit: ExpressionUnit
    samples: list[GeneSampleValue]
    group_summaries: list[GeneGroupSummary]
    pairwise_stats: list[GenePairwiseStat] = Field(default_factory=list)


class GeneExpressionResult(BaseModel):
    dataset_id: str
    unit: ExpressionUnit
    genes: list[SingleGeneExpression]


# ---------------------------------------------------------------------------
# Chart Style Config & Paper-Submission Exports
# ---------------------------------------------------------------------------


class ChartStyleConfig(BaseModel):
    theme: ChartThemeId = "nature_pubr"
    palette: PaletteId = "npg"
    colormap: ColormapId = "RdYlBu_r"
    journal_preset: JournalPresetId = "nature_1_5col"
    width_mm: float = 120.0
    height_mm: float = 90.0
    font_family: str = "Liberation Sans"
    axis_title_pt: float = 8.0
    tick_label_pt: float = 7.0
    axis_line_pt: float = 0.65
    colorblind_mode: ColorblindMode = "normal"
    show_panel_label: bool = True
    panel_label: str = "a"
    dpi: Literal[300, 600, 1200] = 600
    show_gridlines: bool = False
    legend_position: Literal["right", "top", "bottom", "none"] = "right"
    custom_title: str | None = None


class SubmissionExportRequest(BaseModel):
    dataset_id: str
    analysis_id: str | None = None
    gsea_id: str | None = None
    chart_type: AnyChartTypeId | None = None
    output_dir: str
    style: ChartStyleConfig | None = None
    custom_genes: list[str] | None = None


class SourceDataResponse(BaseModel):
    xlsx_path: str
    sheet_names: list[str]
    row_counts: dict[str, int]


class ManuscriptTextResponse(BaseModel):
    methods_text: str
    results_text: str
    figure_legend_text: str
    citations: list[str]


class CodeExportResponse(BaseModel):
    r_script: str
    python_script: str
    r_script_path: str | None = None
    python_script_path: str | None = None


class ProvenanceManifest(BaseModel):
    schema_version: str = "1.0.0"
    app_name: str = "SeqAnalyst"
    app_version: str = "1.0.0"
    created_at_utc: str
    dataset_name: str
    source_type: InputSourceType
    species: Species
    n_samples_total: int
    n_samples_active: int
    excluded_samples: list[str] = Field(default_factory=list)
    contrast: ContrastSpec | None = None
    contrast_orientation_label: str | None = None
    fit_mode: DeseqFitMode | None = None
    design_formula: str | None = None
    alpha: float | None = None
    lfc_threshold: float | None = None
    display_lfc_cutoff: float | None = None
    gsea_collection: str | None = None
    gsea_ranking_metric: GseaRankingMetric | None = None
    gsea_seed: int | None = None
    gsea_n_perm: int | None = None
    software_versions: dict[str, str] = Field(default_factory=dict)
    input_checksums_sha256: dict[str, str] = Field(default_factory=dict)
    cli_invocation: str | None = None
    health_score: float | None = None
    batch_variance_pct: float | None = None
    n_fragile_degs: int | None = None
    tf_activity_method: str | None = None
    upstream_pipeline: UpstreamPipelineProvenance | None = None
    raw_fastq_paths: list[str] = Field(default_factory=list)
    fastq_md5s: dict[str, str] = Field(default_factory=dict)
    salmon_mapping_stats: list[SalmonSampleMappingStat] = Field(default_factory=list)


class BatchExportRequest(BaseModel):
    dataset_id: str
    analysis_id: str | None = None
    gsea_id: str | None = None
    output_zip_path: str
    chart_svgs: dict[str, str] = Field(default_factory=dict)
    export_formats: list[Literal["svg", "pdf", "png"]] = Field(
        default_factory=lambda: ["svg", "pdf", "png"]
    )
    dpi: Literal[300, 600, 1200] = 600


class BatchExportResult(BaseModel):
    zip_path: str
    included_files: list[str]
    provenance: ProvenanceManifest


# ---------------------------------------------------------------------------
# Workspace Restore
# ---------------------------------------------------------------------------


class DeseqParamsState(BaseModel):
    fit_mode: DeseqFitMode = "global"
    design_formula: str = "~ condition"
    alpha: float = 0.05
    lfc_threshold: float = 0.0
    display_lfc_cutoff: float = 1.0
    independent_filtering: bool = True
    cooks_filter: bool = True
    compute_shrinkage: bool = True
    flip_contrast: bool = False
    compute_diagnostics: bool = False
    engine: DeseqEngine = "pydeseq2"
    r_runtime: RRuntimeMode = "auto"
    r_docker_image: str | None = None


class GseaParamsState(BaseModel):
    collection_id: str = "human_hallmark"
    ranking_metric: GseaRankingMetric = "wald_stat"
    min_size: int = 15
    max_size: int = 500
    n_perm: int = 2000
    seed: int = 42
    padj_cutoff: float = 0.05


class SeqAnalystWorkspaceFile(BaseModel):
    schema_version: str = "1.0.0"
    app_version: str = "1.0.0"
    saved_at_utc: str
    project_name: str
    dataset_summary: DatasetSummary | None = None
    sample_metadata: list[SampleMetadataRow] = Field(default_factory=list)
    active_contrast: ContrastSpec | None = None
    deseq_params: DeseqParamsState = Field(default_factory=DeseqParamsState)
    gsea_params: GseaParamsState = Field(default_factory=GseaParamsState)
    chart_styles: dict[ChartTypeId, ChartStyleConfig] = Field(default_factory=dict)
    selected_genes: list[str] = Field(default_factory=list)
    selected_pathways: list[str] = Field(default_factory=list)
    cached_exploratory: ExploratoryResult | None = None
    cached_deseq: DeseqResult | None = None
    cached_gsea: GseaResult | None = None
    cached_health_scorecard: HealthScorecardResult | None = None
    cached_mechanisms: MechanismsActivityResult | None = None
    cached_housekeeping: HousekeepingResult | None = None
    cached_shortlist: ValidationShortlistResult | None = None
    phase2_chart_styles: dict[Phase2ChartTypeId, ChartStyleConfig] = Field(default_factory=dict)
    multi_panel_layouts: list[MultiPanelLayoutSpec] = Field(default_factory=list)
    upstream_pipeline: UpstreamPipelineProvenance | None = None
    raw_fastq_paths: list[str] = Field(default_factory=list)
    fastq_md5s: dict[str, str] = Field(default_factory=dict)
    salmon_mapping_stats: list[SalmonSampleMappingStat] = Field(default_factory=list)
    upstream_pipeline_config: PipelineRunConfig | None = None
    phase3_chart_styles: dict[Phase3ChartTypeId, ChartStyleConfig] = Field(default_factory=dict)


class WorkspaceRestoreRequest(BaseModel):
    workspace: SeqAnalystWorkspaceFile


# ===========================================================================
# PHASE 2 SCHEMAS (R1 - R4)
# ===========================================================================

# ---------------------------------------------------------------------------
# R1: Dataset Health Scorecard, Sex Check, Contamination, Variance & LOO
# ---------------------------------------------------------------------------


class SexConcordanceRow(BaseModel):
    sample_id: str
    condition: str
    declared_sex: str | None = None
    inferred_sex: InferredSex
    xist_expr: float
    y_chr_expr: float
    sex_score: float
    concordant: bool
    swap_flag: bool
    flag_reason: str | None = None


class SexConcordanceSummary(BaseModel):
    evaluated: bool
    species_supported: bool
    xist_gene_found: bool
    y_markers_found: list[str] = Field(default_factory=list)
    n_male_inferred: int
    n_female_inferred: int
    n_unknown: int
    n_mismatches: int
    sex_imbalance_warning: str | None = None
    rows: list[SexConcordanceRow] = Field(default_factory=list)


class ContaminationSampleRow(BaseModel):
    sample_id: str
    condition: str
    total_counts: float
    detected_genes: int
    mt_pct: float
    rrna_pct: float
    hemoglobin_pct: float
    top5_pct: float
    top5_genes: list[str] = Field(default_factory=list)
    other_pct: float
    alerts: list[str] = Field(default_factory=list)


class ContaminationSummary(BaseModel):
    mean_mt_pct: float
    max_mt_pct: float
    mean_rrna_pct: float
    mean_hemoglobin_pct: float
    mean_top5_pct: float
    flagged_samples: list[str] = Field(default_factory=list)
    alerts: list[str] = Field(default_factory=list)
    rows: list[ContaminationSampleRow] = Field(default_factory=list)


class VariancePartitionFactorRow(BaseModel):
    factor: str
    mean_pct: float
    median_pct: float
    q25_pct: float
    q75_pct: float
    min_pct: float
    max_pct: float
    n_genes_evaluated: int


class VariancePartitioningResult(BaseModel):
    factors: list[VariancePartitionFactorRow] = Field(default_factory=list)
    per_factor_gene_pcts: dict[str, list[float]] = Field(default_factory=dict)
    batch_variance_pct: float
    condition_variance_pct: float
    residual_variance_pct: float
    add_batch_recommended: bool
    recommendation_message: str | None = None


class DesignGuardrails(BaseModel):
    design_formula: str
    design_full_rank: bool
    matrix_rank: int
    n_columns: int
    confounded_pairs: list[str] = Field(default_factory=list)
    min_group_size: int
    group_sizes: dict[str, int] = Field(default_factory=dict)
    low_replicate_warning: bool
    warnings: list[str] = Field(default_factory=list)


class LooFragileGeneRow(BaseModel):
    gene_id: str
    symbol: str
    full_log2fc: float
    full_padj: float
    cooks_max: float | None = None
    worst_dropped_sample: str
    loo_min_abs_log2fc: float
    loo_max_padj: float
    max_lfc_delta: float
    fragility_score: float
    breaks_significance: bool
    is_fragile: bool
    reason: str


class DispersionMeanPoint(BaseModel):
    gene_id: str
    symbol: str
    baseMean: float
    dispersion_raw: float
    dispersion_fitted: float
    dispersion_map: float


class CooksSampleBox(BaseModel):
    sample_id: str
    condition: str
    min: float
    q25: float
    median: float
    q75: float
    max: float
    n_outliers: int


class PvalueHistogramBin(BaseModel):
    bin_start: float
    bin_end: float
    count: int


class DeseqDiagnosticsRequest(BaseModel):
    dataset_id: str
    analysis_id: str
    top_n_loo: int = 50
    n_dispersion_points: int = 1500
    n_pval_bins: int = 20


class DeseqDiagnosticsResult(BaseModel):
    dataset_id: str
    analysis_id: str
    design_guardrails: DesignGuardrails
    n_genes_evaluated_loo: int
    n_fragile_degs: int
    fragile_degs: list[LooFragileGeneRow] = Field(default_factory=list)
    dispersion_points: list[DispersionMeanPoint] = Field(default_factory=list)
    cooks_boxes: list[CooksSampleBox] = Field(default_factory=list)
    cooks_threshold: float = 0.0
    pvalue_histogram: list[PvalueHistogramBin] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


class HealthScorecardRequest(BaseModel):
    dataset_id: str
    analysis_id: str | None = None
    excluded_samples: list[str] = Field(default_factory=list)
    sample_metadata_overrides: list[SampleMetadataRow] | None = None
    design_formula: str = "~ condition"
    n_top_variable_genes: int = 1000
    include_loo_fragility: bool = True


class HealthScorecardResult(BaseModel):
    dataset_id: str
    overall_status: Literal["pass", "warn", "fail"]
    health_score: float
    sex_concordance: SexConcordanceSummary
    contamination: ContaminationSummary
    variance_partitioning: VariancePartitioningResult
    design_guardrails: DesignGuardrails
    de_diagnostics: DeseqDiagnosticsResult | None = None
    insight_cards: list[InsightCard] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# R2: GSEA Redundancy Collapse, EnrichmentMap, cnetplot & ORA
# ---------------------------------------------------------------------------


class BiologicalTheme(BaseModel):
    theme_id: str
    theme_name: str
    representative_pathway_id: str
    representative_display_name: str
    nes: float
    padj: float
    direction: GseaDirection
    member_pathway_ids: list[str] = Field(default_factory=list)
    member_display_names: list[str] = Field(default_factory=list)
    n_members: int
    union_leading_edge_genes: list[str] = Field(default_factory=list)


class EnrichmentMapNode(BaseModel):
    pathway_id: str
    display_name: str
    nes: float
    padj: float
    neg_log10_padj: float
    size: int
    direction: GseaDirection
    theme_id: str
    theme_name: str
    is_representative: bool
    x: float
    y: float


class EnrichmentMapEdge(BaseModel):
    source: str
    target: str
    jaccard: float
    shared_genes: list[str] = Field(default_factory=list)
    n_shared: int


class CnetplotNode(BaseModel):
    id: str
    label: str
    node_type: Literal["pathway", "gene"]
    score: float
    padj: float
    degree: int
    x: float
    y: float


class CnetplotEdge(BaseModel):
    pathway_id: str
    gene_symbol: str
    log2fc: float


class GseaCollapseRequest(BaseModel):
    gsea_id: str
    padj_cutoff: float = 0.05
    jaccard_threshold: float = 0.50
    edge_min_jaccard: float = 0.20
    max_pathways: int = 40
    cnet_top_pathways: int = 8
    cnet_max_genes: int = 40


class GseaCollapseResult(BaseModel):
    gsea_id: str
    jaccard_threshold: float
    n_significant_input: int
    n_themes: int
    themes: list[BiologicalTheme] = Field(default_factory=list)
    enrichment_map_nodes: list[EnrichmentMapNode] = Field(default_factory=list)
    enrichment_map_edges: list[EnrichmentMapEdge] = Field(default_factory=list)
    cnet_nodes: list[CnetplotNode] = Field(default_factory=list)
    cnet_edges: list[CnetplotEdge] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


class OraRequest(BaseModel):
    dataset_id: str
    analysis_id: str
    collection_id: str = "human_hallmark"
    custom_gmt_path: str | None = None
    direction_filter: OraDirectionFilter = "All"
    alpha: float = 0.05
    lfc_cutoff: float = 1.0
    min_size: int = 10
    max_size: int = 500
    padj_cutoff: float = 0.05


class OraPathwayRow(BaseModel):
    pathway_id: str
    display_name: str
    collection_id: str
    direction_filter: OraDirectionFilter
    overlap_count: int
    pathway_size: int
    query_size: int
    background_size: int
    gene_ratio: float
    odds_ratio: float
    pval: float
    padj: float
    neg_log10_padj: float
    overlap_genes: list[str] = Field(default_factory=list)


class OraResult(BaseModel):
    ora_id: str
    analysis_id: str
    collection_id: str
    direction_filter: OraDirectionFilter
    n_query_genes: int
    n_background_genes: int
    n_pathways_tested: int
    n_significant: int
    pathways: list[OraPathwayRow] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# R2: Upstream TF, 14-Pathway Signaling, Cell-Type Composition, Co-Expression
# ---------------------------------------------------------------------------


class TfTargetEdge(BaseModel):
    target: str
    weight: float
    log2fc: float | None = None
    padj: float | None = None
    stat: float | None = None


class TfActivityRow(BaseModel):
    tf_name: str
    score: float
    pval: float
    padj: float
    n_targets: int
    n_targets_activated: int
    n_targets_repressed: int
    direction: Literal["Activated", "Repressed"]
    targets: list[TfTargetEdge] = Field(default_factory=list)


class SignalingActivityRow(BaseModel):
    pathway_name: str
    score: float
    pval: float
    padj: float
    n_targets: int
    direction: Literal["Activated", "Repressed"]
    top_contributing_genes: list[TfTargetEdge] = Field(default_factory=list)


class MechanismsActivityRequest(BaseModel):
    dataset_id: str
    analysis_id: str
    ranking_metric: Literal["wald_stat", "log2fc", "log2fc_shrunk"] = "wald_stat"
    min_targets: int = 5
    top_n_tfs: int = 20


class MechanismsActivityResult(BaseModel):
    dataset_id: str
    analysis_id: str
    species: Species
    method: str
    tf_activities: list[TfActivityRow] = Field(default_factory=list)
    signaling_activities: list[SignalingActivityRow] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


class CellTypeShiftRow(BaseModel):
    cell_type: str
    category: str
    n_markers_matched: int
    treatment_mean_score: float
    control_mean_score: float
    diff_score: float
    t_stat: float
    pval: float
    padj: float
    direction: Literal["Enriched", "Depleted", "Unchanged"]
    matched_markers: list[str] = Field(default_factory=list)


class CellTypeRequest(BaseModel):
    dataset_id: str
    contrast: ContrastSpec | None = None
    excluded_samples: list[str] = Field(default_factory=list)
    custom_signature_path: str | None = None
    method: Literal["zscore", "ssgsea", "nnls"] = "zscore"


class CellTypeResult(BaseModel):
    dataset_id: str
    method: str
    species: Species
    sample_ids: list[str] = Field(default_factory=list)
    sample_conditions: list[str] = Field(default_factory=list)
    cell_types: list[str] = Field(default_factory=list)
    score_matrix: list[list[float]] = Field(default_factory=list)
    shifts: list[CellTypeShiftRow] = Field(default_factory=list)
    nnls_fractions: dict[str, dict[str, float]] | None = None
    insight_cards: list[InsightCard] = Field(default_factory=list)


class CoexpressionModule(BaseModel):
    module_id: str
    module_name: str
    color_hex: str
    n_genes: int
    hub_genes: list[str] = Field(default_factory=list)
    genes: list[str] = Field(default_factory=list)
    top_enriched_term: str | None = None


class ModuleTraitCorrelationRow(BaseModel):
    module_id: str
    module_name: str
    trait: str
    correlation: float
    pvalue: float
    padj: float


class CoexpressionRequest(BaseModel):
    dataset_id: str
    excluded_samples: list[str] = Field(default_factory=list)
    n_top_genes: int = 1000
    soft_power: int = 6
    min_module_size: int = 20
    max_modules: int = 12


class CoexpressionResult(BaseModel):
    dataset_id: str
    n_genes_clustered: int
    soft_power: int
    modules: list[CoexpressionModule] = Field(default_factory=list)
    traits: list[str] = Field(default_factory=list)
    module_trait_rows: list[ModuleTraitCorrelationRow] = Field(default_factory=list)
    eigengene_sample_ids: list[str] = Field(default_factory=list)
    eigengene_matrix: list[list[float]] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# R2: Wet-Lab Validation Shortlist & RT-qPCR Housekeeping Stability Checker
# ---------------------------------------------------------------------------


class ValidationCandidateRow(BaseModel):
    rank: int
    gene_id: str
    symbol: str
    direction: Literal["Up", "Down"]
    log2FoldChange: float
    padj: float
    baseMean: float
    mean_tpm: float | None = None
    within_group_cv_pct: float
    cooks_max: float | None = None
    is_fragile: bool
    consistency_score: float
    expressibility_score: float
    centrality_score: float
    composite_score: float
    functional_classes: list[str] = Field(default_factory=list)
    supporting_pathways_or_tfs: list[str] = Field(default_factory=list)
    rationale: str


class ValidationShortlistRequest(BaseModel):
    dataset_id: str
    analysis_id: str
    gsea_id: str | None = None
    top_n: int = 25
    min_base_mean: float = 50.0
    min_tpm: float = 5.0
    alpha: float = 0.05
    lfc_cutoff: float = 1.0
    functional_filter: list[str] = Field(default_factory=list)
    exclude_fragile: bool = True


class ValidationShortlistResult(BaseModel):
    dataset_id: str
    analysis_id: str
    n_candidates_evaluated: int
    candidates: list[ValidationCandidateRow] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


class HousekeepingGeneRow(BaseModel):
    gene_id: str
    symbol: str
    found_in_dataset: bool
    mean_expression: float
    overall_cv_pct: float
    within_group_cv_pct: float
    abs_log2fc: float
    log2fc: float
    padj: float
    stability_score: float
    rank: int
    is_stable: bool
    status: Literal["Recommended", "Acceptable", "Unstable"]
    warning_message: str | None = None


class HousekeepingRequest(BaseModel):
    dataset_id: str
    analysis_id: str | None = None
    custom_candidates: list[str] = Field(default_factory=list)
    cv_warning_threshold_pct: float = 15.0
    lfc_warning_threshold: float = 0.5
    padj_warning_threshold: float = 0.05


class HousekeepingResult(BaseModel):
    dataset_id: str
    species: Species
    recommended_controls: list[str] = Field(default_factory=list)
    unstable_controls: list[str] = Field(default_factory=list)
    rows: list[HousekeepingGeneRow] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# R3: Multi-Contrast 4-Quadrant Scatter, Venn/UpSet Overlaps & Multi-Panel Layouts
# ---------------------------------------------------------------------------


class QuadrantGenePoint(BaseModel):
    gene_id: str
    symbol: str
    lfc_a: float
    lfc_b: float
    padj_a: float
    padj_b: float
    category: QuadrantCategory
    is_rescued: bool
    is_concordant: bool


class QuadrantCompareRequest(BaseModel):
    dataset_id: str
    analysis_id_a: str
    analysis_id_b: str
    alpha: float = 0.05
    lfc_cutoff: float = 1.0
    use_shrunk_lfc: bool = False
    top_n_labels: int = 16


class QuadrantCompareResult(BaseModel):
    dataset_id: str
    analysis_id_a: str
    analysis_id_b: str
    contrast_a_label: str
    contrast_b_label: str
    n_shared_genes: int
    pearson_r: float
    pearson_p: float
    spearman_rho: float
    counts_by_category: dict[str, int] = Field(default_factory=dict)
    points: list[QuadrantGenePoint] = Field(default_factory=list)
    suggested_labels: list[str] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


class OverlapIntersectionBucket(BaseModel):
    bucket_id: str
    contrast_names: list[str] = Field(default_factory=list)
    binary_mask: list[int] = Field(default_factory=list)
    count: int
    genes: list[str] = Field(default_factory=list)


class ContrastOverlapRequest(BaseModel):
    dataset_id: str
    analysis_ids: list[str]
    direction_filter: OraDirectionFilter = "All"
    alpha: float = 0.05
    lfc_cutoff: float = 1.0


class ContrastOverlapResult(BaseModel):
    dataset_id: str
    contrast_labels: list[str] = Field(default_factory=list)
    direction_filter: OraDirectionFilter
    set_sizes: dict[str, int] = Field(default_factory=dict)
    total_unique_degs: int
    buckets: list[OverlapIntersectionBucket] = Field(default_factory=list)
    insight_cards: list[InsightCard] = Field(default_factory=list)


class MultiPanelPanelSlot(BaseModel):
    slot_id: str
    panel_tag: str
    chart_type: AnyChartTypeId
    title_override: str | None = None
    x_mm: float
    y_mm: float
    width_mm: float
    height_mm: float
    style_override: dict[str, Any] | None = None


class MultiPanelLayoutSpec(BaseModel):
    layout_id: str
    name: str
    journal_preset: JournalPresetId = "nature_2col"
    canvas_width_mm: float = 183.0
    canvas_height_mm: float = 140.0
    palette: PaletteId = "npg"
    theme: ChartThemeId = "nature_pubr"
    colorblind_mode: ColorblindMode = "normal"
    dpi: Literal[300, 600, 1200] = 600
    panel_tag_style: Literal["lower_bold", "upper_bold"] = "lower_bold"
    panels: list[MultiPanelPanelSlot] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# R4: Supplementary Workbook, GEO Prep Pack, Layout Source Data, Reviewer #2 & CLI
# ---------------------------------------------------------------------------


class SupplementaryExportRequest(BaseModel):
    dataset_id: str
    analysis_ids: list[str] = Field(default_factory=list)
    gsea_id: str | None = None
    output_path: str
    include_health_qc: bool = True
    include_mechanisms: bool = True
    include_validation: bool = True


class SupplementaryExportResult(BaseModel):
    xlsx_path: str
    sheet_names: list[str] = Field(default_factory=list)
    row_counts: dict[str, int] = Field(default_factory=dict)


class GeoPackExportRequest(BaseModel):
    dataset_id: str
    output_dir: str
    series_title: str | None = None
    organism: str | None = None
    raw_fastq_paths: list[str] = Field(default_factory=list)


class GeoPackExportResult(BaseModel):
    output_dir: str
    processed_counts_path: str
    processed_tpm_path: str | None = None
    md5_table_path: str
    metadata_xlsx_path: str
    included_files: list[str] = Field(default_factory=list)


class LayoutSourceDataRequest(BaseModel):
    dataset_id: str
    analysis_id: str | None = None
    gsea_id: str | None = None
    output_path: str
    layout: MultiPanelLayoutSpec
    analysis_id_b: str | None = None
    custom_genes: list[str] = Field(default_factory=list)


class ReviewerDefensePoint(BaseModel):
    topic: str
    reviewer_concern: str
    response_text: str
    evidence_metrics: dict[str, str] = Field(default_factory=dict)
    status: Literal["strong", "caution", "action_needed"]


class ReviewerDefenseRequest(BaseModel):
    dataset_id: str
    analysis_id: str | None = None
    gsea_id: str | None = None
    repository_accession: str | None = None


class ReviewerDefenseResponse(BaseModel):
    dataset_id: str
    defense_points: list[ReviewerDefensePoint] = Field(default_factory=list)
    data_availability_text: str
    code_availability_text: str
    combined_markdown: str


class BatchCliConfig(BaseModel):
    counts_path: str | None = None
    de_path: str | None = None
    design_path: str | None = None
    species: Species = "human"
    design_formula: str = "~ condition"
    fit_mode: DeseqFitMode = "global"
    contrast_treatment: str | None = None
    contrast_control: str | None = None
    alpha: float = 0.05
    lfc_cutoff: float = 1.0
    collections: list[str] = Field(default_factory=lambda: ["human_hallmark"])
    rank_by: Literal["stat", "lfc", "wald_stat", "log2fc"] = "stat"
    formats: list[Literal["svg", "pdf", "png"]] = Field(
        default_factory=lambda: ["svg", "pdf", "png"]
    )
    dpi: Literal[300, 600, 1200] = 600
    width_mm: float = 120.0
    height_mm: float = 90.0
    seed: int = 42
    output_dir: str


class BatchCliReport(BaseModel):
    output_dir: str
    generated_files: list[str] = Field(default_factory=list)
    supplementary_xlsx_path: str | None = None
    provenance_path: str
    provenance: ProvenanceManifest
    n_contrasts_run: int
    n_gsea_collections_run: int


# ===========================================================================
# PHASE 3 SCHEMAS (Upstream Nextflow DSL2 / nf-core, Env Doctor, R Bridge)
# ===========================================================================


class SalmonParams(BaseModel):
    alignmentMode: Literal["selective", "sketch"] = "selective"
    kmerSize: int = 31
    gcBias: bool = True
    seqBias: bool = True
    libType: SalmonLibType = "A"
    numBootstraps: int = 0
    minScoreFraction: float = 0.65
    ramLimitGb: float | None = None
    decoyAware: bool = True
    gencodeHeaders: bool = False
    deterministicRad: bool = True


class NfCoreParams(BaseModel):
    release: str = "3.x"
    aligner: Literal["star_salmon", "salmon"] = "star_salmon"
    pseudoAligner: Literal["salmon"] = "salmon"
    skipAlignment: bool = False
    extraSalmonArgs: str = ""


class SamplesheetRow(BaseModel):
    sample: str
    fastq_1: str
    fastq_2: str = ""
    strandedness: Strandedness = "auto"
    condition: str | None = None
    batch: str | None = None
    sex: InferredSex | None = None
    md5_1: str | None = None
    md5_2: str | None = None


class ToolProbeStatus(BaseModel):
    name: str
    available: bool
    ready: bool
    version: str | None = None
    path: str | None = None
    details: str | None = None
    guidance: str | None = None


class Wsl2ProbeStatus(BaseModel):
    applicable: bool = False
    available: bool = False
    distros: list[str] = Field(default_factory=list)
    defaultDistro: str | None = None
    nextflowInWsl: bool = False
    nextflowVersion: str | None = None
    details: str | None = None


class EnvironmentDoctorReport(BaseModel):
    platform: str
    checkedAtUtc: str
    cpuCount: int
    totalRamMb: int
    docker: ToolProbeStatus
    podman: ToolProbeStatus
    singularity: ToolProbeStatus
    apptainer: ToolProbeStatus
    conda: ToolProbeStatus
    mamba: ToolProbeStatus
    nextflow: ToolProbeStatus
    java: ToolProbeStatus
    r_bioconductor: ToolProbeStatus
    wsl2: Wsl2ProbeStatus
    seqanalystImageAvailable: bool = False
    directDockerAvailable: bool = False
    recommendedProfile: ContainerProfile | None = None
    availableProfiles: list[ContainerProfile] = Field(default_factory=list)
    rPackages: dict[str, bool] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)


class Wsl2PathTranslationResult(BaseModel):
    inputPath: str
    translatedPath: str
    direction: Literal["win_to_wsl", "wsl_to_win"]
    valid: bool
    error: str | None = None


class FastqPairRow(BaseModel):
    sample_id: str
    fastq_1: str
    fastq_2: str = ""
    read_type: Literal["PE", "SE"]
    lane: str | None = None
    condition: str = "Control"
    batch: str | None = None
    sex: InferredSex | None = None
    strandedness: Strandedness = "auto"
    size_bytes_1: int | None = None
    size_bytes_2: int | None = None
    md5_1: str | None = None
    md5_2: str | None = None
    warnings: list[str] = Field(default_factory=list)


class FastqScanResult(BaseModel):
    rows: list[FastqPairRow] = Field(default_factory=list)
    orphans: list[str] = Field(default_factory=list)
    unrecognized_files: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    detected_read_type: Literal["PE", "SE", "MIXED", "EMPTY"]
    valid: bool


class FastqMd5Result(BaseModel):
    checksums: dict[str, str] = Field(default_factory=dict)
    missing_paths: list[str] = Field(default_factory=list)
    computed_at_utc: str


class ResourcePlanRequest(BaseModel):
    cpuBudget: int
    ramBudgetMb: int
    nFiles: int
    ramLimitGb: float | None = None


class ResourcePlan(BaseModel):
    cpuBudget: int
    ramBudgetMb: int
    nFiles: int
    fastqcThreads: int
    fastqcMemoryMb: int
    fastpThreads: int
    salmonThreads: int
    overlapFastqcWithSalmon: bool
    notes: list[str] = Field(default_factory=list)


class ReferenceBundleSpec(BaseModel):
    id: str
    name: str
    species: Literal["human", "mouse"]
    assembly: str
    source: Literal["gencode", "ensembl"]
    release: str
    fasta_url: str
    gtf_url: str
    checksum_url: str
    fasta_filename: str
    gtf_filename: str
    expected_fasta_md5: str | None = None
    expected_gtf_md5: str | None = None
    gencode_headers: bool = False
    approx_size_mb: float = 0.0


class ReferenceDownloadRequest(BaseModel):
    bundle_id: str
    dest_dir: str
    verify_checksum: bool = True


class ReferenceDownloadProgress(BaseModel):
    job_id: str
    bundle_id: str | None = None
    stage: Literal[
        "downloading_fasta",
        "downloading_gtf",
        "verifying_checksum",
        "building_index",
        "done",
        "error",
    ]
    file_name: str | None = None
    bytes_downloaded: int = 0
    total_bytes: int | None = None
    percent: float = 0.0
    speed_mb_s: float | None = None
    eta_seconds: float | None = None
    message: str
    fasta_path: str | None = None
    gtf_path: str | None = None
    index_dir: str | None = None
    error: str | None = None


class Tx2GeneCacheCheckRequest(BaseModel):
    gtf_path: str
    cache_dir: str | None = None


class Tx2GeneCacheStatus(BaseModel):
    gtf_path: str
    gtf_exists: bool
    gtf_size_bytes: int = 0
    gtf_mtime_ns: int = 0
    cache_hit: bool = False
    cache_path: str | None = None
    n_transcripts: int | None = None
    n_genes: int | None = None
    gencode_headers_detected: bool | None = None
    message: str


class SalmonIndexRequest(BaseModel):
    fasta_path: str
    output_index_dir: str
    decoy_fasta_path: str | None = None
    decoys_txt_path: str | None = None
    kmer_size: int = 31
    gencode_headers: bool = False
    threads: int = 4
    ram_limit_gb: float | None = None
    profile: ContainerProfile = "docker"
    docker_image: str | None = None


class SalmonIndexResult(BaseModel):
    ok: bool
    index_dir: str
    kmer_size: int
    decoy_aware: bool
    gencode_headers: bool
    elapsed_seconds: float
    files_present: list[str] = Field(default_factory=list)
    error: str | None = None


class PipelineStageStatus(BaseModel):
    sample_id: str
    stage: Literal[
        "queued",
        "fastqc",
        "fastp",
        "salmon_index",
        "salmon_quant",
        "tximport",
        "multiqc",
        "done",
        "failed",
        "cached",
    ]
    status: Literal["pending", "running", "completed", "failed", "cached"]
    progress_pct: float | None = None
    message: str | None = None


class PipelineTelemetryPoint(BaseModel):
    run_id: str
    timestamp_utc: str
    stage: str
    active_sample: str | None = None
    cpu_pct: float
    ram_used_mb: float
    ram_limit_mb: float
    completed_samples: int
    total_samples: int
    stage_statuses: list[PipelineStageStatus] = Field(default_factory=list)


class PipelineLogEntry(BaseModel):
    run_id: str
    timestamp_utc: str
    stream: Literal["stdout", "stderr", "system"]
    stage: str | None = None
    line: str


class ExecutionTraceEntry(BaseModel):
    task_id: str
    hash: str
    native_id: str | None = None
    name: str
    status: str
    exit: str | None = None
    submit: str | None = None
    duration: str | None = None
    realtime: str | None = None
    duration_seconds: float | None = None
    realtime_seconds: float | None = None
    pct_cpu: float | None = None
    peak_rss: str | None = None
    peak_rss_mb: float | None = None
    peak_vmem: str | None = None
    peak_vmem_mb: float | None = None


class SalmonSampleMappingStat(BaseModel):
    sample_id: str
    condition: str | None = None
    num_processed: int
    num_mapped: int
    percent_mapped: float
    num_decoy_fragments: int | None = None
    percent_trimmed: float | None = None
    raw_reads: int | None = None
    trimmed_reads: int | None = None
    library_type: str | None = None
    salmon_version: str | None = None
    gc_bias: bool | None = None
    seq_bias: bool | None = None


class PipelineRunConfig(BaseModel):
    run_id: str
    project_name: str
    mode: PipelineMode = "salmonflow_dsl2"
    profile: ContainerProfile = "docker"
    species: Literal["human", "mouse"] = "human"
    samples: list[FastqPairRow] = Field(default_factory=list)
    fasta_path: str | None = None
    gtf_path: str | None = None
    salmon_index_dir: str | None = None
    decoys_path: str | None = None
    outdir: str
    work_dir: str | None = None
    salmon: SalmonParams = Field(default_factory=SalmonParams)
    nfcore: NfCoreParams = Field(default_factory=NfCoreParams)
    cpu_budget: int = 4
    ram_budget_mb: int = 8192
    resume: bool = False
    dry_run: bool = False
    docker_image: str | None = None
    use_wsl2: bool = False
    wsl2_distro: str | None = None


class PipelineRunSummary(BaseModel):
    run_id: str
    mode: PipelineMode
    profile: ContainerProfile
    status: Literal["idle", "running", "completed", "failed", "cancelled"]
    started_at_utc: str | None = None
    finished_at_utc: str | None = None
    outdir: str
    samplesheet_path: str | None = None
    params_json_path: str | None = None
    nextflow_config_path: str | None = None
    multiqc_report_path: str | None = None
    execution_trace_path: str | None = None
    cpu_usage_csv_path: str | None = None
    run_summary_log_path: str | None = None
    merged_counts_path: str | None = None
    merged_tpm_path: str | None = None
    quant_dirs: dict[str, str] = Field(default_factory=dict)
    stage_statuses: list[PipelineStageStatus] = Field(default_factory=list)
    trace_entries: list[ExecutionTraceEntry] = Field(default_factory=list)
    mapping_stats: list[SalmonSampleMappingStat] = Field(default_factory=list)
    resource_plan: ResourcePlan | None = None
    launch_command: str | None = None
    exit_code: int | None = None
    error: str | None = None


class PipelineStatusEvent(BaseModel):
    run_id: str
    status: Literal["running", "completed", "failed", "cancelled"]
    summary: PipelineRunSummary | None = None
    error: str | None = None


class MultiqcReadResult(BaseModel):
    found: bool
    path: str | None = None
    html: str | None = None
    size_bytes: int | None = None
    error: str | None = None


class RBridgeStatusResponse(BaseModel):
    available: bool
    mode: Literal["none", "local_r", "docker_r"]
    r_version: str | None = None
    packages: dict[str, bool] = Field(default_factory=dict)
    docker_image: str | None = None
    message: str


class PipelineRunImportRequest(BaseModel):
    output_dir: str
    mode: PipelineMode | None = None
    gtf_path: str | None = None
    species: Species = "human"
    counts_from_abundance: QuantMode = "lengthScaledTPM"
    strip_ensembl_version: bool = True
    sample_metadata: list[SampleMetadataRow] | None = None
    raw_fastq_paths: list[str] = Field(default_factory=list)
    fastq_md5s: dict[str, str] = Field(default_factory=dict)
    pipeline_config: PipelineRunConfig | None = None


class NextflowBundleExportRequest(BaseModel):
    dataset_id: str
    output_dir: str | None = None
    mode: PipelineMode = "salmonflow_dsl2"
    profile: ContainerProfile = "docker"
    pipeline_config: PipelineRunConfig | None = None


class NextflowBundleExportResponse(BaseModel):
    samplesheet_csv: str
    params_json: str
    nextflow_config: str
    launch_command: str
    written_files: list[str] = Field(default_factory=list)


class UpstreamPipelineProvenance(BaseModel):
    mode: PipelineMode | Literal["direct_docker"]
    profile: ContainerProfile
    tool_versions: dict[str, str] = Field(default_factory=dict)
    salmon_params: SalmonParams | None = None
    nfcore_params: NfCoreParams | None = None
    reference_fasta: str | None = None
    reference_gtf: str | None = None
    salmon_index: str | None = None
    mapping_stats: list[SalmonSampleMappingStat] = Field(default_factory=list)
    fastq_md5s: dict[str, str] = Field(default_factory=dict)
    multiqc_report_path: str | None = None
    execution_trace_path: str | None = None
    launch_command: str | None = None
    r_bridge_used: bool = False
    r_bridge_mode: Literal["none", "local_r", "docker_r"] | None = None


class SalmonMappingChartOptions(BaseModel):
    warning_threshold_pct: float = 70.0
    low_threshold_pct: float = 50.0
    show_read_counts: bool = True
    sort_by: Literal["sample", "percent_mapped"] = "sample"


# Resolve forward references across Phase 1 <-> Phase 2 <-> Phase 3 schemas
DatasetSummary.model_rebuild()
DeseqResult.model_rebuild()
ProvenanceManifest.model_rebuild()
BatchCliReport.model_rebuild()
SeqAnalystWorkspaceFile.model_rebuild()


# Allow `from seqanalyst_engine.schemas import *` without leaking typing helpers
__all__ = [name for name in globals() if not name.startswith("_") and name != "Any"]
