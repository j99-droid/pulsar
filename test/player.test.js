import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../public/player.js';

globalThis.window = { SETTINGS: {} };

test('Auto quality falls back when all streams exceed 1080p', () => {
  const formats = [2160, 1440].map(height => ({ height, ext: 'mp4', vcodec: 'avc1', note: '', tbr: height }));
  assert.equal(Player.prototype.pickVideo.call({ canPlay: () => true }, formats, 'auto').height, 1440);
});

test('loading a new item cancels autoplay and pauses both previous streams first', async () => {
  const events = [];
  const player = {
    stopSync() {}, cancelEndcard() { events.push('cancel'); },
    v: { pause() { events.push('video pause'); } },
    a: { pause() { events.push('audio pause'); } },
    ui: { end: { classList: { remove() { throw new Error('stop after reset'); } } } },
    videoFmt: {}, audioFmt: {},
  };
  await assert.rejects(Player.prototype.load.call(player, {}), /stop after reset/);
  assert.deepEqual(events, ['cancel', 'video pause', 'audio pause']);
  assert.equal(player.videoFmt, null);
  assert.equal(player.audioFmt, null);
});

test('replacing an endcard cancels its previous countdown even without a next item', () => {
  let cancelled = false;
  Player.prototype.showEndcard.call({ cancelEndcard() { cancelled = true; }, ui: {} }, null);
  assert.equal(cancelled, true);
});
