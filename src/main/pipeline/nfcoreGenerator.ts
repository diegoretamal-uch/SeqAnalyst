import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FastqPairRow, PipelineRunConfig, ResourcePlan } from '@shared/types';
import { translateWsl2Path } from './wsl2';

function maybeTranslatePath(inputPath: string | null | undefined, useWsl2: boolean): string | null {
  if (!inputPath) return null;
  if (!useWsl2) return inputPath;
  const res = translateWsl2Path(inputPath, 'win_to_wsl');
  return res.valid ? res.translatedPath : inputPath;
}

function csvEscape(val: string): string {
  if (val.includes(',') || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function generateSamplesheetCsv(rows: FastqPairRow[], translateForWsl2 = false): string {
  const lines = ['sample,fastq_1,fastq_2,strandedness'];
  for (const row of rows) {
    const fq1 = maybeTranslatePath(row.fastq_1, translateForWsl2) ?? row.fastq_1;
    const fq2 = row.fastq_2 ? maybeTranslatePath(row.fastq_2, translateForWsl2) ?? row.fastq_2 : '';
    lines.push(
      [
        csvEscape(row.sample_id),
        csvEscape(fq1),
        csvEscape(fq2),
        csvEscape(row.strandedness || 'auto'),
      ].join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}

export function generateMode1ParamsJson(
  config: PipelineRunConfig,
  plan: ResourcePlan,
  samplesheetPath: string
): Record<string, unknown> {
  const useWsl2 = Boolean(config.use_wsl2 && process.platform === 'win32');
  return {
    run_id: config.run_id,
    mode: 'salmonflow_dsl2',
    profile: config.profile,
    species: config.species,
    samplesheet_path: maybeTranslatePath(samplesheetPath, useWsl2) ?? samplesheetPath,
    outdir: maybeTranslatePath(config.outdir, useWsl2) ?? config.outdir,
    work_dir: config.work_dir ? maybeTranslatePath(config.work_dir, useWsl2) : null,
    fasta_path: maybeTranslatePath(config.fasta_path, useWsl2),
    gtf_path: maybeTranslatePath(config.gtf_path, useWsl2),
    salmon_index_dir: maybeTranslatePath(config.salmon_index_dir, useWsl2),
    decoys_path: maybeTranslatePath(config.decoys_path, useWsl2),
    docker_image: config.docker_image || 'seqanalyst-pipeline:latest',
    salmon: {
      alignmentMode: config.salmon.alignmentMode,
      kmerSize: config.salmon.kmerSize,
      gcBias: config.salmon.gcBias,
      seqBias: config.salmon.seqBias,
      libType: config.salmon.libType,
      numBootstraps: config.salmon.numBootstraps,
      minScoreFraction: config.salmon.minScoreFraction,
      ramLimitGb: config.salmon.ramLimitGb ?? null,
      decoyAware: config.salmon.decoyAware,
      gencodeHeaders: config.salmon.gencodeHeaders,
      deterministicRad: config.salmon.deterministicRad,
    },
    nfcore: {
      release: config.nfcore.release,
      aligner: config.nfcore.aligner,
      pseudoAligner: config.nfcore.pseudoAligner,
      skipAlignment: config.nfcore.skipAlignment,
      extraSalmonArgs: config.nfcore.extraSalmonArgs,
    },
    resource_plan: plan,
    resume: config.resume,
    dry_run: config.dry_run,
  };
}

export function generateMode2ParamsJson(
  config: PipelineRunConfig,
  samplesheetPath: string
): Record<string, unknown> {
  const useWsl2 = Boolean(config.use_wsl2 && process.platform === 'win32');
  const maxMemGb = Math.max(1, Math.floor(config.ram_budget_mb / 1024));

  const extraArgs: string[] = [];
  if (config.nfcore.extraSalmonArgs?.trim()) {
    extraArgs.push(config.nfcore.extraSalmonArgs.trim());
  }
  if (config.salmon.gcBias && !config.nfcore.extraSalmonArgs?.includes('--gcBias')) {
    extraArgs.push('--gcBias');
  }
  if (config.salmon.seqBias && !config.nfcore.extraSalmonArgs?.includes('--seqBias')) {
    extraArgs.push('--seqBias');
  }

  const out: Record<string, unknown> = {
    input: maybeTranslatePath(samplesheetPath, useWsl2) ?? samplesheetPath,
    outdir: maybeTranslatePath(config.outdir, useWsl2) ?? config.outdir,
    aligner: config.nfcore.aligner,
    pseudo_aligner: config.nfcore.pseudoAligner,
    skip_alignment: config.nfcore.skipAlignment,
    extra_salmon_args: extraArgs.join(' ').trim(),
    gencode: config.salmon.gencodeHeaders,
    max_cpus: Math.max(1, Math.floor(config.cpu_budget)),
    max_memory: `${maxMemGb}.GB`,
  };

  if (config.fasta_path) out.fasta = maybeTranslatePath(config.fasta_path, useWsl2);
  if (config.gtf_path) out.gtf = maybeTranslatePath(config.gtf_path, useWsl2);
  if (config.salmon_index_dir) {
    out.salmon_index = maybeTranslatePath(config.salmon_index_dir, useWsl2);
  }

  return out;
}

export function generateMode2NextflowConfig(config: PipelineRunConfig): string {
  const useWsl2 = Boolean(config.use_wsl2 && process.platform === 'win32');
  const outdir = maybeTranslatePath(config.outdir, useWsl2) ?? config.outdir;
  const maxCpus = Math.max(1, Math.floor(config.cpu_budget));
  const maxMemGb = Math.max(1, Math.floor(config.ram_budget_mb / 1024));

  return `// SeqAnalyst Mode 2 — Generated nf-core/rnaseq v3 Configuration
params {
    max_cpus   = ${maxCpus}
    max_memory = '${maxMemGb}.GB'
    outdir     = '${outdir.replace(/'/g, "\\'")}'
}

process {
    resourceLimits = [
        cpus: ${maxCpus},
        memory: '${maxMemGb}.GB'
    ]
}

trace {
    enabled   = true
    overwrite = true
    file      = "\${params.outdir}/pipeline_info/execution_trace.txt"
    fields    = 'task_id,hash,native_id,name,status,exit,submit,duration,realtime,%cpu,peak_rss,peak_vmem'
}

report {
    enabled   = true
    overwrite = true
    file      = "\${params.outdir}/pipeline_info/execution_report.html"
}

timeline {
    enabled   = true
    overwrite = true
    file      = "\${params.outdir}/pipeline_info/execution_timeline.html"
}
`;
}

export async function writeRunConfigArtifacts(
  config: PipelineRunConfig,
  plan: ResourcePlan
): Promise<{
  samplesheetPath: string;
  paramsJsonPath: string;
  nextflowConfigPath: string | null;
}> {
  const outdir = path.resolve(config.outdir);
  await fsp.mkdir(outdir, { recursive: true });

  const useWsl2 = Boolean(config.use_wsl2 && process.platform === 'win32');
  const samplesheetPath = path.join(outdir, 'samplesheet.csv');
  const paramsJsonPath = path.join(outdir, 'params.json');

  await fsp.writeFile(
    samplesheetPath,
    generateSamplesheetCsv(config.samples, useWsl2),
    'utf8'
  );

  if (config.mode === 'nfcore_rnaseq') {
    const paramsObj = generateMode2ParamsJson(config, samplesheetPath);
    await fsp.writeFile(paramsJsonPath, JSON.stringify(paramsObj, null, 2), 'utf8');
    const nfConfigPath = path.join(outdir, 'nextflow.config');
    await fsp.writeFile(nfConfigPath, generateMode2NextflowConfig(config), 'utf8');
    return { samplesheetPath, paramsJsonPath, nextflowConfigPath: nfConfigPath };
  }

  const paramsObj = generateMode1ParamsJson(config, plan, samplesheetPath);
  await fsp.writeFile(paramsJsonPath, JSON.stringify(paramsObj, null, 2), 'utf8');
  return { samplesheetPath, paramsJsonPath, nextflowConfigPath: null };
}
