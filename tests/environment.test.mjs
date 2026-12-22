// Environment (sector setting) definitions, palette selection and texture hash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENVIRONMENTS, environmentForWave, environmentSurface, fbm, hash2, valueNoise } from '../dist/js/environment.js';

test('six environments with unique ids and complete palettes', () => {
  assert.equal(ENVIRONMENTS.length, 6);
  assert.equal(new Set(ENVIRONMENTS.map(env => env.id)).size, 6);
  for (const env of ENVIRONMENTS) {
    assert.ok(env.name.length > 0, env.id);
    for (const surface of [env.light, env.dark]) {
      for (const key of ['ground', 'groundAlt', 'grid', 'wall', 'wallEdge', 'accent']) {
        assert.match(surface[key], /^#[0-9a-f]{6}$/i, `${env.id}.${key}=${surface[key]}`);
      }
    }
  }
});

test('waves cycle through every environment', () => {
  const ids = [1, 2, 3, 4, 5, 6].map(wave => environmentForWave(wave).id);
  assert.deepEqual(ids, ['deserto', 'montagna', 'mare', 'bosco', 'citta', 'sci-fi']);
  assert.equal(environmentForWave(7).id, 'deserto');
  assert.equal(environmentForWave(12).id, 'sci-fi');
});

test('invalid waves fall back to the first environment', () => {
  assert.equal(environmentForWave(0).id, 'deserto');
  assert.equal(environmentForWave(-4).id, 'deserto');
  assert.equal(environmentForWave(Number.NaN).id, 'deserto');
  assert.equal(environmentForWave(2.7).id, 'montagna');
});

test('surface follows the theme', () => {
  const env = environmentForWave(1);
  assert.equal(environmentSurface(env, false), env.light);
  assert.equal(environmentSurface(env, true), env.dark);
});

test('hash2 is deterministic, seeded and in range', () => {
  assert.equal(hash2(12, 34), hash2(12, 34));
  assert.notEqual(hash2(12, 34), hash2(12, 35));
  assert.notEqual(hash2(12, 34, 1), hash2(12, 34, 2));
  const values = new Set();
  for (let x = 0; x < 20; x += 1) {
    for (let y = 0; y < 20; y += 1) {
      const value = hash2(x, y, 3);
      assert.ok(value >= 0 && value < 1, `hash out of range: ${value}`);
      values.add(value);
    }
  }
  assert.ok(values.size > 390, `hash should spread: ${values.size} distinct of 400`);
});

test('value noise is tileable and in range', () => {
  for (const period of [4, 6]) {
    for (let i = 0; i < 10; i += 1) {
      const x = i * 0.73;
      const y = i * 0.41;
      assert.ok(Math.abs(valueNoise(5, x, y, period) - valueNoise(5, x + period, y, period)) < 1e-9, 'tileable on x');
      assert.ok(Math.abs(valueNoise(5, x, y, period) - valueNoise(5, x, y + period, period)) < 1e-9, 'tileable on y');
    }
  }
  for (let i = 0; i < 100; i += 1) {
    const value = valueNoise(9, i * 0.37, i * 0.91, 6);
    assert.ok(value >= 0 && value <= 1, `value noise out of range: ${value}`);
  }
});

test('fbm is deterministic, normalised and tileable', () => {
  assert.equal(fbm(13, 1.2, 3.4), fbm(13, 1.2, 3.4));
  assert.notEqual(fbm(13, 1.2, 3.4), fbm(14, 1.2, 3.4));
  for (let i = 0; i < 100; i += 1) {
    const value = fbm(13, i * 0.21, i * 0.53);
    assert.ok(value >= 0 && value <= 1, `fbm out of range: ${value}`);
  }
  assert.ok(Math.abs(fbm(13, 0.5, 0.5) - fbm(13, 6.5, 0.5)) < 1e-9, 'fbm should tile every base period');
});
