#!/usr/bin/env node
/**
 * Cross-platform builder for the SeqAnalyst PyInstaller --onedir sidecar.
 * Outputs to resources/backend/seqanalyst-engine/.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const isWin = process.platform === 'win32';
const backendDir = path.join(repoRoot, 'backend');
const venvPython = isWin
  ? path.join(backendDir, '.venv', 'Scripts', 'python.exe')
  : path.join(backendDir, '.venv', 'bin', 'python');
const pipBin = isWin
  ? path.join(backendDir, '.venv', 'Scripts', 'pip.exe')
  : path.join(backendDir, '.venv', 'bin', 'pip');
const pyinstallerBin = isWin
  ? path.join(backendDir, '.venv', 'Scripts', 'pyinstaller.exe')
  : path.join(backendDir, '.venv', 'bin', 'pyinstaller');

function resolvePyInstallerCommand() {
  if (fs.existsSync(pyinstallerBin)) {
    return { cmd: pyinstallerBin, prefixArgs: [] };
  }
  if (fs.existsSync(venvPython)) {
    return { cmd: venvPython, prefixArgs: ['-m', 'PyInstaller'] };
  }
  const sysPython = isWin ? 'python' : 'python3';
  const probe = spawnSync(sysPython, ['-m', 'PyInstaller', '--version'], { stdio: 'ignore' });
  if (probe.status === 0) {
    return { cmd: sysPython, prefixArgs: ['-m', 'PyInstaller'] };
  }
  return { cmd: 'pyinstaller', prefixArgs: [] };
}

const { cmd: resolvedPyinstaller, prefixArgs: pyinstallerPrefixArgs } = resolvePyInstallerCommand();
const pyinstallerDisplay = [resolvedPyinstaller, ...pyinstallerPrefixArgs].join(' ');
const specPath = path.join(backendDir, 'pyinstaller.spec');
const distPath = path.join(repoRoot, 'resources', 'backend');
const workPath = path.join(backendDir, 'build', 'pyinstaller');
const outDir = path.join(distPath, 'seqanalyst-engine');
const exeName = isWin ? 'seqanalyst-engine.exe' : 'seqanalyst-engine';
const exePath = path.join(outDir, exeName);
const internalDir = path.join(outDir, '_internal');

console.log(`[build-sidecar] Platform: ${process.platform}`);
console.log(`[build-sidecar] PyInstaller: ${pyinstallerDisplay}`);
console.log(`[build-sidecar] Spec: ${specPath}`);
console.log(`[build-sidecar] Output: ${outDir}`);

if (!fs.existsSync(specPath)) {
  console.error(`[build-sidecar] ERROR: Missing spec file at ${specPath}`);
  process.exit(1);
}

// Ensure editable package & `seqanalyst` CLI console-script metadata are up to date offline
if (fs.existsSync(pipBin)) {
  console.log(`[build-sidecar] Refreshing editable metadata via ${pipBin}`);
  const pipRes = spawnSync(
    pipBin,
    ['install', '--no-deps', '--no-build-isolation', '-e', backendDir],
    {
      cwd: repoRoot,
      stdio: 'inherit',
    }
  );
  if (pipRes.status !== 0) {
    console.warn(`[build-sidecar] WARNING: Editable metadata refresh exited with ${pipRes.status}; continuing.`);
  }
}

const assetsDir = path.join(backendDir, 'assets');
if (!fs.existsSync(assetsDir)) {
  console.warn(`[build-sidecar] WARNING: ${assetsDir} does not exist yet; offline assets will not be bundled.`);
}

fs.mkdirSync(distPath, { recursive: true });
fs.rmSync(outDir, { recursive: true, force: true });
fs.rmSync(workPath, { recursive: true, force: true });

const res = spawnSync(
  resolvedPyinstaller,
  [
    ...pyinstallerPrefixArgs,
    '--noconfirm',
    '--clean',
    '--distpath',
    distPath,
    '--workpath',
    workPath,
    specPath,
  ],
  {
    cwd: repoRoot,
    stdio: 'inherit',
  }
);

if (res.status !== 0) {
  if (res.error) {
    console.error(`[build-sidecar] ERROR: Failed to launch PyInstaller: ${res.error.message}`);
  }
  console.error(`[build-sidecar] ERROR: PyInstaller failed with exit code ${res.status}`);
  process.exit(res.status ?? 1);
}

if (!fs.existsSync(exePath)) {
  console.error(`[build-sidecar] ERROR: Expected frozen executable not found at ${exePath}`);
  process.exit(1);
}

if (!fs.existsSync(internalDir) || !fs.statSync(internalDir).isDirectory()) {
  console.error(
    `[build-sidecar] ERROR: Expected PyInstaller --onedir _internal directory not found at ${internalDir}`
  );
  process.exit(1);
}

if (!isWin) {
  fs.chmodSync(exePath, 0o755);
}

const smoke = spawnSync(exePath, ['--help'], { cwd: outDir, encoding: 'utf8' });
if (smoke.status !== 0) {
  console.error(`[build-sidecar] ERROR: Frozen executable --help smoke test failed (${smoke.status}):`);
  if (smoke.error?.message) {
    console.error(`[build-sidecar] Spawn error: ${smoke.error.message}`);
  }
  if (smoke.stderr || smoke.stdout) {
    console.error(smoke.stderr || smoke.stdout);
  }
  process.exit(smoke.status ?? 1);
}

const cliPyPath = path.join(backendDir, 'seqanalyst_engine', 'cli.py');
if (fs.existsSync(cliPyPath)) {
  const cliSmoke = spawnSync(exePath, ['batch', '--help'], { cwd: outDir, encoding: 'utf8' });
  if (cliSmoke.status !== 0) {
    console.error(
      `[build-sidecar] ERROR: Frozen executable 'batch --help' smoke test failed (${cliSmoke.status}):`
    );
    if (cliSmoke.error?.message) {
      console.error(`[build-sidecar] Spawn error: ${cliSmoke.error.message}`);
    }
    if (cliSmoke.stderr || cliSmoke.stdout) {
      console.error(cliSmoke.stderr || cliSmoke.stdout);
    }
    process.exit(cliSmoke.status ?? 1);
  }
}

console.log(`[build-sidecar] SUCCESS: Built frozen --onedir sidecar at ${outDir}`);
