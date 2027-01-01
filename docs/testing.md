# Grouperer — Testing Guide

> Normative test requirements: `docs/system-contracts.md` C8; CI gates: `PLAN.md` §6.
> Commands are also listed in `AGENTS.md` and `README.md`.

## 1. Test pyramid

| Layer | Tool | Location | What it covers |
| --- | --- | --- | --- |
| Unit / property | Vitest (+ fast-check) | `packages/protocol/test`, `packages/sim/test`, `packages/game/test` | Schemas/codecs/guard fuzz, movement/dash/static collision invariants, fire cadence, hitscan/rewind, damage, shove/pinball, AI, boons, room scripts, run engine, generators (200-seed batches). |
| Content/balance | Vitest | `packages/game/test/contentRegistry.test.ts`, `fastBalance.test.ts`, `botsRun.test.ts` | Contract values, golden seeds/hashes, 200-seed full-run bot batches, fast-profile guard behavior and reset. |
| Server unit/integration | Vitest + real Socket.IO on ephemeral ports + fake clock | `apps/server/test` | Session/cookie/Origin/headers, limits/rate abort, RoomService/RoomRunner, gateway commands, full 4-client run, reconnect in every phase, host migration, abandon, integration SEC + lag simulator. |
| Web netcode/components | Vitest + jsdom + RTL + axe-core | `apps/web/test` | Sampler FPS independence, pointer/touch aim, prediction/reconciliation, interpolation buffer/hold, cosmetic pool, renderer camera/palette/fallback, landing/invite/lobby/map/reward/HUD/results/overlays, settings/recovery, touch controls, focus trap, axe on menus/overlays/HUD. |
| E2E | Playwright Chromium | `tests/e2e` | Two-context fast-balance full run → results → rematch; forced-wipe defeat → lobby; host handoff; reload mid-vote/mid-room; host abandon; portrait rotate + landscape touch; axe overlays; keyboard map voting; 320 px overflow; lazy game-chunk load. |
| Tooling / policy | Vitest + Node scripts | `tests/tooling`, `scripts` | Quality gate wiring, Dockerfile requirements, dependency boundaries, gzip bundle budgets, 6 KB frame budget, short bot load smoke. |

## 2. Commands

| Command | Purpose |
| --- | --- |
| `pnpm test` | All Vitest tests (unit, property, integration, component, tooling). |
| `pnpm test:sim` / `test:game` / `test:gen` / `test:runs` | Focused suites (sim, game, generator batches, 200-seed headless bot runs). |
| `pnpm test:coverage` | V8 coverage text + HTML in `coverage/`. |
| `pnpm test:e2e` | Build E2E-mode web bundle + run Playwright (starts test server on port 4173, fast-balance profile). |
| `pnpm load:smoke` | Short 4-player bot load smoke (defaults 4 runs × 6000 ticks; env `LOAD_SMOKE_RUNS/TICKS`). |
| `pnpm check:boundaries` | Fail if web deps/source import `@grouperer/game`/server. |
| `pnpm check:budgets` | Require production build; enforces initial JS ≤250 KB gzip, game route ≤700 KB gzip, no E2E assets. |
| `pnpm check:frame-budget` | Runs deterministic 4-player headless run; asserts max frame bytes ≤6144 and no invariant violations. |
| `pnpm verify` | format:check → lint → typecheck → test:coverage → build → boundaries → budgets → frame-budget. |

## 3. Determinism rules

- Tests use seeded RNG (`createRng`/`rngForStream`), injected fake clocks/manual schedulers
  (`packages/game/src/testkit/*`, `apps/server/test/helpers/testApp.ts`), and simulated latency
  (`apps/server/test/helpers/lagSimulator.ts`). No arbitrary `sleep`/wall-clock waits.
- Golden hashes and 200-seed batch counts are locked in `packages/game/test/botsRun.test.ts`; an
  intentional balance/content change must update them with a note in the commit body.
- Room setup fixtures in latency tests use fixed preset seeds and attack map options so CI timing
  cannot pick a random layout with no clear-line enemy (see `B-023`).
- UI tests that poll use explicit short intervals/fake timers and `act`/`waitFor`; timer-dependent
  assertions avoid real long sleeps. `apps/web/test/a11y.test.tsx` runs axe with jsdom layout
  checks disabled for contrast; Playwright runs real browser axe with color contrast enabled.
- Coverage gates (PLAN §1/#10, §6) are enforced by Vitest `coverage.thresholds` on
  `pnpm test:coverage` (run inside `pnpm verify` and CI): protocol ≥95% statements, `sim` ≥90%
  branches/lines, `game` ≥90% branches/lines, server ≥80% lines. Current measured baseline:
  protocol 97.0% statements, sim 92.0% branches / 100% lines, game 90.1% branches / 97.6% lines,
  server 93.0% lines. Web client coverage is reported but not gated (visual/R3F code is covered by
  component, renderer and Playwright tests rather than a getter-chasing line metric).

## 4. Test harness & helpers

- `packages/game/src/testkit`: `FakeClock`, `ManualScheduler`, deterministic hashes.
- `packages/game/src/bots`: `runHeadlessRun` (seeded team/fighter/idle policies, test-only aimbot,
  full run engine + real room ticks, frame sampling and invariant checks). `pnpm bots -- --runs N
  --players 1|2|3|4 --policy team --json` prints balance/telemetry summaries.
- `apps/server/test/helpers`: `testConfig`, `startTestApp` (ephemeral port, fake clock optional),
  `connectClient`/`issueSessionToken` (cookie + origin headers), bot driver, `LagSimulator`
  (seeded half-RTT/jitter/drop delivery).
- Web helpers: `apps/web/test/helpers/a11y.ts` (axe serious/critical gate), `createNetStore` +
  synthetic frames/snapshots, fake AudioContext/storage targets, fake gesture target.
- E2E helpers (`tests/e2e/helpers.ts`): room create/join via UI, menu/map/reward voting, fast-run
  loop, axe injection via same-origin `/axe.min.js` (CSP-safe), optional autopilot for rooms.

## 5. Guarded E2E fast-balance profile

- Enabled **only** when `NODE_ENV=test` and `E2E_FAST_BALANCE=1`; `loadConfig` sets
  `e2eFastBalance`; `createApp` logs a warning and ignores it in production.
- Located in `packages/game/src/content/fastBalance.ts`; changes balance values/first-run seed
  only (fixed seed `E2E2E2`, 3 weak 1 HP/0.5× speed attack enemies, 8 s defend with 2 weak enemies,
  2-symbol rune sequence, harassment 1 enemy/3 s, elite/boss HP 40/60 with slowed initial timers,
  short intro/cleared/failed and 3 s vote deadline, short bleed-out/high enemy damage for defeat
  tests). All rules remain active.
- The Playwright test server is started by `scripts/start-e2e-server.mjs` (test/development build
  with production SPA). E2E builds include an `e2eHook` dynamic chunk with an autopilot that
  submits normal `InputFrame` intents (no server shortcuts/endpoints). Production builds
  dead-code-eliminate this branch; `scripts/check-budgets.mjs` fails if E2E assets leak.

## 6. CI jobs

1. **Quality** — checkout, pnpm install `--frozen-lockfile`, `pnpm audit --prod --audit-level
   high`, `pnpm verify` (includes budgets/boundaries/frame budget), short `pnpm load:smoke`.
2. **E2E** — installs Chromium with deps, runs `pnpm test:e2e` (build:e2e + Playwright).
3. **Container** — builds Docker image, boots it with production env, verifies `/healthz` body,
   non-root UID, SPA HTML, logs, and stops it.
4. **Commit messages** — commitlint over PR commits (Conventional Commits).

All actions are pinned to commit SHAs with top-level `permissions: contents: read`.

## 7. Writing tests

- Add tests at the lowest layer that proves the behavior; regression tests for bugfixes must fail
  before the fix (see `B-023`).
- Prefer roles/accessible names/test ids already used by screens; avoid CSS/position selectors.
- Keep E2E deterministic: no fixed sleeps; use web-first assertions, menu test ids
  (`screen-lobby/map/reward/results`, `room-surface`, `rotate-overlay`, `touch-controls`).
- Verify no secrets/cookies/tokens appear in logs or test snapshots.
- Run focused tests while iterating, then `pnpm verify` (and `pnpm test:e2e` for UI/flow changes)
  before committing.
