"""
FastAPI + Uvicorn loopback sidecar server for SeqAnalyst.

Binds `127.0.0.1` on an ephemeral (or configured) port with per-session Bearer
authentication, CORS for Electron renderer/localhost, `/health` readiness check,
and all 18 canonical routes from `schemas.API_ROUTES`.
"""

from __future__ import annotations

import argparse
import os
import platform
import secrets
import socket
import sys
from typing import Any

import decoupler
import gseapy
import numpy as np
import pandas as pd
import pydeseq2
import scipy
import statsmodels
import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware

from seqanalyst_engine.deseq_runner import (
    get_gene_expression,
    run_deg_heatmap,
    run_deseq,
    run_deseq_diagnostics,
)
from seqanalyst_engine.exploratory import run_exploratory
from seqanalyst_engine.export_engine import (
    export_batch_zip,
    export_geo_pack,
    export_layout_source_data,
    export_manuscript_text,
    export_nextflow_bundle,
    export_reviewer_defense,
    export_scripts,
    export_source_data,
    export_supplementary_workbook,
)
from seqanalyst_engine.gsea_engine import (
    collapse_gsea_redundancy,
    get_gsea_mountain,
    run_gsea,
    run_ora,
)
from seqanalyst_engine.health_qc import run_health_scorecard
from seqanalyst_engine.io_parsers import (
    detect_file,
    get_demo_dir,
    import_external_de,
    import_matrix,
    import_pipeline_run,
    import_tximport,
    load_demo_dataset,
)
from seqanalyst_engine.mechanisms import (
    run_celltype_check,
    run_coexpression,
    run_mechanisms_activity,
)
from seqanalyst_engine.r_bridge import get_r_bridge_status
from seqanalyst_engine.resources import (
    assets_health_ok,
    list_gsea_collections,
    set_assets_dir,
)
from seqanalyst_engine.schemas import (
    API_ROUTES,
    BatchExportRequest,
    BatchExportResult,
    CellTypeRequest,
    CellTypeResult,
    CodeExportResponse,
    CoexpressionRequest,
    CoexpressionResult,
    ContrastOverlapRequest,
    ContrastOverlapResult,
    DatasetSummary,
    DegHeatmapRequest,
    DegHeatmapResult,
    DeseqDiagnosticsRequest,
    DeseqDiagnosticsResult,
    DeseqRequest,
    DeseqResult,
    DetectedFileInfo,
    DetectFileRequest,
    ExploratoryRequest,
    ExploratoryResult,
    GeneExpressionRequest,
    GeneExpressionResult,
    GeoPackExportRequest,
    GeoPackExportResult,
    GseaCollapseRequest,
    GseaCollapseResult,
    GseaCollection,
    GseaMountainCurve,
    GseaMountainRequest,
    GseaRequest,
    GseaResult,
    HealthResponse,
    HealthScorecardRequest,
    HealthScorecardResult,
    HousekeepingRequest,
    HousekeepingResult,
    ImportExternalDERequest,
    ImportMatrixRequest,
    LayoutSourceDataRequest,
    LoadDemoRequest,
    ManuscriptTextResponse,
    MechanismsActivityRequest,
    MechanismsActivityResult,
    NextflowBundleExportRequest,
    NextflowBundleExportResponse,
    OraRequest,
    OraResult,
    PipelineRunImportRequest,
    QuadrantCompareRequest,
    QuadrantCompareResult,
    RBridgeStatusResponse,
    ReviewerDefenseRequest,
    ReviewerDefenseResponse,
    RRuntimeMode,
    SourceDataResponse,
    SubmissionExportRequest,
    SupplementaryExportRequest,
    SupplementaryExportResult,
    TximportRequest,
    ValidationShortlistRequest,
    ValidationShortlistResult,
    WorkspaceRestoreRequest,
)
from seqanalyst_engine.state import REGISTRY
from seqanalyst_engine.validation import (
    compare_contrast_overlap,
    compare_quadrant,
    run_housekeeping_audit,
    run_validation_shortlist,
)


def create_app(token: str | None = None) -> FastAPI:
    expected_token = (
        token
        if token is not None
        else (os.environ.get("SEQANALYST_TOKEN") or os.environ.get("SEQANALYST_AUTH_TOKEN"))
    )

    app = FastAPI(
        title="SeqAnalyst Analytics Engine",
        version="1.0.0",
        docs_url="/docs",
        redoc_url=None,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^(https?://(localhost|127\.0\.0\.1)(:\d+)?|app://.*|file://.*|null)$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def require_auth(authorization: str | None = Header(default=None)) -> None:
        if not expected_token:
            return
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing or invalid Bearer token.",
            )
        provided = authorization[len("Bearer ") :].strip()
        if not secrets.compare_digest(provided, expected_token):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid session Bearer token.",
            )

    def _handle_errors(fn, *args, **kwargs):  # type: ignore[no-untyped-def]
        try:
            return fn(*args, **kwargs)
        except (FileNotFoundError, KeyError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"{type(exc).__name__}: {exc}") from exc

    @app.get(API_ROUTES["HEALTH"], response_model=HealthResponse)
    def health() -> HealthResponse:
        collections = [c.id for c in list_gsea_collections()]
        ok_assets = assets_health_ok()
        return HealthResponse(
            status="ok" if ok_assets else "degraded",
            version="1.0.0",
            python_version=platform.python_version(),
            packages={
                "pydeseq2": getattr(pydeseq2, "__version__", "unknown"),
                "gseapy": getattr(gseapy, "__version__", "unknown"),
                "decoupler": getattr(decoupler, "__version__", "unknown"),
                "scipy": getattr(scipy, "__version__", "unknown"),
                "statsmodels": getattr(statsmodels, "__version__", "unknown"),
                "numpy": getattr(np, "__version__", "unknown"),
                "pandas": getattr(pd, "__version__", "unknown"),
            },
            bundled_assets_ok=ok_assets,
            msigdb_collections=collections,
        )

    @app.post(
        API_ROUTES["IMPORT_DETECT"],
        response_model=DetectedFileInfo,
        dependencies=[Depends(require_auth)],
    )
    def route_import_detect(req: DetectFileRequest) -> DetectedFileInfo:
        return _handle_errors(detect_file, req.path)

    @app.post(
        API_ROUTES["IMPORT_TXIMPORT"],
        response_model=DatasetSummary,
        dependencies=[Depends(require_auth)],
    )
    def route_import_tximport(req: TximportRequest) -> DatasetSummary:
        return _handle_errors(import_tximport, req)

    @app.post(
        API_ROUTES["IMPORT_MATRIX"],
        response_model=DatasetSummary,
        dependencies=[Depends(require_auth)],
    )
    def route_import_matrix(req: ImportMatrixRequest) -> DatasetSummary:
        return _handle_errors(import_matrix, req)

    @app.post(
        API_ROUTES["IMPORT_EXTERNAL_DE"],
        response_model=DatasetSummary,
        dependencies=[Depends(require_auth)],
    )
    def route_import_external_de(req: ImportExternalDERequest) -> DatasetSummary:
        return _handle_errors(import_external_de, req)

    @app.post(
        API_ROUTES["IMPORT_DEMO"],
        response_model=DatasetSummary,
        dependencies=[Depends(require_auth)],
    )
    def route_import_demo(req: LoadDemoRequest) -> DatasetSummary:
        return _handle_errors(load_demo_dataset, req)

    @app.post(
        API_ROUTES["EXPLORATORY_RUN"],
        response_model=ExploratoryResult,
        dependencies=[Depends(require_auth)],
    )
    def route_exploratory_run(req: ExploratoryRequest) -> ExploratoryResult:
        return _handle_errors(run_exploratory, req)

    @app.post(
        API_ROUTES["DESEQ_RUN"],
        response_model=DeseqResult,
        dependencies=[Depends(require_auth)],
    )
    def route_deseq_run(req: DeseqRequest) -> DeseqResult:
        return _handle_errors(run_deseq, req)

    @app.post(
        API_ROUTES["HEATMAP_DEG"],
        response_model=DegHeatmapResult,
        dependencies=[Depends(require_auth)],
    )
    def route_heatmap_deg(req: DegHeatmapRequest) -> DegHeatmapResult:
        return _handle_errors(run_deg_heatmap, req)

    @app.get(
        API_ROUTES["GSEA_COLLECTIONS"],
        response_model=list[GseaCollection],
        dependencies=[Depends(require_auth)],
    )
    def route_gsea_collections() -> list[GseaCollection]:
        return _handle_errors(list_gsea_collections)

    @app.post(
        API_ROUTES["GSEA_RUN"],
        response_model=GseaResult,
        dependencies=[Depends(require_auth)],
    )
    def route_gsea_run(req: GseaRequest) -> GseaResult:
        return _handle_errors(run_gsea, req)

    @app.post(
        API_ROUTES["GSEA_MOUNTAIN"],
        response_model=list[GseaMountainCurve],
        dependencies=[Depends(require_auth)],
    )
    def route_gsea_mountain(req: GseaMountainRequest) -> list[GseaMountainCurve]:
        return _handle_errors(get_gsea_mountain, req)

    @app.post(
        API_ROUTES["EXPRESSION_GENES"],
        response_model=GeneExpressionResult,
        dependencies=[Depends(require_auth)],
    )
    def route_expression_genes(req: GeneExpressionRequest) -> GeneExpressionResult:
        return _handle_errors(get_gene_expression, req)

    @app.post(
        API_ROUTES["EXPORT_SOURCE_DATA"],
        response_model=SourceDataResponse,
        dependencies=[Depends(require_auth)],
    )
    def route_export_source_data(req: SubmissionExportRequest) -> SourceDataResponse:
        return _handle_errors(export_source_data, req)

    @app.post(
        API_ROUTES["EXPORT_MANUSCRIPT_TEXT"],
        response_model=ManuscriptTextResponse,
        dependencies=[Depends(require_auth)],
    )
    def route_export_manuscript_text(req: SubmissionExportRequest) -> ManuscriptTextResponse:
        return _handle_errors(export_manuscript_text, req)

    @app.post(
        API_ROUTES["EXPORT_SCRIPTS"],
        response_model=CodeExportResponse,
        dependencies=[Depends(require_auth)],
    )
    def route_export_scripts(req: SubmissionExportRequest) -> CodeExportResponse:
        return _handle_errors(export_scripts, req)

    @app.post(
        API_ROUTES["EXPORT_BATCH_ZIP"],
        response_model=BatchExportResult,
        dependencies=[Depends(require_auth)],
    )
    def route_export_batch_zip(req: BatchExportRequest) -> BatchExportResult:
        return _handle_errors(export_batch_zip, req)

    @app.post(
        API_ROUTES["WORKSPACE_RESTORE"],
        dependencies=[Depends(require_auth)],
    )
    def route_workspace_restore(req: WorkspaceRestoreRequest) -> dict[str, Any]:
        def _do_restore() -> dict[str, Any]:
            summary = REGISTRY.restore_from_workspace(req.workspace)
            # Re-hydrate underlying demo counts matrix if this was a demo session
            if summary is not None and summary.source_type == "demo":
                ds = REGISTRY.get_dataset(summary.dataset_id)
                if ds.counts_df is None and (get_demo_dir() / "demo_counts.csv").is_file():
                    demo_tmp = load_demo_dataset(LoadDemoRequest(variant="counts"))
                    tmp_ds = REGISTRY.datasets.pop(demo_tmp.dataset_id, None)
                    if tmp_ds is not None:
                        ds.counts_df = tmp_ds.counts_df
            return {
                "ok": True,
                "dataset_id": summary.dataset_id if summary else None,
                "dataset_summary": summary.model_dump() if summary else None,
            }

        return _handle_errors(_do_restore)

    # -----------------------------------------------------------------------
    # Phase 2 Routes (15 endpoints: R1 - R4)
    # -----------------------------------------------------------------------

    @app.post(
        API_ROUTES["HEALTH_SCORECARD"],
        response_model=HealthScorecardResult,
        dependencies=[Depends(require_auth)],
    )
    def route_health_scorecard(req: HealthScorecardRequest) -> HealthScorecardResult:
        return _handle_errors(run_health_scorecard, req)

    @app.post(
        API_ROUTES["DESEQ_DIAGNOSTICS"],
        response_model=DeseqDiagnosticsResult,
        dependencies=[Depends(require_auth)],
    )
    def route_deseq_diagnostics(req: DeseqDiagnosticsRequest) -> DeseqDiagnosticsResult:
        return _handle_errors(run_deseq_diagnostics, req)

    @app.post(
        API_ROUTES["GSEA_COLLAPSE"],
        response_model=GseaCollapseResult,
        dependencies=[Depends(require_auth)],
    )
    def route_gsea_collapse(req: GseaCollapseRequest) -> GseaCollapseResult:
        return _handle_errors(collapse_gsea_redundancy, req)

    @app.post(
        API_ROUTES["ORA_RUN"],
        response_model=OraResult,
        dependencies=[Depends(require_auth)],
    )
    def route_ora_run(req: OraRequest) -> OraResult:
        return _handle_errors(run_ora, req)

    @app.post(
        API_ROUTES["MECHANISMS_ACTIVITY"],
        response_model=MechanismsActivityResult,
        dependencies=[Depends(require_auth)],
    )
    def route_mechanisms_activity(req: MechanismsActivityRequest) -> MechanismsActivityResult:
        return _handle_errors(run_mechanisms_activity, req)

    @app.post(
        API_ROUTES["MECHANISMS_CELLTYPE"],
        response_model=CellTypeResult,
        dependencies=[Depends(require_auth)],
    )
    def route_mechanisms_celltype(req: CellTypeRequest) -> CellTypeResult:
        return _handle_errors(run_celltype_check, req)

    @app.post(
        API_ROUTES["MECHANISMS_COEXPRESSION"],
        response_model=CoexpressionResult,
        dependencies=[Depends(require_auth)],
    )
    def route_mechanisms_coexpression(req: CoexpressionRequest) -> CoexpressionResult:
        return _handle_errors(run_coexpression, req)

    @app.post(
        API_ROUTES["VALIDATION_SHORTLIST"],
        response_model=ValidationShortlistResult,
        dependencies=[Depends(require_auth)],
    )
    def route_validation_shortlist(req: ValidationShortlistRequest) -> ValidationShortlistResult:
        return _handle_errors(run_validation_shortlist, req)

    @app.post(
        API_ROUTES["VALIDATION_HOUSEKEEPING"],
        response_model=HousekeepingResult,
        dependencies=[Depends(require_auth)],
    )
    def route_validation_housekeeping(req: HousekeepingRequest) -> HousekeepingResult:
        return _handle_errors(run_housekeeping_audit, req)

    @app.post(
        API_ROUTES["COMPARE_QUADRANT"],
        response_model=QuadrantCompareResult,
        dependencies=[Depends(require_auth)],
    )
    def route_compare_quadrant(req: QuadrantCompareRequest) -> QuadrantCompareResult:
        return _handle_errors(compare_quadrant, req)

    @app.post(
        API_ROUTES["COMPARE_OVERLAP"],
        response_model=ContrastOverlapResult,
        dependencies=[Depends(require_auth)],
    )
    def route_compare_overlap(req: ContrastOverlapRequest) -> ContrastOverlapResult:
        return _handle_errors(compare_contrast_overlap, req)

    @app.post(
        API_ROUTES["EXPORT_SUPPLEMENTARY"],
        response_model=SupplementaryExportResult,
        dependencies=[Depends(require_auth)],
    )
    def route_export_supplementary(req: SupplementaryExportRequest) -> SupplementaryExportResult:
        return _handle_errors(export_supplementary_workbook, req)

    @app.post(
        API_ROUTES["EXPORT_GEO_PACK"],
        response_model=GeoPackExportResult,
        dependencies=[Depends(require_auth)],
    )
    def route_export_geo_pack(req: GeoPackExportRequest) -> GeoPackExportResult:
        return _handle_errors(export_geo_pack, req)

    @app.post(
        API_ROUTES["EXPORT_LAYOUT_SOURCE_DATA"],
        response_model=SourceDataResponse,
        dependencies=[Depends(require_auth)],
    )
    def route_export_layout_source_data(req: LayoutSourceDataRequest) -> SourceDataResponse:
        return _handle_errors(export_layout_source_data, req)

    @app.post(
        API_ROUTES["EXPORT_REVIEWER_DEFENSE"],
        response_model=ReviewerDefenseResponse,
        dependencies=[Depends(require_auth)],
    )
    def route_export_reviewer_defense(req: ReviewerDefenseRequest) -> ReviewerDefenseResponse:
        return _handle_errors(export_reviewer_defense, req)

    # -----------------------------------------------------------------------
    # Phase 3 Routes (Upstream Pipeline Ingestion, R Bridge, Nextflow Bundle)
    # -----------------------------------------------------------------------

    @app.get(
        API_ROUTES["R_BRIDGE_STATUS"],
        response_model=RBridgeStatusResponse,
        dependencies=[Depends(require_auth)],
    )
    def route_r_bridge_status(
        r_runtime: RRuntimeMode = "auto",
        r_docker_image: str | None = None,
    ) -> RBridgeStatusResponse:
        return _handle_errors(
            get_r_bridge_status,
            r_runtime=r_runtime,
            r_docker_image=r_docker_image,
        )

    @app.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        response_model=DatasetSummary,
        dependencies=[Depends(require_auth)],
    )
    def route_import_pipeline_run(req: PipelineRunImportRequest) -> DatasetSummary:
        return _handle_errors(import_pipeline_run, req)

    @app.post(
        API_ROUTES["EXPORT_NEXTFLOW_BUNDLE"],
        response_model=NextflowBundleExportResponse,
        dependencies=[Depends(require_auth)],
    )
    def route_export_nextflow_bundle(
        req: NextflowBundleExportRequest,
    ) -> NextflowBundleExportResponse:
        return _handle_errors(export_nextflow_bundle, req)

    return app


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="SeqAnalyst Offline Analytics Sidecar")
    parser.add_argument(
        "--host",
        default=os.environ.get("SEQANALYST_HOST", "127.0.0.1"),
        help="Loopback bind host (default: 127.0.0.1)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("SEQANALYST_PORT", "0")),
        help="TCP port (0 = ephemeral free port)",
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("SEQANALYST_TOKEN") or os.environ.get("SEQANALYST_AUTH_TOKEN"),
        help="Per-session Bearer authentication token",
    )
    parser.add_argument(
        "--assets-dir",
        default=os.environ.get("SEQANALYST_ASSETS_DIR"),
        help="Path to bundled assets directory",
    )
    parser.add_argument(
        "--log-level",
        default=os.environ.get("SEQANALYST_LOG_LEVEL", "info"),
        help="Uvicorn log level",
    )
    args = parser.parse_args(argv)

    if args.assets_dir:
        set_assets_dir(args.assets_dir)

    session_token = args.token or secrets.token_urlsafe(32)
    app = create_app(token=session_token)

    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((args.host, args.port))
    sock.listen(128)
    actual_port = sock.getsockname()[1]

    print(
        f"SEQANALYST_ENGINE_READY port={actual_port} url=http://{args.host}:{actual_port}",
        flush=True,
    )

    config = uvicorn.Config(
        app=app,
        host=args.host,
        port=actual_port,
        log_level=args.log_level,
        access_log=False,
    )
    server = uvicorn.Server(config)
    try:
        server.run(sockets=[sock])
    finally:
        try:
            sock.close()
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
