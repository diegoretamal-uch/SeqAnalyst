from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
import os
import subprocess
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
import openpyxl
import yaml
from conftest import REPO_ROOT
from fastapi.testclient import TestClient
from seqanalyst_engine.export_engine import build_provenance
from seqanalyst_engine.schemas import (
    API_ROUTES,
    BatchExportResult,
    DatasetSummary,
    DeseqDiagnosticsResult,
    DeseqResult,
    GeoPackExportResult,
    ManuscriptTextResponse,
    NextflowBundleExportResponse,
    ProvenanceManifest,
    ReviewerDefenseResponse,
    SalmonSampleMappingStat,
    SeqAnalystWorkspaceFile,
    SourceDataResponse,
)
from seqanalyst_engine.server import create_app
from seqanalyst_engine.state import REGISTRY
from test_phase3_pipeline_ci import _find_nextflow_bin, validate_draft7_schema

_AUTH_TOKEN = "phase3-ingestion-exports-token"
_HEADERS = {"Authorization": f"Bearer {_AUTH_TOKEN}"}


def _write_gtf_gz(path: Path, entries: list[tuple[str, str, str]]) -> None:
    """Write a minimal GTF.gz mapping (gene_id, transcript_id, gene_name)."""
    lines = ["##description: synthetic test GTF\n"]
    for idx, (gid, tid, gname) in enumerate(entries):
        chrom = "chrY" if "_PAR_Y" in gid else f"chr{(idx % 12) + 1}"
        lines.append(
            f'{chrom}\tHAVANA\texon\t{100 + idx * 10}\t{200 + idx * 10}\t.\t+\t.\t'
            f'gene_id "{gid}"; transcript_id "{tid}"; gene_name "{gname}";\n'
        )
    with gzip.open(path, "wt", encoding="utf-8") as fh:
        fh.writelines(lines)


def _write_quant_sf(path: Path, rows: list[tuple[str, int, float, float, float]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, delimiter="\t", lineterminator="\n")
        w.writerow(["Name", "Length", "EffectiveLength", "TPM", "NumReads"])
        for name, length, elen, tpm, reads in rows:
            w.writerow([name, length, elen, tpm, reads])


def _write_meta_info(
    quant_dir: Path,
    *,
    num_processed: int,
    num_mapped: int,
    percent_mapped: float,
    lib_type: str = "ISR",
    salmon_version: str = "2.11.0",
) -> None:
    aux = quant_dir / "aux_info"
    aux.mkdir(parents=True, exist_ok=True)
    (aux / "meta_info.json").write_text(
        json.dumps(
            {
                "salmon_version": salmon_version,
                "num_processed": num_processed,
                "num_mapped": num_mapped,
                "percent_mapped": percent_mapped,
                "num_decoy_fragments": 120,
                "library_types": [lib_type],
                "gc_bias_correct": True,
                "seq_bias_correct": True,
            }
        ),
        encoding="utf-8",
    )


def _write_fastp_json(
    path: Path, *, before_reads: int, after_reads: int, version: str = "1.3.6"
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(
            {
                "fastp_version": version,
                "summary": {
                    "fastp_version": version,
                    "before_filtering": {"total_reads": before_reads},
                    "after_filtering": {"total_reads": after_reads},
                },
            }
        ),
        encoding="utf-8",
    )


def _write_execution_trace(path: Path, rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    cols = [
        "task_id",
        "hash",
        "native_id",
        "name",
        "status",
        "exit",
        "submit",
        "duration",
        "realtime",
        "%cpu",
        "peak_rss",
        "peak_vmem",
    ]
    with open(path, "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols, delimiter="\t", lineterminator="\n")
        w.writeheader()
        for row in rows:
            w.writerow(row)


def test_import_pipeline_run_mode1_quant_sf_tx2gene_cache_par_y(tmp_path: Path) -> None:
    """
    Mode 1 (`salmonflow_dsl2`) ingestion from `quant.sf` + GTF:
    - 1st import misses `tx2gene` cache; 2nd import with same GTF hits cache.
    - `_PAR_Y` gene IDs are preserved after Ensembl version stripping.
    - GENCODE `|` transcript headers are stripped cleanly.
    - `aux_info/meta_info.json`, `fastp/*.fastp.json`, `multiqc_report.html`,
      `execution_trace.txt`, and `samplesheet.csv` MD5s are captured.
    - Poison files inside `work/` and `.nextflow/` are ignored.
    """
    run_dir = tmp_path / "mode1_run"
    run_dir.mkdir()

    gtf_path = tmp_path / "unique_mode1_genes.gtf.gz"
    _write_gtf_gz(
        gtf_path,
        [
            ("ENSG00000182378.10_PAR_Y", "ENST00000367770.8_PAR_Y", "PLCXD1"),
            ("ENSG00000141510.18", "ENST00000269305.9", "TP53"),
            ("ENSG00000141510.18", "ENST00000413465.6", "TP53"),
            ("ENSG00000012048.23", "ENST00000357654.9", "BRCA1"),
            ("ENSG00000139618.16", "ENST00000380152.8", "BRCA2"),
        ],
    )

    sample_defs = [
        ("Ctrl_1", "Control", 100.0, 200.0, 50.0, 82.5, 100000, 95000),
        ("Ctrl_2", "Control", 110.0, 210.0, 55.0, 79.0, 100000, 94000),
        ("Treat_1", "Treated", 300.0, 600.0, 120.0, 85.2, 100000, 96000),
        ("Treat_2", "Treated", 320.0, 640.0, 130.0, 81.4, 100000, 93000),
    ]

    ss_rows = []
    for sid, cond, c1, c2, c_par, map_pct, before_r, after_r in sample_defs:
        qdir = run_dir / "salmon" / sid
        _write_quant_sf(
            qdir / "quant.sf",
            [
                ("ENST00000367770.8_PAR_Y|ENSG00000182378.10_PAR_Y|PLCXD1", 1200, 1000.0, 12.0, c_par),
                ("ENST00000269305.9|ENSG00000141510.18|TP53", 2500, 2200.0, 40.0, c1),
                ("ENST00000413465.6|ENSG00000141510.18|TP53", 1800, 1500.0, 20.0, c1 * 0.5),
                ("ENST00000357654.9|ENSG00000012048.23|BRCA1", 3200, 2900.0, 60.0, c2),
                ("ENST00000380152.8|ENSG00000139618.16|BRCA2", 3400, 3100.0, 55.0, c2 + 15.0),
            ],
        )
        _write_meta_info(
            qdir,
            num_processed=after_r,
            num_mapped=int(after_r * map_pct / 100.0),
            percent_mapped=map_pct,
        )
        _write_fastp_json(
            run_dir / "fastp" / f"{sid}.fastp.json",
            before_reads=before_r,
            after_reads=after_r,
        )
        md5_1 = hashlib.md5(f"{sid}_R1".encode()).hexdigest()
        md5_2 = hashlib.md5(f"{sid}_R2".encode()).hexdigest()
        ss_rows.append(
            [
                sid,
                f"/raw/{sid}_L1_R1.fastq.gz",
                f"/raw/{sid}_L1_R2.fastq.gz",
                "reverse",
                cond,
                md5_1,
                md5_2,
            ]
        )
    # Multi-lane repeated sample row must NOT duplicate sample metadata entries
    ss_rows.append(
        [
            "Ctrl_1",
            "/raw/Ctrl_1_L2_R1.fastq.gz",
            "/raw/Ctrl_1_L2_R2.fastq.gz",
            "reverse",
            "Control",
            hashlib.md5(b"Ctrl_1_L2_R1").hexdigest(),
            hashlib.md5(b"Ctrl_1_L2_R2").hexdigest(),
        ]
    )

    with open(run_dir / "samplesheet.csv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["sample", "fastq_1", "fastq_2", "strandedness", "condition", "md5_1", "md5_2"])
        w.writerows(ss_rows)

    real_mqc = run_dir / "multiqc" / "multiqc_report.html"
    real_mqc.parent.mkdir(parents=True, exist_ok=True)
    real_mqc.write_text("<html><body>Real MultiQC</body></html>", encoding="utf-8")

    real_trace = run_dir / "pipeline_info" / "execution_trace.txt"
    _write_execution_trace(
        real_trace,
        [
            {
                "task_id": "1",
                "hash": "aa/111111",
                "native_id": "101",
                "name": "SALMON_QUANT (Ctrl_1)",
                "status": "COMPLETED",
                "exit": "0",
                "submit": "2026-01-01",
                "duration": "1m 10s",
                "realtime": "1m 05s",
                "%cpu": "380.5%",
                "peak_rss": "2.5 GB",
                "peak_vmem": "4.0 GB",
            },
            {
                "task_id": "2",
                "hash": "bb/222222",
                "native_id": "102",
                "name": "FASTQC (Ctrl_2)",
                "status": "FAILED",
                "exit": "1",
                "submit": "2026-01-01",
                "duration": "5s",
                "realtime": "5s",
                "%cpu": "90%",
                "peak_rss": "512 MB",
                "peak_vmem": "1 GB",
            },
        ],
    )

    # Poison artifacts in work/ and .nextflow/ that MUST be ignored
    _write_quant_sf(
        run_dir / "work" / "ab" / "cd1234" / "PoisonSample" / "quant.sf",
        [("ENST00000269305.9", 2500, 2200.0, 1.0, 1.0)],
    )
    poison_mqc = run_dir / ".nextflow" / "multiqc_report.html"
    poison_mqc.parent.mkdir(parents=True, exist_ok=True)
    poison_mqc.write_text("<html>poison</html>", encoding="utf-8")
    _write_execution_trace(
        run_dir / "work" / "execution_trace.txt",
        [{"task_id": "99", "hash": "ff", "native_id": "99", "name": "POISON", "status": "COMPLETED"}],
    )

    client = TestClient(create_app(token=_AUTH_TOKEN))
    payload = {
        "output_dir": str(run_dir),
        "gtf_path": str(gtf_path),
        "species": "human",
        "counts_from_abundance": "lengthScaledTPM",
        "strip_ensembl_version": True,
    }

    r1 = client.post(API_ROUTES["IMPORT_PIPELINE_RUN"], json=payload, headers=_HEADERS)
    assert r1.status_code == 200, r1.text
    s1 = DatasetSummary.model_validate(r1.json())
    assert s1.tx2gene_cache_hit is False
    assert s1.source_type == "quant_sf"
    assert "ENSG00000182378_PAR_Y" in s1.par_y_genes_preserved
    assert [s.sample_id for s in s1.samples] == ["Ctrl_1", "Ctrl_2", "Treat_1", "Treat_2"]
    assert "PoisonSample" not in [s.sample_id for s in s1.samples]
    assert s1.upstream_pipeline is not None
    assert s1.upstream_pipeline.mode == "salmonflow_dsl2"
    assert Path(s1.upstream_pipeline.multiqc_report_path or "") == real_mqc.resolve()
    assert Path(s1.upstream_pipeline.execution_trace_path or "") == real_trace.resolve()
    assert s1.upstream_pipeline.tool_versions.get("salmon") == "2.11.0"
    assert s1.upstream_pipeline.tool_versions.get("fastp") == "1.3.6"
    assert len(s1.salmon_mapping_stats) == 4
    by_sid = {st.sample_id: st for st in s1.salmon_mapping_stats}
    assert by_sid["Ctrl_1"].percent_mapped == 82.5
    assert by_sid["Ctrl_1"].percent_trimmed == 5.0
    assert by_sid["Ctrl_1"].library_type == "ISR"
    assert "/raw/Ctrl_1_L2_R1.fastq.gz" in s1.raw_fastq_paths
    assert s1.fastq_md5s["/raw/Ctrl_1_L1_R1.fastq.gz"] == hashlib.md5(b"Ctrl_1_R1").hexdigest()
    assert any("failed task" in w.lower() for w in s1.warnings)

    # 2nd import with identical GTF hits tx2gene cache
    r2 = client.post(API_ROUTES["IMPORT_PIPELINE_RUN"], json=payload, headers=_HEADERS)
    assert r2.status_code == 200, r2.text
    s2 = DatasetSummary.model_validate(r2.json())
    assert s2.tx2gene_cache_hit is True


def test_import_pipeline_run_mode2_nfcore_and_zero_padded_ids(tmp_path: Path) -> None:
    """
    Mode 2 (`nf-core/rnaseq`) ingestion with zero-padded sample IDs ("001".."004")
    and zero-padded gene ID ("000123"), downstream DESeq2 + diagnostics, and
    `POST /api/v1/workspace/restore` round-trip.
    """
    run_dir = tmp_path / "mode2_nfcore"
    star_dir = run_dir / "star_salmon"
    star_dir.mkdir(parents=True)

    sample_ids = ["001", "002", "003", "004"]
    gene_ids = ["000123"] + [f"ENSG{100000 + i:06d}.1" for i in range(1, 35)]

    rng = np.random.default_rng(7)
    counts_rows: list[list[Any]] = []
    tpm_rows: list[list[Any]] = []
    gtf_entries: list[tuple[str, str, str]] = []
    for idx, gid in enumerate(gene_ids):
        base = 200 if idx % 3 == 0 else 80
        ctrl_vals = rng.integers(base, base + 40, size=2)
        treat_vals = rng.integers(base * (3 if idx < 10 else 1), base * (3 if idx < 10 else 1) + 40, size=2)
        vals = [int(ctrl_vals[0]), int(ctrl_vals[1]), int(treat_vals[0]), int(treat_vals[1])]
        gname = f"GENE_{idx:03d}" if idx > 0 else "ZP123"
        counts_rows.append([gid, gname, *vals])
        tpm_rows.append([gid, gname, *(round(v * 0.4, 3) for v in vals)])
        gtf_entries.append((gid, f"ENST{200000 + idx:06d}.1", gname))

    gtf_path = tmp_path / "mode2_genes.gtf.gz"
    _write_gtf_gz(gtf_path, gtf_entries)

    with open(star_dir / "salmon.merged.gene_counts_length_scaled.tsv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, delimiter="\t", lineterminator="\n")
        w.writerow(["gene_id", "gene_name", *sample_ids])
        w.writerows(counts_rows)

    with open(star_dir / "salmon.merged.gene_tpm.tsv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, delimiter="\t", lineterminator="\n")
        w.writerow(["gene_id", "gene_name", *sample_ids])
        w.writerows(tpm_rows)

    for s_idx, sid in enumerate(sample_ids):
        qdir = star_dir / sid
        qrows = [
            (gtf_entries[g_idx][1], 1500, 1300.0, tpm_rows[g_idx][2 + s_idx], counts_rows[g_idx][2 + s_idx])
            for g_idx in range(len(gene_ids))
        ]
        _write_quant_sf(qdir / "quant.sf", qrows)
        _write_meta_info(qdir, num_processed=500000, num_mapped=410000, percent_mapped=82.0)

    pi_dir = run_dir / "pipeline_info"
    pi_dir.mkdir(parents=True, exist_ok=True)
    (pi_dir / "software_versions.yml").write_text(
        yaml.safe_dump(
            {
                "SALMON": {"salmon": "2.11.0"},
                "FASTQC": {"fastqc": "0.12.1"},
                "MULTIQC": {"multiqc": "1.28"},
                "Workflow": {"nf-core/rnaseq": "3.17.0", "Nextflow": "24.10.0"},
            }
        ),
        encoding="utf-8",
    )
    _write_execution_trace(
        pi_dir / "execution_trace.txt",
        [
            {
                "task_id": "1",
                "hash": "cc/333333",
                "native_id": "201",
                "name": "NFCORE_RNASEQ:SALMON_QUANT (001)",
                "status": "COMPLETED",
                "exit": "0",
                "submit": "2026-01-01",
                "duration": "2m",
                "realtime": "2m",
                "%cpu": "400%",
                "peak_rss": "3 GiB",
                "peak_vmem": "5 GiB",
            }
        ],
    )
    mqc = run_dir / "multiqc" / "star_salmon" / "multiqc_report.html"
    mqc.parent.mkdir(parents=True, exist_ok=True)
    mqc.write_text("<html>nf-core multiqc</html>", encoding="utf-8")

    with open(run_dir / "samplesheet.csv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["sample", "fastq_1", "fastq_2", "strandedness", "condition"])
        w.writerow(["001", "/data/001_R1.fastq.gz", "/data/001_R2.fastq.gz", "auto", "Control"])
        w.writerow(["002", "/data/002_R1.fastq.gz", "/data/002_R2.fastq.gz", "auto", "Control"])
        w.writerow(["003", "/data/003_R1.fastq.gz", "/data/003_R2.fastq.gz", "auto", "Treated"])
        w.writerow(["004", "/data/004_R1.fastq.gz", "/data/004_R2.fastq.gz", "auto", "Treated"])

    client = TestClient(create_app(token=_AUTH_TOKEN))
    imp_resp = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(run_dir), "gtf_path": str(gtf_path), "species": "human"},
        headers=_HEADERS,
    )
    assert imp_resp.status_code == 200, imp_resp.text
    summary = DatasetSummary.model_validate(imp_resp.json())

    assert summary.source_type == "nfcore_merged"
    assert summary.upstream_pipeline is not None
    assert summary.upstream_pipeline.mode == "nfcore_rnaseq"
    assert [s.sample_id for s in summary.samples] == ["001", "002", "003", "004"]

    ds = REGISTRY.get_dataset(summary.dataset_id)
    assert list(ds.counts_df.columns) == ["001", "002", "003", "004"]  # type: ignore[union-attr]
    assert "000123" in ds.counts_df.index  # type: ignore[union-attr]
    assert ds.counts_scaling_mode == "lengthScaledTPM"
    assert ds.raw_counts_df is not None
    assert ds.abundance_tpm_df is not None
    assert ds.avg_length_df is not None

    # Downstream DESeq2 + diagnostics
    contrast = summary.available_contrasts[0]
    de_resp = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={
            "dataset_id": summary.dataset_id,
            "contrast": contrast.model_dump(),
            "fit_mode": "global",
            "design_formula": "~ condition",
            "min_count": 5,
            "min_samples": 2,
        },
        headers=_HEADERS,
    )
    assert de_resp.status_code == 200, de_resp.text
    de_res = DeseqResult.model_validate(de_resp.json())
    assert de_res.fit_summary.samples_included == ["001", "002", "003", "004"]
    assert any(r.gene_id == "000123" for r in de_res.rows)

    diag_resp = client.post(
        API_ROUTES["DESEQ_DIAGNOSTICS"],
        json={"dataset_id": summary.dataset_id, "analysis_id": de_res.analysis_id},
        headers=_HEADERS,
    )
    assert diag_resp.status_code == 200, diag_resp.text
    diag_res = DeseqDiagnosticsResult.model_validate(diag_resp.json())
    assert diag_res.design_guardrails.design_full_rank is True
    assert [b.sample_id for b in diag_res.cooks_boxes] == ["001", "002", "003", "004"]

    # Workspace restore round-trip preserving Phase 3 upstream fields
    ws = SeqAnalystWorkspaceFile(
        saved_at_utc="2026-11-25T00:00:00Z",
        project_name="nfcore_roundtrip",
        dataset_summary=summary,
        sample_metadata=summary.samples,
        active_contrast=contrast,
        cached_deseq=de_res,
        upstream_pipeline=summary.upstream_pipeline,
        raw_fastq_paths=summary.raw_fastq_paths,
        fastq_md5s=summary.fastq_md5s,
        salmon_mapping_stats=summary.salmon_mapping_stats,
    )
    REGISTRY.datasets.clear()
    REGISTRY.deseq_analyses.clear()
    rest_resp = client.post(
        API_ROUTES["WORKSPACE_RESTORE"],
        json={"workspace": ws.model_dump(mode="json")},
        headers=_HEADERS,
    )
    assert rest_resp.status_code == 200, rest_resp.text
    rest_body = rest_resp.json()
    assert rest_body["ok"] is True
    assert rest_body["dataset_id"] == summary.dataset_id
    restored_ds = REGISTRY.get_dataset(summary.dataset_id)
    assert restored_ds.upstream_pipeline is not None
    assert restored_ds.upstream_pipeline.mode == "nfcore_rnaseq"
    assert restored_ds.raw_fastq_paths == summary.raw_fastq_paths
    assert len(restored_ds.salmon_mapping_stats) == 4


def test_import_pipeline_run_malformed_400_and_404_rejections(tmp_path: Path) -> None:
    """
    Malformed & missing inputs must map deterministically to 404 or 400 (never 500):
    1. Nonexistent output_dir -> 404
    2. Empty directory -> 400
    3. quant.sf dir without gtf_path -> 400
    4. Corrupt .gtf.gz -> 400
    5. quant.sf missing Name column -> 400
    6. 0-row merged TSV -> 400
    7. 0-sample merged TSV -> 400
    """
    client = TestClient(create_app(token=_AUTH_TOKEN))

    # 1. Nonexistent output_dir -> 404
    r_missing = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(tmp_path / "does_not_exist")},
        headers=_HEADERS,
    )
    assert r_missing.status_code == 404

    # 2. Empty directory -> 400
    empty_dir = tmp_path / "empty_dir"
    empty_dir.mkdir()
    r_empty = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(empty_dir)},
        headers=_HEADERS,
    )
    assert r_empty.status_code == 400

    # 3. quant.sf without gtf_path -> 400
    q_only_dir = tmp_path / "q_only"
    _write_quant_sf(q_only_dir / "salmon" / "S1" / "quant.sf", [("ENST1", 1000, 900.0, 10.0, 50.0)])
    r_no_gtf = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(q_only_dir)},
        headers=_HEADERS,
    )
    assert r_no_gtf.status_code == 400

    # 4. Corrupt .gtf.gz -> 400
    bad_gtf = tmp_path / "corrupt.gtf.gz"
    bad_gtf.write_bytes(b"not-a-valid-gzip-stream-\x00\xff\xfe")
    r_bad_gtf = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(q_only_dir), "gtf_path": str(bad_gtf)},
        headers=_HEADERS,
    )
    assert r_bad_gtf.status_code == 400

    # 5. quant.sf missing Name column -> 400
    good_gtf = tmp_path / "valid_for_bad_quant.gtf.gz"
    _write_gtf_gz(good_gtf, [("ENSG1", "ENST1", "G1")])
    bad_q_dir = tmp_path / "bad_quant"
    q_bad = bad_q_dir / "salmon" / "S1" / "quant.sf"
    q_bad.parent.mkdir(parents=True)
    q_bad.write_text("Transcript\tLength\tEffectiveLength\tTPM\tNumReads\nENST1\t1000\t900\t10\t50\n", encoding="utf-8")
    r_bad_q = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(bad_q_dir), "gtf_path": str(good_gtf)},
        headers=_HEADERS,
    )
    assert r_bad_q.status_code == 400

    # 6. 0-row merged TSV -> 400
    zero_row_dir = tmp_path / "zero_row_merged"
    (zero_row_dir / "star_salmon").mkdir(parents=True)
    (zero_row_dir / "star_salmon" / "salmon.merged.gene_counts_length_scaled.tsv").write_text(
        "gene_id\tgene_name\tS1\tS2\n", encoding="utf-8"
    )
    r_zero_row = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(zero_row_dir)},
        headers=_HEADERS,
    )
    assert r_zero_row.status_code == 400

    # 7. 0-sample merged TSV -> 400
    zero_samp_dir = tmp_path / "zero_samp_merged"
    (zero_samp_dir / "star_salmon").mkdir(parents=True)
    (zero_samp_dir / "star_salmon" / "salmon.merged.gene_counts_length_scaled.tsv").write_text(
        "gene_id\tgene_name\nENSG1\tG1\n", encoding="utf-8"
    )
    r_zero_samp = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(zero_samp_dir)},
        headers=_HEADERS,
    )
    assert r_zero_samp.status_code == 400


def test_fastq_md5_geo_pack_and_ctrl_2_pairing(tmp_path: Path) -> None:
    """
    Verify FASTQ MD5 -> `POST /api/v1/export/geo-pack`:
    - `Ctrl_2_R1.fastq.gz` maps to `raw_file` and `Ctrl_2_R2.fastq.gz` to `raw_file_2`.
    - Explicit `req.raw_fastq_paths` overrides stale `upstream_pipeline_config.samples`.
    - Real MD5 digests on disk match `hashlib.md5` in `checksums_md5.tsv` and `geo_submission_metadata.xlsx`.
    - Missing FASTQ yields `PENDING_MD5_COMPUTATION` unless persisted in `ds.fastq_md5s`.
    """
    # Import a tiny matrix dataset
    counts_csv = tmp_path / "counts.csv"
    counts_csv.write_text(
        "gene_id,Ctrl_1,Ctrl_2,Treat_1,Treat_2\n"
        "ENSG000001,100,120,250,280\n"
        "ENSG000002,200,220,90,85\n",
        encoding="utf-8",
    )
    design_csv = tmp_path / "design.csv"
    design_csv.write_text(
        "sample_id,condition\n"
        "Ctrl_1,Control\n"
        "Ctrl_2,Control\n"
        "Treat_1,Treated\n"
        "Treat_2,Treated\n",
        encoding="utf-8",
    )

    client = TestClient(create_app(token=_AUTH_TOKEN))
    imp = client.post(
        API_ROUTES["IMPORT_MATRIX"],
        json={"counts_path": str(counts_csv), "metadata_path": str(design_csv), "species": "human"},
        headers=_HEADERS,
    )
    assert imp.status_code == 200, imp.text
    ds_summary = DatasetSummary.model_validate(imp.json())
    ds = REGISTRY.get_dataset(ds_summary.dataset_id)

    # Create real FASTQ files on disk
    fq_dir = tmp_path / "fastqs"
    fq_dir.mkdir()
    fq_files = {
        "Ctrl_2_R1": fq_dir / "Ctrl_2_R1.fastq.gz",
        "Ctrl_2_R2": fq_dir / "Ctrl_2_R2.fastq.gz",
        "Treat_1_R1": fq_dir / "Treat_1_R1.fastq.gz",
        "Treat_1_R2": fq_dir / "Treat_1_R2.fastq.gz",
    }
    expected_md5: dict[str, str] = {}
    for key, fpath in fq_files.items():
        payload = f"@READ_{key}\nACGTACGT\n+\nIIIIIIII\n".encode()
        fpath.write_bytes(payload)
        expected_md5[fpath.name] = hashlib.md5(payload).hexdigest()

    # Attach stale upstream_pipeline_config.samples that req.raw_fastq_paths MUST override
    from seqanalyst_engine.schemas import FastqPairRow, PipelineRunConfig

    ds.upstream_pipeline_config = PipelineRunConfig(
        run_id="stale_run",
        project_name="stale",
        outdir=str(tmp_path / "stale_out"),
        samples=[
            FastqPairRow(
                sample_id="Ctrl_2",
                fastq_1="/stale/Ctrl_2_STALE_R1.fastq.gz",
                fastq_2="/stale/Ctrl_2_STALE_R2.fastq.gz",
                read_type="PE",
                condition="Control",
            ),
            FastqPairRow(
                sample_id="Treat_1",
                fastq_1="/stale/Treat_1_STALE_R1.fastq.gz",
                fastq_2="/stale/Treat_1_STALE_R2.fastq.gz",
                read_type="PE",
                condition="Treated",
            ),
        ],
    )

    geo_out_a = tmp_path / "geo_a"
    r_geo_a = client.post(
        API_ROUTES["EXPORT_GEO_PACK"],
        json={
            "dataset_id": ds.dataset_id,
            "output_dir": str(geo_out_a),
            "raw_fastq_paths": [str(p) for p in fq_files.values()],
        },
        headers=_HEADERS,
    )
    assert r_geo_a.status_code == 200, r_geo_a.text
    geo_a = GeoPackExportResult.model_validate(r_geo_a.json())

    with open(geo_a.md5_table_path, "r", encoding="utf-8") as fh:
        md5_rows = {row["filename"]: row for row in csv.DictReader(fh, delimiter="\t")}
    for fname, digest in expected_md5.items():
        assert md5_rows[fname]["md5_checksum"] == digest
        assert md5_rows[fname]["file_role"] == "raw_fastq"

    wb = openpyxl.load_workbook(geo_a.metadata_xlsx_path)
    samples_ws = wb["SAMPLES"]
    headers = [cell.value for cell in samples_ws[1]]
    idx_name = headers.index("Sample_name")
    idx_r1 = headers.index("raw_file")
    idx_r2 = headers.index("raw_file_2")
    by_sample = {row[idx_name]: row for row in samples_ws.iter_rows(min_row=2, values_only=True)}
    assert by_sample["Ctrl_2"][idx_r1] == "Ctrl_2_R1.fastq.gz"
    assert by_sample["Ctrl_2"][idx_r2] == "Ctrl_2_R2.fastq.gz"
    assert by_sample["Treat_1"][idx_r1] == "Treat_1_R1.fastq.gz"
    assert by_sample["Treat_1"][idx_r2] == "Treat_1_R2.fastq.gz"
    assert "STALE" not in str(by_sample["Ctrl_2"][idx_r1])

    # Missing FASTQ without precomputed MD5 -> PENDING_MD5_COMPUTATION vs persisted ds.fastq_md5s
    persisted_digest = hashlib.md5(b"persisted-ctrl1").hexdigest()
    ds.fastq_md5s = {"/absent/Ctrl_1_R1.fastq.gz": persisted_digest}
    geo_out_b = tmp_path / "geo_b"
    r_geo_b = client.post(
        API_ROUTES["EXPORT_GEO_PACK"],
        json={
            "dataset_id": ds.dataset_id,
            "output_dir": str(geo_out_b),
            "raw_fastq_paths": [
                "/absent/Ctrl_1_R1.fastq.gz",
                "/absent/Treat_2_R1.fastq.gz",
            ],
        },
        headers=_HEADERS,
    )
    assert r_geo_b.status_code == 200, r_geo_b.text
    geo_b = GeoPackExportResult.model_validate(r_geo_b.json())
    with open(geo_b.md5_table_path, "r", encoding="utf-8") as fh:
        md5_b = {row["filename"]: row["md5_checksum"] for row in csv.DictReader(fh, delimiter="\t")}
    assert md5_b["Ctrl_1_R1.fastq.gz"] == persisted_digest
    assert md5_b["Treat_2_R1.fastq.gz"] == "PENDING_MD5_COMPUTATION"


def test_export_nextflow_bundle_and_provenance_methods_reviewer2(tmp_path: Path) -> None:
    """
    Verify `POST /api/v1/export/nextflow-bundle` (Mode 1, Mode 2, and `"rat"` species),
    schema conformance against `params_contract.json` & `samplesheet.schema.json`,
    optional `nextflow config -flat`, plus `export_manuscript_text`,
    `export_reviewer_defense` (70%/50% mapping thresholds), `build_provenance`, and
    `export_batch_zip`.
    """
    params_contract = json.loads(
        (REPO_ROOT / "pipeline" / "schema" / "params_contract.json").read_text(encoding="utf-8")
    )
    ss_schema = json.loads(
        (REPO_ROOT / "pipeline" / "nfcore" / "samplesheet.schema.json").read_text(encoding="utf-8")
    )

    # Create Mode 1 dataset via import_pipeline_run with Ctrl_2 sample & mapping stats
    run_dir = tmp_path / "bundle_run"
    gtf_path = tmp_path / "bundle_genes.gtf.gz"
    _write_gtf_gz(
        gtf_path,
        [
            ("ENSG00000141510.18", "ENST00000269305.9", "TP53"),
            ("ENSG00000012048.23", "ENST00000357654.9", "BRCA1"),
        ],
    )
    for sid, map_pct in [("Ctrl_1", 78.0), ("Ctrl_2", 84.0), ("Treat_1", 75.0), ("Treat_2", 81.0)]:
        qdir = run_dir / "salmon" / sid
        _write_quant_sf(
            qdir / "quant.sf",
            [
                ("ENST00000269305.9", 2500, 2200.0, 40.0, 120.0),
                ("ENST00000357654.9", 3200, 2900.0, 60.0, 180.0),
            ],
        )
        _write_meta_info(qdir, num_processed=100000, num_mapped=int(1000 * map_pct), percent_mapped=map_pct)
        _write_fastp_json(run_dir / "fastp" / f"{sid}.fastp.json", before_reads=100000, after_reads=95000)

    with open(run_dir / "samplesheet.csv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["sample", "fastq_1", "fastq_2", "strandedness", "condition", "md5_1", "md5_2"])
        for sid, cond in [("Ctrl_1", "Control"), ("Ctrl_2", "Control"), ("Treat_1", "Treated"), ("Treat_2", "Treated")]:
            w.writerow(
                [
                    sid,
                    f"/fq/{sid}_R1.fastq.gz",
                    f"/fq/{sid}_R2.fastq.gz",
                    "auto",
                    cond,
                    hashlib.md5(f"{sid}_1".encode()).hexdigest(),
                    hashlib.md5(f"{sid}_2".encode()).hexdigest(),
                ]
            )

    client = TestClient(create_app(token=_AUTH_TOKEN))
    imp = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(run_dir), "gtf_path": str(gtf_path), "species": "human"},
        headers=_HEADERS,
    )
    assert imp.status_code == 200, imp.text
    summary = DatasetSummary.model_validate(imp.json())

    # 1. Mode 1 bundle export + contract validation
    b1_dir = tmp_path / "bundle_mode1"
    r_b1 = client.post(
        API_ROUTES["EXPORT_NEXTFLOW_BUNDLE"],
        json={
            "dataset_id": summary.dataset_id,
            "output_dir": str(b1_dir),
            "mode": "salmonflow_dsl2",
            "profile": "docker",
        },
        headers=_HEADERS,
    )
    assert r_b1.status_code == 200, r_b1.text
    b1 = NextflowBundleExportResponse.model_validate(r_b1.json())
    assert len(b1.written_files) == 3
    assert "pipeline/main.nf" in b1.launch_command
    assert "-profile docker" in b1.launch_command

    p1 = json.loads(b1.params_json)
    assert p1["species"] == "human"
    assert validate_draft7_schema(p1, params_contract) == []

    ss_rows = list(csv.DictReader(io.StringIO(b1.samplesheet_csv)))
    assert list(ss_rows[0].keys()) == ["sample", "fastq_1", "fastq_2", "strandedness"]
    assert validate_draft7_schema(ss_rows, ss_schema) == []
    ctrl2_row = next(r for r in ss_rows if r["sample"] == "Ctrl_2")
    assert ctrl2_row["fastq_1"].endswith("Ctrl_2_R1.fastq.gz")
    assert ctrl2_row["fastq_2"].endswith("Ctrl_2_R2.fastq.gz")

    # 2. Mode 2 bundle export + "rat" species omission from params.json
    ds = REGISTRY.get_dataset(summary.dataset_id)
    ds.species = "rat"
    b2_dir = tmp_path / "bundle_mode2"
    r_b2 = client.post(
        API_ROUTES["EXPORT_NEXTFLOW_BUNDLE"],
        json={
            "dataset_id": summary.dataset_id,
            "output_dir": str(b2_dir),
            "mode": "nfcore_rnaseq",
            "profile": "singularity",
        },
        headers=_HEADERS,
    )
    assert r_b2.status_code == 200, r_b2.text
    b2 = NextflowBundleExportResponse.model_validate(r_b2.json())
    assert "nf-core/rnaseq" in b2.launch_command
    assert "-profile singularity" in b2.launch_command
    p2 = json.loads(b2.params_json)
    assert "species" not in p2
    assert validate_draft7_schema(p2, params_contract) == []

    # Optional native Nextflow config validation strictly in tmp_path
    nf_bin = _find_nextflow_bin()
    if nf_bin is not None:
        before_root_nf = {(p.name, p.stat().st_mtime_ns) for p in REPO_ROOT.glob(".nextflow*")}
        before_root_work = (REPO_ROOT / "work").exists()
        env = dict(os.environ)
        env["NXF_OFFLINE"] = "true"
        env["NXF_ANSI_LOG"] = "false"
        env["NXF_LOG_FILE"] = str(tmp_path / ".nextflow_bundle.log")
        cfg_proc = subprocess.run(
            [nf_bin, "-C", str(b1_dir / "nextflow.config"), "config", "-flat"],
            cwd=str(b1_dir),
            env=env,
            capture_output=True,
            text=True,
            timeout=90,
            check=False,
        )
        assert cfg_proc.returncode == 0, cfg_proc.stderr
        assert {(p.name, p.stat().st_mtime_ns) for p in REPO_ROOT.glob(".nextflow*")} == before_root_nf
        assert (REPO_ROOT / "work").exists() == before_root_work

    # Restore species to human for manuscript / defense / provenance checks
    ds.species = "human"

    # 3. Manuscript text & citations
    r_ms = client.post(
        API_ROUTES["EXPORT_MANUSCRIPT_TEXT"],
        json={"dataset_id": summary.dataset_id, "output_dir": str(tmp_path)},
        headers=_HEADERS,
    )
    assert r_ms.status_code == 200, r_ms.text
    ms = ManuscriptTextResponse.model_validate(r_ms.json())
    for kw in ("FastQC", "fastp", "Salmon", "tximport", "MultiQC", "SalmonFlow-DSL2"):
        assert kw in ms.methods_text
    assert any("Soneson" in c for c in ms.citations)
    assert any("Di Tommaso" in c for c in ms.citations)
    assert any("Patro" in c for c in ms.citations)

    # 4. Reviewer #2 defense mapping-rate thresholds (strong >=70%, caution 50-70%, action_needed <50%)
    def _defense_mapping_point(min_pct: float) -> tuple[str, ReviewerDefenseResponse]:
        ds.salmon_mapping_stats = [
            SalmonSampleMappingStat(
                sample_id="Ctrl_1",
                condition="Control",
                num_processed=100000,
                num_mapped=int(min_pct * 1000),
                percent_mapped=min_pct,
                percent_trimmed=4.0,
            ),
            SalmonSampleMappingStat(
                sample_id="Treat_1",
                condition="Treated",
                num_processed=100000,
                num_mapped=85000,
                percent_mapped=85.0,
                percent_trimmed=5.0,
            ),
        ]
        resp = client.post(
            API_ROUTES["EXPORT_REVIEWER_DEFENSE"],
            json={"dataset_id": summary.dataset_id},
            headers=_HEADERS,
        )
        assert resp.status_code == 200, resp.text
        rd = ReviewerDefenseResponse.model_validate(resp.json())
        pt = next(p for p in rd.defense_points if "Mapping Rate" in p.topic)
        return pt.status, rd

    st_strong, rd_strong = _defense_mapping_point(72.0)
    assert st_strong == "strong"
    assert "8 checksum(s)" in rd_strong.data_availability_text
    assert "Nextflow" in rd_strong.code_availability_text

    st_caution, _ = _defense_mapping_point(62.5)
    assert st_caution == "caution"

    st_action, _ = _defense_mapping_point(42.0)
    assert st_action == "action_needed"

    # 5. Provenance & Batch ZIP with nextflow/ bundle
    prov = build_provenance(summary.dataset_id)
    assert isinstance(prov, ProvenanceManifest)
    assert prov.upstream_pipeline is not None
    assert len(prov.fastq_md5s) == 8
    assert len(prov.salmon_mapping_stats) == 2

    zip_path = tmp_path / "batch_export.zip"
    r_zip = client.post(
        API_ROUTES["EXPORT_BATCH_ZIP"],
        json={"dataset_id": summary.dataset_id, "output_zip_path": str(zip_path)},
        headers=_HEADERS,
    )
    assert r_zip.status_code == 200, r_zip.text
    zip_res = BatchExportResult.model_validate(r_zip.json())
    for expected_member in (
        "seqanalyst_provenance.json",
        "nextflow/samplesheet.csv",
        "nextflow/params.json",
        "nextflow/nextflow.config",
        "nextflow/launch_command.txt",
    ):
        assert expected_member in zip_res.included_files

    with zipfile.ZipFile(zip_path, "r") as zf:
        names = set(zf.namelist())
        assert "seqanalyst_provenance.json" in names
        assert "nextflow/samplesheet.csv" in names
        assert "nextflow/params.json" in names
        assert "nextflow/nextflow.config" in names
        assert "nextflow/launch_command.txt" in names
        prov_json = ProvenanceManifest.model_validate_json(zf.read("seqanalyst_provenance.json"))
        assert prov_json.upstream_pipeline is not None


def test_import_salmonflow_merged_and_layout_source_data_salmon_qc(tmp_path: Path) -> None:
    """
    Verify Mode 1 `salmonflow_merged` (`tximport/merged_lengthScaledTPM.csv` +
    `merged_tpm.csv`) ingestion and `POST /api/v1/export/layout-source-data` with
    `chart_type="salmon_mapping_qc"`.
    """
    run_dir = tmp_path / "salmonflow_merged_run"
    txi_dir = run_dir / "tximport"
    txi_dir.mkdir(parents=True)

    sample_defs = [
        ("Ctrl_1", "Control", 83.5, 100000, 96000),
        ("Ctrl_2", "Control", 79.2, 100000, 95000),
        ("Treat_1", "Treated", 86.1, 100000, 97000),
        ("Treat_2", "Treated", 81.8, 100000, 94000),
    ]
    sample_ids = [s[0] for s in sample_defs]

    gtf_path = tmp_path / "salmonflow_merged.gtf.gz"
    _write_gtf_gz(
        gtf_path,
        [
            ("ENSG00000182378.10_PAR_Y", "ENST00000367770.8_PAR_Y", "PLCXD1"),
            ("ENSG00000141510.18", "ENST00000269305.9", "TP53"),
            ("ENSG00000012048.23", "ENST00000357654.9", "BRCA1"),
        ],
    )

    with open(txi_dir / "merged_lengthScaledTPM.csv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["gene_id", *sample_ids])
        w.writerow(["ENSG00000182378.10_PAR_Y", 52, 55, 118, 125])
        w.writerow(["ENSG00000141510.18", 120, 130, 340, 360])
        w.writerow(["ENSG00000012048.23", 210, 220, 580, 610])

    with open(txi_dir / "merged_tpm.csv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["gene_id", *sample_ids])
        w.writerow(["ENSG00000182378.10_PAR_Y", 11.2, 12.0, 24.5, 25.1])
        w.writerow(["ENSG00000141510.18", 35.0, 37.5, 92.0, 95.5])
        w.writerow(["ENSG00000012048.23", 58.0, 60.2, 148.0, 152.3])

    for sid, cond, map_pct, before_r, after_r in sample_defs:
        qdir = run_dir / "salmon" / sid
        _write_quant_sf(
            qdir / "quant.sf",
            [
                ("ENST00000367770.8_PAR_Y", 1200, 1000.0, 12.0, 50.0),
                ("ENST00000269305.9", 2500, 2200.0, 40.0, 120.0),
                ("ENST00000357654.9", 3200, 2900.0, 60.0, 210.0),
            ],
        )
        _write_meta_info(
            qdir,
            num_processed=after_r,
            num_mapped=int(after_r * map_pct / 100.0),
            percent_mapped=map_pct,
        )
        _write_fastp_json(
            run_dir / "fastp" / f"{sid}.fastp.json",
            before_reads=before_r,
            after_reads=after_r,
        )

    with open(run_dir / "samplesheet.csv", "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["sample", "fastq_1", "fastq_2", "strandedness", "condition"])
        for sid, cond, *_ in sample_defs:
            w.writerow([sid, f"/fq/{sid}_R1.fastq.gz", f"/fq/{sid}_R2.fastq.gz", "auto", cond])

    client = TestClient(create_app(token=_AUTH_TOKEN))
    r_imp = client.post(
        API_ROUTES["IMPORT_PIPELINE_RUN"],
        json={"output_dir": str(run_dir), "gtf_path": str(gtf_path), "species": "human"},
        headers=_HEADERS,
    )
    assert r_imp.status_code == 200, r_imp.text
    summary = DatasetSummary.model_validate(r_imp.json())
    assert summary.source_type == "salmonflow_merged"
    assert summary.upstream_pipeline is not None
    assert summary.upstream_pipeline.mode == "salmonflow_dsl2"
    assert "ENSG00000182378_PAR_Y" in summary.par_y_genes_preserved
    assert len(summary.salmon_mapping_stats) == 4

    ds = REGISTRY.get_dataset(summary.dataset_id)
    assert ds is not None
    assert ds.counts_scaling_mode == "lengthScaledTPM"
    assert ds.abundance_tpm_df is not None
    assert ds.raw_counts_df is not None
    assert ds.avg_length_df is not None

    layout_xlsx = tmp_path / "layout_source_data.xlsx"
    r_src = client.post(
        API_ROUTES["EXPORT_LAYOUT_SOURCE_DATA"],
        json={
            "dataset_id": summary.dataset_id,
            "output_path": str(layout_xlsx),
            "layout": {
                "layout_id": "layout_qc_1",
                "name": "Upstream QC Layout",
                "panels": [
                    {
                        "slot_id": "slot_1",
                        "panel_tag": "a",
                        "chart_type": "salmon_mapping_qc",
                        "x_mm": 0.0,
                        "y_mm": 0.0,
                        "width_mm": 90.0,
                        "height_mm": 60.0,
                    }
                ],
            },
        },
        headers=_HEADERS,
    )
    assert r_src.status_code == 200, r_src.text
    src_res = SourceDataResponse.model_validate(r_src.json())
    assert "Panel_a_salmon_mapping_qc" in src_res.sheet_names
    assert src_res.row_counts["Panel_a_salmon_mapping_qc"] == 4

    wb = openpyxl.load_workbook(src_res.xlsx_path)
    ws = wb["Panel_a_salmon_mapping_qc"]
    hdrs = [cell.value for cell in ws[1]]
    assert hdrs == [
        "sample_id",
        "condition",
        "num_processed",
        "num_mapped",
        "percent_mapped",
        "num_decoy_fragments",
        "percent_trimmed",
        "raw_reads",
        "trimmed_reads",
        "library_type",
        "salmon_version",
    ]
    rows_by_sid = {row[0]: row for row in ws.iter_rows(min_row=2, values_only=True)}
    assert set(rows_by_sid.keys()) == set(sample_ids)
    assert rows_by_sid["Ctrl_1"][1] == "Control"
    assert rows_by_sid["Ctrl_1"][4] == 83.5
    assert rows_by_sid["Ctrl_1"][6] == 4.0
    assert rows_by_sid["Ctrl_1"][9] == "ISR"
    assert rows_by_sid["Ctrl_1"][10] == "2.11.0"
