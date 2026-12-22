import test from 'node:test';
import assert from 'node:assert/strict';
import { createScoperSettings } from '../dist/js/settings.js';
import { GAME_ID, registerScoperProfile } from '../dist/js/profile.js';
import { SETTINGS_DEFAULTS } from '../vendor/videogames-kit/src/index.js';

registerScoperProfile();

const KEY = 'ag-games:scoper-panzer:settings:v1';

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

test('settings defaults match the kit plus the Scoper profile', () => {
  const storage = fakeStorage();
  const settings = createScoperSettings(GAME_ID, { storage, onError: () => {} });
  assert.deepEqual(settings.getSnapshot(), { ...SETTINGS_DEFAULTS, difficulty: 'standard' });
  assert.equal(settings.status, 'empty');
  assert.equal(Object.isFrozen(settings.getSnapshot()), true);
});

test('colorblind theme persists and survives reload (consumer fix for kit limitation)', () => {
  const storage = fakeStorage();
  const errors = [];
  const settings = createScoperSettings(GAME_ID, { storage, onError: (error, operation) => errors.push([error, operation]) });
  const updates = [];
  const off = settings.subscribe(() => updates.push(settings.getSnapshot().theme));

  const next = settings.update({ theme: 'colorblind' });
  assert.equal(next.theme, 'colorblind');
  assert.equal(settings.status, 'persistent');
  assert.deepEqual(errors, []);
  assert.deepEqual(updates, ['colorblind']);
  assert.equal(JSON.parse(storage.data.get(KEY)).data.theme, 'colorblind');

  const reopened = createScoperSettings(GAME_ID, { storage, onError: () => {} });
  assert.equal(reopened.getSnapshot().theme, 'colorblind');
  assert.equal(reopened.status, 'persistent');

  sameValue(settings.update({ theme: 'colorblind' }));
  assert.equal(updates.length, 1, 'no notification when the value is unchanged');

  off();
  settings.update({ theme: 'dark' });
  assert.equal(updates.length, 1, 'unsubscribed listener is not called');
});

function sameValue(snapshot) {
  assert.ok(snapshot);
}

test('invalid settings patches are rejected and leave the snapshot unchanged', () => {
  const storage = fakeStorage();
  const settings = createScoperSettings(GAME_ID, { storage });
  settings.update({ theme: 'colorblind' });
  assert.throws(() => settings.update({ theme: 'neon' }), /Unknown setting or invalid value/);
  assert.throws(() => settings.update({ difficulty: 'impossibile' }), /Unknown setting or invalid value/);
  assert.throws(() => settings.update({ muted: 'yes' }), /Unknown setting or invalid value/);
  assert.throws(() => settings.update(null), /Invalid settings patch/);
  assert.equal(settings.getSnapshot().theme, 'colorblind');
  assert.equal(JSON.parse(storage.data.get(KEY)).data.theme, 'colorblind');
});

test('legacy settings migrate including colorblind theme and retain the old key', () => {
  const storage = fakeStorage({
    scoper_panzer_settings: JSON.stringify({
      language: 'en',
      sound: false,
      music: false,
      difficulty: 'assalto',
      theme: 'colorblind',
    }),
  });
  const errors = [];
  const settings = createScoperSettings(GAME_ID, { storage, onError: (error, operation) => errors.push([error, operation]) });
  const snapshot = settings.getSnapshot();
  assert.equal(snapshot.language, 'en');
  assert.equal(snapshot.effects, false);
  assert.equal(snapshot.music, false);
  assert.equal(snapshot.difficulty, 'assalto');
  assert.equal(snapshot.theme, 'colorblind');
  assert.equal(settings.status, 'persistent');
  assert.deepEqual(errors, []);
  assert.equal(storage.data.has('scoper_panzer_settings'), true);
  assert.equal(JSON.parse(storage.data.get(KEY)).data.theme, 'colorblind');
});

test('future settings version is never overwritten', () => {
  const future = JSON.stringify({ version: 2, data: { theme: 'colorblind' } });
  const storage = fakeStorage({ [KEY]: future });
  const settings = createScoperSettings(GAME_ID, { storage, onError: () => {} });
  assert.equal(settings.status, 'future');
  assert.deepEqual(settings.getSnapshot(), { ...SETTINGS_DEFAULTS, difficulty: 'standard' });
  assert.throws(() => settings.update({ theme: 'colorblind' }), RangeError);
  assert.equal(storage.data.get(KEY), future);
});

test('unavailable storage falls back to memory and reports the read error', () => {
  const errors = [];
  const failing = {
    getItem() {
      throw new Error('storage unavailable');
    },
    setItem() {
      throw new Error('storage unavailable');
    },
  };
  const settings = createScoperSettings(GAME_ID, { storage: failing, onError: (error, operation) => errors.push(operation) });
  assert.equal(settings.status, 'memory');
  settings.update({ theme: 'colorblind' });
  assert.equal(settings.getSnapshot().theme, 'colorblind');
  assert.equal(settings.status, 'memory');
  assert.ok(errors.includes('read'));
  assert.ok(errors.includes('write'));
});

test('reset restores defaults', () => {
  const storage = fakeStorage();
  const settings = createScoperSettings(GAME_ID, { storage, onError: () => {} });
  settings.update({ theme: 'colorblind', muted: true });
  const reset = settings.reset();
  assert.equal(reset.theme, 'system');
  assert.equal(reset.muted, false);
  assert.equal(reset.difficulty, 'standard');
});
