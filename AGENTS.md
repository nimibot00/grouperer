# AGENTS.md

Grouperer is a **1–4 player 2.5D co-op action roguelike** for the browser: a Slay-the-Spire-style lantern map, Attack/Defend/Puzzle/Elite/Boss rooms, manual twin-stick aiming, solid-body collisions and shoves, shared team boons, and a final boss. It is a TypeScript pnpm monorepo with a server-authoritative 20 Hz simulation.

**Current state:** `v0.1.0` — M0–M4 complete (F-001–F-060). Playable full Act Zero runs in the browser (solo or 1–4 co-op), server-authoritative 20 Hz, Playwright E2E + budgets/load/container CI, production Docker image and final docs. See `README.md`, `docs/architecture.md`, `docs/game-design.md`, `docs/testing.md`, `docs/deployment.md`, `docs/recipes.md` and ADRs 0001–0007.

## Read first

1. [`PLAN.md`](./PLAN.md) — product goals, rules overview, architecture, roadmap, git/docs standards.
2. [`docs/system-contracts.md`](./docs/system-contracts.md) — **normative** rules for C1 physics, C2 input/aim/netcode, C3 run/votes/lifecycle, C4 boons, C6 content/balance, C7 protocol, C8 tests/bots, C9 UX.
3. [`docs/generators.md`](./docs/generators.md) — **normative** C5 generation contract (seeds, map, rooms, encounters, puzzles, fallbacks).
4. [`docs/backlog.md`](./docs/backlog.md) — features (`F-nnn`) and bugfix risk register (`B-nnn`), gates, issue map.
5. Relevant [`docs/adr/`](./docs/adr/README.md) records.

If wording conflicts: explicit user instruction > contracts > PLAN > backlog. Structural changes require updating the contract and adding/amending an ADR in the same PR.

## Commands

Prerequisites: **Node 26.15.1** (`.nvmrc`; CI reads it) and **pnpm 10.29.2** (`packageManager`). `engine-strict=true` is set.

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install workspace deps from the lockfile; installs local Git hooks. |
| `pnpm verify` | **The gate:** format:check → lint → typecheck → test:coverage (enforces C8/PLAN coverage thresholds) → build → boundary check → bundle budgets → 6 KB frame budget. Run before every commit/PR. |
| `pnpm test` | All Vitest unit/component/integration/tooling tests. |
| `pnpm test:sim` / `pnpm test:game` | Focused Vitest runs for `packages/sim` / `packages/game`. |
| `pnpm test:gen` | Generator batch tests (200-seed/50-seed batches). |
| `pnpm test:runs` | Full-run headless bot tests (C8 §2, 200-seed batch). |
| `pnpm test:e2e` | Build E2E-mode web + run Playwright Chromium suite against the test-mode fast-balance server. |
| `pnpm load:smoke` | Short 4-player bot load smoke (in-process 20 Hz). |
| `pnpm bots -- --runs N [--players 1 2 4] [--policy team] [--json]` | Full-run balance telemetry report. |
| `pnpm check:boundaries` / `pnpm check:budgets` / `pnpm check:frame-budget` | Dependency direction, web gzip budgets, 6 KB frame budget (run in verify). |
| `pnpm test:coverage` | Vitest with V8 coverage (text + HTML in `coverage/`). |
| `pnpm lint` / `pnpm format` / `pnpm format:check` | Biome lint / write formatting / check formatting. |
| `pnpm typecheck` | Composite package builds + test + web no-emit typechecks. |
| `pnpm build` / `pnpm build:e2e` | TypeScript + Vite production build / E2E-only web build (includes axe + guarded hook). |
| `pnpm start` | Serve built API + SPA from `apps/server/dist/main.js` (PORT default 3000). |
| `pnpm screenshots` | Capture landing/lobby/map README screenshots after `pnpm build`. |
| `pnpm hooks:install` | Reinstall simple-git-hooks after config changes. |
| `pnpm dev` | Runs package dev scripts (`web` Vite dev server; server run via `pnpm build && pnpm start`). |

Windows/PowerShell note: if `.ps1` shims are blocked, invoke `pnpm.cmd` (e.g., `pnpm.cmd verify`) or use Git Bash. Do not change scripts to work around a machine-specific execution policy.

## Repo map

| Path | Owns | Rules |
| --- | --- | --- |
| `packages/protocol` | Zod wire schemas, InputFrame guard, frame/event codecs, error codes | Shared by web/server; no game rules, no Node/DOM APIs. |
| `packages/sim` | Pure deterministic player step: input/aim/facing, dash, static collision, movement constants | Shared by client prediction and server; no AI/outcomes, no RNG, no I/O. |
| `packages/game` | **Server-only:** world tick, AI, physics/collisions, hitscan/rewind, generators, boons, run engine, bots, balance/content | Pure fixed-step; no Fastify/Socket.IO/React/DOM/wall-clock in tick paths. |
| `apps/server` | Fastify HTTP, static SPA, session endpoint, Socket.IO gateway, RoomService, RoomRunner, limits | Binds sockets/timers to `game` functions; no duplicated game rules. |
| `apps/web` | React UI, SVG map/votes, R3F room renderer, net store, input/aim, HUD, audio | Depends only on `protocol` + `sim`; **never** import `game`/server. |
| `scripts/` | Boundary/budget/frame/load-smoke checks, E2E server, bot telemetry, screenshot capture | No game rules; CI-facing gates stay deterministic. |
| `tests/e2e/` | Playwright scenarios + helpers (fast-balance server, axe, mobile, recovery) | No fixed sleeps; use roles/test ids; E2E hook only in E2E build. |
| `docs/` | Contracts, generators, ADRs, backlog, game-design/architecture/security/testing/deployment/recipes | Update docs in the same PR when behavior/interfaces change. |
| `.github/` | CI workflow, Dependabot, issue forms, PR template | Actions pinned to commit SHAs; `permissions: contents: read`. |

**Dependency direction:** `protocol → sim → game → server`; `web → protocol + sim` only. `apps/web/package.json` must never list `@grouperer/game` or `@grouperer/server`.

## Non-negotiable invariants

- A room tick is a pure function of `(roomState, inputs, tick, rng)`. No wall clock, sockets, `Math.random()`, or DOM in `sim`/`game` tick paths. Vote/lifecycle deadlines use injected timestamps.
- Clients send **input and vote intent only**. The server owns movement, collisions, hit registration, cooldowns, damage, seeds, map, boon offers, objectives, results, and stats. No trust in client positions/hits.
- Hitscan uses the 8-tick enemy history and `viewTick` clamped to `[tick−5, tick]` (250 ms). Nanny Lantern is the only aim assistance; it rotates the center aim before Twin Wick spread. Sibling Rivalry (cursed) is the only ally beam damage: 50%, clamped to leave ≥1 HP, standing allies only, never blocks/consumes pierce.
- Collisions are server-authoritative 3-pass mass-weighted circles; bracing after 4 stationary ticks doubles effective mass; no base beam friendly fire; collision rules and event credit are exactly C1.
- Generation is deterministic from `(runSeed, nodeId, stream, playerCount)`, validates explicit constraints, rerolls ≤50, then uses a verified canonical fallback; normal batches require zero fallbacks. Content/generators stay server-only.
- Boon effects flow through one `TeamModifiers` object built from boon tiers; no ad-hoc boon-id checks in physics/AI.
- `game:frame` is a complete per-player snapshot (≤6 KB worst case), volatile, 20 Hz; `game:events` is reliable and carries no authority; `room:snapshot` is versioned and low-frequency.
- No React state updates inside `useFrame`; read the mutable net store via refs. Pool/instance enemies, projectiles, particles; no per-frame allocations in hot paths.
- No `any`, no non-null assertions to silence real errors, no `dangerouslySetInnerHTML`, no `eval`, no secrets/tokens/cookies/clue-like private data in logs.
- Tests are deterministic: seeded RNG, injected scheduler/clock, simulated latency, no arbitrary sleeps. Every `SEC-*` control has a test. Bug fixes start with a failing regression test.
- Every change passes `pnpm verify`; behavior/interface changes update docs; every task follows the PR workflow below.

## Workflow

1. Pick an open issue (`F-nnn` or `B-nnn`). For a new bug, use the **Bugfix** issue form with reproduction, severity, seed/build, and expected regression test.
2. `git switch main && git pull --ff-only`, then branch: `feat/f-nnn-slug` or `fix/b-nnn-slug` (short-lived).
3. For behavior changes, write or update the failing test first (unit/property for `sim`/`game`, generator batch, server integration, client netcode unit, component/E2E).
4. Implement in the owning package. Do not put rules in React components or socket handlers.
5. Run focused tests while iterating, then `pnpm verify`. Update contract/docs/ADR if behavior or interfaces change.
6. Commit atomically with a Conventional Commit. Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`, `revert`. Scopes: `protocol`, `sim`, `game`, `server`, `web`, `e2e`, `security`, `ci`, `docs`, `adr`, `build`, `release`, `deps`. Header ≤72 chars; body explains why.
7. Push the branch, open a PR using the template with `Closes #<issue>` and a conventional title. **Never push directly to `main`.** Required checks (`Quality`, `Commit messages`, `E2E`, `Container` where applicable) and ruleset `protect-main` must pass; merge with rebase (or squash), delete the branch, then pull `main`.

Never bypass hooks/checks or hide a bugfix inside a feature PR. If you find a defect while working, open a separate `B-nnn` issue/PR with its regression test.

## Where to change what

| Task | Primary location | Read first |
| --- | --- | --- |
| Wire schemas / commands / errors | `packages/protocol/src` (+ tests) | C7 |
| Player movement, aim, dash, static collision | `packages/sim/src` | C1, C2 |
| Collisions, shove, hitscan, enemies, room scripts, run engine | `packages/game/src` | C1–C4, C6, C8 |
| Map/layout/encounter/puzzle generation | `packages/game/src` generators | C5 (`docs/generators.md`) |
| Balance/content values | typed `balance.ts` + content modules | C6, C4 |
| Sessions, rooms, runner, limits, static/headers | `apps/server/src` | C3, C7, PLAN §5 |
| Screens, map/votes, HUD, renderer, input, audio | `apps/web/src` | C9, C2 §2–6 |
| Test tools, bots, lag harness, E2E profile | `packages/game/src/bots`, server test helpers, E2E harness | C8 |

Tuning starting balance values is routine. Changing tick rates, protocol shapes, formulas/caps, security limits, or run structure needs a contract update + ADR amendment first.

## Definition of Done

- [ ] Acceptance criteria of the issue met; behavior matches the contract; edge/failure states handled.
- [ ] Tests added/updated at the right layer; bugfixes include a regression test that failed before the fix.
- [ ] Authority/security implications checked; no client outcome claims; no secrets in logs.
- [ ] No per-frame React state, no unbudgeted allocations/draw calls; frame/bundle budgets respected where relevant.
- [ ] UI changes keyboard/touch checked, reduced motion respected, overlays axe-clean where relevant.
- [ ] Docs/contracts/ADRs/recipes updated when behavior or interfaces changed.
- [ ] `pnpm verify` green; conventional commit(s); PR checks green; issue linked and closed by merge.

## Links

[PLAN.md](./PLAN.md) · [System contracts](./docs/system-contracts.md) · [Generators](./docs/generators.md) · [Backlog](./docs/backlog.md) · [Architecture](./docs/architecture.md) · [Game design](./docs/game-design.md) · [Testing](./docs/testing.md) · [Deployment](./docs/deployment.md) · [Recipes](./docs/recipes.md) · [ADRs](./docs/adr/README.md) · [Contributing](./CONTRIBUTING.md) · [GitHub repo](https://github.com/nimibot00/grouperer)
