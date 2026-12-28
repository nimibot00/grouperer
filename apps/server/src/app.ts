import Fastify, { type FastifyInstance } from "fastify";
import { Server as SocketIOServer } from "socket.io";
import { type AppConfig, loadConfig } from "./config/env.js";
import { SERVER_LIMITS } from "./config/limits.js";
import { registerSessionRoute } from "./http/sessionRoute.js";
import { KeyedTokenBucket } from "./limits/keyedTokenBucket.js";
import { attachRoomGateway, type RoomGateway } from "./realtime/roomGateway.js";
import { attachSocketGateway, type SocketGateway } from "./realtime/socketAuth.js";
import { RoomService } from "./rooms/roomService.js";
import { SessionService } from "./sessions/service.js";
import { type ServerClock, systemClock } from "./util/clock.js";

export interface CreateAppOptions {
  readonly config?: AppConfig;
  readonly clock?: ServerClock;
  /** Set false to silence Fastify logs in tests. */
  readonly logger?: boolean;
}

export interface AppHandle {
  readonly app: FastifyInstance;
  readonly io: SocketIOServer;
  readonly config: AppConfig;
  readonly clock: ServerClock;
  readonly sessions: SessionService;
  readonly sessionRateLimiter: KeyedTokenBucket;
  readonly socketGateway: SocketGateway;
  readonly roomGateway: RoomGateway;
  readonly rooms: RoomService;
  close(): Promise<void>;
}

/** Build the Fastify HTTP app and Socket.IO gateway (sessions only in F-033). */
export function createApp(options: CreateAppOptions = {}): AppHandle {
  const config = options.config ?? loadConfig();
  const clock = options.clock ?? systemClock;

  const app = Fastify({
    logger: options.logger === false ? false : { level: config.logLevel },
    trustProxy: config.trustProxy,
    bodyLimit: SERVER_LIMITS.maxSocketBufferBytes,
  });

  const sessionRateLimiter = new KeyedTokenBucket({
    capacity: SERVER_LIMITS.sessionPerMinute,
    refillTokens: SERVER_LIMITS.sessionPerMinute,
    refillWindowMs: SERVER_LIMITS.sessionRateWindowMs,
  });

  const sessions = new SessionService({
    clock,
    ttlMs: config.sessionTtlMs,
    sweepIntervalMs: config.sessionSweepIntervalMs,
    onSweep: (removed) => {
      sessionRateLimiter.cleanup(clock.now());
      if (removed > 0) {
        app.log.debug({ event: "sessions_swept", removed }, "expired sessions swept");
      }
    },
  });

  registerSessionRoute(app, { sessions, rateLimiter: sessionRateLimiter, config, clock });

  const io = new SocketIOServer(app.server, {
    path: "/socket.io/",
    transports: ["websocket"],
    maxHttpBufferSize: SERVER_LIMITS.maxSocketBufferBytes,
    perMessageDeflate: false,
    serveClient: false,
  });

  const socketGateway = attachSocketGateway({ io, sessions, config, clock, log: app.log });
  const rooms = new RoomService({
    clock,
    log: app.log,
    maxActiveRooms: config.maxActiveRooms,
  });
  const roomGateway = attachRoomGateway({
    io,
    rooms,
    socketGateway,
    clock,
    log: app.log,
  });

  app.addHook("onClose", async () => {
    roomGateway.dispose();
    rooms.dispose();
    socketGateway.dispose();
    sessions.dispose();
    await io.close();
  });

  return {
    app,
    io,
    config,
    clock,
    sessions,
    sessionRateLimiter,
    socketGateway,
    roomGateway,
    rooms,
    close: () => app.close(),
  };
}
