"""
Arm's-length subprocess bridge to optional Bioconductor R (`DESeq2`, `tximport`,
`apeglm`, `fgsea`, `txdbmaker`) via local `Rscript` or the `seqanalyst-pipeline`
Docker container.

Executes generated temporary R scripts inside isolated temporary working
directories with relative file paths and zero R-binding Python dependencies.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import numpy as np
import pandas as pd

from seqanalyst_engine.schemas import RBridgeStatusResponse, RRuntimeMode

DEFAULT_R_DOCKER_IMAGE = "seqanalyst-pipeline"
REQUIRED_R_PACKAGES: tuple[str, ...] = (
    "DESeq2",
    "tximport",
    "apeglm",
    "fgsea",
    "txdbmaker",
)

PROBE_TIMEOUT_S = 10.0
DOCKER_INSPECT_TIMEOUT_S = 5.0
DOCKER_PROBE_TIMEOUT_S = 15.0
EXEC_TIMEOUT_S = 600.0


@dataclass
class RDeseqOutput:
    results_df: pd.DataFrame
    shrunk_series: pd.Series | None
    shrinkage_method: str
    norm_counts_df: pd.DataFrame
    vst_df: pd.DataFrame
    cooks_df: pd.DataFrame | None
    cooks_max_arr: np.ndarray
    dispersion_df: pd.DataFrame
    design_matrix_df: pd.DataFrame | None
    size_factors: pd.Series
    n_filtered_independent: int
    runtime_mode: Literal["local_r", "docker_r"]
    r_version: str | None = None
    r_software_versions: dict[str, str] = field(default_factory=dict)


def _r_quote(val: str) -> str:
    """Safely encode a Python string as an R double-quoted string literal."""
    return json.dumps(str(val))


def _build_probe_r_expr() -> str:
    pkgs = ",".join(_r_quote(p) for p in REQUIRED_R_PACKAGES)
    return (
        'cat("R_VERSION=", R.version.string, "\\n", sep=""); '
        f"for (p in c({pkgs})) "
        '{ cat("PKG:", p, "=", ifelse(requireNamespace(p, quietly=TRUE), "1", "0"), "\\n", sep="") }'
    )


def _parse_probe_output(stdout: str) -> tuple[str | None, dict[str, bool]]:
    r_version: str | None = None
    packages: dict[str, bool] = {p: False for p in REQUIRED_R_PACKAGES}
    for raw_line in stdout.splitlines():
        line = raw_line.strip()
        if line.startswith("R_VERSION="):
            r_version = line[len("R_VERSION=") :].strip() or None
        elif line.startswith("PKG:") and "=" in line:
            body = line[len("PKG:") :]
            pkg_name, flag = body.split("=", 1)
            packages[pkg_name.strip()] = flag.strip() == "1"
    return r_version, packages


def _probe_local_r() -> tuple[bool, str | None, dict[str, bool], str, str | None]:
    empty_pkgs = {p: False for p in REQUIRED_R_PACKAGES}
    rscript_bin = shutil.which("Rscript")
    if not rscript_bin:
        return False, None, empty_pkgs, "Rscript not found in PATH.", None

    try:
        proc = subprocess.run(
            [rscript_bin, "--vanilla", "-e", _build_probe_r_expr()],
            capture_output=True,
            text=True,
            timeout=PROBE_TIMEOUT_S,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return False, None, empty_pkgs, f"Local Rscript probe timed out after {PROBE_TIMEOUT_S:.0f}s.", rscript_bin
    except OSError as exc:
        return False, None, empty_pkgs, f"Failed to execute local Rscript: {exc}", rscript_bin

    if proc.returncode != 0:
        err_tail = (proc.stderr or proc.stdout or "").strip()[-240:]
        return (
            False,
            None,
            empty_pkgs,
            f"Local Rscript exited with code {proc.returncode}: {err_tail}",
            rscript_bin,
        )

    r_version, packages = _parse_probe_output(proc.stdout)
    has_deseq2 = packages.get("DESeq2", False)
    if has_deseq2:
        return True, r_version, packages, f"Local R ready ({r_version or 'R'}).", rscript_bin
    missing = [p for p, ok in packages.items() if not ok]
    return (
        False,
        r_version,
        packages,
        f"Local R detected ({r_version or 'R'}), but missing required package(s): {', '.join(missing)}.",
        rscript_bin,
    )


def _probe_docker_r(image: str) -> tuple[bool, str | None, dict[str, bool], str, str | None]:
    empty_pkgs = {p: False for p in REQUIRED_R_PACKAGES}
    docker_bin = shutil.which("docker")
    if not docker_bin:
        return False, None, empty_pkgs, "Docker CLI not found in PATH.", None

    try:
        inspect_proc = subprocess.run(
            [docker_bin, "image", "inspect", image],
            capture_output=True,
            text=True,
            timeout=DOCKER_INSPECT_TIMEOUT_S,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return (
            False,
            None,
            empty_pkgs,
            f"Docker inspect timed out after {DOCKER_INSPECT_TIMEOUT_S:.0f}s.",
            docker_bin,
        )
    except OSError as exc:
        return False, None, empty_pkgs, f"Failed to invoke Docker CLI: {exc}", docker_bin

    if inspect_proc.returncode != 0:
        err_tail = (inspect_proc.stderr or inspect_proc.stdout or "").strip()[-240:]
        return (
            False,
            None,
            empty_pkgs,
            f"Docker image {image!r} unavailable ({err_tail or 'not built/daemon offline'}).",
            docker_bin,
        )

    try:
        run_proc = subprocess.run(
            [docker_bin, "run", "--rm", image, "Rscript", "--vanilla", "-e", _build_probe_r_expr()],
            capture_output=True,
            text=True,
            timeout=DOCKER_PROBE_TIMEOUT_S,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return (
            False,
            None,
            empty_pkgs,
            f"Docker R probe timed out after {DOCKER_PROBE_TIMEOUT_S:.0f}s.",
            docker_bin,
        )
    except OSError as exc:
        return False, None, empty_pkgs, f"Failed to run Docker R probe: {exc}", docker_bin

    if run_proc.returncode != 0:
        err_tail = (run_proc.stderr or run_proc.stdout or "").strip()[-240:]
        return (
            False,
            None,
            empty_pkgs,
            f"Docker R probe failed (exit {run_proc.returncode}): {err_tail}",
            docker_bin,
        )

    r_version, packages = _parse_probe_output(run_proc.stdout)
    has_deseq2 = packages.get("DESeq2", False)
    if has_deseq2:
        return True, r_version, packages, f"Docker R ready ({image}: {r_version or 'R'}).", docker_bin
    missing = [p for p, ok in packages.items() if not ok]
    return (
        False,
        r_version,
        packages,
        f"Docker image {image!r} lacks required package(s): {', '.join(missing)}.",
        docker_bin,
    )


def get_r_bridge_status(
    r_runtime: RRuntimeMode = "auto",
    r_docker_image: str | None = None,
) -> RBridgeStatusResponse:
    """Probe local `Rscript` and/or `seqanalyst-pipeline` Docker container for Bioconductor R."""
    img = (r_docker_image or DEFAULT_R_DOCKER_IMAGE).strip() or DEFAULT_R_DOCKER_IMAGE

    if r_runtime == "local":
        ok, r_ver, pkgs, msg, _ = _probe_local_r()
        return RBridgeStatusResponse(
            available=ok,
            mode="local_r" if ok else "none",
            r_version=r_ver,
            packages=pkgs,
            docker_image=None,
            message=msg,
        )

    if r_runtime == "docker":
        ok, r_ver, pkgs, msg, _ = _probe_docker_r(img)
        return RBridgeStatusResponse(
            available=ok,
            mode="docker_r" if ok else "none",
            r_version=r_ver,
            packages=pkgs,
            docker_image=img if ok else None,
            message=msg,
        )

    # auto: prefer local R if available, otherwise fall back to Docker container
    l_ok, l_ver, l_pkgs, l_msg, _ = _probe_local_r()
    if l_ok:
        return RBridgeStatusResponse(
            available=True,
            mode="local_r",
            r_version=l_ver,
            packages=l_pkgs,
            docker_image=None,
            message=l_msg,
        )

    d_ok, d_ver, d_pkgs, d_msg, _ = _probe_docker_r(img)
    if d_ok:
        return RBridgeStatusResponse(
            available=True,
            mode="docker_r",
            r_version=d_ver,
            packages=d_pkgs,
            docker_image=img,
            message=d_msg,
        )

    return RBridgeStatusResponse(
        available=False,
        mode="none",
        r_version=l_ver or d_ver,
        packages=l_pkgs if l_ver else d_pkgs,
        docker_image=None,
        message=f"Bioconductor R unavailable. Local: {l_msg} Docker: {d_msg}",
    )


def _resolve_runtime_for_package(
    r_runtime: RRuntimeMode,
    r_docker_image: str | None,
    require_pkg: str | Sequence[str],
) -> tuple[Literal["local_r", "docker_r"], str, str | None, str | None]:
    img = (r_docker_image or DEFAULT_R_DOCKER_IMAGE).strip() or DEFAULT_R_DOCKER_IMAGE
    req_pkgs = (require_pkg,) if isinstance(require_pkg, str) else tuple(require_pkg)
    req_label = ", ".join(req_pkgs)

    if r_runtime in {"auto", "local"}:
        _l_ok, l_ver, l_pkgs, l_msg, l_bin = _probe_local_r()
        if l_bin and all(l_pkgs.get(p, False) for p in req_pkgs):
            return "local_r", l_bin, None, l_ver
        if r_runtime == "local":
            raise ValueError(f"Local Bioconductor R unavailable for {req_label}: {l_msg}")

    if r_runtime in {"auto", "docker"}:
        _d_ok, d_ver, d_pkgs, d_msg, d_bin = _probe_docker_r(img)
        if d_bin and all(d_pkgs.get(p, False) for p in req_pkgs):
            return "docker_r", d_bin, img, d_ver
        if r_runtime == "docker":
            raise ValueError(f"Docker Bioconductor R unavailable for {req_label}: {d_msg}")

    status = get_r_bridge_status(r_runtime=r_runtime, r_docker_image=img)
    raise ValueError(f"Bioconductor R bridge unavailable for {req_label}: {status.message}")


def _run_r_script_in_workdir(
    workdir: Path,
    script_text: str,
    r_runtime: RRuntimeMode = "auto",
    r_docker_image: str | None = None,
    require_pkg: str | Sequence[str] = "DESeq2",
) -> tuple[Literal["local_r", "docker_r"], str | None]:
    mode, bin_path, img, r_ver = _resolve_runtime_for_package(
        r_runtime=r_runtime,
        r_docker_image=r_docker_image,
        require_pkg=require_pkg,
    )

    script_path = workdir / "run.R"
    script_path.write_text(script_text, encoding="utf-8")

    # Ensure non-root container UIDs can read inputs and write outputs into the mounted temp directory
    if os.name == "posix" and mode == "docker_r":
        try:
            os.chmod(workdir, 0o777)
            for item in workdir.iterdir():
                if item.is_file():
                    os.chmod(item, 0o644)
        except OSError:
            pass

    if mode == "local_r":
        cmd = [bin_path, "--vanilla", "run.R"]
        cwd_arg: str | None = str(workdir)
    else:
        assert img is not None
        cmd = [
            bin_path,
            "run",
            "--rm",
            "-v",
            f"{workdir.resolve()}:/work",
            "-w",
            "/work",
            img,
            "Rscript",
            "--vanilla",
            "run.R",
        ]
        cwd_arg = None

    try:
        proc = subprocess.run(
            cmd,
            cwd=cwd_arg,
            capture_output=True,
            text=True,
            timeout=EXEC_TIMEOUT_S,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(
            f"Bioconductor R ({mode}) timed out after {EXEC_TIMEOUT_S:.0f}s."
        ) from exc
    except OSError as exc:
        raise RuntimeError(f"Failed to execute Bioconductor R ({mode}): {exc}") from exc

    if proc.returncode != 0:
        err_tail = (proc.stderr or proc.stdout or "").strip()[-800:]
        raise RuntimeError(
            f"Bioconductor R ({mode}) failed with exit code {proc.returncode}: {err_tail}"
        )

    return mode, r_ver


def _read_meta_tsv(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for raw_line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        if "\t" not in raw_line:
            continue
        k, v = raw_line.split("\t", 1)
        k_s = k.strip()
        v_s = v.strip()
        if k_s and v_s:
            out[k_s] = v_s
    return out


def run_r_deseq2(
    counts_df: pd.DataFrame,
    meta_df: pd.DataFrame,
    design_formula: str,
    contrast_factor: str,
    treatment_level: str,
    control_level: str,
    alpha: float = 0.05,
    lfc_threshold: float = 0.0,
    independent_filtering: bool = True,
    cooks_filter: bool = True,
    compute_shrinkage: bool = True,
    txi_raw_counts_df: pd.DataFrame | None = None,
    txi_abundance_df: pd.DataFrame | None = None,
    txi_length_df: pd.DataFrame | None = None,
    counts_from_abundance: str = "no",
    r_runtime: RRuntimeMode = "auto",
    r_docker_image: str | None = None,
) -> RDeseqOutput:
    """
    Execute Bioconductor `DESeq2` (`DESeqDataSetFromTximport` or
    `DESeqDataSetFromMatrix` + `lfcShrink` with `apeglm`) via subprocess and
    parse all canonical matrices back into Python.
    """
    included_ids = [str(c) for c in counts_df.columns]
    gene_index = counts_df.index.astype(str)

    use_tximport = txi_length_df is not None and not txi_length_df.empty
    require_pkg: str | tuple[str, ...] = ("DESeq2", "tximport") if use_tximport else "DESeq2"

    with tempfile.TemporaryDirectory(prefix="seqanalyst_r_deseq_") as tmp:
        workdir = Path(tmp)

        meta_out = meta_df.loc[included_ids].copy()
        for col in meta_out.columns:
            meta_out[col] = meta_out[col].astype(str)
        meta_out.to_csv(workdir / "coldata.tsv", sep="\t", index_label="sample_id")

        if use_tximport:
            cnt_src = (
                txi_raw_counts_df.loc[gene_index, included_ids]
                if txi_raw_counts_df is not None and not txi_raw_counts_df.empty
                else counts_df.loc[gene_index, included_ids]
            )
            cnt_src.to_csv(workdir / "counts.tsv", sep="\t", index_label="gene_id")

            abun_src = (
                txi_abundance_df.loc[gene_index, included_ids]
                if txi_abundance_df is not None and not txi_abundance_df.empty
                else cnt_src
            )
            abun_src.to_csv(workdir / "txi_abundance.tsv", sep="\t", index_label="gene_id")

            assert txi_length_df is not None
            len_src = txi_length_df.loc[gene_index, included_ids].copy()
            len_src = len_src.where(len_src > 0.0, 1.0).fillna(1.0)
            len_src.to_csv(workdir / "txi_length.tsv", sep="\t", index_label="gene_id")
        else:
            counts_df.loc[gene_index, included_ids].to_csv(
                workdir / "counts.tsv", sep="\t", index_label="gene_id"
            )

        r_script = f"""suppressPackageStartupMessages({{
  library(DESeq2)
}})

design_str <- {_r_quote(design_formula)}
contrast_factor <- {_r_quote(contrast_factor)}
treat_lvl <- {_r_quote(treatment_level)}
ctrl_lvl <- {_r_quote(control_level)}
alpha_val <- {float(alpha)}
lfc_thresh <- {float(lfc_threshold)}
indep_flag <- {"TRUE" if independent_filtering else "FALSE"}
cooks_flag <- {"TRUE" if cooks_filter else "FALSE"}
do_shrink <- {"TRUE" if compute_shrinkage else "FALSE"}
cfa_mode <- {_r_quote(counts_from_abundance)}

coldata_df <- read.delim("coldata.tsv", sep="\\t", check.names=FALSE, stringsAsFactors=FALSE, colClasses="character", na.strings="")
coldata <- coldata_df[, -1, drop=FALSE]
rownames(coldata) <- as.character(coldata_df[[1]])
counts_df <- read.delim("counts.tsv", sep="\\t", check.names=FALSE, stringsAsFactors=FALSE, colClasses=c("character", rep("numeric", {len(included_ids)})), na.strings="")
counts_mat <- as.matrix(counts_df[, -1, drop=FALSE])
rownames(counts_mat) <- as.character(counts_df[[1]])
storage.mode(counts_mat) <- "double"
coldata <- coldata[colnames(counts_mat), , drop=FALSE]

for (cn in colnames(coldata)) {{
  coldata[[cn]] <- factor(coldata[[cn]])
}}
coldata[[contrast_factor]] <- stats::relevel(factor(coldata[[contrast_factor]]), ref = ctrl_lvl)

used_tximport <- "0"
if (file.exists("txi_length.tsv")) {{
  used_tximport <- "1"
  len_df <- read.delim("txi_length.tsv", sep="\\t", check.names=FALSE, stringsAsFactors=FALSE, colClasses=c("character", rep("numeric", {len(included_ids)})), na.strings="")
  len_mat <- as.matrix(len_df[, -1, drop=FALSE])
  rownames(len_mat) <- as.character(len_df[[1]])
  storage.mode(len_mat) <- "double"
  len_mat[is.na(len_mat) | len_mat <= 0] <- 1.0
  abun_df <- read.delim("txi_abundance.tsv", sep="\\t", check.names=FALSE, stringsAsFactors=FALSE, colClasses=c("character", rep("numeric", {len(included_ids)})), na.strings="")
  abun_mat <- as.matrix(abun_df[, -1, drop=FALSE])
  rownames(abun_mat) <- as.character(abun_df[[1]])
  storage.mode(abun_mat) <- "double"
  txi <- list(
    counts = counts_mat,
    abundance = abun_mat,
    length = len_mat,
    countsFromAbundance = cfa_mode
  )
  dds <- DESeq2::DESeqDataSetFromTximport(txi, colData = coldata, design = stats::as.formula(design_str))
}} else {{
  dds <- DESeq2::DESeqDataSetFromMatrix(countData = round(counts_mat), colData = coldata, design = stats::as.formula(design_str))
}}

dds <- DESeq2::DESeq(dds, quiet = TRUE)

res_args <- list(
  object = dds,
  contrast = c(contrast_factor, treat_lvl, ctrl_lvl),
  alpha = alpha_val,
  cooksCutoff = cooks_flag,
  independentFiltering = indep_flag
)
if (lfc_thresh > 0.0) {{
  res_args$lfcThreshold <- lfc_thresh
  res_args$altHypothesis <- "greaterAbs"
}}
res <- do.call(DESeq2::results, res_args)

shrunk_vec <- rep(NA_real_, nrow(res))
shrink_method <- "none"
if (do_shrink) {{
  rnames <- DESeq2::resultsNames(dds)
  cand1 <- paste0(contrast_factor, "_", make.names(treat_lvl), "_vs_", make.names(ctrl_lvl))
  cand2 <- paste0(contrast_factor, "_", treat_lvl, "_vs_", ctrl_lvl)
  matched_coef <- ""
  if (cand1 %in% rnames) {{
    matched_coef <- cand1
  }} else if (cand2 %in% rnames) {{
    matched_coef <- cand2
  }}
  shrink_res <- tryCatch({{
    if (matched_coef != "" && requireNamespace("apeglm", quietly = TRUE)) {{
      shrink_method <- "apeglm (Bioconductor R)"
      DESeq2::lfcShrink(dds, coef = matched_coef, res = res, type = "apeglm", quiet = TRUE)
    }} else if (requireNamespace("ashr", quietly = TRUE)) {{
      shrink_method <- "ashr (Bioconductor R)"
      DESeq2::lfcShrink(dds, contrast = c(contrast_factor, treat_lvl, ctrl_lvl), res = res, type = "ashr", quiet = TRUE)
    }} else {{
      shrink_method <- "normal (Bioconductor R)"
      DESeq2::lfcShrink(dds, contrast = c(contrast_factor, treat_lvl, ctrl_lvl), res = res, type = "normal", quiet = TRUE)
    }}
  }}, error = function(e) {{
    shrink_method <<- "none (shrinkage fallback)"
    NULL
  }})
  if (!is.null(shrink_res)) {{
    shrunk_vec <- as.numeric(shrink_res$log2FoldChange)
  }}
}}

rd <- SummarizedExperiment::rowData(dds)
disp_raw <- if (!is.null(rd$dispGeneEst)) as.numeric(rd$dispGeneEst) else as.numeric(DESeq2::dispersions(dds))
disp_fit <- if (!is.null(rd$dispFit)) as.numeric(rd$dispFit) else as.numeric(DESeq2::dispersions(dds))
disp_map <- as.numeric(DESeq2::dispersions(dds))

cooks_mat <- NULL
if ("cooks" %in% names(SummarizedExperiment::assays(dds))) {{
  cooks_mat <- SummarizedExperiment::assays(dds)[["cooks"]]
}}
cooks_max <- if (!is.null(cooks_mat)) {{
  apply(cooks_mat, 1, function(x) {{
    v <- x[is.finite(x)]
    if (length(v) == 0) NA_real_ else max(v)
  }})
}} else {{
  rep(NA_real_, nrow(res))
}}

out_res <- data.frame(
  gene_id = rownames(res),
  baseMean = as.numeric(res$baseMean),
  log2FoldChange = as.numeric(res$log2FoldChange),
  log2FoldChange_shrunk = shrunk_vec,
  lfcSE = as.numeric(res$lfcSE),
  stat = as.numeric(res$stat),
  pvalue = as.numeric(res$pvalue),
  padj = as.numeric(res$padj),
  disp_raw = disp_raw,
  disp_fitted = disp_fit,
  disp_map = disp_map,
  cooks_max = as.numeric(cooks_max),
  check.names = FALSE
)
write.table(out_res, "out_results.tsv", sep="\\t", row.names=FALSE, quote=FALSE)

norm_mat <- DESeq2::counts(dds, normalized = TRUE)
norm_df <- data.frame(gene_id = rownames(norm_mat), norm_mat, check.names = FALSE)
write.table(norm_df, "out_norm_counts.tsv", sep="\\t", row.names=FALSE, quote=FALSE)

vst_mat <- tryCatch(
  SummarizedExperiment::assay(DESeq2::vst(dds, blind = FALSE)),
  error = function(e) tryCatch(
    SummarizedExperiment::assay(DESeq2::varianceStabilizingTransformation(dds, blind = FALSE)),
    error = function(e2) log2(norm_mat + 1.0)
  )
)
vst_df <- data.frame(gene_id = rownames(vst_mat), vst_mat, check.names = FALSE)
write.table(vst_df, "out_vst.tsv", sep="\\t", row.names=FALSE, quote=FALSE)

if (!is.null(cooks_mat)) {{
  cooks_df <- data.frame(gene_id = rownames(cooks_mat), cooks_mat, check.names = FALSE)
  write.table(cooks_df, "out_cooks.tsv", sep="\\t", row.names=FALSE, quote=FALSE)
}}

sf <- DESeq2::sizeFactors(dds)
if (is.null(sf)) {{
  nf <- DESeq2::normalizationFactors(dds)
  if (!is.null(nf)) {{
    sf <- apply(nf, 2, stats::median)
  }} else {{
    sf <- rep(1.0, ncol(dds))
  }}
  names(sf) <- colnames(dds)
}}
sf_df <- data.frame(sample_id = names(sf), size_factor = as.numeric(sf), check.names = FALSE)
write.table(sf_df, "out_size_factors.tsv", sep="\\t", row.names=FALSE, quote=FALSE)

mm <- stats::model.matrix(DESeq2::design(dds), data = as.data.frame(SummarizedExperiment::colData(dds)))
mm_df <- data.frame(sample_id = rownames(mm), mm, check.names = FALSE)
write.table(mm_df, "out_design_matrix.tsv", sep="\\t", row.names=FALSE, quote=FALSE)

deseq2_ver <- as.character(utils::packageVersion("DESeq2"))
apeglm_ver <- if (requireNamespace("apeglm", quietly = TRUE)) as.character(utils::packageVersion("apeglm")) else ""
txi_ver <- if (requireNamespace("tximport", quietly = TRUE)) as.character(utils::packageVersion("tximport")) else ""
meta_lines <- c(
  paste0("shrinkage_method\\t", shrink_method),
  paste0("R\\t", paste0(R.version$major, ".", R.version$minor)),
  paste0("DESeq2\\t", deseq2_ver),
  paste0("used_tximport\\t", used_tximport)
)
if (apeglm_ver != "") meta_lines <- c(meta_lines, paste0("apeglm\\t", apeglm_ver))
if (txi_ver != "") meta_lines <- c(meta_lines, paste0("tximport\\t", txi_ver))
writeLines(meta_lines, "out_meta.tsv")
"""

        runtime_mode, r_ver = _run_r_script_in_workdir(
            workdir=workdir,
            script_text=r_script,
            r_runtime=r_runtime,
            r_docker_image=r_docker_image,
            require_pkg=require_pkg,
        )

        res_raw = pd.read_csv(workdir / "out_results.tsv", sep="\t", dtype={"gene_id": str})
        res_raw["gene_id"] = res_raw["gene_id"].astype(str)
        res_raw = res_raw.set_index("gene_id").reindex(gene_index)

        norm_df = pd.read_csv(workdir / "out_norm_counts.tsv", sep="\t", dtype={"gene_id": str})
        norm_df["gene_id"] = norm_df["gene_id"].astype(str)
        norm_df = norm_df.set_index("gene_id").reindex(index=gene_index, columns=included_ids).fillna(0.0)

        vst_df = pd.read_csv(workdir / "out_vst.tsv", sep="\t", dtype={"gene_id": str})
        vst_df["gene_id"] = vst_df["gene_id"].astype(str)
        vst_df = vst_df.set_index("gene_id").reindex(index=gene_index, columns=included_ids).fillna(0.0)

        cooks_path = workdir / "out_cooks.tsv"
        cooks_df: pd.DataFrame | None = None
        if cooks_path.is_file():
            cdf = pd.read_csv(cooks_path, sep="\t", dtype={"gene_id": str})
            cdf["gene_id"] = cdf["gene_id"].astype(str)
            cooks_df = cdf.set_index("gene_id").reindex(index=gene_index, columns=included_ids)

        sf_path = workdir / "out_size_factors.tsv"
        if sf_path.is_file():
            sf_df = pd.read_csv(sf_path, sep="\t", dtype={"sample_id": str})
            sf_df["sample_id"] = sf_df["sample_id"].astype(str)
            sf_series = (
                sf_df.set_index("sample_id")["size_factor"]
                .astype(float)
                .reindex(included_ids)
                .fillna(1.0)
            )
        else:
            sf_series = pd.Series(1.0, index=included_ids, dtype=float)

        mm_path = workdir / "out_design_matrix.tsv"
        design_matrix_df: pd.DataFrame | None = None
        if mm_path.is_file():
            mm_df = pd.read_csv(mm_path, sep="\t", dtype={"sample_id": str})
            mm_df["sample_id"] = mm_df["sample_id"].astype(str)
            design_matrix_df = mm_df.set_index("sample_id").reindex(included_ids).astype(float)

        meta_info = _read_meta_tsv(workdir / "out_meta.tsv")
        shrink_method = meta_info.get("shrinkage_method", "apeglm (Bioconductor R)" if compute_shrinkage else "none")
        r_soft_vers = {
            k: v
            for k, v in meta_info.items()
            if k in {"R", "DESeq2", "apeglm", "tximport"} and v
        }

        shrunk_series: pd.Series | None = None
        if compute_shrinkage and "log2FoldChange_shrunk" in res_raw.columns:
            s_vals = pd.to_numeric(res_raw["log2FoldChange_shrunk"], errors="coerce")
            if s_vals.notna().any():
                shrunk_series = s_vals

        cooks_max_arr = pd.to_numeric(res_raw.get("cooks_max"), errors="coerce").to_numpy(dtype=np.float64)
        disp_map_arr = pd.to_numeric(res_raw.get("disp_map"), errors="coerce").to_numpy(dtype=np.float64)
        disp_raw_arr = pd.to_numeric(res_raw.get("disp_raw"), errors="coerce").to_numpy(dtype=np.float64)
        disp_fit_arr = pd.to_numeric(res_raw.get("disp_fitted"), errors="coerce").to_numpy(dtype=np.float64)
        base_mean_arr = pd.to_numeric(res_raw.get("baseMean"), errors="coerce").to_numpy(dtype=np.float64)

        dispersion_df = pd.DataFrame(
            {
                "baseMean": base_mean_arr,
                "raw": np.where(np.isfinite(disp_raw_arr), disp_raw_arr, disp_map_arr),
                "fitted": np.where(np.isfinite(disp_fit_arr), disp_fit_arr, disp_map_arr),
                "map": disp_map_arr,
            },
            index=gene_index,
        )

        results_df = pd.DataFrame(
            {
                "baseMean": pd.to_numeric(res_raw["baseMean"], errors="coerce"),
                "log2FoldChange": pd.to_numeric(res_raw["log2FoldChange"], errors="coerce"),
                "lfcSE": pd.to_numeric(res_raw["lfcSE"], errors="coerce"),
                "stat": pd.to_numeric(res_raw["stat"], errors="coerce"),
                "pvalue": pd.to_numeric(res_raw["pvalue"], errors="coerce"),
                "padj": pd.to_numeric(res_raw["padj"], errors="coerce"),
            },
            index=gene_index,
        )
        n_filtered_indep = int((results_df["pvalue"].notna() & results_df["padj"].isna()).sum())

        return RDeseqOutput(
            results_df=results_df,
            shrunk_series=shrunk_series,
            shrinkage_method=shrink_method,
            norm_counts_df=norm_df,
            vst_df=vst_df,
            cooks_df=cooks_df,
            cooks_max_arr=cooks_max_arr,
            dispersion_df=dispersion_df,
            design_matrix_df=design_matrix_df,
            size_factors=sf_series,
            n_filtered_independent=n_filtered_indep,
            runtime_mode=runtime_mode,
            r_version=r_ver or r_soft_vers.get("R"),
            r_software_versions=r_soft_vers,
        )


def run_r_fgsea(
    ranked_series: pd.Series,
    gene_sets: dict[str, list[str]],
    min_size: int = 15,
    max_size: int = 500,
    n_perm: int = 2000,
    seed: int = 42,
    r_runtime: RRuntimeMode = "auto",
    r_docker_image: str | None = None,
) -> tuple[pd.DataFrame, Literal["local_r", "docker_r"], str | None, dict[str, str]]:
    """
    Execute Bioconductor `fgsea::fgseaMultilevel` via subprocess in a temporary
    working directory and return `(fgsea_df, runtime_mode, r_version, r_software_versions)`.
    """
    with tempfile.TemporaryDirectory(prefix="seqanalyst_r_fgsea_") as tmp:
        workdir = Path(tmp)

        rnk_out = pd.DataFrame(
            {
                "gene": ranked_series.index.astype(str),
                "score": ranked_series.values.astype(float),
            }
        )
        rnk_out.to_csv(workdir / "ranks.tsv", sep="\t", index=False)

        with open(workdir / "genesets.gmt", "w", encoding="utf-8") as fh:
            for pathway, genes in gene_sets.items():
                clean_genes = [str(g).strip() for g in genes if str(g).strip()]
                if pathway and clean_genes:
                    fh.write(f"{pathway}\tNA\t" + "\t".join(clean_genes) + "\n")

        r_script = f"""suppressPackageStartupMessages({{
  library(fgsea)
}})

set.seed({int(seed)})
rnk_df <- read.delim("ranks.tsv", sep="\\t", stringsAsFactors=FALSE, colClasses=c("character", "numeric"), na.strings="")
stats_vec <- stats::setNames(as.numeric(rnk_df$score), as.character(rnk_df$gene))
stats_vec <- stats_vec[!is.na(stats_vec) & is.finite(stats_vec)]
stats_vec <- sort(stats_vec, decreasing = TRUE)

pathways <- fgsea::gmtPathways("genesets.gmt")
res <- fgsea::fgseaMultilevel(
  pathways = pathways,
  stats = stats_vec,
  minSize = {int(min_size)},
  maxSize = {int(max_size)},
  nPermSimple = {int(n_perm)},
  nproc = 1
)
res_df <- as.data.frame(res)
if (nrow(res_df) > 0) {{
  res_df$leadingEdge <- vapply(
    res_df$leadingEdge,
    function(x) paste(as.character(x), collapse = ";"),
    character(1)
  )
}} else {{
  res_df <- data.frame(
    pathway = character(0),
    pval = numeric(0),
    padj = numeric(0),
    log2err = numeric(0),
    ES = numeric(0),
    NES = numeric(0),
    size = integer(0),
    leadingEdge = character(0),
    stringsAsFactors = FALSE
  )
}}
write.table(res_df, "out_fgsea.tsv", sep="\\t", row.names=FALSE, quote=FALSE)

meta_lines <- c(
  paste0("R\\t", paste0(R.version$major, ".", R.version$minor)),
  paste0("fgsea\\t", as.character(utils::packageVersion("fgsea")))
)
writeLines(meta_lines, "out_fgsea_meta.tsv")
"""

        runtime_mode, r_ver = _run_r_script_in_workdir(
            workdir=workdir,
            script_text=r_script,
            r_runtime=r_runtime,
            r_docker_image=r_docker_image,
            require_pkg="fgsea",
        )

        fgsea_path = workdir / "out_fgsea.tsv"
        if fgsea_path.is_file():
            fgsea_df = pd.read_csv(
                fgsea_path, sep="\t", dtype={"pathway": str, "leadingEdge": str}
            )
        else:
            fgsea_df = pd.DataFrame()
        meta_info = _read_meta_tsv(workdir / "out_fgsea_meta.tsv")
        r_soft_vers = {
            k: v for k, v in meta_info.items() if k in {"R", "fgsea"} and v
        }
        return fgsea_df, runtime_mode, r_ver or r_soft_vers.get("R"), r_soft_vers
