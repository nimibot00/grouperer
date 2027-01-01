# Changelog

All notable changes to Grouperer are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security

- Override transitive `glob` to `15.0.14` (`@fastify/static`), clearing the moderate/low advisories;
  CI and release audits now run at `--audit-level moderate`.
- Reject `LOG_LEVEL=trace` in production; add `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Resource-Policy: same-origin` headers.
- Boot the CI container read-only with `--cap-drop ALL` and `no-new-privileges`; document the same
  flags for deployment. Add Dependabot Docker updates.

### Changed

- `pnpm verify` now runs `pnpm test:coverage` and enforces the PLAN coverage gates (protocol ≥95%
  statements; sim/game ≥90% branches+lines; server ≥80% lines); game branch coverage raised to
  90.1% with 25 added unit tests. Added `docs/review-2027-01.md` review findings.
- Hash-cached `/assets/*` are served `immutable` for one year; HTML/SPA fallbacks stay `no-cache`.
- `pnpm start` loads `.env` when present via `--env-file-if-exists`; added `.env.example`.
- Enabled `strict-peer-dependencies`, `noImplicitReturns`, `allowUnreachableCode: false` and
  `noUncheckedSideEffectImports`; Playwright forbids `.only` in CI.
- Release workflow now runs the Playwright E2E suite before publishing.
- Removed `user-scalable=no` from the viewport and added `touch-action: manipulation` on controls
  so menus keep pinch zoom; added a self-hosted SVG favicon.
- Fixed **B-024**: `RUN_CONFIG.startHp` now derives from `BASE_PLAYER_HP` (single source of truth).
- Fixed **B-025** (#135): `validateMap` and `validateEncounterSpec` now report sparse/missing
  layers, waves and batches as validation errors instead of throwing or silently skipping them.

## [0.1.0] - 2026-12-30

First playable release: **Act Zero**, a complete 1–4 player co-op action roguelike run for the
browser. Play solo or with up to three friends through six rooms on a branching lantern map,
defeat The Long Night, and rematch on a fresh seed.

### Added

- **Full Act Zero run** — branching six-layer lantern map, four normal rooms (Attack, Defend,
  Rune Relay, Ember Delivery), one elite room (The Big Bully or The Big Roller), and the final
  boss The Long Night; team map/reward votes, results with stats and five silly awards, rematch
  and back-to-lobby flows.
- **Deterministic server-authoritative 20 Hz simulation** — shared `protocol` schemas, `sim`
  movement/aim/dash/static collision with client prediction, and server-only `game` world tick,
  AI, collisions, hitscan lag compensation (≤250 ms rewind), seeded generators, shared boons
  (`TeamModifiers`) and run engine. A room tick is a pure function of state, inputs and RNG.
- **Combat and co-op physics** — manual twin-stick/mouse aiming, pierce/Twin Wick/Nanny Lantern
  beams, dash i-frames and shove launches, pinball hits, 3-pass mass-weighted body collisions,
  bracing and Doorstop, revives/bleed-out/out, body-blocking, Hearth defence, and 14 shared boons
  (10 Common, 3 Rare, 1 Cursed Sibling Rivalry).
- **Realtime server** — Fastify HTTP + WebSocket-only Socket.IO, anonymous signed-cookie sessions
  hashed in memory, strict Origin allowlist, CSP/security headers, in-memory rooms with
  CSPRNG codes, injectable-scheduler room runners, reconnect/host migration, abandon and idle
  lifecycle limits, input/command/join rate limits.
- **3D web client** — React + Vite + React Three Fiber diorama with lazy-loaded game chunk,
  procedural zero-asset arena/enemies/projectiles/FX, pooled instancing, synthesized Web Audio,
  keyboard/mouse and touch twin-stick controls, portrait rotate overlay, accessible dialogs,
  live-region HUD announcements, settings (mute, reduced motion, damage numbers, control hints),
  recovery banners and session-replaced flow.
- **Hardening and CI** — Playwright Chromium E2E suite with a guarded test-only fast-balance
  profile and E2E-only autopilot (never in production builds), dependency boundary check, gzip
  bundle budgets (initial ≤250 KB, game route ≤700 KB), 6 KB worst-case frame check, short
  4-player bot load smoke, and a multi-stage Node 26 slim production Docker image (non-root,
  production-only deps, `/healthz` healthcheck) built and booted in CI.
- **Documentation** — README with screenshots, game design + G-3 playtest/tuning log,
  architecture, security/SEC mapping, testing, deployment, recipes, ADRs 0001–0007, release
  checklist, and `scripts/capture-screenshots.mjs`.

### Changed

- Tuned `BASE_ROOM_CLEAR_HEAL_PCT` from 0.10 to 0.15 after F-059 bot telemetry: solo bot victory
  rate 5% → 10% (20-seed batch), 2-player 55%, 4-player 90%, and 2-player 200-seed batch
  129 → 132 victories. Second Helpings room-clear healing is now 27% / 39%.

### Fixed

- **B-023** — made `integrationSec` active-enemy setup deterministic with a fixed preset seed and
  attack layout (PR #127), eliminating a timing-dependent server test flake.
- **E2E client flow polish**: ember-carry autopilot delivers before fighting; overlay and HUD
  colour-contrast tokens adjusted so the browser axe pass is clean on all menus and overlays.

### Security

- All `SEC-*` controls mapped to automated tests in `docs/security.md`: session/Origin checks,
  WebSocket-only transport, payload/rate limits, authority validation, XSS/CSP, dependency
  boundaries, supply-chain pinning, guarded E2E profile, and non-root container image.

### Known notes

- Rooms and sessions are in-memory; restarting or horizontal scaling drops active rooms.
- Human playtests were not available in the automated build environment; G-3 used Playwright
  two-browser runs and benchmark bot sessions, documented honestly in `docs/game-design.md`.
  Human playtests are recommended before a wider public launch.
- Follow-up **B-024** (#130): `RUN_CONFIG.startHp` duplicates `BASE_PLAYER_HP` (both 100 in this
  release); low-severity config drift, not a blocker.
- License for public release is still to be decided; all rights reserved until then.

[0.1.0]: https://github.com/nimibot00/grouperer/releases/tag/v0.1.0
