export interface LagProfile {
  /** Round-trip time in ms; one-way delay is half. */
  readonly rttMs: number;
  readonly jitterMs?: number;
  readonly dropRate?: number;
}

export interface LagSimulatorOptions {
  readonly profile: LagProfile;
  readonly seed?: string;
  /** Injectable timer scheduler (fake clock in tests); defaults to setTimeout. */
  readonly schedule?: (callback: () => void, delayMs: number) => void;
}

export interface LagSimulatorStats {
  readonly delivered: number;
  readonly dropped: number;
  readonly maxDelayMs: number;
}

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic seeded one-way delivery simulator for netcode integration tests (C8 §3).
 * Models half-RTT delay, jitter, and packet drop; default scheduling uses real timers.
 */
export class LagSimulator {
  private readonly profile: LagProfile;
  private readonly random: () => number;
  private readonly schedule: (callback: () => void, delayMs: number) => void;
  private delivered = 0;
  private dropped = 0;
  private maxDelayMs = 0;

  constructor(options: LagSimulatorOptions) {
    this.profile = options.profile;
    this.random = mulberry32(hashSeed(options.seed ?? "lag"));
    this.schedule = options.schedule ?? ((callback, delayMs) => setTimeout(callback, delayMs));
  }

  /** Deliver one message (or drop it); returns whether it was scheduled. */
  deliver<T>(message: T, handler: (message: T) => void): boolean {
    const dropRate = this.profile.dropRate ?? 0;
    if (dropRate > 0 && this.random() < dropRate) {
      this.dropped += 1;
      return false;
    }
    const jitter = this.profile.jitterMs ?? 0;
    const jitterOffset = jitter > 0 ? (this.random() * 2 - 1) * jitter : 0;
    const delayMs = Math.max(0, Math.round(this.profile.rttMs / 2 + jitterOffset));
    this.maxDelayMs = Math.max(this.maxDelayMs, delayMs);
    this.delivered += 1;
    this.schedule(() => handler(message), delayMs);
    return true;
  }

  get stats(): LagSimulatorStats {
    return { delivered: this.delivered, dropped: this.dropped, maxDelayMs: this.maxDelayMs };
  }
}
