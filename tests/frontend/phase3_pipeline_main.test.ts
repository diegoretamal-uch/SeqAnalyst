// @vitest-environment node
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FastqPairRow,
  PipelineLogEntry,
  PipelineRunConfig,
  PipelineStatusEvent,
  PipelineTelemetryPoint,
  SalmonParams,
} from '@shared/types';

type ExecFileCallback = (
  error: Error | null,
  stdout: string,
  stderr: string
) => void;

type ExecFileHandler = (
  cmd: string,
  args: string[],
  options: Record<string, unknown>
) => { error?: Error | null; stdout?: string; stderr?: string };

const { execFileHandlerRef, spawnMock } = vi.hoisted(() => ({
  execFileHandlerRef: {
    current: null as ExecFileHandler | null,
  },
  spawnMock: vi.fn(),
}));

vi.mock('node:child_process', () => {
  const execFile = (
    cmd: string,
    argsOrOpts: string[] | Record<string, unknown> | ExecFileCallback,
    optsOrCb?: Record<string, unknown> | ExecFileCallback,
    maybeCb?: ExecFileCallback
  ) => {
    let args: string[] = [];
    let opts: Record<string, unknown> = {};
    let cb: ExecFileCallback | undefined;

    if (Array.isArray(argsOrOpts)) {
      args = argsOrOpts;
      if (typeof optsOrCb === 'function') {
        cb = optsOrCb;
      } else {
        opts = optsOrCb ?? {};
        cb = maybeCb;
      }
    } else if (typeof argsOrOpts === 'function') {
      cb = argsOrOpts;
    } else {
      opts = argsOrOpts ?? {};
      cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
    }

    const res = execFileHandlerRef.current
      ? execFileHandlerRef.current(cmd, args, opts)
      : { error: new Error(`Unmocked execFile: ${cmd}`), stdout: '', stderr: '' };

    queueMicrotask(() => {
      cb?.(res.error ?? null, res.stdout ?? '', res.stderr ?? '');
    });
    return {} as never;
  };

  return {
    execFile,
    spawn: spawnMock,
    default: { execFile, spawn: spawnMock },
  };
});

import {
  computeFastqMd5s,
  generateMode1ParamsJson,
  generateMode2NextflowConfig,
  generateMode2ParamsJson,
  generateSamplesheetCsv,
  mapProcessNameToStage,
  parseDurationToSeconds,
  parseExecutionTrace,
  parseMemoryToMb,
  parseSalmonMetaAndFastp,
  PipelineTelemetryRecorder,
  pipelineRunner,
  planPipelineResources,
  quotePosixShellArg,
  readMultiqcHtml,
  resolveDockerDir,
  resolveNfCoreDir,
  resolvePipelineConfig,
  resolvePipelineDir,
  resolvePipelineMainNf,
  resolvePipelineOutputArtifacts,
  runEnvironmentDoctor,
  scanAndPairFastqs,
  translateWsl2Path,
  validatePipelineRunConfig,
  validateSalmonParams,
  writeRunConfigArtifacts,
} from '../../src/main/pipeline/index';

const ORIGINAL_PLATFORM = process.platform;
const tempDirs: string[] = [];

async function makeTempDir(prefix = 'seqanalyst-p3-main-'): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function setPlatform(plat: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', {
    value: plat,
    configurable: true,
  });
}

function defaultSalmon(): SalmonParams {
  return {
    alignmentMode: 'selective',
    kmerSize: 31,
    gcBias: true,
    seqBias: true,
    libType: 'A',
    numBootstraps: 0,
    minScoreFraction: 0.65,
    ramLimitGb: null,
    decoyAware: false,
    gencodeHeaders: true,
    deterministicRad: true,
  };
}

function defaultRunConfig(outdir: string, samples: FastqPairRow[]): PipelineRunConfig {
  return {
    run_id: 'run_p3_test',
    project_name: 'Phase3Test',
    mode: 'salmonflow_dsl2',
    profile: 'docker',
    species: 'human',
    samples,
    fasta_path: null,
    gtf_path: null,
    salmon_index_dir: '/refs/salmon_idx',
    decoys_path: null,
    outdir,
    work_dir: null,
    salmon: defaultSalmon(),
    nfcore: {
      release: '3.18.0',
      aligner: 'salmon',
      pseudoAligner: 'salmon',
      skipAlignment: true,
      extraSalmonArgs: '',
    },
    cpu_budget: 8,
    ram_budget_mb: 16384,
    resume: false,
    dry_run: false,
    docker_image: 'seqanalyst-pipeline:latest',
    use_wsl2: false,
    wsl2_distro: null,
  };
}

beforeEach(() => {
  execFileHandlerRef.current = null;
  spawnMock.mockReset();
  setPlatform(ORIGINAL_PLATFORM);
});

afterEach(async () => {
  await pipelineRunner.shutdown();
  vi.restoreAllMocks();
  setPlatform(ORIGINAL_PLATFORM);
  execFileHandlerRef.current = null;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 3 Main Pipeline: FASTQ Auto-Pairer & MD5', () => {
  it('pairs _R1/_R2, _1/_2, .R1/.R2, -R1/-R2, and Illumina _L001_R1_001 across extensions', async () => {
    const dir = await makeTempDir();
    const files = [
      'Ctrl_1_R1.fastq.gz',
      'Ctrl_1_R2.fastq.gz',
      'Treat_1_1.fq.gz',
      'Treat_1_2.fq.gz',
      'DrugA_2.R1.fastq',
      'DrugA_2.R2.fastq',
      'Veh-1-R1.fq',
      'Veh-1-R2.fq',
      'DonorA_S1_L001_R1_001.fastq.gz',
      'DonorA_S1_L001_R2_001.fastq.gz',
    ];
    for (const f of files) {
      await fsp.writeFile(path.join(dir, f), `@read\nACGT\n+\nIIII\n`, 'utf8');
    }

    const res = await scanAndPairFastqs([dir]);
    expect(res.valid).toBe(true);
    expect(res.detected_read_type).toBe('PE');
    expect(res.orphans).toEqual([]);
    expect(res.rows).toHaveLength(5);

    const bySample = new Map(res.rows.map((r) => [r.sample_id, r]));
    expect(bySample.get('Ctrl_1')?.read_type).toBe('PE');
    expect(bySample.get('Ctrl_1')?.condition).toBe('Ctrl');
    expect(bySample.get('Treat_1')?.read_type).toBe('PE');
    expect(bySample.get('Treat_1')?.condition).toBe('Treat');
    expect(bySample.get('DrugA_2')?.read_type).toBe('PE');
    expect(bySample.get('Veh-1')?.read_type).toBe('PE');

    const illumina = res.rows.find((r) => r.sample_id.startsWith('DonorA_S1'));
    expect(illumina).toBeDefined();
    expect(illumina?.lane).toBe('L001');
    expect(illumina?.fastq_1).toContain('DonorA_S1_L001_R1_001.fastq.gz');
    expect(illumina?.fastq_2).toContain('DonorA_S1_L001_R2_001.fastq.gz');
  });

  it('handles SE inputs, R1-without-any-R2 SE fallback, and MIXED PE+SE datasets', async () => {
    const seDir = await makeTempDir();
    await fsp.writeFile(path.join(seDir, 'Mock_1.fastq.gz'), 'a', 'utf8');
    await fsp.writeFile(path.join(seDir, 'Mock_2_R1.fastq.gz'), 'b', 'utf8');

    const seRes = await scanAndPairFastqs([seDir]);
    expect(seRes.valid).toBe(true);
    expect(seRes.detected_read_type).toBe('SE');
    expect(seRes.rows).toHaveLength(2);
    expect(seRes.rows.every((r) => r.read_type === 'SE' && r.fastq_2 === '')).toBe(true);
    const r1FallbackRow = seRes.rows.find((r) => r.sample_id === 'Mock_2');
    expect(r1FallbackRow?.warnings.some((w) => w.includes('treated as single-end'))).toBe(true);

    const mixedDir = await makeTempDir();
    await fsp.writeFile(path.join(mixedDir, 'PairA_R1.fastq.gz'), '1', 'utf8');
    await fsp.writeFile(path.join(mixedDir, 'PairA_R2.fastq.gz'), '2', 'utf8');
    await fsp.writeFile(path.join(mixedDir, 'SingleB.fastq.gz'), '3', 'utf8');

    const mixedRes = await scanAndPairFastqs([mixedDir]);
    expect(mixedRes.valid).toBe(true);
    expect(mixedRes.detected_read_type).toBe('MIXED');
    expect(mixedRes.rows).toHaveLength(2);
    expect(
      mixedRes.warnings.some((w) => w.includes('both paired-end and single-end'))
    ).toBe(true);
  });

  it('detects orphans (excess R1 when R2 exists, orphan R2, 2 R1 + 1 R2), deduplicates paths, and handles empty/non-FASTQ inputs', async () => {
    const dir = await makeTempDir();
    const s1r1 = path.join(dir, 'S1_R1.fastq.gz');
    const s1r2 = path.join(dir, 'S1_R2.fastq.gz');
    const orphanR1 = path.join(dir, 'S2_R1.fastq.gz');
    const orphanR2 = path.join(dir, 'S3_R2.fastq.gz');
    const dupExtraR1 = path.join(dir, 'S4_L001_R1_001.fastq.gz');
    const dupExtraR1b = path.join(dir, 'S4_L001_R1_002.fastq.gz');
    const dupPairR2 = path.join(dir, 'S4_L001_R2_001.fastq.gz');
    const readmeTxt = path.join(dir, 'README.txt');

    for (const p of [s1r1, s1r2, orphanR1, orphanR2, dupExtraR1, dupExtraR1b, dupPairR2, readmeTxt]) {
      await fsp.writeFile(p, 'data', 'utf8');
    }

    // Pass explicit unrecognized file before directory + duplicate explicit FASTQ path
    const res = await scanAndPairFastqs([readmeTxt, dir, s1r1, s1r1]);
    expect(res.valid).toBe(false);
    expect(res.rows.filter((r) => r.sample_id === 'S1')).toHaveLength(1);
    expect(res.orphans).toEqual(
      expect.arrayContaining([orphanR1, orphanR2, dupExtraR1b])
    );
    expect(res.orphans).toHaveLength(3);
    expect(res.unrecognized_files).toContain(readmeTxt);

    // Same sample_id + lane with 2 balanced pairs produces 2 rows
    const multiPairDir = await makeTempDir();
    await fsp.writeFile(path.join(multiPairDir, 'Rep_L001_R1_001.fq.gz'), '1', 'utf8');
    await fsp.writeFile(path.join(multiPairDir, 'Rep_L001_R2_001.fq.gz'), '2', 'utf8');
    await fsp.writeFile(path.join(multiPairDir, 'Rep_L001_R1_002.fq.gz'), '3', 'utf8');
    await fsp.writeFile(path.join(multiPairDir, 'Rep_L001_R2_002.fq.gz'), '4', 'utf8');
    const multiPairRes = await scanAndPairFastqs([multiPairDir]);
    expect(multiPairRes.valid).toBe(true);
    expect(multiPairRes.rows).toHaveLength(2);

    // Empty dir & missing path
    const emptyDir = await makeTempDir();
    const emptyRes = await scanAndPairFastqs([emptyDir, path.join(emptyDir, 'nonexistent')]);
    expect(emptyRes.valid).toBe(false);
    expect(emptyRes.detected_read_type).toBe('EMPTY');
    expect(emptyRes.rows).toHaveLength(0);
  });

  it('computeFastqMd5s computes exact lowercase MD5 digests and reports missing paths', async () => {
    const dir = await makeTempDir();
    const p1 = path.join(dir, 'SampleA_R1.fastq.gz');
    const p2 = path.join(dir, 'SampleA_R2.fastq.gz');
    const missing = path.join(dir, 'Missing_R1.fastq.gz');
    const payload1 = Buffer.from('seqanalyst-fastq-1\n');
    const payload2 = Buffer.from('seqanalyst-fastq-2\n');
    await fsp.writeFile(p1, payload1);
    await fsp.writeFile(p2, payload2);

    const md5Res = await computeFastqMd5s([p1, p2, p1, missing]);
    expect(md5Res.checksums[path.resolve(p1)]).toBe(
      crypto.createHash('md5').update(payload1).digest('hex').toLowerCase()
    );
    expect(md5Res.checksums[path.resolve(p2)]).toBe(
      crypto.createHash('md5').update(payload2).digest('hex').toLowerCase()
    );
    expect(md5Res.missing_paths).toEqual([missing]);
    expect(typeof md5Res.computed_at_utc).toBe('string');
  });
});

describe('Phase 3 Main Pipeline: Smart Resource Planner & Validation', () => {
  it('enforces FastQC min(nFiles, cpuBudget), 250 MB/file JVM heap guard, ramLimitGb cap, fastp <= 8, salmon === cpuBudget, and overlap threshold', () => {
    const ample = planPipelineResources({
      cpuBudget: 8,
      ramBudgetMb: 16384,
      nFiles: 4,
    });
    expect(ample.fastqcThreads).toBe(4);
    expect(ample.fastqcMemoryMb).toBe(2048);
    expect(ample.fastqcMemoryMb * ample.fastqcThreads).toBeLessThanOrEqual(16384);
    expect(ample.fastpThreads).toBe(8);
    expect(ample.salmonThreads).toBe(8);
    expect(ample.overlapFastqcWithSalmon).toBe(true);

    // Tight RAM: 1000 MB across 12 files -> max 4 FastQC threads * 250 MB = 1000 MB
    const tight = planPipelineResources({
      cpuBudget: 16,
      ramBudgetMb: 1000,
      nFiles: 12,
    });
    expect(tight.fastqcThreads).toBe(4);
    expect(tight.fastqcMemoryMb).toBe(250);
    expect(tight.fastqcMemoryMb * tight.fastqcThreads).toBeLessThanOrEqual(1000);
    expect(tight.fastpThreads).toBe(8);
    expect(tight.salmonThreads).toBe(16);
    expect(tight.overlapFastqcWithSalmon).toBe(false);

    // ramLimitGb cap overrides larger ramBudgetMb
    const capped = planPipelineResources({
      cpuBudget: 8,
      ramBudgetMb: 16384,
      nFiles: 8,
      ramLimitGb: 1,
    });
    expect(capped.fastqcThreads).toBe(4);
    expect(capped.fastqcMemoryMb).toBe(256);
    expect(capped.fastqcMemoryMb * capped.fastqcThreads).toBeLessThanOrEqual(1024);
    expect(capped.overlapFastqcWithSalmon).toBe(false);

    // Overlap boundary: cpu >= 4 && effectiveRamMb >= 4096
    expect(
      planPipelineResources({ cpuBudget: 3, ramBudgetMb: 8192, nFiles: 2 }).overlapFastqcWithSalmon
    ).toBe(false);
    expect(
      planPipelineResources({ cpuBudget: 4, ramBudgetMb: 3072, nFiles: 2 }).overlapFastqcWithSalmon
    ).toBe(false);
    expect(
      planPipelineResources({ cpuBudget: 4, ramBudgetMb: 4096, nFiles: 2 }).overlapFastqcWithSalmon
    ).toBe(true);
    expect(
      planPipelineResources({ cpuBudget: 32, ramBudgetMb: 32768, nFiles: 6 }).fastpThreads
    ).toBe(8);
    expect(
      planPipelineResources({ cpuBudget: 32, ramBudgetMb: 32768, nFiles: 6 }).salmonThreads
    ).toBe(32);

    expect(() =>
      planPipelineResources({ cpuBudget: 4, ramBudgetMb: 4096, nFiles: 2, ramLimitGb: 0 })
    ).toThrow(/ramLimitGb/i);
  });

  it('validates SalmonParams and PipelineRunConfig bounds', () => {
    expect(() => validateSalmonParams(defaultSalmon())).not.toThrow();
    expect(() => validateSalmonParams({ ...defaultSalmon(), kmerSize: 30 })).toThrow(/kmerSize/i);
    expect(() => validateSalmonParams({ ...defaultSalmon(), kmerSize: 9 })).toThrow(/kmerSize/i);
    expect(() => validateSalmonParams({ ...defaultSalmon(), kmerSize: 33 })).toThrow(/kmerSize/i);
    expect(() => validateSalmonParams({ ...defaultSalmon(), ramLimitGb: 0 })).toThrow(/ramLimitGb/i);
    expect(() => validateSalmonParams({ ...defaultSalmon(), minScoreFraction: 1.5 })).toThrow(
      /minScoreFraction/i
    );
    expect(() => validateSalmonParams({ ...defaultSalmon(), minScoreFraction: -0.1 })).toThrow(
      /minScoreFraction/i
    );
    expect(() => validateSalmonParams({ ...defaultSalmon(), numBootstraps: -1 })).toThrow(
      /numBootstraps/i
    );
    expect(() => validateSalmonParams({ ...defaultSalmon(), numBootstraps: 1.5 })).toThrow(
      /numBootstraps/i
    );

    const row: FastqPairRow = {
      sample_id: 'S1',
      fastq_1: '/data/S1_R1.fq.gz',
      fastq_2: '/data/S1_R2.fq.gz',
      read_type: 'PE',
      condition: 'Ctrl',
      strandedness: 'auto',
      warnings: [],
    };
    const validCfg = defaultRunConfig('/tmp/out', [row]);
    expect(() => validatePipelineRunConfig(validCfg)).not.toThrow();
    expect(() => validatePipelineRunConfig({ ...validCfg, run_id: '  ' })).toThrow(/run_id/i);
    expect(() => validatePipelineRunConfig({ ...validCfg, outdir: '' })).toThrow(/outdir/i);
    expect(() => validatePipelineRunConfig({ ...validCfg, samples: [] })).toThrow(/sample/i);
    expect(() => validatePipelineRunConfig({ ...validCfg, cpu_budget: 0 })).toThrow(/cpu_budget/i);
    expect(() => validatePipelineRunConfig({ ...validCfg, ram_budget_mb: 128 })).toThrow(
      /ram_budget_mb/i
    );
  });
});

describe('Phase 3 Main Pipeline: Bidirectional WSL2 Path Translator', () => {
  it('translates Windows drive, spaces, WSL UNC, and POSIX paths accurately and rejects SMB UNC / relative / empty paths', () => {
    const winWithSpace = translateWsl2Path('C:\\Users\\Lab User\\reads\\S1_R1.fastq.gz', 'win_to_wsl');
    expect(winWithSpace).toMatchObject({
      valid: true,
      translatedPath: '/mnt/c/Users/Lab User/reads/S1_R1.fastq.gz',
    });

    expect(translateWsl2Path('D:/data/', 'win_to_wsl')).toMatchObject({
      valid: true,
      translatedPath: '/mnt/d/data',
    });
    expect(translateWsl2Path('E:', 'win_to_wsl')).toMatchObject({
      valid: true,
      translatedPath: '/mnt/e',
    });
    expect(translateWsl2Path('\\\\wsl.localhost\\Ubuntu\\home\\bio\\out', 'win_to_wsl')).toMatchObject({
      valid: true,
      translatedPath: '/home/bio/out',
    });
    expect(translateWsl2Path('\\\\wsl$\\Debian\\tmp\\work\\', 'win_to_wsl')).toMatchObject({
      valid: true,
      translatedPath: '/tmp/work',
    });
    expect(translateWsl2Path('/already/unix/', 'win_to_wsl')).toMatchObject({
      valid: true,
      translatedPath: '/already/unix',
    });

    expect(translateWsl2Path('\\\\fileserver\\share\\data', 'win_to_wsl').valid).toBe(false);
    expect(translateWsl2Path('//fileserver/share/data', 'win_to_wsl').valid).toBe(false);
    expect(translateWsl2Path('relative/S1.fq.gz', 'win_to_wsl').valid).toBe(false);
    expect(translateWsl2Path('   ', 'win_to_wsl').valid).toBe(false);

    expect(translateWsl2Path('/mnt/c/Users/Lab User/reads', 'wsl_to_win')).toMatchObject({
      valid: true,
      translatedPath: 'C:\\Users\\Lab User\\reads',
    });
    expect(translateWsl2Path('/mnt/d/', 'wsl_to_win')).toMatchObject({
      valid: true,
      translatedPath: 'D:\\',
    });
    expect(translateWsl2Path('C:/already/win', 'wsl_to_win')).toMatchObject({
      valid: true,
      translatedPath: 'C:\\already\\win',
    });
    expect(translateWsl2Path('/home/bio/data', 'wsl_to_win').valid).toBe(false);

    expect(quotePosixShellArg("a'b c")).toBe("'a'\\''b c'");
  });
});

describe('Phase 3 Main Pipeline: Parsers, Telemetry, MultiQC & Artifacts', () => {
  it('parses Nextflow durations, memory strings, and process-to-stage mappings', () => {
    expect(parseDurationToSeconds('1h 2m 30s')).toBe(3750);
    expect(parseDurationToSeconds('500ms')).toBe(0.5);
    expect(parseDurationToSeconds('-')).toBeNull();

    expect(parseMemoryToMb('2.5 GB')).toBe(2560);
    expect(parseMemoryToMb('512 MiB')).toBe(512);
    expect(parseMemoryToMb('1024 KB')).toBe(1);
    expect(parseMemoryToMb('0')).toBe(0);
    expect(parseMemoryToMb('-')).toBeNull();

    expect(mapProcessNameToStage('NFCORE_RNASEQ:RNASEQ:FASTQ_FASTQC_UMITOOLS_FASTP:FASTP (S1)')).toBe('fastp');
    expect(mapProcessNameToStage('SALMONFLOW:FASTQC (S1)')).toBe('fastqc');
    expect(mapProcessNameToStage('SALMON_INDEX (GRCh38)')).toBe('salmon_index');
    expect(mapProcessNameToStage('SALMON_QUANT (S1)')).toBe('salmon_quant');
    expect(mapProcessNameToStage('TXIMPORT (all)')).toBe('tximport');
    expect(mapProcessNameToStage('MULTIQC (report)')).toBe('multiqc');
  });

  it('parses execution_trace.txt, fastp + salmon meta_info.json, output artifacts, MultiQC HTML, and telemetry CSV/summary', async () => {
    const outdir = await makeTempDir();
    await fsp.mkdir(path.join(outdir, 'pipeline_info'), { recursive: true });
    await fsp.mkdir(path.join(outdir, 'fastp'), { recursive: true });
    await fsp.mkdir(path.join(outdir, 'salmon', 'Ctrl_1', 'aux_info'), { recursive: true });
    await fsp.mkdir(path.join(outdir, 'tximport'), { recursive: true });
    await fsp.mkdir(path.join(outdir, 'multiqc'), { recursive: true });

    const tracePath = path.join(outdir, 'pipeline_info', 'execution_trace.txt');
    await fsp.writeFile(
      tracePath,
      [
        'task_id\thash\tnative_id\tname\tstatus\texit\tsubmit\tduration\trealtime\t%cpu\tpeak_rss\tpeak_vmem',
        '1\taa/111\t100\tFASTP (Ctrl_1)\tCOMPLETED\t0\t2026-01-01\t1m 5s\t60s\t195.2%\t512 MB\t1.5 GB',
        '2\tbb/222\t101\tSALMON_QUANT (Ctrl_1)\tCOMPLETED\t0\t2026-01-01\t2m\t1m 50s\t720.0%\t2 GB\t3 GB',
      ].join('\n'),
      'utf8'
    );

    const traceText = await fsp.readFile(tracePath, 'utf8');
    const traceEntries = parseExecutionTrace(traceText);
    expect(traceEntries).toHaveLength(2);
    expect(traceEntries[0].duration_seconds).toBe(65);
    expect(traceEntries[0].pct_cpu).toBeCloseTo(195.2, 4);
    expect(traceEntries[0].peak_rss_mb).toBe(512);
    expect(traceEntries[1].peak_vmem_mb).toBe(3072);

    await fsp.writeFile(
      path.join(outdir, 'fastp', 'Ctrl_1.fastp.json'),
      JSON.stringify({
        summary: {
          before_filtering: { total_reads: 1000000 },
          after_filtering: { total_reads: 950000 },
        },
      }),
      'utf8'
    );
    await fsp.writeFile(
      path.join(outdir, 'salmon', 'Ctrl_1', 'quant.sf'),
      'Name\tLength\tEffectiveLength\tTPM\tNumReads\nENST1\t1000\t850\t10.0\t500\n',
      'utf8'
    );
    await fsp.writeFile(
      path.join(outdir, 'salmon', 'Ctrl_1', 'aux_info', 'meta_info.json'),
      JSON.stringify({
        num_processed: 475000,
        num_mapped: 408500,
        percent_mapped: 86.0,
        num_decoy_fragments: 1200,
        library_types: ['ISR'],
        salmon_version: '1.10.3',
        gc_bias_correct: true,
        seq_bias_correct: true,
      }),
      'utf8'
    );

    await fsp.writeFile(path.join(outdir, 'tximport', 'merged_lengthScaledTPM.csv'), 'gene_id,Ctrl_1\nG1,100\n');
    await fsp.writeFile(path.join(outdir, 'tximport', 'merged_tpm.csv'), 'gene_id,Ctrl_1\nG1,50\n');
    const multiqcPath = path.join(outdir, 'multiqc', 'multiqc_report.html');
    await fsp.writeFile(multiqcPath, '<html><body><h1>MultiQC</h1></body></html>', 'utf8');

    const samples: FastqPairRow[] = [
      {
        sample_id: 'Ctrl_1',
        fastq_1: '/data/Ctrl_1_R1.fq.gz',
        fastq_2: '/data/Ctrl_1_R2.fq.gz',
        read_type: 'PE',
        condition: 'Control',
        strandedness: 'auto',
        warnings: [],
      },
    ];
    const parsedMeta = await parseSalmonMetaAndFastp(outdir, samples);
    expect(parsedMeta.quantDirs.Ctrl_1).toContain(path.join('salmon', 'Ctrl_1'));
    expect(parsedMeta.mappingStats).toHaveLength(1);
    expect(parsedMeta.mappingStats[0]).toMatchObject({
      sample_id: 'Ctrl_1',
      condition: 'Control',
      percent_mapped: 86.0,
      percent_trimmed: 5.0,
      library_type: 'ISR',
      gc_bias: true,
      seq_bias: true,
    });

    const artifacts = await resolvePipelineOutputArtifacts(outdir);
    expect(artifacts.mergedCountsPath).toContain('merged_lengthScaledTPM.csv');
    expect(artifacts.mergedTpmPath).toContain('merged_tpm.csv');
    expect(artifacts.multiqcReportPath).toBe(multiqcPath);
    expect(artifacts.executionTracePath).toBe(tracePath);

    const mqcOk = await readMultiqcHtml(multiqcPath);
    expect(mqcOk.found).toBe(true);
    expect(mqcOk.html).toContain('<h1>MultiQC</h1>');
    expect(mqcOk.error).toBeNull();

    const mqcMissing = await readMultiqcHtml(path.join(outdir, 'missing.html'));
    expect(mqcMissing.found).toBe(false);
    expect(mqcMissing.html).toBeNull();

    const mqcEmpty = await readMultiqcHtml('   ');
    expect(mqcEmpty.found).toBe(false);
    expect(mqcEmpty.error).toContain('empty');

    const mqcDir = await readMultiqcHtml(outdir);
    expect(mqcDir.found).toBe(false);
    expect(mqcDir.error).toContain('Not a file');

    // Mode 2 (nf-core/rnaseq) star_salmon artifact & quant resolution
    const m2Outdir = await makeTempDir();
    await fsp.mkdir(path.join(m2Outdir, 'star_salmon', 'Treat_1', 'aux_info'), { recursive: true });
    await fsp.mkdir(path.join(m2Outdir, 'multiqc', 'star_salmon'), { recursive: true });
    await fsp.mkdir(path.join(m2Outdir, 'pipeline_info'), { recursive: true });
    await fsp.writeFile(
      path.join(m2Outdir, 'star_salmon', 'salmon.merged.gene_counts_length_scaled.tsv'),
      'gene_id\tgene_name\tTreat_1\nG1\tGene1\t42\n',
      'utf8'
    );
    await fsp.writeFile(
      path.join(m2Outdir, 'star_salmon', 'salmon.merged.gene_tpm.tsv'),
      'gene_id\tgene_name\tTreat_1\nG1\tGene1\t12.5\n',
      'utf8'
    );
    await fsp.writeFile(
      path.join(m2Outdir, 'multiqc', 'star_salmon', 'multiqc_report.html'),
      '<html><body>nf-core MultiQC</body></html>',
      'utf8'
    );
    await fsp.writeFile(
      path.join(m2Outdir, 'pipeline_info', 'execution_trace.txt'),
      'task_id\thash\tname\tstatus\n1\tcc/333\tNFCORE_RNASEQ:RNASEQ:MULTIQC\tCOMPLETED\n',
      'utf8'
    );
    await fsp.writeFile(
      path.join(m2Outdir, 'star_salmon', 'Treat_1', 'quant.sf'),
      'Name\tLength\tEffectiveLength\tTPM\tNumReads\nENST1\t1000\t850\t12.5\t42\n',
      'utf8'
    );
    await fsp.writeFile(
      path.join(m2Outdir, 'star_salmon', 'Treat_1', 'aux_info', 'meta_info.json'),
      JSON.stringify({
        num_processed: 1000,
        num_mapped: 820,
        percent_mapped: 82.0,
        library_types: ['ISR'],
        salmon_version: '1.10.3',
      }),
      'utf8'
    );

    const m2Artifacts = await resolvePipelineOutputArtifacts(m2Outdir);
    expect(m2Artifacts.mergedCountsPath).toBe(
      path.join(m2Outdir, 'star_salmon', 'salmon.merged.gene_counts_length_scaled.tsv')
    );
    expect(m2Artifacts.mergedTpmPath).toBe(
      path.join(m2Outdir, 'star_salmon', 'salmon.merged.gene_tpm.tsv')
    );
    expect(m2Artifacts.multiqcReportPath).toBe(
      path.join(m2Outdir, 'multiqc', 'star_salmon', 'multiqc_report.html')
    );
    expect(m2Artifacts.executionTracePath).toBe(
      path.join(m2Outdir, 'pipeline_info', 'execution_trace.txt')
    );

    const m2Samples: FastqPairRow[] = [
      {
        sample_id: 'Treat_1',
        fastq_1: '/data/Treat_1_R1.fq.gz',
        fastq_2: '/data/Treat_1_R2.fq.gz',
        read_type: 'PE',
        condition: 'Treat',
        strandedness: 'reverse',
        warnings: [],
      },
    ];
    const m2Meta = await parseSalmonMetaAndFastp(m2Outdir, m2Samples);
    expect(m2Meta.quantDirs.Treat_1).toBe(path.join(m2Outdir, 'star_salmon', 'Treat_1'));
    expect(m2Meta.mappingStats).toHaveLength(1);
    expect(m2Meta.mappingStats[0].percent_mapped).toBe(82.0);

    // Telemetry CSV & run_summary.log
    const recorder = new PipelineTelemetryRecorder('run_t1', outdir, 16384, 1);
    await recorder.init();
    recorder.updateState('salmon_quant', 'Ctrl_1', 0, [
      { sample_id: 'Ctrl_1', stage: 'salmon_quant', status: 'running', progress_pct: 50 },
    ]);
    const pt = recorder.sampleNow();
    expect(pt.stage).toBe('salmon_quant');
    expect(pt.active_sample).toBe('Ctrl_1');
    await recorder.close();

    const plan = planPipelineResources({ cpuBudget: 8, ramBudgetMb: 16384, nFiles: 2 });
    await recorder.writeRunSummaryLog(
      {
        run_id: 'run_t1',
        mode: 'salmonflow_dsl2',
        profile: 'docker',
        status: 'completed',
        outdir,
        quant_dirs: parsedMeta.quantDirs,
        stage_statuses: [],
        trace_entries: traceEntries,
        mapping_stats: parsedMeta.mappingStats,
      },
      plan
    );

    const csvText = await fsp.readFile(recorder.cpuUsageCsvPath, 'utf8');
    const csvLines = csvText.trim().split('\n');
    expect(csvLines[0]).toBe(
      'timestamp_utc,stage,active_sample,cpu_pct,ram_used_mb,ram_limit_mb,completed_samples,total_samples'
    );
    expect(csvLines.length).toBeGreaterThanOrEqual(2);
    expect(csvLines[1]).toContain('salmon_quant,Ctrl_1');

    const logText = await fsp.readFile(recorder.runSummaryLogPath, 'utf8');
    expect(logText).toContain('Run ID        : run_t1');
    expect(logText).toContain('Ctrl_1: 408500/475000 (86.0%)');
  });
});

describe('Phase 3 Main Pipeline: nf-core Generator & WSL2 Configs', () => {
  it('generates 4-column samplesheet CSV, Mode 1/2 params.json, nextflow.config, and translates Windows paths for WSL2', async () => {
    const outdir = await makeTempDir();
    const rows: FastqPairRow[] = [
      {
        sample_id: 'Ctrl, "1"',
        fastq_1: 'C:\\Lab Data\\Ctrl_R1.fastq.gz',
        fastq_2: 'C:\\Lab Data\\Ctrl_R2.fastq.gz',
        read_type: 'PE',
        condition: 'Control',
        strandedness: 'reverse',
        warnings: [],
      },
      {
        sample_id: 'Single_1',
        fastq_1: 'C:\\Lab Data\\Single_1.fastq.gz',
        fastq_2: '',
        read_type: 'SE',
        condition: 'Control',
        strandedness: 'auto',
        warnings: [],
      },
    ];

    const csv = generateSamplesheetCsv(rows, true);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('sample,fastq_1,fastq_2,strandedness');
    expect(lines[1]).toBe(
      '"Ctrl, ""1""",/mnt/c/Lab Data/Ctrl_R1.fastq.gz,/mnt/c/Lab Data/Ctrl_R2.fastq.gz,reverse'
    );
    expect(lines[2]).toBe('Single_1,/mnt/c/Lab Data/Single_1.fastq.gz,,auto');

    setPlatform('win32');
    const cfg: PipelineRunConfig = {
      ...defaultRunConfig('C:\\Runs\\out1', rows),
      mode: 'nfcore_rnaseq',
      use_wsl2: true,
      fasta_path: 'C:\\Refs\\ref.fa.gz',
      gtf_path: 'C:\\Refs\\ann.gtf.gz',
      salmon_index_dir: 'C:\\Refs\\salmon_idx',
    };
    const m2Params = generateMode2ParamsJson(cfg, 'C:\\Runs\\out1\\samplesheet.csv');
    expect(m2Params.input).toBe('/mnt/c/Runs/out1/samplesheet.csv');
    expect(m2Params.outdir).toBe('/mnt/c/Runs/out1');
    expect(m2Params.extra_salmon_args).toBe('--gcBias --seqBias');
    expect(m2Params.max_cpus).toBe(8);
    expect(m2Params.max_memory).toBe('16.GB');
    expect(m2Params.fasta).toBe('/mnt/c/Refs/ref.fa.gz');
    expect(m2Params.gtf).toBe('/mnt/c/Refs/ann.gtf.gz');

    const nfConfig = generateMode2NextflowConfig(cfg);
    expect(nfConfig).toContain("outdir     = '/mnt/c/Runs/out1'");
    expect(nfConfig).toContain('execution_trace.txt');

    // Write artifacts on real Linux host path
    setPlatform(ORIGINAL_PLATFORM);
    const plan = planPipelineResources({ cpuBudget: 8, ramBudgetMb: 16384, nFiles: 3 });
    const mode1Cfg = defaultRunConfig(outdir, rows);
    const m1Params = generateMode1ParamsJson(mode1Cfg, plan, path.join(outdir, 'samplesheet.csv'));
    expect(m1Params.mode).toBe('salmonflow_dsl2');

    const writtenMode2 = await writeRunConfigArtifacts(
      { ...mode1Cfg, mode: 'nfcore_rnaseq', outdir },
      plan
    );
    expect(fs.existsSync(writtenMode2.samplesheetPath)).toBe(true);
    expect(fs.existsSync(writtenMode2.paramsJsonPath)).toBe(true);
    expect(writtenMode2.nextflowConfigPath).toBe(path.join(outdir, 'nextflow.config'));
    expect(fs.existsSync(writtenMode2.nextflowConfigPath!)).toBe(true);
  });
});

describe('Phase 3 Main Pipeline: Environment Doctor (5 Scenarios) & Path Resolver', () => {
  it('Scenario A: Linux with Nextflow + Docker + seqanalyst-pipeline image ready', async () => {
    setPlatform('linux');
    execFileHandlerRef.current = (cmd, args) => {
      if (cmd === 'docker' && args[0] === '--version') return { stdout: 'Docker version 27.1.0, build 1' };
      if (cmd === 'docker' && args[0] === 'info') return { stdout: '27.1.0' };
      if (cmd === 'docker' && args[0] === 'image') return { stdout: '[{"Id":"sha256:abc"}]' };
      if (cmd.endsWith('nextflow')) return { stdout: 'nextflow version 24.10.2.5932' };
      if (cmd === 'java') return { stderr: 'openjdk version "17.0.12" 2024-07-16' };
      return { error: new Error(`${cmd} not installed`), stdout: '', stderr: '' };
    };

    const report = await runEnvironmentDoctor();
    expect(report.recommendedProfile).toBe('docker');
    expect(report.availableProfiles).toEqual(['docker', 'direct_docker']);
    expect(report.seqanalystImageAvailable).toBe(true);
    expect(report.directDockerAvailable).toBe(true);
    expect(report.nextflow.ready).toBe(true);
    expect(report.r_bioconductor.available).toBe(false);
  });

  it('Scenario B: No Nextflow, Docker daemon ready falls back to direct_docker', async () => {
    setPlatform('linux');
    execFileHandlerRef.current = (cmd, args) => {
      if (cmd === 'docker' && args[0] === '--version') return { stdout: 'Docker version 26.0.0' };
      if (cmd === 'docker' && args[0] === 'info') return { stdout: '26.0.0' };
      return { error: new Error('not found'), stdout: '', stderr: '' };
    };

    const report = await runEnvironmentDoctor();
    expect(report.recommendedProfile).toBe('direct_docker');
    expect(report.availableProfiles).toEqual(['direct_docker']);
    expect(report.directDockerAvailable).toBe(true);
    expect(report.warnings.some((w) => w.includes('seqanalyst-pipeline Docker container'))).toBe(true);
  });

  it('Scenario C: Docker daemon stopped while Podman & Apptainer ready', async () => {
    setPlatform('linux');
    execFileHandlerRef.current = (cmd, args) => {
      if (cmd === 'docker' && args[0] === '--version') return { stdout: 'Docker version 27.0.0' };
      if (cmd === 'docker' && args[0] === 'info') return { error: new Error('daemon down'), stderr: 'Cannot connect' };
      if (cmd === 'podman' && args[0] === '--version') return { stdout: 'podman version 4.9.3' };
      if (cmd === 'podman' && args[0] === 'info') return { stdout: 'true' };
      if (cmd === 'apptainer') return { stdout: 'apptainer version 1.3.2' };
      if (cmd.endsWith('nextflow')) return { stdout: 'version 24.04.4' };
      return { error: new Error('not found') };
    };

    const report = await runEnvironmentDoctor();
    expect(report.docker.available).toBe(true);
    expect(report.docker.ready).toBe(false);
    expect(report.podman.ready).toBe(true);
    expect(report.apptainer.ready).toBe(true);
    expect(report.recommendedProfile).toBe('podman');
    expect(report.availableProfiles).toEqual(['podman', 'apptainer']);
  });

  it('Scenario D: Windows WSL2 Ubuntu with Nextflow inside WSL2 + R Bioconductor packages', async () => {
    setPlatform('win32');
    execFileHandlerRef.current = (cmd, args) => {
      if (cmd === 'wsl.exe' && args[0] === '-l' && args[1] === '-q') {
        return { stdout: 'Ubuntu\r\nDebian\r\n' };
      }
      if (cmd === 'wsl.exe' && args[0] === '-l' && args[1] === '-v') {
        return { stdout: '  NAME      STATE           VERSION\r\n* Ubuntu    Running         2\r\n  Debian    Stopped         2\r\n' };
      }
      if (cmd === 'wsl.exe' && args[0] === '-e') {
        return { stdout: 'nextflow version 24.10.0' };
      }
      if (cmd === 'conda') return { stdout: 'conda 24.5.0' };
      if (cmd === 'Rscript' && args[0] === '--version') {
        return { stderr: 'Rscript (R) version 4.4.1 (2024-06-14)' };
      }
      if (cmd === 'Rscript' && args[0] === '-e') {
        return { stdout: '1,1,1,1,0' };
      }
      return { error: new Error('not found') };
    };

    const report = await runEnvironmentDoctor();
    expect(report.wsl2.applicable).toBe(true);
    expect(report.wsl2.available).toBe(true);
    expect(report.wsl2.defaultDistro).toBe('Ubuntu');
    expect(report.wsl2.nextflowInWsl).toBe(true);
    expect(report.wsl2.nextflowVersion).toBe('24.10.0');
    expect(report.availableProfiles).toContain('conda');
    expect(report.r_bioconductor.available).toBe(true);
    expect(report.r_bioconductor.ready).toBe(false);
    expect(report.rPackages).toEqual({
      tximport: true,
      txdbmaker: true,
      DESeq2: true,
      apeglm: true,
      fgsea: false,
    });
  });

  it('Scenario E: Nothing installed reports null recommendedProfile and warnings', async () => {
    setPlatform('linux');
    execFileHandlerRef.current = () => ({ error: new Error('ENOENT') });

    const report = await runEnvironmentDoctor();
    expect(report.recommendedProfile).toBeNull();
    expect(report.availableProfiles).toEqual([]);
    expect(report.directDockerAvailable).toBe(false);
    expect(report.warnings.length).toBeGreaterThan(0);
  });

  it('pathResolver locates real pipeline/ and docker/ assets without Electron', () => {
    const pipelineDir = resolvePipelineDir();
    const dockerDir = resolveDockerDir();
    expect(fs.existsSync(path.join(pipelineDir, 'main.nf'))).toBe(true);
    expect(fs.existsSync(resolvePipelineMainNf())).toBe(true);
    expect(fs.existsSync(resolvePipelineConfig())).toBe(true);
    expect(fs.existsSync(resolveNfCoreDir())).toBe(true);
    expect(fs.existsSync(path.join(dockerDir, 'Dockerfile'))).toBe(true);
  });
});

interface MockChildProcess extends EventEmitter {
  stdout: EventEmitter;
  stderr: EventEmitter;
  pid: number;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  kill: ReturnType<typeof vi.fn>;
}

function createMockChildProcess(pid = 424242): MockChildProcess {
  const child = new EventEmitter() as MockChildProcess;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.pid = pid;
  child.exitCode = null;
  child.signalCode = null;
  child.kill = vi.fn((sig?: NodeJS.Signals | number) => {
    const signal: NodeJS.Signals = typeof sig === 'string' ? sig : 'SIGTERM';
    queueMicrotask(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.exitCode = 143;
        child.signalCode = signal;
        child.emit('exit', 143, signal);
        child.emit('close', 143, signal);
      }
    });
    return true;
  });
  return child;
}

function makeSampleRow(
  sampleId: string,
  dir: string,
  opts: { paired?: boolean; strandedness?: FastqPairRow['strandedness'] } = {}
): FastqPairRow {
  const paired = opts.paired ?? true;
  return {
    sample_id: sampleId,
    fastq_1: path.join(dir, `${sampleId}_R1.fastq.gz`),
    fastq_2: paired ? path.join(dir, `${sampleId}_R2.fastq.gz`) : '',
    read_type: paired ? 'PE' : 'SE',
    condition: 'Ctrl',
    strandedness: opts.strandedness ?? 'auto',
    warnings: [],
  };
}

describe('Phase 3 Main Pipeline: PipelineRunner (start, resume, direct_docker, cancel)', () => {
  it('pipelineRunner.start executes Mode 1 Nextflow via spawnMock, streams logs/statuses/telemetry, and ingests output artifacts', async () => {
    const rootDir = await makeTempDir();
    const fastqDir = path.join(rootDir, 'fastq');
    const outdir = path.join(rootDir, 'outdir');
    await fsp.mkdir(fastqDir, { recursive: true });
    await fsp.mkdir(path.join(outdir, 'pipeline_info'), { recursive: true });
    await fsp.mkdir(path.join(outdir, 'fastp'), { recursive: true });
    await fsp.mkdir(path.join(outdir, 'salmon', 'Ctrl_1', 'aux_info'), { recursive: true });
    await fsp.mkdir(path.join(outdir, 'tximport'), { recursive: true });
    await fsp.mkdir(path.join(outdir, 'multiqc'), { recursive: true });

    await fsp.writeFile(
      path.join(outdir, 'pipeline_info', 'execution_trace.txt'),
      [
        'task_id\thash\tnative_id\tname\tstatus\texit\tsubmit\tduration\trealtime\t%cpu\tpeak_rss\tpeak_vmem',
        '1\taa/111\t10\tSALMONFLOW:SALMON_QUANT (Ctrl_1)\tCOMPLETED\t0\t2026-11-25\t45s\t40s\t650.0%\t1.5 GB\t2.0 GB',
      ].join('\n'),
      'utf8'
    );
    await fsp.writeFile(
      path.join(outdir, 'fastp', 'Ctrl_1.fastp.json'),
      JSON.stringify({
        summary: {
          before_filtering: { total_reads: 1000 },
          after_filtering: { total_reads: 950 },
        },
      }),
      'utf8'
    );
    await fsp.writeFile(
      path.join(outdir, 'salmon', 'Ctrl_1', 'quant.sf'),
      'Name\tLength\tEffectiveLength\tTPM\tNumReads\nENST1\t1000\t800\t12.0\t100\n',
      'utf8'
    );
    await fsp.writeFile(
      path.join(outdir, 'salmon', 'Ctrl_1', 'aux_info', 'meta_info.json'),
      JSON.stringify({
        num_processed: 475,
        num_mapped: 409,
        percent_mapped: 86.1,
        library_types: ['ISR'],
        salmon_version: '2.11.0',
        gc_bias_correct: true,
        seq_bias_correct: true,
      }),
      'utf8'
    );
    await fsp.writeFile(
      path.join(outdir, 'tximport', 'merged_lengthScaledTPM.csv'),
      'gene_id,Ctrl_1\nG1,100\n',
      'utf8'
    );
    await fsp.writeFile(
      path.join(outdir, 'tximport', 'merged_tpm.csv'),
      'gene_id,Ctrl_1\nG1,12.0\n',
      'utf8'
    );
    await fsp.writeFile(
      path.join(outdir, 'multiqc', 'multiqc_report.html'),
      '<html><body>MultiQC OK</body></html>',
      'utf8'
    );

    const sample = makeSampleRow('Ctrl_1', fastqDir);
    const config = defaultRunConfig(outdir, [sample]);

    const logs: PipelineLogEntry[] = [];
    const statuses: PipelineStatusEvent[] = [];
    const telemetry: PipelineTelemetryPoint[] = [];

    spawnMock.mockImplementation(() => {
      const child = createMockChildProcess(515001);
      queueMicrotask(() => {
        // Chunked ANSI Nextflow stdout including split line across chunks
        child.stdout.emit(
          'data',
          Buffer.from('\x1b[32m[ab/123456] process > SALMONFLOW:FASTQC (Ctrl_1) [100%] 1 of 1 ✔\x1b[0m\n[cd/7890')
        );
        child.stdout.emit(
          'data',
          Buffer.from(
            'ab] process > SALMONFLOW:FASTP (Ctrl_1) [100%] 1 of 1, cached: 1 ✔\n[ef/112233] process > SALMONFLOW:SALMON_QUANT (Ctrl_1) [100%] 1 of 1 running\n'
          )
        );
        child.stderr.emit('data', Buffer.from('WARN: minor diagnostic notice\n'));
        child.exitCode = 0;
        child.emit('exit', 0, null);
        child.emit('close', 0, null);
      });
      return child as never;
    });

    const summary = await pipelineRunner.start(config, {
      onLog: (e) => logs.push(e),
      onStatus: (s) => statuses.push(s),
      onTelemetry: (t) => telemetry.push(t),
    });

    expect(spawnMock).toHaveBeenCalledTimes(1);
    const [spawnCmd, spawnArgs, spawnOpts] = spawnMock.mock.calls[0] as [
      string,
      string[],
      Record<string, unknown>,
    ];
    expect(
      spawnCmd === 'nextflow' || spawnCmd.endsWith(path.join('.local', 'bin', 'nextflow'))
    ).toBe(true);
    expect(spawnArgs).toEqual([
      'run',
      resolvePipelineMainNf(),
      '-c',
      resolvePipelineConfig(),
      '-profile',
      'docker',
      '-params-file',
      path.join(outdir, 'params.json'),
      '-w',
      path.join(outdir, 'work'),
    ]);
    expect(spawnArgs).not.toContain('-resume');
    expect(spawnOpts).toMatchObject({ cwd: outdir, windowsHide: true });

    expect(statuses.map((s) => s.status)).toEqual(['running', 'completed']);
    expect(summary.status).toBe('completed');
    expect(summary.exit_code).toBe(0);
    expect(summary.error).toBeNull();
    expect(summary.stage_statuses).toEqual([
      {
        sample_id: 'Ctrl_1',
        stage: 'done',
        status: 'completed',
        progress_pct: 100,
        message: 'Completed',
      },
    ]);
    expect(summary.trace_entries).toHaveLength(1);
    expect(summary.mapping_stats).toHaveLength(1);
    expect(summary.mapping_stats[0].percent_mapped).toBe(86.1);
    expect(summary.merged_counts_path).toBe(
      path.join(outdir, 'tximport', 'merged_lengthScaledTPM.csv')
    );
    expect(summary.multiqc_report_path).toBe(path.join(outdir, 'multiqc', 'multiqc_report.html'));
    expect(fs.existsSync(summary.cpu_usage_csv_path!)).toBe(true);
    expect(fs.existsSync(summary.run_summary_log_path!)).toBe(true);
    expect(telemetry.length).toBeGreaterThanOrEqual(2);

    const fastqcLog = logs.find((l) => l.stage === 'fastqc');
    expect(fastqcLog?.line).not.toContain('\x1b[');
    expect(logs.some((l) => l.stage === 'fastp')).toBe(true);
    expect(logs.some((l) => l.stage === 'salmon_quant')).toBe(true);
    expect(logs.some((l) => l.stream === 'stderr' && l.line.includes('minor diagnostic notice'))).toBe(
      true
    );
  });

  it('pipelineRunner.resume forces -resume for Mode 2 nf-core/rnaseq and surfaces non-zero exit & spawn errors', async () => {
    const rootDir = await makeTempDir();
    const fastqDir = path.join(rootDir, 'fastq');
    const outdir = path.join(rootDir, 'nfcore_out');
    const customWorkDir = path.join(rootDir, 'custom_work');
    await fsp.mkdir(fastqDir, { recursive: true });

    const sample = makeSampleRow('Treat_1', fastqDir);
    const nfcoreCfg: PipelineRunConfig = {
      ...defaultRunConfig(outdir, [sample]),
      mode: 'nfcore_rnaseq',
      profile: 'podman',
      work_dir: customWorkDir,
      resume: false,
    };

    // 1. Successful Mode 2 resume
    spawnMock.mockImplementationOnce(() => {
      const child = createMockChildProcess(515002);
      queueMicrotask(() => {
        child.stdout.emit(
          'data',
          Buffer.from('[12/abcdef] process > NFCORE_RNASEQ:RNASEQ:MULTIQC (report) [100%] 1 of 1 ✔\n')
        );
        child.exitCode = 0;
        child.emit('exit', 0, null);
        child.emit('close', 0, null);
      });
      return child as never;
    });

    const okSummary = await pipelineRunner.resume(nfcoreCfg);
    const [, resumeArgs] = spawnMock.mock.calls[0] as [string, string[]];
    expect(resumeArgs).toEqual([
      'run',
      'nf-core/rnaseq',
      '-r',
      '3.18.0',
      '-profile',
      'podman',
      '-params-file',
      path.join(outdir, 'params.json'),
      '-w',
      customWorkDir,
      '-c',
      path.join(outdir, 'nextflow.config'),
      '-resume',
    ]);
    expect(okSummary.status).toBe('completed');
    expect(okSummary.launch_command).toContain('-resume');

    // 2. Non-zero exit code failure
    const failStatuses: PipelineStatusEvent[] = [];
    spawnMock.mockImplementationOnce(() => {
      const child = createMockChildProcess(515003);
      queueMicrotask(() => {
        child.stderr.emit(
          'data',
          Buffer.from('[99/deadbe] process > SALMON_QUANT (Treat_1) [  0%] 0 of 1 ✘\nERROR ~ Process terminated\n')
        );
        child.exitCode = 1;
        child.emit('exit', 1, null);
        child.emit('close', 1, null);
      });
      return child as never;
    });

    const failSummary = await pipelineRunner.start(defaultRunConfig(outdir, [sample]), {
      onStatus: (s) => failStatuses.push(s),
    });
    expect(failSummary.status).toBe('failed');
    expect(failSummary.exit_code).toBe(1);
    expect(failSummary.error).toContain('non-zero code 1');
    expect(failStatuses.at(-1)?.status).toBe('failed');

    // 3. Child spawn error event
    const errStatuses: PipelineStatusEvent[] = [];
    spawnMock.mockImplementationOnce(() => {
      const child = createMockChildProcess(515004);
      queueMicrotask(() => {
        child.emit('error', new Error('spawn nextflow ENOENT'));
      });
      return child as never;
    });

    const errSummary = await pipelineRunner.start(defaultRunConfig(outdir, [sample]), {
      onStatus: (s) => errStatuses.push(s),
    });
    expect(errSummary.status).toBe('failed');
    expect(errSummary.error).toContain('spawn nextflow ENOENT');
    expect(errStatuses.at(-1)?.status).toBe('failed');
  });

  it('pipelineRunner.start with direct_docker runs all Mode 1 container stages with exact flags and halts on container failure', async () => {
    const rootDir = await makeTempDir();
    const fastqDir = path.join(rootDir, 'fastq');
    const refDir = path.join(rootDir, 'refs');
    const outdir1 = path.join(rootDir, 'docker_full');
    await fsp.mkdir(fastqDir, { recursive: true });
    await fsp.mkdir(refDir, { recursive: true });

    const fastaPath = path.join(refDir, 'transcripts.fa.gz');
    const decoysPath = path.join(refDir, 'decoys.txt');
    const gtfPath = path.join(refDir, 'genes.gtf.gz');
    await fsp.writeFile(fastaPath, 'fa', 'utf8');
    await fsp.writeFile(decoysPath, 'chr1\n', 'utf8');
    await fsp.writeFile(gtfPath, 'gtf', 'utf8');

    const peSample = makeSampleRow('Ctrl_1', fastqDir, { paired: true, strandedness: 'reverse' });
    const fullCfg: PipelineRunConfig = {
      ...defaultRunConfig(outdir1, [peSample]),
      run_id: 'run_dd_full',
      profile: 'direct_docker',
      salmon_index_dir: null,
      fasta_path: fastaPath,
      decoys_path: decoysPath,
      gtf_path: gtfPath,
      salmon: {
        ...defaultSalmon(),
        decoyAware: true,
        ramLimitGb: 4,
      },
    };

    const dockerLogs: PipelineLogEntry[] = [];
    const dockerStatuses: PipelineStatusEvent[] = [];
    const recordedCmds: Array<{ cmd: string; args: string[] }> = [];

    spawnMock.mockImplementation((cmd: string, args: string[]) => {
      recordedCmds.push({ cmd, args });
      const child = createMockChildProcess(520000 + recordedCmds.length);
      queueMicrotask(() => {
        child.stdout.emit('data', Buffer.from(`ok step ${recordedCmds.length}\n`));
        child.exitCode = 0;
        child.emit('exit', 0, null);
        child.emit('close', 0, null);
      });
      return child as never;
    });

    const ddSummary = await pipelineRunner.start(fullCfg, {
      onLog: (l) => dockerLogs.push(l),
      onStatus: (s) => dockerStatuses.push(s),
    });

    expect(ddSummary.status).toBe('completed');
    expect(ddSummary.exit_code).toBe(0);
    expect(ddSummary.launch_command).toContain('Mode 1 Direct Container Pipeline');
    expect(dockerStatuses.map((s) => s.status)).toEqual(['running', 'completed']);
    expect(recordedCmds).toHaveLength(6);
    expect(recordedCmds.every((c) => c.cmd === 'docker')).toBe(true);

    // 1. fastqc
    expect(recordedCmds[0].args).toEqual(
      expect.arrayContaining([
        'run',
        '--rm',
        '--name',
        'seqanalyst_run_dd_full_fastqc_1',
        'seqanalyst-pipeline:latest',
        'fastqc',
        '--quiet',
        '--noextract',
        '--outdir',
        '/out',
        '/in1/Ctrl_1_R1.fastq.gz',
        '/in2/Ctrl_1_R2.fastq.gz',
      ])
    );
    // 2. fastp (PE adapter detection)
    expect(recordedCmds[1].args).toEqual(
      expect.arrayContaining([
        'seqanalyst_run_dd_full_fastp_1',
        'fastp',
        '--detect_adapter_for_pe',
        '-I',
        '/in2/Ctrl_1_R2.fastq.gz',
      ])
    );
    // 3. salmon index (decoy + ramLimit + gencode)
    expect(recordedCmds[2].args).toEqual(
      expect.arrayContaining([
        'seqanalyst_run_dd_full_salmon_index',
        'salmon',
        'index',
        '-k',
        '31',
        '--gencode',
        '-d',
        '/dec/decoys.txt',
        '--ramLimit',
        '4',
      ])
    );
    // 4. salmon quant (auto libType + reverse PE -> ISR, selective mode -> minScoreFraction)
    expect(recordedCmds[3].args).toEqual(
      expect.arrayContaining([
        'seqanalyst_run_dd_full_salmon_quant_1',
        'salmon',
        'quant',
        '-l',
        'ISR',
        '--minScoreFraction',
        '0.65',
        '--gcBias',
        '--seqBias',
        '--deterministic',
      ])
    );
    expect(recordedCmds[3].args).not.toContain('--ramLimit');
    // 5. tximport Rscript
    expect(recordedCmds[4].args).toEqual(
      expect.arrayContaining(['seqanalyst_run_dd_full_tximport', 'Rscript', '-e'])
    );
    // 6. multiqc
    expect(recordedCmds[5].args).toEqual(
      expect.arrayContaining(['seqanalyst_run_dd_full_multiqc', 'multiqc', '--force', '--outdir', '/out', '/qc'])
    );
    expect(dockerLogs.some((l) => l.stage === 'tximport')).toBe(true);
    expect(dockerLogs.some((l) => l.stage === 'multiqc')).toBe(true);

    // Second scenario: SE + prebuilt salmon_index_dir + sketch + bootstraps, failing at salmon_quant
    const outdir2 = path.join(rootDir, 'docker_se_fail');
    const seSample = makeSampleRow('Single_1', fastqDir, { paired: false, strandedness: 'forward' });
    const seCfg: PipelineRunConfig = {
      ...defaultRunConfig(outdir2, [seSample]),
      run_id: 'run_dd_fail',
      profile: 'direct_docker',
      salmon_index_dir: path.join(refDir, 'prebuilt_idx'),
      gtf_path: null,
      salmon: {
        ...defaultSalmon(),
        alignmentMode: 'sketch',
        numBootstraps: 10,
      },
    };

    const seCmds: string[][] = [];
    spawnMock.mockReset();
    spawnMock.mockImplementation((_cmd: string, args: string[]) => {
      seCmds.push(args);
      const stepNum = seCmds.length;
      const child = createMockChildProcess(521000 + stepNum);
      queueMicrotask(() => {
        const code = stepNum === 3 ? 2 : 0; // fail at salmon_quant (index skipped)
        child.exitCode = code;
        child.emit('exit', code, null);
        child.emit('close', code, null);
      });
      return child as never;
    });

    const failDdSummary = await pipelineRunner.start(seCfg);
    expect(seCmds).toHaveLength(3); // fastqc, fastp, salmon_quant (no index, no tximport, no multiqc)
    expect(seCmds[1]).not.toContain('--detect_adapter_for_pe');
    expect(seCmds[2]).toEqual(
      expect.arrayContaining(['salmon', 'quant', '-l', 'SF', '-r', '--sketch', '--numBootstraps', '10'])
    );
    expect(seCmds[2]).not.toContain('--minScoreFraction');
    expect(failDdSummary.status).toBe('failed');
    expect(failDdSummary.exit_code).toBe(2);
  });

  it('pipelineRunner.cancel handles idle state, cancels active Nextflow & direct_docker runs (with docker rm -f), and blocks concurrent runs', async () => {
    // 1. Idle cancel
    const idleCancel = await pipelineRunner.cancel();
    expect(idleCancel.cancelled).toBe(false);
    expect(idleCancel.message).toContain('No active pipeline run');

    const rootDir = await makeTempDir();
    const fastqDir = path.join(rootDir, 'fastq');
    await fsp.mkdir(fastqDir, { recursive: true });
    const sample = makeSampleRow('Ctrl_1', fastqDir);

    // Mock process.kill so killing fake negative PGID falls back deterministically to child.kill
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
    });

    // 2. Active Nextflow cancellation + concurrent run guard
    const nfOutdir = path.join(rootDir, 'cancel_nf');
    let activeNfChild: MockChildProcess | null = null;
    let nfRunningSeen: () => void = () => {};
    const nfRunningPromise = new Promise<void>((resolve) => {
      nfRunningSeen = resolve;
    });

    spawnMock.mockImplementationOnce(() => {
      activeNfChild = createMockChildProcess(530001);
      queueMicrotask(() => nfRunningSeen());
      return activeNfChild as never;
    });

    const nfStatuses: PipelineStatusEvent[] = [];
    const nfRunPromise = pipelineRunner.start(
      { ...defaultRunConfig(nfOutdir, [sample]), run_id: 'run_cancel_nf' },
      { onStatus: (s) => nfStatuses.push(s) }
    );
    await nfRunningPromise;

    await expect(
      pipelineRunner.start({ ...defaultRunConfig(nfOutdir, [sample]), run_id: 'run_dup' })
    ).rejects.toThrow(/already in progress/i);

    const nfCancelRes = await pipelineRunner.cancel();
    expect(nfCancelRes).toMatchObject({
      cancelled: true,
      run_id: 'run_cancel_nf',
    });

    const nfSummary = await nfRunPromise;
    expect(activeNfChild!.kill).toHaveBeenCalledWith('SIGTERM');
    expect(nfSummary.status).toBe('cancelled');
    expect(nfSummary.error).toContain('cancelled by user');
    expect(nfStatuses.at(-1)?.status).toBe('cancelled');

    // 3. Active direct_docker cancellation invokes docker rm -f and skips remaining steps
    const ddOutdir = path.join(rootDir, 'cancel_dd');
    const dockerRmCalls: string[][] = [];
    execFileHandlerRef.current = (cmd, args) => {
      if (cmd === 'docker' && args[0] === 'rm') {
        dockerRmCalls.push(args);
        return { stdout: args[2] ?? '' };
      }
      return { stdout: '' };
    };

    let ddSpawnedSeen: () => void = () => {};
    const ddSpawnedPromise = new Promise<void>((resolve) => {
      ddSpawnedSeen = resolve;
    });

    spawnMock.mockReset();
    spawnMock.mockImplementation(() => {
      const child = createMockChildProcess(530002);
      queueMicrotask(() => ddSpawnedSeen());
      return child as never;
    });

    const ddRunPromise = pipelineRunner.start({
      ...defaultRunConfig(ddOutdir, [sample]),
      run_id: 'run_cancel_dd',
      profile: 'direct_docker',
    });
    await ddSpawnedPromise;

    const ddCancelRes = await pipelineRunner.cancel();
    expect(ddCancelRes.cancelled).toBe(true);
    const ddSummary = await ddRunPromise;

    expect(spawnMock).toHaveBeenCalledTimes(1); // Halted after fastqc; fastp/salmon/multiqc skipped
    expect(dockerRmCalls).toContainEqual(['rm', '-f', 'seqanalyst_run_cancel_dd_fastqc_1']);
    expect(ddSummary.status).toBe('cancelled');

    // Active run cleared after completion
    const postCancel = await pipelineRunner.cancel();
    expect(postCancel.cancelled).toBe(false);
  });
});
