from __future__ import annotations

import ast
import json
import os
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import httpx
import openpyxl
from fastapi.testclient import TestClient

from seqanalyst_engine.deseq_runner import run_deseq
from seqanalyst_engine.exploratory import run_exploratory
from seqanalyst_engine.export_engine import (
    export_batch_zip,
    export_manuscript_text,
    export_scripts,
    export_source_data,
)
from seqanalyst_engine.gsea_engine import run_gsea
from seqanalyst_engine.io_parsers import load_demo_dataset
from seqanalyst_engine.schemas import (
    API_ROUTES,
    BatchExportRequest,
    DeseqRequest,
    ExploratoryRequest,
    GseaRequest,
    LoadDemoRequest,
    ProvenanceManifest,
    SubmissionExportRequest,
)
from seqanalyst_engine.server import create_app
from conftest import DEMO_DIR, FROZEN_SIDECAR, spawn_frozen_sidecar, terminate_process_group


def test_exports_xlsx_manuscript_executable_python_r_and_batch_zip(tmp_path: Path) -> None:
    """
    Verify Source Data .xlsx, deterministic Methods/Results/Legend text,
    R & Python scripts (including actually executing the generated Python script
    against demo counts/metadata), seqanalyst_provenance.json, and Batch .zip.
    """
    demo = load_demo_dataset(LoadDemoRequest(variant="counts"))
    run_exploratory(ExploratoryRequest(dataset_id=demo.dataset_id))
    c_stim = next(
        c for c in demo.available_contrasts if c.treatment == "Stimulated" and c.control == "Control"
    )
    de = run_deseq(
        DeseqRequest(
            dataset_id=demo.dataset_id,
            contrast=c_stim,
            fit_mode="global",
            design_formula="~ batch + condition",
        )
    )
    gsea = run_gsea(
        GseaRequest(
            dataset_id=demo.dataset_id,
            analysis_id=de.analysis_id,
            collection_id="human_hallmark",
            n_perm=500,
            seed=42,
        )
    )

    out_dir = tmp_path / "exports"
    sub_req = SubmissionExportRequest(
        dataset_id=demo.dataset_id,
        analysis_id=de.analysis_id,
        gsea_id=gsea.gsea_id,
        output_dir=str(out_dir),
        custom_genes=["GAPDH", "RPLP0"],
    )

    # 1. Source Data .xlsx
    src_res = export_source_data(sub_req)
    xlsx_path = Path(src_res.xlsx_path)
    assert xlsx_path.is_file()
    wb = openpyxl.load_workbook(xlsx_path)
    for expected_sheet in [
        "Sample_Metadata",
        "PCA_Scores",
        "PCA_Scree_ANOVA",
        "DESeq2_Results",
        "Heatmap_ZScores",
        "GSEA_Pathways",
        "Beeswarm_Expression",
    ]:
        assert expected_sheet in wb.sheetnames
    assert wb["Sample_Metadata"].max_row == 13  # 1 header + 12 samples
    assert wb["DESeq2_Results"].max_row == de.fit_summary.n_genes_tested + 1

    # 2. Deterministic Manuscript Text
    txt1 = export_manuscript_text(sub_req)
    txt2 = export_manuscript_text(sub_req)
    assert txt1.methods_text == txt2.methods_text
    assert txt1.results_text == txt2.results_text
    assert txt1.figure_legend_text == txt2.figure_legend_text
    assert "PyDESeq2" in txt1.methods_text
    assert "~ batch + condition" in txt1.methods_text
    assert "wald_stat" in txt1.methods_text
    assert "seed = 42" in txt1.methods_text
    assert f"{de.n_up:,} up-regulated" in txt1.results_text
    assert len(txt1.citations) >= 5

    # 3. Executable R & Python Scripts
    code_res = export_scripts(sub_req)
    assert "DESeqDataSetFromMatrix" in code_res.r_script
    assert "fgseaMultilevel" in code_res.r_script
    assert "_PAR_Y" in code_res.r_script
    assert "theme_pubr" in code_res.r_script

    # Syntax-check generated Python script via AST
    ast.parse(code_res.python_script)
    assert "DeseqDataSet" in code_res.python_script
    assert "_PAR_Y" in code_res.python_script

    # Actually execute the generated Python script in a clean temp working directory
    run_dir = tmp_path / "py_script_exec"
    run_dir.mkdir()
    (run_dir / "counts.csv").write_bytes((DEMO_DIR / "demo_counts.csv").read_bytes())
    (run_dir / "metadata.csv").write_bytes((DEMO_DIR / "demo_metadata.csv").read_bytes())
    py_script_path = run_dir / "reproduce_analysis.py"
    py_script_path.write_text(code_res.python_script, encoding="utf-8")

    env = dict(os.environ)
    env["MPLBACKEND"] = "Agg"
    proc = subprocess.run(
        [sys.executable, str(py_script_path)],
        cwd=str(run_dir),
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc.returncode == 0, f"Generated Python script failed:\n{proc.stderr}"
    assert (run_dir / "deseq2_results.csv").is_file()
    assert (run_dir / "volcano_plot.pdf").is_file()

    # 4. Batch .zip + seqanalyst_provenance.json
    zip_path = tmp_path / "batch_bundle.zip"
    batch_res = export_batch_zip(
        BatchExportRequest(
            dataset_id=demo.dataset_id,
            analysis_id=de.analysis_id,
            gsea_id=gsea.gsea_id,
            output_zip_path=str(zip_path),
            chart_svgs={"volcano": '<svg xmlns="http://www.w3.org/2000/svg"><text>Test</text></svg>'},
            export_formats=["svg"],
            dpi=600,
        )
    )
    assert zip_path.is_file()
    with zipfile.ZipFile(zip_path, "r") as zf:
        names = set(zf.namelist())
        assert {
            "seqanalyst_provenance.json",
            "Source_Data.xlsx",
            "manuscript_text.txt",
            "reproduce_analysis.R",
            "reproduce_analysis.py",
            "deseq2_results.csv",
            "gsea_results.csv",
            "figures/volcano.svg",
        }.issubset(names)
        prov = ProvenanceManifest.model_validate_json(zf.read("seqanalyst_provenance.json"))
        assert prov.fit_mode == "global"
        assert prov.gsea_seed == 42
        assert "counts" in prov.input_checksums_sha256
        assert batch_res.provenance.dataset_name == prov.dataset_name


def test_server_bearer_auth_and_routes() -> None:
    """Verify FastAPI Bearer token enforcement (401 without/wrong token, 200 with valid token) & /health."""
    app = create_app(token="secret-verifier-token")
    client = TestClient(app)

    # /health is open
    h = client.get(API_ROUTES["HEALTH"])
    assert h.status_code == 200
    h_json = h.json()
    assert h_json["status"] == "ok"
    assert h_json["bundled_assets_ok"] is True
    assert len(h_json["msigdb_collections"]) == 11

    # Protected routes reject missing or wrong Bearer token with 401
    assert client.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}).status_code == 401
    assert (
        client.post(
            API_ROUTES["IMPORT_DEMO"],
            json={"variant": "counts"},
            headers={"Authorization": "Bearer wrong-token"},
        ).status_code
        == 401
    )

    # Valid Bearer token succeeds
    ok_resp = client.post(
        API_ROUTES["IMPORT_DEMO"],
        json={"variant": "counts"},
        headers={"Authorization": "Bearer secret-verifier-token"},
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json()["n_genes_after_hygiene"] == 2601


def test_frozen_sidecar_parity_with_minimal_path(tmp_path: Path) -> None:
    """
    Spawn the real frozen PyInstaller binary `resources/backend/seqanalyst-engine/seqanalyst-engine`
    with PATH=/usr/bin:/bin (zero external Python/R/Docker), verify Bearer auth, run full
    Demo -> Exploratory -> DESeq2 -> GSEA -> Export pipeline, check numerical parity against
    the in-process dev engine, and verify zero lingering processes on PGID termination.
    """
    assert FROZEN_SIDECAR.is_file(), f"Frozen sidecar missing: {FROZEN_SIDECAR}"
    token = "frozen-parity-token-987"
    proc, base_url = spawn_frozen_sidecar(token)
    headers = {"Authorization": f"Bearer {token}"}

    try:
        with httpx.Client(base_url=base_url, timeout=60.0) as http:
            # 1. /health
            hr = http.get(API_ROUTES["HEALTH"])
            assert hr.status_code == 200
            assert hr.json()["bundled_assets_ok"] is True
            assert len(hr.json()["msigdb_collections"]) == 11

            # 2. Auth enforcement
            assert http.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}).status_code == 401

            # 3. Demo load
            dr = http.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}, headers=headers)
            assert dr.status_code == 200
            ds = dr.json()
            assert ds["n_genes_after_hygiene"] == 2601
            assert "ENSG00000182378_PAR_Y" in ds["par_y_genes_preserved"]

            # 4. Exploratory
            er = http.post(
                API_ROUTES["EXPLORATORY_RUN"],
                json={"dataset_id": ds["dataset_id"]},
                headers=headers,
            )
            assert er.status_code == 200
            assert len(er.json()["pca_points"]) == 12

            # 5. PyDESeq2 Global
            c_stim = next(
                c
                for c in ds["available_contrasts"]
                if c["treatment"] == "Stimulated" and c["control"] == "Control"
            )
            der = http.post(
                API_ROUTES["DESEQ_RUN"],
                json={
                    "dataset_id": ds["dataset_id"],
                    "contrast": c_stim,
                    "fit_mode": "global",
                    "design_formula": "~ batch + condition",
                },
                headers=headers,
            )
            assert der.status_code == 200
            de_json = der.json()

            # Compare numerical parity with in-process dev PyDESeq2
            dev_ds = load_demo_dataset(LoadDemoRequest(variant="counts"))
            dev_de = run_deseq(
                DeseqRequest(
                    dataset_id=dev_ds.dataset_id,
                    contrast=dev_ds.available_contrasts[0],
                    fit_mode="global",
                    design_formula="~ batch + condition",
                )
            )
            assert de_json["n_up"] == dev_de.n_up
            assert de_json["n_down"] == dev_de.n_down
            frozen_gapdh = next(r for r in de_json["rows"] if r["symbol"] == "GAPDH")
            dev_gapdh = next(r for r in dev_de.rows if r.symbol == "GAPDH")
            assert abs(frozen_gapdh["log2FoldChange"] - dev_gapdh.log2FoldChange) < 1e-6

            # 6. GSEA
            gr = http.post(
                API_ROUTES["GSEA_RUN"],
                json={
                    "dataset_id": ds["dataset_id"],
                    "analysis_id": de_json["analysis_id"],
                    "collection_id": "human_hallmark",
                    "ranking_metric": "wald_stat",
                    "n_perm": 1000,
                    "seed": 42,
                },
                headers=headers,
            )
            assert gr.status_code == 200
            gsea_json = gr.json()
            tnfa_frozen = next(
                p for p in gsea_json["pathways"] if p["pathway_id"] == "HALLMARK_TNFA_SIGNALING_VIA_NFKB"
            )
            assert tnfa_frozen["nes"] > 2.0

            # 7. Batch ZIP export
            zip_out = tmp_path / "frozen_batch.zip"
            br = http.post(
                API_ROUTES["EXPORT_BATCH_ZIP"],
                json={
                    "dataset_id": ds["dataset_id"],
                    "analysis_id": de_json["analysis_id"],
                    "gsea_id": gsea_json["gsea_id"],
                    "output_zip_path": str(zip_out),
                    "chart_svgs": {"pca": "<svg/>"},
                    "export_formats": ["svg"],
                    "dpi": 600,
                },
                headers=headers,
            )
            assert br.status_code == 200
            assert zip_out.is_file()
            with zipfile.ZipFile(zip_out) as zf:
                prov = json.loads(zf.read("seqanalyst_provenance.json"))
                assert prov["gsea_seed"] == 42
    finally:
        pgid = os.getpgid(proc.pid)
        terminate_process_group(proc)
        # Allow up to 2s for LokyProcess/resource_tracker children in PGID to drain after SIGTERM
        deadline = time.monotonic() + 2.0
        remaining = ""
        while time.monotonic() < deadline:
            ps = subprocess.run(["ps", "-g", str(pgid), "-o", "pid=,cmd="], capture_output=True, text=True)
            remaining = ps.stdout.strip()
            if not remaining:
                break
            time.sleep(0.1)
        assert remaining == "", f"Lingering sidecar processes in PGID {pgid}: {remaining}"
