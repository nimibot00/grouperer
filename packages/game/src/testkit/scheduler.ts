/**
 * Fixed-step accumulator used by RoomRunner and the manual test scheduler (C8 §1).
 * On each wake: elapsed = now - last; raw = acc + elapsed; capped = min(raw, maxAccumulatorMs);
 * run min(floor(capped / tickMs), maxTicksPerWake) ticks; keep only a sub-tick remainder and
 * drop the rest, reporting catch-up drops.
 */
export interface TickAccumulatorOptions {
  readonly tickMs?: number;
  readonly maxAccumulatorMs?: number;
  readonly maxTicksPerWake?: number;
  readonly onTick?: (tickIndex: number) => void;
  readonly onCatchupDropped?: (droppedMs: number, droppedTicks: number) => void;
}

export interface TickWakeResult {
  readonly ticks: number;
  readonly catchupDroppedMs: number;
  readonly catchupDroppedTicks: number;
  readonly accumulatorMs: number;
}

export const DEFAULT_TICK_MS = 50;
export const DEFAULT_MAX_ACCUMULATOR_MS = 250;
export const DEFAULT_MAX_TICKS_PER_WAKE = 5;

export class TickAccumulator {
  readonly tickMs: number;
  readonly maxAccumulatorMs: number;
  readonly maxTicksPerWake: number;
  private readonly onTick: ((tickIndex: number) => void) | undefined;
  private readonly onCatchupDropped:
    | ((droppedMs: number, droppedTicks: number) => void)
    | undefined;
  private lastWakeMs: number;
  private accumulatorMs = 0;
  private tickIndex = 0;
  private totalTicks = 0;
  private totalDroppedMs = 0;
  private totalDroppedTicks = 0;

  constructor(startMs: number, options: TickAccumulatorOptions = {}) {
    this.tickMs = options.tickMs ?? DEFAULT_TICK_MS;
    this.maxAccumulatorMs = options.maxAccumulatorMs ?? DEFAULT_MAX_ACCUMULATOR_MS;
    this.maxTicksPerWake = options.maxTicksPerWake ?? DEFAULT_MAX_TICKS_PER_WAKE;
    if (this.tickMs <= 0 || !Number.isFinite(this.tickMs)) {
      throw new RangeError("tickMs must be positive and finite");
    }
    if (this.maxAccumulatorMs <= 0 || !Number.isFinite(this.maxAccumulatorMs)) {
      throw new RangeError("maxAccumulatorMs must be positive and finite");
    }
    if (!Number.isInteger(this.maxTicksPerWake) || this.maxTicksPerWake < 1) {
      throw new RangeError("maxTicksPerWake must be a positive integer");
    }
    this.lastWakeMs = startMs;
    this.onTick = options.onTick;
    this.onCatchupDropped = options.onCatchupDropped;
  }

  /** Process one wake at `nowMs` and run the due fixed ticks. */
  wake(nowMs: number): TickWakeResult {
    const elapsed = Math.max(0, nowMs - this.lastWakeMs);
    this.lastWakeMs = nowMs;
    const raw = this.accumulatorMs + elapsed;
    const capped = Math.min(raw, this.maxAccumulatorMs);
    const availableTicks = Math.floor(capped / this.tickMs);
    const ticks = Math.min(availableTicks, this.maxTicksPerWake);
    let remainder = capped - ticks * this.tickMs;
    let droppedMs = raw - capped;
    // If maxTicksPerWake limited the run, drop whole overflow ticks and keep only a sub-tick remainder.
    const overflowTicks = Math.floor(remainder / this.tickMs);
    if (overflowTicks > 0) {
      droppedMs += overflowTicks * this.tickMs;
      remainder -= overflowTicks * this.tickMs;
    }
    this.accumulatorMs = remainder;
    const droppedTicks = Math.floor(droppedMs / this.tickMs);
    this.totalDroppedMs += droppedMs;
    this.totalDroppedTicks += droppedTicks;
    if (droppedMs > 0 && this.onCatchupDropped) {
      this.onCatchupDropped(droppedMs, droppedTicks);
    }
    this.totalTicks += ticks;
    for (let i = 0; i < ticks; i += 1) {
      const index = this.tickIndex;
      this.tickIndex += 1;
      if (this.onTick) this.onTick(index);
    }
    return {
      ticks,
      catchupDroppedMs: droppedMs,
      catchupDroppedTicks: droppedTicks,
      accumulatorMs: remainder,
    };
  }

  get nowMs(): number {
    return this.lastWakeMs;
  }

  get pendingAccumulatorMs(): number {
    return this.accumulatorMs;
  }

  get totalTicksRun(): number {
    return this.totalTicks;
  }

  get catchupDroppedMs(): number {
    return this.totalDroppedMs;
  }

  get catchupDroppedTicks(): number {
    return this.totalDroppedTicks;
  }
}

export interface ManualSchedulerOptions extends TickAccumulatorOptions {
  readonly startMs?: number;
}

/**
 * Manual scheduler for tests: `advance(ms)` wakes the accumulator once, driving exact ticks
 * (e.g. advance(50) = one tick; a large advance models one late wake with catch-up cap).
 */
export class ManualScheduler {
  private readonly accumulator: TickAccumulator;
  private currentMs: number;
  private wakeCount = 0;

  constructor(onTick: (tickIndex: number) => void, options: ManualSchedulerOptions = {}) {
    const startMs = options.startMs ?? 0;
    if (!Number.isFinite(startMs)) throw new RangeError("startMs must be finite");
    this.currentMs = startMs;
    this.accumulator = new TickAccumulator(startMs, { ...options, onTick });
  }

  now(): number {
    return this.currentMs;
  }

  /** Advance time by `ms` and perform one wake. Returns the number of ticks run. */
  advance(ms: number): number {
    if (!Number.isFinite(ms) || ms < 0) {
      throw new RangeError("advance ms must be a non-negative finite number");
    }
    this.currentMs += ms;
    this.wakeCount += 1;
    return this.accumulator.wake(this.currentMs).ticks;
  }

  /** Run `count` exact ticks, each as its own on-time 50 ms wake. */
  stepTicks(count: number): number {
    if (!Number.isInteger(count) || count < 0) {
      throw new RangeError("stepTicks count must be a non-negative integer");
    }
    let ran = 0;
    for (let i = 0; i < count; i += 1) ran += this.advance(this.accumulator.tickMs);
    return ran;
  }

  get wakes(): number {
    return this.wakeCount;
  }

  get totalTicks(): number {
    return this.accumulator.totalTicksRun;
  }

  get pendingAccumulatorMs(): number {
    return this.accumulator.pendingAccumulatorMs;
  }

  get catchupDroppedMs(): number {
    return this.accumulator.catchupDroppedMs;
  }

  get catchupDroppedTicks(): number {
    return this.accumulator.catchupDroppedTicks;
  }
}
