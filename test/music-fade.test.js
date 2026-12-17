import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicFader } from '../public/music-fade.js';

// Records automation calls the way an AudioParam would receive them.
function fakeGain(value = 1, currentTime = 10) {
  const events = [];
  const gain = {
    value,
    cancelScheduledValues: (t) => events.push(['cancel', t]),
    setValueAtTime: (v, t) => events.push(['set', v, t]),
    linearRampToValueAtTime: (v, t) => events.push(['ramp', v, t]),
  };
  return { node: { gain, context: { currentTime } }, events };
}

test('fades follow an equal-power curve and end exactly on the target', () => {
  const { node, events } = fakeGain(1);
  new MusicFader(() => node).ramp(0, 2);
  const ramps = events.filter((e) => e[0] === 'ramp');
  assert.equal(ramps.length, 16);
  assert.deepEqual(ramps.at(-1), ['ramp', 0, 12]);
  assert.ok(ramps.every((e, i) => i === 0 || e[1] <= ramps[i - 1][1]), 'fade out never rises');
  // Equal power: still loud halfway through, unlike a linear fade.
  assert.ok(ramps[7][1] > 0.6);
});

test('a fade in can start from silence regardless of the current level', () => {
  const { node, events } = fakeGain(1);
  new MusicFader(() => node).ramp(1, 1, { from: 0 });
  assert.deepEqual(events.slice(0, 2), [['cancel', 10], ['set', 0, 10]]);
  assert.deepEqual(events.at(-1), ['ramp', 1, 11]);
  assert.ok(events[2][1] > 0 && events[2][1] < 0.2);
});

test('zero-length fades jump straight to the value, and no audio graph is a no-op', async () => {
  const { node, events } = fakeGain(0.4);
  new MusicFader(() => node).set(1);
  assert.deepEqual(events.at(-1), ['set', 1, 10]);
  assert.equal(events.filter((e) => e[0] === 'ramp').length, 0);
  await new MusicFader(() => undefined).ramp(0, 3);
});
