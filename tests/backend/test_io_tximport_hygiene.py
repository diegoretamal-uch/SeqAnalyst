from __future__ import annotations

import gzip
import os
import time
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd
import pytest

from seqanalyst_engine.deseq_runner import run_deseq
from seqanalyst_engine.io_parsers import (
    compute_tximport_matrices,
    detect_file,
    import_external_de,
    import_matrix,
    load_or_build_tx2gene,
    strip_ensembl_version,
)
from seqanalyst_engine.resources import parse_gmt_file
from seqanalyst_engine.schemas import DeseqRequest, ImportExternalDERequest, ImportMatrixRequest
from conftest import DEMO_DIR


def test_strip_ensembl_version_preserves_par_y_and_strips_gencode_pipe() -> None:
    assert strip_ensembl_version("ENSG00000000003.16") == "ENSG00000000003"
    assert strip_ensembl_version("ENSG00000182378.14_PAR_Y") == "ENSG00000182378_PAR_Y"
    assert strip_ensembl_version("ENSMUSG00000000001.5") == "ENSMUSG00000000001"
    assert strip_ensembl_version("ENSG00000182378.14_PAR_Y|PLCXD1|protein_coding") == "ENSG00000182378_PAR_Y"
    assert strip_ensembl_version("GAPDH") == "GAPDH"


def test_tximport_bioconductor_math_parity_and_gencode_pipes(tmp_path: Path) -> None:
    """
    Verify Python tximport equations for `counts`, `abundance`, `length`, `scaledTPM`,
    and `lengthScaledTPM` match exact Bioconductor tximport equations within < 1e-6,
    including GENCODE `|` headers and size+mtime-keyed tx2gene cache hits.
    """
    gtf_path = tmp_path / "gencode_test.gtf"
    gtf_lines = [
        'chr1\tHAVANA\ttranscript\t1\t1000\t.\t+\t.\tgene_id "ENSG00000000003.16"; transcript_id "ENST00000373020.9|ENSG00000000003.16|TSPAN6";',
        'chr1\tHAVANA\ttranscript\t1\t2000\t.\t+\t.\tgene_id "ENSG00000000003.16"; transcript_id "ENST00000494424.1|ENSG00000000003.16|TSPAN6";',
        'chrX\tHAVANA\ttranscript\t1\t1500\t.\t+\t.\tgene_id "ENSG00000182378.14_PAR_Y"; transcript_id "ENST00000399012.6_PAR_Y|ENSG00000182378.14_PAR_Y|PLCXD1";',
        'chr2\tHAVANA\ttranscript\t1\t1200\t.\t+\t.\tgene_id "ENSG00000111640.15"; transcript_id "ENST00000229239.10|ENSG00000111640.15|GAPDH";',
    ]
    gtf_path.write_text("\n".join(gtf_lines) + "\n", encoding="utf-8")

    # Create 2 sample quant.sf files with GENCODE `|` headers
    s1_dir = tmp_path / "S1"
    s2_dir = tmp_path / "S2"
    s1_dir.mkdir()
    s2_dir.mkdir()

    s1_rows = [
        ("ENST00000373020.9|ENSG00000000003.16|extra", 1200, 1000.0, 40.0, 80.5),
        ("ENST00000494424.1|ENSG00000000003.16|extra", 2400, 2200.0, 20.0, 88.0),
        ("ENST00000399012.6_PAR_Y|ENSG00000182378.14_PAR_Y|extra", 1500, 1300.0, 10.0, 26.0),
        ("ENST00000229239.10|ENSG00000111640.15|extra", 1200, 1050.0, 0.0, 0.0),
    ]
    s2_rows = [
        ("ENST00000373020.9|ENSG00000000003.16|extra", 1200, 950.0, 15.0, 30.0),
        ("ENST00000494424.1|ENSG00000000003.16|extra", 2400, 2100.0, 45.0, 189.0),
        ("ENST00000399012.6_PAR_Y|ENSG00000182378.14_PAR_Y|extra", 1500, 1350.0, 25.0, 67.5),
        ("ENST00000229239.10|ENSG00000111640.15|extra", 1200, 1100.0, 5.0, 11.0),
    ]
    for d, rows in [(s1_dir, s1_rows), (s2_dir, s2_rows)]:
        df_q = pd.DataFrame(rows, columns=["Name", "Length", "EffectiveLength", "TPM", "NumReads"])
        df_q.to_csv(d / "quant.sf", sep="\t", index=False)

    qdirs = {"S1": str(s1_dir), "S2": str(s2_dir)}

    # First call: cache miss; second call: cache hit
    tx2gene_1, hit1 = load_or_build_tx2gene(gtf_path, strip_version=True)
    tx2gene_2, hit2 = load_or_build_tx2gene(gtf_path, strip_version=True)
    assert hit1 is False
    assert hit2 is True
    assert tx2gene_1["ENST00000399012.6_PAR_Y"] == "ENSG00000182378_PAR_Y"

    # Touch GTF mtime -> cache miss again
    st = gtf_path.stat()
    os.utime(gtf_path, ns=(st.st_atime_ns, st.st_mtime_ns + 1_000_000))
    _, hit3 = load_or_build_tx2gene(gtf_path, strip_version=True)
    assert hit3 is False

    # Verify all 3 modes: counts, scaledTPM, lengthScaledTPM
    sel_ls, raw_c, tpm_df, len_df, ls_df, cache_hit, _, _, par_y = compute_tximport_matrices(
        qdirs, gtf_path, counts_from_abundance="lengthScaledTPM", strip_ensembl=True
    )
    assert cache_hit is True
    assert "ENSG00000182378_PAR_Y" in par_y
    assert list(raw_c.index) == ["ENSG00000000003", "ENSG00000182378_PAR_Y", "ENSG00000111640"]

    # Manual Bioconductor reference equations:
    # 1. Raw counts sum
    assert abs(raw_c.loc["ENSG00000000003", "S1"] - (80.5 + 88.0)) < 1e-12
    # 2. Abundance TPM sum
    assert abs(tpm_df.loc["ENSG00000000003", "S1"] - (40.0 + 20.0)) < 1e-12
    # 3. Abundance-weighted effective length (falling back to mean EffectiveLength when TPM=0)
    expected_len_g1_s1 = (40.0 * 1000.0 + 20.0 * 2200.0) / (40.0 + 20.0)
    assert abs(len_df.loc["ENSG00000000003", "S1"] - expected_len_g1_s1) < 1e-10
    assert abs(len_df.loc["ENSG00000111640", "S1"] - 1050.0) < 1e-10  # zero TPM fallback

    # 4. lengthScaledTPM reference:
    # pseudo = TPM * rowMeans(length)
    # lengthScaledTPM[, j] = pseudo[, j] * sum(counts[, j]) / sum(pseudo[, j])
    ave_len = len_df.mean(axis=1)
    pseudo = tpm_df.multiply(ave_len, axis=0)
    expected_ls = pseudo.multiply(raw_c.sum(axis=0) / pseudo.sum(axis=0), axis=1)
    np.testing.assert_allclose(sel_ls.values, expected_ls.values, rtol=1e-9, atol=1e-9)
    np.testing.assert_allclose(ls_df.values, expected_ls.values, rtol=1e-9, atol=1e-9)
    # Column sums must match raw count library sizes
    np.testing.assert_allclose(sel_ls.sum(axis=0).values, raw_c.sum(axis=0).values, rtol=1e-9, atol=1e-9)

    # 5. scaledTPM mode
    sel_sc, *_ = compute_tximport_matrices(
        qdirs, gtf_path, counts_from_abundance="scaledTPM", strip_ensembl=True
    )
    expected_sc = tpm_df.multiply(raw_c.sum(axis=0) / tpm_df.sum(axis=0), axis=1)
    np.testing.assert_allclose(sel_sc.values, expected_sc.values, rtol=1e-9, atol=1e-9)

    # 6. counts mode
    sel_cnt, *_ = compute_tximport_matrices(
        qdirs, gtf_path, counts_from_abundance="counts", strip_ensembl=True
    )
    np.testing.assert_allclose(sel_cnt.values, raw_c.values, rtol=1e-12, atol=1e-12)


def test_duplicate_ensembl_id_collapsing_at_full_float_precision(tmp_path: Path) -> None:
    """Duplicate IDs after version stripping sum at full float64 precision while _PAR_Y stays distinct."""
    csv_path = tmp_path / "dups.csv"
    df = pd.DataFrame(
        {
            "gene_id": [
                "ENSG00000111640.14",
                "ENSG00000111640.15",
                "ENSG00000182378.14",
                "ENSG00000182378.14_PAR_Y",
            ],
            "Ctrl_1": [100.125, 200.375, 50.0, 25.5],
            "Treat_1": [300.625, 400.25, 60.0, 30.25],
        }
    )
    df.to_csv(csv_path, index=False)

    summary = import_matrix(
        ImportMatrixRequest(counts_path=str(csv_path), species="human", strip_ensembl_version=True)
    )
    assert summary.n_genes_raw == 4
    assert summary.n_genes_after_hygiene == 3
    assert summary.duplicates_collapsed == 1
    assert summary.par_y_genes_preserved == ["ENSG00000182378_PAR_Y"]

    from seqanalyst_engine.state import REGISTRY

    ds = REGISTRY.get_dataset(summary.dataset_id)
    assert ds.counts_df is not None
    assert abs(float(ds.counts_df.loc["ENSG00000111640", "Ctrl_1"]) - 300.5) < 1e-12
    assert abs(float(ds.counts_df.loc["ENSG00000111640", "Treat_1"]) - 700.875) < 1e-12
    assert abs(float(ds.counts_df.loc["ENSG00000182378", "Ctrl_1"]) - 50.0) < 1e-12
    assert abs(float(ds.counts_df.loc["ENSG00000182378_PAR_Y", "Ctrl_1"]) - 25.5) < 1e-12


def test_autodetecting_parsers_across_all_formats(tmp_path: Path) -> None:
    """Verify auto-detection for quant.sf dir, SalmonFlow, nf-core, iDEP, TSV, XLSX, .gmt/.gmt.gz."""
    # 1. quant.sf dir
    q_info = detect_file(str(DEMO_DIR / "quant_sf"))
    assert q_info.detected_format == "quant_sf"
    assert len(q_info.sample_columns) == 12

    # 2. SalmonFlow merged_lengthScaledTPM.csv
    sf_path = tmp_path / "merged_lengthScaledTPM.csv"
    pd.DataFrame({"gene_id": ["ENSG00000111640.15"], "Ctrl_1": [100.0], "Treat_1": [200.0]}).to_csv(
        sf_path, index=False
    )
    assert detect_file(str(sf_path)).detected_format == "salmonflow_merged"

    # 3. nf-core/rnaseq merged TSV
    nf_path = tmp_path / "salmon.merged.gene_counts.tsv"
    pd.DataFrame(
        {"gene_id": ["ENSG00000111640.15"], "gene_name": ["GAPDH"], "Ctrl_1": [100], "Treat_1": [200]}
    ).to_csv(nf_path, sep="\t", index=False)
    nf_info = detect_file(str(nf_path))
    assert nf_info.detected_format == "nfcore_merged"
    assert nf_info.delimiter == "\t"
    nf_summary = import_matrix(ImportMatrixRequest(counts_path=str(nf_path)))
    assert nf_summary.n_genes_after_hygiene == 1

    # 4. Generic XLSX count matrix
    xlsx_path = tmp_path / "generic_counts.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["gene_id", "Ctrl_1", "Ctrl_2", "Treat_1", "Treat_2"])
    ws.append(["GAPDH", 100, 110, 400, 420])
    ws.append(["RPLP0", 200, 205, 198, 202])
    wb.save(xlsx_path)
    xlsx_info = detect_file(str(xlsx_path))
    assert xlsx_info.detected_format == "counts_matrix"
    xlsx_sum = import_matrix(ImportMatrixRequest(counts_path=str(xlsx_path)))
    assert xlsx_sum.n_genes_after_hygiene == 2

    # 5. iDEP Results_full_DESeq2.csv + DEG_Heatmap_Data.csv
    idep_info = detect_file(str(DEMO_DIR / "idep_fixture" / "Results_full_DESeq2.csv"))
    assert idep_info.detected_format == "idep_deseq2"

    # 6. .gmt and .gmt.gz parsers
    gmt_plain = tmp_path / "custom.gmt"
    gmt_plain.write_text("PATHWAY_A\tdesc\tGAPDH\tTNF\tNFKB1\n", encoding="utf-8")
    gmt_gz = tmp_path / "custom.gmt.gz"
    with gzip.open(gmt_gz, "wt", encoding="utf-8") as fh:
        fh.write("PATHWAY_B\tdesc\tRPLP0\tHPRT1\n")
    assert parse_gmt_file(gmt_plain) == {"PATHWAY_A": ["GAPDH", "TNF", "NFKB1"]}
    assert parse_gmt_file(gmt_gz) == {"PATHWAY_B": ["RPLP0", "HPRT1"]}


def test_contrast_direction_verifier_detects_flipped_idep_csv_and_restores_sign() -> None:
    """
    Verify Contrast Direction Verifier reports positive correlation on normal iDEP CSV,
    detects negative correlation on `Results_full_DESeq2_flipped.csv`, and 1-click sign
    flip restores positive correlation and reverses log2FoldChange/stat signs.
    """
    idep_dir = DEMO_DIR / "idep_fixture"

    normal_sum = import_external_de(
        ImportExternalDERequest(
            de_path=str(idep_dir / "Results_full_DESeq2.csv"),
            heatmap_data_path=str(idep_dir / "DEG_Heatmap_Data.csv"),
            treatment_label="Stimulated",
            control_label="Control",
            species="human",
        )
    )
    assert normal_sum.contrast_verification is not None
    assert normal_sum.contrast_verification.verified is True
    assert normal_sum.contrast_verification.is_flipped is False
    assert normal_sum.contrast_verification.pearson_r > 0.9

    flipped_sum = import_external_de(
        ImportExternalDERequest(
            de_path=str(idep_dir / "Results_full_DESeq2_flipped.csv"),
            heatmap_data_path=str(idep_dir / "DEG_Heatmap_Data.csv"),
            treatment_label="Stimulated",
            control_label="Control",
            species="human",
        )
    )
    assert flipped_sum.contrast_verification is not None
    assert flipped_sum.contrast_verification.is_flipped is True
    assert flipped_sum.contrast_verification.pearson_r < -0.9

    # Apply 1-click sign flip via run_deseq(flip_contrast=True)
    contrast = flipped_sum.available_contrasts[0]
    restored = run_deseq(
        DeseqRequest(
            dataset_id=flipped_sum.dataset_id,
            contrast=contrast,
            flip_contrast=True,
        )
    )
    assert restored.contrast_verification is not None
    assert restored.contrast_verification.is_flipped is False
    assert restored.contrast_verification.pearson_r > 0.9
    assert restored.contrast.treatment == "Stimulated"
    assert restored.contrast.control == "Control"

    # Verify GAPDH was restored to positive log2FoldChange
    gapdh = next(r for r in restored.rows if r.symbol == "GAPDH")
    assert gapdh.log2FoldChange > 1.0
    assert gapdh.stat > 0
