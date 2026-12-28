import type { InputFrame } from "@grouperer/protocol";
import { parseInputFrameHot } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import { PlayerInputQueue, RoomRunner, RoomService } from "../src/index.js";
import { createTestClock } from "./helpers/testApp.js";

function input(seq: number, overrides: Partial<InputFrame> = {}): InputFrame {
  return {
    seq,
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    fire: false,
    dash: false,
    interact: false,
    viewTick: 0,
    ...overrides,
  };
}

describe("PlayerInputQueue (F-035)", () => {
  it("accepts strictly increasing seqs, queues up to 4, and tracks acks", () => {
    const queue = new PlayerInputQueue();
    expect(queue.ack).toBe(-1);
    expect(queue.next()).toBeNull();
    expect(queue.ack).toBe(-1);
    for (let seq = 0; seq < 4; seq += 1) {
      expect(queue.offer(input(seq))).toBe("queued");
    }
    expect(queue.queueLength).toBe(4);
    expect(queue.offer(input(4))).toBe("overflow");
    expect(queue.queueOverflow).toBe(1);
    expect(queue.offer(input(4))).toBe("stale");
    expect(queue.staleDrops).toBe(1);

    const first = queue.next();
    expect(first?.seq).toBe(0);
    expect(queue.ack).toBe(0);
    expect(queue.queueLength).toBe(3);
    expect(queue.next()?.seq).toBe(1);
    expect(queue.next()?.seq).toBe(2);
    expect(queue.next()?.seq).toBe(3);
    expect(queue.next()).toBeNull();
    expect(queue.ack).toBe(3);
  });

  it("drops future/banked seqs beyond the lead window and stale/duplicate seqs", () => {
    const queue = new PlayerInputQueue();
    expect(queue.offer(input(0))).toBe("queued");
    expect(queue.offer(input(0))).toBe("stale");
    expect(queue.offer(input(1))).toBe("queued");
    expect(queue.offer(input(10))).toBe("future");
    expect(queue.futureDrops).toBe(1);
    // Future drop does not advance lastReceived; 9 is within lead of 1.
    expect(queue.offer(input(9))).toBe("queued");
  });

  it("resets queue and seq state on epoch change", () => {
    const queue = new PlayerInputQueue();
    for (let seq = 0; seq < 4; seq += 1) queue.offer(input(seq));
    queue.next();
    queue.reset();
    expect(queue.ack).toBe(-1);
    expect(queue.queueLength).toBe(0);
    expect(queue.offer(input(0))).toBe("queued");
    expect(queue.next()?.seq).toBe(0);
  });
});

describe("RoomRunner fixed-step loop (F-035)", () => {
  it("runs exact 20 Hz ticks from the 25 ms scheduler with fake clock", () => {
    const { fake, clock } = createTestClock(0);
    const ticks: number[] = [];
    const runner = new RoomRunner({
      clock,
      onTick: (index) => ticks.push(index),
    });
    runner.start();
    expect(runner.running).toBe(true);
    fake.advance(25);
    expect(ticks).toEqual([]);
    fake.advance(25);
    expect(ticks).toEqual([0]);
    fake.advance(100);
    expect(ticks).toEqual([0, 1, 2]);
    runner.stop();
    fake.advance(500);
    expect(ticks).toEqual([0, 1, 2]);
    expect(runner.totalTicksRun).toBe(3);
  });

  it("caps accumulator at 250 ms and runs at most 5 catch-up ticks per wake", () => {
    const { fake, clock } = createTestClock(0);
    const ticks: number[] = [];
    const drops: Array<[number, number]> = [];
    const runner = new RoomRunner({
      clock,
      onTick: (index) => ticks.push(index),
      onCatchupDropped: (ms, count) => drops.push([ms, count]),
    });
    const wake = runner.wake(1000);
    expect(wake).toEqual({
      ticks: 5,
      catchupDroppedMs: 750,
      catchupDroppedTicks: 15,
      accumulatorMs: 0,
    });
    expect(ticks).toEqual([0, 1, 2, 3, 4]);
    expect(drops).toEqual([[750, 15]]);
    expect(runner.catchupDroppedMs).toBe(750);
    expect(runner.catchupDroppedTicks).toBe(15);
    expect(runner.wake(1025).ticks).toBe(0);
    expect(runner.pendingAccumulatorMs).toBe(25);
    expect(runner.wake(1050).ticks).toBe(1);
    expect(fake.now()).toBe(0);
  });

  it("validates runner options", () => {
    const { clock } = createTestClock(0);
    expect(() => new RoomRunner({ clock, onTick: () => {}, intervalMs: 0 })).toThrow();
    expect(() => new RoomRunner({ clock, onTick: () => {}, tickMs: 0 })).toThrow();
    expect(() => new RoomRunner({ clock, onTick: () => {}, maxTicksPerWake: 1.5 })).toThrow();
  });
});

describe("RoomService runner + input integration (F-035)", () => {
  function startRoomWithRunner(options: { sweepIntervalMs?: number } = {}) {
    const { fake, clock } = createTestClock(0);
    const service = new RoomService({
      clock,
      sweepIntervalMs: options.sweepIntervalMs ?? 0,
    });
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    expect(service.execute("s1", { name: "game:start", payload: {} }).ok).toBe(true);
    const room = service.getRoomForSession("s1");
    if (room === undefined) throw new Error("missing room");
    const vote = room.run.vote;
    const option = vote?.options[0];
    if (vote === null || option === undefined) throw new Error("missing vote");
    const cast = service.execute("s1", {
      name: "vote:cast",
      payload: { voteId: vote.id, option },
    });
    expect(cast.ok).toBe(true);
    return { service, fake, clock, room };
  }

  it("enters room intro, ticks 40 intro ticks to active, and bumps epoch", () => {
    const { service, fake, room } = startRoomWithRunner();
    expect(room.run.phase).toBe("room");
    expect(room.run.currentRoom?.roomState.phase).toBe("intro");
    expect(room.runner).not.toBeNull();
    expect(room.run.inputEpoch).toBe(1);

    fake.advance(1950);
    expect(room.run.currentRoom?.roomState.phase).toBe("intro");
    fake.advance(50);
    expect(room.run.currentRoom?.roomState.phase).toBe("active");
    expect(room.run.inputEpoch).toBe(2);
    expect(service.inputAckFor("s1")).toBe(-1);
    service.dispose();
  });

  it("drops inputs during intro, accepts active frames, consumes at most one per tick and acks", () => {
    const { service, fake } = startRoomWithRunner();
    expect(service.submitInput("s1", input(0, { moveX: 0 }))).toEqual({
      ok: false,
      reason: "inactive",
    });
    fake.advance(2000);
    expect(service.submitInput("s1", { seq: "bad" })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(service.submitInput("s1", input(0))).toEqual({ ok: true });
    expect(service.submitInput("s1", input(0))).toEqual({ ok: false, reason: "stale" });
    expect(service.submitInput("s1", input(9))).toEqual({ ok: false, reason: "future" });

    const ackEvents: Array<Record<number, number>> = [];
    service.subscribeTick((_room, event) => ackEvents.push({ ...event.acks }));
    fake.advance(50);
    expect(service.inputAckFor("s1")).toBe(0);
    expect(ackEvents.at(-1)).toEqual({ 1: 0 });
    // No queued input: ack does not change on idle ticks.
    fake.advance(50);
    expect(service.inputAckFor("s1")).toBe(0);
    service.dispose();
  });

  it("moves the authoritative player using the consumed frame (shared sim integration)", () => {
    const { service, fake, room } = startRoomWithRunner();
    fake.advance(2000);
    const before = room.run.currentRoom?.roomState.players[0]?.actor.x ?? 0;
    expect(service.submitInput("s1", input(0, { moveX: 1 }))).toEqual({ ok: true });
    fake.advance(50);
    const after = room.run.currentRoom?.roomState.players[0]?.actor.x ?? 0;
    expect(after).toBeGreaterThan(before);
    expect(service.inputAckFor("s1")).toBe(0);
    service.dispose();
  });

  it("resets input epoch and queues on reconnect", () => {
    const { service, fake, room } = startRoomWithRunner();
    fake.advance(2000);
    const epochBefore = room.run.inputEpoch;
    service.submitInput("s1", input(5));
    expect(service.inputAckFor("s1")).toBe(-1);
    service.connectSession("s1");
    expect(room.run.inputEpoch).toBe(epochBefore + 1);
    expect(service.inputAckFor("s1")).toBe(-1);
    // Old seq 5 is now stale in the new epoch (seq restarts at 0).
    expect(service.submitInput("s1", input(6))).toEqual({ ok: true });
    service.dispose();
  });

  it("stops the runner when the room abandons or all players disconnect past grace", () => {
    const { service, fake, room } = startRoomWithRunner();
    const runner = room.runner;
    expect(runner?.running).toBe(true);
    const abandoned = service.execute("s1", { name: "run:abandon", payload: {} });
    expect(abandoned.ok).toBe(true);
    expect(room.run.phase).toBe("lobby");
    expect(room.runner).toBeNull();
    expect(runner?.running).toBe(false);
    const tickBefore = room.run.version;
    fake.advance(500);
    expect(room.run.version).toBe(tickBefore);
    service.dispose();
  });

  it("validates inputs against parseInputFrameHot equivalence", () => {
    const { service, fake } = startRoomWithRunner();
    fake.advance(2000);
    const valid = input(0, { moveX: 0.5, aimX: 1, aimY: 0 });
    expect(parseInputFrameHot(valid)).not.toBeNull();
    expect(service.submitInput("s1", valid)).toEqual({ ok: true });
    expect(service.submitInput("s1", { ...valid, seq: 1, extra: true })).toEqual({
      ok: false,
      reason: "invalid",
    });
    service.dispose();
  });
});
