// @vitest-environment node
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PipelineLogEntry, ReferenceDownloadProgress } from '@shared/types';

interface SpawnPlan {
  exitCode: number;
  stdoutChunks?: string[];
  stderrChunks?: string[];
  emitError?: Error;
  createOutputFiles?: string[];
}

const { spawnPlanRef, spawnCalls } = vi.hoisted(() => ({
  spawnPlanRef: {
    current: { exitCode: 0 } as SpawnPlan,
  },
  spawnCalls: [] as Array<{ cmd: string; args: string[] }>,
}));

vi.mock('node:child_process', () => {
  const spawn = (cmd: string, args: string[] = []) => {
    spawnCalls.push({ cmd, args });
    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      stderr: EventEmitter;
    };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();

    const plan = spawnPlanRef.current;
    queueMicrotask(async () => {
      if (plan.emitError) {
        child.emit('error', plan.emitError);
        return;
      }
      for (const chunk of plan.stdoutChunks ?? []) {
        child.stdout.emit('data', Buffer.from(chunk, 'utf8'));
      }
      for (const chunk of plan.stderrChunks ?? []) {
        child.stderr.emit('data', Buffer.from(chunk, 'utf8'));
      }
      if (plan.createOutputFiles && plan.exitCode === 0) {
        const idxFlagPos = args.indexOf('-i');
        const outTarget = idxFlagPos >= 0 ? args[idxFlagPos + 1] : null;
        // If docker mode mounts host outDir to /out, caller handles or test pre-creates;
        // for native mode outTarget is the real host directory.
        if (outTarget && outTarget !== '/out') {
          for (const rel of plan.createOutputFiles) {
            await fsp.writeFile(path.join(outTarget, rel), 'mock-index', 'utf8');
          }
        }
      }
      child.emit('close', plan.exitCode);
    });

    return child as never;
  };

  const execFile = (
    _cmd: string,
    _args: string[],
    _opts: unknown,
    cb?: (err: Error | null, stdout: string, stderr: string) => void
  ) => {
    const callback = typeof _opts === 'function' ? (_opts as typeof cb) : cb;
    queueMicrotask(() => callback?.(null, '27.1.0\n', ''));
    return {} as never;
  };

  return {
    spawn,
    execFile,
    default: { spawn, execFile },
  };
});

import {
  buildSalmonIndex,
  checkTx2GeneCacheStatus,
  computeBsdSumR,
  downloadReferenceBundle,
  listReferenceBundles,
  parseEnsemblChecksums,
  parseGencodeMd5Sums,
  updateBsdSumR,
} from '../../src/main/pipeline/index';

interface RouteResponse {
  status: number;
  headers?: Record<string, string>;
  body?: Buffer | string;
}

type RouteHandler = (pathname: string) => RouteResponse;

let server: http.Server;
let serverPort = 0;
let activeRouteHandler: RouteHandler = () => ({ status: 404, body: 'Not Found' });
const tempDirs: string[] = [];

async function makeTempDir(prefix = 'seqanalyst-p3-ref-'): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function formatBsdChecksumLine(filename: string, payload: Buffer): string {
  const sum = updateBsdSumR(0, payload);
  const blocks1k = Math.ceil(payload.length / 1024);
  return `${String(sum).padStart(5, '0')} ${String(blocks1k).padStart(5, ' ')} ${filename}`;
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
    const result = activeRouteHandler(parsed.pathname);
    const bodyBuf =
      result.body === undefined
        ? Buffer.alloc(0)
        : Buffer.isBuffer(result.body)
          ? result.body
          : Buffer.from(result.body, 'utf8');

    const headers: Record<string, string> = {
      ...(result.headers ?? {}),
    };
    if (result.status >= 200 && result.status < 300 && !headers['Content-Length']) {
      headers['Content-Length'] = String(bodyBuf.length);
    }
    res.writeHead(result.status, headers);
    res.end(bodyBuf);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        serverPort = addr.port;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

beforeEach(() => {
  spawnCalls.length = 0;
  spawnPlanRef.current = { exitCode: 0 };
  activeRouteHandler = () => ({ status: 404, body: 'Not Found' });

  vi.spyOn(https, 'get').mockImplementation(((
    urlOrOpts: string | URL | https.RequestOptions,
    optsOrCb?: https.RequestOptions | ((res: http.IncomingMessage) => void),
    maybeCb?: (res: http.IncomingMessage) => void
  ) => {
    const urlStr = typeof urlOrOpts === 'string' ? urlOrOpts : urlOrOpts.toString();
    const parsed = new URL(urlStr);
    const localUrl = `http://127.0.0.1:${serverPort}${parsed.pathname}${parsed.search}`;
    if (typeof optsOrCb === 'function') {
      return http.get(localUrl, optsOrCb);
    }
    return http.get(localUrl, optsOrCb ?? {}, maybeCb);
  }) as typeof https.get);
});

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 3 Reference Manager: Bundles & Checksum Helpers', () => {
  it('listReferenceBundles returns 4 official Human/Mouse GENCODE/Ensembl bundles as defensive copies', () => {
    const bundles = listReferenceBundles();
    expect(bundles).toHaveLength(4);
    expect(bundles.map((b) => b.id)).toEqual([
      'gencode_human_grch38',
      'ensembl_human_grch38',
      'gencode_mouse_grcm39',
      'ensembl_mouse_grcm39',
    ]);

    const gencodeHuman = bundles.find((b) => b.id === 'gencode_human_grch38')!;
    expect(gencodeHuman.species).toBe('human');
    expect(gencodeHuman.source).toBe('gencode');
    expect(gencodeHuman.gencode_headers).toBe(true);
    expect(gencodeHuman.expected_fasta_md5).toMatch(/^[a-f0-9]{32}$/);
    expect(gencodeHuman.expected_gtf_md5).toMatch(/^[a-f0-9]{32}$/);

    const ensemblMouse = bundles.find((b) => b.id === 'ensembl_mouse_grcm39')!;
    expect(ensemblMouse.species).toBe('mouse');
    expect(ensemblMouse.source).toBe('ensembl');
    expect(ensemblMouse.gencode_headers).toBe(false);
    expect(ensemblMouse.expected_fasta_md5).toBeNull();
    expect(ensemblMouse.expected_gtf_md5).toBeNull();

    // Mutating returned copy must not affect internal catalog
    bundles[0].name = 'MUTATED';
    expect(listReferenceBundles()[0].name).not.toBe('MUTATED');
  });

  it('computes BSD sum -r matching GNU sum -r oracle and parses CHECKSUMS / MD5SUMS manifests', async () => {
    // Verified against GNU coreutils `sum -r`:
    // printf 'hello seqanalyst\n' | sum -r -> 62446     1
    const smallBuf = Buffer.from('hello seqanalyst\n', 'utf8');
    expect(updateBsdSumR(0, smallBuf)).toBe(62446);

    // Multi-block streaming consistency: b'ABCD'*300 (1200 bytes) -> 62459     2
    const multiBuf = Buffer.concat(Array.from({ length: 300 }, () => Buffer.from('ABCD', 'utf8')));
    const splitSum = updateBsdSumR(updateBsdSumR(0, multiBuf.subarray(0, 500)), multiBuf.subarray(500));
    expect(splitSum).toBe(62459);

    const dir = await makeTempDir();
    const binPath = path.join(dir, 'sample.bin');
    await fsp.writeFile(binPath, multiBuf);
    const fileSum = await computeBsdSumR(binPath);
    expect(fileSum).toEqual({
      sum: 62459,
      blocks1k: 2,
      bytes: 1200,
    });

    await expect(computeBsdSumR(path.join(dir, 'missing.bin'))).rejects.toThrow();

    const ensemblText = [
      '',
      '62446     1 ./Homo_sapiens.GRCh38.cdna.all.fa.gz',
      '62459   2   Homo_sapiens.GRCh38.116.gtf.gz',
      'malformed line',
    ].join('\n');
    expect(parseEnsemblChecksums(ensemblText)).toEqual({
      'Homo_sapiens.GRCh38.cdna.all.fa.gz': { sum: 62446, blocks1k: 1 },
      'Homo_sapiens.GRCh38.116.gtf.gz': { sum: 62459, blocks1k: 2 },
    });

    const md5Text = [
      '4D5BD41B247480E12C0B370490F52DDD  gencode.v50.transcripts.fa.gz',
      '2d273848c6068682fabea72fae4896a9 *subdir/gencode.v50.annotation.gtf.gz',
      'not-an-md5-line',
    ].join('\n');
    expect(parseGencodeMd5Sums(md5Text)).toEqual({
      'gencode.v50.transcripts.fa.gz': '4d5bd41b247480e12c0b370490f52ddd',
      'gencode.v50.annotation.gtf.gz': '2d273848c6068682fabea72fae4896a9',
    });
  });
});

describe('Phase 3 Reference Manager: downloadReferenceBundle (Local Ephemeral HTTP)', () => {
  it('downloads Ensembl Human bundle with verify_checksum=true, emits progress stages, and leaves no .part files', async () => {
    const destDir = await makeTempDir();
    const fastaBytes = zlib.gzipSync(Buffer.from('>ENST00000456328\nACGTACGTACGT\n', 'utf8'));
    const gtfBytes = zlib.gzipSync(
      Buffer.from('1\tensembl\texon\t1\t100\t.\t+\t.\tgene_id "ENSG1"; transcript_id "ENST1";\n', 'utf8')
    );

    activeRouteHandler = (pathname) => {
      if (pathname === '/pub/release-116/fasta/homo_sapiens/cdna/Homo_sapiens.GRCh38.cdna.all.fa.gz') {
        return { status: 200, body: fastaBytes };
      }
      if (pathname === '/pub/release-116/gtf/homo_sapiens/Homo_sapiens.GRCh38.116.gtf.gz') {
        return { status: 200, body: gtfBytes };
      }
      if (pathname === '/pub/release-116/fasta/homo_sapiens/cdna/CHECKSUMS') {
        return {
          status: 200,
          body: `${formatBsdChecksumLine('Homo_sapiens.GRCh38.cdna.all.fa.gz', fastaBytes)}\n`,
        };
      }
      if (pathname === '/pub/release-116/gtf/homo_sapiens/CHECKSUMS') {
        return {
          status: 200,
          body: `${formatBsdChecksumLine('Homo_sapiens.GRCh38.116.gtf.gz', gtfBytes)}\n`,
        };
      }
      return { status: 404, body: 'Not found' };
    };

    const events: ReferenceDownloadProgress[] = [];
    const res = await downloadReferenceBundle(
      {
        bundle_id: 'ensembl_human_grch38',
        dest_dir: destDir,
        verify_checksum: true,
      },
      (p) => events.push(p)
    );

    expect(res.checksumVerified).toBe(true);
    expect(res.fastaPath).toBe(path.join(destDir, 'Homo_sapiens.GRCh38.cdna.all.fa.gz'));
    expect(res.gtfPath).toBe(path.join(destDir, 'Homo_sapiens.GRCh38.116.gtf.gz'));
    expect(await fsp.readFile(res.fastaPath)).toEqual(fastaBytes);
    expect(await fsp.readFile(res.gtfPath)).toEqual(gtfBytes);

    const filesInDest = await fsp.readdir(destDir);
    expect(filesInDest.some((f) => f.endsWith('.part'))).toBe(false);

    const stages = events.map((e) => e.stage);
    expect(stages).toContain('downloading_fasta');
    expect(stages).toContain('downloading_gtf');
    expect(stages).toContain('verifying_checksum');
    expect(stages[stages.length - 1]).toBe('done');
    expect(events[events.length - 1].percent).toBe(100);
  });

  it('follows HTTP 302 redirects during download and verifies Ensembl Mouse checksums', async () => {
    const destDir = await makeTempDir();
    const fastaBytes = Buffer.from('>ENSMUST0001\nGGGGTTTTAAAA\n', 'utf8');
    const gtfBytes = Buffer.from('1\tensembl\texon\t1\t50\t.\t+\t.\tgene_id "ENSMUSG1";\n', 'utf8');

    activeRouteHandler = (pathname) => {
      if (pathname === '/pub/release-116/fasta/mus_musculus/cdna/Mus_musculus.GRCm39.cdna.all.fa.gz') {
        return {
          status: 302,
          headers: { Location: '/mirror/mouse_cdna.fa.gz' },
        };
      }
      if (pathname === '/mirror/mouse_cdna.fa.gz') {
        return { status: 200, body: fastaBytes };
      }
      if (pathname === '/pub/release-116/gtf/mus_musculus/Mus_musculus.GRCm39.116.gtf.gz') {
        return { status: 200, body: gtfBytes };
      }
      if (pathname === '/pub/release-116/fasta/mus_musculus/cdna/CHECKSUMS') {
        return {
          status: 200,
          body: `${formatBsdChecksumLine('Mus_musculus.GRCm39.cdna.all.fa.gz', fastaBytes)}\n`,
        };
      }
      if (pathname === '/pub/release-116/gtf/mus_musculus/CHECKSUMS') {
        return {
          status: 200,
          body: `${formatBsdChecksumLine('Mus_musculus.GRCm39.116.gtf.gz', gtfBytes)}\n`,
        };
      }
      return { status: 404, body: 'Not found' };
    };

    const events: ReferenceDownloadProgress[] = [];
    const res = await downloadReferenceBundle(
      {
        bundle_id: 'ensembl_mouse_grcm39',
        dest_dir: destDir,
        verify_checksum: true,
      },
      (p) => events.push(p)
    );

    expect(res.checksumVerified).toBe(true);
    expect(await fsp.readFile(res.fastaPath)).toEqual(fastaBytes);
    expect(events.at(-1)?.stage).toBe('done');
  });

  it('rejects Ensembl CHECKSUM mismatch and cleans up downloaded and .part files', async () => {
    const destDir = await makeTempDir();
    const fastaBytes = Buffer.from('>ENST1\nACGT\n', 'utf8');
    const gtfBytes = Buffer.from('1\tensembl\texon\t1\t10\t.\t+\t.\tgene_id "G1";\n', 'utf8');

    activeRouteHandler = (pathname) => {
      if (pathname === '/pub/release-116/fasta/homo_sapiens/cdna/Homo_sapiens.GRCh38.cdna.all.fa.gz') {
        return { status: 200, body: fastaBytes };
      }
      if (pathname === '/pub/release-116/gtf/homo_sapiens/Homo_sapiens.GRCh38.116.gtf.gz') {
        return { status: 200, body: gtfBytes };
      }
      if (pathname === '/pub/release-116/fasta/homo_sapiens/cdna/CHECKSUMS') {
        // Deliberately wrong BSD checksum
        return {
          status: 200,
          body: '00001     1 Homo_sapiens.GRCh38.cdna.all.fa.gz\n',
        };
      }
      if (pathname === '/pub/release-116/gtf/homo_sapiens/CHECKSUMS') {
        return {
          status: 200,
          body: `${formatBsdChecksumLine('Homo_sapiens.GRCh38.116.gtf.gz', gtfBytes)}\n`,
        };
      }
      return { status: 404 };
    };

    const events: ReferenceDownloadProgress[] = [];
    await expect(
      downloadReferenceBundle(
        {
          bundle_id: 'ensembl_human_grch38',
          dest_dir: destDir,
          verify_checksum: true,
        },
        (p) => events.push(p)
      )
    ).rejects.toThrow(/Ensembl FASTA CHECKSUM mismatch/i);

    expect(events.at(-1)?.stage).toBe('error');
    expect(await fsp.readdir(destDir)).toEqual([]);
  });

  it('handles GENCODE MD5 mismatch when verify_checksum=true and succeeds when verify_checksum=false', async () => {
    const fastaBytes = Buffer.from('>ENST00000456328.2|ENSG00000223972.5\nACGT\n', 'utf8');
    const gtfBytes = Buffer.from('##provider: GENCODE\nchr1\tHAVANA\texon\t1\t10\t.\t+\t.\tgene_id "ENSG1";\n', 'utf8');

    activeRouteHandler = (pathname) => {
      if (pathname.endsWith('gencode.v50.transcripts.fa.gz')) {
        return { status: 200, body: fastaBytes };
      }
      if (pathname.endsWith('gencode.v50.annotation.gtf.gz')) {
        return { status: 200, body: gtfBytes };
      }
      return { status: 404 };
    };

    const strictDir = await makeTempDir();
    const strictEvents: ReferenceDownloadProgress[] = [];
    await expect(
      downloadReferenceBundle(
        {
          bundle_id: 'gencode_human_grch38',
          dest_dir: strictDir,
          verify_checksum: true,
        },
        (p) => strictEvents.push(p)
      )
    ).rejects.toThrow(/FASTA MD5 mismatch/i);
    expect(strictEvents.at(-1)?.stage).toBe('error');
    expect(await fsp.readdir(strictDir)).toEqual([]);

    const unverifiedDir = await makeTempDir();
    const okEvents: ReferenceDownloadProgress[] = [];
    const res = await downloadReferenceBundle(
      {
        bundle_id: 'gencode_human_grch38',
        dest_dir: unverifiedDir,
        verify_checksum: false,
      },
      (p) => okEvents.push(p)
    );
    expect(res.checksumVerified).toBe(false);
    expect(await fsp.readFile(res.fastaPath)).toEqual(fastaBytes);
    expect(await fsp.readFile(res.gtfPath)).toEqual(gtfBytes);
    expect(okEvents.at(-1)?.stage).toBe('done');
  });

  it('emits error stage and cleans up partial/completed files on HTTP 404', async () => {
    const destDir = await makeTempDir();
    const fastaBytes = Buffer.from('>ENST1\nACGT\n', 'utf8');

    activeRouteHandler = (pathname) => {
      if (pathname.endsWith('Homo_sapiens.GRCh38.cdna.all.fa.gz')) {
        return { status: 200, body: fastaBytes };
      }
      // GTF returns 404 after FASTA succeeded -> FASTA must also be cleaned up
      return { status: 404, body: 'Missing GTF' };
    };

    const events: ReferenceDownloadProgress[] = [];
    await expect(
      downloadReferenceBundle(
        {
          bundle_id: 'ensembl_human_grch38',
          dest_dir: destDir,
          verify_checksum: true,
        },
        (p) => events.push(p)
      )
    ).rejects.toThrow(/HTTP 404/i);

    const last = events.at(-1);
    expect(last?.stage).toBe('error');
    expect(last?.error).toMatch(/HTTP 404/i);
    expect(await fsp.readdir(destDir)).toEqual([]);

    await expect(
      downloadReferenceBundle(
        { bundle_id: 'nonexistent_bundle', dest_dir: destDir, verify_checksum: false },
        () => undefined
      )
    ).rejects.toThrow(/Unknown reference bundle/i);

    await expect(
      downloadReferenceBundle(
        { bundle_id: 'ensembl_human_grch38', dest_dir: '   ', verify_checksum: false },
        () => undefined
      )
    ).rejects.toThrow(/Destination directory is required/i);
  });
});

describe('Phase 3 Reference Manager: checkTx2GeneCacheStatus', () => {
  it('reports missing GTF, plain & gzipped GENCODE cache hits, Ensembl non-GENCODE, and size/mtime misses', async () => {
    const dir = await makeTempDir();
    const cacheDir = path.join(dir, 'tx2gene_cache');
    await fsp.mkdir(cacheDir, { recursive: true });

    // 1. Missing GTF
    const missingRes = await checkTx2GeneCacheStatus({
      gtf_path: path.join(dir, 'absent.gtf'),
      cache_dir: cacheDir,
    });
    expect(missingRes.gtf_exists).toBe(false);
    expect(missingRes.cache_hit).toBe(false);
    expect(missingRes.cache_path).toBeNull();

    // 2. Gzipped GENCODE GTF with matching tx2gene_*_<size>_<mtimeNs>.tsv.gz
    const gencodeGtfPath = path.join(dir, 'gencode.v50.annotation.gtf.gz');
    const gencodeGtfBody = zlib.gzipSync(
      Buffer.from(
        [
          '##provider: GENCODE',
          'chr1\tHAVANA\ttranscript\t100\t200\t.\t+\t.\tgene_id "ENSG00000223972.5|DDX11L1"; transcript_id "ENST00000456328.2|DDX11L1-202";',
        ].join('\n'),
        'utf8'
      )
    );
    await fsp.writeFile(gencodeGtfPath, gencodeGtfBody);
    const stGz = await fsp.stat(gencodeGtfPath, { bigint: true });

    const tx2geneTsv = [
      'TXNAME\tGENEID',
      '# comment ignored',
      'ENST00000456328.2\tENSG00000223972.5',
      'ENST00000450305.2\tENSG00000223972.5',
      'ENST00000488147.1\tENSG00000227232.5',
    ].join('\n');
    const cacheGzPath = path.join(
      cacheDir,
      `tx2gene_gencode_${stGz.size.toString()}_${stGz.mtimeNs.toString()}.tsv.gz`
    );
    await fsp.writeFile(cacheGzPath, zlib.gzipSync(Buffer.from(tx2geneTsv, 'utf8')));

    const hitGz = await checkTx2GeneCacheStatus({
      gtf_path: gencodeGtfPath,
      cache_dir: cacheDir,
    });
    expect(hitGz.gtf_exists).toBe(true);
    expect(hitGz.cache_hit).toBe(true);
    expect(hitGz.cache_path).toBe(cacheGzPath);
    expect(hitGz.gencode_headers_detected).toBe(true);
    expect(hitGz.n_transcripts).toBe(3);
    expect(hitGz.n_genes).toBe(2);

    // 3. Plain GTF with GENCODE pipe headers and plain .tsv cache hit
    const plainGtfPath = path.join(dir, 'plain_gencode.gtf');
    await fsp.writeFile(
      plainGtfPath,
      'chr1\tHAVANA\texon\t1\t50\t.\t+\t.\tgene_id "ENSG1|G1"; transcript_id "ENST1|T1";\n',
      'utf8'
    );
    const stPlain = await fsp.stat(plainGtfPath, { bigint: true });
    const cachePlainPath = path.join(
      cacheDir,
      `tx2gene_plain_${stPlain.size.toString()}_${stPlain.mtimeNs.toString()}.tsv`
    );
    await fsp.writeFile(cachePlainPath, 'TXNAME\tGENEID\nENST1\tENSG1\n', 'utf8');

    const hitPlain = await checkTx2GeneCacheStatus({
      gtf_path: plainGtfPath,
      cache_dir: cacheDir,
    });
    expect(hitPlain.cache_hit).toBe(true);
    expect(hitPlain.gencode_headers_detected).toBe(true);
    expect(hitPlain.n_transcripts).toBe(1);
    expect(hitPlain.n_genes).toBe(1);

    // 4. Ensembl GTF without GENCODE headers & cache miss when mtimeNs differs
    const ensemblGtfPath = path.join(dir, 'ensembl.gtf');
    await fsp.writeFile(
      ensemblGtfPath,
      '1\tensembl\texon\t1\t50\t.\t+\t.\tgene_id "ENSG00000139618"; transcript_id "ENST00000380152";\n',
      'utf8'
    );
    const stEns = await fsp.stat(ensemblGtfPath, { bigint: true });
    await fsp.writeFile(
      path.join(cacheDir, `tx2gene_ens_${stEns.size.toString()}_${(stEns.mtimeNs + 1n).toString()}.tsv.gz`),
      zlib.gzipSync(Buffer.from('ENST1\tENSG1\n', 'utf8'))
    );

    const missRes = await checkTx2GeneCacheStatus({
      gtf_path: ensemblGtfPath,
      cache_dir: cacheDir,
    });
    expect(missRes.gtf_exists).toBe(true);
    expect(missRes.cache_hit).toBe(false);
    expect(missRes.cache_path).toBeNull();
    expect(missRes.gencode_headers_detected).toBe(false);
    expect(missRes.n_transcripts).toBeNull();
  });
});

describe('Phase 3 Reference Manager: buildSalmonIndex (Mocked child_process.spawn)', () => {
  it('constructs docker run arguments (--gencode, -d, --ramLimit, -k 31), streams logs, and reports files', async () => {
    const dir = await makeTempDir();
    const fastaPath = path.join(dir, 'transcripts.fa.gz');
    const decoysPath = path.join(dir, 'decoys.txt');
    const outIdxDir = path.join(dir, 'salmon_index');
    await fsp.writeFile(fastaPath, 'fa', 'utf8');
    await fsp.writeFile(decoysPath, 'chr1\n', 'utf8');
    await fsp.mkdir(outIdxDir, { recursive: true });
    await fsp.writeFile(path.join(outIdxDir, 'info.json'), '{}', 'utf8');

    spawnPlanRef.current = {
      exitCode: 0,
      stdoutChunks: ['[info] Building sshash index\n'],
      stderrChunks: ['[warn] Sample decoy check\n'],
    };

    const logs: PipelineLogEntry[] = [];
    const res = await buildSalmonIndex(
      {
        fasta_path: fastaPath,
        output_index_dir: outIdxDir,
        decoys_txt_path: decoysPath,
        kmer_size: 31,
        gencode_headers: true,
        threads: 4,
        ram_limit_gb: 8,
        profile: 'docker',
        docker_image: 'seqanalyst-pipeline:latest',
      },
      (entry) => logs.push(entry)
    );

    expect(res.ok).toBe(true);
    expect(res.kmer_size).toBe(31);
    expect(res.decoy_aware).toBe(true);
    expect(res.gencode_headers).toBe(true);
    expect(res.files_present).toContain('info.json');
    expect(res.error).toBeNull();

    expect(spawnCalls).toHaveLength(1);
    const call = spawnCalls[0];
    expect(call.cmd).toBe('docker');
    expect(call.args).toContain('run');
    expect(call.args).toContain('--rm');
    expect(call.args).toContain(`${path.dirname(fastaPath)}:/ref:ro`);
    expect(call.args).toContain(`${outIdxDir}:/out:rw`);
    expect(call.args).toContain(`${path.dirname(decoysPath)}:/decoys:ro`);
    expect(call.args).toContain('seqanalyst-pipeline:latest');
    expect(call.args).toEqual(
      expect.arrayContaining([
        'salmon',
        'index',
        '-t',
        '/ref/transcripts.fa.gz',
        '-i',
        '/out',
        '-k',
        '31',
        '-p',
        '4',
        '--gencode',
        '-d',
        '/decoys/decoys.txt',
        '--ramLimit',
        '8',
      ])
    );

    expect(logs.map((l) => l.line)).toEqual([
      '[info] Building sshash index',
      '[warn] Sample decoy check',
    ]);
    expect(logs.every((l) => l.stage === 'salmon_index')).toBe(true);
  });

  it('constructs native salmon index arguments for conda profile and handles non-zero exit', async () => {
    const dir = await makeTempDir();
    const fastaPath = path.join(dir, 'cdna.fa.gz');
    const outIdxDir = path.join(dir, 'native_idx');
    await fsp.writeFile(fastaPath, 'fa', 'utf8');

    spawnPlanRef.current = {
      exitCode: 0,
      stdoutChunks: ['Index complete\n'],
      createOutputFiles: ['pos.bin', 'versionInfo.json'],
    };

    const okRes = await buildSalmonIndex({
      fasta_path: fastaPath,
      output_index_dir: outIdxDir,
      kmer_size: 21,
      gencode_headers: false,
      threads: 2,
      ram_limit_gb: null,
      profile: 'conda',
    });

    expect(okRes.ok).toBe(true);
    expect(okRes.decoy_aware).toBe(false);
    expect(okRes.gencode_headers).toBe(false);
    expect(okRes.files_present).toEqual(expect.arrayContaining(['pos.bin', 'versionInfo.json']));
    expect(spawnCalls[0].cmd).toBe('salmon');
    expect(spawnCalls[0].args).toEqual([
      'index',
      '-t',
      fastaPath,
      '-i',
      outIdxDir,
      '-k',
      '21',
      '-p',
      '2',
    ]);

    // Non-zero exit code returns ok=false with error message
    spawnPlanRef.current = {
      exitCode: 2,
      stderrChunks: ['FATAL: corrupted fasta\n'],
    };
    const failLogs: PipelineLogEntry[] = [];
    const failRes = await buildSalmonIndex(
      {
        fasta_path: fastaPath,
        output_index_dir: outIdxDir,
        kmer_size: 31,
        gencode_headers: true,
        threads: 2,
        profile: 'conda',
      },
      (e) => failLogs.push(e)
    );
    expect(failRes.ok).toBe(false);
    expect(failRes.error).toBe('salmon index exited with status 2');
    expect(failLogs.some((l) => l.stream === 'stderr' && l.line.includes('corrupted fasta'))).toBe(
      true
    );

    // Invalid kmer_size fails validation before spawning
    const callsBeforeInvalid = spawnCalls.length;
    await expect(
      buildSalmonIndex({
        fasta_path: fastaPath,
        output_index_dir: outIdxDir,
        kmer_size: 30,
        gencode_headers: false,
        threads: 2,
        profile: 'conda',
      })
    ).rejects.toThrow(/kmerSize/i);
    expect(spawnCalls.length).toBe(callsBeforeInvalid);
  });
});
