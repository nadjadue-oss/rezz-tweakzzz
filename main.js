'use strict';

const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { createRealRunner } = require('./src/exec');
const { createFakeWindows } = require('./src/fake-windows');
const { createEngine } = require('./src/engine');
const { createApi } = require('./src/api');
const { detectHardware } = require('./src/hardware');

// Demo mode: simulated Windows. Used automatically on macOS/Linux, or with --demo.
const DEMO = process.argv.includes('--demo') || process.platform !== 'win32';

let win = null;

async function detectAdmin(runner) {
  if (DEMO) return true;
  // The "High" mandatory level SID only appears in an elevated token.
  const r = await runner('whoami', ['/groups']);
  return /S-1-16-12288/.test(r.stdout);
}

async function relaunchAsAdmin(runner) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const args = app.isPackaged ? '' : ` -ArgumentList ${q(app.getAppPath())}`;
  const r = await runner.ps(`Start-Process -FilePath ${q(process.execPath)}${args} -Verb RunAs`);
  if (r.code !== 0) throw new Error('The administrator prompt was cancelled.');
  setTimeout(() => app.quit(), 400);
  return {};
}

function createWindow() {
  win = new BrowserWindow({
    width: 1220,
    height: 800,
    minWidth: 1000,
    minHeight: 660,
    show: false,
    backgroundColor: '#0a0b0f',
    title: 'Rezz Tweaks',
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0a0b0f', symbolColor: '#c9cddb', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(async () => {
  const runner = DEMO ? createFakeWindows({ latency: 35 }) : createRealRunner();
  const isAdmin = await detectAdmin(runner);
  const hw = await detectHardware(runner, { demo: DEMO });
  const engine = createEngine({
    runner,
    userDataDir: app.getPath('userData'),
    isAdmin,
    hw,
    demo: DEMO,
  });
  const api = createApi({
    engine,
    runner,
    hw,
    demo: DEMO,
    isAdmin,
    version: app.getVersion(),
    platform: process.platform,
    openDataDir: () => shell.openPath(engine.stateDir),
    relaunchAdmin: () => relaunchAsAdmin(runner),
  });

  // Every call answers {ok:true, data} or {ok:false, error} so the UI never hangs on an exception.
  for (const [channel, fn] of Object.entries(api)) {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        const emit = (p) => {
          if (!event.sender.isDestroyed()) event.sender.send('progress', p);
        };
        return { ok: true, data: await fn(emit, ...args) };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err) };
      }
    });
  }

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());
