import { useSyncExternalStore } from "react";

export interface Settings {
  readonly muted: boolean;
  readonly reducedMotion: boolean;
  readonly showDamageNumbers: boolean;
  readonly showControlHints: boolean;
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  muted: false,
  reducedMotion: false,
  showDamageNumbers: true,
  showControlHints: true,
});

const SETTINGS_KEY = "grouperer.settings";

export interface SettingsStore {
  getState(): Settings;
  set(patch: Partial<Settings>): void;
  reset(): void;
  subscribe(listener: () => void): () => void;
}

function safeLocalStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !("localStorage" in window)) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createSettingsStore(storage: Storage | null = safeLocalStorage()): SettingsStore {
  const load = (): Settings => {
    try {
      const raw = storage?.getItem(SETTINGS_KEY);
      if (raw === null || raw === undefined) return DEFAULT_SETTINGS;
      const parsed = JSON.parse(raw) as Partial<Settings>;
      return {
        muted: parsed.muted === true,
        reducedMotion: parsed.reducedMotion === true,
        showDamageNumbers:
          parsed.showDamageNumbers === undefined
            ? parsed.reducedMotion !== true
            : parsed.showDamageNumbers === true,
        showControlHints: parsed.showControlHints !== false,
      };
    } catch {
      return DEFAULT_SETTINGS;
    }
  };
  let state = load();
  const listeners = new Set<() => void>();
  const persist = (): void => {
    try {
      storage?.setItem(SETTINGS_KEY, JSON.stringify(state));
    } catch {
      // Storage can be disabled; settings remain in memory for the session.
    }
  };
  return {
    getState: () => state,
    set(patch) {
      const next: Settings = { ...state, ...patch };
      if (
        next.muted === state.muted &&
        next.reducedMotion === state.reducedMotion &&
        next.showDamageNumbers === state.showDamageNumbers &&
        next.showControlHints === state.showControlHints
      ) {
        return;
      }
      state = next;
      persist();
      for (const listener of listeners) listener();
    },
    reset() {
      state = DEFAULT_SETTINGS;
      persist();
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const appSettings = createSettingsStore();

export function useSettings(store: SettingsStore = appSettings): Settings {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
