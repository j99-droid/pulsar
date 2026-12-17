import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ytdlpAsset, ytdlpFile, ensureYtdlp, ensureFfmpeg, unpacked } from '../lib/binaries.js';

const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-bin-test-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('picks the standalone yt-dlp build for each platform', () => {
  assert.equal(ytdlpAsset('linux', 'x64'), 'yt-dlp_linux');
  assert.equal(ytdlpAsset('linux', 'arm64'), 'yt-dlp_linux_aarch64');
  assert.equal(ytdlpAsset('win32', 'x64'), 'yt-dlp.exe');
  assert.equal(ytdlpAsset('darwin', 'arm64'), 'yt-dlp_macos');
  assert.equal(ytdlpAsset('freebsd', 'x64'), undefined);
  assert.equal(path.basename(ytdlpFile('/x', 'win32')), 'yt-dlp.exe');
  assert.equal(path.basename(ytdlpFile('/x', 'linux')), 'yt-dlp');
});

test('downloads yt-dlp once, executable, and never leaves a partial file', async (t) => {
  const dir = tmp(t);
  let calls = 0, urls = [];
  const fetcher = async (url) => { calls++; urls.push(url); return new Response(Buffer.alloc(2e6, 1)); };
  const file = await ensureYtdlp(dir, { platform: 'linux', arch: 'x64', fetcher, log() {} });
  assert.match(urls[0], /releases\/latest\/download\/yt-dlp_linux$/);
  assert.ok(fs.statSync(file).mode & 0o100, 'executable');
  await ensureYtdlp(dir, { platform: 'linux', arch: 'x64', fetcher, log() {} });
  assert.equal(calls, 1);
  const other = tmp(t);
  await assert.rejects(ensureYtdlp(other, { platform: 'linux', arch: 'x64', fetcher: async () => new Response('tiny'), log() {} }), /incomplete/);
  await assert.rejects(ensureYtdlp(other, { platform: 'linux', arch: 'x64', fetcher: async () => new Response('', { status: 404 }), log() {} }), /HTTP 404/);
  assert.deepEqual(fs.readdirSync(other), []);
});

test('ffmpeg and ffprobe are copied side by side, and only when they changed', (t) => {
  const src = tmp(t), dir = path.join(tmp(t), 'bin');
  const a = path.join(src, 'ffmpeg'), b = path.join(src, 'ffprobe');
  fs.writeFileSync(a, 'ffmpeg-bytes'); fs.writeFileSync(b, 'probe');
  ensureFfmpeg(dir, [a, b, null]);
  assert.equal(fs.readFileSync(path.join(dir, 'ffmpeg'), 'utf8'), 'ffmpeg-bytes');
  const before = fs.statSync(path.join(dir, 'ffmpeg')).mtimeMs;
  ensureFfmpeg(dir, [a, b]);
  assert.equal(fs.statSync(path.join(dir, 'ffmpeg')).mtimeMs, before);
  fs.writeFileSync(a, 'a-newer-ffmpeg');
  ensureFfmpeg(dir, [a, b]);
  assert.equal(fs.readFileSync(path.join(dir, 'ffmpeg'), 'utf8'), 'a-newer-ffmpeg');
});

test('packaged native binaries are read from outside the asar archive', () => {
  const s = path.sep;
  assert.equal(unpacked(`${s}app${s}resources${s}app.asar${s}node_modules${s}ffmpeg-static${s}ffmpeg`), `${s}app${s}resources${s}app.asar.unpacked${s}node_modules${s}ffmpeg-static${s}ffmpeg`);
  assert.equal(unpacked('/plain/ffmpeg'), '/plain/ffmpeg');
});
