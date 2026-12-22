// Pure, deterministic simulation for Scoper Panzer. No DOM, no timers, no randomness outside `state.rng`.

export const WORLD_W = 1600;
export const WORLD_H = 1000;
export const VIEW_W = 960;
export const VIEW_H = 600;
export const SIM_HZ = 60;

export const PLAYER_RADIUS = 17;
export const PLAYER_SPEED = 210;
export const PLAYER_BULLET_SPEED = 640;
export const RELOAD_TIME = 0.36;
export const RAPID_RELOAD_TIME = 0.16;
export const RAPID_TIME = 6;
export const SPOT_RANGE = 470;
export const SPOT_HALF_ANGLE = 0.46;
export const SPOT_HOLD = 1.5;
export const PULSE_RADIUS = 500;
export const PULSE_HOLD = 3.5;
export const PULSE_COOLDOWN = 5;
export const PULSE_SHIELD_RADIUS = 170;

export type Difficulty = 'ricognizione' | 'standard' | 'assalto';
export type EnemyKind = 'scout' | 'panzer' | 'corazzato';
export type PickupKind = 'heal' | 'flare' | 'rapid';
export type WavePhase = 'spawning' | 'active' | 'intermission';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Obstacle {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  from: 'player' | 'enemy';
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  angle: number;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  score: number;
  revealed: boolean;
  reveal: number;
  fireCooldown: number;
  hitFlash: number;
  strafeDir: 1 | -1;
  wanderAngle: number;
  wanderTimer: number;
}

export interface Pickup {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  radius: number;
  life: number;
}

export interface Player {
  x: number;
  y: number;
  radius: number;
  bodyAngle: number;
  turretAngle: number;
  hp: number;
  maxHp: number;
  reload: number;
  invuln: number;
  rapid: number;
  pulseCooldown: number;
}

export interface InputState {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  firing: boolean;
  pulse: boolean;
}

export type SimEventType =
  | 'shot'
  | 'enemyShot'
  | 'hit'
  | 'spark'
  | 'kill'
  | 'hurt'
  | 'pickup'
  | 'pulse'
  | 'reveal'
  | 'wave'
  | 'waveClear'
  | 'gameover';

export interface SimEvent {
  type: SimEventType;
  x?: number;
  y?: number;
  value?: number;
  kind?: string;
}

export interface GameState {
  seed: number;
  rng: number;
  nextId: number;
  difficulty: Difficulty;
  status: 'playing' | 'gameover';
  time: number;
  player: Player;
  bullets: Bullet[];
  enemies: Enemy[];
  pickups: Pickup[];
  obstacles: Obstacle[];
  wave: number;
  wavePhase: WavePhase;
  spawnQueue: EnemyKind[];
  spawnTimer: number;
  intermission: number;
  score: number;
  combo: number;
  comboTimer: number;
  kills: number;
  shots: number;
  hitsTaken: number;
  events: SimEvent[];
}

interface DifficultySpec {
  hp: number;
  enemySpeed: number;
  enemyFire: number;
  waveBase: number;
}

interface EnemySpec {
  hp: number;
  speed: number;
  radius: number;
  fireInterval: number;
  shotSpeed: number;
  score: number;
  range: number;
  preferred: number;
}

const DIFFICULTY: Record<Difficulty, DifficultySpec> = {
  ricognizione: { hp: 5, enemySpeed: 0.85, enemyFire: 1.25, waveBase: 2 },
  standard: { hp: 4, enemySpeed: 1, enemyFire: 1, waveBase: 3 },
  assalto: { hp: 3, enemySpeed: 1.15, enemyFire: 0.8, waveBase: 4 },
};

const ENEMY_STATS: Record<EnemyKind, EnemySpec> = {
  scout: { hp: 1, speed: 128, radius: 15, fireInterval: 1.5, shotSpeed: 250, score: 100, range: 340, preferred: 190 },
  panzer: { hp: 2, speed: 86, radius: 19, fireInterval: 1.9, shotSpeed: 280, score: 150, range: 430, preferred: 280 },
  corazzato: { hp: 4, speed: 55, radius: 25, fireInterval: 2.4, shotSpeed: 230, score: 300, range: 470, preferred: 330 },
};

// Battlefield cover. The player starts at (800, 510), clear of every obstacle.
export const BASE_OBSTACLES: readonly Obstacle[] = Object.freeze([
  { x: 220, y: 170, w: 190, h: 60 },
  { x: 1190, y: 170, w: 190, h: 60 },
  { x: 220, y: 770, w: 190, h: 60 },
  { x: 1190, y: 770, w: 190, h: 60 },
  { x: 500, y: 350, w: 88, h: 88 },
  { x: 1012, y: 350, w: 88, h: 88 },
  { x: 500, y: 562, w: 88, h: 88 },
  { x: 1012, y: 562, w: 88, h: 88 },
  { x: 760, y: 130, w: 80, h: 58 },
  { x: 760, y: 812, w: 80, h: 58 },
]);

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function rand(state: GameState): number {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Shortest signed angular difference in (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta <= -Math.PI) delta += Math.PI * 2;
  return delta;
}

function turnToward(current: number, target: number, maxStep: number): number {
  const delta = angleDelta(current, target);
  if (Math.abs(delta) <= maxStep) return target;
  return current + Math.sign(delta) * maxStep;
}

export function collidesRect(x: number, y: number, radius: number, rect: Obstacle): boolean {
  const nearestX = clamp(x, rect.x, rect.x + rect.w);
  const nearestY = clamp(y, rect.y, rect.y + rect.h);
  const dx = x - nearestX;
  const dy = y - nearestY;
  return dx * dx + dy * dy < radius * radius;
}

function collidesAny(obstacles: readonly Obstacle[], x: number, y: number, radius: number): boolean {
  for (const obstacle of obstacles) if (collidesRect(x, y, radius, obstacle)) return true;
  return false;
}

export function segmentHitsRect(x1: number, y1: number, x2: number, y2: number, rect: Obstacle): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - rect.x, rect.x + rect.w - x1, y1 - rect.y, rect.y + rect.h - y1];
  for (let i = 0; i < 4; i += 1) {
    const pi = p[i] ?? 0;
    const qi = q[i] ?? 0;
    if (pi === 0) {
      if (qi < 0) return false;
    } else {
      const r = qi / pi;
      if (pi < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

export function hasLineOfSight(obstacles: readonly Obstacle[], x1: number, y1: number, x2: number, y2: number): boolean {
  for (const obstacle of obstacles) if (segmentHitsRect(x1, y1, x2, y2, obstacle)) return false;
  return true;
}

/** True when a world point is inside the player's searchlight cone with clear line of sight. */
export function inSpotlight(state: GameState, x: number, y: number): boolean {
  const player = state.player;
  const dx = x - player.x;
  const dy = y - player.y;
  const distance = Math.hypot(dx, dy);
  if (distance > SPOT_RANGE) return false;
  if (distance > 1) {
    const cos = (dx * Math.cos(player.turretAngle) + dy * Math.sin(player.turretAngle)) / distance;
    if (cos < Math.cos(SPOT_HALF_ANGLE)) return false;
  }
  return hasLineOfSight(state.obstacles, player.x, player.y, x, y);
}

function moveCircle(state: GameState, x: number, y: number, dx: number, dy: number, radius: number): Vec2 {
  let nx = clamp(x + dx, radius, WORLD_W - radius);
  if (collidesAny(state.obstacles, nx, y, radius)) nx = x;
  let ny = clamp(y + dy, radius, WORLD_H - radius);
  if (collidesAny(state.obstacles, nx, ny, radius)) ny = y;
  return { x: nx, y: ny };
}

export function waveComposition(wave: number, difficulty: Difficulty): EnemyKind[] {
  const spec = DIFFICULTY[difficulty];
  const count = spec.waveBase + wave;
  const heavies = wave >= 3 ? Math.min(3, Math.floor((wave - 1) / 2)) : 0;
  const scouts = Math.max(1, Math.round(count * 0.4));
  const list: EnemyKind[] = [];
  let scoutLeft = scouts;
  let panzerLeft = Math.max(0, count - heavies - scouts);
  while (scoutLeft + panzerLeft > 0) {
    if (panzerLeft > 0) {
      list.push('panzer');
      panzerLeft -= 1;
    }
    if (scoutLeft > 0) {
      list.push('scout');
      scoutLeft -= 1;
    }
  }
  for (let i = 0; i < heavies; i += 1) list.push('corazzato');
  return list.slice(0, count);
}

export function createGame(options: { difficulty?: Difficulty; seed?: number } = {}): GameState {
  const difficulty: Difficulty = options.difficulty ?? 'standard';
  const spec = DIFFICULTY[difficulty];
  const seed = (options.seed ?? 20261222) >>> 0;
  const state: GameState = {
    seed,
    rng: seed,
    nextId: 1,
    difficulty,
    status: 'playing',
    time: 0,
    player: {
      x: WORLD_W / 2,
      y: WORLD_H / 2 + 10,
      radius: PLAYER_RADIUS,
      bodyAngle: 0,
      turretAngle: 0,
      hp: spec.hp,
      maxHp: spec.hp,
      reload: 0,
      invuln: 0,
      rapid: 0,
      pulseCooldown: 0,
    },
    bullets: [],
    enemies: [],
    pickups: [],
    obstacles: BASE_OBSTACLES.map(obstacle => ({ ...obstacle })),
    wave: 0,
    wavePhase: 'spawning',
    spawnQueue: [],
    spawnTimer: 0,
    intermission: 0,
    score: 0,
    combo: 0,
    comboTimer: 0,
    kills: 0,
    shots: 0,
    hitsTaken: 0,
    events: [],
  };
  startWave(state, 1, false);
  return state;
}

function startWave(state: GameState, wave: number, announce: boolean): void {
  state.wave = wave;
  const queue = waveComposition(wave, state.difficulty);
  // Deterministic shuffle so scouts, panzers and heavies arrive mixed.
  for (let i = queue.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand(state) * (i + 1));
    const a = queue[i] ?? 'panzer';
    const b = queue[j] ?? 'panzer';
    queue[i] = b;
    queue[j] = a;
  }
  state.wavePhase = 'spawning';
  state.spawnQueue = queue;
  state.spawnTimer = wave === 1 ? 0.5 : 0.4;
  state.intermission = 0;
  if (announce) state.events.push({ type: 'wave', value: wave });
}

/** Spawns an enemy directly. Useful for tests and scripted waves. */
export function spawnEnemy(state: GameState, kind: EnemyKind, x: number, y: number): Enemy {
  const spec = ENEMY_STATS[kind];
  const enemy: Enemy = {
    id: state.nextId,
    kind,
    x,
    y,
    anchorX: x,
    anchorY: y,
    angle: 0,
    hp: spec.hp,
    maxHp: spec.hp,
    radius: spec.radius,
    speed: spec.speed,
    score: spec.score,
    revealed: false,
    reveal: 0,
    fireCooldown: 0.8 + rand(state) * 0.8,
    hitFlash: 0,
    strafeDir: rand(state) < 0.5 ? -1 : 1,
    wanderAngle: rand(state) * Math.PI * 2,
    wanderTimer: 0.6 + rand(state) * 1.8,
  };
  state.nextId += 1;
  state.enemies.push(enemy);
  return enemy;
}

export function revealEnemy(state: GameState, enemy: Enemy, seconds: number): void {
  const wasHidden = !enemy.revealed;
  enemy.revealed = true;
  enemy.reveal = Math.max(enemy.reveal, seconds);
  if (wasHidden) {
    enemy.fireCooldown = Math.max(enemy.fireCooldown, 0.7);
    state.events.push({ type: 'reveal', x: enemy.x, y: enemy.y, kind: enemy.kind });
  }
}

function findSpawn(state: GameState): Vec2 {
  const player = state.player;
  for (let i = 0; i < 48; i += 1) {
    const angle = rand(state) * Math.PI * 2;
    const distance = 430 + rand(state) * 280;
    const x = clamp(player.x + Math.cos(angle) * distance, 60, WORLD_W - 60);
    const y = clamp(player.y + Math.sin(angle) * distance, 60, WORLD_H - 60);
    if (Math.hypot(x - player.x, y - player.y) < 380) continue;
    if (collidesAny(state.obstacles, x, y, 34)) continue;
    if (state.enemies.some(enemy => Math.hypot(enemy.x - x, enemy.y - y) < 70)) continue;
    return { x, y };
  }
  const fallback: Vec2[] = [
    { x: 90, y: 90 },
    { x: WORLD_W - 90, y: 90 },
    { x: 90, y: WORLD_H - 90 },
    { x: WORLD_W - 90, y: WORLD_H - 90 },
  ];
  for (const point of fallback) {
    if (!collidesAny(state.obstacles, point.x, point.y, 34) && Math.hypot(point.x - player.x, point.y - player.y) > 260) return point;
  }
  return { x: 90, y: 90 };
}

function spawnPickup(state: GameState, kind: PickupKind, x: number, y: number): void {
  const pickup: Pickup = { id: state.nextId, kind, x: clamp(x, 30, WORLD_W - 30), y: clamp(y, 30, WORLD_H - 30), radius: 15, life: 14 };
  state.nextId += 1;
  state.pickups.push(pickup);
}

function firePulse(state: GameState): void {
  const player = state.player;
  player.pulseCooldown = PULSE_COOLDOWN;
  state.events.push({ type: 'pulse', x: player.x, y: player.y });
  for (const enemy of state.enemies) {
    if (Math.hypot(enemy.x - player.x, enemy.y - player.y) <= PULSE_RADIUS) revealEnemy(state, enemy, PULSE_HOLD);
  }
  for (let i = state.bullets.length - 1; i >= 0; i -= 1) {
    const bullet = state.bullets[i];
    if (!bullet || bullet.from !== 'enemy') continue;
    if (Math.hypot(bullet.x - player.x, bullet.y - player.y) <= PULSE_SHIELD_RADIUS) {
      state.events.push({ type: 'spark', x: bullet.x, y: bullet.y });
      state.bullets.splice(i, 1);
    }
  }
}

function killEnemy(state: GameState, index: number, enemy: Enemy): void {
  state.enemies.splice(index, 1);
  state.kills += 1;
  state.combo = Math.min(9, state.combo + 1);
  state.comboTimer = 4;
  const multiplier = Math.min(5, Math.max(1, state.combo));
  const gained = enemy.score * multiplier;
  state.score += gained;
  state.events.push({ type: 'kill', x: enemy.x, y: enemy.y, value: gained, kind: enemy.kind });
  const roll = rand(state);
  let kind: PickupKind | null = null;
  if (roll < 0.1) kind = state.player.hp < state.player.maxHp ? 'heal' : null;
  else if (roll < 0.18) kind = 'flare';
  else if (roll < 0.27) kind = 'rapid';
  if (kind) spawnPickup(state, kind, enemy.x, enemy.y);
}

function updatePlayer(state: GameState, input: InputState, step: number): void {
  const player = state.player;
  if (player.reload > 0) player.reload = Math.max(0, player.reload - step);
  if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - step);
  if (player.rapid > 0) player.rapid = Math.max(0, player.rapid - step);
  if (player.pulseCooldown > 0) player.pulseCooldown = Math.max(0, player.pulseCooldown - step);

  if (Number.isFinite(input.aimX) && Number.isFinite(input.aimY)) {
    const ax = input.aimX - player.x;
    const ay = input.aimY - player.y;
    if (ax * ax + ay * ay > 4) player.turretAngle = Math.atan2(ay, ax);
  }

  let mx = clamp(Number.isFinite(input.moveX) ? input.moveX : 0, -1, 1);
  let my = clamp(Number.isFinite(input.moveY) ? input.moveY : 0, -1, 1);
  const magnitude = Math.hypot(mx, my);
  if (magnitude > 1) {
    mx /= magnitude;
    my /= magnitude;
  }
  if (magnitude > 0.05) {
    const moved = moveCircle(state, player.x, player.y, mx * PLAYER_SPEED * step, my * PLAYER_SPEED * step, player.radius);
    player.x = moved.x;
    player.y = moved.y;
    player.bodyAngle = turnToward(player.bodyAngle, Math.atan2(my, mx), 12 * step);
  }

  if (input.firing && player.reload <= 0) {
    const cos = Math.cos(player.turretAngle);
    const sin = Math.sin(player.turretAngle);
    state.bullets.push({
      x: player.x + cos * 26,
      y: player.y + sin * 26,
      vx: cos * PLAYER_BULLET_SPEED,
      vy: sin * PLAYER_BULLET_SPEED,
      radius: 7,
      life: 1.5,
      from: 'player',
    });
    player.reload = player.rapid > 0 ? RAPID_RELOAD_TIME : RELOAD_TIME;
    state.shots += 1;
    state.events.push({ type: 'shot', x: player.x + cos * 26, y: player.y + sin * 26 });
  }

  if (input.pulse && player.pulseCooldown <= 0) firePulse(state);
}

function updateEnemies(state: GameState, step: number): void {
  const player = state.player;
  const spec = DIFFICULTY[state.difficulty];
  for (const enemy of state.enemies) {
    if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - step);
    if (enemy.reveal > 0) {
      enemy.reveal = Math.max(0, enemy.reveal - step);
      if (enemy.reveal === 0) enemy.revealed = false;
    }
    if (inSpotlight(state, enemy.x, enemy.y)) revealEnemy(state, enemy, SPOT_HOLD);

    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    const distance = Math.hypot(dx, dy) || 1;

    if (!enemy.revealed) {
      enemy.wanderTimer -= step;
      if (enemy.wanderTimer <= 0) {
        enemy.wanderTimer = 1.2 + rand(state) * 2.2;
        enemy.wanderAngle = rand(state) * Math.PI * 2;
      }
      const speed = enemy.speed * 0.26;
      const moved = moveCircle(state, enemy.x, enemy.y, Math.cos(enemy.wanderAngle) * speed * step, Math.sin(enemy.wanderAngle) * speed * step, enemy.radius);
      const blocked = moved.x === enemy.x && moved.y === enemy.y;
      if (blocked) {
        enemy.wanderAngle += Math.PI + (rand(state) - 0.5) * 1.6;
      } else if (Math.hypot(moved.x - enemy.anchorX, moved.y - enemy.anchorY) > 130) {
        enemy.wanderAngle = Math.atan2(enemy.anchorY - enemy.y, enemy.anchorX - enemy.x);
      }
      enemy.x = moved.x;
      enemy.y = moved.y;
      enemy.angle = turnToward(enemy.angle, Math.atan2(dy, dx), 2.5 * step);
      enemy.fireCooldown = Math.max(0, enemy.fireCooldown - step * 0.5);
      continue;
    }

    const stats = ENEMY_STATS[enemy.kind];
    enemy.angle = Math.atan2(dy, dx);
    const speed = enemy.speed * spec.enemySpeed;
    const ux = dx / distance;
    const uy = dy / distance;
    let vx = 0;
    let vy = 0;
    if (distance > stats.preferred + 36) {
      vx = ux * speed;
      vy = uy * speed;
    } else if (distance < stats.preferred - 46) {
      vx = -ux * speed * 0.85;
      vy = -uy * speed * 0.85;
    } else {
      vx = -uy * speed * 0.55 * enemy.strafeDir;
      vy = ux * speed * 0.55 * enemy.strafeDir;
    }
    let moved = moveCircle(state, enemy.x, enemy.y, vx * step, vy * step, enemy.radius);
    if (moved.x === enemy.x && moved.y === enemy.y) {
      // Slide sideways around cover instead of stalling behind a wall.
      const side = distance > stats.preferred ? enemy.strafeDir : 1;
      const slideX = -uy * speed * 0.8 * side;
      const slideY = ux * speed * 0.8 * side;
      moved = moveCircle(state, enemy.x, enemy.y, slideX * step, slideY * step, enemy.radius);
      if (moved.x === enemy.x && moved.y === enemy.y) enemy.strafeDir = enemy.strafeDir === 1 ? -1 : 1;
    }
    enemy.x = moved.x;
    enemy.y = moved.y;

    enemy.fireCooldown -= step;
    if (enemy.fireCooldown <= 0 && distance <= stats.range && hasLineOfSight(state.obstacles, enemy.x, enemy.y, player.x, player.y)) {
      enemy.fireCooldown = stats.fireInterval * spec.enemyFire * (0.85 + rand(state) * 0.3);
      const base = Math.atan2(dy, dx);
      const offsets = enemy.kind === 'corazzato' ? [-0.2, 0, 0.2] : [0];
      for (const offset of offsets) {
        const angle = base + offset;
        state.bullets.push({
          x: enemy.x + Math.cos(angle) * (enemy.radius + 6),
          y: enemy.y + Math.sin(angle) * (enemy.radius + 6),
          vx: Math.cos(angle) * stats.shotSpeed,
          vy: Math.sin(angle) * stats.shotSpeed,
          radius: 6,
          life: 4,
          from: 'enemy',
        });
      }
      state.events.push({ type: 'enemyShot', x: enemy.x, y: enemy.y });
    }
  }
}

function updateBullets(state: GameState, step: number): void {
  for (let i = state.bullets.length - 1; i >= 0; i -= 1) {
    const bullet = state.bullets[i];
    if (!bullet) continue;
    bullet.x += bullet.vx * step;
    bullet.y += bullet.vy * step;
    bullet.life -= step;
    if (bullet.life <= 0 || bullet.x < -20 || bullet.x > WORLD_W + 20 || bullet.y < -20 || bullet.y > WORLD_H + 20) {
      state.bullets.splice(i, 1);
      continue;
    }
    if (collidesAny(state.obstacles, bullet.x, bullet.y, bullet.radius)) {
      state.events.push({ type: 'spark', x: bullet.x, y: bullet.y });
      state.bullets.splice(i, 1);
      continue;
    }
    if (bullet.from === 'player') {
      let hit = false;
      for (let j = state.enemies.length - 1; j >= 0; j -= 1) {
        const enemy = state.enemies[j];
        if (!enemy) continue;
        if (Math.hypot(enemy.x - bullet.x, enemy.y - bullet.y) <= enemy.radius + bullet.radius) {
          enemy.hp -= 1;
          enemy.hitFlash = 0.14;
          hit = true;
          if (enemy.hp <= 0) killEnemy(state, j, enemy);
          else state.events.push({ type: 'hit', x: bullet.x, y: bullet.y, kind: enemy.kind });
          break;
        }
      }
      if (hit) state.bullets.splice(i, 1);
    } else {
      const player = state.player;
      if (Math.hypot(player.x - bullet.x, player.y - bullet.y) <= player.radius + bullet.radius) {
        state.bullets.splice(i, 1);
        if (player.invuln <= 0) {
          player.hp -= 1;
          player.invuln = 1.4;
          state.hitsTaken += 1;
          state.events.push({ type: 'hurt', x: player.x, y: player.y, value: player.hp });
          if (player.hp <= 0) {
            player.hp = 0;
            state.status = 'gameover';
            state.events.push({ type: 'gameover', value: state.score });
          }
        }
      }
    }
  }
}

function updatePickups(state: GameState, step: number): void {
  const player = state.player;
  for (let i = state.pickups.length - 1; i >= 0; i -= 1) {
    const pickup = state.pickups[i];
    if (!pickup) continue;
    pickup.life -= step;
    if (pickup.life <= 0) {
      state.pickups.splice(i, 1);
      continue;
    }
    if (Math.hypot(pickup.x - player.x, pickup.y - player.y) > player.radius + pickup.radius + 2) continue;
    state.pickups.splice(i, 1);
    if (pickup.kind === 'heal') {
      if (player.hp < player.maxHp) player.hp += 1;
      else state.score += 50;
    } else if (pickup.kind === 'rapid') {
      player.rapid = RAPID_TIME;
    } else {
      for (const enemy of state.enemies) revealEnemy(state, enemy, 4);
    }
    state.score += 25;
    state.events.push({ type: 'pickup', kind: pickup.kind, x: pickup.x, y: pickup.y });
  }
}

function updateWave(state: GameState, step: number): void {
  if (state.wavePhase === 'spawning') {
    state.spawnTimer -= step;
    while (state.spawnTimer <= 0 && state.spawnQueue.length > 0) {
      const kind = state.spawnQueue.shift();
      if (!kind) break;
      const point = findSpawn(state);
      const enemy = spawnEnemy(state, kind, point.x, point.y);
      enemy.fireCooldown = 0.7 + rand(state) * 0.6;
      state.spawnTimer += 0.6;
    }
    if (state.spawnQueue.length === 0 && state.spawnTimer <= 0) state.wavePhase = 'active';
  } else if (state.wavePhase === 'active') {
    if (state.enemies.length === 0 && state.spawnQueue.length === 0) {
      const bonus = 200 * state.wave;
      state.score += bonus;
      state.events.push({ type: 'waveClear', value: bonus });
      state.wavePhase = 'intermission';
      state.intermission = 2.8;
    }
  } else {
    state.intermission -= step;
    if (state.intermission <= 0) {
      const next = state.wave + 1;
      const player = state.player;
      if (player.hp < player.maxHp) player.hp += 1;
      startWave(state, next, true);
    }
  }
}

/** Advances the simulation by `dt` seconds (the fixed-step loop supplies 1/60). */
export function stepGame(state: GameState, input: InputState, dt: number): void {
  if (state.status !== 'playing') return;
  const step = clamp(dt, 0, 0.05);
  if (step <= 0) return;
  state.time += step;
  updatePlayer(state, input, step);
  updateEnemies(state, step);
  updateBullets(state, step);
  if (state.status !== 'playing') return;
  updatePickups(state, step);
  updateWave(state, step);
  if (state.comboTimer > 0) {
    state.comboTimer -= step;
    if (state.comboTimer <= 0) state.combo = 0;
  }
}

/** Returns and clears queued simulation events (audio, particles, HUD banners). */
export function drainEvents(state: GameState): SimEvent[] {
  if (state.events.length === 0) return [];
  return state.events.splice(0, state.events.length);
}

export function enemiesRemaining(state: GameState): number {
  return state.enemies.length + state.spawnQueue.length;
}

export function isDifficulty(value: unknown): value is Difficulty {
  return value === 'ricognizione' || value === 'standard' || value === 'assalto';
}

export function playerMaxHp(difficulty: Difficulty): number {
  return DIFFICULTY[difficulty].hp;
}
