import {
  advanceRunClock,
  applyRunCommand,
  buildRoomSnapshot,
  createRun,
  type RunCommand,
  type RunState,
} from "@grouperer/game";
import type { ClientCommand, ProtocolError, RoomSnapshot } from "@grouperer/protocol";
import { errorPayload } from "@grouperer/protocol";
import type { FastifyBaseLogger } from "fastify";
import { SERVER_LIMITS } from "../config/limits.js";
import type { ServerClock } from "../util/clock.js";
import { generateUniqueRoomCode } from "./roomCodes.js";

export interface RoomRecord {
  readonly code: string;
  run: RunState;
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

export interface RoomChangeEvent {
  readonly room: RoomRecord;
  readonly previousRun: RunState;
  readonly source: "command" | "sweep";
}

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

/** In-memory rooms keyed by 6-char codes; wraps the pure RunState engine (F-034). */
export class RoomService {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly sessionRooms = new Map<string, string>();
  private readonly listeners = new Set<(event: RoomChangeEvent) => void>();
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
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  snapshotFor(sessionId: string): RoomSnapshot | null {
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return null;
    return buildRoomSnapshot(room.run, {
      serverNow: this.clock.now(),
      viewerId: sessionId,
    });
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

  createRoom(sessionId: string, rawName: string): RoomCommandOutcome {
    if (this.sessionRooms.has(sessionId)) return fail("ALREADY_IN_ROOM");
    if (this.rooms.size >= this.maxActiveRooms)
      return fail("INVALID_STATE", "Room capacity reached.");
    const code = this.generateCode((candidate) => this.rooms.has(candidate));
    const nowMs = this.clock.now();
    const base = createRun({ roomCode: code, nowMs });
    const joined = applyRunCommand(
      base,
      { type: "room:join", playerId: sessionId, name: rawName },
      nowMs,
    );
    if (!joined.ok) return { ok: false, error: joined.error };
    const room: RoomRecord = { code, run: joined.state };
    this.rooms.set(code, room);
    this.sessionRooms.set(sessionId, code);
    this.emitChanged(room, base, "command");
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
    this.emitChanged(room, previous, "command");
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
    this.cleanupRoomIfClosed(room);
    if (this.rooms.has(room.code)) this.emitChanged(room, previous, "command");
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
    this.emitChanged(room, previous, "command");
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
        this.emitChanged(room, previous, "command");
      }
      return room;
    }
    // Tab replacement/reconnect while already marked connected still resets input epoch (C2 §1).
    room.run = {
      ...previous,
      inputEpoch: previous.inputEpoch + 1,
      version: previous.version + 1,
    };
    this.emitChanged(room, previous, "command");
    return room;
  }

  disconnectSession(sessionId: string): RoomRecord | null {
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return null;
    const previous = room.run;
    const result = applyRunCommand(
      previous,
      { type: "player:disconnect", playerId: sessionId },
      this.clock.now(),
    );
    if (!result.ok) return room;
    if (result.state !== previous) {
      room.run = result.state;
      this.emitChanged(room, previous, "command");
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
        this.syncMembership(room);
        this.emitChanged(room, previous, "sweep");
      }
      this.cleanupRoomIfClosed(room);
    }
  }

  dispose(): void {
    if (this.sweepTimer !== null) {
      this.clock.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.listeners.clear();
  }

  private runForMember(sessionId: string, runCommand: RunCommand): RoomCommandOutcome {
    const room = this.getRoomForSession(sessionId);
    if (room === undefined) return fail("NOT_IN_ROOM");
    const previous = room.run;
    const result = applyRunCommand(previous, runCommand, this.clock.now());
    if (!result.ok) return { ok: false, error: result.error };
    room.run = result.state;
    this.syncMembership(room);
    this.cleanupRoomIfClosed(room);
    if (this.rooms.has(room.code)) this.emitChanged(room, previous, "command");
    return { ok: true, room };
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

  private cleanupRoomIfClosed(room: RoomRecord): void {
    if (!room.run.closed && !room.run.expired) return;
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
  ): void {
    for (const listener of this.listeners) {
      try {
        listener({ room, previousRun, source });
      } catch (error) {
        this.log?.error(
          { event: "room_listener_error", roomCode: room.code, error: String(error) },
          "room change listener failed",
        );
      }
    }
  }
}
