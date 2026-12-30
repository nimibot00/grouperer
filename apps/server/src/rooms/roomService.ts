import {
  advanceRunClock,
  applyRunCommand,
  buildRoomSnapshot,
  createRun,
  frameTickForRoom,
  type GameEvent,
  type RunCommand,
  type RunState,
  tickRunRoom,
} from "@grouperer/game";
import type {
  ClientCommand,
  InputFrame,
  Notice,
  ProtocolError,
  RoomSnapshot,
} from "@grouperer/protocol";
import { errorPayload, parseInputFrameHot } from "@grouperer/protocol";
import type { FastifyBaseLogger } from "fastify";
import { SERVER_LIMITS } from "../config/limits.js";
import type { ServerClock } from "../util/clock.js";
import { PlayerInputQueue } from "./inputQueue.js";
import { generateUniqueRoomCode } from "./roomCodes.js";
import { RoomRunner } from "./roomRunner.js";

interface InputState {
  readonly queue: PlayerInputQueue;
  epoch: number;
}

export interface RoomRecord {
  readonly code: string;
  run: RunState;
  runner: RoomRunner | null;
  readonly inputs: Map<string, InputState>;
}

export type RoomCommandOutcome =
  | {
      readonly ok: true;
      readonly room: RoomRecord | null;
      /** Session was removed from a room by kick/leave (room membership gone). */
      readonly removedSessionId?: string;
      /** Room existed before this command (for targeted notices). */
      readonly noticeTo?: string;
    }
  | { readonly ok: false; readonly error: ProtocolError };

export interface RoomNotice extends Notice {
  /** When set, only this session receives the notice while current members get a plain snapshot. */
  readonly toSessionId?: string;
}

export interface RoomChangeEvent {
  readonly room: RoomRecord;
  readonly previousRun: RunState;
  readonly source: "command" | "sweep" | "tick";
  readonly notice?: RoomNotice;
}

export interface RoomTickEvent {
  readonly events: readonly GameEvent[];
  readonly epoch: number;
  readonly tick: number;
  /** Actor id -> last applied input seq for this tick. */
  readonly acks: Readonly<Record<number, number>>;
  readonly previousRun: RunState;
  readonly run: RunState;
}

export type InputSubmissionResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: "not_in_room" | "invalid" | "inactive" | "stale" | "future" | "overflow";
    };

export interface RoomServiceOptions {
  readonly clock: ServerClock;
  readonly log?: Pick<FastifyBaseLogger, "debug" | "info" | "warn" | "error">;
  readonly sweepIntervalMs?: number;
  readonly maxActiveRooms?: number;
  readonly generateCode?: (exists: (code: string) => boolean) => string;
}

function fail(code: Parameters<typeof errorPayload>[0], message?: string): RoomCommandOutcome {
  return { ok: false, error: errorPayload(code, message) };
}

/** In-memory rooms keyed by 6-char codes; wraps the pure RunState engine (F-034/035). */
export class RoomService {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly sessionRooms = new Map<string, string>();
  private readonly changeListeners = new Set<(event: RoomChangeEvent) => void>();
  private readonly tickListeners = new Set<(room: RoomRecord, event: RoomTickEvent) => void>();
  private readonly clock: ServerClock;
  private readonly log: RoomServiceOptions["log"];
  private readonly maxActiveRooms: number;
  private readonly generateCode: (exists: (code: string) => boolean) => string;
  private sweepTimer: unknown = null;

  constructor(options: RoomServiceOptions) {
    this.clock = options.clock;
    this.log = options.log;
    this.maxActiveRooms = options.maxActiveRooms ?? 100;
    this.generateCode = options.generateCode ?? generateUniqueRoomCode;
    const sweepIntervalMs = options.sweepIntervalMs ?? SERVER_LIMITS.roomSweepIntervalMs;
    if (sweepIntervalMs > 0) {
      this.sweepTimer = this.clock.setInterval(() => {
        this.sweep();
      }, sweepIntervalMs);
    }
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  get(code: string): RoomRecord | undefined {
    return this.rooms.get(code);
  }

  getRoomForSession(sessionId: string): RoomRecord | undefined {
    const code = this.sessionRooms.get(sessionId);
    return code === undefined ? undefined : this.rooms.get(code);
  }

  sessionIdsInRoom(code: string): string[] {
    const result: string[] = [];
    for (const [sessionId, roomCode] of this.sessionRooms) {
      if (roomCode === code) result.push(sessionId);
    }
    return result;
  }

  subscribe(listener: (event: RoomChangeEvent) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  subscribeTick(listener: (room: RoomRecord, event: RoomTickEvent) => void): () => void {
    this.tickListeners.add(listener);
    return () => this.tickListeners.delete(listener);
  }

  snapshotFor(sessionId: string): RoomSnapshot | null {
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return null;
    return buildRoomSnapshot(room.run, {
      serverNow: this.clock.now(),
      viewerId: sessionId,
    });
  }

  inputAckFor(sessionId: string): number {
    const room = this.getRoomForSession(sessionId);
    return room?.inputs.get(sessionId)?.queue.ack ?? -1;
  }

  pendingInputCount(sessionId: string): number {
    const room = this.getRoomForSession(sessionId);
    return room?.inputs.get(sessionId)?.queue.queueLength ?? 0;
  }

  /** Execute a parsed client command on behalf of a session. */
  execute(sessionId: string, command: ClientCommand): RoomCommandOutcome {
    this.sweep(this.clock.now());
    switch (command.name) {
      case "room:create":
        return this.createRoom(sessionId, command.payload.name);
      case "room:join":
        return this.joinRoom(sessionId, command.payload.code, command.payload.name);
      case "room:leave":
        return this.leaveRoom(sessionId);
      case "lobby:kick":
        return this.kick(sessionId, command.payload.playerId);
      case "game:start":
        return this.runForMember(sessionId, { type: "game:start", playerId: sessionId });
      case "vote:cast":
        return this.runForMember(sessionId, {
          type: "vote:cast",
          playerId: sessionId,
          voteId: command.payload.voteId,
          option: command.payload.option,
        });
      case "map:enter":
        return this.runForMember(sessionId, { type: "map:enter", playerId: sessionId });
      case "run:abandon":
        return this.runForMember(sessionId, { type: "run:abandon", playerId: sessionId });
      case "game:rematch":
        return this.runForMember(sessionId, { type: "game:rematch", playerId: sessionId });
      case "game:toLobby":
        return this.runForMember(sessionId, { type: "game:toLobby", playerId: sessionId });
    }
  }

  /** Queue a validated input intent for the player's next active tick. */
  submitInput(sessionId: string, raw: unknown): InputSubmissionResult {
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return { ok: false, reason: "not_in_room" };
    if (room.run.phase !== "room") return { ok: false, reason: "inactive" };
    const roomState = room.run.currentRoom?.roomState;
    if (roomState === undefined || roomState.phase !== "active") {
      return { ok: false, reason: "inactive" };
    }
    const player = room.run.players.find((candidate) => candidate.id === sessionId);
    if (player === undefined || !player.connected) return { ok: false, reason: "not_in_room" };
    const frame = parseInputFrameHot(raw);
    if (frame === null) return { ok: false, reason: "invalid" };
    const state = this.inputStateFor(room, sessionId);
    const offered = state.queue.offer(frame);
    if (offered !== "queued") return { ok: false, reason: offered };
    return { ok: true };
  }

  createRoom(sessionId: string, rawName: string): RoomCommandOutcome {
    if (this.sessionRooms.has(sessionId)) return fail("ALREADY_IN_ROOM");
    if (this.rooms.size >= this.maxActiveRooms) {
      return fail("INVALID_STATE", "Room capacity reached.");
    }
    const code = this.generateCode((candidate) => this.rooms.has(candidate));
    const nowMs = this.clock.now();
    const base = createRun({ roomCode: code, nowMs });
    const joined = applyRunCommand(
      base,
      { type: "room:join", playerId: sessionId, name: rawName },
      nowMs,
    );
    if (!joined.ok) return { ok: false, error: joined.error };
    const room: RoomRecord = {
      code,
      run: joined.state,
      runner: null,
      inputs: new Map(),
    };
    this.rooms.set(code, room);
    this.sessionRooms.set(sessionId, code);
    this.afterRoomChange(room, base, "command");
    return { ok: true, room };
  }

  joinRoom(sessionId: string, code: string, rawName: string): RoomCommandOutcome {
    if (this.sessionRooms.has(sessionId)) return fail("ALREADY_IN_ROOM");
    const room = this.rooms.get(code);
    if (room === undefined) return fail("ROOM_NOT_FOUND");
    if (room.run.phase !== "lobby") return fail("RUN_IN_PROGRESS");
    const previous = room.run;
    const result = applyRunCommand(
      previous,
      { type: "room:join", playerId: sessionId, name: rawName },
      this.clock.now(),
    );
    if (!result.ok) return { ok: false, error: result.error };
    room.run = result.state;
    this.sessionRooms.set(sessionId, code);
    this.afterRoomChange(room, previous, "command");
    return { ok: true, room };
  }

  leaveRoom(sessionId: string): RoomCommandOutcome {
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return fail("NOT_IN_ROOM");
    const previous = room.run;
    const result = applyRunCommand(
      previous,
      { type: "room:leave", playerId: sessionId },
      this.clock.now(),
    );
    if (!result.ok) return { ok: false, error: result.error };
    room.run = result.state;
    this.sessionRooms.delete(sessionId);
    this.afterRoomChange(room, previous, "command");
    return { ok: true, room, removedSessionId: sessionId };
  }

  kick(hostSessionId: string, targetSessionId: string): RoomCommandOutcome {
    const room = this.getRoomForSession(hostSessionId);
    if (room === undefined) return fail("NOT_IN_ROOM");
    const previous = room.run;
    const result = applyRunCommand(
      previous,
      {
        type: "lobby:kick",
        playerId: hostSessionId,
        targetId: targetSessionId,
      },
      this.clock.now(),
    );
    if (!result.ok) return { ok: false, error: result.error };
    room.run = result.state;
    this.sessionRooms.delete(targetSessionId);
    this.afterRoomChange(room, previous, "command", {
      code: "kicked",
      message: "You were removed from the room.",
      toSessionId: targetSessionId,
    });
    return { ok: true, room, removedSessionId: targetSessionId, noticeTo: targetSessionId };
  }

  /** Reattach a session socket to its roster player; bumps the input epoch. */
  connectSession(sessionId: string): RoomRecord | null {
    this.sweep(this.clock.now());
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return null;
    const previous = room.run;
    const player = previous.players.find((candidate) => candidate.id === sessionId);
    if (player === undefined) {
      this.sessionRooms.delete(sessionId);
      return null;
    }
    if (!player.connected) {
      const result = applyRunCommand(
        previous,
        { type: "player:connect", playerId: sessionId },
        this.clock.now(),
      );
      if (result.ok) {
        room.run = result.state;
        this.afterRoomChange(room, previous, "command");
      }
      return room;
    }
    // Tab replacement/reconnect while already marked connected still resets input epoch (C2 §1).
    room.run = {
      ...previous,
      inputEpoch: previous.inputEpoch + 1,
      version: previous.version + 1,
    };
    this.afterRoomChange(room, previous, "command");
    return room;
  }

  disconnectSession(sessionId: string): RoomRecord | null {
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return null;
    const state = room.inputs.get(sessionId);
    if (state !== undefined) state.queue.reset();
    const previous = room.run;
    const result = applyRunCommand(
      previous,
      { type: "player:disconnect", playerId: sessionId },
      this.clock.now(),
    );
    if (!result.ok) return room;
    if (result.state !== previous) {
      room.run = result.state;
      this.afterRoomChange(room, previous, "command");
    }
    return room;
  }

  /** Advance wall-clock lifecycle rules for every room and drop expired/closed rooms. */
  sweep(nowMs: number = this.clock.now()): void {
    for (const room of [...this.rooms.values()]) {
      const previous = room.run;
      const next = advanceRunClock(previous, nowMs);
      if (next !== previous) {
        room.run = next;
        if (this.snapshotFingerprint(next) !== this.snapshotFingerprint(previous)) {
          this.afterRoomChange(room, previous, "sweep");
        }
      } else {
        this.cleanupRoomIfClosed(room);
      }
    }
  }

  /** Semantic snapshot fingerprint, ignoring clock-only fields (lastNowMs/version). */
  private snapshotFingerprint(run: RunState): string {
    const vote = run.vote;
    return JSON.stringify({
      phase: run.phase,
      hostId: run.hostId,
      closed: run.closed,
      expired: run.expired,
      players: run.players.map((player) => [
        player.id,
        player.name,
        player.slot,
        player.connected,
        player.hp,
        player.maxHp,
        player.status,
      ]),
      runSeed: run.runSeed,
      currentNodeId: run.currentNodeId,
      clearedNodeIds: run.clearedNodeIds,
      boons: run.boons,
      roomsCleared: run.roomsCleared,
      results: run.results,
      vote:
        vote === null
          ? null
          : {
              id: vote.id,
              options: vote.options,
              votes: vote.votes,
              resolved: vote.resolved ?? null,
              deadlineMs: vote.deadlineMs,
            },
      singleOption: run.singleOption,
      reachableNodeIds: run.reachableNodeIds,
      room:
        run.currentRoom === null
          ? null
          : { nodeId: run.currentRoom.nodeId, phase: run.currentRoom.roomState.phase },
      inputEpoch: run.inputEpoch,
    });
  }

  dispose(): void {
    for (const room of this.rooms.values()) {
      this.stopRunner(room);
    }
    this.rooms.clear();
    this.sessionRooms.clear();
    this.changeListeners.clear();
    this.tickListeners.clear();
    if (this.sweepTimer !== null) {
      this.clock.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  private runForMember(sessionId: string, runCommand: RunCommand): RoomCommandOutcome {
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return fail("NOT_IN_ROOM");
    const previous = room.run;
    const result = applyRunCommand(previous, runCommand, this.clock.now());
    if (!result.ok) return { ok: false, error: result.error };
    room.run = result.state;
    this.afterRoomChange(
      room,
      previous,
      "command",
      runCommand.type === "run:abandon"
        ? { code: "abandoned", message: "Run abandoned. Back to the lobby." }
        : undefined,
    );
    return { ok: true, room };
  }

  private afterRoomChange(
    room: RoomRecord,
    previousRun: RunState,
    source: RoomChangeEvent["source"],
    notice?: RoomNotice,
  ): void {
    this.syncMembership(room);
    this.syncInputsForRoom(room);
    if (room.run.phase === "room" && room.run.currentRoom !== null) {
      if (room.runner === null) this.startRunner(room);
    } else {
      this.stopRunner(room);
    }
    if (room.run.closed || room.run.expired) {
      this.cleanupRoomIfClosed(room);
      return;
    }
    this.emitChanged(room, previousRun, source, notice);
  }

  private syncMembership(room: RoomRecord): void {
    const playerIds = new Set(room.run.players.map((player) => player.id));
    for (const [sessionId, code] of [...this.sessionRooms]) {
      if (code === room.code && !playerIds.has(sessionId)) {
        this.sessionRooms.delete(sessionId);
      }
    }
    for (const player of room.run.players) {
      if (!this.sessionRooms.has(player.id)) this.sessionRooms.set(player.id, room.code);
    }
  }

  private syncInputsForRoom(room: RoomRecord): void {
    const epoch = room.run.inputEpoch;
    const playerIds = new Set(room.run.players.map((player) => player.id));
    for (const sessionId of [...room.inputs.keys()]) {
      if (!playerIds.has(sessionId)) room.inputs.delete(sessionId);
    }
    for (const player of room.run.players) {
      let state = room.inputs.get(player.id);
      if (state === undefined) {
        state = { queue: new PlayerInputQueue(), epoch };
        room.inputs.set(player.id, state);
      } else if (state.epoch !== epoch) {
        state.queue.reset();
        state.epoch = epoch;
      }
    }
  }

  private inputStateFor(room: RoomRecord, sessionId: string): InputState {
    let state = room.inputs.get(sessionId);
    const epoch = room.run.inputEpoch;
    if (state === undefined) {
      state = { queue: new PlayerInputQueue(), epoch };
      room.inputs.set(sessionId, state);
    } else if (state.epoch !== epoch) {
      state.queue.reset();
      state.epoch = epoch;
    }
    return state;
  }

  private startRunner(room: RoomRecord): void {
    if (room.runner !== null) return;
    const runner = new RoomRunner({
      clock: this.clock,
      onTick: () => {
        this.tickRoom(room);
      },
      onCatchupDropped: (droppedMs, droppedTicks) => {
        this.log?.warn(
          { event: "runner_catchup_dropped", roomCode: room.code, droppedMs, droppedTicks },
          "room runner dropped catch-up ticks",
        );
      },
    });
    room.runner = runner;
    runner.start();
  }

  private stopRunner(room: RoomRecord): void {
    if (room.runner === null) return;
    room.runner.stop();
    room.runner = null;
  }

  private tickRoom(room: RoomRecord): void {
    if (!this.rooms.has(room.code)) {
      this.stopRunner(room);
      return;
    }
    const previousRun = room.run;
    if (
      previousRun.closed ||
      previousRun.expired ||
      previousRun.phase !== "room" ||
      previousRun.currentRoom === null
    ) {
      this.stopRunner(room);
      return;
    }
    const prevRoom = previousRun.currentRoom.roomState;
    this.syncInputsForRoom(room);

    const inputs = new Map<number, InputFrame>();
    if (prevRoom.phase === "active") {
      for (const player of previousRun.players) {
        if (!player.connected) continue;
        const state = room.inputs.get(player.id);
        if (state === undefined) continue;
        const frame = state.queue.next();
        if (frame !== null) inputs.set(player.actorId, frame);
      }
    }

    let step: ReturnType<typeof tickRunRoom>;
    try {
      step = tickRunRoom(previousRun, inputs, this.clock.now());
    } catch (error) {
      this.log?.error(
        {
          event: "tick_error",
          roomCode: room.code,
          tick: previousRun.currentRoom.roomState.tick,
          error: String(error),
        },
        "room tick failed",
      );
      this.stopRunner(room);
      return;
    }

    let nextRun = step.state;
    const nextRoom = nextRun.currentRoom?.roomState ?? null;
    const enteredActive =
      prevRoom.phase === "intro" && nextRoom?.phase === "active" && nextRun.phase === "room";
    if (enteredActive) {
      nextRun = { ...nextRun, inputEpoch: nextRun.inputEpoch + 1, version: nextRun.version + 1 };
    }
    room.run = nextRun;
    this.syncInputsForRoom(room);

    const acks: Record<number, number> = {};
    for (const player of nextRun.players) {
      acks[player.actorId] = room.inputs.get(player.id)?.queue.ack ?? -1;
    }
    const tickEvent: RoomTickEvent = {
      events: step.events,
      epoch: nextRun.inputEpoch,
      tick: nextRoom !== null ? frameTickForRoom(nextRoom) : 0,
      acks,
      previousRun,
      run: nextRun,
    };
    for (const listener of this.tickListeners) {
      try {
        listener(room, tickEvent);
      } catch (error) {
        this.log?.error(
          { event: "tick_listener_error", roomCode: room.code, error: String(error) },
          "tick listener failed",
        );
      }
    }

    const ended = nextRun.phase !== "room" || nextRun.currentRoom === null;
    if (ended) {
      this.stopRunner(room);
      this.syncMembership(room);
      if (nextRun.closed || nextRun.expired) {
        this.cleanupRoomIfClosed(room);
      } else if (this.rooms.has(room.code)) {
        this.emitChanged(room, previousRun, "tick");
      }
      return;
    }
    if (nextRoom !== null && nextRoom.phase !== prevRoom.phase) {
      this.emitChanged(room, previousRun, "tick");
    }
  }

  private cleanupRoomIfClosed(room: RoomRecord): void {
    if (!room.run.closed && !room.run.expired) return;
    this.stopRunner(room);
    room.inputs.clear();
    this.rooms.delete(room.code);
    for (const [sessionId, code] of [...this.sessionRooms]) {
      if (code === room.code) this.sessionRooms.delete(sessionId);
    }
    this.log?.debug({ event: "room_closed", roomCode: room.code }, "room closed");
  }

  private emitChanged(
    room: RoomRecord,
    previousRun: RunState,
    source: RoomChangeEvent["source"],
    notice?: RoomNotice,
  ): void {
    const event: RoomChangeEvent =
      notice === undefined ? { room, previousRun, source } : { room, previousRun, source, notice };
    for (const listener of this.changeListeners) {
      try {
        listener(event);
      } catch (error) {
        this.log?.error(
          { event: "room_listener_error", roomCode: room.code, error: String(error) },
          "room change listener failed",
        );
      }
    }
  }
}
