import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

// Sign-in uses the person's own Chromium browser (Brave, Chrome or Edge) with a dedicated profile.
// Google refuses sign-in inside embedded browsers, so the real browser does the login and we read its
// cookies over the DevTools protocol, which also avoids decrypting the browser's cookie database.

export function browserCandidates({ platform = process.platform, env = process.env } = {}) {
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    const apps = ['BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe'];
    return apps.flatMap((app) => roots.map((root) => path.win32.join(root, app)));
  }
  if (platform === 'darwin') {
    return ['Brave Browser', 'Google Chrome', 'Microsoft Edge', 'Chromium'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`);
  }
  const names = ['brave-browser-stable', 'brave-browser', 'brave', 'google-chrome-stable', 'google-chrome', 'microsoft-edge', 'microsoft-edge-stable', 'chromium', 'chromium-browser'];
  return (env.PATH || '').split(path.delimiter).filter(Boolean).flatMap((dir) => names.map((n) => path.join(dir, n)))
    .sort((a, b) => names.indexOf(path.basename(a)) - names.indexOf(path.basename(b)));
}

export function findBrowser(options = {}) {
  const exists = options.exists || ((file) => { try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; } });
  const found = browserCandidates(options).find(exists);
  if (!found) throw new Error('Install Brave, Chrome or Edge to sign in here, or paste a cookies.txt under Other sign-in options.');
  return found;
}

// Netscape cookies.txt, which yt-dlp and the app's own cookie reader both understand.
export function toNetscape(cookies) {
  const lines = [];
  for (const c of cookies) {
    if (!/(^|\.)(youtube|google)\.com$/.test(c.domain)) continue;
    const domain = (c.httpOnly ? '#HttpOnly_' : '') + c.domain;
    lines.push([domain, c.domain.startsWith('.') ? 'TRUE' : 'FALSE', c.path || '/', c.secure ? 'TRUE' : 'FALSE', c.expires > 0 ? Math.floor(c.expires) : 0, c.name, c.value].join('\t'));
  }
  return '# Netscape HTTP Cookie File\n' + lines.join('\n') + '\n';
}

const profileOf = (data) => path.join(data, 'signin-browser');

async function devtoolsEndpoint(profile, timeout = 20000) {
  const file = path.join(profile, 'DevToolsActivePort');
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try {
      const [port, route] = fs.readFileSync(file, 'utf8').trim().split('\n');
      if (port && route) return `ws://127.0.0.1:${port}${route}`;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('The sign-in browser did not start. Close any other sign-in window and try again.');
}

export async function openSignInWindow(data, { executable = findBrowser(), args = [] } = {}) {
  const profile = profileOf(data);
  fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
  fs.rmSync(path.join(profile, 'DevToolsActivePort'), { force: true });
  const child = spawn(executable, [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', '--new-window', ...args,
    'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F',
  ], { detached: true, stdio: 'ignore' });
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
  child.unref();
  await devtoolsEndpoint(profile);
}

// One DevTools command on the browser's own endpoint.
async function command(endpoint, method) {
  const socket = new WebSocket(endpoint);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.close(); reject(new Error('The sign-in browser did not respond. Reopen the sign-in window and try again.')); }, 10000);
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method }));
    socket.onerror = () => { clearTimeout(timer); reject(new Error('Could not reach the sign-in window. Reopen it and try again.')); };
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== 1) return;
      clearTimeout(timer); socket.close();
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    };
  });
}

export async function readSignInCookies(data) {
  const { cookies } = await command(await devtoolsEndpoint(profileOf(data), 3000), 'Storage.getCookies');
  return toNetscape(cookies);
}

export async function closeSignInWindow(data) {
  try { await command(await devtoolsEndpoint(profileOf(data), 1000), 'Browser.close'); } catch {}
}
