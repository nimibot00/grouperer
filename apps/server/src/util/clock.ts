/**
 * Injectable clock used by server services (C8 section 5). Production uses wall-clock
 * timers; tests inject a deterministic fake clock so deadlines and replacements are exact.
 */
export interface ServerClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

type NodeTimer = ReturnType<typeof setTimeout>;

export const systemClock: ServerClock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => {
    clearTimeout(handle as NodeTimer);
  },
  setInterval: (callback, ms) => {
    const timer = setInterval(callback, ms);
    if (typeof timer === "object" && timer !== null && "unref" in timer) {
      (timer as { unref(): void }).unref();
    }
    return timer;
  },
  clearInterval: (handle) => {
    clearInterval(handle as NodeTimer);
  },
};
