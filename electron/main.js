// Desktop shell: runs the Pulsar server inside Electron and shows it in a native window.
import { app, BrowserWindow, dialog, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';
// Fixed ports keep the app's saved queue and appearance (browser storage is per address) stable between launches.
const PORT = Number(process.env.PORT || (app.isPackaged ? 7778 : 7777));
const ORIGIN = `http://${HOST}:${PORT}`;

app.setName('Pulsar');
app.setAppUserModelId('com.ytclient.app');
app.setPath('userData', path.join(app.getPath('appData'), 'yt-client'));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-features', 'MediaSessionService,HardwareMediaKeyHandling');

const DATA = process.env.YT_CLIENT_DATA || path.join(app.getPath('userData'), 'data');

// Carry settings and sign-in over from the earlier Linux install, once.
function migrateLegacyData() {
  const legacy = path.join(os.homedir(), '.local', 'share', 'yt-client', 'data');
  if (process.platform !== 'linux' || !fs.existsSync(legacy) || fs.existsSync(path.join(DATA, 'settings.json'))) return;
  fs.mkdirSync(DATA, { recursive: true });
  for (const name of ['settings.json', 'cookies.txt', 'downloads.json']) {
    try { fs.copyFileSync(path.join(legacy, name), path.join(DATA, name)); } catch {}
  }
  try { fs.cpSync(path.join(legacy, 'downloads'), path.join(DATA, 'downloads'), { recursive: true }); } catch {}
}

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
const splash = (text) => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#a0a0aa;font:15px system-ui,sans-serif">${text}</body>`);

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 480, minHeight: 400,
    backgroundColor: '#0b0b0d', title: 'Pulsar', autoHideMenuBar: true,
    icon: path.join(ROOT, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin === ORIGIN || url.startsWith('data:')) return;
    event.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.on('closed', () => { win = null; });
  win.loadURL(splash('Starting Pulsar…'));
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  createWindow();
  try {
    migrateLegacyData();
    process.env.YT_CLIENT_DATA = DATA;
    process.env.PORT = String(PORT);
    process.env.HOST = HOST;
    // First launch downloads yt-dlp, which can take a moment.
    win?.loadURL(splash('Setting up Pulsar — first launch downloads the playback engine…'));
    const { ready } = await import('../server.js');
    await ready;
    await win?.loadURL(ORIGIN);
  } catch (error) {
    const why = error.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Close the other Pulsar (or its background service) and try again.` : error.message;
    dialog.showErrorBox('Pulsar could not start', why);
    app.quit();
  }
});
