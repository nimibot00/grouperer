import type { ErrorCode } from "@grouperer/protocol";
import type { FastifyBaseLogger } from "fastify";
import type { Socket, Server as SocketIOServer } from "socket.io";
import type { AppConfig } from "../config/env.js";
import { SERVER_LIMITS } from "../config/limits.js";
import { readSessionToken } from "../http/cookies.js";
import { isOriginAllowed } from "../security/origin.js";
import type { SessionService } from "../sessions/service.js";
import type { ServerClock } from "../util/clock.js";

export interface SessionSocketData {
  sessionId?: string;
  replaced?: boolean;
}

export interface SocketGatewayDeps {
  readonly io: SocketIOServer;
  readonly sessions: SessionService;
  readonly config: AppConfig;
  readonly clock: ServerClock;
  readonly log: Pick<FastifyBaseLogger, "info" | "warn">;
}

export interface SocketGateway {
  /** Number of sessions with a currently attached socket. */
  readonly activeSessionCount: number;
  getActiveSocket(sessionId: string): Socket | undefined;
  /** True while this socket is the session's current tab (false after replacement). */
  isActiveSocket(socket: Socket): boolean;
  dispose(): void;
}

type AuthError = Error & { data: { code: ErrorCode } };

function authError(code: ErrorCode): AuthError {
  const error = new Error(code) as AuthError;
  error.data = { code };
  return error;
}

function socketSessionData(socket: Socket): SessionSocketData {
  return socket.data as SessionSocketData;
}

export function getSocketSessionId(socket: Socket): string | undefined {
  return socketSessionData(socket).sessionId;
}

export function wasSocketReplaced(socket: Socket): boolean {
  return socketSessionData(socket).replaced === true;
}

/**
 * Session-authenticated Socket.IO gateway middleware (C7 §1, SEC-AUTH-01, SEC-CSWSH-01).
 * Origin is checked first, then the HttpOnly session cookie is resolved to a hashed server
 * session. Opening a second socket for the same session sends `session:replaced` to the old
 * socket and disconnects it after 100 ms.
 */
export function attachSocketGateway(deps: SocketGatewayDeps): SocketGateway {
  const { io, sessions, config, clock, log } = deps;
  const activeSockets = new Map<string, Socket>();
  const pendingDisconnects = new Map<string, unknown>();

  io.use((socket, next) => {
    if (!isOriginAllowed(socket.handshake.headers.origin, config.appOrigins)) {
      log.warn({ event: "handshake_failed", reason: "origin" }, "socket handshake rejected");
      next(authError("UNAUTHENTICATED"));
      return;
    }

    const token = readSessionToken(socket.handshake.headers.cookie);
    if (token === undefined) {
      log.warn(
        { event: "handshake_failed", reason: "missing_session" },
        "socket handshake rejected",
      );
      next(authError("UNAUTHENTICATED"));
      return;
    }

    const resolved = sessions.resolve(token);
    if (resolved.status === "missing") {
      log.warn(
        { event: "handshake_failed", reason: "unknown_session" },
        "socket handshake rejected",
      );
      next(authError("UNAUTHENTICATED"));
      return;
    }
    if (resolved.status === "expired") {
      log.warn(
        { event: "handshake_failed", reason: "expired_session" },
        "socket handshake rejected",
      );
      next(authError("SESSION_EXPIRED"));
      return;
    }

    const data = socketSessionData(socket);
    data.sessionId = resolved.session.id;
    data.replaced = false;
    next();
  });

  io.on("connection", (socket) => {
    const data = socketSessionData(socket);
    const sessionId = data.sessionId;
    if (sessionId === undefined) {
      socket.disconnect(true);
      return;
    }

    const previous = activeSockets.get(sessionId);
    if (previous !== undefined && previous.id !== socket.id) {
      const previousData = socketSessionData(previous);
      previousData.replaced = true;
      previous.emit("session:replaced", {});
      const timer = clock.setTimeout(() => {
        pendingDisconnects.delete(previous.id);
        if (previous.connected) previous.disconnect(true);
      }, SERVER_LIMITS.sessionReplacedDisconnectMs);
      pendingDisconnects.set(previous.id, timer);
      log.info(
        { event: "session_replaced", sessionId },
        "session socket replaced by a newer connection",
      );
    }

    activeSockets.set(sessionId, socket);
    log.info({ event: "socket_authenticated", sessionId }, "session socket connected");

    socket.on("disconnect", (reason) => {
      const pending = pendingDisconnects.get(socket.id);
      if (pending !== undefined) {
        clock.clearTimeout(pending);
        pendingDisconnects.delete(socket.id);
      }
      if (activeSockets.get(sessionId) === socket) {
        activeSockets.delete(sessionId);
      }
      log.info({ event: "socket_disconnected", sessionId, reason }, "session socket disconnected");
    });
  });

  return {
    get activeSessionCount(): number {
      return activeSockets.size;
    },
    getActiveSocket(sessionId: string): Socket | undefined {
      return activeSockets.get(sessionId);
    },
    isActiveSocket(socket: Socket): boolean {
      const data = socketSessionData(socket);
      return (
        data.replaced !== true &&
        data.sessionId !== undefined &&
        activeSockets.get(data.sessionId)?.id === socket.id
      );
    },
    dispose(): void {
      for (const timer of pendingDisconnects.values()) {
        clock.clearTimeout(timer);
      }
      pendingDisconnects.clear();
      activeSockets.clear();
    },
  };
}
