// Consumer-side settings store for Scoper Panzer.
// The pinned videogames-kit 0.3.0 SettingsDialog offers theme=colorblind and its
// CSS ships a matching palette, but the kit SettingsStore validates only
// system/light/dark (upstream limitation). Until the kit accepts it, this store
// reuses the kit VersionedStore, defaults and profile migrations while accepting
// the full theme list, so the preference persists and applies without patching
// the vendored kit.
import {
  SETTINGS_DEFAULTS,
  VersionedStore,
  getGameProfile,
  type GameSettings,
  type StorageLike,
  type StorageStatus,
} from '../vendor/videogames-kit/src/index.js';

export type ThemePreference = 'system' | 'light' | 'dark' | 'colorblind';

export type ScoperGameSettings = Omit<GameSettings, 'theme'> & { theme: ThemePreference };

export interface ScoperSettingsStore {
  readonly status: StorageStatus;
  getSnapshot(): Readonly<ScoperGameSettings>;
  subscribe(listener: () => void): () => void;
  update(patch: Partial<ScoperGameSettings>): Readonly<ScoperGameSettings>;
  reload(): Readonly<ScoperGameSettings>;
  reset(): Readonly<ScoperGameSettings>;
}

export interface ScoperSettingsOptions {
  storage?: StorageLike | (() => StorageLike);
  onError?: (error: unknown, operation: string) => void;
}

const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark', 'colorblind'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createScoperSettings(gameId: string, options: ScoperSettingsOptions = {}): ScoperSettingsStore {
  const profile = getGameProfile(gameId);
  const storageOption = options.storage;
  const provider: () => StorageLike =
    storageOption === undefined
      ? () => globalThis.localStorage
      : typeof storageOption === 'function'
        ? storageOption
        : () => storageOption;
  const onError =
    options.onError ?? ((error: unknown, operation: string) => console.warn(`Settings ${operation}:`, error));

  const initial: ScoperGameSettings = {
    ...SETTINGS_DEFAULTS,
    ...profile.defaults,
    difficulty: profile.difficulty,
  };
  const keys = Object.keys(initial) as Array<keyof ScoperGameSettings>;
  const allowed: Partial<Record<keyof ScoperGameSettings, readonly unknown[]>> = {
    language: ['it', 'en'],
    theme: THEMES,
    motion: ['system', 'reduced'],
    contrast: ['normal', 'high'],
    difficulty: [...profile.difficulties],
  };

  function validate(value: unknown): value is ScoperGameSettings {
    if (!isRecord(value) || Object.keys(value).length !== keys.length) return false;
    return keys.every(key => {
      if (!Object.hasOwn(value, key)) return false;
      const candidate = value[key];
      const list = allowed[key];
      return list ? list.includes(candidate) : typeof candidate === 'boolean';
    });
  }

  function migrate(): { version: number; data: ScoperGameSettings } {
    const value: Record<string, unknown> = { ...initial };
    for (const adapter of profile.legacy) {
      try {
        const raw = provider().getItem(adapter.key);
        if (raw === null) continue;
        const previous: unknown = adapter.encoding === 'text' ? raw : JSON.parse(raw);
        for (const { from, to } of adapter.fields) {
          const candidate = from === '' ? previous : isRecord(previous) && Object.hasOwn(previous, from) ? previous[from] : undefined;
          const list = allowed[to];
          const accepted = list
            ? list.includes(candidate)
            : typeof candidate === 'boolean' && Object.hasOwn(initial, to);
          if (accepted) value[to] = candidate;
        }
      } catch (error) {
        onError(error, `legacy:${adapter.key}`);
      }
    }
    if (!validate(value)) return { version: 1, data: { ...initial } };
    return { version: 1, data: value };
  }

  const store = new VersionedStore<ScoperGameSettings>({
    gameId,
    slot: 'settings',
    version: 1,
    storage: provider,
    onError,
    defaults: () => ({ ...initial }),
    validate,
    legacy: profile.legacy.map(adapter => ({ key: adapter.key, parse: (raw: string) => raw, decode: migrate })),
  });

  let snapshot: Readonly<ScoperGameSettings> = Object.freeze(store.load());
  const listeners = new Set<() => void>();

  function publish(value: ScoperGameSettings): Readonly<ScoperGameSettings> {
    if (keys.every(key => value[key] === snapshot[key])) return snapshot;
    snapshot = Object.freeze({ ...value });
    for (const listener of [...listeners]) listener();
    return snapshot;
  }

  return {
    get status() {
      return store.status;
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update(patch) {
      if (!isRecord(patch)) throw new TypeError('Invalid settings patch');
      const next = { ...snapshot, ...patch };
      if (!validate(next)) throw new TypeError('Unknown setting or invalid value');
      store.save(next);
      return publish(next);
    },
    reload: () => publish(store.load()),
    reset: () => publish(store.reset()),
  };
}
