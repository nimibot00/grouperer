import {
  buildGameEvents,
  buildGameFrame,
  buildRoomSnapshot,
  frameTickForRoom,
} from "@grouperer/game";
import type { GameFrame, Notice, RoomSnapshot } from "@grouperer/protocol";
import { CLIENT_COMMAND_NAMES, fail, ok, parseClientCommand } from "@grouperer/protocol";
import type { FastifyBaseLogger } from "fastify";
import type { Socket, Server as SocketIOServer } from "socket.io";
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

/** Wire Socket.IO commands, inputs, connections and snapshots to RoomService (F-036). */
export function attachRoomGateway(deps: RoomGatewayDeps): RoomGateway {
  const { io, rooms, socketGateway, clock, log } = deps;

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

    for (const name of CLIENT_COMMAND_NAMES) {
      socket.on(name, (payload: unknown, ack?: unknown) => {
        const respond = typeof ack === "function" ? (ack as (value: unknown) => void) : undefined;
        if (!socketGateway.isActiveSocket(socket)) {
          respond?.(fail("SESSION_REPLACED"));
          return;
        }
        const parsed = parseClientCommand(name, payload);
        if (!parsed.ok) {
          respond?.(fail("INVALID_STATE", "Invalid command payload."));
          return;
        }
        const outcome = rooms.execute(sessionId, parsed.command);
        if (!outcome.ok) {
          respond?.({ ok: false, error: outcome.error });
          return;
        }
        respond?.(ok());
      });
    }

    socket.on("input", (payload: unknown) => {
      if (!socketGateway.isActiveSocket(socket)) return;
      rooms.submitInput(sessionId, payload);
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
      io.off("connection", onConnection);
    },
  };
}
