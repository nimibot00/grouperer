# Backlog — Features & Bugfixes

> **Status:** Active backlog for v0.1.0 (Act Zero) · Created 2026-12-26
> Sources of truth for behavior: [`PLAN.md`](../PLAN.md), [`docs/system-contracts.md`](./system-contracts.md), [`docs/generators.md`](./generators.md).
> This file is the canonical task breakdown. GitHub Issues are generated from it milestone by milestone.

## 1. How we work

### Task types

| Type | ID | GitHub label | Branch | Commit type | Meaning |
| --- | --- | --- | --- | --- | --- |
| **Feature** | `F-nnn` | `type: feature` | `feat/f-nnn-slug` | `feat(scope): …` | Planned capability from this backlog. |
| **Bugfix** | `B-nnn` | `type: bugfix` | `fix/b-nnn-slug` | `fix(scope): …` | A defect with a reproduction or a proven failing case. Fixing it requires a regression test. |

- **One task = one branch = one pull request = one merge.** PR title follows Conventional Commits and ends with `Closes #<issue>`; squash/rebase merge keeps `main` linear.
- **Issue title format:** `[F-012] Shared sim: movement, aiming, dash, static collision` or `[B-004] Fire cadence wrong after Hot Hands / refocus`.
- **Branches are short-lived.** Rebase on `main`; never rewrite `main`; never force-push shared branches.
- **Feature issues are mirrored on GitHub** with `type: feature`, area labels, and their milestone (created 2026-12-26; map in §5). Work is pulled one active milestone at a time. **Bugfix issues are opened only when a defect is observed** (the seeded B-list is a risk register, not 20 open defects; use the Bugfix issue form).
- **DoD for every task:** acceptance criteria below + `PLAN.md` §7.5 (tests, security/authority check, docs/ADRs updated when behavior changes, `pnpm verify` green, conventional atomic commit).
- **Security-sensitive tasks** (marked `SEC`) also need their `SEC-*` test mapped in `docs/security.md` before merge.
- **No bugfix hidden in a feature:** if a feature task uncovers a defect, open a `B-nnn` issue, land the regression test, and fix it in a `fix:` commit/PR (it may be stacked immediately before or after the feature PR).

### Labels on GitHub

Created 2026-12-26: `type: feature`, `type: bugfix` · areas: `area: docs`, `area: tooling`, `area: protocol`, `area: sim`, `area: game`, `area: server`, `area: web`, `area: e2e`, `area: security` · priorities: `priority: high`, `priority: normal`, `priority: low` · gates: `gate: fun-check`, `gate: release`. Milestones M0–M4 are also created on GitHub.

### Milestones

| Milestone | Scope | Exit gate |
| --- | --- | --- |
| **M0 — Foundations** | Repo hygiene, workspace, tooling, CI, ADRs, agent docs | Empty skeleton passes `pnpm verify` and CI |
| **M1a — Core combat** | Protocol, sim, physics, hitscan, enemies, test harness, bots | Headless combat invariants and SEC tests pass; sandbox ready to wire |
| **M1b — Roguelike layer** | Map/layout/encounter/puzzle generators, room scripts, boons, elites, boss, run engine | Headless 6-room runs complete; 200-seed batches pass; frames ≤6 KB |
| **M2 — Realtime server** | Sessions, rooms, runner, input/acks, frame/event streaming, votes/reconnect, limits, integration tests | 4 scripted clients complete map→rooms→reward→boss→rematch; SEC suite passes |
| **M3 — 3D web client** | All screens, R3F rooms, aiming/prediction, VFX/audio, HUD, touch, recovery, component tests | Humans play a full run on desktop + phones; perf/budget targets hold |
| **M4 — Hardening & release** | E2E, load/perf CI, Docker, docs, playtests/tuning, release | All PLAN §1 success criteria met; `v0.1.0` tagged |

### Quality gates (not issues)

| Gate | When | Pass condition |
| --- | --- | --- |
| **G-1 Two-player physics/netcode sandbox** | After F-012, F-014–F-016, F-019, F-020, F-033, F-035–F-037 (minimal), F-042, F-046 and a minimal F-047 | At simulated 120 ms RTT / 2% loss, movement, aiming, bumping, shoving, and reviving feel good enough to justify building rooms/content. Findings become `B-nnn` issues before M1b content proceeds. |
| **G-2 Vertical slice** | After F-021–F-030 and the map/reward UI | Two players complete a seeded run through the real UI (fast profile) with no engine-level blockers. |
| **G-3 Fun check** | After M3 is playable | 2-player early check, then three playtests (solo, two-player, 3–4 player); results and tuning notes logged in `docs/game-design.md`. |
| **G-4 Release** | Before tag `v0.1.0` | Every PLAN §1 success criterion and §6 CI gate is green; all P0/P1 bugfixes closed. |

---

## 2. Feature backlog

Legend: **Size** is S (≤ half day), M (~1 day), L (1–2 days). Refs point to contract sections in `docs/system-contracts.md` (C1–C4, C6–C9), `docs/generators.md` (C5), or `PLAN.md`.

### M0 — Foundations

| ID | Feature | Size | Done when | Refs |
| --- | --- | --- | --- | --- |
| **F-001** | Repository hygiene & Git workflow | S | **Done (2026-12-26):** local repo on `main`, `origin` set, `.gitattributes`/`.gitignore`/`.editorconfig` committed, plan + contracts committed. | PLAN §7 |
| **F-002** | pnpm workspace, strict TypeScript base & package skeletons | M | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.nvmrc`/engines (Node 26 LTS), and empty `packages/{protocol,sim,game}` + `apps/{server,web}` packages exist with dependency direction enforced; `pnpm install` produces a committed lockfile; no runtime code yet. | PLAN §4.4 |
| **F-003** | Tooling: Biome, Vitest, coverage, workspace scripts | M | `pnpm lint`, `typecheck`, `test`, `test:sim`, `test:game`, `test:gen`, `build`, `verify` run across the workspace; Biome + V8 coverage configured; a trivial import test passes in each package. | PLAN §6.3 |
| **F-004** | Commit hygiene: commitlint + local hook + PR template | S | `commitlint.config.*` enforces Conventional Commits (allowed types/scopes); optional local pre-commit hook runs Biome; `.github/PULL_REQUEST_TEMPLATE.md` includes DoD/issue/contract links. | PLAN §7.1 |
| **F-005** | CI quality workflow, Dependabot, pinned actions | M | GitHub Actions runs install with frozen lockfile, Biome, typecheck, tests with coverage, build and bundle/dependency checks on push/PR; pnpm store cached; actions pinned to commit SHAs; Dependabot grouped config; CI green on skeleton. | PLAN §6.4/§5.5 |
| **F-006** | ADRs 0001–0006 | M | Six ADRs in `docs/adr/` (stack, netcode/hitscan/collisions, roguelike generation/boons, sessions/in-memory, security baseline, zero-asset/testing/CI) match locked contracts. | PLAN §7.3 |
| **F-007** | Agent & contributor docs | M | `AGENTS.md` (≤160 lines, commands/map/invariants/recipes pointers), `README.md` (pitch, quickstart, scripts, docs links), `CONTRIBUTING.md` (branch/commit/PR flow) exist and commands are accurate. | PLAN §7.3–7.4 |

**M0 complete (2026-12-26):** F-001–F-007 merged via PRs [#58](https://github.com/nimibot00/grouperer/pull/58)–[#63](https://github.com/nimibot00/grouperer/pull/63); CI (`Quality` + `Commit messages`) and ruleset `protect-main` are active. Next: M1a, starting with F-010 (#7).

### M1a — Core combat

| ID | Feature | Size | Done when | Refs |
| --- | --- | --- | --- | --- |
| **F-010** | Protocol schemas, error codes & hot-path input guard (SEC) | M | Zod schemas for commands, InputFrame, votes, frames, events, stable error code enum; hand-rolled fast InputFrame guard fuzz-tested equal to Zod; protocol tests accept/reject tables; unknown keys/non-finite rejected. | C7, C2 §1 |
| **F-011** | Pure seeded PRNG/hash utilities + golden vectors | S | `sfc32` + string-hash implementation in `game` (or shared util) with stream-key helper, deterministic golden vectors, uniform helpers; reused by generators. | C5 §1 |
| **F-012** | Shared sim: movement, aim/facing, dash, static collision | M | `sim.stepPlayer` implements input normalization, facing, 5.2 u/s movement, tick-exact dash (4 ticks, 2.88 u, i-frames, cooldown), rect bounds + static-circle clamp; no runtime/DOM deps; unit tests for each. | C1 §1–3, C2 §3–5 |
| **F-013** | Sim property/determinism tests | S | fast-check: random inputs never leave bounds, never tunnel static circles, speed caps, dash timing invariants; identical inputs produce identical hashes across repeated runs. | C1 §7, C2 §7 |
| **F-014** | Actor collisions, bracing, knockback, orb blocking, damage/downed/out pipeline (SEC) | L | Mass-weighted 3-pass solver ordered deterministically; brace after 4 ticks ×2 mass; knockback decay; downed/out collider rules; orb interception + i-frame consumption; central integer-damage pipeline, ally 1-HP clamp; unit + golden scenario tests. | C1 §2–6, C4 |
| **F-015** | Dash-shove, launch/pinball, event credit & stats | M | Shove once per enemy per dash with formula; launch rules/caps; pinball damage/credit; collision event taxonomy (bonk, wall_bonk, shove, launch, pinball_hit, orb) with stats wired for awards. | C1 §4, §6 |
| **F-016** | Lantern hitscan volley: rewind, Twin Wick, pierce, Nanny Lantern, Sibling Rivalry (SEC) | L | Firing cadence algorithm (fractional cooldown + carry remainder) exact; hit history ring 8 ticks, viewTick clamp 5 ticks; static blocking, hit ordering/pierce, beam spread, Nanny I/II, Sibling Rivalry ally damage/1-HP clamp/ember drop; events emitted; tests at 0/60/120/180 ms scenarios. | C2 §4, C4, C6 §6 |
| **F-017** | Enemy AI + projectiles: Gloomling, Skitter, Spitter, Bulwark (SEC) | L | FSMs, targeting/pack focus, speeds/radii/masses, windup/strike/recover timings, slam telegraph/radius, Spitter range/LOS/orbs (cap 64), Hearth focus variant, 40-enemy cap/pending spawns; deterministic seeded tests. | C6 §2, C1 §5 |
| **F-018** | Content & balance v0 registry + event code list | M | Typed `balance.ts` + content modules for constants, enemies, elites, boss, Hearth, puzzle timings, boons (14), reward weights, event codes; values match C4/C6; no magic numbers in rule code (lint/review checklist). | C6 §1–6, C4 |
| **F-019** | Test harness core: manual scheduler, fake clock, named seeds, golden hashes | S | Reusable manual scheduler/fake clock helpers, fixture seed list, deterministic hash helper (state + generator specs); used by game/server tests. | C8 §1, §5 |
| **F-020** | Headless bots + in-process sandbox runner (C8) | M | Bot policies idle/fighter/team with seeded RNG and test-only aimbot; `runHeadlessMatch` drives movement/shove/revive in a single arena and returns reports/invariant violations; scripted 2-bot sandbox test passes under simulated input delay. | C8 §2 |

### M1b — Roguelike layer

| ID | Feature | Size | Done when | Refs |
| --- | --- | --- | --- | --- |
| **F-021** | Map generator with type solver & fallbacks | M | Layered DAG via interval edge rule; widths L1–L3 ∈ {2,3}, L4=2, L5=2 elites, L6=1 boss; randomized backtracking type assignment with A/D/P per path, no 3 same, layer-1 ≥1 Attack; unique generated names; fallback templates; 200-seed batch passes with zero fallbacks/invariants. | C5 §2 |
| **F-022** | Room layout generator with fallbacks | L | Four archetypes, dimensions per depth, 4 spawns, portal placement, solid props, Rune Relay pads/Obelisk and Ember brazier/sockets per C5; clearance + BFS reachability validation; canonical fallbacks pass validators; batch tests pass. | C5 §3 |
| **F-023** | Encounter pack builder + schedules + player scaling | M | Threat budgets, guaranteed Spitter/Bulwark rules, caps, exact budget equality; Attack wave/batch schedules, Defend batch timing/focus (≥40% hearth, 50% depth-1), puzzle harassment schedule; deterministic tests across depth × playerCount. | C5 §4 |
| **F-024** | Attack + Defend room scripts, Hearth, room sub-phases | L | RoomRunner tick phases intro 40 → active → cleared/failed 24; wave sequencing; Hearth HP 180, timers 45/50/55/60 s, objectives/targeting/win/lose; room-clear recovery math; Hearth failure and all-down detection; hard-cap timeout; tests. | C6 §5, C3 §2 |
| **F-025** | Rune Relay puzzle room | M | Pad placement/glyphs/sequence per generator; standing-occupancy 12 ticks; ordered completion/reset logic; always-visible sequence data; completion clears room; error/completion events; tests incl. simultaneous pad edge cases. | C6 §5, C5 §3.4 |
| **F-026** | Ember Delivery puzzle room + interact priority | L | 2/3 embers & matching sockets; pickup/deposit ranges, wrong socket reject, carrier speed 0.85/no fire, drop on damage, roll 2.5 u stop at static, pickup lock 0.6 s; Interact priority deposit→revive→pickup; carrier revive/dash rules; tests. | C6 §5, C2 §5 |
| **F-027** | Shared boons, TeamModifiers, reward offers (14 boons incl. Sibling Rivalry) | L | All boon formulas/caps per C4; single `computeTeamModifiers`; immediate pick effects (Hearty Stew); seeded offers with Common 3/Rare 1/Cursed 1, elite non-common guarantee, max-tier exclusion; generated descriptions match numbers; golden tests incl. Nanny×Twin and Sibling Rivalry edge cases. | C4 |
| **F-028** | Elite rooms: The Big Bully + The Big Roller | M | HP scaling, masses, charge/slam/stun timelines, Roller bounce/ring/slow-deflect, contact rules, room clear → elite reward; deterministic tests with seeded RNG. | C6 §3 |
| **F-029** | Boss: The Long Night | L | HP scaling, phase thresholds, adds at 66/33/15%, ability rotation, Stomp/Volley/Shockwave timelines, contact, enrage timings, victory + add dissolve/snapshot flags; deterministic seeded tests. | C6 §4 |
| **F-030** | Run engine: map/reward/results, votes, abandon, caps, awards | L | Pure run state machine per C3: phase transitions, single-option countdown, majority/early-lock/deadline votes with tiebreak rules, host migration/host-only commands incl. run:abandon, disconnect/all-disconnect timers, hard/idle caps, results + awards; exhaustive/fuzz tests. | C3 |
| **F-031** | Compact frame, room snapshot & event builders + size budgets | M | `game` snapshot builder + compact frame encoder/decoder per C7; ack/epoch/tick; objective state for all room types; event batches ≤128; worst-case frame ≤6 KB test; stale snapshot handling documented. | C7 §3–5 |
| **F-032** | Full-run bots, generator batch tests & balance telemetry | M | `runHeadlessRun` covers votes→rooms→rewards→elites→boss→results with seeded bots; generator batch scripts (`pnpm test:gen` equivalents) and `bots` telemetry report; 200-seed runs/gen batches green; named regression seeds. | C5 §6, C8 §2 |

### M2 — Realtime server

| ID | Feature | Size | Done when | Refs |
| --- | --- | --- | --- | --- |
| **F-033** | Anonymous sessions, cookie flags, socket auth & single-tab replacement (SEC) | M | `POST /api/session` with HttpOnly/SameSite/Secure-in-prod cookie, hashed token store, Origin check, rate limit; Socket.IO middleware rejects unauthenticated handshakes; new tab replaces old with `session:replaced`; session expiry/cleanup; tests. | C7 §1, PLAN §5 |
| **F-034** | RoomService lobby lifecycle | M | In-memory RoomRepository, 6-char CSPRNG codes, 4 slots/colors/symbols, name validation/uniqueness, join/create/leave/kick, host migration, 60 s lobby disconnect grace, room expiry/cleanup, prune offline on start; tests. | C3 §1, §4 |
| **F-035** | RoomRunner fixed-step loop, input epochs/queues/acks | L | Injectable scheduler + 25 ms interval/250 ms accumulator/5-tick cap; intro→active epoch bump; per-player queue cap 4, one input/tick, seq/lead/idle rules; exact cooldown/dash/revive integration; deterministic manual-scheduler tests. | C8 §1, C2 §1, §4 |
| **F-036** | Socket command router, acks & room snapshots | M | All C7 client events routed to pure run engine/RoomService with phase/permission guards, stable error codes, versioned per-player room snapshots (lobby/map/reward/results/votes/notices); tests for each command. | C7 §2–4, C3 |
| **F-037** | Frame/event streaming, volatile delivery & reconnect sync | M | 20 Hz per-player frames via `socket.volatile.emit`; reliable batched events; initial snapshot + latest frame on attach; ordering/epoch consistency; tests with 4 clients incl. dropped/stalled frames. | C7 §3, C2 §6 |
| **F-038** | Run network binding: votes, enter, abandon, rematch, timers | M | `vote:cast`, `map:enter`, `run:abandon`, `game:rematch`, `game:toLobby` wired with wall-clock deadlines (injected clock), all-disconnect 20 s abandon, 5 min zero-input/45 min caps, host migration effect on tiebreak; integration tests. | C3 §3–4, §6 |
| **F-039** | Security limits & transport hardening (SEC) | M | Origin allowlist on handshake/session, WebSocket-only transport, `maxHttpBufferSize` 8 KB, `perMessageDeflate:false`, token buckets (inputs/commands/joins), active-room cap, error mapping, rate-limit disconnect; tests SEC-AUTH/CSWSH/DOS/NET. | C7 §1, PLAN §5 |
| **F-040** | Static SPA serving, `/healthz`, security headers, graceful shutdown | M | Fastify serves built web assets + SPA fallback; `/healthz` minimal; CSP/security headers per PLAN §4.9; graceful shutdown stops runners/sockets; prod/dev origin config; tests headers/health. | PLAN §4.9 |
| **F-041** | Server integration + SEC test suite + lag/loss simulator | L | Real Socket.IO ephemeral-port tests: 4-client full run, votes, reconnect every phase, host migration, abandon, limits, hit registration under latency, viewTick abuse, frame size, event consistency; SEC tests mapped in `docs/security.md`; `SEC-*` suites pass. | C8 §3, PLAN §5.4 |

### M3 — 3D web client

| ID | Feature | Size | Done when | Refs |
| --- | --- | --- | --- | --- |
| **F-042** | Web scaffold: Vite/React/R3F/Router/Tailwind + session/socket bootstrap | M | App boots `/`, lazy-loads game chunk only for rooms; session fetch + socket connect; error boundary; toast system; strict TS; base tokens/typography; no Three.js in initial chunk. | C9 §1, PLAN §4.8 |
| **F-043** | Landing + join/invite flow | M | Landing with name/create/join; `/r/:code` prefills code; handles joining/invalid/full/in-progress states; keyboard accessible; copy from C9. | C9 §1, §4 |
| **F-044** | Lobby UI, host controls, help overlay, leave | M | Player slots/colors/symbols/connection/host badge; copy invite link; host start/kick; non-host waiting view; controls card; leave; Help overlay (Esc) with host-only Abandon entry (confirm). | C9 §1, §4 |
| **F-045** | Lantern map SVG, voting UI, single-option countdown | L | Renders layers/edges/nodes/icons/seed/boon strip/team mini-HP; node preview by hover/focus/tap; vote selection/change pips/countdown; early-lock result transition; countdown + host "Enter now"; aria-live announcements; component tests. | C9 §1, §3, C3 §3 |
| **F-046** | Client net store: input sampler, aim projection, prediction/reconciliation, interpolation | L | 20 Hz sampler independent of FPS; pointer→ground aim; touch stick aim; epoch/seq/pending store; reconcile with correction smoothing/snap thresholds; 16-tick interpolation buffer with hold; cosmetic shots; unit tests incl. simulated lag. | C2 §2–6 |
| **F-047** | R3F room renderer: arena, pillars, objectives, camera, lights, players | L | Procedural floor/rim/pillars per room layout; Hearth/Obelisk/brazier/props; fixed camera framed to bounds/aspect; warm/cool lighting/fog; four capsule players with lanterns, colors/symbols, procedural motion; WebGL2 fallback; DPR budget. | C9, PLAN §4.8 |
| **F-048** | Enemies, elites, boss & projectile pools (instancing) | L | Procedural meshes for 4 enemies + 2 elites + boss; InstancedMesh/pooled updates driven by interpolated frames; HP/status cues; orb pool; zero per-frame allocations; caps 40/64. | PLAN §4.8, C6 |
| **F-049** | Telegraphs, beams, particles, bonk/shove/pinball feedback, synth audio | L | Ground ring/line/wave telegraphs from frame fields; pooled beams/particles; squash/tumble/bonk pop; dash trail; event-driven SFX via Web Audio, mute persisted, unlock on gesture; reduced-motion suppresses shake/heavy particles. | C6 §6, C9 §2, §7 |
| **F-050** | HUD: objective panels, team panel, prompts, downed/out, live regions | L | Top-center objective panel for every room type; team rows with HP/dash/status/revive/carry; crosshair, cooldown/dash indicators, contextual Interact prompts/progress; downed/out overlays; throttled 5–10 Hz updates; no setState in useFrame; live announcements. | C9 §2, §7 |
| **F-051** | Reward cards/vote + results/awards UI | M | Reward summary + 3 boon cards (rarity/tier/desc/flavor) with voting pips/countdown/animation; results banner/reason/seed/boons/team stats/player cards/awards; host Play again/Back to lobby; non-host leave/wait; tests. | C9 §1, §3, C3 §5 |
| **F-052** | Touch twin-stick controls, landscape rooms, rotate overlay, mobile layout | L | Multi-touch move/aim-fire sticks + Dash/Interact buttons with pointer capture; right stick fires while held; portrait room overlay; menus responsive 320 px+; safe-area insets; `touch-action:none` on surface only; unit + E2E touch tests. | C2 §3, C9 §6 |
| **F-053** | Recovery states + accessibility polish | M | Reconnect overlay/snapshot restore, session replaced screen, kicked/abandoned/expired toasts, WebGL context-loss retry; keyboard focus/dialog traps, reduced motion, accessibility labels, contrast fixes; axe clean on overlays. | C9 §5, §7 |
| **F-054** | Client netcode & component tests | M | Unit tests for sampler/aim/reconciler/interpolation; RTL tests for lobby/map/reward/HUD/results/overlays; axe checks; coverage targets; no flaky timers. | C8 §4, C9 §8 |

### M4 — Hardening & release

| ID | Feature | Size | Done when | Refs |
| --- | --- | --- | --- | --- |
| **F-055** | E2E Playwright suite + fast-balance profile + fixtures | L | Guarded `E2E_FAST_BALANCE` profile in test harness; scenarios: 2-context full run → results → rematch, defeat → lobby, reconnect mid-room/vote, host handoff, portrait rotate overlay, landscape touch, host abandon, axe overlays, bundle check; stable CI run. | C8 §4, C9 §8 |
| **F-056** | CI: bundle budgets, load smoke, dependency boundary checks | M | Scripts enforcing initial JS ≤250 KB gzip, game route ≤700 KB gzip, no `game`/server imports in web, worst-case frame ≤6 KB, bot load smoke (short) in CI; workflow green and fast enough. | PLAN §6.4, C7 §5 |
| **F-057** | Production Docker image + container CI job | M | Multi-stage Dockerfile (Node 26 LTS slim, non-root, production deps, healthcheck), `.dockerignore`, image builds and boots `/healthz` in CI; dev/local docs; no secrets baked. | PLAN §4.9 |
| **F-058** | Final documentation set | M | `docs/game-design.md`, `docs/architecture.md`, `docs/security.md`, `docs/testing.md`, `docs/deployment.md`, `docs/recipes.md` written/updated; README quickstart/screenshots; ADRs reflect final code; AGENTS.md commands verified. | PLAN §7.3 |
| **F-059** | Balance tuning + playtests (2-player fun check, 3 sessions) | L | 2-player sandbox fun check logged; three playtests (solo, 2-player, 3–4 player) completed; bot telemetry before/after; `balance.ts` tuned; bugs filed as `B-nnn`; notes in `docs/game-design.md`; G-3 signed off. | PLAN §8, §9; C6 §7 |
| **F-060** | Release v0.1.0 | S | Version bump, curated `CHANGELOG.md`, release workflow/tag `v0.1.0`, G-4 checklist completed, final `pnpm verify` + E2E + load smoke green; deployment remains manual/approved. | PLAN §7.2 |

---

## 3. Bugfix backlog (known-risk seeds)

These are **not claimed defects**; they are the failure modes most likely to appear in each area, seeded from the contracts and risk register. When one is observed (or a new defect is found), open a `B-nnn` issue with the template's reproduction details, add the regression test first, and fix it in a `fix:` PR. Keep IDs stable; append new IDs rather than reusing them.

| ID | Area | Failure signal to watch for | Required resolution / regression |
| --- | --- | --- | --- |
| **B-001** | Netcode | Hitscan hits/misses disagree with the crosshair at 60–180 ms RTT; `viewTick` appears to look too far back/forward | Clamp to `[tick−5, tick]`; nearest history tick; lag-harness regression at 0/60/120/180 ms; verify vs recorded view. |
| **B-002** | Physics/prediction | Pushing into a braced teammate/enemy rubber-bands or jitters at 120 ms RTT; player tunnels through actor when blocked | Reproduce in 2-client sandbox; validate 3-pass solver, deterministic order, correction smoothing; if needed apply approved tuning path (nearby actor circles in prediction) with tests. |
| **B-003** | Netcode | Inputs dropped or stale after reconnect/room start; old room inputs fire in the new room | Input epoch increments/reset on attach and intro→active; clear queue/pending; test reconnect in intro/active/cleared/reward/map. |
| **B-004** | Combat | Hot Hands cadence wrong (all 6-tick or banked shots after tab return); lost first shot | Exact C2 §4 decrement/fire/carry algorithm; simulate 100 shots per tier; tab blur/refocus test. |
| **B-005** | Boons | Sibling Rivalry downs an ally or ally damage occurs without the boon; ally beam damage doesn't drop an ember or ignores i-frames | 1-HP clamp, standing-only, standard damage pipeline; tests with/without boon, Doorstop, i-frames, carrying, Twin Wick, Nanny II. |
| **B-006** | Revive | Revive completes after moving >0.4 u/being knocked; two revivers stack speed; damage lock missing or stuck | Anchor/progress model per C2 §5; tests for each interruption and lock timer. |
| **B-007** | Votes | Wrong winner on tie/host migration/deadline; double-counted or stale votes; vote resolves twice | Re-derive C3 §3 evaluation; exhaustive vote matrix incl. host disconnect/reconnect/change vote/solo/deadline. |
| **B-008** | Lifecycle | Run stalls or corrupts after disconnect in intro/cleared/failed/reward/map/results; 20 s abandon misfires or cancels wrongly | Fake-clock phase tests for every phase and all-disconnect grace; verify host migration and single transition. |
| **B-009** | Server loop | Runner ticked twice, keeps ticking after clear/abandon/rematch, or old frames leak into new room | Single runner ownership; stop on phase boundary; epoch increment; test double-start/stop/restart and rematch. |
| **B-010** | Generators | Map/layout constraint violated, duplicate node names, unreachable pad/socket/objective, or unexpected fallback appears | Fix constraint/validator/template; add named regression seed; normal batches must remain zero-fallback. |
| **B-011** | Enemy movement | Enemy stuck on a pillar or body-blocked actor; actors overlap beyond tolerance or jitter at caps | Add scenario to solver tests; verify deterministic passes, pillar slide, seeded spawn/portal clearance; no trap pockets. |
| **B-012** | Puzzles | Rune order resets/advances incorrectly; ember lost/out of bounds/unreachable; wrong socket deposits | Reproduce from seed; fix C6 §5 state logic; add seeded puzzle test; verify Interact priority. |
| **B-013** | Protocol | Worst-case frame >6 KB; stale snapshot applied; event batch >128/cut off; wrong ack/epoch | Budget test; version monotonic check; batch bounds; fix codec/compaction (not game rules). |
| **B-014** | Client performance | HUD triggers React renders every frame; pools/geometries leak; WebGL context loss freezes UI | Profile with React DevTools; move per-frame reads to refs; verify pool reuse/disposal; test context-loss retry. |
| **B-015** | Web boundaries | Initial JS >250 KB or game route >700 KB gzip; `game`/server code appears in web bundle | Move lazy imports, remove leak, restore dependency direction; CI boundary/size checks fail before regression. |
| **B-016** | Mobile | Touch sticks get stuck, page zooms/scrolls, portrait overlay still sends inputs, buttons overlap safe areas | Pointer capture/cancel tests; `touch-action:none` scope; no input while overlay; E2E 844×390 + 390×844 checks. |
| **B-017** | Abuse/limits | Oversized input accepted, polling transport connects, rate limits bypassable, room/entity caps exceeded | Add SEC regression to F-039/F-041; fix guard/token bucket; re-run load/abuse suite. |
| **B-018** | Auth/Origin | Missing/foreign Origin accepted, cookie flags wrong, replaced tab keeps acting, kicked player still sends inputs | Strengthen middleware/Origin allowlist; tests SEC-AUTH-01/SEC-CSWSH-01; verify old socket disconnect. |
| **B-019** | Results/rewards | Wrong award credit (pinball/friendly bumps/revives) or rematch keeps stale seed/boons/HP/awards | Correct stat attribution/clear run state; test award fixtures and rematch isolation. |
| **B-020** | Security review | Pre-release adversarial review or ZAP baseline finds an unmitigated issue | File with severity/repro; fix + regression test + update `docs/security.md`; blocker for G-4/P0–P1. |

### Bugfix issue requirements

Every `B-nnn` issue must include: **severity** (P0 blocker / P1 high / P2 normal / P3 low), **area**, **build + seed/room/player count**, **steps to reproduce**, **expected vs actual**, **evidence** (log line, frame/event capture, screenshot, test name), and **regression test** to add. A bugfix PR is not done until the failing test is committed with the fix and `pnpm verify` is green.

---

## 4. Work order (M1a next)

The 57 feature issues (F-002–F-060) were opened on GitHub, grouped by milestone; issue numbers are in §5. **M0 (#1–#6) is complete and closed.** Work proceeds in this order:

1. Bugfix issues are opened immediately for any observed defect (the `B-nnn` risk list is seeded, not pre-opened).
2. **M1a:** **F-010** protocol (#7), **F-011** PRNG (#8), **F-012/F-013** sim (#9–#10), **F-014–F-018** physics/hitscan/AI/content (#11–#15), **F-019/F-020** harness/bots (#16–#17). Then build the **G-1 two-player sandbox** gate before starting M1b content.
3. **M1b** starts after G-1 passes (or its findings are resolved as B-nnn issues).

Status as of 2026-12-26: **M0 complete** (F-001–F-007; PRs #58–#63). Active milestone: **M1a**; next issue **F-010 (#7)**.

---

## 5. GitHub issue map (created 2026-12-26)

- **M0 - Foundations:** F-002 #1 · F-003 #2 · F-004 #3 · F-005 #4 · F-006 #5 · F-007 #6
- **M1a - Core combat:** F-010 #7 · F-011 #8 · F-012 #9 · F-013 #10 · F-014 #11 · F-015 #12 · F-016 #13 · F-017 #14 · F-018 #15 · F-019 #16 · F-020 #17
- **M1b - Roguelike layer:** F-021 #18 · F-022 #19 · F-023 #20 · F-024 #21 · F-025 #22 · F-026 #23 · F-027 #24 · F-028 #25 · F-029 #26 · F-030 #27 · F-031 #28 · F-032 #29
- **M2 - Realtime server:** F-033 #30 · F-034 #31 · F-035 #32 · F-036 #33 · F-037 #34 · F-038 #35 · F-039 #36 · F-040 #37 · F-041 #38
- **M3 - 3D web client:** F-042 #39 · F-043 #40 · F-044 #41 · F-045 #42 · F-046 #43 · F-047 #44 · F-048 #45 · F-049 #46 · F-050 #47 · F-051 #48 · F-052 #49 · F-053 #50 · F-054 #51
- **M4 - Hardening & release:** F-055 #52 · F-056 #53 · F-057 #54 · F-058 #55 · F-059 #56 · F-060 #57

F-001 is complete and has no open issue. Bugfix issues use the Bugfix form and receive the next free B-nnn ID when filed.
