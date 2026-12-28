import type { InputFrame } from "@grouperer/protocol";
import { INPUT_LIMITS } from "@grouperer/protocol";

export type InputOfferResult = "queued" | "stale" | "future" | "overflow";

/** Per-player sequenced input queue with server-side ack tracking (C2 §1). */
export class PlayerInputQueue {
  private readonly queue: InputFrame[] = [];
  private lastReceived = -1;
  private lastApplied = -1;
  private overflowCount = 0;
  private staleCount = 0;
  private futureCount = 0;
  private readonly maxQueue: number;
  private readonly maxSeqLead: number;

  constructor(options: { readonly maxQueue?: number; readonly maxSeqLead?: number } = {}) {
    this.maxQueue = options.maxQueue ?? INPUT_LIMITS.maxQueue;
    this.maxSeqLead = options.maxSeqLead ?? INPUT_LIMITS.maxSeqLead;
  }

  get ack(): number {
    return this.lastApplied;
  }

  get lastReceivedSeq(): number {
    return this.lastReceived;
  }

  get queueLength(): number {
    return this.queue.length;
  }

  get queueOverflow(): number {
    return this.overflowCount;
  }

  get staleDrops(): number {
    return this.staleCount;
  }

  get futureDrops(): number {
    return this.futureCount;
  }

  /** Clear queue and sequence state for a new input epoch. */
  reset(): void {
    this.queue.length = 0;
    this.lastReceived = -1;
    this.lastApplied = -1;
  }

  offer(frame: InputFrame): InputOfferResult {
    if (frame.seq <= this.lastReceived) {
      this.staleCount += 1;
      return "stale";
    }
    if (frame.seq > this.lastReceived + this.maxSeqLead) {
      this.futureCount += 1;
      return "future";
    }
    this.lastReceived = frame.seq;
    if (this.queue.length >= this.maxQueue) {
      this.overflowCount += 1;
      return "overflow";
    }
    this.queue.push(frame);
    return "queued";
  }

  /** Consume at most one frame for this tick and advance the ack. */
  next(): InputFrame | null {
    const frame = this.queue.shift();
    if (frame === undefined) return null;
    this.lastApplied = frame.seq;
    return frame;
  }
}
