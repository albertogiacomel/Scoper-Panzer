import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_OBSTACLES,
  PULSE_COOLDOWN,
  PULSE_RADIUS,
  RELOAD_TIME,
  WORLD_H,
  WORLD_W,
  collidesRect,
  createGame,
  drainEvents,
  enemiesRemaining,
  hasLineOfSight,
  inSpotlight,
  isDifficulty,
  playerMaxHp,
  revealEnemy,
  spawnEnemy,
  stepGame,
  waveComposition,
} from '../dist/js/sim.js';

const DT = 1 / 60;
const STILL = { moveX: 0, moveY: 0, aimX: Number.NaN, aimY: Number.NaN, firing: false, pulse: false };
const input = (patch = {}) => ({ ...STILL, ...patch });

/** A state with enemy spawning and wave timers parked far in the future. */
function quietState(difficulty = 'standard') {
  const state = createGame({ difficulty, seed: 42 });
  state.enemies.length = 0;
  state.spawnQueue = [];
  state.bullets.length = 0;
  state.pickups.length = 0;
  state.wavePhase = 'intermission';
  state.intermission = 999;
  state.events.length = 0;
  return state;
}

function stepN(state, n, frameInput = STILL) {
  for (let i = 0; i < n; i += 1) stepGame(state, frameInput, DT);
}

test('createGame starts a deterministic standard wave with four lives and enemies queued', () => {
  const state = createGame({ difficulty: 'standard', seed: 123 });
  assert.equal(state.status, 'playing');
  assert.equal(state.player.hp, 4);
  assert.equal(state.player.maxHp, 4);
  assert.equal(state.wave, 1);
  assert.equal(state.wavePhase, 'spawning');
  assert.ok(state.spawnQueue.length > 0);
  assert.equal(enemiesRemaining(state), state.enemies.length + state.spawnQueue.length);
  assert.equal(state.obstacles.length, BASE_OBSTACLES.length);
  assert.equal(playerMaxHp('ricognizione'), 5);
  assert.equal(playerMaxHp('assalto'), 3);
  assert.ok(isDifficulty('assalto'));
  assert.ok(!isDifficulty('normale'));
});

test('wave composition scales with wave and difficulty', () => {
  const first = waveComposition(1, 'standard');
  assert.equal(first.length, 4); // waveBase 3 + wave 1
  assert.ok(first.includes('scout') && first.includes('panzer'));
  assert.ok(!first.includes('corazzato'));
  const late = waveComposition(7, 'assalto');
  assert.equal(late.length, 11); // 4 + 7
  assert.equal(late.filter(kind => kind === 'corazzato').length, 3);
  assert.ok(waveComposition(3, 'ricognizione').includes('corazzato'));
  assert.ok(waveComposition(5, 'standard').length > waveComposition(3, 'standard').length);
});

test('simulation is deterministic for the same seed and inputs', () => {
  const play = () => {
    const state = createGame({ difficulty: 'standard', seed: 987654 });
    for (let i = 0; i < 900; i += 1) {
      const angle = i * 0.01;
      const frame = input({
        moveX: Math.cos(i * 0.02),
        moveY: Math.sin(i * 0.02),
        aimX: state.player.x + Math.cos(angle) * 200,
        aimY: state.player.y + Math.sin(angle) * 200,
        firing: i % 3 === 0,
        pulse: i % 180 === 0,
      });
      stepGame(state, frame, DT);
    }
    state.events = [];
    return JSON.stringify(state);
  };
  assert.equal(play(), play());
});

test('player movement respects obstacles and world bounds', () => {
  const state = quietState();
  // Obstacle at (1012, 350, 88, 88). Start well clear and drive right into it.
  state.player.x = 980;
  state.player.y = 400;
  const frame = input({ moveX: 1, moveY: 0 });
  stepN(state, 60, frame);
  assert.ok(state.player.x > 990, `player should approach wall, got ${state.player.x}`);
  assert.ok(state.player.x <= 1012 - state.player.radius + 0.001, `player must stop before the wall, got ${state.player.x}`);
  assert.equal(state.player.y, 400);
  assert.ok(!collidesRect(state.player.x, state.player.y, state.player.radius, state.obstacles[5]));

  // World bounds clamp on the left edge.
  state.player.x = 30;
  state.player.y = 250;
  stepN(state, 30, input({ moveX: -1 }));
  assert.ok(state.player.x >= state.player.radius);
});

test('spotlight requires cone, range and clear line of sight', () => {
  const state = createGame({ difficulty: 'standard', seed: 5 });
  // Behind the obstacle at (1012, 350, 88, 88), looking straight down.
  state.player.x = 1056;
  state.player.y = 250;
  state.player.turretAngle = Math.PI / 2;
  assert.equal(inSpotlight(state, 1056, 500), false, 'obstacle blocks the searchlight');
  assert.equal(inSpotlight(state, 1056, 300), true, 'point in front of the obstacle is lit');
  assert.equal(inSpotlight(state, 1056 + 1012, 250), false, 'target opposite the cone is dark');
  state.player.turretAngle = 0;
  assert.equal(inSpotlight(state, 1256, 250), true);
  assert.equal(hasLineOfSight(state.obstacles, 1056, 250, 1056, 500), false);
  assert.equal(hasLineOfSight(state.obstacles, 1056, 250, 1056, 300), true);

  // Out of range along the cone axis.
  state.player.turretAngle = 0;
  state.player.x = 250;
  state.player.y = 260;
  assert.equal(inSpotlight(state, 250 + 600, 260), false);
});

test('searchlight reveals a hidden panzer in the beam', () => {
  const state = quietState();
  state.player.x = 810;
  state.player.y = 510;
  state.player.turretAngle = 0;
  const enemy = spawnEnemy(state, 'panzer', 1000, 510);
  assert.equal(enemy.revealed, false);
  stepGame(state, input({ aimX: 1200, aimY: 510 }), DT);
  assert.equal(enemy.revealed, true);
  assert.ok(enemy.reveal > 0);
  const events = drainEvents(state);
  assert.ok(events.some(event => event.type === 'reveal'));
  assert.equal(drainEvents(state).length, 0, 'drainEvents clears the queue');
});

test('revealed enemies vanish again after the reveal timer expires', () => {
  const state = quietState();
  state.player.turretAngle = 0;
  const enemy = spawnEnemy(state, 'scout', 1450, 900);
  revealEnemy(state, enemy, 0.12);
  assert.equal(enemy.revealed, true);
  stepN(state, 10);
  assert.equal(enemy.revealed, false);
});

test('shooting a revealed scout destroys it and builds combo score', () => {
  const state = quietState();
  const first = spawnEnemy(state, 'scout', 930, 510);
  const second = spawnEnemy(state, 'scout', 930, 540);
  revealEnemy(state, first, 10);
  revealEnemy(state, second, 10);
  state.events.length = 0;
  let steps = 0;
  while (state.kills < 2 && steps < 300) {
    const target = state.enemies[0] ?? first;
    stepGame(state, input({ aimX: target.x, aimY: target.y, firing: true }), DT);
    steps += 1;
  }
  assert.equal(state.kills, 2, 'both scouts should be destroyed');
  assert.equal(state.enemies.length, 0);
  assert.equal(state.combo, 2);
  assert.equal(state.score, 100 + 200, 'second kill within the combo window is worth double');
  assert.ok(state.comboTimer > 0);
  assert.ok(state.player.reload > 0 && state.player.reload <= RELOAD_TIME, 'reload blocks shots for a short moment');
  const events = drainEvents(state);
  assert.ok(events.some(event => event.type === 'shot'));
  assert.equal(events.filter(event => event.type === 'kill').length, 2);
});

test('combo resets when the window expires', () => {
  const state = quietState();
  const enemy = spawnEnemy(state, 'scout', 930, 510);
  revealEnemy(state, enemy, 10);
  while (state.kills < 1) stepGame(state, input({ aimX: enemy.x, aimY: enemy.y, firing: true }), DT);
  assert.equal(state.combo, 1);
  stepN(state, 260); // > 4 seconds
  assert.equal(state.combo, 0);
});

test('sonar pulse reveals enemies in radius and destroys nearby enemy bullets', () => {
  const state = quietState();
  const enemy = spawnEnemy(state, 'panzer', 810, 810); // 300 below player, outside the beam
  assert.ok(!inSpotlight(state, enemy.x, enemy.y));
  state.bullets.push(
    { x: 910, y: 510, vx: 0, vy: 0, radius: 6, life: 4, from: 'enemy' },
    { x: 1060, y: 510, vx: 0, vy: 0, radius: 6, life: 4, from: 'enemy' },
    { x: 920, y: 520, vx: 0, vy: 0, radius: 7, life: 1.5, from: 'player' },
  );
  state.events.length = 0;
  stepGame(state, input({ pulse: true, aimX: 810 + 300, aimY: 510 }), DT);
  assert.equal(enemy.revealed, true, 'enemy within the sonar radius is revealed');
  assert.equal(enemy.reveal > 3, true);
  assert.equal(state.player.pulseCooldown > PULSE_COOLDOWN - 0.1, true);
  assert.equal(state.bullets.filter(bullet => bullet.from === 'enemy').length, 1, 'only bullets outside the shield survive');
  assert.equal(state.bullets.filter(bullet => bullet.from === 'player').length, 1, 'own shots are untouched');
  const events = drainEvents(state);
  assert.ok(events.some(event => event.type === 'pulse'));
  assert.ok(events.some(event => event.type === 'spark'));

  // Cooldown blocks a second pulse on the next tick.
  const enemy2 = spawnEnemy(state, 'scout', 810, 760);
  stepGame(state, input({ pulse: true }), DT);
  assert.equal(enemy2.revealed, false);
  assert.ok(PULSE_RADIUS >= 300);
});

test('pickups heal, grant rapid fire and reveal every panzer', () => {
  const state = quietState();
  state.player.hp = 1;
  state.pickups.push({ id: 9001, kind: 'heal', x: state.player.x, y: state.player.y, radius: 15, life: 5 });
  stepGame(state, STILL, DT);
  assert.equal(state.player.hp, 2);
  assert.equal(state.pickups.length, 0);

  state.player.hp = state.player.maxHp;
  state.pickups.push({ id: 9002, kind: 'heal', x: state.player.x, y: state.player.y, radius: 15, life: 5 });
  const scoreBefore = state.score;
  stepGame(state, STILL, DT);
  assert.equal(state.player.hp, state.player.maxHp, 'heal at full health converts to score');
  assert.equal(state.score, scoreBefore + 75);
  assert.equal(state.pickups.length, 0);

  state.pickups.push({ id: 9003, kind: 'rapid', x: state.player.x, y: state.player.y, radius: 15, life: 5 });
  stepGame(state, STILL, DT);
  assert.ok(state.player.rapid > 5);
  assert.equal(state.pickups.length, 0);

  const a = spawnEnemy(state, 'scout', 1200, 200);
  const b = spawnEnemy(state, 'corazzato', 400, 800);
  state.pickups.push({ id: 9004, kind: 'flare', x: state.player.x, y: state.player.y, radius: 15, life: 5 });
  stepGame(state, STILL, DT);
  assert.equal(a.revealed, true);
  assert.equal(b.revealed, true);
});

test('pickups expire when left on the field', () => {
  const state = quietState();
  state.pickups.push({ id: 9100, kind: 'rapid', x: 300, y: 300, radius: 15, life: 0.1 });
  stepN(state, 10);
  assert.equal(state.pickups.length, 0);
  assert.equal(state.player.rapid, 0);
});

test('enemy bullets damage once, grant brief invulnerability and can end the run', () => {
  const state = quietState();
  state.player.hp = 2;
  state.player.invuln = 0;
  state.bullets.push(
    { x: state.player.x + 10, y: state.player.y, vx: 0, vy: 0, radius: 6, life: 4, from: 'enemy' },
    { x: state.player.x + 10, y: state.player.y, vx: 0, vy: 0, radius: 6, life: 4, from: 'enemy' },
  );
  stepGame(state, STILL, DT);
  assert.equal(state.player.hp, 1, 'only one bullet lands during the invulnerability window');
  assert.ok(state.player.invuln > 1);
  assert.equal(state.hitsTaken, 1);
  assert.equal(state.bullets.length, 0);
  assert.ok(drainEvents(state).some(event => event.type === 'hurt'));

  // Wait out invulnerability, then deliver the killing blow.
  stepN(state, 100);
  state.bullets.push({ x: state.player.x + 5, y: state.player.y, vx: 0, vy: 0, radius: 6, life: 4, from: 'enemy' });
  stepGame(state, STILL, DT);
  assert.equal(state.player.hp, 0);
  assert.equal(state.status, 'gameover');
  assert.equal(state.hitsTaken, 2);
  const events = drainEvents(state);
  assert.ok(events.some(event => event.type === 'gameover'));
  const frozen = JSON.stringify(state);
  stepN(state, 30, input({ moveX: 1, firing: true }));
  assert.equal(JSON.stringify(state), frozen, 'gameover freezes the simulation');
});

test('clearing a wave grants a bonus and starts the next wave after intermission', () => {
  const state = createGame({ difficulty: 'standard', seed: 11 });
  state.enemies.length = 0;
  state.spawnQueue.length = 0;
  state.wavePhase = 'active';
  state.events.length = 0;
  const before = state.score;
  stepGame(state, STILL, DT);
  assert.equal(state.wavePhase, 'intermission');
  assert.equal(state.score, before + 200);
  assert.ok(drainEvents(state).some(event => event.type === 'waveClear' && event.value === 200));

  // Intermission is 2.8s; healing up by one happens when the next wave begins.
  state.player.hp = 2;
  stepN(state, 180, STILL);
  assert.equal(state.wave, 2);
  assert.equal(state.wavePhase, 'spawning');
  assert.ok(state.spawnQueue.length >= 5);
  assert.equal(state.player.hp, 3);
  assert.ok(drainEvents(state).some(event => event.type === 'wave' && event.value === 2));
});

test('spawning places enemies away from the player and out of obstacles', () => {
  const state = createGame({ difficulty: 'standard', seed: 2024 });
  state.wavePhase = 'spawning';
  state.spawnTimer = 0;
  state.spawnQueue = ['scout', 'panzer', 'corazzato'];
  state.enemies.length = 0;
  let guard = 0;
  while (state.enemies.length < 3 && guard < 600) {
    stepGame(state, STILL, DT);
    guard += 1;
  }
  assert.equal(state.enemies.length, 3);
  for (const enemy of state.enemies) {
    assert.ok(Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) >= 380);
    assert.ok(!BASE_OBSTACLES.some(obstacle => collidesRect(enemy.x, enemy.y, enemy.radius, obstacle)));
    assert.ok(enemy.x >= 0 && enemy.x <= WORLD_W && enemy.y >= 0 && enemy.y <= WORLD_H);
  }
});

test('heavies fire a three-shot spread once revealed', () => {
  const state = quietState();
  state.player.x = 810;
  state.player.y = 510;
  const heavy = spawnEnemy(state, 'corazzato', 1000, 510);
  heavy.fireCooldown = 0.05;
  revealEnemy(state, heavy, 5);
  let guard = 0;
  while (state.bullets.length < 3 && guard < 120) {
    stepGame(state, STILL, DT);
    guard += 1;
  }
  assert.equal(state.bullets.filter(bullet => bullet.from === 'enemy').length, 3);
  const angles = state.bullets.filter(b => b.from === 'enemy').map(b => Math.atan2(b.vy, b.vx));
  assert.ok(Math.max(...angles) - Math.min(...angles) > 0.3, 'spread shots fan out');
});
