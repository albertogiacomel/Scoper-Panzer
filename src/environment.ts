// Battlefield environments (one per sector): pure data, palette selection and a
// deterministic hash used by the renderer for stable procedural textures.

export type EnvironmentId = 'deserto' | 'montagna' | 'mare' | 'bosco' | 'citta' | 'sci-fi';

export interface EnvironmentSurface {
  ground: string;
  groundAlt: string;
  grid: string;
  wall: string;
  wallEdge: string;
  accent: string;
}

export interface Environment {
  id: EnvironmentId;
  /** Italian label drawn inside the arena. */
  name: string;
  light: EnvironmentSurface;
  dark: EnvironmentSurface;
}

export const ENVIRONMENTS: readonly Environment[] = [
  {
    id: 'deserto',
    name: 'Deserto',
    light: { ground: '#e8dcc3', groundAlt: '#efe6d2', grid: '#c9baa0', wall: '#b9a27d', wallEdge: '#6d5a3d', accent: '#a3461a' },
    dark: { ground: '#171310', groundAlt: '#1e1915', grid: '#33291f', wall: '#453828', wallEdge: '#b08a5e', accent: '#ffb454' },
  },
  {
    id: 'montagna',
    name: 'Montagna',
    light: { ground: '#dfe2e4', groundAlt: '#e9ecee', grid: '#b8bfc4', wall: '#9aa4ac', wallEdge: '#4a565f', accent: '#4e6b7a' },
    dark: { ground: '#14181c', groundAlt: '#1a2025', grid: '#2a333b', wall: '#39444d', wallEdge: '#9fb1c0', accent: '#8fb3c9' },
  },
  {
    id: 'mare',
    name: 'Mare',
    light: { ground: '#cfe3ea', groundAlt: '#dcecf1', grid: '#a8c6d1', wall: '#8fb4c2', wallEdge: '#3d6472', accent: '#1f6f8b' },
    dark: { ground: '#0d1a22', groundAlt: '#12222c', grid: '#1d3642', wall: '#2a4a59', wallEdge: '#7fb3c6', accent: '#46b5d6' },
  },
  {
    id: 'bosco',
    name: 'Bosco',
    light: { ground: '#d9e2cf', groundAlt: '#e4ecdb', grid: '#b3c2a3', wall: '#8fa57c', wallEdge: '#44543a', accent: '#4c6b3a' },
    dark: { ground: '#101a12', groundAlt: '#16221a', grid: '#24362a', wall: '#33473a', wallEdge: '#8fb39a', accent: '#7fd6a0' },
  },
  {
    id: 'citta',
    name: 'Città',
    light: { ground: '#e3e1dc', groundAlt: '#ecebe7', grid: '#bdbab2', wall: '#a8a49c', wallEdge: '#55524b', accent: '#6b5b4a' },
    dark: { ground: '#16171a', groundAlt: '#1d1f23', grid: '#2c2f34', wall: '#3d4147', wallEdge: '#a8aeb6', accent: '#ffb454' },
  },
  {
    id: 'sci-fi',
    name: 'Orbita',
    light: { ground: '#d9dfe8', groundAlt: '#e4e9f0', grid: '#b0bccc', wall: '#8f9db2', wallEdge: '#3b4a63', accent: '#4a5fd0' },
    dark: { ground: '#0e1220', groundAlt: '#141a2c', grid: '#232c47', wall: '#2f3a5c', wallEdge: '#8ea2ff', accent: '#6ee7ff' },
  },
];

/** Sector order cycles through every environment; wave 1 is the first one. */
export function environmentForWave(wave: number): Environment {
  const safe = Number.isFinite(wave) ? Math.max(1, Math.floor(wave)) : 1;
  return ENVIRONMENTS[(safe - 1) % ENVIRONMENTS.length] ?? ENVIRONMENTS[0]!;
}

export function environmentSurface(environment: Environment, dark: boolean): EnvironmentSurface {
  return dark ? environment.dark : environment.light;
}

/** Deterministic 2D hash in [0, 1): stable procedural textures without flicker. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise: repeats every `period` units on both axes. */
export function valueNoise(seed: number, x: number, y: number, period: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wrap = (n: number): number => ((n % period) + period) % period;
  const a = hash2(wrap(xi), wrap(yi), seed);
  const b = hash2(wrap(xi + 1), wrap(yi), seed);
  const c = hash2(wrap(xi), wrap(yi + 1), seed);
  const d = hash2(wrap(xi + 1), wrap(yi + 1), seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Fractal Brownian motion built from tileable value noise, normalised to [0, 1]. */
export function fbm(seed: number, x: number, y: number, basePeriod = 6, octaves = 4): number {
  let value = 0;
  let total = 0;
  let amplitude = 0.55;
  let frequency = 1;
  for (let octave = 0; octave < octaves; octave += 1) {
    value += valueNoise(seed + octave, x * frequency, y * frequency, basePeriod * frequency) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return value / total;
}
