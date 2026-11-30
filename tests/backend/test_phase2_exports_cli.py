from __future__ import annotations

import hashlib
import shutil
import subprocess
import sys
from pathlib import Path

import openpyxl
from conftest import DEMO_DIR
from fastapi.testclient import TestClient
from seqanalyst_engine.schemas import (
    API_ROUTES,
    DatasetSummary,
    DeseqResult,
    GeoPackExportResult,
    GseaResult,
    MultiPanelLayoutSpec,
    MultiPanelPanelSlot,
    ProvenanceManifest,
    ReviewerDefenseResponse,
    SourceDataResponse,
    SupplementaryExportResult,
)
from seqanalyst_engine.server import create_app

_AUTH_TOKEN = "phase2-verifier-token-exports"
_HEADERS = {"Authorization": f"Bearer {_AUTH_TOKEN}"}


def test_supplementary_workbook_and_layout_source_data_xlsx(tmp_path: Path) -> None:
    """
    Verify:
    - `POST /api/v1/export/supplementary` creates multi-tab `Supplementary_Data_RNAseq.xlsx`
      with `README_Methods_Parameters`, `Sample_QC_Health`, `Full_DESeq2_*`,
      `GSEA_Pathways_Themes`, `TF_Pathway_Activities`, `Validation_Shortlist_&_HK`.
    - `POST /api/v1/export/layout-source-data` creates valid multi-sheet Nature/Cell
      Multi-Panel Figure Source Data `.xlsx`.
    """
    client = TestClient(create_app(token=_AUTH_TOKEN))
    demo_resp = client.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}, headers=_HEADERS)
    assert demo_resp.status_code == 200
    demo = DatasetSummary.model_validate(demo_resp.json())

    # Health scorecard + 2 contrasts + GSEA + Mechanisms + Validation
    assert (
        client.post(
            API_ROUTES["HEALTH_SCORECARD"],
            json={"dataset_id": demo.dataset_id, "design_formula": "~ batch + condition"},
            headers=_HEADERS,
        ).status_code
        == 200
    )

    c_stim = next(
        c for c in demo.available_contrasts if c.treatment == "Stimulated" and c.control == "Control"
    )
    c_drug = next(
        c
        for c in demo.available_contrasts
        if c.treatment == "Stimulated_Drug" and c.control == "Stimulated"
    )

    de_a = DeseqResult.model_validate(
        client.post(
            API_ROUTES["DESEQ_RUN"],
            json={
                "dataset_id": demo.dataset_id,
                "contrast": c_stim.model_dump(),
                "fit_mode": "global",
                "design_formula": "~ batch + condition",
            },
            headers=_HEADERS,
        ).json()
    )
    de_b = DeseqResult.model_validate(
        client.post(
            API_ROUTES["DESEQ_RUN"],
            json={
                "dataset_id": demo.dataset_id,
                "contrast": c_drug.model_dump(),
                "fit_mode": "global",
                "design_formula": "~ batch + condition",
            },
            headers=_HEADERS,
        ).json()
    )

    gsea = GseaResult.model_validate(
        client.post(
            API_ROUTES["GSEA_RUN"],
            json={
                "dataset_id": demo.dataset_id,
                "analysis_id": de_a.analysis_id,
                "collection_id": "human_hallmark",
                "n_perm": 500,
                "seed": 42,
            },
            headers=_HEADERS,
        ).json()
    )

    assert (
        client.post(
            API_ROUTES["MECHANISMS_ACTIVITY"],
            json={"dataset_id": demo.dataset_id, "analysis_id": de_a.analysis_id},
            headers=_HEADERS,
        ).status_code
        == 200
    )
    assert (
        client.post(
            API_ROUTES["VALIDATION_SHORTLIST"],
            json={"dataset_id": demo.dataset_id, "analysis_id": de_a.analysis_id},
            headers=_HEADERS,
        ).status_code
        == 200
    )
    assert (
        client.post(
            API_ROUTES["VALIDATION_HOUSEKEEPING"],
            json={"dataset_id": demo.dataset_id, "analysis_id": de_a.analysis_id},
            headers=_HEADERS,
        ).status_code
        == 200
    )

    supp_path = tmp_path / "Supplementary_Data_RNAseq.xlsx"
    supp_resp = client.post(
        API_ROUTES["EXPORT_SUPPLEMENTARY"],
        json={
            "dataset_id": demo.dataset_id,
            "analysis_ids": [de_a.analysis_id, de_b.analysis_id],
            "gsea_id": gsea.gsea_id,
            "output_path": str(supp_path),
            "include_health_qc": True,
            "include_mechanisms": True,
            "include_validation": True,
        },
        headers=_HEADERS,
    )
    assert supp_resp.status_code == 200, supp_resp.text
    supp = SupplementaryExportResult.model_validate(supp_resp.json())
    assert Path(supp.xlsx_path).is_file()

    wb = openpyxl.load_workbook(supp.xlsx_path)
    sheets = set(wb.sheetnames)
    for required in (
        "README_Methods_Parameters",
        "Sample_QC_Health",
        "GSEA_Pathways_Themes",
        "TF_Pathway_Activities",
        "Validation_Shortlist_&_HK",
    ):
        assert required in sheets, f"Missing sheet {required}; got {wb.sheetnames}"
        assert wb[required].max_row >= 2

    deseq_sheets = [s for s in wb.sheetnames if s.startswith("Full_DESeq2_")]
    assert len(deseq_sheets) >= 1
    assert wb[deseq_sheets[0]].max_row >= de_a.fit_summary.n_genes_tested

    # Layout Source Data .xlsx
    layout = MultiPanelLayoutSpec(
        layout_id="fig1_nature_2col",
        name="Figure 1",
        journal_preset="nature_2col",
        canvas_width_mm=183.0,
        canvas_height_mm=140.0,
        panels=[
            MultiPanelPanelSlot(
                slot_id="p1",
                panel_tag="a",
                chart_type="sex_concordance",
                x_mm=2,
                y_mm=2,
                width_mm=88,
                height_mm=65,
            ),
            MultiPanelPanelSlot(
                slot_id="p2",
                panel_tag="b",
                chart_type="volcano",
                x_mm=93,
                y_mm=2,
                width_mm=88,
                height_mm=65,
            ),
            MultiPanelPanelSlot(
                slot_id="p3",
                panel_tag="c",
                chart_type="tf_lollipop",
                x_mm=2,
                y_mm=72,
                width_mm=88,
                height_mm=65,
            ),
            MultiPanelPanelSlot(
                slot_id="p4",
                panel_tag="d",
                chart_type="quadrant_scatter",
                x_mm=93,
                y_mm=72,
                width_mm=88,
                height_mm=65,
            ),
        ],
    )
    layout_xlsx = tmp_path / "Figure1_Source_Data.xlsx"
    lsd_resp = client.post(
        API_ROUTES["EXPORT_LAYOUT_SOURCE_DATA"],
        json={
            "dataset_id": demo.dataset_id,
            "analysis_id": de_a.analysis_id,
            "analysis_id_b": de_b.analysis_id,
            "gsea_id": gsea.gsea_id,
            "output_path": str(layout_xlsx),
            "layout": layout.model_dump(),
            "custom_genes": ["GAPDH", "RPLP0"],
        },
        headers=_HEADERS,
    )
    assert lsd_resp.status_code == 200, lsd_resp.text
    lsd = SourceDataResponse.model_validate(lsd_resp.json())
    assert Path(lsd.xlsx_path).is_file()
    wb_layout = openpyxl.load_workbook(lsd.xlsx_path)
    assert len(wb_layout.sheetnames) >= 4
    for sname in wb_layout.sheetnames:
        assert wb_layout[sname].max_row >= 2


def test_geo_pack_and_reviewer_defense_exports(tmp_path: Path) -> None:
    """
    Verify:
    - `POST /api/v1/export/geo-pack` generates processed counts matrix, MD5 checksum table
      (including real MD5 of passed FASTQs), and pre-filled GEO metadata `.xlsx`.
    - `POST /api/v1/export/reviewer-defense` returns non-empty Reviewer #2 Q&As plus
      Data & Code Availability statements.
    """
    client = TestClient(create_app(token=_AUTH_TOKEN))
    demo_resp = client.post(API_ROUTES["IMPORT_DEMO"], json={"variant": "counts"}, headers=_HEADERS)
    assert demo_resp.status_code == 200
    demo = DatasetSummary.model_validate(demo_resp.json())

    c_stim = next(
        c for c in demo.available_contrasts if c.treatment == "Stimulated" and c.control == "Control"
    )
    de = DeseqResult.model_validate(
        client.post(
            API_ROUTES["DESEQ_RUN"],
            json={
                "dataset_id": demo.dataset_id,
                "contrast": c_stim.model_dump(),
                "fit_mode": "global",
                "design_formula": "~ batch + condition",
                "compute_diagnostics": True,
            },
            headers=_HEADERS,
        ).json()
    )
    gsea = GseaResult.model_validate(
        client.post(
            API_ROUTES["GSEA_RUN"],
            json={
                "dataset_id": demo.dataset_id,
                "analysis_id": de.analysis_id,
                "collection_id": "human_hallmark",
                "n_perm": 500,
                "seed": 42,
            },
            headers=_HEADERS,
        ).json()
    )

    # Create a dummy FASTQ file to verify real MD5 checksum calculation
    dummy_fastq = tmp_path / "Ctrl_1_R1.fastq.gz"
    dummy_payload = b"@READ1\nACGTACGT\n+\nIIIIIIII\n"
    dummy_fastq.write_bytes(dummy_payload)
    expected_md5 = hashlib.md5(dummy_payload).hexdigest()

    geo_dir = tmp_path / "geo_pack"
    geo_resp = client.post(
        API_ROUTES["EXPORT_GEO_PACK"],
        json={
            "dataset_id": demo.dataset_id,
            "output_dir": str(geo_dir),
            "series_title": "Synthetic Macrophage Stimulation RNA-seq",
            "organism": "Homo sapiens",
            "raw_fastq_paths": [str(dummy_fastq)],
        },
        headers=_HEADERS,
    )
    assert geo_resp.status_code == 200, geo_resp.text
    geo = GeoPackExportResult.model_validate(geo_resp.json())

    assert Path(geo.processed_counts_path).is_file()
    assert Path(geo.md5_table_path).is_file()
    assert Path(geo.metadata_xlsx_path).is_file()
    md5_text = Path(geo.md5_table_path).read_text(encoding="utf-8")
    assert expected_md5 in md5_text
    assert "Ctrl_1_R1.fastq.gz" in md5_text

    wb_geo = openpyxl.load_workbook(geo.metadata_xlsx_path)
    assert len(wb_geo.sheetnames) >= 1
    assert any(wb_geo[s].max_row >= 12 for s in wb_geo.sheetnames)

    # Reviewer #2 Defense Card
    rev_resp = client.post(
        API_ROUTES["EXPORT_REVIEWER_DEFENSE"],
        json={
            "dataset_id": demo.dataset_id,
            "analysis_id": de.analysis_id,
            "gsea_id": gsea.gsea_id,
            "repository_accession": "GSE999999",
        },
        headers=_HEADERS,
    )
    assert rev_resp.status_code == 200, rev_resp.text
    rev = ReviewerDefenseResponse.model_validate(rev_resp.json())
    assert len(rev.defense_points) >= 4
    for pt in rev.defense_points:
        assert pt.topic.strip()
        assert pt.reviewer_concern.strip()
        assert pt.response_text.strip()
    assert "GSE999999" in rev.data_availability_text
    assert "SeqAnalyst" in rev.code_availability_text
    assert len(rev.combined_markdown) > 200


def test_seqanalyst_batch_cli_end_to_end(tmp_path: Path) -> None:
    """
    Verify headless `seqanalyst batch` CLI (`python -m seqanalyst_engine.cli batch ...`
    and `seqanalyst` console script if installed) generates non-empty SVG/PNG/PDF figures,
    GSEA tables, `Supplementary_Data_RNAseq.xlsx`, and `provenance.json`.
    """
    out_dir = tmp_path / "cli_out"
    cmd = [
        sys.executable,
        "-m",
        "seqanalyst_engine.cli",
        "batch",
        "--counts",
        str(DEMO_DIR / "demo_counts.csv"),
        "--design",
        str(DEMO_DIR / "demo_metadata.csv"),
        "--collections",
        "human_hallmark",
        "--rank",
        "stat",
        "--formats",
        "svg",
        "png",
        "pdf",
        "--dpi",
        "300",
        "--width-mm",
        "120",
        "--out",
        str(out_dir),
    ]
    proc = subprocess.run(cmd, check=False, capture_output=True, text=True, timeout=180)
    assert proc.returncode == 0, f"CLI failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"

    all_files = [p for p in out_dir.rglob("*") if p.is_file()]
    svgs = [p for p in all_files if p.suffix.lower() == ".svg"]
    pngs = [p for p in all_files if p.suffix.lower() == ".png"]
    pdfs = [p for p in all_files if p.suffix.lower() == ".pdf"]
    assert svgs, f"No SVG figures generated in {out_dir}"
    assert pngs, f"No PNG figures generated in {out_dir}"
    assert pdfs, f"No PDF figures generated in {out_dir}"

    assert "<svg" in svgs[0].read_text(encoding="utf-8", errors="replace")
    assert pngs[0].read_bytes()[:4] == b"\x89PNG"
    assert pdfs[0].read_bytes()[:5] == b"%PDF-"

    gsea_tables = [p for p in all_files if "gsea" in p.name.lower() and p.suffix.lower() in {".csv", ".tsv"}]
    assert gsea_tables, f"No GSEA table generated in {out_dir}; files={all_files}"
    assert gsea_tables[0].stat().st_size > 100

    supp_xlsx = out_dir / "Supplementary_Data_RNAseq.xlsx"
    assert supp_xlsx.is_file(), f"Missing {supp_xlsx}"
    wb = openpyxl.load_workbook(supp_xlsx)
    assert "README_Methods_Parameters" in wb.sheetnames

    prov_path = out_dir / "provenance.json"
    assert prov_path.is_file(), f"Missing {prov_path}"
    prov = ProvenanceManifest.model_validate_json(prov_path.read_text(encoding="utf-8"))
    assert prov.gsea_ranking_metric == "wald_stat"

    # Also test installed `seqanalyst` console script if present in venv/bin
    seqanalyst_bin = Path(sys.executable).parent / "seqanalyst"
    if not seqanalyst_bin.is_file():
        which_bin = shutil.which("seqanalyst")
        if which_bin:
            seqanalyst_bin = Path(which_bin)
    if seqanalyst_bin.is_file():
        help_proc = subprocess.run(
            [str(seqanalyst_bin), "--help"],
            check=False,
            capture_output=True,
            text=True,
            timeout=30,
        )
        assert help_proc.returncode == 0
        assert "batch" in help_proc.stdout.lower()
