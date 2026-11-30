"""
In-memory thread-safe session & analysis registry for SeqAnalyst.

Holds loaded datasets (counts/TPM/length matrices, metadata, external DE tables),
cached exploratory normalizations, DESeq2 results + fitted matrices, and GSEA
results + full Mountain curve coordinates.
"""

from __future__ import annotations

import threading
import uuid
from dataclasses import dataclass, field

import pandas as pd

from seqanalyst_engine.schemas import (
    CellTypeResult,
    CoexpressionResult,
    ContrastOrientationCheck,
    ContrastSpec,
    DatasetSummary,
    DeseqDiagnosticsResult,
    DeseqResult,
    ExploratoryResult,
    GseaCollapseResult,
    GseaMountainCurve,
    GseaResult,
    HealthScorecardResult,
    HousekeepingResult,
    InputSourceType,
    MechanismsActivityResult,
    OraResult,
    PipelineRunConfig,
    SalmonSampleMappingStat,
    SampleMetadataRow,
    SeqAnalystWorkspaceFile,
    Species,
    UpstreamPipelineProvenance,
    ValidationShortlistResult,
)


@dataclass
class StoredDataset:
    dataset_id: str
    name: str
    source_type: InputSourceType
    species: Species
    samples: list[SampleMetadataRow]
    counts_df: pd.DataFrame | None = None  # genes x samples (float/int)
    abundance_tpm_df: pd.DataFrame | None = None  # genes x samples (TPM)
    avg_length_df: pd.DataFrame | None = None  # genes x samples (effective length)
    raw_counts_df: pd.DataFrame | None = None  # unscaled raw counts (e.g. tximport NumReads)
    counts_scaling_mode: str | None = None  # e.g. "lengthScaledTPM", "scaledTPM", "counts"
    quant_dirs: dict[str, str] | None = None
    gtf_path: str | None = None
    external_de_df: pd.DataFrame | None = None  # canonical DE columns
    external_norm_df: pd.DataFrame | None = None  # optional sample expression from DE/heatmap CSV
    n_genes_raw: int = 0
    n_genes_after_hygiene: int = 0
    duplicates_collapsed: int = 0
    par_y_genes_preserved: list[str] = field(default_factory=list)
    tx2gene_cache_hit: bool | None = None
    available_contrasts: list[ContrastSpec] = field(default_factory=list)
    contrast_verification: ContrastOrientationCheck | None = None
    warnings: list[str] = field(default_factory=list)
    input_checksums_sha256: dict[str, str] = field(default_factory=dict)
    default_analysis_id: str | None = None
    upstream_pipeline: UpstreamPipelineProvenance | None = None
    raw_fastq_paths: list[str] = field(default_factory=list)
    fastq_md5s: dict[str, str] = field(default_factory=dict)
    salmon_mapping_stats: list[SalmonSampleMappingStat] = field(default_factory=list)
    upstream_pipeline_config: PipelineRunConfig | None = None


@dataclass
class StoredExploratory:
    result: ExploratoryResult
    norm_counts_df: pd.DataFrame  # genes x samples (DESeq2 median-of-ratios)
    vst_df: pd.DataFrame  # genes x samples (VST or log2_norm/log2_cpm)
    log2_cpm_df: pd.DataFrame  # genes x samples


@dataclass
class StoredDeseqAnalysis:
    result: DeseqResult
    request_snapshot: dict
    norm_counts_df: pd.DataFrame | None = None  # genes x samples
    vst_df: pd.DataFrame | None = None  # genes x samples
    cooks_df: pd.DataFrame | None = None  # genes x samples
    dispersion_df: pd.DataFrame | None = None  # index=gene_id, cols: baseMean, raw, fitted, map
    included_counts_df: pd.DataFrame | None = None  # genes x samples int counts
    meta_df: pd.DataFrame | None = None
    clean_design: str | None = None
    contrast_args: tuple[str, str, str] | None = None
    size_factors: pd.Series | None = None
    design_matrix: pd.DataFrame | None = None


@dataclass
class StoredGseaAnalysis:
    result: GseaResult
    all_curves: dict[str, GseaMountainCurve] = field(default_factory=dict)


class SessionRegistry:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.datasets: dict[str, StoredDataset] = {}
        self.exploratory: dict[str, StoredExploratory] = {}  # keyed by dataset_id (latest)
        self.deseq_analyses: dict[str, StoredDeseqAnalysis] = {}
        self.gsea_results: dict[str, StoredGseaAnalysis] = {}
        # Phase 2 caches (thread-safe via self._lock)
        self.health_scorecards: dict[str, HealthScorecardResult] = {}  # dataset_id -> latest
        self.deseq_diagnostics: dict[str, DeseqDiagnosticsResult] = {}  # analysis_id -> diag
        self.gsea_collapses: dict[str, GseaCollapseResult] = {}  # gsea_id -> collapse
        self.ora_results: dict[str, OraResult] = {}  # ora_id -> result
        self.mechanisms_activity: dict[str, MechanismsActivityResult] = {}  # analysis_id -> act
        self.celltype_results: dict[str, CellTypeResult] = {}  # dataset_id -> result
        self.coexpression_results: dict[str, CoexpressionResult] = {}  # dataset_id -> result
        self.validation_shortlists: dict[str, ValidationShortlistResult] = {}  # analysis_id -> result
        self.housekeeping_results: dict[str, HousekeepingResult] = {}  # dataset_id -> result

    @staticmethod
    def new_id(prefix: str) -> str:
        return f"{prefix}_{uuid.uuid4().hex[:12]}"

    def put_dataset(self, ds: StoredDataset) -> StoredDataset:
        with self._lock:
            self.datasets[ds.dataset_id] = ds
            return ds

    def get_dataset(self, dataset_id: str) -> StoredDataset:
        with self._lock:
            if dataset_id not in self.datasets:
                raise KeyError(f"Unknown dataset_id: {dataset_id!r}")
            return self.datasets[dataset_id]

    def put_exploratory(self, dataset_id: str, exp: StoredExploratory) -> StoredExploratory:
        with self._lock:
            self.exploratory[dataset_id] = exp
            return exp

    def get_exploratory(self, dataset_id: str) -> StoredExploratory | None:
        with self._lock:
            return self.exploratory.get(dataset_id)

    def put_deseq(self, analysis: StoredDeseqAnalysis) -> StoredDeseqAnalysis:
        with self._lock:
            self.deseq_analyses[analysis.result.analysis_id] = analysis
            return analysis

    def get_deseq(self, analysis_id: str) -> StoredDeseqAnalysis:
        with self._lock:
            if analysis_id not in self.deseq_analyses:
                raise KeyError(f"Unknown analysis_id: {analysis_id!r}")
            return self.deseq_analyses[analysis_id]

    def put_gsea(self, gsea: StoredGseaAnalysis) -> StoredGseaAnalysis:
        with self._lock:
            self.gsea_results[gsea.result.gsea_id] = gsea
            return gsea

    def get_gsea(self, gsea_id: str) -> StoredGseaAnalysis:
        with self._lock:
            if gsea_id not in self.gsea_results:
                raise KeyError(f"Unknown gsea_id: {gsea_id!r}")
            return self.gsea_results[gsea_id]

    def put_health_scorecard(self, dataset_id: str, res: HealthScorecardResult) -> HealthScorecardResult:
        with self._lock:
            self.health_scorecards[dataset_id] = res
            return res

    def get_health_scorecard(self, dataset_id: str) -> HealthScorecardResult | None:
        with self._lock:
            return self.health_scorecards.get(dataset_id)

    def put_deseq_diagnostics(self, analysis_id: str, res: DeseqDiagnosticsResult) -> DeseqDiagnosticsResult:
        with self._lock:
            self.deseq_diagnostics[analysis_id] = res
            return res

    def get_deseq_diagnostics(self, analysis_id: str) -> DeseqDiagnosticsResult | None:
        with self._lock:
            return self.deseq_diagnostics.get(analysis_id)

    def put_gsea_collapse(self, gsea_id: str, res: GseaCollapseResult) -> GseaCollapseResult:
        with self._lock:
            self.gsea_collapses[gsea_id] = res
            return res

    def get_gsea_collapse(self, gsea_id: str) -> GseaCollapseResult | None:
        with self._lock:
            return self.gsea_collapses.get(gsea_id)

    def put_ora(self, res: OraResult) -> OraResult:
        with self._lock:
            self.ora_results[res.ora_id] = res
            return res

    def put_mechanisms_activity(self, analysis_id: str, res: MechanismsActivityResult) -> MechanismsActivityResult:
        with self._lock:
            self.mechanisms_activity[analysis_id] = res
            return res

    def get_mechanisms_activity(self, analysis_id: str) -> MechanismsActivityResult | None:
        with self._lock:
            return self.mechanisms_activity.get(analysis_id)

    def put_celltype(self, dataset_id: str, res: CellTypeResult) -> CellTypeResult:
        with self._lock:
            self.celltype_results[dataset_id] = res
            return res

    def get_celltype(self, dataset_id: str) -> CellTypeResult | None:
        with self._lock:
            return self.celltype_results.get(dataset_id)

    def put_coexpression(self, dataset_id: str, res: CoexpressionResult) -> CoexpressionResult:
        with self._lock:
            self.coexpression_results[dataset_id] = res
            return res

    def get_coexpression(self, dataset_id: str) -> CoexpressionResult | None:
        with self._lock:
            return self.coexpression_results.get(dataset_id)

    def put_validation_shortlist(self, analysis_id: str, res: ValidationShortlistResult) -> ValidationShortlistResult:
        with self._lock:
            self.validation_shortlists[analysis_id] = res
            return res

    def get_validation_shortlist(self, analysis_id: str) -> ValidationShortlistResult | None:
        with self._lock:
            return self.validation_shortlists.get(analysis_id)

    def put_housekeeping(self, dataset_id: str, res: HousekeepingResult) -> HousekeepingResult:
        with self._lock:
            self.housekeeping_results[dataset_id] = res
            return res

    def get_housekeeping(self, dataset_id: str) -> HousekeepingResult | None:
        with self._lock:
            return self.housekeeping_results.get(dataset_id)

    def restore_from_workspace(self, workspace: SeqAnalystWorkspaceFile) -> DatasetSummary | None:
        """Re-hydrate dataset, exploratory, DESeq2, and GSEA state from a `.seqanalyst` file."""
        with self._lock:
            summary = workspace.dataset_summary
            if summary is None:
                return None

            # Reconstruct StoredDataset
            samples = workspace.sample_metadata or summary.samples
            upstream_pipeline = workspace.upstream_pipeline or summary.upstream_pipeline
            raw_fastq_paths = list(workspace.raw_fastq_paths or summary.raw_fastq_paths or [])
            fastq_md5s = dict(workspace.fastq_md5s or summary.fastq_md5s or {})
            salmon_mapping_stats = list(
                workspace.salmon_mapping_stats or summary.salmon_mapping_stats or []
            )
            upstream_pipeline_config = workspace.upstream_pipeline_config
            gtf_path = (
                upstream_pipeline_config.gtf_path
                if upstream_pipeline_config and upstream_pipeline_config.gtf_path
                else (upstream_pipeline.reference_gtf if upstream_pipeline else None)
            )
            ds = StoredDataset(
                dataset_id=summary.dataset_id,
                name=summary.name,
                source_type=summary.source_type,
                species=summary.species,
                samples=samples,
                gtf_path=gtf_path,
                n_genes_raw=summary.n_genes_raw,
                n_genes_after_hygiene=summary.n_genes_after_hygiene,
                duplicates_collapsed=summary.duplicates_collapsed,
                par_y_genes_preserved=list(summary.par_y_genes_preserved),
                tx2gene_cache_hit=summary.tx2gene_cache_hit,
                available_contrasts=list(summary.available_contrasts),
                contrast_verification=summary.contrast_verification,
                warnings=list(summary.warnings),
                upstream_pipeline=upstream_pipeline,
                raw_fastq_paths=raw_fastq_paths,
                fastq_md5s=fastq_md5s,
                salmon_mapping_stats=salmon_mapping_stats,
                upstream_pipeline_config=upstream_pipeline_config,
            )

            # If cached_deseq exists, populate external_de_df fallback so GSEA/exports still work
            if workspace.cached_deseq is not None:
                cd = workspace.cached_deseq
                rows_data = [r.model_dump() for r in cd.rows]
                if rows_data:
                    ds.external_de_df = pd.DataFrame(rows_data).set_index("gene_id", drop=False)
                self.deseq_analyses[cd.analysis_id] = StoredDeseqAnalysis(
                    result=cd,
                    request_snapshot=workspace.deseq_params.model_dump(),
                )
                ds.default_analysis_id = cd.analysis_id

            if workspace.cached_exploratory is not None:
                ce = workspace.cached_exploratory
                empty_df = pd.DataFrame()
                self.exploratory[summary.dataset_id] = StoredExploratory(
                    result=ce,
                    norm_counts_df=empty_df,
                    vst_df=empty_df,
                    log2_cpm_df=empty_df,
                )

            if workspace.cached_gsea is not None:
                cg = workspace.cached_gsea
                self.gsea_results[cg.gsea_id] = StoredGseaAnalysis(
                    result=cg,
                    all_curves=dict(cg.top_curves),
                )

            if workspace.cached_health_scorecard is not None:
                self.health_scorecards[summary.dataset_id] = workspace.cached_health_scorecard
            if workspace.cached_mechanisms is not None:
                self.mechanisms_activity[workspace.cached_mechanisms.analysis_id] = workspace.cached_mechanisms
            if workspace.cached_housekeeping is not None:
                self.housekeeping_results[summary.dataset_id] = workspace.cached_housekeeping
            if workspace.cached_shortlist is not None:
                self.validation_shortlists[workspace.cached_shortlist.analysis_id] = workspace.cached_shortlist

            self.datasets[ds.dataset_id] = ds
            return summary.model_copy(
                update={
                    "upstream_pipeline": upstream_pipeline,
                    "raw_fastq_paths": raw_fastq_paths,
                    "fastq_md5s": fastq_md5s,
                    "salmon_mapping_stats": salmon_mapping_stats,
                }
            )


REGISTRY = SessionRegistry()
