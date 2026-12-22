// Versioned progress store built on the shared kit VersionedStore.
import { VersionedStore, type StorageLike } from '../vendor/videogames-kit/src/index.js';

export const PROGRESS_VERSION = 1;

export interface Progress {
  bestScore: number;
  bestWave: number;
  runs: number;
}

export interface ProgressRun {
  score: number;
  wave: number;
  kills: number;
}

export interface ProgressInput {
  storage?: StorageLike | (() => StorageLike);
  onError?: (error: unknown, operation: string) => void;
}

export function createProgressStore(options: ProgressInput = {}): VersionedStore<Progress> {
  const store = new VersionedStore<Progress>({
    gameId: 'scoper-panzer',
    slot: 'progress',
    version: PROGRESS_VERSION,
    defaults: () => ({ bestScore: 0, bestWave: 0, runs: 0 }),
    validate: isProgress,
    legacy: [
      {
        // Prototype saved a bare best score under a plain text key.
        key: 'scoper_panzer_best',
        parse: raw => Number(raw),
        decode: value => ({
          version: PROGRESS_VERSION,
          data: {
            bestScore: typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0,
            bestWave: 1,
            runs: 1,
          },
        }),
      },
    ],
    ...(options.storage ? { storage: options.storage } : {}),
    ...(options.onError ? { onError: options.onError } : {}),
  });
  return store;
}

export function isProgress(value: unknown): value is Progress {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 3) return false;
  return ['bestScore', 'bestWave', 'runs'].every(key => {
    const field = record[key];
    return typeof field === 'number' && Number.isSafeInteger(field) && field >= 0;
  });
}

export function mergeProgress(current: Progress, run: ProgressRun): { next: Progress; newRecord: boolean } {
  const score = Number.isFinite(run.score) ? Math.max(0, Math.floor(run.score)) : 0;
  const wave = Number.isFinite(run.wave) ? Math.max(0, Math.floor(run.wave)) : 0;
  const next: Progress = {
    bestScore: Math.max(current.bestScore, score),
    bestWave: Math.max(current.bestWave, wave),
    runs: current.runs + 1,
  };
  return { next, newRecord: score > current.bestScore && score > 0 };
}

export type SaveStatus = 'empty' | 'persistent' | 'memory' | 'invalid' | 'future';
