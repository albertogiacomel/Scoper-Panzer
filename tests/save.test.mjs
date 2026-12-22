import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgressStore, isProgress, mergeProgress, PROGRESS_VERSION } from '../dist/js/save.js';

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
}

function throwingStorage() {
  const error = new Error('storage unavailable');
  return {
    getItem() {
      throw error;
    },
    setItem() {
      throw error;
    },
  };
}

const KEY = `ag-games:scoper-panzer:progress:v${PROGRESS_VERSION}`;

test('progress store uses the versioned kit key and persists rounds', () => {
  const storage = fakeStorage();
  const errors = [];
  const store = createProgressStore({ storage, onError: (error, operation) => errors.push([error, operation]) });
  const initial = store.load();
  assert.deepEqual(initial, { bestScore: 0, bestWave: 0, runs: 0 });
  assert.equal(store.status, 'empty');
  assert.equal(errors.length, 0);

  const saved = store.save({ bestScore: 450, bestWave: 2, runs: 1 });
  assert.equal(saved, true);
  assert.equal(store.status, 'persistent');
  assert.equal(storage.data.get(KEY), JSON.stringify({ version: 1, data: { bestScore: 450, bestWave: 2, runs: 1 } }));

  const reopened = createProgressStore({ storage });
  assert.deepEqual(reopened.load(), { bestScore: 450, bestWave: 2, runs: 1 });
  assert.equal(reopened.status, 'persistent');
});

test('progress falls back to memory honestly when storage throws', () => {
  const errors = [];
  const store = createProgressStore({ storage: throwingStorage(), onError: (error, operation) => errors.push(operation) });
  assert.deepEqual(store.load(), { bestScore: 0, bestWave: 0, runs: 0 });
  assert.equal(store.status, 'memory');
  assert.ok(errors.includes('read'));

  assert.equal(store.save({ bestScore: 300, bestWave: 3, runs: 2 }), false);
  assert.equal(store.status, 'memory');
  assert.deepEqual(store.load(), { bestScore: 300, bestWave: 3, runs: 2 }, 'in-session progress survives in memory');
  assert.ok(errors.includes('write'));
});

test('invalid saves are reported and replaced on next write', () => {
  const storage = fakeStorage({ [KEY]: '{not json' });
  const errors = [];
  const store = createProgressStore({ storage, onError: (error, operation) => errors.push(operation) });
  assert.deepEqual(store.load(), { bestScore: 0, bestWave: 0, runs: 0 });
  assert.equal(store.status, 'invalid');
  assert.ok(errors.includes('decode'));

  assert.equal(store.save({ bestScore: 100, bestWave: 1, runs: 1 }), true);
  assert.equal(store.status, 'persistent');
  assert.equal(JSON.parse(storage.data.get(KEY)).data.bestScore, 100);

  const badShape = fakeStorage({ [KEY]: JSON.stringify({ version: 1, data: { bestScore: 10, bestWave: 1 } }) });
  const second = createProgressStore({ storage: badShape, onError: () => {} });
  assert.deepEqual(second.load(), { bestScore: 0, bestWave: 0, runs: 0 });
  assert.equal(second.status, 'invalid');
});

test('saves from a newer version are never overwritten', () => {
  const future = JSON.stringify({ version: 2, data: { bestScore: 9999, bestWave: 9, runs: 10, extra: true } });
  const storage = fakeStorage({ [KEY]: future });
  const errors = [];
  const store = createProgressStore({ storage, onError: (error, operation) => errors.push(operation) });
  assert.deepEqual(store.load(), { bestScore: 0, bestWave: 0, runs: 0 });
  assert.equal(store.status, 'future');
  assert.ok(errors.includes('decode'));
  assert.throws(() => store.save({ bestScore: 5, bestWave: 1, runs: 1 }), RangeError);
  assert.equal(storage.data.get(KEY), future, 'future payload stays byte-identical');
  assert.equal(store.status, 'future');
});

test('legacy plain best score migrates once and keeps the old key', () => {
  const storage = fakeStorage({ scoper_panzer_best: '1234' });
  const store = createProgressStore({ storage });
  assert.deepEqual(store.load(), { bestScore: 1234, bestWave: 1, runs: 1 });
  assert.equal(store.status, 'persistent');
  assert.equal(storage.data.get('scoper_panzer_best'), '1234');
  assert.deepEqual(JSON.parse(storage.data.get(KEY)), { version: 1, data: { bestScore: 1234, bestWave: 1, runs: 1 } });

  const reopened = createProgressStore({ storage });
  assert.deepEqual(reopened.load(), { bestScore: 1234, bestWave: 1, runs: 1 });
  assert.equal(reopened.status, 'persistent');
});

test('garbage legacy values do not poison progress', () => {
  const storage = fakeStorage({ scoper_panzer_best: 'not-a-number' });
  const store = createProgressStore({ storage, onError: () => {} });
  assert.deepEqual(store.load(), { bestScore: 0, bestWave: 1, runs: 1 });
});

test('isProgress only accepts non-negative safe integers with the exact shape', () => {
  assert.ok(isProgress({ bestScore: 0, bestWave: 0, runs: 0 }));
  assert.ok(!isProgress(null));
  assert.ok(!isProgress([]));
  assert.ok(!isProgress({ bestScore: 1, bestWave: 1 }));
  assert.ok(!isProgress({ bestScore: 1, bestWave: 1, runs: 1, extra: 1 }));
  assert.ok(!isProgress({ bestScore: 1.5, bestWave: 1, runs: 1 }));
  assert.ok(!isProgress({ bestScore: -1, bestWave: 1, runs: 1 }));
  assert.ok(!isProgress({ bestScore: '4', bestWave: 1, runs: 1 }));
});

test('mergeProgress keeps maxima, counts runs and flags new records', () => {
  const empty = { bestScore: 0, bestWave: 0, runs: 0 };
  const first = mergeProgress(empty, { score: 0, wave: 1, kills: 0 });
  assert.deepEqual(first.next, { bestScore: 0, bestWave: 1, runs: 1 });
  assert.equal(first.newRecord, false, 'zero score is not a record');

  const second = mergeProgress(first.next, { score: 450, wave: 2, kills: 5 });
  assert.deepEqual(second.next, { bestScore: 450, bestWave: 2, runs: 2 });
  assert.equal(second.newRecord, true);

  const tie = mergeProgress(second.next, { score: 450, wave: 4, kills: 9 });
  assert.deepEqual(tie.next, { bestScore: 450, bestWave: 4, runs: 3 });
  assert.equal(tie.newRecord, false, 'tying the best is not a new record');

  const lower = mergeProgress(tie.next, { score: 120.9, wave: 1.8, kills: 2 });
  assert.deepEqual(lower.next, { bestScore: 450, bestWave: 4, runs: 4 });
  assert.equal(lower.newRecord, false);

  const messy = mergeProgress(lower.next, { score: Number.NaN, wave: Number.POSITIVE_INFINITY, kills: 0 });
  assert.deepEqual(messy.next, { bestScore: 450, bestWave: 4, runs: 5 });
});
