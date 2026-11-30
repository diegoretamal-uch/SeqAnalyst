import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, screen, shell } from 'electron';
import { registerIpcHandlers } from './ipc';
import { pipelineRunner } from './pipeline';
import { sidecarManager } from './sidecar';

// Ubuntu 24.04+ restricts unprivileged user namespaces for Chromium SUID-less sandboxes.
// Ensure unpacked Linux builds and automated E2E runs start reliably.
if (process.platform === 'linux' && !process.env.SEQANALYST_KEEP_SANDBOX) {
  app.commandLine.appendSwitch('no-sandbox');
}

let mainWindow: BrowserWindow | null = null;
let splashWindow: BrowserWindow | null = null;
let isShuttingDown = false;

function resolveIconPath(): string | undefined {
  const candidates: string[] = [];
  if (app.isPackaged) {
    candidates.push(path.join(process.resourcesPath, 'icons', 'icon.png'));
  }
  candidates.push(
    path.join(process.cwd(), 'assets', 'icons', 'icon.png'),
    path.join(app.getAppPath(), 'assets', 'icons', 'icon.png'),
    path.resolve(__dirname, '../../assets/icons/icon.png'),
    path.resolve(__dirname, '../../../assets/icons/icon.png')
  );
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function buildSplashHtml(version: string): string {
  const safeVersion = version.replace(/[<>&"']/g, '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: linear-gradient(160deg, #182648 0%, #243866 100%);
    color: #F3F4F6;
    font-family: "Liberation Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    user-select: none;
    -webkit-app-region: drag;
  }
  .frame {
    width: 100%;
    height: 100%;
    border: 1px solid rgba(77, 187, 213, 0.35);
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .badge {
    width: 44px;
    height: 44px;
    border-radius: 9px;
    background: rgba(77, 187, 213, 0.14);
    border: 1px solid rgba(77, 187, 213, 0.55);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .title {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 0.3px;
    color: #FFFFFF;
  }
  .subtitle {
    margin-top: 3px;
    font-size: 12px;
    color: #CBD5E1;
  }
  .status-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .status-text {
    font-size: 12px;
    color: #91D1C2;
    letter-spacing: 0.2px;
  }
  .bar-track {
    width: 100%;
    height: 4px;
    background: rgba(255, 255, 255, 0.12);
    overflow: hidden;
    border-radius: 2px;
  }
  .bar-fill {
    width: 42%;
    height: 100%;
    background: linear-gradient(90deg, #4DBBD5, #00A087);
    animation: slide 1.2s ease-in-out infinite alternate;
  }
  @keyframes slide {
    from { transform: translateX(-10%); }
    to { transform: translateX(150%); }
  }
  .footer {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: #94A3B8;
  }
</style>
</head>
<body>
  <div class="frame">
    <div class="header">
      <div class="badge">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
          <path d="M4 4V20H20" stroke="#F3F4F6" stroke-width="1.8" stroke-linecap="square"/>
          <path d="M6 15C8.5 14 9.5 8.5 11.5 8.5C13.5 8.5 14.5 15.5 18 14.5" stroke="#00A087" stroke-width="2" fill="none"/>
          <circle cx="8" cy="11" r="1.8" fill="#4DBBD5"/>
          <circle cx="16.5" cy="7.5" r="2" fill="#E64B35"/>
          <circle cx="12" cy="16.5" r="1.5" fill="#C9CCD1"/>
        </svg>
      </div>
      <div>
        <div class="title">SeqAnalyst</div>
        <div class="subtitle">Native Bulk RNA-seq Workbench &amp; Publication Figure Studio</div>
      </div>
    </div>
    <div class="status-block">
      <div class="status-text">Initializing offline Python analytics engine...</div>
      <div class="bar-track"><div class="bar-fill"></div></div>
    </div>
    <div class="footer">
      <span>100% Offline Scientific Runtime</span>
      <span>v${safeVersion}</span>
    </div>
  </div>
</body>
</html>`;
}

function createSplashWindow(): BrowserWindow {
  const iconPath = resolveIconPath();
  const win = new BrowserWindow({
    width: 460,
    height: 260,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    center: true,
    show: false,
    backgroundColor: '#182648',
    icon: iconPath,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const html = buildSplashHtml(app.getVersion());
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
    }
  });
  return win;
}

function createMainWindow(): BrowserWindow {
  const iconPath = resolveIconPath();
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const targetWidth = Math.min(1440, workArea.width || 1440);
  const targetHeight = Math.min(900, workArea.height || 900);

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: targetWidth,
    minHeight: targetHeight,
    center: true,
    show: false,
    autoHideMenuBar: true,
    title: 'SeqAnalyst',
    backgroundColor: '#F3F4F6',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform !== 'darwin') {
    win.setMenuBarVisibility(false);
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    if (!win.isDestroyed()) {
      win.show();
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  const devRendererUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devRendererUrl) {
    void win.loadURL(devRendererUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  return win;
}

async function shutdownAndExit(exitCode = 0): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  try {
    await pipelineRunner.shutdown();
  } catch (err) {
    console.error('[main] Error shutting down pipeline runner:', err);
  }
  try {
    await sidecarManager.stop();
  } catch (err) {
    console.error('[main] Error stopping sidecar:', err);
  }
  app.exit(exitCode);
}

process.on('SIGINT', () => {
  void shutdownAndExit(0);
});

process.on('SIGTERM', () => {
  void shutdownAndExit(0);
});

process.on('exit', () => {
  sidecarManager.stopSync();
});

process.on('uncaughtException', (err) => {
  console.error('[main] Uncaught exception:', err);
  sidecarManager.stopSync();
});

process.on('unhandledRejection', (reason) => {
  console.error('[main] Unhandled rejection:', reason);
});

app.on('before-quit', (event) => {
  if (!isShuttingDown) {
    event.preventDefault();
    void shutdownAndExit(0);
  }
});

app.on('will-quit', () => {
  sidecarManager.stopSync();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    void shutdownAndExit(0);
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && sidecarManager.getConnectionInfoOrNull()) {
    mainWindow = createMainWindow();
  }
});

app.whenReady().then(async () => {
  registerIpcHandlers(
    () => sidecarManager.getConnectionInfoOrNull(),
    () => mainWindow
  );

  splashWindow = createSplashWindow();

  try {
    await sidecarManager.start();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[main] Sidecar startup failed:', msg);
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    if (!process.env.CI && !process.env.PLAYWRIGHT_TEST) {
      dialog.showErrorBox(
        'SeqAnalyst Startup Error',
        `Failed to start the offline Python analytics engine:\n\n${msg}`
      );
    }
    await shutdownAndExit(1);
    return;
  }

  mainWindow = createMainWindow();
});
