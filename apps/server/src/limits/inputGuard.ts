import { SERVER_LIMITS } from "../config/limits.js";
import { KeyedTokenBucket } from "./keyedTokenBucket.js";

export interface InputGuardOptions {
  readonly framesPerSecond?: number;
  readonly burst?: number;
  readonly violationLimit?: number;
  readonly violationWindowMs?: number;
}

/**
 * Per-session input token bucket plus dropped/violation window (C2 §1).
 * Returns `disconnect` once 60 drops/violations occur inside 10 seconds.
 */
export class InputGuard {
  private readonly buckets: KeyedTokenBucket;
  private readonly violations = new Map<string, number[]>();
  private readonly violationLimit: number;
  private readonly violationWindowMs: number;

  constructor(options: InputGuardOptions = {}) {
    const framesPerSecond = options.framesPerSecond ?? SERVER_LIMITS.inputFramesPerSecond;
    const burst = options.burst ?? SERVER_LIMITS.inputBurst;
    this.violationLimit = options.violationLimit ?? SERVER_LIMITS.inputViolationLimit;
    this.violationWindowMs = options.violationWindowMs ?? SERVER_LIMITS.inputViolationWindowMs;
    this.buckets = new KeyedTokenBucket({
      capacity: burst,
      refillTokens: framesPerSecond,
      refillWindowMs: 1_000,
    });
  }

  /** True when the frame fits inside the per-session input rate bucket. */
  consumeToken(sessionId: string, nowMs: number): boolean {
    return this.buckets.consume(sessionId, nowMs);
  }

  /** Record a dropped/violation frame; returns true when the socket must be disconnected. */
  recordViolation(sessionId: string, nowMs: number): boolean {
    const cutoff = nowMs - this.violationWindowMs;
    let list = this.violations.get(sessionId);
    if (list === undefined) {
      list = [];
      this.violations.set(sessionId, list);
    }
    while (list.length > 0 && (list[0] ?? Number.POSITIVE_INFINITY) < cutoff) {
      list.shift();
    }
    list.push(nowMs);
    if (list.length >= this.violationLimit) {
      this.violations.delete(sessionId);
      return true;
    }
    return false;
  }

  resetSession(sessionId: string): void {
    this.violations.delete(sessionId);
    this.buckets.delete(sessionId);
  }

  cleanup(nowMs: number): void {
    this.buckets.cleanup(nowMs);
    const cutoff = nowMs - this.violationWindowMs;
    for (const [sessionId, list] of this.violations) {
      while (list.length > 0 && (list[0] ?? Number.POSITIVE_INFINITY) < cutoff) {
        list.shift();
      }
      if (list.length === 0) this.violations.delete(sessionId);
    }
  }
}
