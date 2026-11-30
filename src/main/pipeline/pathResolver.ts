import fs from 'node:fs';
import path from 'node:path';

interface ElectronAppLike {
  isPackaged?: boolean;
  getAppPath?: () => string;
}

function getElectronAppSafe(): ElectronAppLike | null {
  try {
    // Dynamic require avoids top-level Electron import in pure Node/Vitest environments
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electronMod = require('electron') as { app?: ElectronAppLike } | undefined;
    return electronMod?.app ?? null;
  } catch {
    return null;
  }
}

function findFirstExistingDir(candidates: string[], sentinelRelPath: string): string {
  for (const dir of candidates) {
    if (!dir) continue;
    try {
      if (fs.existsSync(path.join(dir, sentinelRelPath))) {
        return dir;
      }
    } catch {
      // Ignore inaccessible candidate
    }
  }
  return candidates[0] || process.cwd();
}

export function resolvePipelineDir(): string {
  const electronApp = getElectronAppSafe();
  const candidates: string[] = [];

  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'pipeline'));
  }
  if (electronApp?.getAppPath) {
    try {
      const appPath = electronApp.getAppPath();
      candidates.push(path.join(appPath, 'pipeline'));
      candidates.push(path.resolve(appPath, '..', 'pipeline'));
      candidates.push(path.resolve(appPath, '../..', 'pipeline'));
    } catch {
      // Ignore if app not ready
    }
  }
  candidates.push(
    path.join(process.cwd(), 'pipeline'),
    path.resolve(__dirname, '../../pipeline'),
    path.resolve(__dirname, '../../../pipeline')
  );

  return findFirstExistingDir(candidates, 'main.nf');
}

export function resolveDockerDir(): string {
  const electronApp = getElectronAppSafe();
  const candidates: string[] = [];

  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'docker'));
  }
  if (electronApp?.getAppPath) {
    try {
      const appPath = electronApp.getAppPath();
      candidates.push(path.join(appPath, 'docker'));
      candidates.push(path.resolve(appPath, '..', 'docker'));
      candidates.push(path.resolve(appPath, '../..', 'docker'));
    } catch {
      // Ignore
    }
  }
  candidates.push(
    path.join(process.cwd(), 'docker'),
    path.resolve(__dirname, '../../docker'),
    path.resolve(__dirname, '../../../docker')
  );

  return findFirstExistingDir(candidates, 'Dockerfile');
}

export function resolvePipelineMainNf(): string {
  return path.join(resolvePipelineDir(), 'main.nf');
}

export function resolvePipelineConfig(): string {
  return path.join(resolvePipelineDir(), 'nextflow.config');
}

export function resolveNfCoreDir(): string {
  return path.join(resolvePipelineDir(), 'nfcore');
}
