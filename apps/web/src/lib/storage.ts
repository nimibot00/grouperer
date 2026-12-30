const NAMES_KEY = "grouperer.playerName";

function safeStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !("localStorage" in window)) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadRememberedName(): string {
  try {
    return safeStorage()?.getItem(NAMES_KEY) ?? "";
  } catch {
    return "";
  }
}

export function rememberName(name: string): void {
  try {
    safeStorage()?.setItem(NAMES_KEY, name);
  } catch {
    // Storage can be disabled; remembering the name is best-effort.
  }
}

export function readSetting<T>(key: string, fallback: T): T {
  try {
    const raw = safeStorage()?.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeSetting(key: string, value: unknown): void {
  try {
    safeStorage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota/privacy failures.
  }
}
