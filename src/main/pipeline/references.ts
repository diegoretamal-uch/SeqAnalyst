import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import type {
  PipelineLogEntry,
  ReferenceBundleSpec,
  ReferenceDownloadProgress,
  ReferenceDownloadRequest,
  SalmonIndexRequest,
  SalmonIndexResult,
  Tx2GeneCacheCheckRequest,
  Tx2GeneCacheStatus,
} from '@shared/types';
import { validateSalmonParams } from './resourcePlanner';

const REFERENCE_BUNDLES: ReferenceBundleSpec[] = [
  {
    id: 'gencode_human_grch38',
    name: 'GENCODE Human GRCh38 (Release 50)',
    species: 'human',
    assembly: 'GRCh38.p14',
    source: 'gencode',
    release: 'release_50',
    fasta_url:
      'https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_human/release_50/gencode.v50.transcripts.fa.gz',
    gtf_url:
      'https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_human/release_50/gencode.v50.annotation.gtf.gz',
    checksum_url:
      'https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_human/release_50/MD5SUMS',
    fasta_filename: 'gencode.v50.transcripts.fa.gz',
    gtf_filename: 'gencode.v50.annotation.gtf.gz',
    expected_fasta_md5: '4d5bd41b247480e12c0b370490f52ddd',
    expected_gtf_md5: '2d273848c6068682fabea72fae4896a9',
    gencode_headers: true,
    approx_size_mb: 165,
  },
  {
    id: 'ensembl_human_grch38',
    name: 'Ensembl Human GRCh38 (Release 116)',
    species: 'human',
    assembly: 'GRCh38',
    source: 'ensembl',
    release: 'release-116',
    fasta_url:
      'https://ftp.ensembl.org/pub/release-116/fasta/homo_sapiens/cdna/Homo_sapiens.GRCh38.cdna.all.fa.gz',
    gtf_url:
      'https://ftp.ensembl.org/pub/release-116/gtf/homo_sapiens/Homo_sapiens.GRCh38.116.gtf.gz',
    checksum_url:
      'https://ftp.ensembl.org/pub/release-116/fasta/homo_sapiens/cdna/CHECKSUMS',
    fasta_filename: 'Homo_sapiens.GRCh38.cdna.all.fa.gz',
    gtf_filename: 'Homo_sapiens.GRCh38.116.gtf.gz',
    expected_fasta_md5: null,
    expected_gtf_md5: null,
    gencode_headers: false,
    approx_size_mb: 145,
  },
  {
    id: 'gencode_mouse_grcm39',
    name: 'GENCODE Mouse GRCm39 (Release M39)',
    species: 'mouse',
    assembly: 'GRCm39',
    source: 'gencode',
    release: 'release_M39',
    fasta_url:
      'https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_mouse/release_M39/gencode.vM39.transcripts.fa.gz',
    gtf_url:
      'https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_mouse/release_M39/gencode.vM39.annotation.gtf.gz',
    checksum_url:
      'https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_mouse/release_M39/MD5SUMS',
    fasta_filename: 'gencode.vM39.transcripts.fa.gz',
    gtf_filename: 'gencode.vM39.annotation.gtf.gz',
    expected_fasta_md5: '9926a56585ecc29f63b61ad425d6db8f',
    expected_gtf_md5: '00de1ed79904a24be84704aa9d84adce',
    gencode_headers: true,
    approx_size_mb: 115,
  },
  {
    id: 'ensembl_mouse_grcm39',
    name: 'Ensembl Mouse GRCm39 (Release 116)',
    species: 'mouse',
    assembly: 'GRCm39',
    source: 'ensembl',
    release: 'release-116',
    fasta_url:
      'https://ftp.ensembl.org/pub/release-116/fasta/mus_musculus/cdna/Mus_musculus.GRCm39.cdna.all.fa.gz',
    gtf_url:
      'https://ftp.ensembl.org/pub/release-116/gtf/mus_musculus/Mus_musculus.GRCm39.116.gtf.gz',
    checksum_url:
      'https://ftp.ensembl.org/pub/release-116/fasta/mus_musculus/cdna/CHECKSUMS',
    fasta_filename: 'Mus_musculus.GRCm39.cdna.all.fa.gz',
    gtf_filename: 'Mus_musculus.GRCm39.116.gtf.gz',
    expected_fasta_md5: null,
    expected_gtf_md5: null,
    gencode_headers: false,
    approx_size_mb: 105,
  },
];

export function listReferenceBundles(): ReferenceBundleSpec[] {
  return REFERENCE_BUNDLES.map((b) => ({ ...b }));
}

/**
 * Computes POSIX/BSD 16-bit `sum -r` checksum and 1024-byte ceiling block count
 * matching Ensembl FTP `CHECKSUMS` files.
 */
export function updateBsdSumR(currentSum: number, chunk: Uint8Array): number {
  let checksum = currentSum;
  for (let i = 0; i < chunk.length; i += 1) {
    checksum = ((checksum >>> 1) + ((checksum & 1) << 15)) & 0xffff;
    checksum = (checksum + chunk[i]) & 0xffff;
  }
  return checksum;
}

export async function computeBsdSumR(
  filePath: string
): Promise<{ sum: number; blocks1k: number; bytes: number }> {
  return new Promise((resolve, reject) => {
    let checksum = 0;
    let totalBytes = 0;
    const stream = fs.createReadStream(filePath, { highWaterMark: 65536 });
    stream.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      checksum = updateBsdSumR(checksum, buf);
      totalBytes += buf.length;
    });
    stream.on('end', () => {
      resolve({
        sum: checksum,
        blocks1k: Math.ceil(totalBytes / 1024),
        bytes: totalBytes,
      });
    });
    stream.on('error', reject);
  });
}

export function parseEnsemblChecksums(
  text: string
): Record<string, { sum: number; blocks1k: number }> {
  const result: Record<string, { sum: number; blocks1k: number }> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 3) continue;
    const sum = Number(parts[0]);
    const blocks1k = Number(parts[1]);
    const filename = path.basename(parts[2]);
    if (Number.isInteger(sum) && Number.isInteger(blocks1k) && filename) {
      result[filename] = { sum, blocks1k };
    }
  }
  return result;
}

export function parseGencodeMd5Sums(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = /^([a-fA-F0-9]{32})\s+\*?(.+)$/.exec(line);
    if (m) {
      result[path.basename(m[2].trim())] = m[1].toLowerCase();
    }
  }
  return result;
}

interface DownloadedHashes {
  md5: string;
  bsdSum: number;
  blocks1k: number;
  bytes: number;
}

async function fetchTextResource(urlStr: string, redirectsLeft = 5): Promise<string> {
  if (urlStr.startsWith('file://')) {
    const localPath = fileURLToPath(urlStr);
    return fsp.readFile(localPath, 'utf8');
  }

  return new Promise((resolve, reject) => {
    const client = urlStr.startsWith('https://') ? https : http;
    const req = client.get(urlStr, { timeout: 15000 }, (res) => {
      const code = res.statusCode ?? 0;
      if (code >= 300 && code < 400 && res.headers.location && redirectsLeft > 0) {
        const nextUrl = new URL(res.headers.location, urlStr).toString();
        res.resume();
        fetchTextResource(nextUrl, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (code < 200 || code >= 300) {
        res.resume();
        reject(new Error(`HTTP ${code} fetching checksum manifest from ${urlStr}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('timeout', () => {
      req.destroy(new Error(`Timeout fetching checksum manifest from ${urlStr}`));
    });
    req.on('error', reject);
  });
}

async function downloadFileWithHashes(
  urlStr: string,
  destPath: string,
  onChunk: (bytesDownloaded: number, totalBytes: number | null) => void,
  redirectsLeft = 5
): Promise<DownloadedHashes> {
  const partPath = `${destPath}.part`;
  await fsp.mkdir(path.dirname(destPath), { recursive: true });

  const cleanupPart = async (): Promise<void> => {
    try {
      await fsp.unlink(partPath);
    } catch {
      // ignore if absent
    }
  };

  if (urlStr.startsWith('file://')) {
    const srcPath = fileURLToPath(urlStr);
    const stat = await fsp.stat(srcPath);
    const totalBytes = stat.size;
    return new Promise((resolve, reject) => {
      const md5Hash = crypto.createHash('md5');
      let bsdSum = 0;
      let bytes = 0;
      const readStream = fs.createReadStream(srcPath, { highWaterMark: 65536 });
      const writeStream = fs.createWriteStream(partPath);

      readStream.on('data', (chunk: Buffer | string) => {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        md5Hash.update(buf);
        bsdSum = updateBsdSumR(bsdSum, buf);
        bytes += buf.length;
        onChunk(bytes, totalBytes);
      });

      readStream.on('error', async (err) => {
        writeStream.destroy();
        await cleanupPart();
        reject(err);
      });

      writeStream.on('error', async (err) => {
        readStream.destroy();
        await cleanupPart();
        reject(err);
      });

      writeStream.on('finish', async () => {
        try {
          await fsp.rename(partPath, destPath);
          resolve({
            md5: md5Hash.digest('hex').toLowerCase(),
            bsdSum,
            blocks1k: Math.ceil(bytes / 1024),
            bytes,
          });
        } catch (err) {
          await cleanupPart();
          reject(err);
        }
      });

      readStream.pipe(writeStream);
    });
  }

  return new Promise((resolve, reject) => {
    const client = urlStr.startsWith('https://') ? https : http;
    const req = client.get(urlStr, { timeout: 60000 }, (res) => {
      const code = res.statusCode ?? 0;
      if (code >= 300 && code < 400 && res.headers.location && redirectsLeft > 0) {
        const nextUrl = new URL(res.headers.location, urlStr).toString();
        res.resume();
        downloadFileWithHashes(nextUrl, destPath, onChunk, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (code < 200 || code >= 300) {
        res.resume();
        reject(new Error(`HTTP ${code} downloading ${urlStr}`));
        return;
      }

      const contentLen = res.headers['content-length'];
      const totalBytes = contentLen && Number.isFinite(Number(contentLen)) ? Number(contentLen) : null;
      const md5Hash = crypto.createHash('md5');
      let bsdSum = 0;
      let bytes = 0;
      const writeStream = fs.createWriteStream(partPath);

      res.on('data', (chunk: Buffer) => {
        md5Hash.update(chunk);
        bsdSum = updateBsdSumR(bsdSum, chunk);
        bytes += chunk.length;
        onChunk(bytes, totalBytes);
      });

      res.on('error', async (err) => {
        writeStream.destroy();
        await cleanupPart();
        reject(err);
      });

      writeStream.on('error', async (err) => {
        res.destroy();
        await cleanupPart();
        reject(err);
      });

      writeStream.on('finish', async () => {
        try {
          await fsp.rename(partPath, destPath);
          resolve({
            md5: md5Hash.digest('hex').toLowerCase(),
            bsdSum,
            blocks1k: Math.ceil(bytes / 1024),
            bytes,
          });
        } catch (err) {
          await cleanupPart();
          reject(err);
        }
      });

      res.pipe(writeStream);
    });

    req.on('timeout', () => {
      req.destroy(new Error(`Download timed out for ${urlStr}`));
    });
    req.on('error', reject);
  });
}

function deriveEnsemblGtfChecksumUrl(gtfUrl: string): string {
  const idx = gtfUrl.lastIndexOf('/');
  return idx >= 0 ? `${gtfUrl.slice(0, idx)}/CHECKSUMS` : gtfUrl;
}

export async function downloadReferenceBundle(
  req: ReferenceDownloadRequest,
  onProgress: (p: ReferenceDownloadProgress) => void
): Promise<{
  fastaPath: string;
  gtfPath: string;
  checksumVerified: boolean;
  jobId: string;
}> {
  const bundle = REFERENCE_BUNDLES.find((b) => b.id === req.bundle_id);
  if (!bundle) {
    throw new Error(`Unknown reference bundle: ${req.bundle_id}`);
  }
  if (!req.dest_dir || !req.dest_dir.trim()) {
    throw new Error('Destination directory is required.');
  }

  const jobId = `ref_${crypto.randomBytes(6).toString('hex')}`;
  const destDir = path.resolve(req.dest_dir);
  await fsp.mkdir(destDir, { recursive: true });

  const fastaPath = path.join(destDir, bundle.fasta_filename);
  const gtfPath = path.join(destDir, bundle.gtf_filename);
  const cleanupBundleFiles = async (): Promise<void> => {
    await Promise.all([
      fsp.unlink(fastaPath).catch(() => undefined),
      fsp.unlink(`${fastaPath}.part`).catch(() => undefined),
      fsp.unlink(gtfPath).catch(() => undefined),
      fsp.unlink(`${gtfPath}.part`).catch(() => undefined),
    ]);
  };

  const makeThrottleEmitter = (
    stage: ReferenceDownloadProgress['stage'],
    fileName: string
  ) => {
    const startedMs = Date.now();
    let lastEmitMs = 0;
    return (bytesDownloaded: number, totalBytes: number | null, force = false): void => {
      const now = Date.now();
      if (!force && now - lastEmitMs < 150) return;
      lastEmitMs = now;
      const elapsedSec = Math.max(0.05, (now - startedMs) / 1000);
      const speedMbS = Number((bytesDownloaded / (1024 * 1024) / elapsedSec).toFixed(2));
      const percent =
        totalBytes && totalBytes > 0
          ? Math.min(100, Number(((bytesDownloaded / totalBytes) * 100).toFixed(1)))
          : 0;
      const etaSeconds =
        totalBytes && totalBytes > bytesDownloaded && speedMbS > 0
          ? Math.round((totalBytes - bytesDownloaded) / (speedMbS * 1024 * 1024))
          : null;
      onProgress({
        job_id: jobId,
        bundle_id: bundle.id,
        stage,
        file_name: fileName,
        bytes_downloaded: bytesDownloaded,
        total_bytes: totalBytes,
        percent,
        speed_mb_s: speedMbS,
        eta_seconds: etaSeconds,
        message: `Downloading ${fileName}...`,
      });
    };
  };

  try {
    const emitFasta = makeThrottleEmitter('downloading_fasta', bundle.fasta_filename);
    emitFasta(0, null, true);
    const fastaHashes = await downloadFileWithHashes(bundle.fasta_url, fastaPath, (b, t) =>
      emitFasta(b, t, false)
    );
    emitFasta(fastaHashes.bytes, fastaHashes.bytes, true);

    const emitGtf = makeThrottleEmitter('downloading_gtf', bundle.gtf_filename);
    emitGtf(0, null, true);
    const gtfHashes = await downloadFileWithHashes(bundle.gtf_url, gtfPath, (b, t) =>
      emitGtf(b, t, false)
    );
    emitGtf(gtfHashes.bytes, gtfHashes.bytes, true);

    let checksumVerified = false;
    if (req.verify_checksum) {
      onProgress({
        job_id: jobId,
        bundle_id: bundle.id,
        stage: 'verifying_checksum',
        bytes_downloaded: fastaHashes.bytes + gtfHashes.bytes,
        total_bytes: fastaHashes.bytes + gtfHashes.bytes,
        percent: 99,
        message: `Verifying ${bundle.source.toUpperCase()} checksums...`,
      });

      if (bundle.source === 'gencode') {
        let md5Map: Record<string, string> = {};
        if (!bundle.expected_fasta_md5 || !bundle.expected_gtf_md5) {
          const manifestText = await fetchTextResource(bundle.checksum_url);
          md5Map = parseGencodeMd5Sums(manifestText);
        }
        const expectedFasta = bundle.expected_fasta_md5 ?? md5Map[bundle.fasta_filename];
        const expectedGtf = bundle.expected_gtf_md5 ?? md5Map[bundle.gtf_filename];
        if (expectedFasta && fastaHashes.md5 !== expectedFasta.toLowerCase()) {
          await fsp.unlink(fastaPath).catch(() => undefined);
          throw new Error(
            `FASTA MD5 mismatch for ${bundle.fasta_filename}: expected ${expectedFasta}, got ${fastaHashes.md5}`
          );
        }
        if (expectedGtf && gtfHashes.md5 !== expectedGtf.toLowerCase()) {
          await fsp.unlink(gtfPath).catch(() => undefined);
          throw new Error(
            `GTF MD5 mismatch for ${bundle.gtf_filename}: expected ${expectedGtf}, got ${gtfHashes.md5}`
          );
        }
        checksumVerified = Boolean(expectedFasta && expectedGtf);
      } else {
        const fastaManifestText = await fetchTextResource(bundle.checksum_url);
        const fastaChecksums = parseEnsemblChecksums(fastaManifestText);
        const gtfManifestText = await fetchTextResource(
          deriveEnsemblGtfChecksumUrl(bundle.gtf_url)
        );
        const gtfChecksums = parseEnsemblChecksums(gtfManifestText);

        const expFasta = fastaChecksums[bundle.fasta_filename];
        if (expFasta) {
          if (fastaHashes.bsdSum !== expFasta.sum || fastaHashes.blocks1k !== expFasta.blocks1k) {
            await fsp.unlink(fastaPath).catch(() => undefined);
            throw new Error(
              `Ensembl FASTA CHECKSUM mismatch for ${bundle.fasta_filename}: expected "${expFasta.sum} ${expFasta.blocks1k}", got "${fastaHashes.bsdSum} ${fastaHashes.blocks1k}"`
            );
          }
        }
        const expGtf = gtfChecksums[bundle.gtf_filename];
        if (expGtf) {
          if (gtfHashes.bsdSum !== expGtf.sum || gtfHashes.blocks1k !== expGtf.blocks1k) {
            await fsp.unlink(gtfPath).catch(() => undefined);
            throw new Error(
              `Ensembl GTF CHECKSUM mismatch for ${bundle.gtf_filename}: expected "${expGtf.sum} ${expGtf.blocks1k}", got "${gtfHashes.bsdSum} ${gtfHashes.blocks1k}"`
            );
          }
        }
        checksumVerified = Boolean(expFasta && expGtf);
      }
    }

    onProgress({
      job_id: jobId,
      bundle_id: bundle.id,
      stage: 'done',
      bytes_downloaded: fastaHashes.bytes + gtfHashes.bytes,
      total_bytes: fastaHashes.bytes + gtfHashes.bytes,
      percent: 100,
      message: 'Reference FASTA and GTF downloaded and verified.',
      fasta_path: fastaPath,
      gtf_path: gtfPath,
    });

    return {
      fastaPath,
      gtfPath,
      checksumVerified,
      jobId,
    };
  } catch (err) {
    await cleanupBundleFiles();
    const msg = err instanceof Error ? err.message : String(err);
    onProgress({
      job_id: jobId,
      bundle_id: bundle.id,
      stage: 'error',
      bytes_downloaded: 0,
      total_bytes: null,
      percent: 0,
      message: msg,
      error: msg,
    });
    throw err;
  }
}

async function peekGtfGencodeHeaders(gtfPath: string): Promise<boolean> {
  const fd = await fsp.open(gtfPath, 'r');
  try {
    const buf = Buffer.alloc(65536);
    const { bytesRead } = await fd.read(buf, 0, buf.length, 0);
    let slice = buf.subarray(0, bytesRead);
    if (gtfPath.toLowerCase().endsWith('.gz')) {
      try {
        slice = zlib.gunzipSync(slice, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
      } catch {
        // Partial gz chunk may fail at tail; use raw check fallback
        const chunks: Buffer[] = [];
        await new Promise<void>((resolve) => {
          const gunzip = zlib.createGunzip();
          const rs = fs.createReadStream(gtfPath, { highWaterMark: 32768 });
          let collected = 0;
          gunzip.on('data', (c: Buffer) => {
            chunks.push(c);
            collected += c.length;
            if (collected >= 65536) {
              rs.destroy();
              gunzip.destroy();
              resolve();
            }
          });
          gunzip.on('end', () => resolve());
          gunzip.on('error', () => resolve());
          rs.on('error', () => resolve());
          rs.pipe(gunzip);
        });
        slice = Buffer.concat(chunks);
      }
    }
    const text = slice.toString('utf8');
    if (/##provider:\s*GENCODE/i.test(text) || /^#!genecode/im.test(text)) {
      return true;
    }
    return /(?:transcript_id|gene_id)\s+"[^"]*\|[^"]*"/.test(text);
  } finally {
    await fd.close();
  }
}

export async function checkTx2GeneCacheStatus(
  req: Tx2GeneCacheCheckRequest
): Promise<Tx2GeneCacheStatus> {
  const gtfPath = path.resolve(req.gtf_path);
  let st: fs.BigIntStats;
  try {
    st = await fsp.stat(gtfPath, { bigint: true });
    if (!st.isFile()) {
      throw new Error('Not a file');
    }
  } catch {
    return {
      gtf_path: gtfPath,
      gtf_exists: false,
      gtf_size_bytes: 0,
      gtf_mtime_ns: 0,
      cache_hit: false,
      cache_path: null,
      n_transcripts: null,
      n_genes: null,
      gencode_headers_detected: null,
      message: `GTF file not found: ${gtfPath}`,
    };
  }

  const sizeStr = st.size.toString();
  const mtimeNsStr = st.mtimeNs.toString();
  const cacheDir = req.cache_dir
    ? path.resolve(req.cache_dir)
    : path.join(os.tmpdir(), 'seqanalyst_tx2gene_cache');

  let cachePath: string | null = null;
  try {
    const entries = await fsp.readdir(cacheDir);
    const suffixGz = `_${sizeStr}_${mtimeNsStr}.tsv.gz`;
    const suffixTsv = `_${sizeStr}_${mtimeNsStr}.tsv`;
    const matched = entries.find(
      (name) => name.startsWith('tx2gene_') && (name.endsWith(suffixGz) || name.endsWith(suffixTsv))
    );
    if (matched) {
      cachePath = path.join(cacheDir, matched);
    }
  } catch {
    // Cache directory does not exist yet
  }

  const gencodeHeaders = await peekGtfGencodeHeaders(gtfPath).catch(() => false);

  if (!cachePath) {
    return {
      gtf_path: gtfPath,
      gtf_exists: true,
      gtf_size_bytes: Number(st.size),
      gtf_mtime_ns: Number(st.mtimeNs),
      cache_hit: false,
      cache_path: null,
      n_transcripts: null,
      n_genes: null,
      gencode_headers_detected: gencodeHeaders,
      message: 'No cached tx2gene table found for this GTF size and timestamp; it will be built automatically.',
    };
  }

  const rawBuf = await fsp.readFile(cachePath);
  const content = cachePath.endsWith('.gz')
    ? zlib.gunzipSync(rawBuf).toString('utf8')
    : rawBuf.toString('utf8');

  const transcripts = new Set<string>();
  const genes = new Set<string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('\t');
    if (parts.length < 2) continue;
    const tx = parts[0].trim();
    const gene = parts[1].trim();
    if (!tx || !gene) continue;
    if (tx.toUpperCase() === 'TXNAME' && gene.toUpperCase() === 'GENEID') continue;
    transcripts.add(tx);
    genes.add(gene);
  }

  return {
    gtf_path: gtfPath,
    gtf_exists: true,
    gtf_size_bytes: Number(st.size),
    gtf_mtime_ns: Number(st.mtimeNs),
    cache_hit: true,
    cache_path: cachePath,
    n_transcripts: transcripts.size,
    n_genes: genes.size,
    gencode_headers_detected: gencodeHeaders,
    message: `tx2gene cache hit (${transcripts.size.toLocaleString()} transcripts -> ${genes.size.toLocaleString()} genes).`,
  };
}

export async function buildSalmonIndex(
  req: SalmonIndexRequest,
  onLog?: (entry: PipelineLogEntry) => void
): Promise<SalmonIndexResult> {
  const startedMs = Date.now();
  validateSalmonParams({
    alignmentMode: 'selective',
    kmerSize: req.kmer_size,
    gcBias: true,
    seqBias: true,
    libType: 'A',
    numBootstraps: 0,
    minScoreFraction: 0.65,
    ramLimitGb: req.ram_limit_gb ?? null,
    decoyAware: Boolean(req.decoys_txt_path || req.decoy_fasta_path),
    gencodeHeaders: req.gencode_headers,
    deterministicRad: true,
  });

  const fastaPath = path.resolve(req.fasta_path);
  const outDir = path.resolve(req.output_index_dir);
  await fsp.mkdir(outDir, { recursive: true });

  const threads = Math.max(1, Math.floor(req.threads || 1));
  const useDocker = req.profile === 'docker' || req.profile === 'direct_docker';
  const dockerImage = req.docker_image || 'seqanalyst-pipeline:latest';
  const decoysPath = req.decoys_txt_path ? path.resolve(req.decoys_txt_path) : null;

  let cmd: string;
  let args: string[];

  if (useDocker) {
    const fastaDir = path.dirname(fastaPath);
    const fastaBase = path.basename(fastaPath);
    const mounts = ['-v', `${fastaDir}:/ref:ro`, '-v', `${outDir}:/out:rw`];
    if (decoysPath) {
      mounts.push('-v', `${path.dirname(decoysPath)}:/decoys:ro`);
    }
    const containerUser =
      process.platform !== 'win32' && typeof process.getuid === 'function' && typeof process.getgid === 'function'
        ? ['-u', `${process.getuid()}:${process.getgid()}`]
        : [];
    const salmonArgs = [
      'salmon',
      'index',
      '-t',
      `/ref/${fastaBase}`,
      '-i',
      '/out',
      '-k',
      String(req.kmer_size),
      '-p',
      String(threads),
    ];
    if (req.gencode_headers) salmonArgs.push('--gencode');
    if (decoysPath) salmonArgs.push('-d', `/decoys/${path.basename(decoysPath)}`);
    if (req.ram_limit_gb != null && req.ram_limit_gb > 0) {
      salmonArgs.push('--ramLimit', String(Math.max(1, Math.ceil(req.ram_limit_gb))));
    }
    cmd = 'docker';
    args = ['run', '--rm', ...containerUser, ...mounts, dockerImage, ...salmonArgs];
  } else {
    cmd = 'salmon';
    args = [
      'index',
      '-t',
      fastaPath,
      '-i',
      outDir,
      '-k',
      String(req.kmer_size),
      '-p',
      String(threads),
    ];
    if (req.gencode_headers) args.push('--gencode');
    if (decoysPath) args.push('-d', decoysPath);
    if (req.ram_limit_gb != null && req.ram_limit_gb > 0) {
      args.push('--ramLimit', String(Math.max(1, Math.ceil(req.ram_limit_gb))));
    }
  }

  const emitLog = (stream: PipelineLogEntry['stream'], line: string): void => {
    if (!onLog) return;
    onLog({
      run_id: 'salmon_index',
      timestamp_utc: new Date().toISOString(),
      stream,
      stage: 'salmon_index',
      line,
    });
  };

  const exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn(cmd, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', (chunk: Buffer) => {
      for (const l of chunk.toString('utf8').split(/\r?\n/)) {
        if (l.trim()) emitLog('stdout', l);
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      for (const l of chunk.toString('utf8').split(/\r?\n/)) {
        if (l.trim()) emitLog('stderr', l);
      }
    });
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });

  const filesPresent = await fsp.readdir(outDir).catch(() => []);
  const elapsedSeconds = Number(((Date.now() - startedMs) / 1000).toFixed(2));

  if (exitCode !== 0) {
    return {
      ok: false,
      index_dir: outDir,
      kmer_size: req.kmer_size,
      decoy_aware: Boolean(decoysPath),
      gencode_headers: req.gencode_headers,
      elapsed_seconds: elapsedSeconds,
      files_present: filesPresent,
      error: `salmon index exited with status ${exitCode}`,
    };
  }

  return {
    ok: true,
    index_dir: outDir,
    kmer_size: req.kmer_size,
    decoy_aware: Boolean(decoysPath),
    gencode_headers: req.gencode_headers,
    elapsed_seconds: elapsedSeconds,
    files_present: filesPresent,
    error: null,
  };
}

export async function verifyDockerAvailableForIndex(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 2500 }, (err) => {
      resolve(!err);
    });
  });
}
