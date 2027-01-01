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
  Permissions-Policy, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`,
  `Cross-Origin-Resource-Policy: same-origin`, and HSTS outside development. Hashed `/assets/`
  are immutable-cached; HTML and SPA fallbacks are `no-cache`.
  `SIGINT`/`SIGTERM` run graceful shutdown that stops runners, disconnects sockets,
  and closes the HTTP server.
- Socket.IO middleware rejects missing/invalid/expired session cookies and disallowed/missing
  Origins with stable `connect_error` codes (`UNAUTHENTICATED`, `SESSION_EXPIRED`).
- One active socket per session: a second connection receives `session:replaced` on the old
  socket and disconnects it after 100 ms; `SocketGateway` exposes active-socket checks for
  command handlers.
- `TRUST_PROXY` is strict (`false` unless explicitly `true`); `APP_ORIGINS` is required in
  production and parsed as normalized exact origins.

### Config hardening review (2027-01)

- **Dependency advisory fix:** `pnpm.overrides.glob = 15.0.14` replaces the vulnerable transitive
  `glob` pulled by `@fastify/static`; CI and release audits now fail at `moderate` (previously
  `high`). Dependabot also tracks Docker base-image updates.
- **Production log guard:** `LOG_LEVEL=trace` is rejected at boot when `NODE_ENV=production`
  (tested in `securityPrimitives.test.ts`); `.env.example` documents safe defaults and `pnpm start`
  loads `.env` via `--env-file-if-exists`.
- **Container runtime hardening:** CI boots the image with `--read-only --tmpfs /tmp
  --cap-drop ALL --security-opt no-new-privileges`; deployment docs use the same flags.
- **Release gate parity:** the tag release workflow now runs Playwright E2E in addition to
  `pnpm verify`, load smoke and the container build.
- **Browser hardening/usability:** `Cross-Origin-Opener-Policy` and
  `Cross-Origin-Resource-Policy` headers added; viewport no longer disables pinch zoom; favicon is
  self-hosted (no external requests).

### Hardening & release (M4)

- **E2E fast-balance guard (F-055):** `e2eFastBalance` is enabled only when `NODE_ENV=test` and
  `E2E_FAST_BALANCE=1`; production logs `fast_balance_ignored` and ignores it. No client input or
  endpoint can toggle it. Tests: `apps/server/test/fastBalanceGuard.test.ts`,
  `packages/game/test/fastBalance.test.ts`.
- **E2E automation hook isolation:** the web autopilot hook is compiled only in the `e2e` Vite
  mode (`__E2E_BUILD__`); production builds dead-code-eliminate it and `scripts/check-budgets.mjs`
  rejects E2E/axe assets in production `dist`. The hook submits ordinary server-validated
  `InputFrame` intents only.
- **Boundary & budget enforcement (F-056):** `scripts/check-boundaries.mjs` scans web package deps
  and imports for `game`/server references; `scripts/check-budgets.mjs` enforces initial ≤250 KB /
  game route ≤700 KB gzip; `scripts/check-frame-budget.mjs` enforces ≤6 KB frames;
  `scripts/load-smoke.mjs` runs short 4-player bot load smoke in CI.
- **Container hardening (F-057):** multi-stage `node:26.15.1-slim` image, production-only deps,
  non-root `node` user, `/healthz` healthcheck, no secrets/origins baked (supplied at runtime);
  `.dockerignore` excludes git/env/tests/coverage; CI boots the image and verifies `/healthz`,
  SPA HTML and non-root UID.
- **Supply chain/CI:** frozen lockfile, production audit, SHA-pinned actions, `contents: read`;
  commitlint on PRs.
- **Client privacy/recovery:** session cookie is HttpOnly/SameSite=Lax/Secure-in-prod; no
  third-party scripts/analytics; recovery/settings state is localStorage-only (no secrets/tokens);
  logs contain event ids/counts only.

## SEC test mapping

| ID | Control | Tests / status |
| --- | --- | --- |
| SEC-AIM-01 | Server-authoritative hitscan, rewind clamp, fire rate, boons | `packages/game/test/hitscan.test.ts`, `fire.test.ts`, `apps/server/test/integrationSec.test.ts` (rewound shots at 0/60/120/180 ms RTT, stale/future `viewTick` clamp, malformed input rejection) |
| SEC-NET-01 | Movement/dash/collision authority | `packages/sim/test/*`, `packages/game/test/collision.test.ts`, `apps/server/test/fullRunIntegration.test.ts` (server-driven full run invariant/frame validation) |
| SEC-NET-02 | Input queue/seq/rate limits | `apps/server/test/roomRunner.test.ts`, `securityLimits.test.ts` (input bucket, violations disconnect, command rate limit) |
| SEC-RUN-01 | Server-owned map/votes/offers/seeds | `packages/game/test/runEngine.test.ts`, `rewardOffers.test.ts`, `apps/server/test/roomGateway.test.ts`, `runBinding.test.ts`, `fullRunIntegration.test.ts` (vote/phase guards, dedupe, rematch seed reset) |
| SEC-STATE-01 | Server-tick revives, puzzles, cooldowns, results | `packages/game/test/runeRoom.test.ts`, `emberRoom.test.ts`, `runEngine.test.ts`, `apps/server/test/runBinding.test.ts`, `fullRunIntegration.test.ts` (deadlines/caps, full-run results) |
| SEC-AUTH-01 | No-session handshake reject, session replacement, host/member guards | `apps/server/test/socketAuth.test.ts`, `sessionHttp.test.ts`, `roomGateway.test.ts`, `reconnectPhases.test.ts` |
| SEC-CSWSH-01 | Origin allowlist on HTTP + handshake, cookie flags; CSP/headers | `sessionHttp.test.ts`, `socketAuth.test.ts`, `securityPrimitives.test.ts`, `httpHardening.test.ts` (CSP/security headers) |
| SEC-DOS-01 | Frame/transport caps, rate limits, room/entity caps | `sessionHttp.test.ts`, `socketAuth.test.ts`, `securityLimits.test.ts` (session/input/command/join rate limits, active-room cap, 8 KB buffer close), `fullRunIntegration.test.ts` (frame/event/snapshot budgets) |
| SEC-XSS-01 | Name validation, escaping, CSP | Protocol name validation tests (`packages/protocol/test/*`), `httpHardening.test.ts` CSP/static serving |
| SEC-BOUNDARY-01 | Web never imports game/server | `scripts/check-boundaries.mjs` (runs in `pnpm verify`/CI; scans web package deps + source imports), Playwright lazy-chunk check (`tests/e2e/run.spec.ts`) |
| SEC-SUPPLY-01 | Frozen lockfile, production audit, pinned actions, non-root container, glob override | `.github/workflows/ci.yml`, `Dockerfile`, `tests/tooling/dockerfile.test.ts`, `tests/tooling/config.test.ts` |
| SEC-E2E-01 | Guarded fast-balance profile and E2E hook not present in production | `apps/server/test/fastBalanceGuard.test.ts`, `packages/game/test/fastBalance.test.ts`, `scripts/check-budgets.mjs` |

## Integration test tools

- `apps/server/test/fullRunIntegration.test.ts`: 4-client Socket.IO full run (6 rooms, votes,
  rewards, boss, results, rematch) with frame/event/snapshot validation.
- `apps/server/test/reconnectPhases.test.ts`: reconnect across lobby, map, room
  intro/active/cleared/failed, reward, and results.
- `apps/server/test/integrationSec.test.ts`: seeded lag/loss simulator, hit registration under
  0/60/120/180 ms RTT, and `viewTick` abuse clamps.
- `apps/server/test/helpers/lagSimulator.ts`: deterministic `rttMs`/`jitterMs`/`dropRate`
  delivery wrapper with injectable scheduling.

## Logging rules

Structured security events use `event` plus session/room ids and counts only. Cookies, session
tokens, raw input streams, and client IPs are never logged.
