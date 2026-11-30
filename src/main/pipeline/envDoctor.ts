import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ContainerProfile,
  EnvironmentDoctorReport,
  ToolProbeStatus,
  Wsl2ProbeStatus,
} from '@shared/types';

const PROBE_TIMEOUT_MS = 3500;
const REQUIRED_R_PACKAGES = ['tximport', 'txdbmaker', 'DESeq2', 'apeglm', 'fgsea'] as const;

interface ExecOutput {
  ok: boolean;
  stdout: string;
  stderr: string;
  error?: string;
}

function runProbe(
  cmd: string,
  args: string[],
  envOverrides?: NodeJS.ProcessEnv
): Promise<ExecOutput> {
  return new Promise((resolve) => {
    try {
      execFile(
        cmd,
        args,
        {
          timeout: PROBE_TIMEOUT_MS,
          windowsHide: true,
          env: envOverrides ? { ...process.env, ...envOverrides } : process.env,
        },
        (err, stdout, stderr) => {
          const outStr = typeof stdout === 'string' ? stdout : String(stdout ?? '');
          const errStr = typeof stderr === 'string' ? stderr : String(stderr ?? '');
          if (err) {
            resolve({
              ok: false,
              stdout: outStr,
              stderr: errStr,
              error: err.message,
            });
            return;
          }
          resolve({
            ok: true,
            stdout: outStr,
            stderr: errStr,
          });
        }
      );
    } catch (err) {
      resolve({
        ok: false,
        stdout: '',
        stderr: '',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

function firstLine(text: string): string | null {
  const clean = text.replace(/\0/g, '').trim();
  if (!clean) return null;
  const line = clean.split(/\r?\n/).find((l) => l.trim().length > 0);
  return line ? line.trim() : null;
}

function extractVersionToken(text: string): string | null {
  const line = firstLine(text);
  if (!line) return null;
  const m = /(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.]+)?)/.exec(line);
  return m ? m[1] : line;
}

function resolveCandidateCmd(binaryName: string): string {
  if (process.platform !== 'win32') {
    const localBin = path.join(os.homedir(), '.local', 'bin', binaryName);
    if (fs.existsSync(localBin)) {
      return localBin;
    }
  }
  return binaryName;
}

async function probeSimpleTool(
  name: string,
  cmd: string,
  args: string[],
  guidance: string,
  fallbackCmd?: string
): Promise<ToolProbeStatus> {
  let res = await runProbe(cmd, args);
  let usedCmd = cmd;
  if (!res.ok && fallbackCmd) {
    const fb = await runProbe(fallbackCmd, args);
    if (fb.ok) {
      res = fb;
      usedCmd = fallbackCmd;
    }
  }

  const combined = `${res.stdout}\n${res.stderr}`.trim();
  if (!res.ok) {
    return {
      name,
      available: false,
      ready: false,
      version: null,
      path: null,
      details: firstLine(combined) ?? res.error ?? 'Not found on PATH',
      guidance,
    };
  }

  return {
    name,
    available: true,
    ready: true,
    version: extractVersionToken(combined),
    path: usedCmd,
    details: firstLine(combined),
    guidance: null,
  };
}

async function probeDocker(): Promise<ToolProbeStatus> {
  const verRes = await runProbe('docker', ['--version']);
  if (!verRes.ok) {
    return {
      name: 'docker',
      available: false,
      ready: false,
      version: null,
      path: null,
      details: verRes.error ?? 'Docker CLI not found',
      guidance: 'Install Docker Desktop (Windows/macOS) or Docker Engine (Linux).',
    };
  }

  const version = extractVersionToken(`${verRes.stdout}\n${verRes.stderr}`);
  const infoRes = await runProbe('docker', ['info', '--format', '{{.ServerVersion}}']);
  if (!infoRes.ok) {
    return {
      name: 'docker',
      available: true,
      ready: false,
      version,
      path: 'docker',
      details: firstLine(`${infoRes.stderr}\n${infoRes.stdout}`) ?? 'Docker daemon is not running',
      guidance: 'Start Docker Desktop or the Docker daemon before running container workflows.',
    };
  }

  return {
    name: 'docker',
    available: true,
    ready: true,
    version,
    path: 'docker',
    details: `Daemon ${firstLine(infoRes.stdout) ?? 'ready'}`,
    guidance: null,
  };
}

async function probePodman(): Promise<ToolProbeStatus> {
  const verRes = await runProbe('podman', ['--version']);
  if (!verRes.ok) {
    return {
      name: 'podman',
      available: false,
      ready: false,
      version: null,
      path: null,
      details: verRes.error ?? 'Podman not found',
      guidance: 'Install Podman for rootless OCI container execution.',
    };
  }

  const version = extractVersionToken(`${verRes.stdout}\n${verRes.stderr}`);
  const infoRes = await runProbe('podman', ['info', '--format', '{{.Host.Security.Rootless}}']);
  return {
    name: 'podman',
    available: true,
    ready: infoRes.ok,
    version,
    path: 'podman',
    details: infoRes.ok ? `Rootless=${firstLine(infoRes.stdout) ?? 'unknown'}` : firstLine(infoRes.stderr),
    guidance: infoRes.ok ? null : 'Ensure Podman machine/service is running.',
  };
}

async function probeNextflow(): Promise<ToolProbeStatus> {
  const nfCmd = resolveCandidateCmd('nextflow');
  const res = await runProbe(nfCmd, ['-version']);
  const combined = `${res.stdout}\n${res.stderr}`.trim();
  if (!res.ok) {
    return {
      name: 'nextflow',
      available: false,
      ready: false,
      version: null,
      path: null,
      details: firstLine(combined) ?? res.error ?? 'Nextflow not found',
      guidance: 'Install Nextflow >= 24.04 (or run via WSL2 on Windows / direct Docker fallback).',
    };
  }
  const m = /version\s+([0-9]+\.[0-9]+\.[0-9]+)/i.exec(combined);
  return {
    name: 'nextflow',
    available: true,
    ready: true,
    version: m ? m[1] : extractVersionToken(combined),
    path: nfCmd,
    details: firstLine(combined),
    guidance: null,
  };
}

async function probeRBioconductor(): Promise<{
  status: ToolProbeStatus;
  packages: Record<string, boolean>;
}> {
  const emptyPackages: Record<string, boolean> = Object.fromEntries(
    REQUIRED_R_PACKAGES.map((p) => [p, false])
  );

  const verRes = await runProbe('Rscript', ['--version']);
  if (!verRes.ok) {
    return {
      status: {
        name: 'r_bioconductor',
        available: false,
        ready: false,
        version: null,
        path: null,
        details: verRes.error ?? 'Rscript not found',
        guidance: 'Install R 4.4+ with Bioconductor (tximport, txdbmaker, DESeq2, apeglm, fgsea) or use the seqanalyst-pipeline Docker image.',
      },
      packages: emptyPackages,
    };
  }

  const version = extractVersionToken(`${verRes.stderr}\n${verRes.stdout}`);
  const pkgExpr =
    `cat(paste(vapply(c(${REQUIRED_R_PACKAGES.map((p) => `'${p}'`).join(',')}), ` +
    `function(p) ifelse(requireNamespace(p, quietly=TRUE), '1', '0'), character(1)), collapse=','))`;
  const pkgRes = await runProbe('Rscript', ['-e', pkgExpr]);
  const packages: Record<string, boolean> = { ...emptyPackages };
  if (pkgRes.ok) {
    const flags = pkgRes.stdout.trim().split(',');
    REQUIRED_R_PACKAGES.forEach((pkg, idx) => {
      packages[pkg] = flags[idx]?.trim() === '1';
    });
  }

  const allPresent = REQUIRED_R_PACKAGES.every((p) => packages[p]);
  return {
    status: {
      name: 'r_bioconductor',
      available: true,
      ready: allPresent,
      version,
      path: 'Rscript',
      details: allPresent
        ? 'All required Bioconductor packages installed'
        : `Missing R packages: ${REQUIRED_R_PACKAGES.filter((p) => !packages[p]).join(', ')}`,
      guidance: allPresent
        ? null
        : 'Install missing Bioconductor packages or select Docker R runtime.',
    },
    packages,
  };
}

async function probeWsl2(): Promise<Wsl2ProbeStatus> {
  if (process.platform !== 'win32') {
    return {
      applicable: false,
      available: false,
      distros: [],
      defaultDistro: null,
      nextflowInWsl: false,
      nextflowVersion: null,
      details: 'WSL2 is only applicable on Windows hosts.',
    };
  }

  const listRes = await runProbe('wsl.exe', ['-l', '-q'], { WSL_UTF8: '1' });
  if (!listRes.ok) {
    return {
      applicable: true,
      available: false,
      distros: [],
      defaultDistro: null,
      nextflowInWsl: false,
      nextflowVersion: null,
      details: firstLine(listRes.stderr) ?? listRes.error ?? 'WSL2 is not installed',
    };
  }

  const distros = listRes.stdout
    .replace(/\0/g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\*\s*/, '').trim())
    .filter((line) => line.length > 0);

  if (distros.length === 0) {
    return {
      applicable: true,
      available: false,
      distros: [],
      defaultDistro: null,
      nextflowInWsl: false,
      nextflowVersion: null,
      details: 'WSL2 is installed but no Linux distribution is configured.',
    };
  }

  let defaultDistro = distros[0];
  const verboseRes = await runProbe('wsl.exe', ['-l', '-v'], { WSL_UTF8: '1' });
  if (verboseRes.ok) {
    const defaultLine = verboseRes.stdout
      .replace(/\0/g, '')
      .split(/\r?\n/)
      .find((l) => l.trim().startsWith('*'));
    if (defaultLine) {
      const token = defaultLine.replace(/^\*\s*/, '').trim().split(/\s+/)[0];
      if (token && distros.includes(token)) {
        defaultDistro = token;
      }
    }
  }

  const nfRes = await runProbe(
    'wsl.exe',
    ['-e', 'bash', '-lc', 'export PATH="$HOME/.local/bin:$PATH"; command -v nextflow >/dev/null 2>&1 && nextflow -version'],
    { WSL_UTF8: '1' }
  );
  const nfCombined = `${nfRes.stdout}\n${nfRes.stderr}`;
  const nfMatch = /version\s+([0-9]+\.[0-9]+\.[0-9]+)/i.exec(nfCombined);

  return {
    applicable: true,
    available: true,
    distros,
    defaultDistro,
    nextflowInWsl: nfRes.ok,
    nextflowVersion: nfRes.ok ? (nfMatch ? nfMatch[1] : extractVersionToken(nfCombined)) : null,
    details: nfRes.ok
      ? `WSL2 ready (${defaultDistro}), Nextflow detected inside WSL2.`
      : `WSL2 ready (${defaultDistro}), Nextflow not found inside WSL2.`,
  };
}

export async function runEnvironmentDoctor(): Promise<EnvironmentDoctorReport> {
  const [
    docker,
    podman,
    singularity,
    apptainer,
    conda,
    mamba,
    nextflow,
    java,
    rProbe,
    wsl2,
    imageCheck,
  ] = await Promise.all([
    probeDocker(),
    probePodman(),
    probeSimpleTool(
      'singularity',
      'singularity',
      ['--version'],
      'Install SingularityCE for HPC container execution.'
    ),
    probeSimpleTool(
      'apptainer',
      'apptainer',
      ['--version'],
      'Install Apptainer for rootless SIF/OCI execution.'
    ),
    probeSimpleTool(
      'conda',
      'conda',
      ['--version'],
      'Install Miniforge/Conda if using the conda Nextflow profile.'
    ),
    probeSimpleTool(
      'mamba',
      'mamba',
      ['--version'],
      'Install Mamba or Micromamba for faster conda environment solving.',
      'micromamba'
    ),
    probeNextflow(),
    probeSimpleTool(
      'java',
      'java',
      ['-version'],
      'Install Java 17+ (OpenJDK) required by Nextflow and FastQC.'
    ),
    probeRBioconductor(),
    probeWsl2(),
    runProbe('docker', ['image', 'inspect', 'seqanalyst-pipeline:latest']),
  ]);

  const seqanalystImageAvailable = imageCheck.ok;
  const directDockerAvailable = docker.ready;
  const nextflowUsable = nextflow.ready || (wsl2.applicable && wsl2.nextflowInWsl);

  const availableProfiles: ContainerProfile[] = [];
  if (nextflowUsable) {
    if (docker.ready) availableProfiles.push('docker');
    if (podman.ready) availableProfiles.push('podman');
    if (singularity.ready) availableProfiles.push('singularity');
    if (apptainer.ready) availableProfiles.push('apptainer');
    if (conda.ready || mamba.ready) availableProfiles.push('conda');
  }
  if (directDockerAvailable) {
    availableProfiles.push('direct_docker');
  }

  const recommendedProfile: ContainerProfile | null = availableProfiles[0] ?? null;

  const warnings: string[] = [];
  if (!nextflowUsable && directDockerAvailable) {
    warnings.push(
      'Nextflow was not detected locally; SeqAnalyst can still execute Mode 1 directly inside the seqanalyst-pipeline Docker container.'
    );
  } else if (!nextflowUsable && !directDockerAvailable) {
    warnings.push(
      'Neither Nextflow nor a running Docker daemon was detected. Raw FASTQ execution requires Nextflow + container/conda or Docker Desktop.'
    );
  }
  if (docker.ready && !seqanalystImageAvailable) {
    warnings.push(
      'Docker is running, but image seqanalyst-pipeline:latest is not built/pulled locally yet.'
    );
  }
  if (process.platform === 'win32' && !wsl2.available && !directDockerAvailable) {
    warnings.push('On Windows, enable WSL2 or Docker Desktop to run the upstream FASTQ pipeline.');
  }

  return {
    platform: process.platform,
    checkedAtUtc: new Date().toISOString(),
    cpuCount: Math.max(1, os.cpus().length),
    totalRamMb: Math.max(256, Math.round(os.totalmem() / (1024 * 1024))),
    docker,
    podman,
    singularity,
    apptainer,
    conda,
    mamba,
    nextflow,
    java,
    r_bioconductor: rProbe.status,
    wsl2,
    seqanalystImageAvailable,
    directDockerAvailable,
    recommendedProfile,
    availableProfiles,
    rPackages: rProbe.packages,
    warnings,
  };
}
