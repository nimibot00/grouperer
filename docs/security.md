# Security Baseline & SEC Test Mapping

> Normative source: [`PLAN.md`](../PLAN.md) §5 and [`docs/system-contracts.md`](./system-contracts.md) C7.
> This file tracks the implementation/tests for each `SEC-*` control as milestones land.

## Controls implemented so far

### Sessions & handshake (F-033)

- `POST /api/session`: exact Origin allowlist check, per-IP token bucket (30/min), no body, `204`
  with an opaque 256-bit base64url token in `grp_session`.
- Cookie flags: `Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=86400`, and `Secure` in production.
- Server stores only `SHA-256(token)` in memory; tokens are never logged or returned in bodies.
- Sessions expire after 24 h; a periodic injectable-clock sweep removes expired records.
- Socket.IO: WebSocket transport only, 8 KB `maxHttpBufferSize`, `perMessageDeflate: false`,
  `serveClient: false`, 8 KB Fastify body limit.
- Limits (F-039): per-session input token bucket (35/s, burst 40) and 60
  dropped/violation frames in 10 s disconnect with `RATE_LIMITED`; non-input commands
  10/min per session; room create/join 20/min per IP; active-room cap from config;
  invalid payloads map to stable codes; unexpected command errors map to `INTERNAL_ERROR`.
- HTTP hardening (F-040): `GET /healthz` returns `{"ok":true}` with no auth/details;
  built SPA assets and HTML fallback are served from `apps/web/dist` (never rewriting
  `/api/`, `/healthz`, `/socket.io/`), with CSP, nosniff, Referrer-Policy,
  Permissions-Policy, `X-Frame-Options: DENY`, and HSTS outside development.
  `SIGINT`/`SIGTERM` run graceful shutdown that stops runners, disconnects sockets,
  and closes the HTTP server.
- Socket.IO middleware rejects missing/invalid/expired session cookies and disallowed/missing
  Origins with stable `connect_error` codes (`UNAUTHENTICATED`, `SESSION_EXPIRED`).
- One active socket per session: a second connection receives `session:replaced` on the old
  socket and disconnects it after 100 ms; `SocketGateway` exposes active-socket checks for
  command handlers.
- `TRUST_PROXY` is strict (`false` unless explicitly `true`); `APP_ORIGINS` is required in
  production and parsed as normalized exact origins.

## SEC test mapping

| ID | Control | Tests / status |
| --- | --- | --- |
| SEC-AIM-01 | Server-authoritative hitscan, rewind clamp, fire rate, boons | `packages/game/test/hitscan.test.ts`, `fire.test.ts` (game layer); server boundary pending F-041 |
| SEC-NET-01 | Movement/dash/collision authority | `packages/sim/test/*`, `packages/game/test/collision.test.ts` (sim/game); server boundary pending F-041 |
| SEC-NET-02 | Input queue/seq/rate limits | `apps/server/test/roomRunner.test.ts`, `securityLimits.test.ts` (input bucket, violations disconnect, command rate limit) |
| SEC-RUN-01 | Server-owned map/votes/offers/seeds | `packages/game/test/runEngine.test.ts`, `rewardOffers.test.ts`; server wiring pending F-038/F-041 |
| SEC-STATE-01 | Server-tick revives, puzzles, cooldowns, results | `packages/game/test/runeRoom.test.ts`, `emberRoom.test.ts`, `runEngine.test.ts`; server wiring pending F-041 |
| SEC-AUTH-01 | No-session handshake reject, session replacement, host/member guards | `apps/server/test/socketAuth.test.ts`, `sessionHttp.test.ts`; host/member command guards pending F-034/F-036/F-041 |
| SEC-CSWSH-01 | Origin allowlist on HTTP + handshake, cookie flags; CSP/headers | `sessionHttp.test.ts`, `socketAuth.test.ts`, `securityPrimitives.test.ts`, `httpHardening.test.ts` (CSP/security headers) |
| SEC-DOS-01 | Frame/transport caps, rate limits, room/entity caps | `sessionHttp.test.ts`, `socketAuth.test.ts`, `securityLimits.test.ts` (session/input/command/join rate limits, active-room cap, 8 KB buffer close) |
| SEC-XSS-01 | Name validation, escaping, CSP | Protocol name validation tests (`packages/protocol/test/*`), `httpHardening.test.ts` CSP/static serving |
| SEC-BOUNDARY-01 | Web never imports game/server | CI boundary check pending F-056 |
| SEC-SUPPLY-01 | Frozen lockfile, production audit, pinned actions | `.github/workflows/ci.yml` |

## Logging rules

Structured security events use `event` plus session/room ids and counts only. Cookies, session
tokens, raw input streams, and client IPs are never logged.
