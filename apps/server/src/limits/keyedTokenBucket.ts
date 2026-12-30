export interface KeyedTokenBucketOptions {
  readonly capacity: number;
  /** Tokens restored per `refillWindowMs`. */
  readonly refillTokens: number;
  readonly refillWindowMs: number;
}

interface Bucket {
  tokens: number;
  updatedAtMs: number;
}

/** Per-key token bucket rate limiter with injectable time (PLAN section 4.7 limits). */
export class KeyedTokenBucket {
  private readonly buckets = new Map<string, Bucket>();
  private readonly options: KeyedTokenBucketOptions;

  constructor(options: KeyedTokenBucketOptions) {
    if (!Number.isFinite(options.capacity) || options.capacity < 1) {
      throw new RangeError("capacity must be >= 1");
    }
    if (!Number.isFinite(options.refillWindowMs) || options.refillWindowMs <= 0) {
      throw new RangeError("refillWindowMs must be positive");
    }
    if (!Number.isFinite(options.refillTokens) || options.refillTokens < 0) {
      throw new RangeError("refillTokens must be non-negative");
    }
    this.options = options;
  }

  /** Consume one token for `key` at `nowMs`; returns false when the bucket is empty. */
  consume(key: string, nowMs: number): boolean {
    let bucket = this.buckets.get(key);
    if (bucket === undefined) {
      bucket = { tokens: this.options.capacity, updatedAtMs: nowMs };
      this.buckets.set(key, bucket);
    } else if (nowMs > bucket.updatedAtMs) {
      const elapsed = nowMs - bucket.updatedAtMs;
      const refilled = (elapsed * this.options.refillTokens) / this.options.refillWindowMs;
      bucket.tokens = Math.min(this.options.capacity, bucket.tokens + refilled);
      bucket.updatedAtMs = nowMs;
    }
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return true;
    }
    return false;
  }

  /** Forget the state for one key (e.g., session disconnect). */
  delete(key: string): void {
    this.buckets.delete(key);
  }

  /** Drop buckets that have refilled completely and have been idle for a full window. */
  cleanup(nowMs: number): number {
    let removed = 0;
    for (const [key, bucket] of this.buckets) {
      const elapsed = Math.max(0, nowMs - bucket.updatedAtMs);
      const refilled = (elapsed * this.options.refillTokens) / this.options.refillWindowMs;
      if (bucket.tokens + refilled >= this.options.capacity) {
        this.buckets.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  get size(): number {
    return this.buckets.size;
  }
}
