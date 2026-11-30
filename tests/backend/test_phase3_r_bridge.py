from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import pytest
from conftest import DEMO_DIR
from fastapi.testclient import TestClient
from seqanalyst_engine import cli
from seqanalyst_engine.export_engine import build_provenance
from seqanalyst_engine.schemas import (
    API_ROUTES,
    ContrastSpec,
    DeseqDiagnosticsResult,
    DeseqResult,
    GseaResult,
    ManuscriptTextResponse,
    ProvenanceManifest,
    RBridgeStatusResponse,
    ReviewerDefenseResponse,
    SampleMetadataRow,
    UpstreamPipelineProvenance,
)
from seqanalyst_engine.server import create_app
from seqanalyst_engine.state import REGISTRY, StoredDataset

_AUTH_TOKEN = "phase3-r-bridge-token"
_HEADERS = {"Authorization": f"Bearer {_AUTH_TOKEN}"}


def _make_mock_r_harness(
    monkeypatch: pytest.MonkeyPatch,
    *,
    has_local: bool = True,
    has_docker: bool = True,
    local_pkgs: dict[str, bool] | None = None,
    docker_pkgs: dict[str, bool] | None = None,
    recorded_calls: list[dict[str, Any]] | None = None,
    reverse_design_cols: bool = False,
    fail_exec_stderr: str | None = None,
) -> None:
    """Install deterministic mocks for `shutil.which` and `subprocess.run` on `r_bridge`."""
    default_pkgs = {
        "DESeq2": True,
        "tximport": True,
        "apeglm": True,
        "fgsea": True,
        "txdbmaker": True,
    }
    l_pkgs = {**default_pkgs, **(local_pkgs or {})}
    d_pkgs = {**default_pkgs, **(docker_pkgs or {})}
    real_run = subprocess.run

    def fake_which(cmd: str) -> str | None:
        if cmd == "Rscript":
            return "/usr/bin/Rscript" if has_local else None
        if cmd == "docker":
            return "/usr/bin/docker" if has_docker else None
        return shutil.which.__wrapped__(cmd) if hasattr(shutil.which, "__wrapped__") else None

    def _probe_stdout(pkgs: dict[str, bool]) -> str:
        lines = ["R_VERSION=R version 4.4.3 (2025-02-28)"]
        for k, v in pkgs.items():
            lines.append(f"PKG:{k}={'1' if v else '0'}")
        return "\n".join(lines) + "\n"

    def _handle_r_exec(workdir: Path, mode: str, cmd_list: list[str], cwd_arg: Any) -> None:
        script_text = (workdir / "run.R").read_text(encoding="utf-8")
        dir_mode = os.stat(workdir).st_mode & 0o777
        if recorded_calls is not None:
            recorded_calls.append(
                {
                    "mode": mode,
                    "cmd": list(cmd_list),
                    "cwd": cwd_arg,
                    "workdir": str(workdir),
                    "dir_mode": dir_mode,
                    "script_text": script_text,
                    "has_txi_length": (workdir / "txi_length.tsv").is_file(),
                }
            )

        if "DESeq2::DESeq" in script_text:
            coldata = pd.read_csv(workdir / "coldata.tsv", sep="\t", dtype=str)
            counts_df = pd.read_csv(workdir / "counts.tsv", sep="\t", dtype={"gene_id": str})
            gene_ids = counts_df["gene_id"].astype(str).tolist()
            sample_ids = [c for c in counts_df.columns if c != "gene_id"]
            mat = counts_df[sample_ids].astype(float).to_numpy()

            m_treat = re.search(r'treat_lvl\s*<-\s*"([^"]+)"', script_text)
            m_ctrl = re.search(r'ctrl_lvl\s*<-\s*"([^"]+)"', script_text)
            m_factor = re.search(r'contrast_factor\s*<-\s*"([^"]+)"', script_text)
            treat_lvl = m_treat.group(1) if m_treat else "Treated"
            ctrl_lvl = m_ctrl.group(1) if m_ctrl else "Control"
            factor_col = m_factor.group(1) if m_factor else "condition"

            cond_map = dict(zip(coldata["sample_id"].astype(str), coldata[factor_col].astype(str)))
            treat_idx = [i for i, s in enumerate(sample_ids) if cond_map.get(s) == treat_lvl]
            ctrl_idx = [i for i, s in enumerate(sample_ids) if cond_map.get(s) == ctrl_lvl]

            rows_res: list[dict[str, Any]] = []
            for gi, gid in enumerate(gene_ids):
                t_mean = float(np.mean(mat[gi, treat_idx])) if treat_idx else 10.0
                c_mean = float(np.mean(mat[gi, ctrl_idx])) if ctrl_idx else 10.0
                base_mean = max(1.0, float(np.mean(mat[gi, :])))
                lfc = float(np.log2((t_mean + 1.0) / (c_mean + 1.0)))
                # Make first few genes clearly significant for LOO & GSEA
                stat = lfc * 4.5 if abs(lfc) > 0.25 else (0.1 if gi % 2 == 0 else -0.1)
                pval = float(max(1e-12, min(0.95, np.exp(-0.5 * stat * stat))))
                padj = min(1.0, pval * (1.2 if abs(stat) > 1.5 else 3.0))
                rows_res.append(
                    {
                        "gene_id": gid,
                        "baseMean": round(base_mean, 4),
                        "log2FoldChange": round(lfc, 5),
                        "log2FoldChange_shrunk": round(lfc * 0.88, 5),
                        "lfcSE": 0.22,
                        "stat": round(stat, 5),
                        "pvalue": pval,
                        "padj": padj,
                        "disp_raw": 0.08,
                        "disp_fitted": 0.09,
                        "disp_map": 0.085,
                        "cooks_max": 0.35 + (0.01 * (gi % 5)),
                    }
                )
            pd.DataFrame(rows_res).to_csv(workdir / "out_results.tsv", sep="\t", index=False)

            norm_df = counts_df.copy()
            for sid in sample_ids:
                norm_df[sid] = norm_df[sid].astype(float) * 1.02
            norm_df.to_csv(workdir / "out_norm_counts.tsv", sep="\t", index=False)

            vst_df = counts_df.copy()
            for sid in sample_ids:
                vst_df[sid] = np.log2(vst_df[sid].astype(float) + 1.0)
            vst_df.to_csv(workdir / "out_vst.tsv", sep="\t", index=False)

            cooks_df = counts_df.copy()
            for s_idx, sid in enumerate(sample_ids):
                cooks_df[sid] = 0.05 + 0.01 * ((s_idx + 1) % 3)
            cooks_df.to_csv(workdir / "out_cooks.tsv", sep="\t", index=False)

            pd.DataFrame({"sample_id": sample_ids, "size_factor": [1.0] * len(sample_ids)}).to_csv(
                workdir / "out_size_factors.tsv", sep="\t", index=False
            )

            # Build R-style model.matrix columns (with optional reversed level ordering to test A vs A2)
            non_ref_levels = sorted({v for v in cond_map.values() if v != ctrl_lvl})
            if reverse_design_cols:
                non_ref_levels.reverse()
            mm_rows: list[dict[str, Any]] = []
            for sid in sample_ids:
                row_d: dict[str, Any] = {"sample_id": sid, "(Intercept)": 1.0}
                for lvl in non_ref_levels:
                    col_name = f"{factor_col}{lvl}"
                    row_d[col_name] = 1.0 if cond_map.get(sid) == lvl else 0.0
                mm_rows.append(row_d)
            pd.DataFrame(mm_rows).to_csv(workdir / "out_design_matrix.tsv", sep="\t", index=False)

            used_txi = "1" if (workdir / "txi_length.tsv").is_file() else "0"
            meta_lines = [
                "shrinkage_method\tapeglm (Bioconductor R)",
                "R\t4.4.3",
                "DESeq2\t1.46.0",
                f"used_tximport\t{used_txi}",
                "apeglm\t1.28.0",
            ]
            if used_txi == "1":
                meta_lines.append("tximport\t1.34.0")
            (workdir / "out_meta.tsv").write_text(
                "\n".join(meta_lines) + "\n",
                encoding="utf-8",
            )
        elif "fgsea::fgseaMultilevel" in script_text:
            rnk_df = pd.read_csv(workdir / "ranks.tsv", sep="\t", dtype={"gene": str})
            ranked_set = set(rnk_df["gene"].astype(str))
            fgsea_rows: list[dict[str, Any]] = []
            for line in (workdir / "genesets.gmt").read_text(encoding="utf-8").splitlines():
                parts = line.split("\t")
                if len(parts) < 3:
                    continue
                pw_name = parts[0]
                overlap = [g for g in parts[2:] if g in ranked_set]
                if len(overlap) >= 2:
                    idx = len(fgsea_rows)
                    nes = 1.85 - 0.35 * idx if idx % 2 == 0 else -1.65 - 0.1 * idx
                    fgsea_rows.append(
                        {
                            "pathway": pw_name,
                            "pval": 0.002 if idx < 3 else 0.04,
                            "padj": 0.01 if idx < 3 else 0.12,
                            "log2err": 0.25,
                            "ES": 0.55 if nes >= 0 else -0.48,
                            "NES": nes,
                            "size": len(overlap),
                            "leadingEdge": ";".join(overlap[: min(5, len(overlap))]),
                        }
                    )
                    if len(fgsea_rows) >= 6:
                        break
            fgsea_cols = [
                "pathway",
                "pval",
                "padj",
                "log2err",
                "ES",
                "NES",
                "size",
                "leadingEdge",
            ]
            fgsea_df = (
                pd.DataFrame(fgsea_rows)
                if fgsea_rows
                else pd.DataFrame(columns=fgsea_cols)
            )
            fgsea_df.to_csv(workdir / "out_fgsea.tsv", sep="\t", index=False)
            (workdir / "out_fgsea_meta.tsv").write_text(
                "R\t4.4.3\nfgsea\t1.32.0\n", encoding="utf-8"
            )

    def fake_run(cmd: Any, **kwargs: Any) -> subprocess.CompletedProcess[str]:
        cmd_list = [str(x) for x in cmd]
        if not cmd_list:
            return real_run(cmd, **kwargs)

        exe = Path(cmd_list[0]).name
        if exe == "Rscript":
            if "-e" in cmd_list:
                return subprocess.CompletedProcess(cmd_list, 0, stdout=_probe_stdout(l_pkgs), stderr="")
            if "run.R" in cmd_list:
                if fail_exec_stderr is not None:
                    return subprocess.CompletedProcess(cmd_list, 1, stdout="", stderr=fail_exec_stderr)
                workdir = Path(str(kwargs.get("cwd") or "."))
                _handle_r_exec(workdir, "local_r", cmd_list, kwargs.get("cwd"))
                return subprocess.CompletedProcess(cmd_list, 0, stdout="", stderr="")

        if exe == "docker":
            if len(cmd_list) >= 3 and cmd_list[1:3] == ["image", "inspect"]:
                return subprocess.CompletedProcess(cmd_list, 0 if has_docker else 1, stdout="[]", stderr="")
            if "-e" in cmd_list:
                return subprocess.CompletedProcess(cmd_list, 0, stdout=_probe_stdout(d_pkgs), stderr="")
            if "run.R" in cmd_list:
                if fail_exec_stderr is not None:
                    return subprocess.CompletedProcess(cmd_list, 1, stdout="", stderr=fail_exec_stderr)
                v_idx = cmd_list.index("-v") + 1
                host_dir = Path(cmd_list[v_idx].split(":", 1)[0])
                _handle_r_exec(host_dir, "docker_r", cmd_list, kwargs.get("cwd"))
                return subprocess.CompletedProcess(cmd_list, 0, stdout="", stderr="")

        return real_run(cmd, **kwargs)

    monkeypatch.setattr(shutil, "which", fake_which)
    monkeypatch.setattr(subprocess, "run", fake_run)


def test_r_bridge_status_endpoint_probes_local_docker_auto_none(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """
    Verify `GET /api/v1/r-bridge/status` across `auto`, `local`, `docker`,
    missing binaries, missing DESeq2 package, and probe timeout.
    """
    client = TestClient(create_app(token=_AUTH_TOKEN))

    # 1. auto prefers local_r when both local and docker have DESeq2
    _make_mock_r_harness(monkeypatch, has_local=True, has_docker=True)
    r1 = client.get(API_ROUTES["R_BRIDGE_STATUS"], params={"r_runtime": "auto"}, headers=_HEADERS)
    assert r1.status_code == 200
    s1 = RBridgeStatusResponse.model_validate(r1.json())
    assert s1.available is True
    assert s1.mode == "local_r"
    assert s1.r_version == "R version 4.4.3 (2025-02-28)"
    assert s1.packages["DESeq2"] is True

    # 2. auto falls back to docker_r when local R lacks DESeq2
    _make_mock_r_harness(
        monkeypatch,
        has_local=True,
        has_docker=True,
        local_pkgs={"DESeq2": False, "fgsea": False},
    )
    r2 = client.get(API_ROUTES["R_BRIDGE_STATUS"], params={"r_runtime": "auto"}, headers=_HEADERS)
    assert r2.status_code == 200
    s2 = RBridgeStatusResponse.model_validate(r2.json())
    assert s2.available is True
    assert s2.mode == "docker_r"
    assert s2.docker_image == "seqanalyst-pipeline"

    # 3. r_runtime=local when Rscript is absent -> available=False, mode="none"
    _make_mock_r_harness(monkeypatch, has_local=False, has_docker=True)
    r3 = client.get(API_ROUTES["R_BRIDGE_STATUS"], params={"r_runtime": "local"}, headers=_HEADERS)
    assert r3.status_code == 200
    s3 = RBridgeStatusResponse.model_validate(r3.json())
    assert s3.available is False
    assert s3.mode == "none"

    # 4. r_runtime=local when Rscript lacks DESeq2 -> available=False, mode="none"
    _make_mock_r_harness(monkeypatch, has_local=True, has_docker=False, local_pkgs={"DESeq2": False})
    r4 = client.get(API_ROUTES["R_BRIDGE_STATUS"], params={"r_runtime": "local"}, headers=_HEADERS)
    assert r4.status_code == 200
    s4 = RBridgeStatusResponse.model_validate(r4.json())
    assert s4.available is False
    assert s4.mode == "none"
    assert s4.packages["DESeq2"] is False

    # 5. r_runtime=docker with custom r_docker_image
    seen_docker_cmds: list[list[str]] = []
    _make_mock_r_harness(monkeypatch, has_local=False, has_docker=True)
    base_run = subprocess.run

    def spy_docker_run(cmd: Any, **kwargs: Any) -> subprocess.CompletedProcess[str]:
        seen_docker_cmds.append([str(x) for x in cmd])
        return base_run(cmd, **kwargs)

    monkeypatch.setattr(subprocess, "run", spy_docker_run)
    r5 = client.get(
        API_ROUTES["R_BRIDGE_STATUS"],
        params={"r_runtime": "docker", "r_docker_image": "ghcr.io/org/r-bio:4.4"},
        headers=_HEADERS,
    )
    assert r5.status_code == 200
    s5 = RBridgeStatusResponse.model_validate(r5.json())
    assert s5.available is True
    assert s5.mode == "docker_r"
    assert s5.docker_image == "ghcr.io/org/r-bio:4.4"
    assert any(c[:4] == ["/usr/bin/docker", "image", "inspect", "ghcr.io/org/r-bio:4.4"] for c in seen_docker_cmds)
    assert any("ghcr.io/org/r-bio:4.4" in c and "Rscript" in c for c in seen_docker_cmds)

    # 6. TimeoutExpired during local R probe -> available=False, mode="none"
    def timeout_run(cmd: Any, **kwargs: Any) -> subprocess.CompletedProcess[str]:
        raise subprocess.TimeoutExpired(cmd=cmd, timeout=10)

    monkeypatch.setattr(shutil, "which", lambda c: "/usr/bin/Rscript" if c == "Rscript" else None)
    monkeypatch.setattr(subprocess, "run", timeout_run)
    r6 = client.get(API_ROUTES["R_BRIDGE_STATUS"], params={"r_runtime": "local"}, headers=_HEADERS)
    assert r6.status_code == 200
    s6 = RBridgeStatusResponse.model_validate(r6.json())
    assert s6.available is False
    assert s6.mode == "none"
    assert "timed out" in s6.message.lower()

    # 7. Neither local nor docker available -> available=False, mode="none"
    _make_mock_r_harness(monkeypatch, has_local=False, has_docker=False)
    r7 = client.get(API_ROUTES["R_BRIDGE_STATUS"], params={"r_runtime": "auto"}, headers=_HEADERS)
    assert r7.status_code == 200
    s7 = RBridgeStatusResponse.model_validate(r7.json())
    assert s7.available is False
    assert s7.mode == "none"


def test_r_bridge_deseq_tximport_vs_matrix_global_pairwise_and_fgsea(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """
    Verify Optional Bioconductor R Bridge end-to-end:
    - `DESeqDataSetFromTximport` with `cfa="no"` (when `raw_counts_df` present) vs
      `cfa="lengthScaledTPM"` (when only scaled `counts_df` + `avg_length_df` exist),
      vs `DESeqDataSetFromMatrix` (when `avg_length_df` absent).
    - Global & Pairwise `apeglm` shrinkage, canonical `DeseqResult` schema parity,
      `docker_r` `0o777` workdir permission vs `local_r`, zero-padded IDs (`"0001"`/`"001"`),
      and multi-group `run_deseq_diagnostics` (`conditionA` vs `conditionA2`).
    - `gsea_engine.py` reading `request_snapshot` -> `run_r_fgsea` -> canonical `GseaResult`.
    - `export_manuscript_text`, `export_reviewer_defense`, `build_provenance` R-bridge wiring.
    """
    recorded: list[dict[str, Any]] = []
    _make_mock_r_harness(
        monkeypatch,
        has_local=True,
        has_docker=True,
        recorded_calls=recorded,
        reverse_design_cols=True,
    )

    # Create a multi-group dataset with zero-padded sample & gene IDs and real human symbols
    sample_ids = ["001", "002", "003", "004", "005", "006"]
    samples = [
        SampleMetadataRow(sample_id="001", condition="B"),
        SampleMetadataRow(sample_id="002", condition="B"),
        SampleMetadataRow(sample_id="003", condition="A"),
        SampleMetadataRow(sample_id="004", condition="A"),
        SampleMetadataRow(sample_id="005", condition="A2"),
        SampleMetadataRow(sample_id="006", condition="A2"),
    ]
    # Include Hallmark Interferon Gamma / Inflammatory symbols for fgsea overlap
    hallmark_genes = [
        "STAT1", "IRF1", "CXCL10", "GBP1", "IDO1", "ISG15", "MX1", "OAS1", "IFIT1", "IFIT3",
        "IRF7", "TAP1", "PSMB9", "HLA-A", "B2M", "CD274", "JAK2", "SOCS1", "TNFAIP3", "NFKBIA",
    ]
    gene_ids = ["0001"] + hallmark_genes + [f"ENSG{900000 + i:06d}" for i in range(15)]

    rng = np.random.default_rng(11)
    data = {}
    for s_idx, sid in enumerate(sample_ids):
        col = []
        for g_idx in range(len(gene_ids)):
            base = 120 if s_idx < 2 else (420 if s_idx < 4 else 760)
            if g_idx > 20:
                base = 150
            col.append(float(base + int(rng.integers(0, 35))))
        data[sid] = col

    counts_df = pd.DataFrame(data, index=gene_ids)
    raw_df = counts_df * 0.95
    len_df = pd.DataFrame(1400.0, index=gene_ids, columns=sample_ids)
    tpm_df = counts_df * 0.5

    ds_txi = StoredDataset(
        dataset_id="ds_r_txi_01",
        name="R Bridge Tximport Test",
        source_type="nfcore_merged",
        species="human",
        samples=samples,
        counts_df=counts_df.copy(),
        raw_counts_df=raw_df.copy(),
        avg_length_df=len_df.copy(),
        abundance_tpm_df=tpm_df.copy(),
        counts_scaling_mode="lengthScaledTPM",
        n_genes_raw=len(gene_ids),
        n_genes_after_hygiene=len(gene_ids),
        available_contrasts=[
            ContrastSpec(id="A_vs_B", name="A vs B", factor="condition", treatment="A", control="B"),
            ContrastSpec(id="A2_vs_B", name="A2 vs B", factor="condition", treatment="A2", control="B"),
        ],
        upstream_pipeline=UpstreamPipelineProvenance(
            mode="nfcore_rnaseq",
            profile="docker",
            tool_versions={"fastqc": "0.12.1", "fastp": "1.3.6", "salmon": "2.11.0"},
        ),
    )
    REGISTRY.put_dataset(ds_txi)

    client = TestClient(create_app(token=_AUTH_TOKEN))

    # 1. Global DESeq2 via local_r with raw_counts_df + avg_length_df -> cfa="no" & DESeqDataSetFromTximport
    r_glob = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={
            "dataset_id": ds_txi.dataset_id,
            "contrast": {"id": "A_vs_B", "name": "A vs B", "factor": "condition", "treatment": "A", "control": "B"},
            "fit_mode": "global",
            "design_formula": "~ condition",
            "min_count": 5,
            "min_samples": 2,
            "engine": "bioconductor_r",
            "r_runtime": "local",
        },
        headers=_HEADERS,
    )
    assert r_glob.status_code == 200, r_glob.text
    de_glob = DeseqResult.model_validate(r_glob.json())
    assert de_glob.fit_summary.shrinkage_method == "apeglm (Bioconductor R)"
    assert de_glob.fit_summary.samples_included == sample_ids
    assert any(r.gene_id == "0001" for r in de_glob.rows)
    call_1 = recorded[-1]
    assert call_1["mode"] == "local_r"
    assert call_1["cmd"][-2:] == ["--vanilla", "run.R"]
    assert call_1["cwd"] == call_1["workdir"]
    assert call_1["dir_mode"] != 0o777
    assert call_1["has_txi_length"] is True
    assert "DESeqDataSetFromTximport" in call_1["script_text"]
    assert 'cfa_mode <- "no"' in call_1["script_text"]

    # Diagnostics on A_vs_B when design matrix has (Intercept), conditionA2, conditionA (reversed)
    r_diag_a = client.post(
        API_ROUTES["DESEQ_DIAGNOSTICS"],
        json={"dataset_id": ds_txi.dataset_id, "analysis_id": de_glob.analysis_id},
        headers=_HEADERS,
    )
    assert r_diag_a.status_code == 200, r_diag_a.text
    diag_a = DeseqDiagnosticsResult.model_validate(r_diag_a.json())
    assert [b.sample_id for b in diag_a.cooks_boxes] == sample_ids
    assert diag_a.n_genes_evaluated_loo == len(hallmark_genes) + 1
    assert diag_a.n_fragile_degs == 0
    assert diag_a.fragile_degs
    assert max(f.max_lfc_delta for f in diag_a.fragile_degs) < 0.5
    assert all(f.worst_dropped_sample not in {"005", "006"} for f in diag_a.fragile_degs)

    # 2. Pairwise DESeq2 via docker_r WITHOUT raw_counts_df -> cfa="lengthScaledTPM" & 0o777 workdir
    ds_txi.raw_counts_df = None
    r_pair = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={
            "dataset_id": ds_txi.dataset_id,
            "contrast": {"id": "A2_vs_B", "name": "A2 vs B", "factor": "condition", "treatment": "A2", "control": "B"},
            "fit_mode": "pairwise",
            "design_formula": "~ condition",
            "min_count": 5,
            "min_samples": 2,
            "engine": "bioconductor_r",
            "r_runtime": "docker",
            "r_docker_image": "seqanalyst-pipeline",
        },
        headers=_HEADERS,
    )
    assert r_pair.status_code == 200, r_pair.text
    de_pair = DeseqResult.model_validate(r_pair.json())
    assert de_pair.fit_summary.fit_mode == "pairwise"
    assert de_pair.fit_summary.samples_included == ["001", "002", "005", "006"]
    call_2 = recorded[-1]
    assert call_2["mode"] == "docker_r"
    assert call_2["dir_mode"] == 0o777
    assert f"{Path(call_2['workdir']).resolve()}:/work" in call_2["cmd"]
    assert "seqanalyst-pipeline" in call_2["cmd"]
    assert call_2["has_txi_length"] is True
    assert "DESeqDataSetFromTximport" in call_2["script_text"]
    assert 'cfa_mode <- "lengthScaledTPM"' in call_2["script_text"]

    # 3. GSEA reading engine="bioconductor_r" from request_snapshot -> run_r_fgsea
    r_gsea = client.post(
        API_ROUTES["GSEA_RUN"],
        json={
            "dataset_id": ds_txi.dataset_id,
            "analysis_id": de_glob.analysis_id,
            "collection_id": "human_hallmark",
            "min_size": 2,
            "max_size": 500,
            "n_perm": 500,
            "seed": 42,
        },
        headers=_HEADERS,
    )
    assert r_gsea.status_code == 200, r_gsea.text
    gsea_res = GseaResult.model_validate(r_gsea.json())
    assert len(gsea_res.pathways) > 0
    assert len(gsea_res.top_curves) > 0
    call_fgsea = recorded[-1]
    assert "fgsea::fgseaMultilevel" in call_fgsea["script_text"]

    # 4. Manuscript, Reviewer #2, and Provenance R-bridge wiring (with DESeqDataSetFromTximport)
    r_ms = client.post(
        API_ROUTES["EXPORT_MANUSCRIPT_TEXT"],
        json={
            "dataset_id": ds_txi.dataset_id,
            "analysis_id": de_glob.analysis_id,
            "gsea_id": gsea_res.gsea_id,
            "output_dir": str(tmp_path),
        },
        headers=_HEADERS,
    )
    assert r_ms.status_code == 200, r_ms.text
    ms = ManuscriptTextResponse.model_validate(r_ms.json())
    assert "Bioconductor DESeq2 v1.46.0" in ms.methods_text
    assert "DESeqDataSetFromTximport" in ms.methods_text
    assert "Bioconductor fgsea v1.32.0" in ms.methods_text
    assert any("Zhu A, Ibrahim JG, Love MI" in c for c in ms.citations)

    r_rd = client.post(
        API_ROUTES["EXPORT_REVIEWER_DEFENSE"],
        json={
            "dataset_id": ds_txi.dataset_id,
            "analysis_id": de_glob.analysis_id,
            "gsea_id": gsea_res.gsea_id,
        },
        headers=_HEADERS,
    )
    assert r_rd.status_code == 200, r_rd.text
    rd = ReviewerDefenseResponse.model_validate(r_rd.json())
    assert "Bioconductor DESeq2" in rd.combined_markdown
    assert "Bioconductor fgsea" in rd.combined_markdown
    assert "Optional Bioconductor R execution" in rd.code_availability_text

    prov = build_provenance(ds_txi.dataset_id, de_glob.analysis_id, gsea_res.gsea_id)
    assert isinstance(prov, ProvenanceManifest)
    assert prov.software_versions["R"] == "4.4.3"
    assert prov.software_versions["DESeq2"] == "1.46.0"
    assert prov.software_versions["apeglm"] == "1.28.0"
    assert prov.software_versions["fgsea"] == "1.32.0"
    assert prov.software_versions["tximport"] == "1.34.0"
    assert prov.upstream_pipeline is not None
    assert prov.upstream_pipeline.r_bridge_used is True
    assert prov.upstream_pipeline.r_bridge_mode == "local_r"

    # 5. DESeqDataSetFromMatrix branch when avg_length_df is absent
    ds_mat = StoredDataset(
        dataset_id="ds_r_matrix_01",
        name="R Bridge Matrix Test",
        source_type="counts_matrix",
        species="human",
        samples=samples[:4],
        counts_df=counts_df[sample_ids[:4]].copy(),
        n_genes_raw=len(gene_ids),
        n_genes_after_hygiene=len(gene_ids),
    )
    REGISTRY.put_dataset(ds_mat)
    r_mat = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={
            "dataset_id": ds_mat.dataset_id,
            "contrast": {"id": "A_vs_B", "name": "A vs B", "factor": "condition", "treatment": "A", "control": "B"},
            "fit_mode": "global",
            "design_formula": "~ condition",
            "min_count": 5,
            "min_samples": 2,
            "engine": "bioconductor_r",
            "r_runtime": "local",
        },
        headers=_HEADERS,
    )
    assert r_mat.status_code == 200, r_mat.text
    de_mat = DeseqResult.model_validate(r_mat.json())
    call_mat = recorded[-1]
    assert call_mat["has_txi_length"] is False
    assert "DESeqDataSetFromMatrix" in call_mat["script_text"]

    prov_mat = build_provenance(ds_mat.dataset_id, de_mat.analysis_id)
    assert "tximport" not in prov_mat.software_versions

    r_ms_mat = client.post(
        API_ROUTES["EXPORT_MANUSCRIPT_TEXT"],
        json={"dataset_id": ds_mat.dataset_id, "analysis_id": de_mat.analysis_id, "output_dir": str(tmp_path)},
        headers=_HEADERS,
    )
    assert r_ms_mat.status_code == 200
    assert "DESeqDataSetFromMatrix" in ManuscriptTextResponse.model_validate(r_ms_mat.json()).methods_text


def test_r_bridge_error_and_fallback_paths(monkeypatch: pytest.MonkeyPatch) -> None:
    """
    Verify R-bridge runtime errors and fallback handling:
    - `DESEQ_RUN` with `engine="bioconductor_r"`, `r_runtime="local"` when `Rscript` missing -> 400.
    - `DESEQ_RUN` when `Rscript` exits non-zero -> 500 with diagnostic detail.
    - `DESEQ_RUN` with `r_runtime="auto"` falling back to `docker_r` when local R lacks `DESeq2`.
    - `GSEA_RUN` when `fgsea` returns 0 rows -> 400.
    """
    samples = [
        SampleMetadataRow(sample_id="S1", condition="Control"),
        SampleMetadataRow(sample_id="S2", condition="Control"),
        SampleMetadataRow(sample_id="S3", condition="Treated"),
        SampleMetadataRow(sample_id="S4", condition="Treated"),
    ]
    gene_ids = [f"SYNTH_GENE_{i:02d}" for i in range(12)]
    counts_df = pd.DataFrame(
        {
            "S1": [100.0] * 12,
            "S2": [110.0] * 12,
            "S3": [320.0] * 6 + [105.0] * 6,
            "S4": [340.0] * 6 + [108.0] * 6,
        },
        index=gene_ids,
    )
    ds = StoredDataset(
        dataset_id="ds_r_err_01",
        name="R Bridge Error & Fallback Test",
        source_type="counts_matrix",
        species="human",
        samples=samples,
        counts_df=counts_df,
        n_genes_raw=len(gene_ids),
        n_genes_after_hygiene=len(gene_ids),
    )
    REGISTRY.put_dataset(ds)

    client = TestClient(create_app(token=_AUTH_TOKEN))
    base_deseq_req = {
        "dataset_id": ds.dataset_id,
        "contrast": {
            "id": "Treated_vs_Control",
            "name": "Treated vs Control",
            "factor": "condition",
            "treatment": "Treated",
            "control": "Control",
        },
        "fit_mode": "global",
        "design_formula": "~ condition",
        "min_count": 5,
        "min_samples": 2,
        "engine": "bioconductor_r",
    }

    # (a) Missing Rscript with r_runtime="local" -> 400
    _make_mock_r_harness(monkeypatch, has_local=False, has_docker=True)
    r_missing = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={**base_deseq_req, "r_runtime": "local"},
        headers=_HEADERS,
    )
    assert r_missing.status_code == 400, r_missing.text
    assert "unavailable" in r_missing.json()["detail"].lower()

    # (b) Non-zero Rscript exit -> 500 with diagnostic detail
    _make_mock_r_harness(
        monkeypatch,
        has_local=True,
        has_docker=False,
        fail_exec_stderr="Error in DESeqDataSetFromMatrix: simulated R failure",
    )
    r_nonzero = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={**base_deseq_req, "r_runtime": "local"},
        headers=_HEADERS,
    )
    assert r_nonzero.status_code == 500, r_nonzero.text
    detail_nz = r_nonzero.json()["detail"]
    assert "exit code 1" in detail_nz
    assert "simulated R failure" in detail_nz

    # (c) r_runtime="auto" falls back to docker_r when local R lacks DESeq2
    recorded_fb: list[dict[str, Any]] = []
    _make_mock_r_harness(
        monkeypatch,
        has_local=True,
        has_docker=True,
        local_pkgs={"DESeq2": False, "fgsea": False},
        recorded_calls=recorded_fb,
    )
    r_fb = client.post(
        API_ROUTES["DESEQ_RUN"],
        json={**base_deseq_req, "r_runtime": "auto"},
        headers=_HEADERS,
    )
    assert r_fb.status_code == 200, r_fb.text
    de_fb = DeseqResult.model_validate(r_fb.json())
    assert de_fb.fit_summary.shrinkage_method == "apeglm (Bioconductor R)"
    assert recorded_fb[-1]["mode"] == "docker_r"
    assert recorded_fb[-1]["dir_mode"] == 0o777
    assert REGISTRY.get_deseq(de_fb.analysis_id).request_snapshot["r_bridge_mode"] == "docker_r"

    # (d) GSEA_RUN when fgsea returns 0 rows -> 400
    r_gsea_empty = client.post(
        API_ROUTES["GSEA_RUN"],
        json={
            "dataset_id": ds.dataset_id,
            "analysis_id": de_fb.analysis_id,
            "collection_id": "human_hallmark",
            "min_size": 2,
            "max_size": 500,
            "n_perm": 500,
            "seed": 42,
        },
        headers=_HEADERS,
    )
    assert r_gsea_empty.status_code == 400, r_gsea_empty.text
    assert "no gene sets passed size filters" in r_gsea_empty.json()["detail"].lower()


def test_cli_bioconductor_r_engine_flag(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """
    Invoke `cli.main(["batch", ..., "--engine", "bioconductor_r", "--r-runtime", "local"])`
    in-process with mocked `r_bridge` subprocesses and verify full batch artifacts
    and R/DESeq2/apeglm/fgsea provenance.
    """
    recorded: list[dict[str, Any]] = []
    _make_mock_r_harness(monkeypatch, has_local=True, has_docker=False, recorded_calls=recorded)

    out_dir = tmp_path / "cli_r_out"
    rc = cli.main(
        [
            "batch",
            "--counts",
            str(DEMO_DIR / "demo_counts.csv"),
            "--design",
            str(DEMO_DIR / "demo_metadata.csv"),
            "--contrast",
            "Stimulated:Control",
            "--design-formula",
            "~ batch + condition",
            "--engine",
            "bioconductor_r",
            "--r-runtime",
            "local",
            "--collections",
            "human_hallmark",
            "--formats",
            "svg",
            "--out",
            str(out_dir),
        ]
    )
    assert rc == 0
    assert any("DESeq2::DESeq" in c["script_text"] for c in recorded)
    assert any("fgsea::fgseaMultilevel" in c["script_text"] for c in recorded)

    assert (out_dir / "tables" / "deseq2_results.csv").is_file()
    assert (out_dir / "tables" / "gsea_human_hallmark.csv").is_file()
    assert (out_dir / "Supplementary_Data_RNAseq.xlsx").is_file()
    assert (out_dir / "figures" / "volcano.svg").is_file()

    prov_path = out_dir / "provenance.json"
    assert prov_path.is_file()
    prov_data = json.loads(prov_path.read_text(encoding="utf-8"))
    prov = ProvenanceManifest.model_validate(prov_data)
    for key in ("R", "DESeq2", "apeglm", "fgsea"):
        assert key in prov.software_versions
    assert "--engine bioconductor_r" in (prov.cli_invocation or "")
