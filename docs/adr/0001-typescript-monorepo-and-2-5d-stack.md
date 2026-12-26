# ADR 0001: TypeScript monorepo and 2.5D rendering stack

- Status: Accepted
- Date: 2026-12-26
- Related: `PLAN.md` §4.1–4.4, §4.8; `docs/system-contracts.md` C1, C2, C9; issues #1, #39–#54

## Context

Grouperer is a browser-based 1–4 player co-op action roguelike with a 2.5D diorama presentation, a server-authoritative 20 Hz simulation, manual aiming, solid-body collisions, procedural art/audio, and a small team working with AI coding agents. We need fast iteration, strong typing across client/server boundaries, low operational overhead, and guardrails that stop business rules from leaking into UI or transport code.

## Decision

- Use **TypeScript strict mode end-to-end** on **Node 26 LTS** (pin `.nvmrc`, `engines`, CI) with **pnpm workspaces** and a committed lockfile.
- Split the codebase by dependency direction:
  - `packages/protocol` — wire schemas, error codes, codecs (shared).
  - `packages/sim` — pure deterministic player kinematics and static collision (shared).
  - `packages/game` — server-only world, AI, physics, generators, boons, run engine, bots.
  - `apps/server` — Fastify HTTP + Socket.IO gateway, sessions, rooms, RoomRunner.
  - `apps/web` — React + Vite + React Three Fiber UI and renderer; may depend on `protocol` and `sim`, **never** on `game` or server code.
- Render with **Three.js + React Three Fiber** for a fixed-angle 3D diorama over a flat XZ simulation plane. Do not add a physics engine, first-person camera, or game engine runtime.
- Use **Socket.IO 4 with WebSocket transport only**, `@grouperer/game` for authoritative rules, and React DOM/SVG for menus, the lantern map, reward cards, and results (no Three.js on those screens).
- Use **Fastify 5 + Pino** for HTTP/static/health and structured logs; one deployable process serves both the built SPA and realtime endpoints on the same origin.
- Enforce the package graph in CI; runtime dependencies require justification.

## Consequences

- Shared types and pure simulation code reduce drift between client prediction and server authority.
- A single process and no database keep v0.1 simple and cheap; server restarts end active runs.
- Three.js/R3F adds bundle weight, so the game chunk is lazy-loaded and size-budgeted.
- The boundary between `sim` and `game` must stay explicit: only motion needed for prediction belongs in `sim`; outcomes, AI, and generation stay in `game`.
- Agents and humans get one language and one lockfile; Node 26 and pnpm versions are pinned.

## Alternatives considered

- **Babylon.js / PlayCanvas / Godot web export**: richer built-in engines, but heavier bundles, less natural React integration, and unnecessary features because we do not use an engine physics system.
- **Next.js + managed backend (Supabase)**: faster auth/storage later, but vendor coupling, RLS complexity, and less control over the realtime simulation loop.
- **Single package**: fewer folders, but loses mechanical enforcement of server-only rules and hidden content.
- **Raw WebSocket protocol**: smaller dependency, but we would rebuild rooms, acknowledgements, reconnection, and transport plumbing that Socket.IO provides.

## References

- `PLAN.md` §4.1–4.4
- `docs/system-contracts.md` C1, C2, C7, C9
- Open-source/industry comparisons in `PLAN.md` §2.5 and §11
