# SeqAnalyst Mode 2 — `nf-core/rnaseq` v3 Adapter Contract

This directory defines the canonical adapter templates and output ingestion contracts used when SeqAnalyst runs upstream quantification in **Mode 2 (`nf-core/rnaseq` v3.x)**.

## Generated Files Per Run
1. `samplesheet.csv` — Strict 4-column CSV (`sample,fastq_1,fastq_2,strandedness`) conforming to `samplesheet.schema.json`. Multi-lane FASTQs repeat the `sample` identifier; single-end reads leave `fastq_2` empty.
2. `params.json` — Derived from `params.template.json` and `pipeline/schema/params_contract.json`, supporting `star_salmon` or pseudo-alignment-only `salmon` (`skip_alignment: true`), `--extra_salmon_args`, and optional pre-built `salmon_index`.
3. `nextflow.config` — Derived from `nextflow.config.template` with CPU/RAM resource limits and `pipeline_info/execution_trace.txt` (`overwrite = true`).

## Launch Pattern
```bash
nextflow run nf-core/rnaseq -r 3.x \
  -profile <docker|podman|singularity|apptainer|conda> \
  -params-file params.json \
  -c nextflow.config \
  [-resume]
```

## Output & Trace Contract
`output_contract.json` encodes the precedence list for merged count/TPM matrices (`star_salmon/` then `salmon/`), per-sample `quant.sf` + `aux_info/meta_info.json`, `multiqc_report.html`, and regex rules mapping `nf-core/rnaseq` process names in `pipeline_info/execution_trace.txt` to canonical SeqAnalyst `PipelineStageStatus.stage` pills.
