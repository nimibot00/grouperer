# ADR 0007: Hardening, guarded E2E profile, container release

- Status: Accepted
- Date: 2026-12-30
- Related: `PLAN.md` §4.9, §6–§7; `docs/system-contracts.md` C8; issues #52–#60, #126

## Context

M0–M3 delivered the locked architecture: pure deterministic `sim`/`game`, Fastify + Socket.IO
server, React/R3F client, anonymous in-memory rooms and security baseline. M4 needs to harden and
release `v0.1.0` without changing locked contracts: E2E coverage of real browser flows, bundle/frame
budgets, dependency boundary enforcement, a production container, documentation, and a repeatable
release process. Playwright E2E must complete six-room runs against the real server in CI quickly
and reliably, and test-only acceleration must never be reachable in production or toggleable by a
client.

## Decision

- **Guarded fast-balance profile:** `packages/game/src/content/fastBalance.ts` is configured only
  from server `AppConfig.e2eFastBalance`, which is true only when `NODE_ENV=test` and
  `E2E_FAST_BALANCE=1`. Production logs a warning and ignores it. The profile changes balance
  values and the first-run seed (`E2E2E2`) only; every rule (puzzles, votes, revives, shove,
  Sibling Rivalry, collisions) stays active. The normalized target values are documented in
  `docs/system-contracts.md` C8 §4 and implemented as a starting profile (including short
  intro/clear/fail ticks, 3 s vote deadline and high enemy damage/short bleed-out for deterministic
  defeat-path tests).
- **E2E build-only automation hook:** the web build defines `__E2E_BUILD__` false in normal/dev
  builds and true only for `vite build --mode e2e`. Only that build dynamically loads
  `apps/web/src/e2e/e2eHook.ts`, which exposes an autopilot that produces ordinary client
  `InputFrame` intents through the normal sampler/socket path; no server endpoints or shortcuts are
  added. Production builds dead-code-eliminate the branch, and the bundle budget script fails if
  E2E assets/axe leak into production `dist`.
- **CI quality gates:** `pnpm verify` additionally runs dependency boundary scanning
  (`scripts/check-boundaries.mjs`), gzip bundle budgets (initial ≤250 KB, lazy game route ≤700 KB,
  `scripts/check-budgets.mjs`), and a deterministic 6 KB frame-budget check
  (`scripts/check-frame-budget.mjs`). CI adds a short 4-player bot load smoke, an E2E job, and a
  container job. Actions remain SHA-pinned with `permissions: contents: read`.
- **Production image:** multi-stage `Dockerfile` based on `node:26.15.1-slim`; builder installs
  full workspace and runs `pnpm build`; runtime installs production-only dependencies, copies only
  compiled dist artifacts, runs as the unprivileged `node` user, exposes 3000 and defines a
  `HEALTHCHECK` against `/healthz`. No origins/secrets are baked; `APP_ORIGINS` and `PORT` are
  supplied at deploy time (`docs/deployment.md`).
- **Docs/recipes/ADRs:** final docs own the game design, architecture, security mapping, testing
  workflow, deployment, recipes and `CHANGELOG.md` release notes. ADRs 0001–0006 remain immutable;
  this ADR records M4 operational decisions.
- **Release:** version `0.1.0`, curated `CHANGELOG.md`, release workflow/tag `v0.1.0`; deployment
  stays manual and approved (no auto-deploy).

## Consequences

- E2E can run a complete two-browser six-room run, rematch, defeat, reconnect, mobile and axe
  checks in about a minute in CI while exercising real server rules.
- Production bundles stay small and free of test hooks/code; local/CI budget regressions fail
  before merge.
- Container images are reproducible, non-root and health-checkable; in-memory rooms still mean
  restarts lose active runs (documented, ADR 0004 unchanged).
- Normal-mode golden hashes/bot telemetry are unaffected because fast profile and autopilot are
  inert in normal builds/test runs.

## Alternatives considered

- **Cheat/debug endpoints or client-triggerable fast mode:** rejected; violates authority and C8
  guard requirements.
- **Mocking WebSocket/game state in E2E:** rejected; would miss real netcode/reconnect/mobile/UI
  integration bugs. The E2E hook only drives normal input intent.
- **Testing against full normal balance in E2E:** too slow/flaky for CI; the guarded profile keeps
  rules intact while shortening timers and enemy HP.
- **pnpm deploy for runtime image:** workable, but an explicit runtime `pnpm install --prod` with
  copied compiled dists keeps paths predictable for static SPA serving and is simpler to audit.

## References

- `packages/game/src/content/fastBalance.ts`
- `apps/web/src/e2e/e2eHook.ts`, `tests/e2e/*`, `playwright.config.ts`
- `scripts/check-boundaries.mjs`, `scripts/check-budgets.mjs`, `scripts/check-frame-budget.mjs`,
  `scripts/load-smoke.mjs`
- `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`
- `docs/testing.md`, `docs/deployment.md`, `docs/security.md`, `docs/game-design.md`
- `CHANGELOG.md`, `docs/release-checklist.md`
- `docs/backlog.md` F-055–F-060
