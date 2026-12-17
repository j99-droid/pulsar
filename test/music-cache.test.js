import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicPreloader } from '../public/music-cache.js';

test('music preload deduplicates fetches and reuses the ready object URL', async () => {
  let calls = 0, serial = 0;
  const p = new MusicPreloader({ fetcher: async () => { calls++; return new Response('audio'); }, urls: { createObjectURL: () => 'blob:' + ++serial, revokeObjectURL() {} } });
  const [a, b] = await Promise.all([p.warm('abcdefghijk'), p.warm('abcdefghijk')]);
  assert.equal(calls, 1);
  assert.equal(a, b);
  assert.equal(p.get('abcdefghijk'), a);
});
test('bounded preload cache keeps the playing song and revokes evicted URLs', async () => {
  const revoked = [];
  let serial = 0;
  const p = new MusicPreloader({ maxTracks: 2, fetcher: async () => new Response('audio'), urls: { createObjectURL: () => 'blob:' + ++serial, revokeObjectURL: u => revoked.push(u) } });
  const first = await p.warm('abcdefghijk');
  p.pin('abcdefghijk');
  const second = await p.warm('bcdefghijkl');
  await p.warm('cdefghijklm');
  assert.equal(p.entries.size, 2);
  assert.equal(p.get('abcdefghijk'), first);
  assert.deepEqual(revoked, [second]);
  p.dispose();
  assert.equal(revoked.length, 3);
});
test('failed preload permits a later retry and never interrupts playback', async () => {
  let fail = true;
  const p = new MusicPreloader({ fetcher: async () => { if (fail) throw new Error('offline'); return new Response('ok'); }, urls: { createObjectURL: () => 'blob:ready', revokeObjectURL() {} } });
  assert.equal(await p.warm('abcdefghijk'), null);
  assert.equal(p.pending.size, 0);
  fail = false;
  assert.equal(await p.warm('abcdefghijk'), 'blob:ready');
});
