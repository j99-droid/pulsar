import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AudioCache } from '../lib/audio-cache.js';

const response = (text, headers = {}) => new Response(text, { headers: { 'content-type': 'audio/mp4', ...headers } });
function cache(t, options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-audio-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return new AudioCache(dir, options);
}
test('concurrent preloads share one download; complete files survive a restart', async t => {
  const c = cache(t);
  let calls = 0;
  const download = async () => { calls++; return response('complete audio'); };
  const [a, b] = await Promise.all([c.ensure('song', download), c.ensure('song', download)]);
  assert.equal(calls, 1);
  assert.equal(a.path, b.path);
  assert.equal(fs.readFileSync(a.path, 'utf8'), 'complete audio');
  const restored = new AudioCache(c.directory);
  assert.equal(restored.get('song').size, 14);
});
test('oversize, truncated, and partial responses never become cache hits', async t => {
  const c = cache(t, { maxFileBytes: 8 });
  await assert.rejects(c.ensure('large', () => response('ninebytes')), /limit/);
  await assert.rejects(c.ensure('short', () => response('abc', { 'content-length': '8' })), /Incomplete/);
  await assert.rejects(c.ensure('partial', () => response('abc', { 'content-length': '3', 'content-range': 'bytes 0-2/30' })), /Incomplete/);
  assert.deepEqual(fs.readdirSync(c.directory), []);
  assert.equal(c.pending.size, 0);
});
test('cache is bounded and expired files are removed', async t => {
  const c = cache(t, { maxBytes: 8, maxFileBytes: 8 });
  await c.ensure('one', () => response('12345'));
  c.entries.get('one').used = 1;
  await c.ensure('two', () => response('67890'));
  assert.equal(c.get('one'), null);
  assert.equal(c.get('two').size, 5);
  c.entries.get('two').created = 0;
  assert.equal(c.get('two'), null);
  assert.deepEqual(fs.readdirSync(c.directory), []);
});
test('cache keys cannot escape the cache folder', t => {
  assert.throws(() => cache(t).filename('../cookies'), /Invalid/);
});
