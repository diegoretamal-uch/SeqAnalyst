import fsp from 'node:fs/promises';
import path from 'node:path';
import type {
  ExecutionTraceEntry,
  FastqPairRow,
  MultiqcReadResult,
  PipelineStageStatus,
  SalmonSampleMappingStat,
} from '@shared/types';

const MAX_MULTIQC_HTML_BYTES = 100 * 1024 * 1024; // 100 MB guard

export function parseDurationToSeconds(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text || text === '-' || text === 'null') return null;

  let totalSec = 0;
  let matched = false;
  const tokenRe = /(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text)) !== null) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'ms') totalSec += val / 1000;
    else if (unit === 's') totalSec += val;
    else if (unit === 'm') totalSec += val * 60;
    else if (unit === 'h') totalSec += val * 3600;
    else if (unit === 'd') totalSec += val * 86400;
  }

  if (matched) return Number(totalSec.toFixed(3));
  const numeric = Number(text);
  return Number.isFinite(numeric) ? numeric : null;
}

export function parseMemoryToMb(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text || text === '-' || text === '0' || text === 'null') {
    return text === '0' ? 0 : null;
  }
  const m = /^(\d+(?:\.\d+)?)\s*(B|KB|KiB|MB|MiB|GB|GiB|TB|TiB)?$/i.exec(text);
  if (!m) return null;
  const val = Number(m[1]);
  const unit = (m[2] || 'B').toUpperCase();
  if (unit === 'B') return Number((val / (1024 * 1024)).toFixed(3));
  if (unit === 'KB' || unit === 'KIB') return Number((val / 1024).toFixed(3));
  if (unit === 'MB' || unit === 'MIB') return Number(val.toFixed(3));
  if (unit === 'GB' || unit === 'GIB') return Number((val * 1024).toFixed(3));
  if (unit === 'TB' || unit === 'TIB') return Number((val * 1024 * 1024).toFixed(3));
  return null;
}

export function mapProcessNameToStage(processName: string): PipelineStageStatus['stage'] {
  const withoutSample = processName.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const leaf = (withoutSample.split(':').pop() ?? withoutSample).toUpperCase();

  // Check leaf process name first so nf-core subworkflow prefixes (e.g. FASTQ_FASTQC_UMITOOLS_FASTP:FASTP)
  // never shadow the actual leaf tool.
  if (
    leaf.includes('TX2GENE') ||
    leaf.includes('TXIMETA') ||
    leaf.includes('TXIMPORT') ||
    leaf.includes('SALMON_SE_')
  ) {
    return 'tximport';
  }
  if (leaf.includes('FASTP') || leaf.includes('TRIMGALORE') || leaf.includes('CUTADAPT')) {
    return 'fastp';
  }
  if (leaf.includes('FASTQC')) return 'fastqc';
  if (leaf.includes('SALMON_INDEX') || leaf.includes('STAR_GENOMEGENERATE')) {
    return 'salmon_index';
  }
  if (leaf.includes('SALMON_QUANT') || leaf.includes('STAR_ALIGN') || leaf.includes('QUANTIFY_')) {
    return 'salmon_quant';
  }
  if (leaf.includes('MULTIQC')) return 'multiqc';

  // Full-string fallback for non-standard wrapper process names
  const upper = withoutSample.toUpperCase();
  if (
    upper.includes('TXIMPORT') ||
    upper.includes('TXIMETA') ||
    upper.includes('SALMON_TX2GENE') ||
    upper.includes('SALMON_SE_')
  ) {
    return 'tximport';
  }
  if (upper.includes('FASTP') || upper.includes('TRIMGALORE') || upper.includes('CUTADAPT')) {
    return 'fastp';
  }
  if (upper.includes('FASTQC')) return 'fastqc';
  if (upper.includes('SALMON_INDEX') || upper.includes('STAR_GENOMEGENERATE')) {
    return 'salmon_index';
  }
  if (upper.includes('SALMON_QUANT') || upper.includes('QUANTIFY_') || upper.includes('STAR_ALIGN')) {
    return 'salmon_quant';
  }
  if (upper.includes('MULTIQC')) return 'multiqc';
  return 'queued';
}

export function parseExecutionTrace(traceText: string): ExecutionTraceEntry[] {
  const lines = traceText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const header = lines[0].split('\t').map((h) => h.trim().toLowerCase());
  const colIdx = (name: string): number => header.indexOf(name);

  const iTaskId = colIdx('task_id');
  const iHash = colIdx('hash');
  const iNative = colIdx('native_id');
  const iName = colIdx('name');
  const iStatus = colIdx('status');
  const iExit = colIdx('exit');
  const iSubmit = colIdx('submit');
  const iDuration = colIdx('duration');
  const iRealtime = colIdx('realtime');
  const iPctCpu = colIdx('%cpu');
  const iPeakRss = colIdx('peak_rss');
  const iPeakVmem = colIdx('peak_vmem');

  const get = (cols: string[], idx: number): string | null => {
    if (idx < 0 || idx >= cols.length) return null;
    const v = cols[idx].trim();
    return v && v !== '-' ? v : null;
  };

  const rows: ExecutionTraceEntry[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split('\t');
    const name = get(cols, iName) ?? '';
    const status = get(cols, iStatus) ?? '';
    if (!name && !status) continue;

    const duration = get(cols, iDuration);
    const realtime = get(cols, iRealtime);
    const peakRss = get(cols, iPeakRss);
    const peakVmem = get(cols, iPeakVmem);
    const pctCpuRaw = get(cols, iPctCpu);
    const pctCpuNum = pctCpuRaw ? Number(pctCpuRaw.replace('%', '')) : NaN;

    rows.push({
      task_id: get(cols, iTaskId) ?? String(i),
      hash: get(cols, iHash) ?? '',
      native_id: get(cols, iNative),
      name,
      status,
      exit: get(cols, iExit),
      submit: get(cols, iSubmit),
      duration,
      realtime,
      duration_seconds: parseDurationToSeconds(duration),
      realtime_seconds: parseDurationToSeconds(realtime),
      pct_cpu: Number.isFinite(pctCpuNum) ? pctCpuNum : null,
      peak_rss: peakRss,
      peak_rss_mb: parseMemoryToMb(peakRss),
      peak_vmem: peakVmem,
      peak_vmem_mb: parseMemoryToMb(peakVmem),
    });
  }

  return rows;
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    const st = await fsp.stat(targetPath);
    return st.isFile() || st.isDirectory();
  } catch {
    return false;
  }
}

export async function resolvePipelineOutputArtifacts(outdir: string): Promise<{
  mergedCountsPath: string | null;
  mergedTpmPath: string | null;
  multiqcReportPath: string | null;
  executionTracePath: string | null;
}> {
  const countsCandidates = [
    path.join(outdir, 'tximport', 'merged_lengthScaledTPM.csv'),
    path.join(outdir, 'tximport', 'merged_counts.csv'),
    path.join(outdir, 'star_salmon', 'salmon.merged.gene_counts_length_scaled.tsv'),
    path.join(outdir, 'star_salmon', 'salmon.merged.gene_counts.tsv'),
    path.join(outdir, 'salmon', 'salmon.merged.gene_counts_length_scaled.tsv'),
    path.join(outdir, 'salmon', 'salmon.merged.gene_counts.tsv'),
  ];
  const tpmCandidates = [
    path.join(outdir, 'tximport', 'merged_tpm.csv'),
    path.join(outdir, 'star_salmon', 'salmon.merged.gene_tpm.tsv'),
    path.join(outdir, 'salmon', 'salmon.merged.gene_tpm.tsv'),
  ];
  const multiqcCandidates = [
    path.join(outdir, 'multiqc', 'multiqc_report.html'),
    path.join(outdir, 'multiqc', 'star_salmon', 'multiqc_report.html'),
    path.join(outdir, 'multiqc', 'salmon', 'multiqc_report.html'),
  ];
  const tracePath = path.join(outdir, 'pipeline_info', 'execution_trace.txt');

  const pickFirst = async (list: string[]): Promise<string | null> => {
    for (const p of list) {
      if (await fileExists(p)) return p;
    }
    return null;
  };

  const [mergedCountsPath, mergedTpmPath, multiqcReportPath, traceOk] = await Promise.all([
    pickFirst(countsCandidates),
    pickFirst(tpmCandidates),
    pickFirst(multiqcCandidates),
    fileExists(tracePath),
  ]);

  return {
    mergedCountsPath,
    mergedTpmPath,
    multiqcReportPath,
    executionTracePath: traceOk ? tracePath : null,
  };
}

export async function parseSalmonMetaAndFastp(
  outdir: string,
  samples: FastqPairRow[]
): Promise<{
  mappingStats: SalmonSampleMappingStat[];
  quantDirs: Record<string, string>;
}> {
  const uniqueSamples = new Map<string, string | null>();
  for (const row of samples) {
    if (!uniqueSamples.has(row.sample_id)) {
      uniqueSamples.set(row.sample_id, row.condition ?? null);
    }
  }

  // Gather fastp summary stats per sample (sort longest sample ID first to avoid prefix collisions)
  const sortedSampleIds = Array.from(uniqueSamples.keys()).sort((a, b) => b.length - a.length);
  const fastpTotals = new Map<string, { raw: number; trimmed: number }>();
  const fastpDir = path.join(outdir, 'fastp');
  try {
    const entries = await fsp.readdir(fastpDir);
    for (const entry of entries) {
      if (!entry.endsWith('.fastp.json')) continue;
      const sampleMatch = sortedSampleIds.find(
        (sid) => entry.startsWith(`${sid}_`) || entry.startsWith(`${sid}.`)
      );
      if (!sampleMatch) continue;
      try {
        const rawJson = JSON.parse(
          await fsp.readFile(path.join(fastpDir, entry), 'utf8')
        ) as {
          summary?: {
            before_filtering?: { total_reads?: number };
            after_filtering?: { total_reads?: number };
          };
        };
        const before = Number(rawJson.summary?.before_filtering?.total_reads ?? 0);
        const after = Number(rawJson.summary?.after_filtering?.total_reads ?? 0);
        const prev = fastpTotals.get(sampleMatch) ?? { raw: 0, trimmed: 0 };
        fastpTotals.set(sampleMatch, { raw: prev.raw + before, trimmed: prev.trimmed + after });
      } catch {
        // Ignore malformed fastp json
      }
    }
  } catch {
    // fastp dir absent
  }

  const quantDirs: Record<string, string> = {};
  const mappingStats: SalmonSampleMappingStat[] = [];
  const baseCandidates = [path.join(outdir, 'salmon'), path.join(outdir, 'star_salmon')];

  for (const [sampleId, condition] of uniqueSamples.entries()) {
    let resolvedDir: string | null = null;
    for (const base of baseCandidates) {
      const candidate = path.join(base, sampleId);
      if (await fileExists(path.join(candidate, 'quant.sf'))) {
        resolvedDir = candidate;
        break;
      }
    }

    if (!resolvedDir) continue;
    quantDirs[sampleId] = resolvedDir;

    const metaPath = path.join(resolvedDir, 'aux_info', 'meta_info.json');
    try {
      const meta = JSON.parse(await fsp.readFile(metaPath, 'utf8')) as {
        num_processed?: number;
        num_mapped?: number;
        percent_mapped?: number;
        num_decoy_fragments?: number;
        library_types?: string[];
        salmon_version?: string;
        gc_bias_correct?: boolean;
        seq_bias_correct?: boolean;
      };
      const fp = fastpTotals.get(sampleId);
      const pctTrimmed =
        fp && fp.raw > 0
          ? Number((((fp.raw - fp.trimmed) / fp.raw) * 100).toFixed(2))
          : null;
      mappingStats.push({
        sample_id: sampleId,
        condition,
        num_processed: Number(meta.num_processed ?? 0),
        num_mapped: Number(meta.num_mapped ?? 0),
        percent_mapped: Number(meta.percent_mapped ?? 0),
        num_decoy_fragments:
          meta.num_decoy_fragments != null ? Number(meta.num_decoy_fragments) : null,
        percent_trimmed: pctTrimmed,
        raw_reads: fp ? fp.raw : null,
        trimmed_reads: fp ? fp.trimmed : null,
        library_type: meta.library_types?.[0] ?? null,
        salmon_version: meta.salmon_version ?? null,
        gc_bias: meta.gc_bias_correct ?? null,
        seq_bias: meta.seq_bias_correct ?? null,
      });
    } catch {
      // meta_info.json optional if quant.sf exists
    }
  }

  return { mappingStats, quantDirs };
}

export async function readMultiqcHtml(reportPath: string): Promise<MultiqcReadResult> {
  if (!reportPath || !reportPath.trim()) {
    return {
      found: false,
      path: reportPath,
      html: null,
      size_bytes: null,
      error: 'Report path is empty.',
    };
  }

  const resolved = path.resolve(reportPath);
  try {
    const stat = await fsp.stat(resolved);
    if (!stat.isFile()) {
      return {
        found: false,
        path: resolved,
        html: null,
        size_bytes: null,
        error: `Not a file: ${resolved}`,
      };
    }
    if (stat.size > MAX_MULTIQC_HTML_BYTES) {
      return {
        found: true,
        path: resolved,
        html: null,
        size_bytes: stat.size,
        error: `MultiQC report exceeds 100 MB safety limit (${stat.size} bytes). Open externally instead.`,
      };
    }
    const html = await fsp.readFile(resolved, 'utf8');
    return {
      found: true,
      path: resolved,
      html,
      size_bytes: stat.size,
      error: null,
    };
  } catch (err) {
    return {
      found: false,
      path: resolved,
      html: null,
      size_bytes: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
