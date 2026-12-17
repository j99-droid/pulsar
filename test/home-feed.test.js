import test from 'node:test';
import assert from 'node:assert/strict';
import { selectedChip, applyChip } from '../lib/home-feed.js';

// Mirrors what YouTube returns: "All" is selected and has no endpoint.
const chip = (text, extra = {}) => ({ text, is_selected: false, ...extra });
function fakeFeed(overrides = {}) {
  const calls = [];
  const feed = {
    filter_nodes: { primary_filters: [chip('Custom feed'), chip('All', { is_selected: true }), chip('Gaming')] },
    async applyFilter(name) {
      calls.push(name);
      if (name === 'All') throw new Error('Could not find endpoint for the specified filter');
      if (name === 'Custom feed') throw new Error("Cannot read properties of undefined (reading 'url')");
      return { filtered: name };
    },
    ...overrides,
  };
  return { feed, calls };
}

test('reports which chip YouTube has selected', () => {
  assert.equal(selectedChip(fakeFeed().feed), 'All');
  assert.equal(selectedChip({ filter_nodes: { primary_filters: [{ title: 'Mixes', selected: true }] } }), 'Mixes');
  assert.equal(selectedChip({ filter_nodes: {} }), '');
  assert.equal(selectedChip({ get filter_nodes() { throw new Error('too many chipbars'); } }), '');
});

test('choosing the already-selected "All" chip shows the main feed without calling YouTube', async () => {
  const { feed, calls } = fakeFeed();
  const result = await applyChip(feed, 'All');
  assert.equal(result.feed, feed);
  assert.equal(result.selected, 'All');
  assert.equal(result.error, undefined);
  assert.deepEqual(calls, []);
});

test('no chip means the main feed; another chip loads that topic', async () => {
  const { feed, calls } = fakeFeed();
  assert.equal((await applyChip(feed, '')).feed, feed);
  const gaming = await applyChip(feed, 'Gaming');
  assert.deepEqual(gaming.feed, { filtered: 'Gaming' });
  assert.equal(gaming.selected, 'Gaming');
  assert.deepEqual(calls, ['Gaming']);
});

test('a chip that cannot be loaded falls back to the main feed with an error, not a failure', async () => {
  const { feed } = fakeFeed();
  const result = await applyChip(feed, 'Custom feed');
  assert.equal(result.feed, feed);
  assert.equal(result.selected, 'All');
  assert.match(result.error, /reading 'url'/);
});

test('a chip that loads nothing falls back too', async () => {
  const { feed } = fakeFeed();
  const result = await applyChip(feed, 'Gaming', { usable: (filtered) => filtered.filtered !== 'Gaming' });
  assert.equal(result.feed, feed);
  assert.equal(result.selected, 'All');
  assert.match(result.error, /no videos/);
});
