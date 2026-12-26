# Grouperer

[![CI](https://github.com/nimibot00/grouperer/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nimibot00/grouperer/actions/workflows/ci.yml)

**A 1–4 player 2.5D co-op action roguelike for the browser.** You are Grouperers — tiny lantern-bearers raiding the Gloom along a procedurally drawn lantern map. Clear Attack, Defend and Puzzle rooms, pick shared boons, body-block and shove your friends out of trouble, and bring down The Long Night.

> **Status:** in active development (M0 foundations complete; M1a core combat is next). The plans, contracts, ADRs, backlog, tooling and CI are in place; the playable game loop starts with M1a. There is no playable build yet.

## What the game will be

- **Run:** one 15–20 minute Act Zero — four normal rooms, one elite boss room, one final boss, on a branching Slay-the-Spire-style map. 1–4 players including solo.
- **Rooms:** Attack (clear waves), Defend (protect a Hearth for 45–60 s), Puzzle (Rune Relay / Ember Delivery), Elite (The Big Bully or The Big Roller), Boss (The Long Night).
- **Combat:** manual aiming (mouse or right stick) with hitscan lantern beams, dash i-frames, solid bodies, dash-shove launches, body blocking, revives, and a shared pool of 14 team boons. No auto-aim in the base kit; the rare Nanny Lantern boon is the only exception. Base beams never hurt allies; the cursed Sibling Rivalry boon is the only friendly fire.
- **Feel:** 2.5D diorama of procedural low-poly 3D visuals and synthesized sound; bonk sounds, pinball shoves, silly end-of-run awards.
- **Stack:** TypeScript strict monorepo; React + Vite + React Three Fiber web; Fastify + Socket.IO WebSocket-only server; authoritative 20 Hz simulation with client prediction and capped hitscan lag compensation.

Design details, exact rules and balance tables are in [`PLAN.md`](./PLAN.md), [`docs/system-contracts.md`](./docs/system-contracts.md) and [`docs/generators.md`](./docs/generators.md).

## Quickstart

Prerequisites:

- **Node.js 26.15.1** — pinned in `.nvmrc` (use `nvm use`, `fnm use`, `volta install node@26.15.1`, or your installer)
- **pnpm 10.29.2** — pinned in `packageManager`; enable via Corepack or `npm install -g pnpm@10.29.2`
- Git (hooks install via `pnpm install`)

```bash
git clone https://github.com/nimibot00/grouperer.git
cd grouperer
pnpm install          # installs deps + local commit hook
pnpm verify           # format:check, lint, typecheck, test, build
```

Windows/PowerShell: if script execution policy blocks `pnpm.ps1`/`npm.ps1`, use `pnpm.cmd verify` (or Git Bash).

No dev server exists yet. `pnpm dev` is reserved and will start the server + web app once F-040/F-042 land.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm verify` | Full local gate: format check → lint → typecheck → tests → build |
| `pnpm test` | Run all Vitest tests |
| `pnpm test:sim` / `pnpm test:game` / `pnpm test:gen` | Focused suites (sim, game, generators) |
| `pnpm test:coverage` | Vitest with V8 coverage (text + `coverage/` HTML) |
| `pnpm lint` / `pnpm format` / `pnpm format:check` | Biome lint / format / check-only formatting |
| `pnpm typecheck` | Composite TypeScript builds + test and web typechecks |
| `pnpm build` | TypeScript project-reference build (`tsc -b`) |
| `pnpm commitlint` | Lint a commit message (`pnpm exec commitlint --edit`) |
| `pnpm hooks:install` | Reinstall local Git hooks (`simple-git-hooks`) |

CI (`.github/workflows/ci.yml`) runs the same `pnpm verify`, a production dependency audit, and a commitlint check over PR commits. `main` is protected by ruleset `protect-main`: changes land only via PRs, with required checks and linear history.

## Repository layout

```text
apps/
  server/     Fastify + Socket.IO server, sessions, rooms, RoomRunner (skeleton until M2)
  web/        React + R3F client, map/votes, HUD, controls (skeleton until M3)
packages/
  protocol/   Shared Zod schemas, InputFrame guard, frame/event codecs, error codes
  sim/        Shared deterministic player movement, aim, dash, static collision
  game/       Server-only world tick, AI, collisions, hitscan, generators, boons, run engine, bots
docs/
  system-contracts.md  Normative C1–C4, C6–C9 contracts
  generators.md        Normative C5 generation contract
  backlog.md           Features (F-nnn), bugfix risk register (B-nnn), gates, issue map
  adr/                 Architecture Decision Records 0001–0006
  ...                  game-design, architecture, security, testing, deployment, recipes (later)
AGENTS.md      Agent guide (commands, map, invariants, workflow)
PLAN.md        Full product/engineering plan (v3.2)
CONTRIBUTING.md  Human contribution workflow
```

Dependency direction: `protocol → sim → game → server`; `web` may use `protocol` and `sim` only — never `game` or server code.

## Roadmap

| Milestone | Scope | Status |
| --- | --- | --- |
| **M0 — Foundations** | Workspace, tooling, CI, ADRs, agent docs | Complete — F-001–F-007 |
| **M1a — Core combat** | Protocol, sim, physics, hitscan, enemies, bots | Next |
| **M1b — Roguelike layer** | Generators, room scripts, boons, elites, boss, run engine | Planned |
| **M2 — Realtime server** | Sessions, rooms, runner, votes/reconnect, limits | Planned |
| **M3 — 3D web client** | Screens, R3F rooms, aiming/prediction, HUD, touch | Planned |
| **M4 — Hardening & release** | E2E, load/perf CI, Docker, docs, playtests, `v0.1.0` | Planned |

The task breakdown is in [`docs/backlog.md`](./docs/backlog.md) and on [GitHub Issues](https://github.com/nimibot00/grouperer/issues) (filter by milestone). Bugfixes use `B-nnn` issues and the Bugfix form.

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md). Short version: pick an issue, branch `feat/f-nnn-slug` or `fix/b-nnn-slug`, write tests, run `pnpm verify`, commit with Conventional Commits, open a PR with `Closes #<issue>`, wait for green checks.

## License

Not yet decided (likely MIT for code and CC BY 4.0 for original content before any public release). Until then, all rights are reserved by the author.
