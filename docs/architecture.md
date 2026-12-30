# Grouperer — Architecture

> Normative rules: [`docs/system-contracts.md`](./system-contracts.md), [`docs/generators.md`](./generators.md).
> Operational instructions: [`docs/deployment.md`](./deployment.md).

## 1. System overview

Grouperer is a single deployable Node process that serves a statically built React SPA and a
WebSocket-only Socket.IO endpoint from the same origin. The server runs an authoritative 20 Hz
simulation per room. Browsers are untrusted input sources.

```text
Browser (apps/web)
  React screens (landing, lobby, map, reward, results, HUD)
  Lazy R3F canvas chunk (room renderer, pools, FX, audio)
  Net store: snapshot + frames ring + events + prediction/interpolation
        │  HTTPS (session cookie) + WebSocket /socket.io/ (JSON frames/events)
        ▼
Server (apps/server)
  Fastify HTTP: /healthz, POST /api/session, static SPA + security headers
  Socket.IO gateway: session auth, origin check, replacement, rate limits
  RoomService (in-memory rooms) + RoomRunner (25 ms wake, 20 Hz ticks)
        │
        ▼
@gruperer/game (pure deterministic simulation, generators, boons, run engine, bots)
        │
@gruperer/sim (shared player movement/aim/dash/static collision)  ← also used by web prediction
        │
@gruperer/protocol (Zod schemas, codecs, error codes, constants)
```

## 2. Package boundaries

| Package | Responsibility | Must not |
| --- | --- | --- |
| `packages/protocol` | Wire schemas (`RoomSnapshot`, `GameFrame`, `GameEvents`, `InputFrame`), command schemas, error codes, compact tuple constants, encode/decode helpers. | Contain game rules, Node or DOM APIs. |
| `packages/sim` | Pure `stepPlayer` (input/aim/facing, dash, static bounds/circles, movement constants). | Contain AI, damage, RNG, I/O. |
| `packages/game` | Server-only world tick (`stepRoom`), AI (normal/elite/boss), collisions/shove/hitscan rewind, seeded generators, content/balance, boons, run engine (map/votes/rewards/results/lifecycle), bots, testkit. | Import Fastify/Socket.IO/React/DOM; read wall clock or `Math.random()` in tick paths. |
| `apps/server` | Fastify app, static serving, session service/cookies, Socket.IO auth/gateway, RoomService, RoomRunner, limits, clock binding. | Duplicate game rules; store secrets in logs. |
| `apps/web` | React UI, SVG map/voting, R3F room renderer, net store/input sampler/prediction, HUD/FX/audio, touch controls, recovery. | Import `@grouperer/game` or server code (enforced by `scripts/check-boundaries.mjs`). |

Dependency direction is `protocol → sim → game → server`; `web → protocol + sim` only. The
boundary check runs in `pnpm verify`/CI and a Playwright test asserts the lazy game chunk is not
loaded before entering a room.

## 3. Deterministic game core

- **Fixed step:** 20 Hz (`DT = 0.05 s`). A room tick is a pure function of `(RoomState, inputs,
  tick)` with seeded RNG streams created per purpose/seed (`rngForStream`). Wall-clock timestamps
  are injected only for vote deadlines, disconnect/lobby grace, and lifecycle caps in the run
  engine.
- **Run engine (`packages/game/src/run/engine.ts`):** pure state machine for lobby, map, room,
  reward, results, votes, rematch, abandon, hard caps and all-disconnect grace. Host migration is
  derived from connected roster order.
- **Room scripts (`packages/game/src/room/stepRoom.ts`):** intro/active/cleared/failed phases,
  waves/batches/portals, Hearth, Rune Relay, Ember Delivery, elite/boss AI, projectiles, player
  fire cadence, interact priority, revives, downed/out, room-clear recovery and stats/events.
- **Physics (`packages/game/src/physics`):** deterministic 3-pass mass-weighted circle solver,
  bracing, knockback decay, dash-shove, launch/pinball and collision-event credit.
- **Hitscan (`packages/game/src/combat`):** 8-tick enemy history ring, `viewTick` clamp to
  `[tick−5, tick]`, static occlusion, pierce ordering, Nanny Lantern then Twin Wick spread,
  Sibling Rivalry ally rule.
- **Generators (`packages/game/src/generators`):** deterministic per `(runSeed, nodeId, stream,
  playerCount)`; validate explicit constraints, reroll up to 50 times, then use verified canonical
  fallbacks. Batch tests require zero fallbacks in normal batches.
- **Content/balance:** typed `balance.ts` + `content/` modules; boons flow through one
  `computeTeamModifiers` object. `content/fastBalance.ts` is the guarded E2E-only profile (applied
  only in `NODE_ENV=test` + `E2E_FAST_BALANCE=1` from `createApp`).

## 4. Wire protocol and netcode

- **Session:** `POST /api/session` issues/refreshes an opaque 256-bit token in an `HttpOnly`,
  `SameSite=Lax`, `Secure`-in-production cookie; server stores only its SHA-256 hash in memory.
- **Handshake:** Socket.IO checks exact Origin allowlist and session cookie, WebSocket-only, 8 KB
  max buffer, no deflate, `serveClient: false`. A second tab replaces the old socket
  (`session:replaced`) and old command/input handlers are ignored.
- **Commands:** strict Zod command schemas (`room:create/join/leave`, `lobby:kick`, `game:start`,
  `vote:cast`, `map:enter`, `run:abandon`, `game:rematch`, `game:toLobby`) with acks containing
  stable error codes.
- **Input:** `InputFrame` hot-path guard; per-player queue max 4, one input per active tick,
  `seq` strictly increasing with max lead 8, epoch resets on reconnect/room activation, token
  bucket 35/s burst 40 and violation disconnect.
- **Snapshots (`room:snapshot`):** reliable, monotonically versioned per room; carry phase, players,
  run/map/room scene/vote/single-option/results/notice. Client ignores stale versions.
- **Frames (`game:frame`):** volatile 20 Hz complete per-player snapshot (≤6 KB worst case):
  epoch, tick, ack, sub-phase, objective tuple, players, enemies, projectiles. Web interpolates at
  `latestTick − 2` (100 ms) with 16-tick ring and 150 ms starvation hold; own player predicted via
  shared `sim.stepPlayer`, reconciles acked pending inputs, smooths corrections under 0.75 u
  (35 ms half-life) and snaps larger errors.
- **Events (`game:events`):** reliable ordered tuples `[code, ...args]`, ≤128 per tick batch, never
  authoritative; drive beam tracers, telegraphs, particles, combat popups and synth SFX.

## 5. Server runtime

- `RoomService` owns in-memory rooms keyed by 6-char CSPRNG codes, session↔room membership,
  synchronous command execution on the pure run engine, and periodic lifecycle sweeping.
- `RoomRunner` uses an injectable scheduler per room: wake interval 25 ms, accumulator clamped to
  250 ms, tick clock 50 ms, max 5 catch-up ticks per wake; one runner per room, stopped on phase
  exit/abandon/shutdown. `apps/server` maps routes/sockets to game functions only.
- `createApp` wires security headers, `/healthz`, session route, static SPA fallback, Socket.IO
  auth gateway, room gateway and graceful shutdown (`preClose` disposes gateways/rooms/sessions).
- Limits/configuration are centralized (`config/limits.ts`, `config/env.ts`): `APP_ORIGINS`,
  `TRUST_PROXY`, `MAX_ACTIVE_ROOMS`, `PORT`, `NODE_ENV`, `LOG_LEVEL`.

## 6. Web client

- **Entry & routing:** Vite + React + React Router + Tailwind design tokens. App bootstraps a
  session and Socket.IO connection, then routes `/` landing, `/r/:code` invite, and snapshot-driven
  in-room screens (lobby, map, room, reward, results) while keeping the URL. `GameSurface` (R3F +
  Three.js) is a lazy chunk not loaded until entering a room.
- **Screens:** Landing/invite validation and C9 error copy; lobby slots/host controls/Help;
  SVG lantern map with layer edges, node preview, vote pips, countdown/resolved state and
  single-option Enter now; reward boon cards + vote; results/awards with host rematch/lobby;
  recovery screens (reconnecting banner + slow overlay, session replaced, connection error).
- **Room canvas:** procedural arena/rim/pillars/hearth/obelisk/brazier/portals, fixed camera framed
  to bounds/aspect, lighting/fog, four capsule players with lanterns/symbols, instanced 7 enemy
  kinds with pooled HP bars, 64-orb projectile pool, pooled ring/line/wave telegraphs, beams,
  particles and dash trails, ground reticle + dash ring, camera shake (suppressed by reduced
  motion), WebGL2 fallback and context-loss reload overlay.
- **HUD:** polls the mutable net store at 8 Hz (never `setState` in `useFrame`) for objective
  panels (all room types), team HP/status/revive/carry, contextual Interact prompts, downed/out
  overlays, cooldown/dash indicator, boon strip tooltip, intro card, Help/settings/abandon confirm
  and polite live-region announcements. Combat popups are throttled DOM text, not per-frame React.
- **Input/net store:** 20 Hz fixed accumulator sampler (max 3 samples per render frame) independent
  of FPS; keyboard/pointer/touch intents; pointer→ground aim projection through the R3F camera;
  own-player prediction/pending inputs/offset decay; cosmetic shot pool; touch twin-stick controls
  with pointer capture and portrait rotate overlay; settings (mute, reduced motion, damage numbers,
  control hints) persisted in localStorage.
- **Audio:** procedural Web Audio synth, unlocked on first gesture, persisted mute, event-driven
  recipes with no autoplay errors.
- **Oxide/recovery:** reconnection interrupts input sampling, preserves snapshot/frame state,
  clears ephemeral dialogs, and restores HUD/vote selection from `yourVote`.

## 7. Build, budgets and CI

- `pnpm verify`: Biome format/lint, typecheck, Vitest suite, TypeScript project build + Vite
  production build, dependency boundary scan, bundle gzip budgets (initial ≤250 KB, game route
  ≤700 KB, no E2E assets), 6 KB frame-budget check.
- `pnpm test:e2e`: builds an E2E-mode web bundle (includes `e2eHook` chunk + same-origin axe) and
  runs Playwright Chromium scenarios against the built server with the guarded fast-balance
  profile. Production builds dead-code-eliminate the E2E branch.
- CI jobs: **Quality** (audit + verify + short bot load smoke), **E2E**, **Container** (build,
  boot, `/healthz`, SPA, non-root check), **Commit messages** (commitlint on PRs).
- Docker: multi-stage `node:26.15.1-slim`, production-only deps in runtime, unprivileged `node`
  user, healthcheck, no secrets baked. `docs/deployment.md` owns operational details.
