import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, lyricIndex } from '../public/lyrics.js';
import { LyricsProvider, lyricMetadata, matchesLyrics } from '../lib/lyrics.js';

test('LRC parsing supports repeated lines, fractions, metadata, and offsets', () => {
  const lines = parseLrc('[ar:Example]\n[offset:500]\n[00:03.50][01:03.500]A test line\n[00:10.00]\n[00:03.50]A test line\n[00:99.00]invalid');
  assert.deepEqual(lines, [{ time: 3, text: 'A test line' }, { time: 9.5, text: '' }, { time: 63, text: 'A test line' }]);
});
test('lyric selection follows the audio clock across seeks and instrumental breaks', () => {
  const lines = parseLrc('[00:10]First\n[00:20]\n[00:30]Second');
  assert.equal(lyricIndex(lines, 0), -1);
  assert.equal(lyricIndex(lines, 10), 0);
  assert.equal(lyricIndex(lines, 25), 1);
  assert.equal(lyricIndex(lines, 40), 2);
  assert.equal(lyricIndex(lines, 12), 0);
});
test('timed lyrics require matching title, artist, and recording duration', () => {
  const track = { title: 'Test Song', artist: 'Example', duration: 180 };
  const record = { trackName: 'Test Song', artistName: 'Example', duration: 181 };
  assert.equal(matchesLyrics(record, track), true);
  assert.equal(matchesLyrics({ ...record, duration: 200 }, track), false);
  assert.equal(matchesLyrics({ ...record, trackName: 'Test Song (Live)' }, track), false);
  assert.equal(matchesLyrics({ ...record, artistName: 'Other' }, track), false);
});
test('extracts recording metadata without stripping remix versions', () => {
  assert.deepEqual(lyricMetadata({ title: 'Example - Test Song (Official Audio)', channel: 'Example - Topic', duration: 180 }), { title: 'Test Song', artist: 'Example', duration: 180, album: '' });
  assert.equal(lyricMetadata({ track: 'Test Song (Remix)', artist: 'Example' }).title, 'Test Song (Remix)');
});
test('reuses a timed lyric lookup instead of calling the provider repeatedly', async () => {
  let calls = 0;
  const provider = new LyricsProvider(async () => { calls++; return Response.json({ trackName: 'Test Song', artistName: 'Example', duration: 180, syncedLyrics: '[00:10]Test line' }); });
  const track = { title: 'Test Song', artist: 'Example', duration: 180 };
  const [a, b] = await Promise.all([provider.lookup(track), provider.lookup(track)]);
  assert.equal(calls, 1);
  assert.equal(a.syncedLyrics, b.syncedLyrics);
});
test('respects provider backoff and uses static lyrics when no timed record matches', async () => {
  let calls = 0;
  const provider = new LyricsProvider(async () => { calls++; return new Response('', { status: 429, headers: { 'retry-after': '60' } }); });
  assert.equal(await provider.lookup({ title: 'A', artist: 'Example', duration: 100 }), null);
  assert.equal(await provider.lookup({ title: 'B', artist: 'Example', duration: 100 }), null);
  assert.equal(calls, 1);
});
