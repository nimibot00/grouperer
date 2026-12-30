import { fileURLToPath } from "node:url";
import { setFastBalanceEnabled } from "@grouperer/game";
import Fastify, { type FastifyInstance } from "fastify";
import { Server as SocketIOServer } from "socket.io";
import { type AppConfig, loadConfig } from "./config/env.js";
import { SERVER_LIMITS } from "./config/limits.js";
import { registerHealthRoute } from "./http/healthRoute.js";
import { registerSecurityHeaders } from "./http/securityHeaders.js";
import { registerSessionRoute } from "./http/sessionRoute.js";
import { registerStaticSpa } from "./http/staticSpa.js";
import { KeyedTokenBucket } from "./limits/keyedTokenBucket.js";
import { attachRoomGateway, type RoomGateway } from "./realtime/roomGateway.js";
import { attachSocketGateway, type SocketGateway } from "./realtime/socketAuth.js";
import { RoomService } from "./rooms/roomService.js";
import { SessionService } from "./sessions/service.js";
import { type ServerClock, systemClock } from "./util/clock.js";

const DEFAULT_STATIC_DIR = fileURLToPath(new URL("../../web/dist", import.meta.url));

export interface CreateAppOptions {
  readonly config?: AppConfig;
  readonly clock?: ServerClock;
  /** Set false to silence Fastify logs in tests. */
  readonly logger?: boolean;
  /** Built web assets directory; `null` disables static serving (API-only tests). */
  readonly staticDir?: string | null;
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

  if (config.nodeEnv === "production" && process.env.E2E_FAST_BALANCE === "1") {
    app.log.warn(
      { event: "fast_balance_ignored" },
      "E2E_FAST_BALANCE is ignored outside NODE_ENV=test",
    );
  }
  setFastBalanceEnabled(config.e2eFastBalance);

  registerSecurityHeaders(app, config);
  registerHealthRoute(app);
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
  const staticDir = options.staticDir === undefined ? DEFAULT_STATIC_DIR : options.staticDir;
  registerStaticSpa(app, staticDir);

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

  app.addHook("preClose", async () => {
    roomGateway.dispose();
    rooms.dispose();
    socketGateway.dispose();
    sessions.dispose();
    io.disconnectSockets(true);
    io.engine.close();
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
