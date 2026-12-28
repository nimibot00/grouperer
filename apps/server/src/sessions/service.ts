import { SERVER_LIMITS } from "../config/limits.js";
import type { ServerClock } from "../util/clock.js";
import {
  type IssueSessionResult,
  SESSION_TTL_MS,
  type SessionResolveResult,
  SessionStore,
} from "./store.js";

export interface SessionServiceOptions {
  readonly clock: ServerClock;
  readonly store?: SessionStore;
  readonly ttlMs?: number;
  /** Periodic sweep interval; 0 disables the timer (tests drive cleanup manually). */
  readonly sweepIntervalMs?: number;
  readonly onSweep?: (removed: number) => void;
}

export class SessionService {
  readonly store: SessionStore;
  readonly ttlMs: number;
  private readonly clock: ServerClock;
  private readonly onSweep: ((removed: number) => void) | undefined;
  private sweepTimer: unknown = null;

  constructor(options: SessionServiceOptions) {
    this.clock = options.clock;
    this.store = options.store ?? new SessionStore();
    this.ttlMs = options.ttlMs ?? SESSION_TTL_MS;
    this.onSweep = options.onSweep;
    const sweepIntervalMs = options.sweepIntervalMs ?? SERVER_LIMITS.sessionSweepIntervalMs;
    if (sweepIntervalMs > 0) {
      this.sweepTimer = this.clock.setInterval(() => {
        this.cleanup();
      }, sweepIntervalMs);
    }
  }

  createOrRefresh(existingToken: string | null | undefined): IssueSessionResult {
    return this.store.issue(existingToken, this.clock.now(), this.ttlMs);
  }

  resolve(token: string): SessionResolveResult {
    return this.store.resolve(token, this.clock.now());
  }

  cleanup(): number {
    const removed = this.store.cleanup(this.clock.now());
    if (this.onSweep !== undefined) this.onSweep(removed);
    return removed;
  }

  dispose(): void {
    if (this.sweepTimer !== null) {
      this.clock.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }
}
