import test from 'node:test';
import assert from 'node:assert/strict';
import { YtdlpUpdater, newerVersion } from '../lib/ytdlp-updater.js';

// Fake binary: `-U` installs whatever `release` is set to.
function fake({ installed = '2026.10.21', release = '2026.12.12', ...options } = {}) {
  const state = { installed, release, updates: 0, checks: 0 };
  const run = async args => {
    if (args[0] === '--version') return state.installed + '\n';
    if (args[0] === '-U') { state.updates++; state.installed = state.release; return `Updated yt-dlp to stable@${state.release}\n`; }
    throw new Error('unexpected args');
  };
  const latest = async () => { state.checks++; return state.release; };
  return { state, updater: new YtdlpUpdater({ run, latest, ...options }) };
}
const broken = new Error('ERROR: [youtube] abc: Requested format is not available. Use --list-formats');

test('compares yt-dlp versions numerically', () => {
  assert.equal(newerVersion('2026.12.12', '2026.10.21'), true);
  assert.equal(newerVersion('2026.12.12', '2026.12.12'), false);
  assert.equal(newerVersion('2026.12.12.1', '2026.12.12'), true);
  assert.equal(newerVersion('2026.9.1', '2026.10.21'), false);
  assert.equal(newerVersion(null, '2026.10.21'), false);
});

test('check installs a newer release automatically and reports it', async () => {
  let updated = null;
  const { state, updater } = fake({ onUpdated: v => (updated = v) });
  await updater.check();
  assert.equal(state.updates, 1);
  assert.equal(updated, '2026.12.12');
  assert.deepEqual({ ...updater.status(), checkedAt: 0, updatedAt: 0 }, { current: '2026.12.12', latest: '2026.12.12', updateAvailable: false, updating: false, auto: true, checkedAt: 0, updatedAt: 0, error: null });
});

test('with auto-update off, check only reports that an update is available', async () => {
  const { state, updater } = fake({ enabled: () => false });
  await updater.check();
  assert.equal(state.updates, 0);
  assert.equal(updater.status().updateAvailable, true);
  await updater.check({ install: true });
  assert.equal(state.installed, '2026.12.12');
});

test('recover updates once for broken-format errors and shares concurrent attempts', async () => {
  let t = 1e6;
  const { state, updater } = fake({ now: () => t });
  const results = await Promise.all([updater.recover(broken), updater.recover(broken)]);
  assert.deepEqual(results, [true, true]);
  assert.equal(state.updates, 1);
  // Already current: cooldown stops every failing track from re-checking GitHub.
  assert.equal(await updater.recover(broken), false);
  assert.equal(state.checks, 1);
  t += 31 * 60e3;
  assert.equal(await updater.recover(broken), false);
  assert.equal(state.checks, 2);
});

test('recover ignores unrelated errors and respects auto-update off', async () => {
  const { state, updater } = fake();
  assert.equal(await updater.recover(new Error('Video unavailable')), false);
  const off = fake({ enabled: () => false });
  assert.equal(await off.updater.recover(broken), false);
  assert.equal(state.checks + off.state.checks, 0);
});

test('a failed install is surfaced as an error, not a silent success', async () => {
  const { updater } = fake();
  updater.run = async args => (args[0] === '--version' ? '2026.10.21' : 'ERROR: Unable to write to yt-dlp; check permissions');
  await assert.rejects(updater.check(), /permissions/);
  assert.equal(updater.status().updateAvailable, true);
  assert.match(updater.status().error, /permissions/);
});
