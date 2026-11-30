from __future__ import annotations

import csv
import io
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import yaml
from conftest import REPO_ROOT


def _is_json_type(val: Any, expected_type: str) -> bool:
    if expected_type == "object":
        return isinstance(val, dict)
    if expected_type == "array":
        return isinstance(val, list)
    if expected_type == "string":
        return isinstance(val, str)
    if expected_type == "integer":
        return isinstance(val, int) and not isinstance(val, bool)
    if expected_type == "number":
        return isinstance(val, (int, float)) and not isinstance(val, bool)
    if expected_type == "boolean":
        return isinstance(val, bool)
    if expected_type == "null":
        return val is None
    return True


def _resolve_ref(ref: str, root_schema: dict[str, Any]) -> dict[str, Any]:
    if not ref.startswith("#/"):
        raise ValueError(f"Unsupported external $ref: {ref}")
    node: Any = root_schema
    for part in ref[2:].split("/"):
        node = node[part]
    assert isinstance(node, dict), f"Resolved $ref {ref} is not a schema object"
    return node


def validate_draft7_schema(
    instance: Any,
    schema: dict[str, Any],
    root_schema: dict[str, Any] | None = None,
    path: str = "$",
) -> list[str]:
    """Pure-Python recursive JSON Schema Draft-07 validator (no external `jsonschema` dependency)."""
    root = root_schema or schema
    errors: list[str] = []

    if "$ref" in schema:
        resolved = _resolve_ref(schema["$ref"], root)
        errors.extend(validate_draft7_schema(instance, resolved, root, path))
        return errors

    if "anyOf" in schema:
        branch_errors = [
            validate_draft7_schema(instance, sub, root, path) for sub in schema["anyOf"]
        ]
        if not any(len(e) == 0 for e in branch_errors):
            errors.append(f"{path}: value did not match anyOf branches")
        return errors

    if "oneOf" in schema:
        matches = sum(
            1 for sub in schema["oneOf"] if not validate_draft7_schema(instance, sub, root, path)
        )
        if matches != 1:
            errors.append(f"{path}: value matched {matches} oneOf branches (expected 1)")
        return errors

    if "allOf" in schema:
        for sub in schema["allOf"]:
            errors.extend(validate_draft7_schema(instance, sub, root, path))

    if "type" in schema:
        allowed = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(_is_json_type(instance, t) for t in allowed):
            errors.append(f"{path}: expected type {allowed}, got {type(instance).__name__}")
            return errors

    if "enum" in schema and instance not in schema["enum"]:
        errors.append(f"{path}: {instance!r} not in enum {schema['enum']}")

    if "const" in schema and instance != schema["const"]:
        errors.append(f"{path}: {instance!r} != const {schema['const']!r}")

    if isinstance(instance, str):
        if "minLength" in schema and len(instance) < schema["minLength"]:
            errors.append(f"{path}: string length {len(instance)} < minLength {schema['minLength']}")
        if "maxLength" in schema and len(instance) > schema["maxLength"]:
            errors.append(f"{path}: string length {len(instance)} > maxLength {schema['maxLength']}")
        if "pattern" in schema and not re.search(schema["pattern"], instance):
            errors.append(f"{path}: string {instance!r} does not match pattern {schema['pattern']!r}")

    if isinstance(instance, (int, float)) and not isinstance(instance, bool):
        if "minimum" in schema and instance < schema["minimum"]:
            errors.append(f"{path}: {instance} < minimum {schema['minimum']}")
        if "maximum" in schema and instance > schema["maximum"]:
            errors.append(f"{path}: {instance} > maximum {schema['maximum']}")

    if isinstance(instance, list):
        if "minItems" in schema and len(instance) < schema["minItems"]:
            errors.append(f"{path}: array length {len(instance)} < minItems {schema['minItems']}")
        if "maxItems" in schema and len(instance) > schema["maxItems"]:
            errors.append(f"{path}: array length {len(instance)} > maxItems {schema['maxItems']}")
        if "items" in schema and isinstance(schema["items"], dict):
            for idx, item in enumerate(instance):
                errors.extend(validate_draft7_schema(item, schema["items"], root, f"{path}[{idx}]"))

    if isinstance(instance, dict):
        for req_key in schema.get("required", []):
            if req_key not in instance:
                errors.append(f"{path}: missing required key {req_key!r}")
        props = schema.get("properties", {})
        addl = schema.get("additionalProperties", True)
        for key, val in instance.items():
            if key in props:
                errors.extend(validate_draft7_schema(val, props[key], root, f"{path}.{key}"))
            elif addl is False:
                errors.append(f"{path}: unexpected additional property {key!r}")
            elif isinstance(addl, dict):
                errors.extend(validate_draft7_schema(val, addl, root, f"{path}.{key}"))

    return errors


def _scan_nf_code(text: str) -> tuple[str, int, int]:
    """Strip comments and non-interpolated literals while tracking Groovy `${...}` nesting."""
    out: list[str] = []
    stack: list[tuple[str, int]] = [("code", 0)]
    i = 0
    n = len(text)
    braces = 0
    parens = 0
    while i < n:
        mode, depth = stack[-1]
        if mode in {"code", "interp"}:
            if text.startswith("/*", i):
                end = text.find("*/", i + 2)
                i = n if end == -1 else end + 2
                out.append(" ")
                continue
            if text.startswith("//", i):
                end = text.find("\n", i + 2)
                i = n if end == -1 else end
                out.append(" ")
                continue
            if text.startswith('"""', i):
                stack.append(("dquote3", 0))
                i += 3
                out.append(" ")
                continue
            if text.startswith("'''", i):
                stack.append(("squote3", 0))
                i += 3
                out.append(" ")
                continue
            ch = text[i]
            if ch == '"':
                stack.append(("dquote1", 0))
                i += 1
                out.append(" ")
                continue
            if ch == "'":
                stack.append(("squote1", 0))
                i += 1
                out.append(" ")
                continue
            if ch == "{":
                braces += 1
                if mode == "interp":
                    stack[-1] = ("interp", depth + 1)
            elif ch == "}":
                braces -= 1
                if mode == "interp":
                    if depth <= 1:
                        stack.pop()
                    else:
                        stack[-1] = ("interp", depth - 1)
            elif ch == "(":
                parens += 1
            elif ch == ")":
                parens -= 1
            out.append(ch)
            i += 1
        elif mode in {"squote1", "squote3"}:
            if text[i] == "\\":
                i += 2
                continue
            delim = "'''" if mode == "squote3" else "'"
            if text.startswith(delim, i):
                stack.pop()
                i += len(delim)
            else:
                i += 1
        else:
            if text[i] == "\\":
                i += 2
                continue
            if text.startswith("${", i):
                braces += 1
                stack.append(("interp", 1))
                i += 2
                continue
            delim = '"""' if mode == "dquote3" else '"'
            if text.startswith(delim, i):
                stack.pop()
                i += len(delim)
            else:
                i += 1
    return "".join(out), braces, parens


def _find_nextflow_bin() -> str | None:
    which_nf = shutil.which("nextflow")
    if which_nf:
        return which_nf
    local_nf = Path.home() / ".local" / "bin" / "nextflow"
    if local_nf.is_file() and os.access(local_nf, os.X_OK):
        return str(local_nf)
    return None


def test_params_contract_and_nfcore_schemas_valid() -> None:
    """
    Validate `params_contract.json`, `nfcore/samplesheet.schema.json`,
    `nfcore/params.template.json`, and `nfcore/output_contract.json` using
    a recursive Draft-07 schema validator, including valid & invalid 4-col samplesheets.
    """
    contract_path = REPO_ROOT / "pipeline" / "schema" / "params_contract.json"
    ss_schema_path = REPO_ROOT / "pipeline" / "nfcore" / "samplesheet.schema.json"
    params_tpl_path = REPO_ROOT / "pipeline" / "nfcore" / "params.template.json"
    output_contract_path = REPO_ROOT / "pipeline" / "nfcore" / "output_contract.json"

    for p in (contract_path, ss_schema_path, params_tpl_path, output_contract_path):
        assert p.is_file(), f"Missing pipeline contract file: {p}"

    contract = json.loads(contract_path.read_text(encoding="utf-8"))
    assert contract.get("$schema") == "http://json-schema.org/draft-07/schema#"
    assert contract.get("additionalProperties") is False
    assert set(contract.get("required", [])) >= {"mode", "profile", "outdir", "salmon", "nfcore"}

    defs = contract["definitions"]
    for strict_def in ("SalmonParams", "NfCoreParams", "ResourcePlan", "SamplesheetRow"):
        assert defs[strict_def].get("additionalProperties") is False, f"{strict_def} must forbid extra properties"

    assert set(defs["PipelineMode"]["enum"]) == {"salmonflow_dsl2", "nfcore_rnaseq"}
    assert set(defs["ContainerProfile"]["enum"]) == {
        "docker",
        "podman",
        "singularity",
        "apptainer",
        "conda",
        "direct_docker",
    }
    assert set(defs["Strandedness"]["enum"]) == {"auto", "forward", "reverse", "unstranded"}
    assert set(defs["SalmonLibType"]["enum"]) == {"A", "ISR", "ISF", "IU", "SR", "SF", "U"}

    valid_payload = {
        "run_id": "run_001",
        "mode": "salmonflow_dsl2",
        "profile": "docker",
        "species": "human",
        "samplesheet_path": "samplesheet.csv",
        "outdir": "./results",
        "work_dir": "./work",
        "fasta_path": None,
        "gtf_path": "/refs/genes.gtf.gz",
        "salmon_index_dir": "/refs/salmon_idx",
        "decoys_path": None,
        "samplesheet": [
            {
                "sample": "Ctrl_1",
                "fastq_1": "/data/Ctrl_1_L1_R1.fastq.gz",
                "fastq_2": "/data/Ctrl_1_L1_R2.fastq.gz",
                "strandedness": "auto",
                "md5_1": "d41d8cd98f00b204e9800998ecf8427e",
            },
            {
                "sample": "Ctrl_1",
                "fastq_1": "/data/Ctrl_1_L2_R1.fq.gz",
                "fastq_2": "",
                "strandedness": "reverse",
            },
        ],
        "salmon": {
            "alignmentMode": "selective",
            "kmerSize": 31,
            "gcBias": True,
            "seqBias": True,
            "libType": "A",
            "numBootstraps": 0,
            "minScoreFraction": 0.65,
            "ramLimitGb": None,
            "decoyAware": True,
            "gencodeHeaders": False,
            "deterministicRad": True,
        },
        "nfcore": {
            "release": "3.x",
            "aligner": "star_salmon",
            "pseudoAligner": "salmon",
            "skipAlignment": False,
            "extraSalmonArgs": "--gcBias --seqBias",
        },
        "resource_plan": {
            "cpuBudget": 8,
            "ramBudgetMb": 16384,
            "nFiles": 4,
            "fastqcThreads": 4,
            "fastqcMemoryMb": 512,
            "fastpThreads": 8,
            "salmonThreads": 8,
            "overlapFastqcWithSalmon": True,
            "notes": [],
        },
        "resume": False,
        "dry_run": False,
    }
    assert validate_draft7_schema(valid_payload, contract) == []

    # Invalid payloads must fail Draft-07 validation
    bad_extra = dict(valid_payload, unexpected_field="oops")
    assert any("unexpected additional property" in e for e in validate_draft7_schema(bad_extra, contract))

    bad_species = dict(valid_payload, species="rat")
    assert validate_draft7_schema(bad_species, contract)

    bad_plan = json.loads(json.dumps(valid_payload))
    bad_plan["resource_plan"]["fastqcMemoryMb"] = 128
    bad_plan["resource_plan"]["fastpThreads"] = 12
    assert validate_draft7_schema(bad_plan, contract)
    rp_errs = validate_draft7_schema(bad_plan["resource_plan"], defs["ResourcePlan"], contract)
    assert len(rp_errs) >= 2

    # nf-core/rnaseq v3 strict 4-column samplesheet schema
    ss_schema = json.loads(ss_schema_path.read_text(encoding="utf-8"))
    assert ss_schema.get("$schema") == "http://json-schema.org/draft-07/schema#"
    assert ss_schema["items"]["additionalProperties"] is False
    assert ss_schema["items"]["required"] == ["sample", "fastq_1", "fastq_2", "strandedness"]

    valid_csv = (
        "sample,fastq_1,fastq_2,strandedness\n"
        "Sample_01,/data/S1_L001_R1.fastq.gz,/data/S1_L001_R2.fastq.gz,auto\n"
        "Sample_01,/data/S1_L002_R1.fq.gz,/data/S1_L002_R2.fq.gz,reverse\n"
        "Sample_SE,/data/S2_SE.fastq,,unstranded\n"
    )
    rows_valid = list(csv.DictReader(io.StringIO(valid_csv)))
    assert validate_draft7_schema(rows_valid, ss_schema) == []

    invalid_rows_cases = [
        [{"sample": "bad sample", "fastq_1": "/d/a_R1.fastq.gz", "fastq_2": "", "strandedness": "auto"}],
        [{"sample": "bad,id", "fastq_1": "/d/a_R1.fastq.gz", "fastq_2": "", "strandedness": "auto"}],
        [{"sample": "S1", "fastq_1": "/d/a.bam", "fastq_2": "", "strandedness": "auto"}],
        [{"sample": "S1", "fastq_1": "/d/a_R1.fastq.gz", "fastq_2": "/d/a_R2.txt", "strandedness": "auto"}],
        [{"sample": "S1", "fastq_1": "/d/a_R1.fastq.gz", "fastq_2": "", "strandedness": "invalid_strand"}],
        [{"sample": "S1", "fastq_1": "/d/a_R1.fastq.gz", "fastq_2": "", "strandedness": "auto", "extra": "1"}],
    ]
    for bad_rows in invalid_rows_cases:
        assert validate_draft7_schema(bad_rows, ss_schema), f"Expected failure for {bad_rows}"

    # params.template.json & output_contract.json checks
    params_tpl = json.loads(params_tpl_path.read_text(encoding="utf-8"))
    for key in ("input", "outdir", "fasta", "gtf", "salmon_index", "aligner", "pseudo_aligner", "skip_alignment"):
        assert key in params_tpl
    assert params_tpl["aligner"] == "star_salmon"
    assert params_tpl["pseudo_aligner"] == "salmon"

    out_contract = json.loads(output_contract_path.read_text(encoding="utf-8"))
    assert out_contract["mode"] == "nfcore_rnaseq"
    assert "star_salmon/salmon.merged.gene_counts_length_scaled.tsv" in out_contract["merged_counts_candidates"]
    assert "star_salmon/salmon.merged.gene_tpm.tsv" in out_contract["merged_tpm_candidates"]
    assert "pipeline_info/execution_trace.txt" in out_contract["execution_trace_candidates"]


def test_nextflow_dsl2_structural_and_native_lint_stub_run(tmp_path: Path) -> None:
    """
    Validate DSL2 structural syntax, resource bounds, tx2gene caching, `_PAR_Y` hygiene,
    and—when Nextflow is available—run `nextflow lint`, `config -flat`, and `-stub-run`
    strictly inside `tmp_path` without polluting the repository root.
    """
    nf_main = REPO_ROOT / "pipeline" / "main.nf"
    nf_cfg = REPO_ROOT / "pipeline" / "nextflow.config"
    modules_dir = REPO_ROOT / "pipeline" / "modules"
    expected_mods = {
        "fastqc.nf",
        "fastp.nf",
        "salmon_index.nf",
        "salmon_quant.nf",
        "tximport.nf",
        "multiqc.nf",
    }
    mod_files = sorted(modules_dir.glob("*.nf"))
    assert {p.name for p in mod_files} >= expected_mods

    for nf in [nf_main, *mod_files, nf_cfg]:
        txt = nf.read_text(encoding="utf-8")
        code_only, brace_diff, paren_diff = _scan_nf_code(txt)
        assert brace_diff == 0, f"Unbalanced braces in {nf} (diff={brace_diff})"
        assert paren_diff == 0, f"Unbalanced parens in {nf} (diff={paren_diff})"
        if nf == nf_main:
            assert re.search(r"^\s*include\s*\{", code_only, re.MULTILINE)
            assert re.search(r"\bworkflow\b", code_only)
            for proc_name in ("FASTQC", "FASTP", "SALMON_INDEX", "SALMON_QUANT", "TXIMPORT", "MULTIQC"):
                assert proc_name in code_only, f"{proc_name} missing in main.nf"
        elif nf != nf_cfg:
            assert re.search(r"\bprocess\s+\w+", code_only), f"Missing process block in {nf}"

    # Resource & scientific hygiene checks inside DSL2 modules + config
    salmon_idx_txt = (modules_dir / "salmon_index.nf").read_text(encoding="utf-8")
    assert "kmer < 11 || kmer > 31 || kmer % 2 == 0" in salmon_idx_txt

    fastqc_txt = (modules_dir / "fastqc.nf").read_text(encoding="utf-8")
    assert "Math.max(250" in fastqc_txt
    assert "--memory ${memMb}" in fastqc_txt

    fastp_txt = (modules_dir / "fastp.nf").read_text(encoding="utf-8")
    assert "Math.min(8" in fastp_txt
    assert "--detect_adapter_for_pe" in fastp_txt

    tximport_txt = (modules_dir / "tximport.nf").read_text(encoding="utf-8")
    assert "st_size" in tximport_txt and "st_mtime_ns" in tximport_txt
    assert "_PAR_Y" in tximport_txt
    assert "countsFromAbundance" in tximport_txt

    cfg_txt = nf_cfg.read_text(encoding="utf-8")
    for prof in ("standard", "docker", "podman", "singularity", "apptainer", "conda"):
        assert re.search(rf"^\s*{prof}\s*\{{", cfg_txt, re.MULTILINE), f"Missing profile {prof}"
    assert "Math.max(250" in cfg_txt
    assert "Math.min(8" in cfg_txt
    assert "execution_trace.txt" in cfg_txt

    before_root_nf = {
        (p.name, p.stat().st_mtime_ns) for p in REPO_ROOT.glob(".nextflow*")
    }
    before_root_work = (REPO_ROOT / "work").exists()

    nf_bin = _find_nextflow_bin()
    if nf_bin is not None:
        env = dict(os.environ)
        env["NXF_OFFLINE"] = "true"
        env["NXF_ANSI_LOG"] = "false"
        env["NXF_LOG_FILE"] = str(tmp_path / ".nextflow.log")

        lint_proc = subprocess.run(
            [nf_bin, "lint", str(nf_main), *(str(m) for m in mod_files), str(nf_cfg)],
            cwd=str(tmp_path),
            env=env,
            capture_output=True,
            text=True,
            timeout=90,
            check=False,
        )
        assert lint_proc.returncode == 0, f"nextflow lint failed:\n{lint_proc.stdout}\n{lint_proc.stderr}"

        cfg_proc = subprocess.run(
            [nf_bin, "-C", str(nf_cfg), "config", "-flat"],
            cwd=str(tmp_path),
            env=env,
            capture_output=True,
            text=True,
            timeout=90,
            check=False,
        )
        assert cfg_proc.returncode == 0, f"nextflow config -flat failed:\n{cfg_proc.stderr}"
        assert "params.salmon.kmerSize" in cfg_proc.stdout

        # Isolated -stub-run with PE + SE + multi-lane samplesheet
        fq_dir = tmp_path / "fastqs"
        fq_dir.mkdir()
        for fname in (
            "SampleA_L1_R1.fastq.gz",
            "SampleA_L1_R2.fastq.gz",
            "SampleA_L2_R1.fastq.gz",
            "SampleA_L2_R2.fastq.gz",
            "SampleB_SE.fastq.gz",
        ):
            (fq_dir / fname).write_bytes(b"stub-fastq")

        ss_file = tmp_path / "samplesheet.csv"
        ss_file.write_text(
            "sample,fastq_1,fastq_2,strandedness\n"
            f"SampleA,{fq_dir / 'SampleA_L1_R1.fastq.gz'},{fq_dir / 'SampleA_L1_R2.fastq.gz'},auto\n"
            f"SampleA,{fq_dir / 'SampleA_L2_R1.fastq.gz'},{fq_dir / 'SampleA_L2_R2.fastq.gz'},auto\n"
            f"SampleB,{fq_dir / 'SampleB_SE.fastq.gz'},,reverse\n",
            encoding="utf-8",
        )
        idx_dir = tmp_path / "salmon_index"
        idx_dir.mkdir()
        (idx_dir / "info.json").write_text('{"k": 31}', encoding="utf-8")
        gtf_file = tmp_path / "genes.gtf"
        gtf_file.write_text(
            'chrY\tHAVANA\texon\t1\t100\t.\t+\t.\tgene_id "ENSG00000182378.10_PAR_Y"; transcript_id "ENST00000367770.8";\n',
            encoding="utf-8",
        )
        outdir = tmp_path / "results"
        workdir = tmp_path / "work"

        stub_proc = subprocess.run(
            [
                nf_bin,
                "-C",
                str(nf_cfg),
                "run",
                str(nf_main),
                "-stub-run",
                "-w",
                str(workdir),
                "--samplesheet_path",
                str(ss_file),
                "--salmon_index_dir",
                str(idx_dir),
                "--gtf_path",
                str(gtf_file),
                "--outdir",
                str(outdir),
            ],
            cwd=str(tmp_path),
            env=env,
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        assert stub_proc.returncode == 0, f"nextflow -stub-run failed:\n{stub_proc.stdout}\n{stub_proc.stderr}"

        assert (outdir / "fastqc").is_dir() and list((outdir / "fastqc").glob("*_fastqc.zip"))
        assert (outdir / "fastp").is_dir() and list((outdir / "fastp").glob("*.fastp.json"))
        assert (outdir / "salmon" / "SampleA" / "quant.sf").is_file()
        assert (outdir / "salmon" / "SampleA" / "aux_info" / "meta_info.json").is_file()
        assert (outdir / "salmon" / "SampleB" / "quant.sf").is_file()
        assert (outdir / "tximport" / "merged_lengthScaledTPM.csv").is_file()
        assert (outdir / "multiqc" / "multiqc_report.html").is_file()
        assert (outdir / "pipeline_info" / "execution_trace.txt").is_file()
        assert (tmp_path / ".nextflow.log").is_file()
        assert (tmp_path / "work").is_dir()

        # Also exercise SALMON_INDEX (--fasta_path without --salmon_index_dir) in isolated -stub-run
        fasta_file = tmp_path / "transcripts.fa"
        fasta_file.write_text(">ENST00000367770.8\nACGTACGTACGT\n", encoding="utf-8")
        outdir_idx = tmp_path / "results_idx"
        workdir_idx = tmp_path / "work_idx"
        env_idx = dict(env)
        env_idx["NXF_LOG_FILE"] = str(tmp_path / ".nextflow_idx.log")
        idx_stub_proc = subprocess.run(
            [
                nf_bin,
                "-C",
                str(nf_cfg),
                "run",
                str(nf_main),
                "-stub-run",
                "-w",
                str(workdir_idx),
                "--samplesheet_path",
                str(ss_file),
                "--fasta_path",
                str(fasta_file),
                "--gtf_path",
                str(gtf_file),
                "--outdir",
                str(outdir_idx),
            ],
            cwd=str(tmp_path),
            env=env_idx,
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        assert idx_stub_proc.returncode == 0, (
            f"nextflow SALMON_INDEX -stub-run failed:\n{idx_stub_proc.stdout}\n{idx_stub_proc.stderr}"
        )
        assert any((outdir_idx / "salmon_index").rglob("info.json"))
        assert (outdir_idx / "salmon" / "SampleA" / "quant.sf").is_file()
        assert (outdir_idx / "tximport" / "merged_lengthScaledTPM.csv").is_file()
        assert (outdir_idx / "multiqc" / "multiqc_report.html").is_file()

    # Repo root must remain untouched by this test's Nextflow invocations
    after_root_nf = {
        (p.name, p.stat().st_mtime_ns) for p in REPO_ROOT.glob(".nextflow*")
    }
    assert after_root_nf == before_root_nf
    assert (REPO_ROOT / "work").exists() == before_root_work


def test_dockerfile_pinned_versions_checksums_and_nonroot() -> None:
    """
    Verify `docker/Dockerfile` and `pipeline/environment.yml` enforce pinned tool versions,
    SHA256 verification, Bioconductor 3.20 packages, and non-root `USER seqanalyst`.
    """
    df_path = REPO_ROOT / "docker" / "Dockerfile"
    env_path = REPO_ROOT / "pipeline" / "environment.yml"
    assert df_path.is_file()
    assert env_path.is_file()

    df_text = df_path.read_text(encoding="utf-8")
    df_lines = df_text.splitlines()

    from_lines = [line.strip() for line in df_lines if line.strip().startswith("FROM ")]
    assert from_lines == ["FROM rocker/r-ver:4.4.3"]
    assert all(":latest" not in line for line in from_lines)

    for expected_arg in (
        "FASTQC_VERSION=0.12.1",
        "FASTQC_SHA256=",
        "FASTP_VERSION=1.3.6",
        "FASTP_AMD64_SHA256=",
        "FASTP_SRC_SHA256=",
        "SALMON_VERSION=2.11.0",
        "SALMON_AMD64_SHA256=",
        "SALMON_ARM64_SHA256=",
        "MULTIQC_VERSION=1.28",
        "BIOC_VERSION=3.20",
    ):
        assert expected_arg in df_text, f"Missing pinned ARG {expected_arg!r} in docker/Dockerfile"

    for sha_arg in (
        "FASTQC_SHA256",
        "FASTP_AMD64_SHA256",
        "FASTP_SRC_SHA256",
        "SALMON_AMD64_SHA256",
        "SALMON_ARM64_SHA256",
    ):
        m_sha = re.search(rf"^\s*ARG\s+{sha_arg}=([0-9a-fA-F]+)\s*$", df_text, re.MULTILINE)
        assert m_sha is not None and re.fullmatch(r"[0-9a-fA-F]{64}", m_sha.group(1)), (
            f"Dockerfile ARG {sha_arg} must be a valid 64-hex SHA256 digest"
        )

    assert df_text.count("sha256sum -c -") >= 4, "Expected sha256sum -c checks for FastQC, fastp, and Salmon"

    for pkg in ("tximport", "txdbmaker", "DESeq2", "apeglm", "fgsea"):
        assert f"'{pkg}'" in df_text, f"Missing Bioconductor package {pkg!r} in Dockerfile"
    assert "requireNamespace" in df_text

    users: list[str] = []
    for line in df_lines:
        stripped = line.strip()
        if re.match(r"^USER\s+", stripped, re.IGNORECASE):
            users.append(stripped.split(None, 1)[1].split("#", 1)[0].strip().split(":", 1)[0])
    assert users and users[-1] == "seqanalyst"

    env_data = yaml.safe_load(env_path.read_text(encoding="utf-8"))
    assert isinstance(env_data, dict)
    deps = [str(d) for d in env_data.get("dependencies", [])]
    for expected_dep in (
        "fastqc=0.12.1",
        "fastp>=1.0.0",
        "salmon>=2.11.0",
        "multiqc=1.28",
        "r-base=4.4.*",
        "bioconductor-tximport",
        "bioconductor-txdbmaker",
        "bioconductor-deseq2",
        "bioconductor-apeglm",
        "bioconductor-fgsea",
    ):
        assert expected_dep in deps, f"Missing dependency {expected_dep!r} in environment.yml"


def test_github_workflows_and_electron_builder_yaml() -> None:
    """
    Validate all 4 `.github/workflows/*.yml` files and `electron-builder.yml` with
    `yaml.safe_load` for multiplatform CI/CD and resource bundling invariants.
    """
    wf_dir = REPO_ROOT / ".github" / "workflows"
    expected_wfs = ("ci-test.yml", "build-windows.yml", "build-macos.yml", "build-linux.yml")
    parsed: dict[str, dict[str, Any]] = {}
    for name in expected_wfs:
        p = wf_dir / name
        assert p.is_file(), f"Missing workflow: {p}"
        data = yaml.safe_load(p.read_text(encoding="utf-8"))
        assert isinstance(data, dict) and "jobs" in data
        assert "on" in data or True in data
        parsed[name] = data

    # ci-test.yml
    ci_jobs = parsed["ci-test.yml"]["jobs"]
    assert "test-matrix" in ci_jobs and "lint-pipeline-container" in ci_jobs
    assert set(ci_jobs["test-matrix"]["strategy"]["matrix"]["os"]) == {
        "ubuntu-latest",
        "macos-latest",
        "windows-latest",
    }
    ci_raw = (wf_dir / "ci-test.yml").read_text(encoding="utf-8")
    for snippet in (
        "npm run typecheck",
        "npm run test:frontend",
        "test_frozen_sidecar_parity_with_minimal_path",
        "nextflow",
        "hadolint",
    ):
        assert snippet in ci_raw

    # build-windows.yml
    win_raw = (wf_dir / "build-windows.yml").read_text(encoding="utf-8")
    assert parsed["build-windows.yml"]["jobs"]["build-windows"]["runs-on"] == "windows-latest"
    assert "SeqAnalyst-Setup-1.0.0.exe" in win_raw
    assert "npm run build:win" in win_raw

    # build-macos.yml
    mac_job = parsed["build-macos.yml"]["jobs"]["build-macos"]
    mac_inc = mac_job["strategy"]["matrix"]["include"]
    assert {row["arch"] for row in mac_inc} == {"arm64", "x64"}
    mac_raw = (wf_dir / "build-macos.yml").read_text(encoding="utf-8")
    assert "SeqAnalyst-1.0.0-arm64.dmg" in mac_raw
    assert "SeqAnalyst-1.0.0.dmg" in mac_raw

    # build-linux.yml
    lin_raw = (wf_dir / "build-linux.yml").read_text(encoding="utf-8")
    assert parsed["build-linux.yml"]["jobs"]["build-linux"]["runs-on"] == "ubuntu-latest"
    assert "test_frozen_sidecar_parity_with_minimal_path" in lin_raw
    assert "SeqAnalyst-1.0.0.AppImage" in lin_raw
    assert "seqanalyst_1.0.0_amd64.deb" in lin_raw
    assert "npm run build:linux" in lin_raw

    # electron-builder.yml
    eb_path = REPO_ROOT / "electron-builder.yml"
    assert eb_path.is_file()
    eb = yaml.safe_load(eb_path.read_text(encoding="utf-8"))
    assert eb["npmRebuild"] is False
    assert eb["win"]["signAndEditExecutable"] is False
    assert eb["win"]["artifactName"] == "${productName}-Setup-${version}.${ext}"
    assert [t["target"] for t in eb["mac"]["target"]] == ["dmg"]
    assert set(eb["mac"]["target"][0]["arch"]) == {"x64", "arm64"}
    linux_targets = {t["target"] for t in eb["linux"]["target"]}
    assert {"AppImage", "deb"}.issubset(linux_targets)

    extra_by_to = {item["to"]: item for item in eb["extraResources"]}
    assert "pipeline" in extra_by_to and extra_by_to["pipeline"]["from"] == "pipeline"
    assert "!**/.nextflow*" in extra_by_to["pipeline"]["filter"]
    assert "!**/work/**" in extra_by_to["pipeline"]["filter"]
    assert "docker" in extra_by_to and extra_by_to["docker"]["from"] == "docker"


def test_phase3_mit_licensing_and_notices() -> None:
    """
    Verify Phase 3 MIT compliance: `THIRD_PARTY_NOTICES.txt` documents `nf-core`,
    `salmonflow`, and external arm's-length tools; `pipeline/` and `docker/` contain
    zero `CC BY-NC`, `idepGolem`, or `viper` source code.
    """
    notices = (REPO_ROOT / "THIRD_PARTY_NOTICES.txt").read_text(encoding="utf-8").lower()
    for term in (
        "nf-core",
        "salmonflow",
        "nextflow",
        "fastqc",
        "fastp",
        "salmon",
        "multiqc",
        "tximport",
        "deseq2",
        "apeglm",
        "fgsea",
    ):
        assert term in notices, f"Missing {term!r} attribution in THIRD_PARTY_NOTICES.txt"

    for folder in (REPO_ROOT / "pipeline", REPO_ROOT / "docker"):
        for fpath in folder.rglob("*"):
            if not fpath.is_file():
                continue
            content = fpath.read_text(encoding="utf-8", errors="replace")
            assert "cc by-nc" not in content.lower(), f"Forbidden CC BY-NC in {fpath}"
            assert not re.search(r"\bidepGolem\b", content), f"Forbidden idepGolem in {fpath}"
            assert not re.search(r"\b(?:py)?viper\b", content, re.IGNORECASE), (
                f"Forbidden viper reference in {fpath}"
            )
