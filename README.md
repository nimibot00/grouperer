# Grouperer

[![CI](https://github.com/nimibot00/grouperer/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nimibot00/grouperer/actions/workflows/ci.yml)

**A 1–4 player 2.5D co-op action roguelike for the browser.** You are Grouperers — tiny
lantern-bearers raiding the Gloom along a procedurally drawn lantern map. Clear Attack, Defend and
Puzzle rooms, pick shared boons, body-block and shove your friends out of trouble, and bring down
The Long Night.

> **Status:** `v0.1.0` — M0–M4 complete. Playable solo or with up to four players in the browser;
> server-authoritative 20 Hz co-op, full Act Zero run (6 rooms), procedural 3D diorama, synth audio,
> touch controls, recovery states, E2E/CI hardening and a production Docker image.

![Grouperer landing page](docs/screenshots/landing.png)

## What the game is

- **Run:** one 15–20 minute Act Zero — four normal rooms, one elite room (The Big Bully or The Big
  Roller), one final boss (The Long Night) on a branching Slay-the-Spire-style map. 1–4 players
  including solo.
- **Rooms:** Attack (clear waves), Defend (protect a 180 HP Hearth for 45–60 s), Puzzle (Rune Relay
  or Ember Delivery), Elite, Boss. Team votes choose the route and shared boons; vote deadline 20 s
  with early lock, host tiebreak then seeded coin; single-option paths have a 3 s countdown.
- **Combat:** manual aiming (mouse or right stick) with hitscan lantern beams, dash i-frames,
  solid-body collisions and bracing, dash-shove launches and pinball hits, body blocking, revives,
  14 shared team boons (10 Common, 3 Rare, 1 Cursed). No auto-aim in the base kit; only Nanny
  Lantern assists aim. Base beams never hurt allies; only Sibling Rivalry is friendly fire.
- **Feel:** 2.5D diorama of procedural low-poly 3D visuals (no external art assets), synthesized
  Web Audio SFX, bonk/shove/pinball feedback, silly end-of-run awards.
- **Stack:** strict TypeScript pnpm monorepo; React + Vite + React Three Fiber + Tailwind web client;
  Fastify + Socket.IO WebSocket-only server; deterministic 20 Hz simulation with client prediction,
  interpolation and capped hitscan lag compensation (≤250 ms rewind).

Exact rules and balance tables live in [`PLAN.md`](./PLAN.md),
[`docs/system-contracts.md`](./docs/system-contracts.md) and
[`docs/generators.md`](./docs/generators.md). Design intent and playtest notes are in
[`docs/game-design.md`](./docs/game-design.md); architecture in
[`docs/architecture.md`](./docs/architecture.md); release notes in
[`CHANGELOG.md`](./CHANGELOG.md), the completed G-4 checklist in
[`docs/release-checklist.md`](./docs/release-checklist.md), and the 2027-01 whole-project review
in [`docs/review-2027-01.md`](./docs/review-2027-01.md).

| Lobby | Lantern map |
| --- | --- |
| ![Lobby](docs/screenshots/lobby.png) | ![Lantern map](docs/screenshots/map.png) |

## Quickstart

Prerequisites:

- **Node.js 26.15.1** — pinned in `.nvmrc` (`nvm use`, `fnm use`, `volta install node@26.15.1`, …)
- **pnpm 10.29.2** — pinned in `packageManager`; enable via Corepack or `npm install -g pnpm@10.29.2`
- Git (local hooks install via `pnpm install`)

```bash
git clone https://github.com/nimibot00/grouperer.git
cd grouperer
pnpm install --frozen-lockfile
pnpm verify          # format, lint, typecheck, tests, build, budgets, boundaries, frame budget
pnpm build && pnpm start   # serve API + built SPA at http://localhost:3000
```

For local development run the built server (`pnpm build && pnpm start` on port 3000) and Vite
(`pnpm --filter @grouperer/web dev` on port 5173, proxying `/api` and `/socket.io` to 3000).

Windows/PowerShell: if script execution policy blocks `pnpm.ps1`, use `pnpm.cmd verify` or Git Bash.

### Docker

```bash
docker build -t grouperer:0.1.0 .
docker run --rm -p 3000:3000 \
  -e NODE_ENV=production -e PORT=3000 \
  -e APP_ORIGINS=http://localhost:3000 \
  grouperer:0.1.0
curl -fsS http://127.0.0.1:3000/healthz   # {"ok":true}
```

Multi-stage Node 26 LTS slim image, production-only deps, non-root user, healthcheck. See
[`docs/deployment.md`](./docs/deployment.md) for environment variables, TLS/reverse proxy notes and
operations.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm verify` | **The gate:** format:check → lint → typecheck → test:coverage (enforces coverage thresholds) → build → boundary check → bundle budgets → 6 KB frame budget |
| `pnpm test` | All Vitest unit/property/component/integration/tooling tests |
| `pnpm test:sim` / `pnpm test:game` / `pnpm test:gen` / `pnpm test:runs` | Focused suites (sim, game, generator batches, 200-seed headless bot runs) |
| `pnpm test:e2e` | Build E2E-mode web + Playwright Chromium suite against the guarded fast-balance test server |
| `pnpm load:smoke` | Short 4-player bot load smoke (in-process, 20 Hz) |
| `pnpm check:boundaries` / `pnpm check:budgets` / `pnpm check:frame-budget` | Dependency direction, web gzip budgets (initial ≤250 KB, game route ≤700 KB), max frame ≤6 KB |
| `pnpm bots -- --runs N [--players 1 2 4] [--policy team] [--json]` | Full-run balance telemetry report |
| `pnpm test:coverage` | Vitest with V8 coverage (text + HTML in `coverage/`) |
| `pnpm lint` / `pnpm format` / `pnpm format:check` | Biome lint / write formatting / check formatting |
| `pnpm typecheck` | Composite TypeScript builds + test/web typechecks |
| `pnpm build` / `pnpm build:e2e` | Production build (`tsc -b` + Vite) / E2E-only web build |
| `pnpm start` | Start the built server (`node apps/server/dist/main.js`) |
| `pnpm screenshots` | Capture landing/lobby/map screenshots into `docs/screenshots/` (after `pnpm build`) |
| `pnpm commitlint` / `pnpm hooks:install` | Commit message lint / reinstall local hooks |

CI (`.github/workflows/ci.yml`) runs **Quality** (`pnpm verify` + short load smoke + production
audit), **E2E** (Playwright Chromium), **Container** (Docker build/boot/healthz/SPA/non-root) and
**Commit messages** (commitlint). All actions are pinned to commit SHAs with
`permissions: contents: read`. `main` is protected by ruleset `protect-main`: changes land via PRs
with green checks and linear history.

## Repository layout

```text
apps/
  server/     Fastify HTTP, session cookie, Socket.IO gateway, RoomService, RoomRunner, limits
  web/        React + Vite + R3F client: screens, map/votes, net store, HUD, renderer, FX, audio, touch
packages/
  protocol/   Shared Zod wire schemas, InputFrame guard, frame/event codecs, error codes
  sim/        Shared deterministic player movement, aim/facing, dash, static collision
  game/       Server-only world tick, AI, collisions, hitscan, generators, boons, run engine, bots
docs/
  system-contracts.md  Normative C1–C4, C6–C9 contracts
  generators.md        Normative C5 generation contract
  architecture.md      System/package/netcode/client architecture
  game-design.md       Player experience, balance summary, playtest log (G-3)
  security.md          Threat model, controls, SEC test mapping
  testing.md           Test layers, determinism, E2E profile, CI jobs
  deployment.md        Environment, Docker, proxy/TLS, operations
  recipes.md           How to add enemies/boons/puzzles/screens/commands/SEC tests/fixes
  backlog.md           Features (F-nnn), bugfix risk register (B-nnn), gates, issue map
  adr/                 Architecture Decision Records 0001–0007
  screenshots/         README captures
scripts/        Boundary/budget/frame/load-smoke scripts, bot telemetry, E2E server, screenshots
tests/e2e/      Playwright scenarios
AGENTS.md       Agent guide (commands, map, invariants, workflow)
PLAN.md         Full product/engineering plan
CONTRIBUTING.md Human contribution workflow
```

Dependency direction: `protocol → sim → game → server`; `web` may use `protocol` + `sim` only —
never `game` or server code (enforced by `scripts/check-boundaries.mjs`).

## Roadmap

| Milestone | Scope | Status |
| --- | --- | --- |
| **M0 — Foundations** | Workspace, tooling, CI, ADRs, agent docs | Complete (F-001–F-007) |
| **M1a — Core combat** | Protocol, sim, physics, hitscan, enemies, bots | Complete (F-010–F-020) |
| **M1b — Roguelike layer** | Generators, room scripts, boons, elites, boss, run engine | Complete (F-021–F-032) |
| **M2 — Realtime server** | Sessions, rooms, runner, votes/reconnect, limits, SEC tests | Complete (F-033–F-041) |
| **M3 — 3D web client** | Screens, R3F rooms, aiming/prediction, HUD, touch, tests | Complete (F-042–F-054) |
| **M4 — Hardening & release** | E2E, budgets/load CI, Docker, docs, playtests, `v0.1.0` | Complete (F-055–F-060) |

Task breakdown is in [`docs/backlog.md`](./docs/backlog.md) and on
[GitHub Issues](https://github.com/nimibot00/grouperer/issues).

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md). Short version: pick an issue, branch
`feat/f-nnn-slug` or `fix/b-nnn-slug`, write tests first, run `pnpm verify`, commit with
Conventional Commits, open a PR with `Closes #<issue>`, wait for green checks.

## License

Not yet decided (likely MIT for code and CC BY 4.0 for original content before any public release).
Until then, all rights are reserved by the author.
