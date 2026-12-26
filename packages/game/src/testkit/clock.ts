/**
 * Deterministic fake clock with setTimeout/setInterval semantics for tests and
 * injectable server services (C8 §5). Time only advances via `advance(ms)`.
 */
export interface TestClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number): void;
  setInterval(callback: () => void, ms: number): number;
  clearInterval(id: number): void;
}

interface FakeTimer {
  readonly id: number;
  readonly callback: () => void;
  readonly intervalMs: number | null;
  nextAt: number;
  cleared: boolean;
}

export class FakeClock implements TestClock {
  private currentMs: number;
  private nextId = 1;
  private readonly timers = new Map<number, FakeTimer>();
  private running = false;

  constructor(startMs = 0) {
    if (!Number.isFinite(startMs)) throw new RangeError("startMs must be finite");
    this.currentMs = startMs;
  }

  now(): number {
    return this.currentMs;
  }

  setTimeout(callback: () => void, ms: number): number {
    return this.schedule(callback, ms, null);
  }

  clearTimeout(id: number): void {
    this.cancel(id);
  }

  setInterval(callback: () => void, ms: number): number {
    if (!Number.isFinite(ms) || ms <= 0) {
      throw new RangeError("setInterval interval must be a positive finite number");
    }
    return this.schedule(callback, ms, ms);
  }

  clearInterval(id: number): void {
    this.cancel(id);
  }

  /** Advance the clock to `now + ms`, firing all due timers chronologically. */
  advance(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) {
      throw new RangeError("advance ms must be a non-negative finite number");
    }
    if (this.running) throw new Error("FakeClock.advance cannot be re-entered");
    this.running = true;
    try {
      const target = this.currentMs + ms;
      for (;;) {
        const next = this.nextDueTimer(target);
        if (next === null) break;
        this.currentMs = next.nextAt;
        if (next.intervalMs !== null) {
          next.nextAt += next.intervalMs;
        } else {
          this.timers.delete(next.id);
        }
        next.callback();
      }
      this.currentMs = target;
    } finally {
      this.running = false;
    }
  }

  /** Number of active (non-cleared) timers. */
  pendingCount(): number {
    return this.timers.size;
  }

  private schedule(callback: () => void, ms: number, intervalMs: number | null): number {
    const delay = Number.isFinite(ms) ? Math.max(0, ms) : 0;
    const id = this.nextId;
    this.nextId += 1;
    this.timers.set(id, {
      id,
      callback,
      intervalMs,
      nextAt: this.currentMs + (intervalMs ?? delay),
      cleared: false,
    });
    return id;
  }

  private cancel(id: number): void {
    const timer = this.timers.get(id);
    if (timer) {
      timer.cleared = true;
      this.timers.delete(id);
    }
  }

  private nextDueTimer(targetMs: number): FakeTimer | null {
    let best: FakeTimer | null = null;
    for (const timer of this.timers.values()) {
      if (timer.cleared || timer.nextAt > targetMs) continue;
      if (
        best === null ||
        timer.nextAt < best.nextAt ||
        (timer.nextAt === best.nextAt && timer.id < best.id)
      ) {
        best = timer;
      }
    }
    return best;
  }
}
