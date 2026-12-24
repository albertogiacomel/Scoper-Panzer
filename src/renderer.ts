// Canvas renderer for Scope Panzer. Reads its palette from semantic CSS variables on the canvas.
import {
  VIEW_W,
  VIEW_H,
  WORLD_W,
  WORLD_H,
  SPOT_RANGE,
  SPOT_HALF_ANGLE,
  PULSE_RADIUS,
  PULSE_SHIELD_RADIUS,
  PULSE_COOLDOWN,
  type Enemy,
  type EnemyKind,
  type GameState,
  type Obstacle,
  type SimEvent,
  type PickupKind,
} from './sim.js';
import {
  ENVIRONMENTS,
  environmentForWave,
  environmentSurface,
  fbm,
  hash2,
  type Environment,
  type EnvironmentSurface,
} from './environment.js';

export interface Palette {
  ground: string;
  groundAlt: string;
  grid: string;
  ink: string;
  muted: string;
  wall: string;
  wallEdge: string;
  accent: string;
  light: string;
  danger: string;
  good: string;
  shadow: string;
  panel: string;
  player: string;
  scout: string;
  panzer: string;
  heavy: string;
  bullet: string;
  ebullet: string;
}

const TILE_SIZE = 512;
const TILE_VARIANTS = 2;

const FALLBACK: Palette = {
  ground: '#e8dcc3',
  groundAlt: '#efe6d2',
  grid: '#c9baa0',
  ink: '#2c2a24',
  muted: '#6b6457',
  wall: '#b9a27d',
  wallEdge: '#6d5a3d',
  accent: '#b4531f',
  light: '#fff2c4',
  danger: '#b3261e',
  good: '#1f7a4d',
  shadow: 'rgba(43, 35, 20, 0.28)',
  panel: '#fffaf0',
  player: '#2e6f6a',
  scout: '#c2410c',
  panzer: '#9f1239',
  heavy: '#5b21b6',
  bullet: '#1d4ed8',
  ebullet: '#b91c1c',
};

const VAR_NAMES: Record<keyof Palette, string> = {
  ground: '--sp-ground',
  groundAlt: '--sp-ground-alt',
  grid: '--sp-grid',
  ink: '--sp-ink',
  muted: '--sp-muted',
  wall: '--sp-wall',
  wallEdge: '--sp-wall-edge',
  accent: '--sp-accent',
  light: '--sp-light',
  danger: '--sp-danger',
  good: '--sp-good',
  shadow: '--sp-shadow',
  panel: '--sp-panel',
  player: '--sp-player',
  scout: '--sp-scout',
  panzer: '--sp-panzer',
  heavy: '--sp-heavy',
  bullet: '--sp-bullet',
  ebullet: '--sp-ebullet',
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Ring {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
}

interface TrackPoint {
  x: number;
  y: number;
  angle: number;
  age: number;
  maxAge: number;
  color: string;
}

export interface StickOverlay {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export interface TouchOverlay {
  left: StickOverlay | null;
  right: StickOverlay | null;
}

export interface RendererOptions {
  reducedMotion?: () => boolean;
}

function parseColor(color: string): [number, number, number] | null {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex?.[1]) {
    const digits = hex[1].length === 3 ? hex[1].split('').map(char => char + char).join('') : hex[1];
    const n = Number.parseInt(digits, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

export function withAlpha(color: string, alpha: number): string {
  const parsed = parseColor(color);
  if (!parsed) return color;
  const [r, g, b] = parsed;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

const KIND_COLOR: Record<EnemyKind, keyof Palette> = {
  scout: 'scout',
  panzer: 'panzer',
  corazzato: 'heavy',
};

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  palette: Palette = { ...FALLBACK };
  time = 0;
  private reducedMotion: () => boolean;
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private camX = WORLD_W / 2;
  private camY = WORLD_H / 2;
  private shake = 0;
  private damageFlash = 0;
  private lightFlash = 0;
  private touch: TouchOverlay = { left: null, right: null };
  private environment: Environment = ENVIRONMENTS[0]!;
  private surface: EnvironmentSurface = ENVIRONMENTS[0]!.light;
  private textureCache = new Map<string, HTMLCanvasElement>();
  private tileDark = false;
  /** One-time cost of the last generated ground tile (ms), exposed for diagnostics. */
  textureMs = 0;
  private tracks: TrackPoint[] = [];
  private trackStamps = new Map<string, { x: number; y: number }>();
  private lastWidth = 0;
  private lastHeight = 0;
  private rngState = 0x9e3779b9;
  /** Letterbox layout in backing pixels: uniform scale and offsets of the 960×600 logical view. */
  private scalePx = 1;
  private offXPx = 0;
  private offYPx = 0;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D non disponibile');
    this.ctx = context;
    this.reducedMotion = options.reducedMotion ?? (() => false);
    this.refreshTheme();
    this.resize();
  }

  refreshTheme(): void {
    const styles = getComputedStyle(this.canvas);
    const next = { ...FALLBACK };
    for (const key of Object.keys(VAR_NAMES) as Array<keyof Palette>) {
      const value = styles.getPropertyValue(VAR_NAMES[key]).trim();
      if (value) next[key] = value;
    }
    this.palette = next;
  }

  private updateLayout(): void {
    this.scalePx = Math.max(0.0001, Math.min(this.canvas.width / VIEW_W, this.canvas.height / VIEW_H));
    this.offXPx = (this.canvas.width - VIEW_W * this.scalePx) / 2;
    this.offYPx = (this.canvas.height - VIEW_H * this.scalePx) / 2;
  }

  resize(): boolean {
    const width = Math.max(1, Math.round(this.canvas.clientWidth));
    const height = Math.max(1, Math.round(this.canvas.clientHeight));
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (pixelWidth === this.lastWidth && pixelHeight === this.lastHeight) {
      this.updateLayout();
      return false;
    }
    this.lastWidth = pixelWidth;
    this.lastHeight = pixelHeight;
    this.canvas.width = pixelWidth;
    this.canvas.height = pixelHeight;
    this.updateLayout();
    return true;
  }

  /** Maps a client (viewport) point over the canvas to the 960×600 logical view. */
  clientToView(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const px = (clientX - rect.left) * (this.canvas.width / Math.max(1, rect.width));
    const py = (clientY - rect.top) * (this.canvas.height / Math.max(1, rect.height));
    return { x: (px - this.offXPx) / this.scalePx, y: (py - this.offYPx) / this.scalePx };
  }

  /** Maps a client point to CSS pixels relative to the canvas box (used for touch sticks). */
  clientToCanvas(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  snapCamera(state: GameState): void {
    const target = this.cameraTarget(state);
    this.camX = target.x;
    this.camY = target.y;
  }

  /** Current camera centre in world coordinates (matches the last rendered frame). */
  cameraPosition(): { x: number; y: number } {
    return { x: this.camX, y: this.camY };
  }

  /** Converts canvas-relative logical coordinates (0..VIEW_W, 0..VIEW_H) to world coordinates. */
  viewToWorld(viewX: number, viewY: number): { x: number; y: number } {
    return { x: viewX - VIEW_W / 2 + this.camX, y: viewY - VIEW_H / 2 + this.camY };
  }

  /** Number of live track marks (diagnostics). */
  get trackCount(): number {
    return this.tracks.length;
  }

  resetEffects(): void {
    this.particles = [];
    this.rings = [];
    this.tracks = [];
    this.trackStamps.clear();
    this.shake = 0;
    this.damageFlash = 0;
    this.lightFlash = 0;
  }

  setTouch(overlay: TouchOverlay): void {
    this.touch = overlay;
  }

  advance(dt: number): void {
    this.time += dt;
    const reduced = this.reducedMotion();
    for (const particle of this.particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= Math.max(0, 1 - 2.4 * dt);
      particle.vy *= Math.max(0, 1 - 2.4 * dt);
      particle.life -= dt;
    }
    this.particles = this.particles.filter(particle => particle.life > 0);
    for (const ring of this.rings) {
      const progress = 1 - Math.max(0, ring.life / ring.maxLife);
      ring.radius = ring.radius + (ring.maxRadius - ring.radius) * Math.min(1, dt * (reduced ? 14 : 7)) * (0.4 + progress);
      ring.radius = Math.min(ring.maxRadius, ring.radius + (ring.maxRadius - ring.radius) * dt * 6);
      ring.life -= dt;
    }
    this.rings = this.rings.filter(ring => ring.life > 0);
    for (const track of this.tracks) track.age += dt;
    this.tracks = this.tracks.filter(track => track.age < track.maxAge);
    this.shake = Math.max(0, this.shake - dt * 26);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
    this.lightFlash = Math.max(0, this.lightFlash - dt * 2.2);
  }

  private cameraTarget(state: GameState): { x: number; y: number } {
    const halfW = VIEW_W / 2;
    const halfH = VIEW_H / 2;
    return {
      x: Math.max(halfW, Math.min(WORLD_W - halfW, state.player.x)),
      y: Math.max(halfH, Math.min(WORLD_H - halfH, state.player.y)),
    };
  }

  private nextRand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private burst(x: number, y: number, color: string, count: number, speed = 150, size = 3): void {
    const reduced = this.reducedMotion();
    const total = reduced ? Math.ceil(count / 3) : count;
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420 + total);
    for (let i = 0; i < total; i += 1) {
      const angle = (Math.PI * 2 * i) / total + this.nextRand() * 0.5;
      const magnitude = speed * (0.35 + this.nextRand() * 0.75);
      const life = 0.25 + this.nextRand() * 0.4;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * magnitude,
        vy: Math.sin(angle) * magnitude,
        life,
        maxLife: life,
        size: size * (0.6 + this.nextRand() * 0.8),
        color,
      });
    }
  }

  private addRing(x: number, y: number, from: number, to: number, life: number, color: string, width = 3): void {
    this.rings.push({ x, y, radius: from, maxRadius: to, life, maxLife: life, color, width });
  }

  handleEvent(event: SimEvent): void {
    const p = this.palette;
    const x = event.x ?? 0;
    const y = event.y ?? 0;
    switch (event.type) {
      case 'shot':
        this.burst(x, y, p.light, 3, 90, 2);
        break;
      case 'enemyShot':
        this.burst(x, y, p.danger, 2, 70, 2);
        break;
      case 'hit':
        this.burst(x, y, p.light, 6, 140, 2);
        break;
      case 'spark':
        this.burst(x, y, p.muted, 3, 80, 2);
        break;
      case 'kill': {
        const color = p[KIND_COLOR[(event.kind as EnemyKind) ?? 'panzer'] ?? 'panzer'];
        this.burst(x, y, color, 18, 210, 3.4);
        this.burst(x, y, p.light, 6, 140, 2.4);
        this.addRing(x, y, 10, 70, 0.4, color, 3);
        if (!this.reducedMotion()) this.shake = Math.max(this.shake, 4);
        break;
      }
      case 'hurt':
        this.damageFlash = 1;
        this.burst(x, y, p.danger, 10, 160, 3);
        if (!this.reducedMotion()) this.shake = Math.max(this.shake, 9);
        break;
      case 'pickup':
        this.addRing(x, y, 14, 80, 0.5, p.good, 3);
        this.burst(x, y, p.good, 8, 110, 2.5);
        this.lightFlash = Math.max(this.lightFlash, 0.35);
        break;
      case 'pulse':
        this.addRing(x, y, 20, PULSE_RADIUS, 0.7, p.light, 4);
        this.addRing(x, y, 10, PULSE_SHIELD_RADIUS, 0.45, p.accent, 2.5);
        this.lightFlash = Math.max(this.lightFlash, 0.5);
        break;
      case 'reveal':
        this.addRing(x, y, 8, 44, 0.35, p[KIND_COLOR[(event.kind as EnemyKind) ?? 'panzer'] ?? 'panzer'], 2);
        break;
      case 'waveClear':
        this.lightFlash = Math.max(this.lightFlash, 0.55);
        break;
      case 'gameover':
        this.damageFlash = 1;
        if (!this.reducedMotion()) this.shake = Math.max(this.shake, 12);
        break;
      default:
        break;
    }
  }

  render(state: GameState): void {
    this.updateLayout();
    this.environment = environmentForWave(state.wave);
    this.surface = environmentSurface(this.environment, this.canvas.ownerDocument.documentElement.classList.contains('dark'));
    const { ctx } = this;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.surface.ground;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.scalePx, 0, 0, this.scalePx, this.offXPx, this.offYPx);

    const target = this.cameraTarget(state);
    const smooth = this.reducedMotion() ? 1 : 0.16;
    this.camX += (target.x - this.camX) * smooth;
    this.camY += (target.y - this.camY) * smooth;
    let shakeX = 0;
    let shakeY = 0;
    if (this.shake > 0.1 && !this.reducedMotion()) {
      shakeX = Math.sin(this.time * 83) * this.shake;
      shakeY = Math.cos(this.time * 67) * this.shake * 0.8;
    }
    const offsetX = VIEW_W / 2 - this.camX + shakeX;
    const offsetY = VIEW_H / 2 - this.camY + shakeY;

    ctx.save();
    ctx.translate(offsetX, offsetY);
    this.drawGround(ctx, state);
    this.sampleTracks(state);
    this.drawTracks(ctx);
    this.drawObstacles(ctx, state.obstacles);
    this.drawPickups(ctx, state);
    this.drawSpotlight(ctx, state);
    this.drawHiddenEnemies(ctx, state);
    for (const enemy of state.enemies) if (enemy.revealed) this.drawEnemy(ctx, enemy);
    this.drawBullets(ctx, state);
    this.drawPlayer(ctx, state);
    this.drawRings(ctx);
    this.drawParticles(ctx);
    ctx.restore();

    this.drawScreenEffects(ctx);
    this.drawTouchOverlay(ctx);
  }

  private drawGround(ctx: CanvasRenderingContext2D, state: GameState): void {
    const { palette, surface, environment } = this;
    this.drawGroundBase(ctx, environment, surface);
    this.drawAmbientMotion(ctx, environment, surface);
    ctx.strokeStyle = withAlpha(surface.grid, 0.22);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= WORLD_W; x += 80) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, WORLD_H);
    }
    for (let y = 0; y <= WORLD_H; y += 80) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(WORLD_W, y + 0.5);
    }
    ctx.stroke();

    // Arena perimeter and sector marks give the battlefield an identity.
    ctx.strokeStyle = withAlpha(surface.accent, 0.5);
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 12]);
    ctx.strokeRect(14, 14, WORLD_W - 28, WORLD_H - 28);
    ctx.setLineDash([]);

    // Corner brackets frame the arena.
    ctx.strokeStyle = withAlpha(surface.accent, 0.55);
    ctx.lineWidth = 3;
    const corner = 34;
    const corners: Array<[number, number, number, number]> = [
      [28, 28, 1, 1],
      [WORLD_W - 28, 28, -1, 1],
      [28, WORLD_H - 28, 1, -1],
      [WORLD_W - 28, WORLD_H - 28, -1, -1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * corner, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * corner);
      ctx.stroke();
    }

    ctx.fillStyle = withAlpha(palette.muted, 0.5);
    ctx.font = '700 26px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`SETTORE 7 · ${environment.name.toUpperCase()}`, WORLD_W / 2, 52);
    ctx.font = '600 14px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('SCOPER PANZER · LINEA DI RICOGNIZIONE', WORLD_W / 2, 74);
    ctx.textAlign = 'left';

    // Scorch marks are static landmarks, not random decoration.
    const marks: Array<[number, number, number]> = [
      [330, 420, 46],
      [1290, 520, 60],
      [840, 300, 34],
      [640, 770, 52],
      [1150, 860, 38],
    ];
    for (const [mx, my, radius] of marks) {
      const gradient = ctx.createRadialGradient(mx, my, 2, mx, my, radius);
      gradient.addColorStop(0, withAlpha(palette.shadow, 0.28));
      gradient.addColorStop(1, withAlpha(palette.shadow, 0));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(mx, my, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    void state;
  }

  /** Tiles the cached procedural ground texture over the visible world. */
  private drawGroundBase(ctx: CanvasRenderingContext2D, environment: Environment, surface: EnvironmentSurface): void {
    const halfW = VIEW_W / 2;
    const halfH = VIEW_H / 2;
    const left = Math.max(0, this.camX - halfW - TILE_SIZE);
    const right = Math.min(WORLD_W, this.camX + halfW + TILE_SIZE);
    const top = Math.max(0, this.camY - halfH - TILE_SIZE);
    const bottom = Math.min(WORLD_H, this.camY + halfH + TILE_SIZE);
    for (let tx = Math.floor(left / TILE_SIZE) * TILE_SIZE; tx < right; tx += TILE_SIZE) {
      for (let ty = Math.floor(top / TILE_SIZE) * TILE_SIZE; ty < bottom; ty += TILE_SIZE) {
        // Several variants per environment break the visible repetition.
        const variant = Math.floor(hash2(tx / TILE_SIZE, ty / TILE_SIZE, 5) * TILE_VARIANTS);
        ctx.drawImage(this.groundTile(environment, surface, variant), tx, ty);
      }
    }
  }

  /**
   * Procedural ground texture generated at runtime on first use and cached per
   * environment/variant (cleared when the theme flips). Real-time generation, one-time cost.
   */
  private groundTile(environment: Environment, surface: EnvironmentSurface, variant: number): HTMLCanvasElement {
    const dark = this.canvas.ownerDocument.documentElement.classList.contains('dark');
    if (dark !== this.tileDark) {
      this.tileDark = dark;
      this.textureCache.clear();
    }
    const key = `${environment.id}:${variant}`;
    const cached = this.textureCache.get(key);
    if (cached) return cached;
    const vseed = variant * 977;
    const document = this.canvas.ownerDocument;
    const tile = document.createElement('canvas');
    tile.width = TILE_SIZE;
    tile.height = TILE_SIZE;
    const tctx = tile.getContext('2d');
    if (!tctx) throw new Error('Canvas 2D non disponibile per la texture del terreno');
    const started = performance.now();
    tctx.fillStyle = surface.ground;
    tctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    this.paintNoiseField(tctx, surface, 13 + vseed);
    // Large-scale landmarks, wrapped across the tile edges.
    const landmarkLayer = document.createElement('canvas');
    landmarkLayer.width = TILE_SIZE;
    landmarkLayer.height = TILE_SIZE;
    const lctx = landmarkLayer.getContext('2d');
    if (!lctx) throw new Error('Canvas 2D non disponibile per i landmark del terreno');
    this.paintLandmarks(lctx, environment, surface, vseed);
    for (const dx of [-TILE_SIZE, 0, TILE_SIZE]) {
      for (const dy of [-TILE_SIZE, 0, TILE_SIZE]) tctx.drawImage(landmarkLayer, dx, dy);
    }
    // Soft tone patches.
    for (let gx = 0; gx < TILE_SIZE; gx += 210) {
      for (let gy = 0; gy < TILE_SIZE; gy += 210) {
        const h = hash2(gx, gy, 21 + vseed);
        const k = hash2(gx, gy, 22 + vseed);
        if (h < 0.45) continue;
        const x = gx + k * 120;
        const y = gy + h * 120;
        const radius = 34 + k * 74;
        const patch = tctx.createRadialGradient(x, y, 0, x, y, radius);
        patch.addColorStop(0, withAlpha(surface.wall, 0.05 + h * 0.06));
        patch.addColorStop(1, withAlpha(surface.wall, 0));
        tctx.fillStyle = patch;
        tctx.beginPath();
        tctx.arc(x, y, radius, 0, Math.PI * 2);
        tctx.fill();
      }
    }
    // Environment-specific detail marks.
    for (let gx = 0; gx <= TILE_SIZE; gx += 64) {
      for (let gy = 0; gy <= TILE_SIZE; gy += 64) {
        const h = hash2(gx, gy, 1 + vseed);
        const k = hash2(gx, gy, 2 + vseed);
        const x = gx + h * 64;
        const y = gy + k * 64;
        switch (environment.id) {
          case 'deserto': {
            if (h > 0.25) {
              tctx.fillStyle = withAlpha(surface.wallEdge, 0.16 + k * 0.1);
              tctx.beginPath();
              tctx.arc(x, y, 0.8 + h * 1.9, 0, Math.PI * 2);
              tctx.fill();
            }
            if (h > 0.68) {
              tctx.strokeStyle = withAlpha(surface.grid, 0.55);
              tctx.lineWidth = 1.5;
              tctx.beginPath();
              tctx.arc(x + 8, y + 4, 10 + k * 14, Math.PI * 1.08, Math.PI * 1.72);
              tctx.stroke();
            }
            if (k > 0.9) {
              tctx.strokeStyle = withAlpha(surface.wallEdge, 0.25);
              tctx.lineWidth = 1;
              tctx.beginPath();
              tctx.moveTo(x - 5, y);
              tctx.lineTo(x - 1, y + 4);
              tctx.lineTo(x + 3, y + 2);
              tctx.stroke();
            }
            break;
          }
          case 'montagna': {
            tctx.strokeStyle = withAlpha(surface.wallEdge, 0.22 + h * 0.12);
            tctx.lineWidth = 1.2;
            tctx.beginPath();
            tctx.moveTo(x, y);
            tctx.lineTo(x + 5 + k * 9, y + 3);
            tctx.lineTo(x + 9 + h * 7, y + 8);
            tctx.stroke();
            if (k > 0.72) {
              tctx.fillStyle = withAlpha('#ffffff', 0.3);
              tctx.beginPath();
              tctx.arc(x + 7, y + 11, 1.6 + h * 2.4, 0, Math.PI * 2);
              tctx.fill();
            }
            if (h > 0.86) {
              tctx.fillStyle = withAlpha(surface.wallEdge, 0.3);
              tctx.beginPath();
              tctx.ellipse(x + 12, y + 14, 3.2, 2.2, k * Math.PI, 0, Math.PI * 2);
              tctx.fill();
            }
            break;
          }
          case 'mare': {
            tctx.strokeStyle = withAlpha(surface.grid, 0.45 + h * 0.25);
            tctx.lineWidth = 1.4;
            tctx.beginPath();
            tctx.moveTo(x - 9, y);
            tctx.quadraticCurveTo(x - 4.5, y - 3.5, x, y);
            tctx.quadraticCurveTo(x + 4.5, y + 3.5, x + 9, y);
            tctx.stroke();
            if (h > 0.62) {
              tctx.beginPath();
              tctx.moveTo(x - 5, y + 9);
              tctx.quadraticCurveTo(x, y + 6.5, x + 5, y + 9);
              tctx.stroke();
            }
            if (k > 0.85) {
              tctx.fillStyle = withAlpha(surface.wallEdge, 0.3);
              tctx.beginPath();
              tctx.arc(x + 3, y - 7, 1.5, 0, Math.PI * 2);
              tctx.fill();
            }
            break;
          }
          case 'bosco': {
            tctx.strokeStyle = withAlpha(surface.wallEdge, 0.3 + h * 0.15);
            tctx.lineWidth = 1.2;
            tctx.beginPath();
            tctx.moveTo(x, y + 5);
            tctx.lineTo(x - 2, y - 3);
            tctx.moveTo(x, y + 5);
            tctx.lineTo(x + 1, y - 4);
            tctx.moveTo(x, y + 5);
            tctx.lineTo(x + 3, y - 2);
            tctx.stroke();
            if (k > 0.62) {
              tctx.fillStyle = withAlpha(surface.wall, 0.3 + h * 0.15);
              tctx.beginPath();
              tctx.arc(x + 12, y + 7, 3 + h * 6, 0, Math.PI * 2);
              tctx.fill();
            }
            if (h > 0.9) {
              tctx.fillStyle = withAlpha(surface.accent, 0.55);
              tctx.beginPath();
              tctx.arc(x - 4, y + 2, 1.3, 0, Math.PI * 2);
              tctx.fill();
            }
            break;
          }
          case 'citta': {
            tctx.strokeStyle = withAlpha(surface.grid, 0.4);
            tctx.lineWidth = 1;
            tctx.strokeRect(x, y, 12 + h * 8, 9 + k * 7);
            if (h > 0.72) {
              tctx.fillStyle = withAlpha(surface.wallEdge, 0.22);
              tctx.beginPath();
              tctx.arc(x + 18, y + 15, 2.4, 0, Math.PI * 2);
              tctx.fill();
            }
            if (k > 0.88) {
              tctx.strokeStyle = withAlpha(surface.wallEdge, 0.3);
              tctx.setLineDash([4, 4]);
              tctx.beginPath();
              tctx.moveTo(x - 10, y + 12);
              tctx.lineTo(x + 14, y + 12);
              tctx.stroke();
              tctx.setLineDash([]);
            }
            break;
          }
          case 'sci-fi': {
            const len = 8 + h * 18;
            const bendY = y + (k > 0.5 ? 8 : -8);
            tctx.strokeStyle = withAlpha(surface.accent, 0.2 + k * 0.15);
            tctx.lineWidth = 1.2;
            tctx.beginPath();
            tctx.moveTo(x, y);
            tctx.lineTo(x + len, y);
            tctx.lineTo(x + len, bendY);
            tctx.stroke();
            if (k > 0.55) {
              tctx.fillStyle = withAlpha(surface.accent, 0.4 + h * 0.3);
              tctx.beginPath();
              tctx.arc(x + len, bendY, 1.5, 0, Math.PI * 2);
              tctx.fill();
            }
            if (h > 0.92) {
              tctx.strokeStyle = withAlpha(surface.accent, 0.18);
              tctx.beginPath();
              tctx.arc(x + 6, y + 6, 5, 0, Math.PI * 2);
              tctx.stroke();
            }
            break;
          }
          default:
            break;
        }
      }
    }
    this.textureMs = performance.now() - started;
    this.textureCache.set(key, tile);
    return tile;
  }

  /** Organic multi-octave noise field: the base of every arena texture. */
  private paintNoiseField(target: CanvasRenderingContext2D, surface: EnvironmentSurface, seed: number): void {
    const field = 160;
    const document = this.canvas.ownerDocument;
    const layer = document.createElement('canvas');
    layer.width = field;
    layer.height = field;
    const lctx = layer.getContext('2d');
    if (!lctx) throw new Error('Canvas 2D non disponibile per il rumore del terreno');
    const image = lctx.createImageData(field, field);
    const base = parseColor(surface.ground) ?? [0, 0, 0];
    const alt = parseColor(surface.groundAlt) ?? [255, 255, 255];
    const deep = parseColor(surface.wall) ?? [128, 128, 128];
    for (let py = 0; py < field; py += 1) {
      for (let px = 0; px < field; px += 1) {
        const n = fbm(seed, (px / field) * 6, (py / field) * 6);
        const t = Math.min(1, Math.max(0, (n - 0.38) * 1.9));
        const d = Math.min(1, Math.max(0, (n - 0.66) * 1.6)) * 0.35;
        const index = (py * field + px) * 4;
        for (let channel = 0; channel < 3; channel += 1) {
          const from = base[channel] ?? 0;
          const to = alt[channel] ?? from;
          const mixed = from + (to - from) * t;
          image.data[index + channel] = mixed + ((deep[channel] ?? mixed) - mixed) * d;
        }
        image.data[index + 3] = 255;
      }
    }
    lctx.putImageData(image, 0, 0);
    target.imageSmoothingEnabled = true;
    target.drawImage(layer, 0, 0, TILE_SIZE, TILE_SIZE);
  }

  /** Large low-contrast landmarks per environment, composited wrapped by the caller. */
  private paintLandmarks(ctx: CanvasRenderingContext2D, environment: Environment, surface: EnvironmentSurface, seed: number): void {
    for (let i = 0; i < 4; i += 1) {
      const x = hash2(i, seed, 61) * TILE_SIZE;
      const y = hash2(i, seed, 62) * TILE_SIZE;
      const size = 70 + hash2(i, seed, 63) * 130;
      switch (environment.id) {
        case 'deserto': {
          const band = ctx.createRadialGradient(x, y, 0, x, y, size);
          band.addColorStop(0, withAlpha(surface.groundAlt, 0.55));
          band.addColorStop(1, withAlpha(surface.groundAlt, 0));
          ctx.fillStyle = band;
          ctx.beginPath();
          ctx.ellipse(x, y, size * 1.4, size * 0.6, hash2(i, seed, 64) * Math.PI, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'montagna': {
          ctx.strokeStyle = withAlpha(surface.wallEdge, 0.14);
          ctx.lineWidth = 2 + hash2(i, seed, 65) * 3;
          ctx.beginPath();
          ctx.moveTo(x - size, y);
          ctx.quadraticCurveTo(x, y - size * 0.25, x + size, y + size * 0.1);
          ctx.stroke();
          break;
        }
        case 'mare': {
          const bank = ctx.createRadialGradient(x, y, 0, x, y, size);
          bank.addColorStop(0, withAlpha(surface.grid, 0.3));
          bank.addColorStop(1, withAlpha(surface.grid, 0));
          ctx.fillStyle = bank;
          ctx.beginPath();
          ctx.arc(x, y, size, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'bosco': {
          const clearing = ctx.createRadialGradient(x, y, 0, x, y, size);
          clearing.addColorStop(0, withAlpha(surface.groundAlt, 0.5));
          clearing.addColorStop(1, withAlpha(surface.groundAlt, 0));
          ctx.fillStyle = clearing;
          ctx.beginPath();
          ctx.arc(x, y, size, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'citta': {
          ctx.strokeStyle = withAlpha(surface.wallEdge, 0.16);
          ctx.lineWidth = 10 + hash2(i, seed, 66) * 16;
          ctx.beginPath();
          ctx.moveTo(x - size, y);
          ctx.lineTo(x + size, y);
          ctx.stroke();
          ctx.strokeStyle = withAlpha(surface.accent, 0.22);
          ctx.setLineDash([14, 12]);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x - size, y);
          ctx.lineTo(x + size, y);
          ctx.stroke();
          ctx.setLineDash([]);
          break;
        }
        case 'sci-fi': {
          const pool = ctx.createRadialGradient(x, y, 0, x, y, size);
          pool.addColorStop(0, withAlpha(surface.accent, 0.22));
          pool.addColorStop(1, withAlpha(surface.accent, 0));
          ctx.fillStyle = pool;
          ctx.beginPath();
          ctx.arc(x, y, size, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        default:
          break;
      }
    }
  }

  /** Animated layer on top of the cached texture: motes drifting per environment. */
  private drawAmbientMotion(ctx: CanvasRenderingContext2D, environment: Environment, surface: EnvironmentSurface): void {
    const halfW = VIEW_W / 2;
    const halfH = VIEW_H / 2;
    const left = Math.max(0, this.camX - halfW);
    const top = Math.max(0, this.camY - halfH);
    const spanX = Math.min(WORLD_W, this.camX + halfW) - left;
    const spanY = Math.min(WORLD_H, this.camY + halfH) - top;
    if (spanX <= 0 || spanY <= 0) return;
    let color = surface.wallEdge;
    let driftX = 10;
    let driftY = 0;
    let dash = false;
    switch (environment.id) {
      case 'deserto': driftX = 16; driftY = -4; break;
      case 'montagna': color = '#ffffff'; driftX = -5; driftY = 20; break;
      case 'mare': color = surface.grid; driftX = 12; driftY = 0; break;
      case 'bosco': color = surface.wall; driftX = 8; driftY = 8; dash = true; break;
      case 'citta': color = surface.accent; driftX = 5; driftY = -12; break;
      case 'sci-fi': color = surface.accent; driftX = 26; driftY = 0; dash = true; break;
    }
    const time = this.time;
    for (let i = 0; i < 26; i += 1) {
      const h = hash2(i, 7, 41);
      const k = hash2(i, 9, 42);
      const x = left + ((((h * spanX + time * driftX) % spanX) + spanX) % spanX);
      const y = top + ((((k * spanY + time * driftY) % spanY) + spanY) % spanY);
      const alpha = 0.12 + 0.18 * hash2(i, 3, 43);
      ctx.fillStyle = withAlpha(color, alpha);
      if (dash) {
        ctx.fillRect(x, y, 3 + h * 4, 1.4);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 0.8 + k * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Track colour follows the terrain: grooves in sand, dust on rock, foam, grass, asphalt, neon. */
  private trackColor(): string {
    switch (this.environment.id) {
      case 'mare':
        return this.palette.light;
      case 'bosco':
        return this.surface.accent;
      case 'citta':
        return this.palette.ink;
      case 'sci-fi':
        return this.surface.accent;
      default:
        return this.surface.wallEdge;
    }
  }

  /** Records a pair of tread marks every ~10 px travelled, capped and fading over time. */
  private addTrackStamp(id: string, x: number, y: number, angle: number): void {
    const last = this.trackStamps.get(id);
    if (last && Math.hypot(x - last.x, y - last.y) < 7) return;
    this.trackStamps.set(id, { x, y });
    const color = this.trackColor();
    const gap = 9;
    for (const side of [-1, 1] as const) {
      this.tracks.push({
        x: x + Math.cos(angle + Math.PI / 2) * gap * side,
        y: y + Math.sin(angle + Math.PI / 2) * gap * side,
        angle,
        age: 0,
        maxAge: 6,
        color,
      });
    }
    if (this.tracks.length > 400) this.tracks.splice(0, this.tracks.length - 400);
  }

  private sampleTracks(state: GameState): void {
    this.addTrackStamp('player', state.player.x, state.player.y, state.player.bodyAngle);
    for (const enemy of state.enemies) {
      if (enemy.revealed) this.addTrackStamp(`e${enemy.id}`, enemy.x, enemy.y, enemy.angle);
    }
  }

  private drawTracks(ctx: CanvasRenderingContext2D): void {
    ctx.lineCap = 'round';
    for (const track of this.tracks) {
      const fade = Math.max(0, 1 - track.age / track.maxAge);
      if (fade <= 0.02) continue;
      ctx.strokeStyle = withAlpha(track.color, fade * 0.45);
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(track.x - Math.cos(track.angle) * 3.4, track.y - Math.sin(track.angle) * 3.4);
      ctx.lineTo(track.x + Math.cos(track.angle) * 3.4, track.y + Math.sin(track.angle) * 3.4);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  private drawObstacles(ctx: CanvasRenderingContext2D, obstacles: readonly Obstacle[]): void {
    for (const obstacle of obstacles) {
      const seed = hash2(obstacle.x, obstacle.y, 11);
      const variant = Math.floor(seed * 3);
      this.obstacleFootprint(ctx, obstacle);
      switch (this.environment.id) {
        case 'bosco':
          if (variant === 1) this.drawPineObstacle(ctx, obstacle, seed);
          else if (variant === 2) this.drawBushObstacle(ctx, obstacle, seed);
          else this.drawTreeObstacle(ctx, obstacle, seed);
          break;
        case 'montagna':
          if (variant === 1) this.drawRockClusterObstacle(ctx, obstacle, seed);
          else if (variant === 2) this.drawCliffObstacle(ctx, obstacle, seed);
          else this.drawRockObstacle(ctx, obstacle, seed);
          break;
        case 'citta':
          if (variant === 1) this.drawWarehouseObstacle(ctx, obstacle, seed);
          else if (variant === 2) this.drawTankObstacle(ctx, obstacle, seed);
          else this.drawBuildingObstacle(ctx, obstacle, seed);
          break;
        case 'mare':
          if (variant === 1) this.drawIsletObstacle(ctx, obstacle, seed);
          else if (variant === 2) this.drawRaftObstacle(ctx, obstacle, seed);
          else this.drawPierObstacle(ctx, obstacle, seed);
          break;
        case 'sci-fi':
          if (variant === 1) this.drawPylonObstacle(ctx, obstacle, seed);
          else if (variant === 2) this.drawHoloCrateObstacle(ctx, obstacle, seed);
          else this.drawNeonObstacle(ctx, obstacle);
          break;
        default:
          if (variant === 1) this.drawDuneObstacle(ctx, obstacle, seed);
          else if (variant === 2) this.drawPillarObstacle(ctx, obstacle, seed);
          else this.drawRuinObstacle(ctx, obstacle, seed);
          break;
      }
      // Ground integration: debris around the base so props sit in the terrain.
      for (let i = 0; i < 6; i += 1) {
        const px = obstacle.x + hash2(i, seed, 51) * obstacle.w;
        const py = obstacle.y + obstacle.h + 1 + hash2(i, seed, 52) * 5;
        ctx.fillStyle = withAlpha(this.surface.wallEdge, 0.3);
        ctx.beginPath();
        ctx.arc(px, py, 1 + hash2(i, seed, 53) * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Base plate that keeps the blocking rectangle readable under the decorative art. */
  private obstacleFootprint(ctx: CanvasRenderingContext2D, { x, y, w, h }: Obstacle): void {
    ctx.fillStyle = withAlpha(this.palette.shadow, 0.14);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = withAlpha(this.surface.wallEdge, 0.28);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** Soft drop shadow shared by every obstacle silhouette. */
  private obstacleShadow(ctx: CanvasRenderingContext2D, { x, y, w, h }: Obstacle, radius: number): void {    // Soft contact shadow plus the crisp offset shadow.
    ctx.fillStyle = withAlpha(this.palette.shadow, 0.22);
    ctx.beginPath();
    ctx.ellipse(x + w / 2 + 2, y + h * 0.92, w * 0.62, Math.max(6, h * 0.2), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = withAlpha(this.palette.shadow, 0.55);
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 7, w, h, radius);
    ctx.fill();
  }

  /** Top-left lit edge and bottom-right shaded edge give every block volume. */
  private obstacleBevel(ctx: CanvasRenderingContext2D, { x, y, w, h }: Obstacle): void {
    ctx.lineWidth = 2;
    ctx.strokeStyle = withAlpha(this.palette.light, 0.35);
    ctx.beginPath();
    ctx.moveTo(x + 5, y + h - 5);
    ctx.lineTo(x + 5, y + 5);
    ctx.lineTo(x + w - 5, y + 5);
    ctx.stroke();
    ctx.strokeStyle = withAlpha(this.palette.ink, 0.28);
    ctx.beginPath();
    ctx.moveTo(x + w - 5, y + 5);
    ctx.lineTo(x + w - 5, y + h - 5);
    ctx.lineTo(x + 5, y + h - 5);
    ctx.stroke();
  }

  /** Desert: sand-worn stone ruin. */
  private drawRuinObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    this.obstacleShadow(ctx, obstacle, 10);
    ctx.fillStyle = surface.wall;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Wind-blown sand pile on top.
    ctx.fillStyle = withAlpha(surface.groundAlt, 0.95);
    ctx.beginPath();
    ctx.roundRect(x + 3, y - 3, w - 6, Math.min(10, h * 0.24), 6);
    ctx.fill();
    // Staggered brick courses with a few missing bricks.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.25);
    ctx.lineWidth = 1;
    let course = 0;
    for (let by = y + 10; by < y + h - 2; by += 9) {
      ctx.beginPath();
      ctx.moveTo(x + 2, by);
      ctx.lineTo(x + w - 2, by);
      ctx.stroke();
      for (let bx = x + 4 + (course % 2) * 7; bx < x + w - 6; bx += 14) {
        if (hash2(bx, by, seed) > 0.82) continue;
        ctx.beginPath();
        ctx.moveTo(bx, by - 9);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      course += 1;
    }
    // Cracks.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.45);
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i += 1) {
      const cx = x + 8 + hash2(i, seed, 1) * (w - 16);
      const cy = y + 8 + hash2(i, seed, 2) * (h - 16);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 6, cy + 5);
      ctx.lineTo(cx + 3, cy + 11);
      ctx.stroke();
    }
    this.obstacleBevel(ctx, obstacle);
  }

  /** Mountain: jagged boulder with a snow cap. */
  private drawRockObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    const cy = y + h / 2;
    this.obstacleShadow(ctx, obstacle, Math.min(w, h) / 3);
    const points = 9;
    const outline = (): void => {
      ctx.beginPath();
      for (let i = 0; i < points; i += 1) {
        const angle = (Math.PI * 2 * i) / points;
        const rx = (w / 2) * (0.82 + hash2(i, seed, 1) * 0.28);
        const ry = (h / 2) * (0.82 + hash2(i, seed, 2) * 0.28);
        const px = cx + Math.cos(angle) * rx;
        const py = cy + Math.sin(angle) * ry;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };
    outline();
    ctx.fillStyle = surface.wall;
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.save();
    outline();
    ctx.clip();
    // Lit facet on one side gives the boulder volume.
    ctx.fillStyle = withAlpha(surface.wallEdge, 0.2);
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy + h / 2);
    ctx.lineTo(cx + w * 0.12, cy - h / 2);
    ctx.lineTo(cx + w / 2, cy + h / 2);
    ctx.closePath();
    ctx.fill();
    // Snow on the upper edge.
    ctx.fillStyle = withAlpha('#ffffff', 0.45);
    ctx.beginPath();
    ctx.ellipse(cx, y + 2, w * 0.5, Math.min(12, h * 0.22), 0, 0, Math.PI * 2);
    ctx.fill();
    // Rock cracks.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.5);
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 3; i += 1) {
      const sx = x + hash2(i, seed, 3) * w;
      const sy = y + h * 0.35 + hash2(i, seed, 4) * h * 0.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 7, sy + 6);
      ctx.lineTo(sx + 4, sy + 13);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Forest: tree trunk with an overlapping canopy. */
  private drawTreeObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const r = Math.min(w, h) / 2;
    this.obstacleShadow(ctx, obstacle, Math.min(w, h) / 3);
    // Trunk.
    ctx.fillStyle = withAlpha(palette.ink, 0.8);
    ctx.beginPath();
    ctx.roundRect(cx - r * 0.14, cy, r * 0.28, h / 2, r * 0.1);
    ctx.fill();
    // Bark lines.
    ctx.strokeStyle = withAlpha(palette.light, 0.2);
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i += 1) {
      const bx = cx - r * 0.1 + i * r * 0.09;
      ctx.beginPath();
      ctx.moveTo(bx, cy + 2);
      ctx.lineTo(bx + 1, cy + h / 2 - 4);
      ctx.stroke();
    }
    // Canopy blobs spread across the full width of the collision box.
    const canopy = Math.min(w, h) * 0.34;
    const blobs = Math.max(3, Math.min(6, Math.round(w / (canopy * 1.3))));
    for (let i = 0; i < blobs; i += 1) {
      const ox = blobs === 1 ? 0 : (i / (blobs - 1) - 0.5) * (w - canopy * 1.4);
      const oy = (hash2(i, seed, 5) - 0.5) * h * 0.18;
      const radius = canopy * (0.75 + hash2(i, seed, 6) * 0.35);
      ctx.fillStyle = i % 2 === 0 ? surface.wall : withAlpha(surface.wall, 0.9);
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy - r * 0.2, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = withAlpha(surface.wallEdge, 0.4);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    // Canopy rim light.
    ctx.strokeStyle = withAlpha(palette.light, 0.35);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx - r * 0.35, cy - r * 0.55, r * 0.5, Math.PI * 1.05, Math.PI * 1.6);
    ctx.stroke();
    // Berries.
    ctx.fillStyle = withAlpha(surface.accent, 0.75);
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.arc(cx - r * 0.4 + hash2(i, seed, 6) * r * 0.8, cy - r * 0.5 + hash2(i, seed, 7) * r * 0.6, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** City: concrete block with a roof edge and lit windows. */
  private drawBuildingObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    this.obstacleShadow(ctx, obstacle, 4);
    ctx.fillStyle = surface.wall;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 4);
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Roof edge.
    ctx.fillStyle = withAlpha(surface.wallEdge, 0.4);
    ctx.fillRect(x + 2, y + 2, w - 4, 8);
    // Roof props vary per building.
    if (seed > 0.35) {
      ctx.fillStyle = withAlpha(surface.wallEdge, 0.45);
      ctx.fillRect(x + w * 0.18, y + 12, 12, 8);
    }
    if (seed > 0.55) {
      ctx.strokeStyle = withAlpha(surface.wallEdge, 0.8);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.72, y + 2);
      ctx.lineTo(x + w * 0.72, y - 12);
      ctx.stroke();
      ctx.fillStyle = withAlpha(surface.accent, 0.9);
      ctx.beginPath();
      ctx.arc(x + w * 0.72, y - 12, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Windows, deterministic per building.
    for (let wy = y + 16; wy < y + h - 8; wy += 14) {
      for (let wx = x + 8; wx < x + w - 8; wx += 14) {
        ctx.fillStyle = hash2(wx, wy, seed) > 0.3 ? withAlpha(surface.accent, 0.55) : withAlpha(surface.wallEdge, 0.18);
        ctx.fillRect(wx, wy, 7, 6);
      }
    }
    // Door on tall buildings.
    if (h > 60) {
      ctx.fillStyle = withAlpha(surface.wallEdge, 0.85);
      ctx.fillRect(x + w / 2 - 6, y + h - 16, 12, 14);
    }
    this.obstacleBevel(ctx, obstacle);
  }

  /** Sea: weathered dock platform over the water. */
  private drawPierObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    this.obstacleShadow(ctx, obstacle, 6);
    ctx.fillStyle = surface.wall;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Planks.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.35);
    ctx.lineWidth = 1.5;
    for (let py = y + 10; py < y + h; py += 12) {
      ctx.beginPath();
      ctx.moveTo(x + 4, py);
      ctx.lineTo(x + w - 4, py);
      ctx.stroke();
    }
    // Mooring posts.
    ctx.fillStyle = withAlpha(palette.ink, 0.7);
    for (const px of [x + 6, x + w - 12]) {
      ctx.beginPath();
      ctx.roundRect(px, y + 4, 6, 6, 2);
      ctx.fill();
    }
    // Crate on some docks.
    if (seed > 0.5) {
      const crate = Math.min(14, w * 0.2);
      const crateX = x + w - crate - 6;
      const crateY = y + h - crate - 6;
      ctx.fillStyle = withAlpha(surface.wallEdge, 0.5);
      ctx.fillRect(crateX, crateY, crate, crate);
      ctx.strokeStyle = withAlpha(surface.wallEdge, 0.9);
      ctx.lineWidth = 1;
      ctx.strokeRect(crateX, crateY, crate, crate);
      ctx.beginPath();
      ctx.moveTo(crateX, crateY);
      ctx.lineTo(crateX + crate, crateY + crate);
      ctx.stroke();
    }
    // Foam line along the water edge.
    ctx.strokeStyle = withAlpha(surface.grid, 0.8);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 2, y + h + 3);
    ctx.quadraticCurveTo(x + w / 2, y + h + 6 + seed * 4, x + w - 2, y + h + 3);
    ctx.stroke();
    this.obstacleBevel(ctx, obstacle);
  }

  /** Sci-fi: dark slab with a glowing neon frame. */
  private drawNeonObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    this.obstacleShadow(ctx, obstacle, 6);
    ctx.fillStyle = withAlpha(palette.ink, 0.88);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.fill();
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3 + x * 0.02);
    // Soft outer glow pulses.
    ctx.strokeStyle = withAlpha(surface.accent, 0.16 + pulse * 0.2);
    ctx.lineWidth = 7;
    ctx.stroke();
    // Crisp frame.
    ctx.strokeStyle = withAlpha(surface.accent, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Inner circuit traces.
    ctx.strokeStyle = withAlpha(surface.accent, 0.35);
    ctx.lineWidth = 1.2;
    for (let hy = y + 9; hy < y + h; hy += 14) {
      ctx.beginPath();
      ctx.moveTo(x + 3, hy);
      ctx.lineTo(x + w * 0.35, hy);
      ctx.lineTo(x + w * 0.45, hy + 5);
      ctx.lineTo(x + w - 3, hy + 5);
      ctx.stroke();
    }
    // Glow node with a pulsing ring.
    ctx.fillStyle = withAlpha(surface.accent, 0.8);
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.accent, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 5 + pulse * 2, 0, Math.PI * 2);
    ctx.stroke();
    this.obstacleBevel(ctx, obstacle);
  }

  /** Desert variant: wind-shaped dune mound with buried stones. */
  private drawDuneObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    this.obstacleShadow(ctx, obstacle, Math.min(w, h) / 3);
    const mound = ctx.createLinearGradient(0, y, 0, y + h);
    mound.addColorStop(0, surface.groundAlt);
    mound.addColorStop(0.5, surface.wall);
    mound.addColorStop(1, surface.wallEdge);
    ctx.fillStyle = mound;
    ctx.beginPath();
    ctx.moveTo(x + 2, y + h);
    ctx.quadraticCurveTo(cx, y - h * 0.35, x + w - 2, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.5);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Ripple arcs following the slope.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.3);
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 5; i += 1) {
      const ry = y + h * (0.25 + i * 0.14);
      const rw = w * (0.22 + i * 0.07);
      ctx.beginPath();
      ctx.ellipse(cx + (hash2(i, seed, 1) - 0.5) * w * 0.2, ry, rw, h * 0.05, 0, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    }
    // Buried stones.
    for (let i = 0; i < 4; i += 1) {
      const sx = x + 8 + hash2(i, seed, 2) * (w - 16);
      const sy = y + h * (0.5 + hash2(i, seed, 3) * 0.45);
      ctx.fillStyle = withAlpha(surface.wallEdge, 0.6);
      ctx.beginPath();
      ctx.ellipse(sx, sy, 3 + hash2(i, seed, 4) * 4, 2 + hash2(i, seed, 5) * 2.5, hash2(i, seed, 6), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Desert variant: broken column with fluting. */
  private drawPillarObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    const width = Math.max(18, Math.min(w * 0.46, 44));
    this.obstacleShadow(ctx, obstacle, width / 3);
    // Plinth.
    ctx.fillStyle = surface.wallEdge;
    ctx.beginPath();
    ctx.roundRect(cx - width * 0.68, y + h - 10, width * 1.36, 10, 3);
    ctx.fill();
    // Shaft with a broken top.
    const topY = y + 4 + hash2(0, seed, 7) * h * 0.16;
    ctx.fillStyle = surface.wall;
    ctx.beginPath();
    ctx.moveTo(cx - width / 2, y + h - 8);
    ctx.lineTo(cx - width / 2, topY + 6);
    ctx.lineTo(cx - width * 0.2, topY);
    ctx.lineTo(cx + width * 0.12, topY + 5);
    ctx.lineTo(cx + width / 2, topY + 2);
    ctx.lineTo(cx + width / 2, y + h - 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Fluting.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.35);
    ctx.lineWidth = 1.2;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(cx + i * width * 0.24, topY + 8);
      ctx.lineTo(cx + i * width * 0.24, y + h - 10);
      ctx.stroke();
    }
    // Chips.
    for (let i = 0; i < 4; i += 1) {
      ctx.fillStyle = withAlpha(surface.wallEdge, 0.4);
      ctx.fillRect(cx - width / 2 + hash2(i, seed, 8) * width, topY + hash2(i, seed, 9) * (h - 20), 3, 2.5);
    }
    // Rubble spans the full collision width.
    for (let i = 0; i < 5; i += 1) {
      const rx = x + 6 + hash2(i, seed, 31) * (w - 12);
      ctx.fillStyle = withAlpha(surface.wall, 0.85);
      ctx.beginPath();
      ctx.roundRect(rx - 4, y + h - 8 - hash2(i, seed, 32) * 4, 8 + hash2(i, seed, 33) * 6, 5, 2);
      ctx.fill();
    }
  }

  /** Mountain variant: boulder cluster. */
  private drawRockClusterObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    this.obstacleShadow(ctx, obstacle, Math.min(w, h) / 3);
    for (let i = 0; i < 3; i += 1) {
      const scale = i === 0 ? 0.62 : 0.38;
      const cx = x + w * (0.3 + hash2(i, seed, 11) * 0.4);
      const cy = y + h * (i === 0 ? 0.6 : 0.32 + hash2(i, seed, 12) * 0.4);
      const rx = w * scale * 0.5;
      const ry = h * scale * 0.5;
      ctx.fillStyle = i === 0 ? surface.wall : withAlpha(surface.wall, 0.92);
      ctx.beginPath();
      const points = 7;
      for (let p = 0; p < points; p += 1) {
        const angle = (Math.PI * 2 * p) / points;
        const jitter = 0.75 + hash2(p, seed + i, 13) * 0.35;
        const px = cx + Math.cos(angle) * rx * jitter;
        const py = cy + Math.sin(angle) * ry * jitter;
        if (p === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = withAlpha(surface.wallEdge, 0.8);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      if (i === 0) {
        ctx.fillStyle = withAlpha('#ffffff', 0.35);
        ctx.beginPath();
        ctx.ellipse(cx, cy - ry * 0.7, rx * 0.55, ry * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Mountain variant: angular cliff slab with strata. */
  private drawCliffObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    this.obstacleShadow(ctx, obstacle, 8);
    ctx.fillStyle = surface.wall;
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + w * 0.08, y + h * 0.2);
    ctx.lineTo(x + w * (0.3 + seed * 0.2), y);
    ctx.lineTo(x + w * 0.9, y + h * 0.12);
    ctx.lineTo(x + w, y + h * 0.5);
    ctx.lineTo(x + w * 0.86, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.save();
    ctx.clip();
    // Strata.
    for (let i = 1; i < 5; i += 1) {
      const sy = y + (h * i) / 5 + hash2(i, seed, 14) * 6;
      ctx.strokeStyle = withAlpha(surface.wallEdge, 0.25 + hash2(i, seed, 15) * 0.2);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 4, sy);
      ctx.quadraticCurveTo(x + w / 2, sy - 6 + hash2(i, seed, 16) * 12, x + w + 4, sy + 2);
      ctx.stroke();
    }
    // Snow ledge.
    ctx.fillStyle = withAlpha('#ffffff', 0.4);
    ctx.beginPath();
    ctx.ellipse(x + w * 0.5, y + 2, w * 0.4, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Sea variant: rocky islet with a foam ring. */
  private drawIsletObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    const cy = y + h / 2;
    this.obstacleShadow(ctx, obstacle, Math.min(w, h) / 3);
    // Foam ring.
    ctx.strokeStyle = withAlpha(palette.light, 0.5);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy + h * 0.18, w * 0.5, h * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Rock.
    ctx.fillStyle = surface.wallEdge;
    ctx.beginPath();
    const points = 8;
    for (let p = 0; p < points; p += 1) {
      const angle = (Math.PI * 2 * p) / points;
      const jitter = 0.7 + hash2(p, seed, 17) * 0.3;
      const px = cx + Math.cos(angle) * w * 0.44 * jitter;
      const py = cy - h * 0.05 + Math.sin(angle) * h * 0.34 * jitter;
      if (p === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = withAlpha(surface.wall, 0.9);
    ctx.beginPath();
    ctx.ellipse(cx - w * 0.06, cy - h * 0.12, w * 0.24, h * 0.18, -0.3, 0, Math.PI * 2);
    ctx.fill();
    // Water sparkle.
    ctx.fillStyle = withAlpha(palette.light, 0.4);
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.arc(cx + (hash2(i, seed, 18) - 0.5) * w * 0.7, cy + h * 0.22 + hash2(i, seed, 19) * 4, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Sea variant: wooden raft with a mast. */
  private drawRaftObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    this.obstacleShadow(ctx, obstacle, 8);
    // Planks.
    for (let i = 0; i < 5; i += 1) {
      const px = x + 4 + (i * (w - 8)) / 5;
      ctx.fillStyle = i % 2 === 0 ? surface.wall : withAlpha(surface.wall, 0.82);
      ctx.beginPath();
      ctx.roundRect(px, y + h * 0.35, (w - 8) / 5 - 1, h * 0.6, 3);
      ctx.fill();
      ctx.strokeStyle = withAlpha(surface.wallEdge, 0.6);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Water ring keeps the raft inside its collision area.
    ctx.strokeStyle = withAlpha(palette.light, 0.35);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(cx, y + h * 0.62, w * 0.5, h * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Mast and flag.
    ctx.strokeStyle = withAlpha(palette.ink, 0.8);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, y + h * 0.4);
    ctx.lineTo(cx, y + 6);
    ctx.stroke();
    ctx.fillStyle = withAlpha(surface.accent, 0.9);
    ctx.beginPath();
    ctx.moveTo(cx, y + 6);
    ctx.lineTo(cx + 16 + seed * 8, y + 12);
    ctx.lineTo(cx, y + 18);
    ctx.closePath();
    ctx.fill();
    // Rope.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.7);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, y + h * 0.5, w * 0.28, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }

  /** Forest variant: pine with layered needles. */
  private drawPineObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    this.obstacleShadow(ctx, obstacle, Math.min(w, h) / 3);
    // Trunk.
    ctx.fillStyle = withAlpha(palette.ink, 0.8);
    ctx.fillRect(cx - 3, y + h * 0.72, 6, h * 0.28);
    // Layered canopy.
    for (let i = 0; i < 3; i += 1) {
      const top = y + h * (0.08 + i * 0.22);
      const spread = w * (0.22 + i * 0.11) + hash2(i, seed, 21) * 8;
      ctx.fillStyle = i === 2 ? withAlpha(surface.wall, 0.95) : withAlpha(surface.wall, 0.85);
      ctx.beginPath();
      ctx.moveTo(cx, top);
      ctx.lineTo(cx - spread, top + h * 0.3);
      ctx.lineTo(cx + spread, top + h * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = withAlpha(surface.wallEdge, 0.45);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    // Needle ticks.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.35);
    ctx.lineWidth = 1;
    for (let i = 0; i < 10; i += 1) {
      const nx = cx + (hash2(i, seed, 22) - 0.5) * w * 0.7;
      const ny = y + h * (0.3 + hash2(i, seed, 23) * 0.45);
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(nx + 3, ny + 4);
      ctx.stroke();
    }
  }

  /** Forest variant: low bush cluster. */
  private drawBushObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    const cy = y + h * 0.6;
    this.obstacleShadow(ctx, obstacle, Math.min(w, h) / 3);
    for (let i = 0; i < 6; i += 1) {
      const bx = x + w * (0.15 + hash2(i, seed, 24) * 0.7);
      const by = cy + (hash2(i, seed, 25) - 0.5) * h * 0.35;
      const radius = Math.min(w, h) * (0.16 + hash2(i, seed, 26) * 0.14);
      ctx.fillStyle = i % 2 === 0 ? surface.wall : withAlpha(surface.wall, 0.85);
      ctx.beginPath();
      ctx.arc(bx, by, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = withAlpha(surface.wallEdge, 0.4);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    // Berries.
    ctx.fillStyle = withAlpha(surface.accent, 0.8);
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      ctx.arc(x + w * (0.2 + hash2(i, seed, 27) * 0.6), cy - 4 + hash2(i, seed, 28) * 8, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** City variant: low warehouse with skylights and a roll-up door. */
  private drawWarehouseObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    this.obstacleShadow(ctx, obstacle, 4);
    ctx.fillStyle = surface.wall;
    ctx.beginPath();
    ctx.roundRect(x, y + h * 0.25, w, h * 0.75, 3);
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Flat roof.
    ctx.fillStyle = withAlpha(surface.wallEdge, 0.35);
    ctx.fillRect(x - 2, y + h * 0.2, w + 4, 6);
    // Skylights.
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = withAlpha(surface.accent, 0.5);
      ctx.fillRect(x + 8 + i * (w / 3), y + h * 0.22, w / 6, 3);
    }
    // Roll-up door.
    const doorX = x + w * (0.28 + seed * 0.12);
    ctx.fillStyle = withAlpha(surface.wallEdge, 0.75);
    ctx.fillRect(doorX, y + h * 0.55, w * 0.36, h * 0.45);
    ctx.strokeStyle = withAlpha(palette.ink, 0.4);
    ctx.lineWidth = 1;
    for (let dy = y + h * 0.6; dy < y + h; dy += 4) {
      ctx.beginPath();
      ctx.moveTo(doorX, dy);
      ctx.lineTo(doorX + w * 0.36, dy);
      ctx.stroke();
    }
    // Roof vent.
    ctx.fillStyle = withAlpha(palette.ink, 0.6);
    ctx.fillRect(x + w * 0.66, y + 4, 10, 8);
  }

  /** City variant: industrial tank with a dome and a ladder. */
  private drawTankObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    const radius = Math.min(w * 0.42, 52);
    this.obstacleShadow(ctx, obstacle, radius);
    // Body.
    const body = ctx.createLinearGradient(cx - radius, 0, cx + radius, 0);
    body.addColorStop(0, withAlpha(surface.wallEdge, 0.9));
    body.addColorStop(0.35, surface.wall);
    body.addColorStop(1, withAlpha(surface.wallEdge, 0.8));
    ctx.fillStyle = body;
    ctx.fillRect(cx - radius, y + h * 0.3, radius * 2, h * 0.56);
    // Dome.
    ctx.beginPath();
    ctx.ellipse(cx, y + h * 0.3, radius, h * 0.12, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    // Base.
    ctx.fillRect(cx - radius, y + h * 0.86, radius * 2, h * 0.12);
    // Bands.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.6);
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 2; i += 1) {
      const by = y + h * (0.3 + i * 0.18);
      ctx.beginPath();
      ctx.moveTo(cx - radius, by);
      ctx.lineTo(cx + radius, by);
      ctx.stroke();
    }
    // Ladder.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.7);
    ctx.lineWidth = 1.2;
    const lx = cx + radius * (0.4 + seed * 0.2);
    ctx.beginPath();
    ctx.moveTo(lx, y + h * 0.35);
    ctx.lineTo(lx, y + h * 0.85);
    ctx.stroke();
    for (let ry = y + h * 0.4; ry < y + h * 0.85; ry += 6) {
      ctx.beginPath();
      ctx.moveTo(lx, ry);
      ctx.lineTo(lx + 5, ry);
      ctx.stroke();
    }
    // Pipe.
    ctx.strokeStyle = withAlpha(surface.wallEdge, 0.8);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - radius, y + h * 0.7);
    ctx.lineTo(cx - radius - 10, y + h * 0.7);
    ctx.lineTo(cx - radius - 10, y + h);
    ctx.stroke();
  }

  /** Sci-fi variant: data pylon with a glowing core. */
  private drawPylonObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, seed: number): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    const cx = x + w / 2;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4 + seed * 6);
    this.obstacleShadow(ctx, obstacle, 6);
    // Hexagonal column.
    ctx.fillStyle = withAlpha(palette.ink, 0.9);
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.22, y + h);
    ctx.lineTo(cx - w * 0.3, y + h * 0.2);
    ctx.lineTo(cx, y + h * 0.06);
    ctx.lineTo(cx + w * 0.3, y + h * 0.2);
    ctx.lineTo(cx + w * 0.22, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.accent, 0.8);
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // Core.
    const core = ctx.createRadialGradient(cx, y + h * 0.5, 2, cx, y + h * 0.5, w * 0.3);
    core.addColorStop(0, withAlpha(surface.accent, 0.5 + pulse * 0.4));
    core.addColorStop(1, withAlpha(surface.accent, 0));
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, y + h * 0.5, w * 0.3, 0, Math.PI * 2);
    ctx.fill();
    // Data lines.
    ctx.strokeStyle = withAlpha(surface.accent, 0.4);
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i += 1) {
      const ly = y + h * (0.25 + i * 0.16);
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.16, ly);
      ctx.lineTo(cx + w * 0.16, ly);
      ctx.stroke();
    }
    // Antenna.
    ctx.strokeStyle = withAlpha(surface.accent, 0.9);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, y + h * 0.06);
    ctx.lineTo(cx, y - 8);
    ctx.stroke();
    ctx.fillStyle = withAlpha(surface.accent, 0.9);
    ctx.beginPath();
    ctx.arc(cx, y - 8, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Sci-fi variant: holographic crate with projected edges. */
  private drawHoloCrateObstacle(ctx: CanvasRenderingContext2D, obstacle: Obstacle, _seed: number): void {
    const { surface, palette } = this;
    const { x, y, w, h } = obstacle;
    const inset = Math.min(w, h) * 0.14;
    this.obstacleShadow(ctx, obstacle, 8);
    // Solid crate.
    ctx.fillStyle = withAlpha(palette.ink, 0.85);
    ctx.beginPath();
    ctx.roundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, 6);
    ctx.fill();
    ctx.strokeStyle = withAlpha(surface.accent, 0.7);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Projected holo edges.
    ctx.strokeStyle = withAlpha(surface.accent, 0.35);
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.roundRect(x + inset * 0.4, y + inset * 0.4, w - inset * 0.8, h - inset * 0.8, 8);
    ctx.stroke();
    ctx.setLineDash([]);
    // Scan grid.
    ctx.strokeStyle = withAlpha(surface.accent, 0.22);
    for (let gx = x + inset * 2; gx < x + w - inset; gx += 10) {
      ctx.beginPath();
      ctx.moveTo(gx, y + inset);
      ctx.lineTo(gx, y + h - inset);
      ctx.stroke();
    }
    for (let gy = y + inset * 2; gy < y + h - inset; gy += 10) {
      ctx.beginPath();
      ctx.moveTo(x + inset, gy);
      ctx.lineTo(x + w - inset, gy);
      ctx.stroke();
    }
    // Corner markers.
    ctx.fillStyle = withAlpha(surface.accent, 0.8);
    for (const [mx, my] of [
      [x + inset, y + inset],
      [x + w - inset, y + inset],
      [x + inset, y + h - inset],
      [x + w - inset, y + h - inset],
    ] as const) {
      ctx.fillRect(mx - 2, my - 2, 4, 4);
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D, state: GameState): void {
    const { palette } = this;
    for (const pickup of state.pickups) {
      const bob = Math.sin(this.time * 3.2 + pickup.id) * 3;
      const x = pickup.x;
      const y = pickup.y + bob;
      const color = pickup.kind === 'heal' ? palette.good : pickup.kind === 'flare' ? palette.accent : palette.bullet;
      const fade = pickup.life < 3 ? 0.45 + 0.4 * Math.sin(this.time * 14) : 1;
      ctx.globalAlpha = Math.max(0.3, fade);
      const halo = ctx.createRadialGradient(x, y, 6, x, y, 30);
      halo.addColorStop(0, withAlpha(color, 0.24));
      halo.addColorStop(1, withAlpha(color, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, y, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = withAlpha(color, 0.4);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 20 + Math.sin(this.time * 4 + pickup.id) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = palette.panel;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      this.drawPickupIcon(ctx, pickup.kind, x, y, color);
      ctx.globalAlpha = 1;
    }
  }

  private drawPickupIcon(ctx: CanvasRenderingContext2D, kind: PickupKind, x: number, y: number, color: string): void {
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    if (kind === 'heal') {
      ctx.fillRect(x - 2.5, y - 7, 5, 14);
      ctx.fillRect(x - 7, y - 2.5, 14, 5);
    } else if (kind === 'flare') {
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const angle = (Math.PI * i) / 4;
        const radius = i % 2 === 0 ? 8 : 3.4;
        const px = x + Math.cos(angle) * radius;
        const py = y + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(x + 2, y - 8);
      ctx.lineTo(x - 6, y + 1);
      ctx.lineTo(x - 1, y + 1);
      ctx.lineTo(x - 3, y + 8);
      ctx.lineTo(x + 7, y - 2);
      ctx.lineTo(x + 1, y - 2);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawSpotlight(ctx: CanvasRenderingContext2D, state: GameState): void {
    const { palette } = this;
    const player = state.player;
    const angle = player.turretAngle;
    const half = SPOT_HALF_ANGLE;
    const gradient = ctx.createRadialGradient(player.x, player.y, 16, player.x, player.y, SPOT_RANGE);
    gradient.addColorStop(0, withAlpha(palette.light, 0.55));
    gradient.addColorStop(0.55, withAlpha(palette.light, 0.24));
    gradient.addColorStop(1, withAlpha(palette.light, 0));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(player.x, player.y);
    ctx.arc(player.x, player.y, SPOT_RANGE, angle - half, angle + half);
    ctx.closePath();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.restore();

    // Soft outer rays make the cone readable without hiding the battlefield.
    ctx.strokeStyle = withAlpha(palette.light, 0.55);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(player.x, player.y);
    ctx.lineTo(player.x + Math.cos(angle - half) * SPOT_RANGE, player.y + Math.sin(angle - half) * SPOT_RANGE);
    ctx.moveTo(player.x, player.y);
    ctx.lineTo(player.x + Math.cos(angle + half) * SPOT_RANGE, player.y + Math.sin(angle + half) * SPOT_RANGE);
    ctx.stroke();

    const glow = ctx.createRadialGradient(player.x, player.y, 4, player.x, player.y, 74);
    glow.addColorStop(0, withAlpha(palette.light, 0.3));
    glow.addColorStop(1, withAlpha(palette.light, 0));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(player.x, player.y, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHiddenEnemies(ctx: CanvasRenderingContext2D, state: GameState): void {
    const { palette } = this;
    for (const enemy of state.enemies) {
      if (enemy.revealed) continue;
      ctx.save();
      ctx.strokeStyle = withAlpha(palette.muted, 0.3);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 7]);
      ctx.lineDashOffset = -this.time * 12 + enemy.id * 5;
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, enemy.radius * 0.9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Faint dust puffs: a camouflaged panzer is hard to see, never impossible to notice.
      ctx.fillStyle = withAlpha(palette.muted, 0.26);
      const drift = Math.sin(this.time * 1.7 + enemy.id) * 4;
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.arc(enemy.x + drift * (i - 1), enemy.y + 6 + i * 3, 1.8 + (i === 1 ? 0.8 : 0), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawTank(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    bodyAngle: number,
    turretAngle: number,
    color: string,
    alpha = 1,
    variant: 'player' | EnemyKind = 'panzer',
  ): void {
    const { palette } = this;
    const scout = variant === 'scout';
    const heavy = variant === 'corazzato';
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    // Soft two-layer shadow.
    ctx.fillStyle = withAlpha(palette.shadow, 0.3);
    ctx.beginPath();
    ctx.ellipse(2, 5, radius * 1.4, radius * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = withAlpha(palette.shadow, 0.45);
    ctx.beginPath();
    ctx.ellipse(2, 4, radius * 1.05, radius * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
    // tracks with tread ticks
    ctx.save();
    ctx.rotate(bodyAngle);
    for (const side of [-1, 1] as const) {
      const top = side < 0 ? -radius * 1.0 : radius * 0.52;
      const height = radius * (heavy ? 0.52 : 0.42);
      ctx.fillStyle = withAlpha(palette.ink, 0.9);
      ctx.beginPath();
      ctx.roundRect(-radius * 1.06, top, radius * 2.12, height, height * 0.45);
      ctx.fill();
      ctx.fillStyle = withAlpha(palette.light, 0.14);
      for (let i = -2; i <= 2; i += 1) {
        ctx.fillRect(i * radius * 0.34 - radius * 0.04, top + height * 0.22, radius * 0.08, height * 0.56);
      }
    }
    // hull
    const hullW = radius * (heavy ? 2.0 : 1.84);
    const hullH = radius * (heavy ? 1.42 : 1.24);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(-hullW / 2, -hullH / 2, hullW, hullH, radius * 0.3);
    ctx.fill();
    ctx.strokeStyle = withAlpha(palette.ink, 0.85);
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = withAlpha(palette.light, 0.28);
    ctx.beginPath();
    ctx.roundRect(-radius * 0.72, -radius * 0.48, radius * 1.44, radius * 0.24, radius * 0.12);
    ctx.fill();
    if (heavy) {
      // Armour plate outline marks the heavy panzer.
      ctx.strokeStyle = withAlpha(palette.ink, 0.45);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-hullW / 2 + radius * 0.2, -hullH / 2 + radius * 0.2, hullW - radius * 0.4, hullH - radius * 0.4, radius * 0.22);
      ctx.stroke();
    }
    ctx.restore();
    // turret
    ctx.save();
    ctx.rotate(turretAngle);
    const barrelLength = radius * (scout ? 1.3 : heavy ? 1.85 : 1.55);
    const barrelWidth = radius * (heavy ? 0.46 : 0.4);
    ctx.fillStyle = withAlpha(palette.ink, 0.92);
    ctx.beginPath();
    ctx.roundRect(0, -barrelWidth / 2, barrelLength, barrelWidth, barrelWidth * 0.35);
    ctx.fill();
    if (heavy) {
      // Twin side barrels on the heavy panzer.
      for (const side of [-1, 1] as const) {
        ctx.beginPath();
        ctx.roundRect(0, side * barrelWidth * 1.05 - barrelWidth * 0.22, barrelLength * 0.88, barrelWidth * 0.44, barrelWidth * 0.2);
        ctx.fill();
      }
    }
    // Muzzle highlight.
    ctx.fillStyle = withAlpha(palette.light, 0.6);
    ctx.beginPath();
    ctx.roundRect(barrelLength - radius * 0.16, -barrelWidth * 0.16, radius * 0.16, barrelWidth * 0.32, radius * 0.07);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = withAlpha(palette.ink, 0.85);
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = withAlpha(palette.light, 0.5);
    ctx.beginPath();
    ctx.arc(-radius * 0.12, -radius * 0.14, radius * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, enemy: Enemy): void {
    const { palette } = this;
    const color = palette[KIND_COLOR[enemy.kind]];
    this.drawTank(ctx, enemy.x, enemy.y, enemy.radius, enemy.angle, enemy.angle, color, 1, enemy.kind);
    if (enemy.hitFlash > 0) {
      ctx.fillStyle = withAlpha(palette.light, Math.min(0.8, enemy.hitFlash * 5));
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, enemy.radius * 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
    // Reveal timer arc: when it empties the panzer vanishes again.
    const ratio = Math.max(0, Math.min(1, enemy.reveal / 4));
    ctx.strokeStyle = withAlpha(color, 0.85);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(enemy.x, enemy.y, enemy.radius + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
    ctx.stroke();
    // Health pips
    const pipW = 8;
    const gap = 3;
    const total = enemy.maxHp * pipW + (enemy.maxHp - 1) * gap;
    for (let i = 0; i < enemy.maxHp; i += 1) {
      ctx.fillStyle = i < enemy.hp ? color : withAlpha(palette.ink, 0.25);
      ctx.fillRect(enemy.x - total / 2 + i * (pipW + gap), enemy.y - enemy.radius - 20, pipW, 4);
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, state: GameState): void {
    const { palette } = this;
    const player = state.player;
    const blink = player.invuln > 0 ? 0.55 + 0.45 * Math.abs(Math.sin(this.time * 22)) : 1;
    // Cooldown arc for the sonar pulse.
    if (PULSE_COOLDOWN - player.pulseCooldown > 0.05) {
      const ready = 1 - player.pulseCooldown / PULSE_COOLDOWN;
      ctx.strokeStyle = withAlpha(palette.accent, 0.8);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(player.x, player.y, player.radius + 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, ready));
      ctx.stroke();
    }
    this.drawTank(ctx, player.x, player.y, player.radius, player.bodyAngle, player.turretAngle, palette.player, blink, 'player');
    // White outline ring keeps the player findable on any ground.
    ctx.strokeStyle = withAlpha(palette.light, 0.5);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.radius + 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawBullets(ctx: CanvasRenderingContext2D, state: GameState): void {
    const { palette } = this;
    for (const bullet of state.bullets) {
      if (bullet.from === 'player') {
        ctx.fillStyle = withAlpha(palette.bullet, 0.16);
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = withAlpha(palette.bullet, 0.55);
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bullet.x - bullet.vx * 0.032, bullet.y - bullet.vy * 0.032);
        ctx.lineTo(bullet.x, bullet.y);
        ctx.stroke();
        ctx.fillStyle = palette.light;
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = palette.bullet;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = withAlpha(palette.ebullet, 0.35);
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = withAlpha(palette.ebullet, 0.3 + 0.15 * Math.sin(this.time * 12));
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 11.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = palette.ebullet;
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = withAlpha(palette.light, 0.85);
        ctx.beginPath();
        ctx.arc(bullet.x - 1.5, bullet.y - 1.5, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawRings(ctx: CanvasRenderingContext2D): void {
    for (const ring of this.rings) {
      const alpha = Math.max(0, ring.life / ring.maxLife);
      ctx.strokeStyle = withAlpha(ring.color, alpha * 0.85);
      ctx.lineWidth = ring.width;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, Math.max(1, ring.radius), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const particle of this.particles) {
      const alpha = Math.max(0, particle.life / particle.maxLife);
      ctx.fillStyle = withAlpha(particle.color, alpha);
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size * (0.5 + alpha * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawScreenEffects(ctx: CanvasRenderingContext2D): void {
    const { palette } = this;
    // Screen effects are in canvas pixels: drop the world transform left by render().
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // The canvas can be larger than the 960×600 logical view (fullscreen, phone
    // landscape, tall mobile box): cover the real canvas and centre on it, otherwise
    // the rectangular edge of the effects shows around the player.
    const width = this.canvas.width;
    const height = this.canvas.height;
    const cx = width / 2;
    const cy = height / 2;
    const short = Math.min(width, height);
    const long = Math.max(width, height);
    const vignette = ctx.createRadialGradient(cx, cy, short * 0.42, cx, cy, long * 0.68);
    vignette.addColorStop(0, withAlpha(palette.shadow, 0));
    vignette.addColorStop(1, withAlpha(palette.shadow, 0.42));
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);

    if (this.damageFlash > 0.01) {
      const gradient = ctx.createRadialGradient(cx, cy, short * 0.25, cx, cy, long * 0.7);
      gradient.addColorStop(0, withAlpha(palette.danger, 0));
      gradient.addColorStop(1, withAlpha(palette.danger, this.damageFlash * 0.5));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
    }
    if (this.lightFlash > 0.01) {
      ctx.fillStyle = withAlpha(palette.light, this.lightFlash * 0.22);
      ctx.fillRect(0, 0, width, height);
    }
  }

  private drawStick(ctx: CanvasRenderingContext2D, stick: StickOverlay, color: string): void {
    const { palette } = this;
    ctx.strokeStyle = withAlpha(palette.ink, 0.45);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(stick.x, stick.y, 46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = withAlpha(palette.panel, 0.55);
    ctx.beginPath();
    ctx.arc(stick.x, stick.y, 44, 0, Math.PI * 2);
    ctx.fill();
    const length = Math.hypot(stick.dx, stick.dy);
    const limit = length > 42 ? 42 / length : 1;
    const knobX = stick.x + stick.dx * limit;
    const knobY = stick.y + stick.dy * limit;
    ctx.fillStyle = withAlpha(color, 0.85);
    ctx.beginPath();
    ctx.arc(knobX, knobY, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = withAlpha(palette.ink, 0.6);
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  private drawTouchOverlay(ctx: CanvasRenderingContext2D): void {
    if (!this.touch.left && !this.touch.right) return;
    // Sticks are drawn in CSS pixels so they stay usable in the mobile letterbox bands.
    ctx.save();
    ctx.setTransform(
      this.canvas.width / Math.max(1, this.canvas.clientWidth),
      0,
      0,
      this.canvas.height / Math.max(1, this.canvas.clientHeight),
      0,
      0,
    );
    if (this.touch.left) this.drawStick(ctx, this.touch.left, this.palette.player);
    if (this.touch.right) this.drawStick(ctx, this.touch.right, this.palette.accent);
    ctx.restore();
  }
}
