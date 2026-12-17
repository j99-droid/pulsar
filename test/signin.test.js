import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findBrowser, browserCandidates, toNetscape } from '../lib/signin.js';
import { youtubeCookieHeader, hasSessionCookie } from '../lib/auth.js';

test('finds the preferred browser on PATH, and explains what to do when there is none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-signin-test-'));
  try {
    for (const name of ['chromium', 'google-chrome', 'brave-browser']) fs.writeFileSync(path.join(dir, name), '', { mode: 0o700 });
    assert.equal(findBrowser({ platform: 'linux', env: { PATH: dir } }), path.join(dir, 'brave-browser'));
    assert.throws(() => findBrowser({ platform: 'linux', env: { PATH: path.join(dir, 'missing') } }), /Install Brave, Chrome or Edge/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Windows and macOS look in the standard install folders', () => {
  const win = browserCandidates({ platform: 'win32', env: { PROGRAMFILES: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' } });
  assert.ok(win.includes('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'));
  assert.ok(win.includes('C:\\Users\\a\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'));
  assert.ok(browserCandidates({ platform: 'darwin' }).includes('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'));
});

test('browser cookies become a cookies.txt the app and yt-dlp can read', () => {
  const text = toNetscape([
    { domain: '.youtube.com', path: '/', secure: true, httpOnly: true, expires: 2e9 + 0.5, name: 'SAPISID', value: 'abc' },
    { domain: 'accounts.google.com', path: '/', secure: false, httpOnly: false, expires: -1, name: 'GAPS', value: 'g' },
    { domain: '.example.com', path: '/', secure: false, httpOnly: false, expires: -1, name: 'other', value: 'x' },
  ]);
  assert.match(text, /^# Netscape HTTP Cookie File\n/);
  assert.match(text, /#HttpOnly_\.youtube\.com\tTRUE\t\/\tTRUE\t2000000000\tSAPISID\tabc/);
  assert.match(text, /accounts\.google\.com\tFALSE\t\/\tFALSE\t0\tGAPS\tg/);
  assert.doesNotMatch(text, /example\.com/);
  assert.equal(youtubeCookieHeader(text), 'SAPISID=abc');
  assert.equal(hasSessionCookie(youtubeCookieHeader(text)), true);
});
