import type { Wsl2PathTranslationResult } from '@shared/types';

const WIN_DRIVE_RE = /^([a-zA-Z]):(?:[\\/](.*))?$/;
const WSL_UNC_RE = /^\\\\(?:wsl\.localhost|wsl\$)\\[^\\]+(?:\\(.*))?$/i;
const SMB_UNC_RE = /^(?:\\\\|\/\/)[^\\/]+[\\/]/;
const WSL_MNT_RE = /^\/mnt\/([a-zA-Z])(?:\/(.*))?$/;

export function translateWsl2Path(
  inputPath: string,
  direction: 'win_to_wsl' | 'wsl_to_win'
): Wsl2PathTranslationResult {
  const raw = typeof inputPath === 'string' ? inputPath.trim() : '';
  if (!raw) {
    return {
      inputPath: String(inputPath ?? ''),
      translatedPath: '',
      direction,
      valid: false,
      error: 'Path is empty.',
    };
  }

  if (direction === 'win_to_wsl') {
    const wslUncMatch = WSL_UNC_RE.exec(raw);
    if (wslUncMatch) {
      const rest = (wslUncMatch[1] ?? '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/+$/, '');
      return {
        inputPath: raw,
        translatedPath: rest ? `/${rest}` : '/',
        direction,
        valid: true,
        error: null,
      };
    }

    if (SMB_UNC_RE.test(raw)) {
      return {
        inputPath: raw,
        translatedPath: '',
        direction,
        valid: false,
        error: 'Network SMB UNC paths cannot be mapped directly to WSL2 /mnt/<drive> paths.',
      };
    }

    const driveMatch = WIN_DRIVE_RE.exec(raw);
    if (driveMatch) {
      const drive = driveMatch[1].toLowerCase();
      const rest = (driveMatch[2] ?? '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/+$/, '');
      const translatedPath = rest ? `/mnt/${drive}/${rest}` : `/mnt/${drive}`;
      return {
        inputPath: raw,
        translatedPath,
        direction,
        valid: true,
        error: null,
      };
    }

    if (raw.startsWith('/')) {
      const normalized = raw.replace(/\/+/g, '/').replace(/(?<=.)\/+$/, '');
      return {
        inputPath: raw,
        translatedPath: normalized,
        direction,
        valid: true,
        error: null,
      };
    }

    return {
      inputPath: raw,
      translatedPath: '',
      direction,
      valid: false,
      error: 'Relative paths cannot be reliably translated between Windows and WSL2.',
    };
  }

  // direction === 'wsl_to_win'
  const mntMatch = WSL_MNT_RE.exec(raw);
  if (mntMatch) {
    const drive = mntMatch[1].toUpperCase();
    const rest = (mntMatch[2] ?? '').replace(/\//g, '\\').replace(/\\+$/, '');
    const translatedPath = rest ? `${drive}:\\${rest}` : `${drive}:\\`;
    return {
      inputPath: raw,
      translatedPath,
      direction,
      valid: true,
      error: null,
    };
  }

  if (WIN_DRIVE_RE.test(raw)) {
    return {
      inputPath: raw,
      translatedPath: raw.replace(/\//g, '\\'),
      direction,
      valid: true,
      error: null,
    };
  }

  return {
    inputPath: raw,
    translatedPath: '',
    direction,
    valid: false,
    error: 'Only /mnt/<drive>/... WSL2 paths can be converted to Windows drive paths.',
  };
}

export function quotePosixShellArg(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}
