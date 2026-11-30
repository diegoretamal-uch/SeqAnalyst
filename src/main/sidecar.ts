import { execFile, execFileSync, ChildProcess, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { app } from 'electron';
import { API_ROUTES, HealthResponse, SessionConfig } from '@shared/types';

export interface SidecarStartOptions {
  host?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_TIMEOUT_MS = 45_000;
const DEFAULT_POLL_INTERVAL_MS = 200;
const MAX_LOG_LINES = 120;

async function allocateEphemeralPort(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Failed to allocate ephemeral TCP port.')));
        return;
      }
      const { port } = address;
      server.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve(port);
        }
      });
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveProjectRoot(): string {
  const candidates = [
    process.cwd(),
    app.getAppPath(),
    path.resolve(app.getAppPath(), '..'),
    path.resolve(app.getAppPath(), '../..'),
    path.resolve(__dirname, '../..'),
    path.resolve(__dirname, '../../..'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'backend', 'seqanalyst_engine'))) {
      return candidate;
    }
  }
  return process.cwd();
}

export class SidecarManager {
  private child: ChildProcess | null = null;
  private connectionInfo: SessionConfig | null = null;
  private logLines: string[] = [];
  private stopping = false;
  private exitCode: number | null = null;
  private exitSignal: NodeJS.Signals | null = null;

  public getConnectionInfo(): SessionConfig {
    if (!this.connectionInfo) {
      throw new Error('Analytics sidecar has not been started yet.');
    }
    return { ...this.connectionInfo };
  }

  public getConnectionInfoOrNull(): SessionConfig | null {
    return this.connectionInfo ? { ...this.connectionInfo } : null;
  }

  public getRecentLogs(): string {
    return this.logLines.join('\n');
  }

  private pushLog(prefix: string, chunk: Buffer | string): void {
    const text = chunk.toString('utf8');
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
    for (const line of lines) {
      this.logLines.push(`[${prefix}] ${line}`);
      if (this.logLines.length > MAX_LOG_LINES) {
        this.logLines.shift();
      }
    }
  }

  private resolveLaunchSpec(
    host: string,
    port: number,
    token: string
  ): {
    command: string;
    args: string[];
    cwd: string;
    env: NodeJS.ProcessEnv;
  } {
    const overrideBin = process.env.SEQANALYST_SIDECAR_BIN;
    const baseArgs = [
      '--host',
      host,
      '--port',
      String(port),
      '--token',
      token,
    ];

    if (overrideBin && fs.existsSync(overrideBin)) {
      const binDir = path.dirname(overrideBin);
      return {
        command: overrideBin,
        args: baseArgs,
        cwd: binDir,
        env: {
          ...process.env,
          SEQANALYST_HOST: host,
          SEQANALYST_PORT: String(port),
          SEQANALYST_TOKEN: token,
          SEQANALYST_AUTH_TOKEN: token,
          PYTHONUNBUFFERED: '1',
        },
      };
    }

    if (app.isPackaged) {
      const exeName =
        process.platform === 'win32' ? 'seqanalyst-engine.exe' : 'seqanalyst-engine';
      const sidecarDir = path.join(process.resourcesPath, 'backend', 'seqanalyst-engine');
      const exePath = path.join(sidecarDir, exeName);
      if (!fs.existsSync(exePath)) {
        throw new Error(
          `Bundled analytics sidecar executable not found at: ${exePath}`
        );
      }
      return {
        command: exePath,
        args: baseArgs,
        cwd: sidecarDir,
        env: {
          ...process.env,
          SEQANALYST_HOST: host,
          SEQANALYST_PORT: String(port),
          SEQANALYST_TOKEN: token,
          SEQANALYST_AUTH_TOKEN: token,
          PYTHONUNBUFFERED: '1',
        },
      };
    }

    const projectRoot = resolveProjectRoot();
    const backendDir = path.join(projectRoot, 'backend');
    const assetsDir = path.join(backendDir, 'assets');
    const venvPython =
      process.platform === 'win32'
        ? path.join(backendDir, '.venv', 'Scripts', 'python.exe')
        : path.join(backendDir, '.venv', 'bin', 'python');

    const pythonCmd = fs.existsSync(venvPython)
      ? venvPython
      : process.platform === 'win32'
        ? 'python'
        : 'python3';

    return {
      command: pythonCmd,
      args: [
        '-m',
        'seqanalyst_engine.server',
        ...baseArgs,
        '--assets-dir',
        assetsDir,
      ],
      cwd: backendDir,
      env: {
        ...process.env,
        PYTHONPATH: backendDir,
        SEQANALYST_HOST: host,
        SEQANALYST_PORT: String(port),
        SEQANALYST_TOKEN: token,
        SEQANALYST_AUTH_TOKEN: token,
        SEQANALYST_ASSETS_DIR: assetsDir,
        PYTHONUNBUFFERED: '1',
      },
    };
  }

  public async start(options: SidecarStartOptions = {}): Promise<SessionConfig> {
    if (this.child && this.connectionInfo) {
      return this.getConnectionInfo();
    }

    const host = options.host ?? DEFAULT_HOST;
    const timeoutMs =
      options.timeoutMs ??
      (Number(process.env.SEQANALYST_SIDECAR_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS);
    const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

    const port = await allocateEphemeralPort(host);
    const token = crypto.randomBytes(32).toString('hex');
    const baseUrl = `http://${host}:${port}`;
    const spec = this.resolveLaunchSpec(host, port, token);

    this.logLines = [];
    this.stopping = false;
    this.exitCode = null;
    this.exitSignal = null;

    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.child = child;
    this.connectionInfo = {
      port,
      token,
      baseUrl,
      pid: child.pid ?? null,
    };

    child.stdout?.on('data', (chunk: Buffer) => this.pushLog('stdout', chunk));
    child.stderr?.on('data', (chunk: Buffer) => this.pushLog('stderr', chunk));

    let spawnError: Error | null = null;
    child.once('error', (err) => {
      spawnError = err;
      this.pushLog('error', err.message);
    });

    child.once('exit', (code, signal) => {
      this.exitCode = code;
      this.exitSignal = signal;
      this.child = null;
    });

    try {
      await this.waitForReady(baseUrl, token, timeoutMs, pollIntervalMs, () => spawnError);
    } catch (err) {
      await this.stop();
      this.connectionInfo = null;
      throw err;
    }

    return this.getConnectionInfo();
  }

  private async waitForReady(
    baseUrl: string,
    token: string,
    timeoutMs: number,
    pollIntervalMs: number,
    getSpawnError: () => Error | null
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    const healthUrl = `${baseUrl}${API_ROUTES.HEALTH}`;
    let lastError = 'No response received';

    while (Date.now() < deadline) {
      const spawnErr = getSpawnError();
      if (spawnErr) {
        throw new Error(
          `Failed to spawn SeqAnalyst analytics engine: ${spawnErr.message}\n${this.getRecentLogs()}`
        );
      }

      if (!this.child) {
        throw new Error(
          `SeqAnalyst analytics engine exited unexpectedly (code=${String(
            this.exitCode
          )}, signal=${String(this.exitSignal)}).\n${this.getRecentLogs()}`
        );
      }

      try {
        const res = await fetch(healthUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(1500),
        });
        if (res.ok) {
          const body = (await res.json()) as HealthResponse;
          if (body && (body.status === 'ok' || body.status === 'degraded')) {
            return;
          }
          lastError = `Unexpected health payload: ${JSON.stringify(body)}`;
        } else {
          lastError = `HTTP ${res.status} ${res.statusText}`;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }

      await sleep(pollIntervalMs);
    }

    throw new Error(
      `Timed out after ${timeoutMs}ms waiting for SeqAnalyst analytics engine at ${healthUrl}. Last error: ${lastError}\n${this.getRecentLogs()}`
    );
  }

  public async checkHealth(): Promise<HealthResponse> {
    const info = this.getConnectionInfo();
    const res = await fetch(`${info.baseUrl}${API_ROUTES.HEALTH}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${info.token}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      throw new Error(`Health check failed with HTTP ${res.status}`);
    }
    return (await res.json()) as HealthResponse;
  }

  public async stop(): Promise<void> {
    if (this.stopping) {
      return;
    }
    this.stopping = true;

    const child = this.child;
    const pid = child?.pid;
    this.connectionInfo = null;

    if (!child || !pid) {
      this.child = null;
      return;
    }

    if (process.platform === 'win32') {
      await new Promise<void>((resolve) => {
        execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {
          resolve();
        });
      });
      try {
        child.kill('SIGKILL');
      } catch {
        // Already terminated
      }
      this.child = null;
      return;
    }

    // POSIX: terminate entire detached process group (-pid)
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        child.kill('SIGTERM');
      } catch {
        // Already dead
      }
    }

    const exited = await new Promise<boolean>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve(true);
        return;
      }
      const timer = setTimeout(() => resolve(false), 2500);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve(true);
      });
    });

    if (!exited) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          // Already dead
        }
      }
    }

    this.child = null;
  }

  public stopSync(): void {
    const child = this.child;
    const pid = child?.pid;
    this.connectionInfo = null;
    this.child = null;

    if (!child || !pid) {
      return;
    }

    if (process.platform === 'win32') {
      try {
        execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          // Already terminated
        }
      }
      return;
    }

    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // Already terminated
      }
    }
  }
}

export const sidecarManager = new SidecarManager();
