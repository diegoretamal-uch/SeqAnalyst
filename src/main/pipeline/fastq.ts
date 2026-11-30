import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FastqMd5Result, FastqPairRow, FastqScanResult } from '@shared/types';

const FASTQ_EXT_RE = /\.(fastq|fq)(\.gz)?$/i;
const MATE_SUFFIX_RE = /^(.*?)(?:([_.\-])R([12])|([_.\-])([12]))(?:_(\d{3}))?$/i;
const LANE_SUFFIX_RE = /^(.*?)(?:[_.\-](L\d{3}))$/i;
const REP_SUFFIX_RE = /[_\-.](?:rep|r)?\d+$/i;

const MAX_WALK_DEPTH = 4;

async function collectInputFiles(inputPaths: string[]): Promise<{
  fastqFiles: string[];
  unrecognized: string[];
  warnings: string[];
}> {
  const seen = new Set<string>();
  const fastqFiles: string[] = [];
  const unrecognized: string[] = [];
  const warnings: string[] = [];

  async function walk(target: string, depth: number, explicit: boolean): Promise<void> {
    const resolved = path.resolve(target);
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(resolved);
    } catch {
      warnings.push(`Path does not exist or cannot be read: ${target}`);
      return;
    }

    if (stat.isDirectory()) {
      if (depth > MAX_WALK_DEPTH) {
        return;
      }
      const entries = await fsp.readdir(resolved, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        await walk(path.join(resolved, entry.name), depth + 1, false);
      }
      return;
    }

    if (!stat.isFile()) return;
    if (seen.has(resolved)) return;
    seen.add(resolved);

    if (FASTQ_EXT_RE.test(resolved)) {
      fastqFiles.push(resolved);
    } else if (explicit) {
      unrecognized.push(resolved);
    }
  }

  for (const input of inputPaths) {
    if (!input || !input.trim()) continue;
    await walk(input, 0, true);
  }

  fastqFiles.sort((a, b) => a.localeCompare(b));
  unrecognized.sort((a, b) => a.localeCompare(b));

  return { fastqFiles, unrecognized, warnings };
}

function sanitizeSampleId(raw: string): string {
  const cleaned = raw.trim().replace(/[,\s]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'Sample';
}

function inferCondition(sampleId: string): string {
  const stripped = sampleId.replace(REP_SUFFIX_RE, '').trim();
  return stripped || sampleId;
}

interface ParsedFastqName {
  filePath: string;
  sampleBase: string;
  lane: string | null;
  mate: 1 | 2 | null;
}

function parseFastqFilename(filePath: string): ParsedFastqName {
  const baseName = path.basename(filePath);
  const stem = baseName.replace(FASTQ_EXT_RE, '');

  const mateMatch = MATE_SUFFIX_RE.exec(stem);
  if (mateMatch) {
    const prefix = mateMatch[1];
    const mateNum = (mateMatch[3] ?? mateMatch[5]) === '2' ? 2 : 1;
    const laneMatch = LANE_SUFFIX_RE.exec(prefix);
    if (laneMatch) {
      return {
        filePath,
        sampleBase: laneMatch[1] || prefix,
        lane: laneMatch[2].toUpperCase(),
        mate: mateNum,
      };
    }
    return {
      filePath,
      sampleBase: prefix,
      lane: null,
      mate: mateNum,
    };
  }

  const laneMatch = LANE_SUFFIX_RE.exec(stem);
  if (laneMatch) {
    return {
      filePath,
      sampleBase: laneMatch[1] || stem,
      lane: laneMatch[2].toUpperCase(),
      mate: null,
    };
  }

  return {
    filePath,
    sampleBase: stem,
    lane: null,
    mate: null,
  };
}

export async function scanAndPairFastqs(inputPaths: string[]): Promise<FastqScanResult> {
  const { fastqFiles, unrecognized, warnings } = await collectInputFiles(inputPaths);

  if (fastqFiles.length === 0) {
    return {
      rows: [],
      orphans: [],
      unrecognized_files: unrecognized,
      warnings:
        warnings.length > 0 ? warnings : ['No FASTQ (.fastq/.fq/.fastq.gz/.fq.gz) files found.'],
      detected_read_type: 'EMPTY',
      valid: false,
    };
  }

  const parsed = fastqFiles.map(parseFastqFilename);
  const hasAnyMate2 = parsed.some((p) => p.mate === 2);

  interface GroupBucket {
    sampleBase: string;
    lane: string | null;
    r1: string[];
    r2: string[];
    unmated: string[];
  }

  const groups = new Map<string, GroupBucket>();
  for (const item of parsed) {
    const key = `${item.sampleBase}::${item.lane ?? ''}`;
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = {
        sampleBase: item.sampleBase,
        lane: item.lane,
        r1: [],
        r2: [],
        unmated: [],
      };
      groups.set(key, bucket);
    }
    if (item.mate === 1) {
      bucket.r1.push(item.filePath);
    } else if (item.mate === 2) {
      bucket.r2.push(item.filePath);
    } else {
      bucket.unmated.push(item.filePath);
    }
  }

  const rows: FastqPairRow[] = [];
  const orphans: string[] = [];

  for (const bucket of groups.values()) {
    const sampleId = sanitizeSampleId(bucket.sampleBase);
    const condition = inferCondition(sampleId);

    const pairCount = Math.min(bucket.r1.length, bucket.r2.length);
    for (let i = 0; i < pairCount; i += 1) {
      const f1 = bucket.r1[i];
      const f2 = bucket.r2[i];
      const [s1, s2] = await Promise.all([fsp.stat(f1), fsp.stat(f2)]);
      rows.push({
        sample_id: sampleId,
        fastq_1: f1,
        fastq_2: f2,
        read_type: 'PE',
        lane: bucket.lane,
        condition,
        batch: null,
        sex: null,
        strandedness: 'auto',
        size_bytes_1: s1.size,
        size_bytes_2: s2.size,
        md5_1: null,
        md5_2: null,
        warnings: [],
      });
    }

    for (let i = pairCount; i < bucket.r1.length; i += 1) {
      const f1 = bucket.r1[i];
      if (hasAnyMate2) {
        orphans.push(f1);
      } else {
        const s1 = await fsp.stat(f1);
        rows.push({
          sample_id: sampleId,
          fastq_1: f1,
          fastq_2: '',
          read_type: 'SE',
          lane: bucket.lane,
          condition,
          batch: null,
          sex: null,
          strandedness: 'auto',
          size_bytes_1: s1.size,
          size_bytes_2: null,
          md5_1: null,
          md5_2: null,
          warnings: ['R1-tagged file has no R2 mate; treated as single-end.'],
        });
      }
    }

    for (let i = pairCount; i < bucket.r2.length; i += 1) {
      orphans.push(bucket.r2[i]);
    }

    for (const fSe of bucket.unmated) {
      const s1 = await fsp.stat(fSe);
      rows.push({
        sample_id: sampleId,
        fastq_1: fSe,
        fastq_2: '',
        read_type: 'SE',
        lane: bucket.lane,
        condition,
        batch: null,
        sex: null,
        strandedness: 'auto',
        size_bytes_1: s1.size,
        size_bytes_2: null,
        md5_1: null,
        md5_2: null,
        warnings: [],
      });
    }
  }

  rows.sort((a, b) => {
    const cmp = a.sample_id.localeCompare(b.sample_id);
    if (cmp !== 0) return cmp;
    return (a.lane ?? '').localeCompare(b.lane ?? '');
  });

  const peCount = rows.filter((r) => r.read_type === 'PE').length;
  const seCount = rows.filter((r) => r.read_type === 'SE').length;
  let detected_read_type: FastqScanResult['detected_read_type'] = 'EMPTY';
  if (peCount > 0 && seCount > 0) {
    detected_read_type = 'MIXED';
    warnings.push('Scan contains both paired-end and single-end FASTQ inputs.');
  } else if (peCount > 0) {
    detected_read_type = 'PE';
  } else if (seCount > 0) {
    detected_read_type = 'SE';
  }

  if (orphans.length > 0) {
    warnings.push(`${orphans.length} unpaired mate file(s) detected.`);
  }

  return {
    rows,
    orphans,
    unrecognized_files: unrecognized,
    warnings,
    detected_read_type,
    valid: rows.length > 0 && orphans.length === 0,
  };
}

function md5FileStreaming(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = fs.createReadStream(filePath, { highWaterMark: 65536 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

export async function computeFastqMd5s(filePaths: string[]): Promise<FastqMd5Result> {
  const checksums: Record<string, string> = {};
  const missing_paths: string[] = [];

  for (const rawPath of filePaths) {
    if (!rawPath || !rawPath.trim()) continue;
    try {
      const stat = await fsp.stat(rawPath);
      if (!stat.isFile()) {
        missing_paths.push(rawPath);
        continue;
      }
      checksums[rawPath] = await md5FileStreaming(rawPath);
    } catch {
      missing_paths.push(rawPath);
    }
  }

  return {
    checksums,
    missing_paths,
    computed_at_utc: new Date().toISOString(),
  };
}
