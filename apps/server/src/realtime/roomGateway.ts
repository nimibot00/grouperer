import {
  buildGameEvents,
  buildGameFrame,
  buildRoomSnapshot,
  frameTickForRoom,
} from "@grouperer/game";
import type {
  ClientCommandName,
  ErrorCode,
  GameFrame,
  Notice,
  RoomSnapshot,
} from "@grouperer/protocol";
import {
  CLIENT_COMMAND_NAMES,
  COMMAND_SCHEMAS,
  fail,
  ok,
  parseClientCommand,
} from "@grouperer/protocol";
import type { FastifyBaseLogger } from "fastify";
import type { Socket, Server as SocketIOServer } from "socket.io";
import { SERVER_LIMITS } from "../config/limits.js";
import { InputGuard } from "../limits/inputGuard.js";
import { KeyedTokenBucket } from "../limits/keyedTokenBucket.js";
import type { RoomChangeEvent, RoomRecord, RoomService } from "../rooms/roomService.js";
import type { ServerClock } from "../util/clock.js";
import { getSocketSessionId, type SocketGateway, wasSocketReplaced } from "./socketAuth.js";

export interface RoomGatewayDeps {
  readonly io: SocketIOServer;
  readonly rooms: RoomService;
  readonly socketGateway: SocketGateway;
  readonly clock: ServerClock;
  readonly log: Pick<FastifyBaseLogger, "warn" | "error" | "debug">;
}

export interface RoomGateway {
  /** Send a fresh snapshot to one session's active socket (if connected). */
  sendSnapshot(sessionId: string, room: RoomRecord, notice?: Notice): void;
  dispose(): void;
}

function invalidPayloadCode(commandName: ClientCommandName, payload: unknown): ErrorCode {
  const parsed = COMMAND_SCHEMAS[commandName].safeParse(payload);
  if (parsed.success) return "INVALID_STATE";
  const field = String(parsed.error.issues[0]?.path[0] ?? "");
  if (field === "name") return "NAME_INVALID";
  if (field === "code") return "ROOM_NOT_FOUND";
  if (field === "option" || field === "playerId") return "INVALID_OPTION";
  return "INVALID_STATE";
}

/** Wire Socket.IO commands, inputs, connections and snapshots to RoomService (F-036). */
export function attachRoomGateway(deps: RoomGatewayDeps): RoomGateway {
  const { io, rooms, socketGateway, clock, log } = deps;
  const inputGuard = new InputGuard();
  const commandLimiter = new KeyedTokenBucket({
    capacity: SERVER_LIMITS.commandPerMinute,
    refillTokens: SERVER_LIMITS.commandPerMinute,
    refillWindowMs: SERVER_LIMITS.commandRateWindowMs,
  });
  const joinLimiter = new KeyedTokenBucket({
    capacity: SERVER_LIMITS.joinCreatePerMinute,
    refillTokens: SERVER_LIMITS.joinCreatePerMinute,
    refillWindowMs: SERVER_LIMITS.commandRateWindowMs,
  });
  const cleanupTimer = clock.setInterval(() => {
    const now = clock.now();
    inputGuard.cleanup(now);
    commandLimiter.cleanup(now);
    joinLimiter.cleanup(now);
  }, SERVER_LIMITS.limitCleanupIntervalMs);

  function rateLimitedDisconnect(socket: Socket, sessionId: string): void {
    log.warn(
      { event: "rate_limited_disconnect", sessionId },
      "disconnected socket after repeated input violations",
    );
    if (socket.connected) socket.disconnect(true);
  }

  function buildSnapshot(room: RoomRecord, viewerId: string, notice?: Notice): RoomSnapshot {
    return buildRoomSnapshot(room.run, {
      serverNow: clock.now(),
      viewerId,
      ...(notice !== undefined ? { notice } : {}),
    });
  }

  function sendSnapshot(sessionId: string, room: RoomRecord, notice?: Notice): void {
    const socket = socketGateway.getActiveSocket(sessionId);
    if (socket === undefined) return;
    socket.emit("room:snapshot", buildSnapshot(room, sessionId, notice));
  }

  function broadcastRoom(room: RoomRecord, event?: RoomChangeEvent): void {
    const notice = event?.notice;
    const recipientNotice =
      notice !== undefined && notice.toSessionId === undefined
        ? { code: notice.code, message: notice.message }
        : undefined;
    for (const sessionId of rooms.sessionIdsInRoom(room.code)) {
      sendSnapshot(sessionId, room, recipientNotice);
    }
    if (notice?.toSessionId !== undefined) {
      sendSnapshot(notice.toSessionId, room, { code: notice.code, message: notice.message });
    }
  }

  const unsubscribe = rooms.subscribe((event) => {
    broadcastRoom(event.room, event);
  });

  function buildInitialFrame(room: RoomRecord, sessionId: string): GameFrame | null {
    const roomState = room.run.currentRoom?.roomState;
    if (room.run.phase !== "room" || roomState === undefined) return null;
    if (!room.run.players.some((player) => player.id === sessionId)) return null;
    return buildGameFrame(roomState, {
      epoch: room.run.inputEpoch,
      ack: rooms.inputAckFor(sessionId),
      tick: frameTickForRoom(roomState),
    });
  }

  const unsubscribeTicks = rooms.subscribeTick((room, event) => {
    const roomState = event.run.currentRoom?.roomState;
    if (roomState === undefined) return;
    if (event.events.length > 0) {
      const batch = buildGameEvents(event.epoch, event.tick, event.events);
      for (const sessionId of rooms.sessionIdsInRoom(room.code)) {
        const socket = socketGateway.getActiveSocket(sessionId);
        if (socket !== undefined) socket.emit("game:events", batch);
      }
    }
    for (const player of event.run.players) {
      const socket = socketGateway.getActiveSocket(player.id);
      if (socket === undefined) continue;
      const frame = buildGameFrame(roomState, {
        epoch: event.epoch,
        ack: event.acks[player.actorId] ?? -1,
        tick: event.tick,
      });
      socket.volatile.emit("game:frame", frame);
    }
  });

  const onConnection = (socket: Socket): void => {
    const sessionId = getSocketSessionId(socket);
    if (sessionId === undefined) {
      socket.disconnect(true);
      return;
    }

    // Reattach to roster player if this session is a member; emits snapshots on change.
    const room = rooms.connectSession(sessionId);
    if (room !== null) {
      const frame = buildInitialFrame(room, sessionId);
      if (frame !== null) socket.emit("game:frame", frame);
    }

    const remoteAddress = socket.handshake.address || "unknown";

    for (const name of CLIENT_COMMAND_NAMES) {
      socket.on(name, (payload: unknown, ack?: unknown) => {
        const respond = typeof ack === "function" ? (ack as (value: unknown) => void) : undefined;
        if (!socketGateway.isActiveSocket(socket)) {
          respond?.(fail("SESSION_REPLACED"));
          return;
        }
        const nowMs = clock.now();
        if (!commandLimiter.consume(sessionId, nowMs)) {
          log.warn({ event: "rate_limited", scope: "command", sessionId }, "command rate limited");
          respond?.(fail("RATE_LIMITED"));
          return;
        }
        if (
          (name === "room:create" || name === "room:join") &&
          !joinLimiter.consume(remoteAddress, nowMs)
        ) {
          log.warn(
            { event: "rate_limited", scope: "room_join", sessionId },
            "room join/create rate limited",
          );
          respond?.(fail("RATE_LIMITED"));
          return;
        }
        const parsed = parseClientCommand(name, payload);
        if (!parsed.ok) {
          respond?.(fail(invalidPayloadCode(name, payload), "Invalid command payload."));
          return;
        }
        let outcome: ReturnType<RoomService["execute"]>;
        try {
          outcome = rooms.execute(sessionId, parsed.command);
        } catch (error) {
          log.error(
            { event: "command_error", commandName: name, sessionId, error: String(error) },
            "command handler failed",
          );
          respond?.(fail("INTERNAL_ERROR"));
          return;
        }
        if (!outcome.ok) {
          respond?.({ ok: false, error: outcome.error });
          return;
        }
        respond?.(ok());
      });
    }

    socket.on("input", (payload: unknown) => {
      if (!socketGateway.isActiveSocket(socket)) return;
      const nowMs = clock.now();
      if (!inputGuard.consumeToken(sessionId, nowMs)) {
        if (inputGuard.recordViolation(sessionId, nowMs)) {
          rateLimitedDisconnect(socket, sessionId);
        }
        return;
      }
      const result = rooms.submitInput(sessionId, payload);
      if (!result.ok && inputGuard.recordViolation(sessionId, nowMs)) {
        rateLimitedDisconnect(socket, sessionId);
      }
    });

    socket.on("disconnect", (reason) => {
      if (wasSocketReplaced(socket)) return;
      log.debug({ event: "socket_room_disconnect", sessionId, reason }, "socket disconnected");
      rooms.disconnectSession(sessionId);
    });
  };

  io.on("connection", onConnection);

  return {
    sendSnapshot,
    dispose(): void {
      unsubscribe();
      unsubscribeTicks();
      clock.clearInterval(cleanupTimer);
      io.off("connection", onConnection);
    },
  };
}
