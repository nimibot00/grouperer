# ADR 0003: Roguelike run structure, seeded generation and shared team boons

- Status: Accepted
- Date: 2026-12-26
- Related: `PLAN.md` §3; `docs/generators.md`; `docs/system-contracts.md` C3–C6; issues #18–#29

## Context

Grouperer is a run-based co-op action roguelike: a visible branching map (Slay-the-Spire-like), Brotato-style upgrade picks between rooms, procedurally arranged rooms with different objectives (Attack, Defend, Puzzle), boss rooms, body-blocking, and funny interactions. The design must be deep enough to replay but small enough for a first release; generation must never soft-lock or produce unfair/unwinnable rooms; decisions must stay legible to players, tests, and agents.

## Decision

- **Run shape (Act Zero):** one act, six rooms per run, 15–20 minutes. Layers 1–4 normal rooms (2–3 nodes, layer 4 always 2), layer 5 = two elite boss rooms (The Big Bully / The Big Roller), layer 6 = one final boss (The Long Night). Every complete path through layers 1–4 contains Attack, Defend, and Puzzle, with no three consecutive identical types; layer 1 always offers at least one Attack node.
- **Room scripts:** Attack (2–3 waves), Defend (protect a 180 HP Hearth for 45–60 s), Puzzle (Rune Relay or Ember Delivery) with light enemy harassment, plus Elite and Boss rooms. One shared failure rule: party wipe ends the run; Hearth reaching 0 in Defend also ends it. Room clears restore downed/out players at the spawn slots and heal standing players.
- **Procedural generation with authored building blocks:** authored units are enemy archetypes, boon cards, layout archetypes, objective rules, name/glyph banks, and fixed elite/boss encounters. Generated layers are the map DAG, node types/names, room dimensions/pillars/spawns, encounter packs/schedules, puzzle sequences/layouts, and boon offers. Generation is deterministic per `(runSeed, nodeId, stream)` using a pure seeded PRNG; each generator validates constraints, retries up to 50 times, then uses a verified canonical fallback; normal 200-seed batches must show zero fallbacks.
- **Map:** layered DAG with non-crossing interval-rule edges; randomized backtracking type solver with precomputed fallback templates; unique generated names; 6-char CSPRNG seed displayed in the map header and results.
- **Team votes:** map route and shared boon picks use one vote per connected player, changeable until resolution. Resolution occurs immediately when all connected players voted or one option has a strict majority; otherwise at the 20 s deadline. Ties use the current host's recorded vote, then a seeded coin flip. Solo resolves instantly. Single-option map gates auto-enter after a 3 s countdown (host may skip). No host override.
- **Shared team boons:** 14 boons (10 Common, 3 Rare, 1 Cursed) persist for the run and apply to everyone; tiers stack; the team picks one of three offered after each normal/elite room; offers use Common 3 / Rare 1 / Cursed 1 weights and guarantee a non-common in elite rewards. Nanny Lantern is the only aim-assistance boon; Sibling Rivalry (cursed) is the only source of ally beam damage. No shop, currency, personal items, classes, or meta-progression in v0.1.
- **Run engine purity:** phase/vote/reward/results/abandon/hard-cap logic lives in `@grouperer/game` as pure functions with injected clocks/seeds; `apps/server` binds them to sockets and wall-clock timers. Run caps: 45 min hard stop (out of time), 5 min live room with zero inputs → abandon to lobby, 20 s all-disconnected grace.
- **Host powers:** start/kick (lobby), skip single-option countdown, host abandon run (in-room menu, confirm; returns connected players to lobby without results), rematch, back-to-lobby. Non-hosts who must leave mid-run disconnect; `room:leave` is lobby/results only.

## Consequences

- Every run has a predictable variety floor (each type reachable; Attack opener available) and a readable map.
- Runs are reproducible for bug reports and regression tests; seeds appear in logs and results.
- Procedural generation is bounded work with deterministic fallbacks; “all procedural” is honestly scoped to generated arrangement of authored pieces.
- Shared boons create a team build identity and simplify balance/UI versus personal inventories; individual builds are a post-v0.1 extension.
- No meta-progression means replay value comes from map/room/boon variety, co-op skill, and funny physics; meta systems are deferred.

## Alternatives considered

- Hand-authored linear room sequence: more control, less replayability, more content authoring.
- Fully noise-generated room geometry: unfair and expensive; rejected in favor of constrained archetypes.
- Host-decides or unanimous votes: host-decides removes team agency; unanimous/deadline-only stalls on AFK players.
- Personal boons/shop in v0.1: richer builds, but roughly doubles UI/balance/test work; deferred.
- Multiple acts at launch: bigger scope than Act Zero; deferred.

## References

- `docs/generators.md`
- `docs/system-contracts.md` C3–C6
- `PLAN.md` §2.1–2.2, §3.3–3.8
