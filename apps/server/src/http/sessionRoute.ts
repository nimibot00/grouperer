import { fail } from "@grouperer/protocol";
import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../config/env.js";
import { SERVER_LIMITS } from "../config/limits.js";
import type { KeyedTokenBucket } from "../limits/keyedTokenBucket.js";
import { isOriginAllowed } from "../security/origin.js";
import type { SessionService } from "../sessions/service.js";
import type { ServerClock } from "../util/clock.js";
import { buildSessionCookieHeader, readSessionToken } from "./cookies.js";

export interface SessionRouteDeps {
  readonly sessions: SessionService;
  readonly rateLimiter: KeyedTokenBucket;
  readonly config: AppConfig;
  readonly clock: ServerClock;
}

/** `POST /api/session` — Origin-checked, rate-limited anonymous session issuance/refresh (C7 §1). */
export function registerSessionRoute(app: FastifyInstance, deps: SessionRouteDeps): void {
  const { sessions, rateLimiter, config, clock } = deps;

  app.post("/api/session", async (request, reply) => {
    if (!isOriginAllowed(request.headers.origin, config.appOrigins)) {
      request.log.warn({ event: "origin_rejected", scope: "session" }, "session origin rejected");
      return reply.code(403).send(fail("UNAUTHENTICATED", "Origin not allowed."));
    }

    const nowMs = clock.now();
    if (!rateLimiter.consume(request.ip, nowMs)) {
      request.log.warn({ event: "rate_limited", scope: "session" }, "session rate limited");
      return reply.code(429).send(fail("RATE_LIMITED"));
    }

    const existingToken = readSessionToken(request.headers.cookie);
    const issued = sessions.createOrRefresh(existingToken);
    reply.header(
      "Set-Cookie",
      buildSessionCookieHeader(issued.token, {
        secure: config.secureCookies,
        maxAgeSeconds: Math.floor(SERVER_LIMITS.sessionTtlMs / 1000),
      }),
    );
    reply.header("Cache-Control", "no-store");
    request.log.info(
      {
        event: issued.refreshed ? "session_refreshed" : "session_created",
        sessionId: issued.session.id,
      },
      "anonymous session issued",
    );
    return reply.code(204).send();
  });
}
