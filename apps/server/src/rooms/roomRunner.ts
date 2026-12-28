import { SERVER_LIMITS } from "../config/limits.js";
import type { ServerClock } from "../util/clock.js";

export interface RoomRunnerOptions {
  readonly clock: Pick<ServerClock, "now" | "setInterval" | "clearInterval">;
  readonly onTick: (tickIndex: number) => void;
  readonly intervalMs?: number;
  readonly tickMs?: number;
  readonly maxAccumulatorMs?: number;
  readonly maxTicksPerWake?: number;
  readonly onCatchupDropped?: (droppedMs: number, droppedTicks: number) => void;
}

export interface RunnerWakeResult {
  readonly ticks: number;
  readonly catchupDroppedMs: number;
  readonly catchupDroppedTicks: number;
  readonly accumulatorMs: number;
}

/**
 * Fixed-step 20 Hz room runner with an injectable scheduler and clock (C8 §1).
 * Accumulator: clamp elapsed accumulator to 250 ms, run up to 5 ticks per wake.
 */
export class RoomRunner {
  readonly intervalMs: number;
  readonly tickMs: number;
  readonly maxAccumulatorMs: number;
  readonly maxTicksPerWake: number;
  private readonly clock: Pick<ServerClock, "now" | "setInterval" | "clearInterval">;
  private readonly onTick: (tickIndex: number) => void;
  private readonly onCatchupDropped:
    | ((droppedMs: number, droppedTicks: number) => void)
    | undefined;
  private handle: unknown = null;
  private lastWakeMs: number;
  private accumulatorMs = 0;
  private tickIndex = 0;
  private totalTicks = 0;
  private totalCatchupDroppedMs = 0;
  private totalCatchupDroppedTicks = 0;

  constructor(options: RoomRunnerOptions) {
    this.clock = options.clock;
    this.onTick = options.onTick;
    this.intervalMs = options.intervalMs ?? SERVER_LIMITS.runnerIntervalMs;
    this.tickMs = options.tickMs ?? SERVER_LIMITS.runnerTickMs;
    this.maxAccumulatorMs = options.maxAccumulatorMs ?? SERVER_LIMITS.runnerMaxAccumulatorMs;
    this.maxTicksPerWake = options.maxTicksPerWake ?? SERVER_LIMITS.runnerMaxTicksPerWake;
    this.onCatchupDropped = options.onCatchupDropped;
    if (!Number.isFinite(this.intervalMs) || this.intervalMs <= 0) {
      throw new RangeError("intervalMs must be positive and finite");
    }
    if (!Number.isFinite(this.tickMs) || this.tickMs <= 0) {
      throw new RangeError("tickMs must be positive and finite");
    }
    if (!Number.isFinite(this.maxAccumulatorMs) || this.maxAccumulatorMs <= 0) {
      throw new RangeError("maxAccumulatorMs must be positive and finite");
    }
    if (!Number.isInteger(this.maxTicksPerWake) || this.maxTicksPerWake < 1) {
      throw new RangeError("maxTicksPerWake must be a positive integer");
    }
    this.lastWakeMs = this.clock.now();
  }

  get running(): boolean {
    return this.handle !== null;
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
    return this.totalCatchupDroppedMs;
  }

  get catchupDroppedTicks(): number {
    return this.totalCatchupDroppedTicks;
  }

  start(): void {
    if (this.handle !== null) return;
    this.lastWakeMs = this.clock.now();
    this.accumulatorMs = 0;
    this.handle = this.clock.setInterval(() => {
      this.wake(this.clock.now());
    }, this.intervalMs);
  }

  stop(): void {
    if (this.handle === null) return;
    this.clock.clearInterval(this.handle);
    this.handle = null;
  }

  /** Process one scheduler wake at `nowMs` and run due fixed ticks. */
  wake(nowMs: number): RunnerWakeResult {
    const elapsed = Math.max(0, nowMs - this.lastWakeMs);
    this.lastWakeMs = nowMs;
    const raw = this.accumulatorMs + elapsed;
    const capped = Math.min(raw, this.maxAccumulatorMs);
    const availableTicks = Math.floor(capped / this.tickMs);
    const ticks = Math.min(availableTicks, this.maxTicksPerWake);
    let remainder = capped - ticks * this.tickMs;
    let droppedMs = raw - capped;
    const overflowTicks = Math.floor(remainder / this.tickMs);
    if (overflowTicks > 0) {
      droppedMs += overflowTicks * this.tickMs;
      remainder -= overflowTicks * this.tickMs;
    }
    this.accumulatorMs = remainder;
    const droppedTicks = Math.floor(droppedMs / this.tickMs);
    this.totalCatchupDroppedMs += droppedMs;
    this.totalCatchupDroppedTicks += droppedTicks;
    if (droppedMs > 0 && this.onCatchupDropped !== undefined) {
      this.onCatchupDropped(droppedMs, droppedTicks);
    }
    this.totalTicks += ticks;
    for (let i = 0; i < ticks; i += 1) {
      const index = this.tickIndex;
      this.tickIndex += 1;
      this.onTick(index);
    }
    return {
      ticks,
      catchupDroppedMs: droppedMs,
      catchupDroppedTicks: droppedTicks,
      accumulatorMs: remainder,
    };
  }
}
