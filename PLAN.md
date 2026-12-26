# Grouperer — Project Plan

> **Status:** Approved (v3.2) · **Date:** 2026-12-25 · **Next step:** M0 on your go-ahead (system contracts C1–C9 are locked in [`docs/system-contracts.md`](./docs/system-contracts.md) and [`docs/generators.md`](./docs/generators.md))
> **Pitch:** A **1–4 player 2.5D co-op action roguelike** in the browser. You are Grouperers — tiny lantern-bearers raiding the Gloom along a procedurally drawn lantern map. Clear Attack, Defend, and Puzzle rooms, stack ridiculous shared boons, shove your friends out of the way, and bring down the Long Night before the campfire goes out.
>
> **Revision note:** This is the third plan revision. v1 (turn-based party game) and v2 (single-arena campfire defense) are superseded. v3 adds the roguelike structure you asked for: a Slay-the-Spire-style branching map, Brotato-style between-room upgrades, procedurally generated rooms, multiple room objectives, **manual twin-stick aiming**, solid-body **body blocking**, **dash-shove physics**, and **funny interactions**.
>
> **Confirmed with you:** Full Act Zero scope · shared team boons (14: 13 regular + 1 cursed) · 1–4 players including solo · procedural zero-asset low-poly art + synthesized SFX · TypeScript + Socket.IO monorepo · build local-first, hosting deferred · reviver may aim/fire while channeling · teammate beam damage only via the cursed boon Sibling Rivalry · layer 1 guarantees at least one Attack choice · majority + early-lock voting · host can abandon a run to lobby · phone rooms are landscape-only.
>
> No application code has been written yet. This document is the plan for M0 onward.

---

## 1. What we are building

**Grouperer** is an online co-op action roguelike for **1–4 players** (2–4 recommended, solo supported) on desktop and mobile. One player creates a room, friends join by code or link, and the team takes one run together:

1. **The lantern map appears** — a procedurally drawn branching route through six rooms: four normal rooms, an elite mini-boss, and the final boss.
2. **The team votes** on which room to enter next.
3. **The room loads as a 3D diorama** — Attack, Defend, Puzzle, Elite, or Boss. You move, aim manually, fire your lantern, dash, shove, body-block, and revive.
4. **Clear the room → pick a shared boon** (Brotato-style upgrade) → back to the map.
5. **Defeat The Long Night** to win the run. If everyone goes down — or the Hearth breaks in a Defend room — the run ends and you start again with a new map.

A full run lasts about **15–20 minutes**. Win or lose, you get a results screen with silly awards and a one-tap rematch.

### What changes from the old fire-defense plan

| | Old v2 plan | New v3 plan |
| --- | --- | --- |
| Structure | One 5-wave arena | Branching map of 6 rooms, 1 Act |
| Aiming | Auto-fire at nearest enemy | **Manual aim + hold-to-fire**; only the Nanny Lantern boon adds aim assistance |
| Objectives | Defend one campfire | Attack, Defend, Puzzle, Elite, Boss rooms |
| Progression | None | 14 shared team boons with tiers (13 regular + 1 cursed), picked after rooms |
| Movement | Enemies don't push players; no player collisions | **Solid bodies**, body blocking, bouncing off friends, dash-shove, knockbacks |
| Run length | 8–10 minutes | 15–20 minutes |
| Scope | ~8.5–11 focused days | **~15–20 focused days** (roughly double) |
| Kept | 2.5D diorama, procedural zero-asset art, authoritative 20 Hz server, TypeScript monorepo, strict security/git/agent workflow | Same |

### Goals

| Goal | How we deliver it |
| --- | --- |
| **Fun** | Twin-stick aim skill, physics comedy, distinct room rhythms, absurd shared builds, a visible map of choices, and a boss climax. |
| **Multiplayer** | 1–4 player rooms, invite links, team map/boon votes, authoritative 20 Hz netcode, client prediction, hitscan lag compensation, reconnect, host migration, rematch. |
| **Secure** | Clients send inputs and votes only; server owns simulation, hit registration, seeds, map, offers, objectives, and results. Strict validation, HttpOnly sessions, Origin allowlist, rate/size limits, CSP, security tests. |
| **Quick to implement** | 2.5D gameplay (flat 2D simulation + simple circle physics, 3D visuals), one Act, 4 normal enemy types + 2 elites + 1 boss, authored building blocks with procedural arrangement, no database, no external assets, no shop/economy, no classes. |
| **Clean and professional** | Strict TypeScript monorepo, explicit package boundaries, seeded deterministic simulation, linear git history, atomic Conventional Commits, CI, ADRs, living docs. |
| **Easy for AI agents to iterate** | Pure `sim`/`game` packages, one protocol source, data-driven boons/enemies/rooms, batch generator tests, headless bots, concise `AGENTS.md`, recipes. |

### Non-goals for v0.1

- No second Act, biome, shop, currency, rerolls, personal inventory, or individual boons.
- No player classes or asymmetric kits; everyone shares the same baseline kit in v0.1.
- No first-person/free camera, jumping, vertical aim, or 3D physics engine.
- No accounts, profiles, persistent progression, unlocks, leaderboards, matchmaking, or database.
- No built-in voice/text chat; friends use their existing call.
- No joining a run in progress (reconnect only); no drop-in players, spectators, or AI companions.
- No gamepad support (mouse+keyboard and touch only), no localization, no custom asset pipeline, no payments, no native apps.
- No horizontal scaling/Redis; single process, in-memory rooms.
- No endless mode or daily seeds.

### Success criteria for v0.1

1. Four friends on separate devices — and one solo player — can go from landing page to a rematch without external instructions beyond the in-game control card.
2. Three playtests (solo, two-player, 3–4 player) where at least two groups choose "Play again", and across the sessions both a victory and a defeat occur naturally.
3. A typical full run (6 rooms) lasts **15–20 minutes**.
4. **Aiming feels direct:** hitscan shots hit what the crosshair was on at the shooter's rendered view under simulated **120 ms RTT + 2% loss**, with rewinds capped at 250 ms; no client-declared hits ever register.
5. **Body physics feels good:** players can intentionally block a lane, bounce off a teammate, and launch a small enemy into another with dash-shove; no unhandled overlap or stuck actors across 200 seeded generator/run tests and bot runs.
6. Desktop holds **60 FPS** and a mid-range phone **30+ FPS** at 4 players, 40 active enemies, and 64 projectiles; worst-case frame ≤6 KB.
7. Every room type is reachable in generated maps; every complete path includes at least one Attack, one Defend, and one Puzzle room; 200 generated maps pass all constraints with zero fallbacks.
8. Reconnecting within 60 seconds restores control in map, room, or reward phases; a host leaving never stalls the run.
9. Zero high/critical security findings; every control in §5 maps to an automated test, including lag-compensation and vote/boon authority tests.
10. `pnpm verify` green; `sim` and `game` ≥90% branch coverage; E2E, load smoke, container build, and bundle budgets pass.
11. Every commit on `main` is conventional, atomic, and green; `v0.1.0` tagged; docs and ADRs complete.

---

## 2. Research summary

### 2.1 Roguelike run structure (Slay the Spire + Brotato)

- **Slay the Spire** generates a seeded, visible, upward **DAG**: floors of 1–3-exit map locations, paths that branch and merge but never go down, fixed anchors (easy fights first, boss at the top), and room types with tight probabilities; the seed determines map layout, node types, and boss, making runs reproducible and debuggable. Room types are legible before you commit to a path.
- **Brotato** is a run-based arena roguelite where each short wave ends with a forced **upgrade decision** and a shop; its loop alternates reflex combat with a calm, high-agency build phase. Item/build synergies and escalating waves (with elite and boss waves) are the core of its replayability.

**Applied to Grouperer:** a seeded, visible branching map with 4 normal layers + elite + boss; node icons/names show what kind of room is ahead; the team votes on a route. Clearing a room always leads to a calm **shared boon pick** (our "Brotato beat"). We skip the shop/currency for v0.1 — boons are the entire build layer — and add it later if the core is fun.

### 2.2 Procedural generation with intent

Small-team procgen succeeds when it **recombines authored pieces** rather than inventing everything from noise: Spelunky's room templates, Hades' authored rooms in a generated sequence, Dead Cells' hand-built chunks. The recommended pattern is **generate → validate against explicit constraints → reject and reroll with the next seed → deterministic fallback after N failures**. Constraints should be numeric and testable; seeds should be visible in UI and logs; and generators should be batch-tested (hundreds of samples) and tuned via distributions, not vibes.

**Applied to Grouperer:** authored building blocks = enemy archetypes, boon cards, room-objective rules, layout archetypes, glyphs/name word banks. Generated layer = map graph and node types, room dimensions, pillar layouts, spawn positions, encounter packs and wave splits, puzzle sequence/pad/socket placement, boon offers, room/elite names. Every generated map and room is seeded (`runSeed + nodeId`), validated, deterministic, and tested in batches. "Procedural" here means generated arrangement and parameters from authored pieces — not noise-generated geometry that risks unwinnable rooms.

### 2.3 Co-op design and physical comedy

- GameDesign.gg's co-op guide: design **interdependence** (removing a player should visibly break something), use revives as bonding moments, scale **enemy counts/pressure before durability** (sub-linear boss HP scaling ~1.0 / 1.4 / 1.75 / 2.0), avoid rivalrous loot, and keep everyone useful despite skill gaps.
- A 2012 Game Developer article on *A Virus Named Tom* makes the case for **player collisions**: letting players pass through each other turns co-op into parallel play; collisions force communication and create banter. Crucially, collisions were only fun after adding **feedback** (bounce, sound, annoyed reactions) and silly **role awards** at the results screen. One player's "griefing" is another's favorite memory when it is harmless, readable, and funny.
- Co-op checklists recommend persistent locators ("where are you?" is a UI bug), readable telegraphs under stacked effects, and concrete revive numbers (bleed-out 20–30 s, revive channel 2–4 s).

**Applied to Grouperer:** solid bodies for players and enemies, body-blockable lanes in Defend rooms, body-blocking as a revive shield, dash-shove as a skill expression, collision sounds/squash animations, a no-beam-friendly-fire rule (so chaos is physical, not punishing), funny boon drawbacks, and silly end-of-run awards. Revive numbers: 25 s bleed-out, 2.5 s channel.

### 2.4 Action netcode with manual aim

The browser action-game consensus remains the **authoritative server loop** at 20–30 Hz: clients send input intents with sequence numbers; the server consumes at most one input per tick, simulates, and broadcasts snapshots with an acknowledgement. Clients predict their own movement, reconcile to server snapshots, and interpolate others ~100 ms in the past. WebSockets are sufficient for co-op action at 20 Hz; JSON is fine while iterating; unreliable WebRTC/WebTransport is a later optimization.

Manual aim adds **hit registration under latency**. Standard practice is server-side lag compensation: keep a short history of target positions and validate shots against the world **as the shooter saw it**, with rewind capped (commonly ~250 ms) so fabricated lag cannot create free hits. Client-side probability-of-hit prediction is cosmetic only; damage stays server-authoritative.

**Applied to Grouperer:** lantern shots are **hitscan beams** with server-side rewound target positions, a client-supplied `viewTick` clamped to ≤250 ms, and server cooldown/range/obstacle checks. No client ever declares a hit. Enemy projectiles are simple server-simulated orbs. Own movement/dash uses shared deterministic code; actor collisions are server-resolved and reconciled.

### 2.5 Rendering, security, and agent workflow

- Three.js + React Three Fiber is the strongest React 3D stack; performance guidance: instancing, reused geometries/materials, adaptive DPR, and never calling React `setState` inside `useFrame` (mutate Three.js objects via refs; update HUD state at a low rate).
- OWASP WebSocket controls still apply: WSS, exact Origin allowlists, `SameSite` cookies, per-message authorization, strict schema validation, payload limits, rate limits, no secrets/tokens in logs.
- Git and agent practices stay: Conventional Commits, `AGENTS.md`, ADRs, deterministic tests.

---

## 3. Game design

### 3.1 Fantasy and pillars

**Fantasy:** *Nobody keeps the fire alone — but somebody has to stop Dav getting launched into the Hearth.* The Grouperers descend into the Gloom with a lantern map and a shared campfire back at base. Every room is a small disaster; every boon makes it gloriously worse.

**Pillars**

1. **Aim with intent.** No auto-targeting in the base kit. Point, track, and fire; the Nanny Lantern boon is the only exception and it is earned.
2. **Bodies are real.** Players, enemies, elites, and bosses are solid. You can hold a gap, shield a downed friend, bounce off a teammate, or dash-shove a Skitter into a Bulwark.
3. **Three room rhythms, one team.**
   - **Attack** = aim duel + target priority.
   - **Defend** = spatial control + body blocking + triage.
   - **Puzzle** = coordination + escort + slapstick under harassment.
4. **Build absurdity together.** Shared team boons stack into a run identity ("Nanny Lantern + Twin Wicks + Bean Dinner") that everyone owns.
5. **Short run, fast rematch.** 15–20 minutes, visible map choices, a boss, funny awards, one button to go again.
6. **Readable 2.5D chaos.** Fixed-angle 3D diorama, clear silhouettes, telegraphed attacks, distinct colors + glyphs.

### 3.2 Controls and base kit

**Perspective:** fixed-angle top-down 2.5D diorama. 3D visuals over a flat XZ-plane simulation with circles.

| Input | Desktop | Touch |
| --- | --- | --- |
| Move | WASD / arrow keys | Left virtual stick |
| Aim | Mouse cursor projected onto the ground plane | Right virtual stick |
| Fire | Hold left mouse button | Right stick held (fires continuously in stick direction) |
| Dash / shove | Space | Dash button |
| Interact (revive, ember pickup/deposit) | Hold / press E | Context-sensitive Interact button |

- **No gamepad in v0.1** (post-v0.1). No pointer lock; no mouse capture. The crosshair is always visible in-game; moving the mouse aims from the player's world position through the cursor's ground point.
- Aiming is **purely manual** unless the team owns **Nanny Lantern** (see §3.5). There is no hidden controller aim-assist, no snap-to-target, no auto-fire. On touch, holding the right stick aims and fires in that direction — still manual aim, no target selection.
- On-screen control card shown in the lobby and for the first seconds of the first room; pause is not possible in co-op.

**Base kit (starting values; all live in `balance.ts` and are tuned in playtests):**

| Stat / ability | Starting value |
| --- | --- |
| HP / move speed / body radius / mass | 100 / 5.2 u/s / 0.55 u / 2.0 |
| Lantern beam | Hitscan; range 11 u; beam width 0.35 u; 14 damage; base cooldown 0.30 s; hold to fire; blocked by pillars; no friendly-fire damage to players. Cooldown is stored in fractional seconds and decremented by `DT` (at most one shot per tick), so fire-rate boons are not rounded away. |
| Dash | 4-tick (0.20 s) burst at 14.4 u/s in the movement direction (or last facing if stationary; 2.88 u total); i-frames 5 ticks (0.25 s); 44-tick (2.2 s) cooldown. During the dash, colliding with an enemy triggers a **shove** once per enemy: 10 base damage + knockback impulse. Cannot fire during the dash. |
| Interact / revive | Hold within 2.2 u of a downed ally for 2.5 s while staying within 0.4 u of where the channel started. Releasing Interact, moving beyond 0.4 u, being knocked back, or being downed cancels the channel. The reviver may still aim and fire while channeling. Revived ally returns with 50 HP + 1.5 s invulnerability. |
| Interact priority | When holding Interact: (1) deposit a carried ember at the matching socket, (2) revive a nearby downed ally, (3) pick up an ember if empty-handed. Ember carriers cannot fire but can dash and revive. |
| Downed state | Crawl at 1.2 u/s; still solid and can be nudged; cannot fire or dash; bleed-out 25 s; being downed cancels any revive you were channeling. When bleed-out expires the player becomes **out** for the rest of the room: untargetable and non-solid until the room clears. |
| Room clear | All downed/out players stand back up at their room's spawn point with 35% HP; living players heal 10% max HP. |
| Defeat | Every player is simultaneously downed or out, **or** a Defend room's Hearth reaches 0 HP. Failure ends the run. |
| Damage i-frames | 0.35 s of invulnerability after taking a hit. |

**Collisions and body physics**

- Players, enemies, elites, and bosses are solid circles with mass. Pillars and room bounds are solid. Overlap is resolved on the server with mass-weighted push-out; knockback adds velocity.
- **Player↔player:** solid; running into a friend bumps you apart with a comedic *bonk*, squash, and grumble (no damage). Knockback from enemy attacks, Bean Dinner puffs, and launched enemies moves allies too. There is no friendly-fire damage from lantern beams.
- **Player↔enemy:** enemies cannot walk through players. Light enemies (Gloomlings, Skitters, Spitters) can be nudged by walking into them and launched by dash-shove. A Bulwark is heavy; a moving player is nudged aside, while braced players or pillars can hold it (see Bracing). The boss shoves everyone.
- **Bracing:** a player with no move input and speed under 0.2 u/s for at least 0.2 s (4 ticks) is **braced**: ×2.0 effective mass (base 2.0 → 4.0) while resisting overlap. One braced player (effective mass 4) is slowly nudged by a Bulwark (mass 6); two braced players (effective mass 8) in a gap, especially with geometry behind them, hold a Bulwark. The boss has mass 24 and shoves everyone. Big Boots adds mass; starting to move or being knocked back removes the brace bonus. This is how doors get held without scripts.
- **Dash-shove:** a dash that touches an enemy deals shove damage and an impulse along the dash direction, scaled by remaining dash speed and the target's mass. Launched small enemies become projectiles for up to 1.2 s: they deal 8 damage to enemies they collide with and then lose their launch. Bulwarks/elites/bosses resist most of the impulse (Big Roller can be deflected slightly).
- **Enemy↔enemy:** solid separation; launched enemies collide with others (pinball!). Enemies do not block each other's attacks, but can clog a lane — which is exactly the comedy.
- **Enemy projectiles:** orbs hit the first player body they touch, friend or foe, so a teammate can literally take a bullet for you. Intercepting an orb with your body deals its damage to you, never to the friend behind you.
- **Prediction note:** dynamic actor collisions are resolved on the server; see §4.5–4.6 for how prediction and reconciliation handle them.

### 3.3 Run structure and the lantern map

**One Act = six rooms = one run** (15–20 minutes):

| Layer | Room type | Node count | Notes |
| --- | --- | --- | --- |
| 1 | Attack / Defend / Puzzle | 2–3 | Starting choices; at least one node is Attack. |
| 2 | Attack / Defend / Puzzle | 2–3 | Normal rooms; enemy pools expand. |
| 3 | Attack / Defend / Puzzle | 2–3 | Full depth-3 pools; heavier packs. |
| 4 | Attack / Defend / Puzzle | 2 | Last normal layer before the bosses. |
| 5 | **Elite (boss room)** | exactly 2 | Choose between **The Big Bully** and **The Big Roller**. |
| 6 | **Boss (boss room)** | exactly 1 | **The Long Night**. Victory ends the run. |

- Every complete path through layers 1–4 must contain **at least one Attack, one Defend, and one Puzzle room**, and no more than two rooms of the same type in a row. Layer 1 always contains at least one Attack node (the team may still choose another type).
- A visible map is generated at run start from a server-generated 6-character seed (e.g., `GRP-K7M2QX`), shown in the map header and results. The full route and node types/names are visible from the start; reachable next nodes are highlighted.
- **Node preview:** hovering/tapping a node shows its icon, generated name, and one-line objective description. Room contents beyond type are generated when entered, from `(seed, nodeId)`.
- **Route voting:** each connected player votes for an outgoing node (one vote, changeable until resolution). A vote resolves immediately when every connected player has voted, or as soon as one option holds a strict majority of connected players (`> connected / 2`); otherwise it resolves at the 20 s deadline. The option with the most votes wins; a tie is broken by the current host's recorded vote if it is among the tied options, otherwise by a seeded coin flip. Solo players resolve instantly. All votes show as lantern pips on the nodes.
- **Boon voting:** after a room clear, three shared boon cards are offered; the team uses the same voting and resolution rules (20 s deadline). The boon applies to everyone before the next room.
- **Single-option gates:** when the map has exactly one outgoing node (including the boss gate after the elite), no vote is held: a 3 s countdown starts automatically and the host may skip it.
- **Flow:** `LOBBY → MAP → ROOM (2 s intro + live) → REWARD → MAP → … → RESULTS`. After the boss dies, go straight to Results.
- **Defeat:** all players downed/out at once, or a Defend room's Hearth destroyed → Results (Defeat) immediately. There is no mid-run checkpoint/retry in v0.1.
- **Results:** Victory/Defeat, rooms cleared, run time, kills, revives, downs, final boon list, seed, and silly awards (§3.6). Host can **Play again** (new seed, all connected players, back to layer-1 map) or **Back to lobby**.
- **Disconnects:** reconnect with the same session cookie restores the exact phase (map vote, room control, reward vote). Votes already cast stay counted and can be changed after reconnect before resolution. Enemy counts for a room scale to the number of **connected** players when the room starts; a player reconnecting mid-room joins a room scaled for fewer, which can only help. If nobody is connected for 20 s in any run phase, the run is abandoned and the room returns to the lobby. New players cannot join mid-run in v0.1.

#### Map generation

A layered DAG generator in `@grouperer/game/map`:

1. Choose widths: layers 1–4 have 2 or 3 nodes (layer 4 is always 2); layer 5 has 2 elite nodes; layer 6 has 1 boss node. Assign horizontal positions evenly within each layer.
2. Connect each node in layer `i` to 1–2 nodes in layer `i+1`, preferring nearest/adjacent columns, without crossing edges, so every node has at least one outgoing edge and every node except layer 1 has at least one incoming edge. Both elites connect to the boss.
3. Assign types to layers 1–4 from `{Attack, Defend, Puzzle}` with seeded randomized backtracking so every full path satisfies the room-variety and "no three in a row" rules, and layer 1 contains at least one Attack; use the precomputed width-template fallback only if the solver budget is exhausted. (Exact algorithm: [`docs/generators.md`](./docs/generators.md).)
4. Generate unique room names from themed word banks (e.g., *The Slightly Haunted Pantry*, *Two Lanterns and a Lie*, *The Complaints Department*) and set elite icons to the two elite types.
5. Validate all constraints; retry up to 50 seeds; fall back to a deterministic, constraint-valid template and log a warning. Never soft-lock.

Constraints are unit/property tested in batches of hundreds of seeds. The generator returns `{ seed, layers, nodes, edges }`; each node has `{ id, layer, column, type, name, eliteKind? }`.

### 3.4 Room types

Every room is generated deterministically from `(runSeed, nodeId)` with its own RNG stream. Rooms have a **rectangular playable floor** (visually framed as a floating diorama slab), varying size by depth: roughly 22–28 × 16–22 units. Static interior cover is a set of circular **pillars/rocks** (radius 0.7–1.4 u, up to 8, kept clear of spawn zones and objectives). Decorative props live outside the playable bounds.

**Layout archetypes** (authored building blocks; seeded placement):

| Archetype | Description | Why it matters |
| --- | --- | --- |
| **Open Clearing** | 0–3 small pillars, generous floor. | Aim duels, Spitter dodging. |
| **Pillar Grove** | 5–8 pillars forming lanes and cover. | Line-of-sight breaks, kiting, shove pinball. |
| **Twin Lanes** | Two pillar clusters create a central gap and side routes. | Body-blocking a lane while a friend covers the other. |
| **Ring** | Pillars loosely ring the center (Hearth, obelisk, or brazier). | Defend geometry; protects/obscures objectives. |

The layout generator picks one archetype (weighted by room type), sizes the room, places pillars with spacing and clearance constraints, chooses player spawn points near one edge, and places objective/puzzle elements/spawn portals in free zones. Validation checks: no pillar overlaps, all spawn/objective positions inside the floor and outside pillars, a clear walkable route of at least 3 u width from the player spawn area to every objective/pad/socket, and all placements within camera framing. Retry up to 50 times, then fall back to a guaranteed-valid canonical layout for that room type.

**Enemy roster and threat weights** (starting values; shared by all rooms):

| Enemy | Threat | HP / Speed / Radius / Mass | Behavior |
| --- | --- | --- | --- |
| **Gloomling** | 1 | 30 / 2.9 u/s / 0.55 / 1.0 | Chases nearest standing player; touch attack every 0.9 s for 8 damage. Nudgeable, shovable. |
| **Skitter** | 1 | 18 / 4.8 u/s / 0.42 / 0.6 | Fast rusher. Targets nearest player normally; in Defend rooms targets the Hearth. Touch every 0.8 s for 7 damage. Very shovable. |
| **Spitter** | 2 | 26 / 2.4 u/s / 0.6 / 1.2 | Keeps 7–10 u from its target; 0.6 s telegraph, then fires an orb (speed 7 u/s, 12 damage, 2.4 s cooldown). Orbs can be body-blocked by anyone. |
| **Bulwark** | 4 | 150 / 1.7 u/s / 1.0 / 6.0 | Slow tank. Targets nearest player, or the Hearth in Defend rooms. Telegraphed slam: 0.9 s windup, radius 3.2 u, 20 damage to players / 18 to Hearth. Barely movable. |

- **Targeting and pacing:** pack definitions include a `focus` flag (`players | hearth | mixed`); in Defend rooms, `hearth` packs ignore players and go for the Hearth, while `players` packs harass the team. Outside Defend rooms every enemy targets the nearest standing player (Spitters keep range and fire). Downed/out players are ignored.
- **AI:** per-enemy finite state machines (`spawn_telegraph → spawn → approach → attack/windup → recover/stunned → dead`) plus steering and separation via a spatial hash. No pathfinding grid: steering repels from circular pillars and slides along their edges; the open layouts are validated so objectives are reachable.
- **Caps:** 40 active enemies, 64 active enemy projectiles. Extra scheduled spawns wait. Spawns are telegraphed by ground rings for 1.2 s.
- **Scaling:** normal enemy counts scale by `round(base × (1 + 0.35 × (N − 1)))` for `N` players; normal enemy HP is fixed. Elites and the boss use sub-linear HP scaling `[1.0, 1.4, 1.75, 2.0]` for 1–4 players.

**Depth tables** (solo baseline threat budgets; multiplied by player scaling; threat weights above):

| Depth | Attack room | Defend room | Puzzle harassment |
| --- | --- | --- | --- |
| 1 | 2 waves × 10 threat; pool Gloomling, Skitter | 45 s; 24 threat total; pool Gloomling, Skitter; packs 50% hearth-focused | 6 threat trickle; pool Gloomling, Skitter |
| 2 | 2 waves × 14; pool + Spitter | 50 s; 32 threat; + Spitter | 7 threat; + Spitter |
| 3 | 3 waves × 16; pool + Bulwark | 55 s; 40 threat; + Bulwark | 8 threat; + Bulwark (max 1 active) |
| 4 | 3 waves × 20; all | 60 s; 48 threat; all | 10 threat; all (max 1 Bulwark active) |

#### Attack rooms — "Clear the room"

- Spawn portals around the edges; 2 waves (depth 1–2) or 3 waves (depth 3–4). Each wave's pack is generated from the depth's threat budget and enemy pool, split into 1–3 spawn batches with telegraphs.
- Next wave spawns after the previous wave is cleared and a short 1.5 s beat. The room clears when all waves are dead.
- No special objective: practice aiming, spacing, kiting, and shove combos.

#### Defend rooms — "Hold the line"

- A fragile **Hearth** (campfire brazier/crystal; 180 HP) sits at a generated central or near-center position; floor markings and nearby pillars create 1–2 natural lanes.
- Survive for the timer (45–60 s by depth) while generated packs spawn. Packs flagged `hearth` go for the Hearth; `players` packs chase the team. Skitters target the Hearth.
- Win when the timer reaches 0; remaining enemies crumble into embers. Lose immediately if the Hearth reaches 0 HP or everyone is downed/out.
- Body-blocking shines: players can physically hold gaps, dash-shove enemies off the Hearth, and intercept Spitter orbs aimed at friends. The HUD shows the Hearth HP and timer prominently.

#### Puzzle rooms — "Think, then panic"

- No room timer; light enemy harassment spawns at the depth's trickle rate and stops when the puzzle completes. Remaining enemies poof on completion. The only fail condition is a full party wipe.
- Two procedural co-op archetypes:

**1. Rune Relay**

- 4 glyph pads (5 pads for 3–4 players) are placed apart from each other and from pillars; glyphs are unique and drawn from a six-glyph set (Moon, Leaf, Eye, Key, Star, Spoon), each with a unique shape + color.
- A central **Obelisk** shows a sequence of **3 glyphs** (1–2 players) or **4 glyphs** (3–4 players), always visible on the Obelisk and repeated in the HUD as icon chips (no memory test).
- A player standing on a pad for 0.6 s activates it. Correct next glyph → that rune stays lit and progress advances; wrong glyph → progress resets with a harmless soot puff and a comedic "wrong" chime, and the sequence restarts.
- Reaching the end lights the room → clear. Players can split up and call out who takes which glyph; enemies bump, chase, and body-block.

**2. Ember Delivery**

- 2 embers (3 for 3–4 players) sit on a central brazier; the same number of matching sockets (color + glyph) are placed around the room, at least 6 u from the brazier and from each other.
- Hold Interact near an ember to carry it. A carrier moves at 85% speed and cannot fire (but can dash). Taking any damage drops the ember; it rolls up to 2.5 u in the hit direction, cannot leave the room, and cannot be picked up for 0.6 s.
- Holding Interact at the matching socket deposits it. A wrong socket emits a "nope" bonk and keeps the ember in hand.
- Deliver all embers to clear. Teammates escort carriers, body-block chasers, and chase down dropped embers that roll under a Bulwark. Slapstick, coordination, and shared panic.

Harassment spawns use a deterministic schedule (e.g., every 5 s, capped at 6 active), with the sequence/socket layout, pad positions, and packs all seeded. Solo and co-op use the same rules with player-count parameters.

#### Elite rooms (layer 5) — the mini-boss rooms

The two elite nodes always offer these two encounters (names/arena seeded; HP scales ×`[1.0, 1.4, 1.75, 2.0]`):

| Elite | HP (base) | Behavior |
| --- | --- | --- |
| **The Big Bully** | 520 | A towering Bulwark. Waddles toward the nearest player, then **telegraphs a line charge** (0.9 s) and rushes 15 u/s in a straight line. Hitting a player deals 22 damage and knocks them back; hitting a wall or pillar stuns it for 1.2 s and makes it take +50% damage (the "bonk window"). Also has a short-range slam if players hug it. No adds. |
| **The Big Roller** | 460 | A giant stone mimic that rolls at 6.5 u/s, bouncing off room bounds and pillars. Every ~7 s it stops for 1 s and fires an 8-orb ring. It is not launchable, but dash-shoving it slows it briefly and deflects its roll; body-blocking it is not advisable. |

Clearing an elite room grants a boon offer with at least one non-common (rare or cursed) boon if eligible, then opens the map to the boss node.

#### Final boss (layer 6) — The Long Night

- Base HP 1,600 ×`[1.0, 1.4, 1.75, 2.0]`; slow walker (1.4 u/s) with a huge silhouette and cold glowing crown.
- **Phase 1 (100–66%):** telegraphed stomp at the nearest player (1.0 s windup, radius 3.8 u, 24 damage and knockback), plus a 6-orb aimed volley every ~5 s.
- **Phase 2 (66–33%):** summons 4 adds (2 Gloomlings + 2 Skitters) at each threshold, stomps a little faster, and adds a slow shockwave ring players must dash through or walk around.
- **Phase 3 (<33%):** enraged: faster telegraphs, 8-orb volleys, and a final add wave at 15%. Killing it ends the run in victory; remaining adds dissolve. One final boss in v0.1; a second boss is post-v0.1.

### 3.5 Shared team boons

- Boons are **team-wide** and persist for the run. After each cleared normal or elite room, the run enters REWARD: three eligible boons are offered; the team votes; the chosen boon applies to every player before the next room. The boss room gives no reward (the run ends).
- Boons are data-driven definitions (`id`, `name`, `flavor`, `rarity`, `maxTier`, effect fields). The game derives one `TeamModifiers` object from all owned boon tiers; every combat/movement/pickup calculation reads from it. There are **14 boons** (10 Common, 3 Rare, 1 Cursed). Offers are seeded, exclude max-tier boons, never duplicate within an offer, and include at least one non-common (rare or cursed) on elite rewards if any is eligible.
- **Base lantern beams never hurt teammates.** The only friendly fire is the cursed boon **Sibling Rivalry** (+30% team beam damage; beams also hit standing allies for 50% of final damage, clamped to leave at least 1 HP).
- **Nanny Lantern is the only aim assistance in the game.** No base-kit aim assist, no controller magnetism, no hidden snap.

| Boon | Rarity | Max tier | Effect per tier |
| --- | --- | --- | --- |
| **Nanny Lantern** | Rare | 2 | Tier I: beams bend up to 35° toward the nearest enemy within 4.0 u of the aim ray and within beam range. Tier II: **full auto-aim** — while holding fire, beams target the nearest enemy in range regardless of aim direction. Never fires without input. |
| **Sharp Wick** | Common | 3 | +15% beam damage. |
| **Hot Hands** | Common | 3 | +12% fire rate (cooldown = 0.30 s / (1 + 0.12 × tier)). |
| **Long Reach** | Common | 2 | +15% beam range and +10% beam width. |
| **Twin Wick** | Rare | 2 | +1 beam per shot in a 10° spread (2 beams at I, 3 at II), fanned around the final center aim. |
| **Skewer** | Common | 2 | Beams pierce +1 enemy. |
| **Hearty Stew** | Common | 3 | +20 max HP; picking it also heals 20 HP. |
| **Second Helpings** | Common | 2 | Room-clear healing +12% max HP (stacks with the base 10%). |
| **Big Boots** | Common | 2 | +10% move speed and +30% collision mass (you push harder and are harder to shove). |
| **Shoulder Pads** | Common | 2 | Dash-shove force +35% and shove damage +50%. |
| **Doorstop** | Common | 2 | After standing still for 0.4 s, take 20% less damage (body-block build). |
| **Helping Hands** | Common | 2 | Revive time −25% and revived ally starts with +10% max HP. |
| **Bean Dinner** | Rare | 1 | +20% beam damage; dashing releases a 2.5 u knockback puff that shoves enemies **and allies** (no damage to allies). |
| **Sibling Rivalry** *(cursed)* | Cursed | 1 | +30% beam damage; lantern beams also damage standing allies for 50% of final damage (round half up, min 1), but can never reduce an ally below 1 HP. Allies don't block beams or consume pierce; i-frames and Doorstop apply; ally damage can drop carried embers. No knockback. |

- Boon effects compose additively where sensible; caps are enforced; descriptions in UI are generated from data so numbers never drift from implementation. `Nanny Lantern` tier II is the real auto-aim powerup: it selects the nearest enemy in range while fire is held, but never fires on its own. It rotates the **center aim** (Twin Wick fans around that center).
- Cadence rules: fire cooldown lives in fractional seconds and is decremented by `DT`; shots can alternate between 5- and 6-tick intervals with Hot Hands, with at most one shot per tick. `Doorstop` requires 8 consecutive ticks of no move input and speed under 0.2 u/s. Offer weights are Common 3 / Rare 1 / Cursed 1, deterministic per seed; an elite offer forces at least one non-common (rare or cursed) when one is eligible. The normative numeric table and formulas are locked in [`docs/system-contracts.md`](./docs/system-contracts.md) (C4) and will live in `balance.ts`; boon golden tests lock them before implementation.
- Cancelled/removed idea for v0.1: shops, currency, personal item slots, rerolls, permanent meta-progression. These are the first post-v0.1 expansion if the base run is fun.

### 3.6 Body blocking, comedy, and awards

**Designed comedy beats (all functional, not cutscenes):**

- **The Doorstop:** in a Twin Lanes Defend room, two players lock shoulders in the central gap while enemies pile up and squash against them. Dash-shove clears the pile.
- **The Pinball:** a player launches a Skitter into a Bulwark, which knocks a Spitter's orb out of the air (or, more likely, into a friend).
- **The Drop:** an Ember Delivery carrier gets bonked, the ember rolls behind a pillar, and two players scramble after it while a third kites the room.
- **The Bean Incident:** Bean Dinner's dash puff shoves a friend out of a slam ring — heroism and betrayal in one button.
- **The Long Night's last 10%:** one player kites the boss, one revives, one aims, one body-blocks an orb volley. Everyone is doing a different job.

**Feedback requirements for every physical interaction** (cheap, procedural, high-value): bounce/squash animation, thump/bonk sound, a little floating "bonk!" glyph for player-player bumps, enemies spin when launched, squash-on-land, hit flashes, camera nudge (reduced-motion aware). Body collisions must never be silent or visually ambiguous.

**Silly end-of-run awards** (computed from per-player run stats in the server sim; shown on Results with an icon and a one-line quip):

| Award | Stat tracked |
| --- | --- |
| **Doorstop of the Year** | Most damage absorbed while stationary (Doorstop-style body-blocking). |
| **Pinball Wizard** | Most enemies damaged by enemies you launched. |
| **Best Supporting Actor** | Most revives completed. |
| **Wall Inspector** | Most dashes that ended against a wall or pillar. |
| **Trip Hazard** | Most friendly bumps initiated (collisions with teammates at speed). |

Awards are for banter only; no mechanical reward and no effect on victory. Team stats (kills, time, seed, boons) are always shown first.

### 3.7 Worked run example

- **Map:** seed `GRP-K7M2QX`, layer 1 options: *The Slightly Haunted Pantry* (Defend) or *Two Lanterns and a Lie* (Attack). The team votes Defend 3–1.
- **Room 1 (Defend, depth 1, Pillar Grove):** hold a 180 HP Hearth for 45 s. Two players body-block the south gap while the other two kite Gloomlings away from the Hearth. Hearth ends at 122 HP. Clear → boon vote: **Shoulder Pads** beats Hearty Stew.
- **Room 2 (Puzzle, depth 2, Rune Relay):** the Obelisk shows Star → Eye → Leaf → Moon. The players split up across the pads; a Skitter bumps the Eye-runner off the pad just before 0.6 s, so they reset once before finishing. Clear → **Twin Wick**.
- **Room 3 (Attack, depth 3, Open Clearing):** the team learns to prioritize Spitters, body-block orbs, and dodge or interrupt Bulwark slams. Clear → **Nanny Lantern**.
- **Room 4 (Attack, depth 4, Twin Lanes):** the hardest normal wave, with Bulwarks and Spitters. A downed player is revived behind a pillar while a friend body-blocks orbs. Clear → **Bean Dinner**.
- **Elite (The Big Bully):** the team baits a charge into a pillar, gets the stun window, and burns it down. Reward vote: **Shoulder Pads II**, passing on a rare boon.
- **Boss (The Long Night):** phases, adds, orbs, and one accidental Bean Dinner shove of a teammate into a stomp. The boss dies at 8% party HP. Results: Victory, 16:42, five revives, awards *Doorstop of the Year* and *Pinball Wizard*, seed replayable — "one more run".

### 3.8 Edge cases and defaults

- **Solo:** all vote timers resolve immediately; counts scale to solo baselines; downed with no ally = wipe. Every puzzle is solo-completable.
- **Disconnected player:** avatar stays, takes no input, can be hit/pushed/downed; reconnect with the same session restores input. Votes already cast stay counted; uncast votes are ignored at deadline. If all players disconnect for 20 s, the run is abandoned to lobby.
- **Host leaves:** host moves immediately to the earliest-joined connected player. Hosts have no in-room simulation privileges; only start/kick/rematch/lobby controls and vote tiebreaks. Tiebreak authority is automatic (uses the current host's recorded vote; no button needed).
- **Vote stalls:** 20 s deadline always resolves; ties resolved as above. Solo resolves immediately.
- **Wrong-turn / stale inputs:** frames carry `seq`; actions use phase guards; no commands accepted while a vote overlay is open except votes/chat-free UI. 
- **Background tab:** server keeps simulating; the player idles and can be downed. On return the client snaps to the latest frame and shows a brief "you were away" cue.
- **Late join:** rejected during any active run phase with `RUN_IN_PROGRESS`; allowed once back in lobby. Reconnecting existing sessions is always allowed.
- **Server restart:** active runs are lost (in-memory limitation); users return to landing and can rejoin a fresh room. Documented.

### 3.9 Post-v0.1 backlog (not now)

A second Act/biome and a second final boss; Brotato-style shop/peddler with currency and rerolls; personal trinkets and character classes with asymmetric kits; more boons (tier IV, curses, team combos); more puzzle archetypes (pressure-plate hold, light-beam mirrors, crate pushing) and room quirks/modifiers; more elites and normal enemies; daily seeded runs and leaderboards; gamepad support; drop-in mid-run and AI companions; emotes/pings; synthesized music; cosmetic customization; persistent stats/achievements; larger lobbies and spectator mode.

---

## 4. Technical architecture

### 4.1 Stack

Versions are pinned to current stable releases at bootstrap (Node 26 LTS as of December 2026), not guessed here.

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript, strict, Node 26 LTS | One language end-to-end; shared deterministic code; strong tooling for agents. |
| Workspace | pnpm workspaces | Strict dependency boundaries; fast installs; clean monorepo. |
| Web UI + 3D | React 19, Vite, React Router, Tailwind CSS v4, Three.js, React Three Fiber 9, Drei (minimal), Socket.IO client | Best React 3D integration, largest ecosystem, smaller than a full engine, no hidden editor state. |
| Map / rewards UI | React DOM + SVG/CSS | Crisp, accessible branching map and boon-card screens without loading 3D; lazy-load the R3F game chunk only for rooms. |
| Realtime | Socket.IO 4, **WebSocket transport only** | Rooms, acks, reconnects, typed events; avoids polling overhead at 20 Hz. |
| Server | Fastify 5 + Pino + Socket.IO | One HTTP server for static assets, session endpoint, health, WebSockets; structured logs. |
| Validation | Zod 4 | One source for commands, inputs, frames, votes, events, and error codes. |
| Shared sim | `@grouperer/sim` — pure movement, aim/dash, static collision | Same step for client prediction and server authority; zero runtime deps. |
| Authoritative game | `@grouperer/game` — world, map gen, room gen, AI, physics, hitscan, boons, run flow, frames | Server-only; headless-testable; web never imports it. |
| Tests | Vitest, fast-check, React Testing Library, Playwright + axe, headless bots | Determinism, invariants, generators, components, E2E, load. |
| Lint / format | Biome | Fast, minimal config. |
| Git | Conventional Commits + commitlint | Clean, machine-readable history. |
| CI/CD | GitHub Actions, Docker | Frozen lockfile, cached pnpm store, container build, budgets. |
| Persistence | In-memory room/session store only | No database in v0.1; documented limitation with a seam for later. |

Deliberately avoided in v0.1: physics engines (Rapier/Cannon/Havok), Babylon/PlayCanvas/Unity/Godot, state libraries, component kits, databases, Redis, WebRTC/WebTransport, asset pipelines, analytics, external fonts, third-party scripts. Every dependency must justify its bundle size, maintenance, and attack surface.

### 4.2 Why 2.5D instead of full 3D

A third-person/first-person 3D co-op roguelike is 3–5× the work: free cameras, 3D collision, vertical aiming, hitboxes, animation blending, navmesh, and far harder prediction. The 2.5D diorama keeps 3D presentation while reducing the simulation to flat circles and hitscan rays:

- No physics engine/navmesh; circle collisions are deterministic and unit-testable.
- Hitscan beams with lag compensation replace projectile aim prediction; enemy projectiles are a handful of circles.
- Procedural low-poly art fits the flat-plane simulation and avoids a content pipeline.
- The React 3D layer stays purely presentational, which keeps agents and humans from mixing rules with rendering.

### 4.3 System diagram

```text
┌──────────────────────────── Browser: React UI + R3F Canvas ─────────────────────────────┐
│ Landing · Lobby · Map (SVG) · Reward cards · HUD · Results                                │
│ Room canvas (lazy): Three.js diorama, pools, VFX                                         │
│ Mutable net/render store read in useFrame · input sampler 20 Hz · aim projection          │
│ Own prediction (sim) + reconciliation · remote interpolation (tick−2) · cosmetic shots    │
└───────────────────────────────────────┬──────────────────────────────────────────────────┘
                             HTTPS + WSS, same origin (Vite proxy in dev)
┌───────────────────────────────────────▼──────────────────────────────────────────────────┐
│ Fastify: static SPA, POST /api/session, GET /healthz, security headers, Socket.IO gateway │
│                                                                                          │
│  Session/RoomService: lobby → map ⇄ room → reward ⇄ map → results                        │
│  votes, deadlines, host rules, reconnect, expiry                                          │
│         │                                                                                 │
│         ▼  while a room is live                                                           │
│  RoomRunner: fixed 20 Hz loop → input queues → game.stepRoom (authoritative)              │
│  per-player frames (ack, volatile) + batched FX events (reliable)                         │
│         │                                                                                 │
│         ├─ @grouperer/game (server-only): map/room gen · AI · physics · hitscan · boons   │
│         ├─ @grouperer/sim (shared pure): movement · aim · dash · static collision         │
│         └─ @grouperer/protocol (shared): Zod schemas · frame/event codecs · error codes   │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.4 Monorepo layout

```text
Grouperer/
├─ AGENTS.md                    # concise agent map, invariants, commands (target ≤160 lines)
├─ README.md                    # pitch, quickstart, screenshots, scripts, docs links
├─ PLAN.md                      # this plan
├─ CONTRIBUTING.md
├─ package.json / pnpm-workspace.yaml
├─ tsconfig.base.json / biome.json / commitlint config / .nvmrc / .gitignore
├─ apps/
│  ├─ server/
│  │  ├─ src/
│  │  │  ├─ http/               # session endpoint, health, static, headers
│  │  │  ├─ realtime/           # socket auth, command router, frame/event emitters
│  │  │  ├─ rooms/              # RoomService, RoomRunner, sessions, loop scheduler, votes
│  │  │  └─ config/             # env schema and limits
│  │  └─ test/                  # integration, netcode, security tests
│  └─ web/
│     ├─ src/
│     │  ├─ app/                # router, providers, error boundary
│     │  ├─ screens/            # Landing, Lobby, Map, Room, Reward, Results, connection states
│     │  ├─ game/               # R3F scene, pools, aim projection, input sampler, net store,
│     │  │                      # prediction/reconciliation, interpolation, VFX, audio synth
│     │  ├─ components/         # HUD, map SVG, boon cards, vote widgets, UI primitives
│     │  ├─ lib/                # socket client, session bootstrap, copy
│     │  └─ styles/             # design tokens
│     └─ test/
├─ packages/
│  ├─ protocol/                 # Zod schemas, frame/event codecs, error codes
│  ├─ sim/                      # pure player step, constants, static collision helpers
│  └─ game/                     # server-only: balance, mapgen, roomgen, entities, ai,
│                               # physics, hitscan, boons, room scripts, run flow, frames, bots
├─ docs/
│  ├─ game-design.md            # rules, tuning, room/enemy/boon tables, playtest log
│  ├─ generators.md             # map/room/encounter generation, constraints, seeds
│  ├─ architecture.md           # diagrams, tick/netcode, protocol, phases, prediction
│  ├─ security.md               # threat model, controls, SEC test mapping
│  ├─ testing.md                # tests, bots, lag simulation, E2E profile, coverage
│  ├─ deployment.md             # env, Docker, hosts, rollback, limits
│  ├─ recipes.md                # add enemy/boon/puzzle/generator archetype/screen/test
│  └─ adr/0001…0006-*.md
├─ .github/workflows/ci.yml
├─ Dockerfile / .dockerignore
└─ .env.example
```

**Dependency direction (enforced in CI):**

```text
protocol ──► sim ──► game ──► server
    └────────► web (protocol + sim only; NEVER game or server)
```

- `sim` and `game` depend on **no** Fastify, Socket.IO, React, or DOM APIs. They run in a plain Node script or test.
- `web` never imports `game`: map/room generators, AI, balance tables, boons, elite/boss rules, and seeds stay server-side. 
- Authored content (enemy definitions, boon definitions, name/glyph banks, layout archetypes) lives in `game/src/content` as data modules, server-only.

### 4.5 Simulation model

**Tick & cadence:** `TICK_HZ = 20`, `DT = 0.05 s`, input cadence 20 Hz, frame cadence 20 Hz. All gameplay timers (cooldowns, windups, spawns, bleed-out, revive, room timers, dash, projectiles) advance in ticks. RoomRunner exists only while a room is live; map/reward/lobby phases are event-driven with server deadlines.

**Run and room state (server-only):** `runSeed`, `RunState` (phase, map, currentNodeId, boons, team stats, per-player persistent stats), `RoomState` (room seed, layout bounds/pillars, room type, objective state, players, enemies, projectiles, telegraphs, sim tick, RNG, event queue). `RoomState` is derived from `RunState` + node id at room entry.

**Shared `sim` step (client + server):**
- `stepPlayer(state, input, world, modifiers)` handles input normalization, aim/facing, dash start/cooldown/i-frames, movement, and static collision (bounds + circular pillars). It is deterministic, pure, and allocation-light.
- Client prediction includes own movement/dash/static collision; the server runs the same step, then resolves actor-actor collisions and impulses (see below).
- Actor collisions are **not** in the client's predicted step in v0.1. If body-blocking against a stationary actor feels laggy in the playtest, the approved tuning path is to pass nearby actor circles from the latest snapshot into client prediction/replay as an approximation (still server-authoritative); do not add this unless measurement calls for it.

**Server tick order (`game.stepRoom`):**
1. Apply at most one queued input per player (or idle): shared `stepPlayer`, aim/facing, dash state; update player timers.
2. Resolve solid-body collisions involving actors (players, enemies, elites, boss): iterative mass-weighted overlap push-out plus impulse exchange; apply dash-shove triggers (once per enemy per dash); keep actors inside bounds and out of pillars.
3. Advance revive channels, bleed-out, out/return state, and puzzle interactions (pickup/deposit, rune activation, ember carry/drop/roll).
4. Room script tick: wave/intermission timer, spawn telegraphs/spawns, Hearth damage checks, puzzle spawn schedule, elite/boss phase thresholds and checks, win/lose evaluation.
5. Enemy AI: target selection, FSM transitions, steering + separation (spatial hash) + pillar avoidance, attack windups/resolution, projectile firing; simulate existing enemy projectiles and collisions (pillars/bounds/players).
6. Player lantern fire per player (cooldown, beams, Nanny Lantern aim assist, hitscan with rewind, damage, deaths, shove/pinball damage); apply death/out transitions, boons (damage/heal on room clear later), team/player stats, and emit ordered events.
7. Clamp, clean up, increment tick; return `{ state, events }`.

**Hitscan and lag compensation (server, in detail):**
- Every tick, record enemy positions/hit radii (id, x, z, radius, alive) into a ring buffer of the last **8 ticks** (400 ms of history; rewind allowed up to **5 ticks = 250 ms**).
- An `InputFrame` carries `viewTick` = the server tick the shooter was rendering when they fired. On receipt, the server clamps it to `[currentTick − 5, currentTick]`; values outside are pulled to the bound (never rejected for high latency alone unless absurd/abusive patterns appear).
- When a fire input is consumed, for each beam (Twin Wick spread; Nanny Lantern adjusts the center aim first):
  1. Validate cooldown (server tick), range 11 u × range multiplier, and beam width × multiplier.
  2. Test the ray against static pillars and room bounds (blocked beams stop at the obstacle).
  3. Query the visible enemy set at `clampedViewTick` from history; for each eligible enemy, ray–circle test in order of hit distance (pierce count from boons); resolve damage on the live target entity only.
  4. Emit beam events (origin, end point, hit ids, blocked-by) and damage/death events.
- The client's own tracer/muzzle flash/cooldown pips are **cosmetic predictions**; the authoritative beam endpoint and hit markers come from server events/frames. A modified client cannot assert hits, target ids, or damage.
- Nanny Lantern (only when owned): **tier I** bends the aim direction toward the nearest enemy (at rewound positions) whose center is within 4.0 u perpendicular distance of the original ray and within beam range, by at most 35°. **Tier II** ignores the aim direction and selects the nearest enemy in range (ties: lowest entity id) as the beam target. Neither tier fires without `fire` input. Applied server-side before spread.

**Procedural generation (pure, seeded, in `game`):**

- **Seed derivation:** `runSeed` is a server-generated 6-character code from a 31-character alphabet (≈887 million values, CSPRNG). Independent RNG streams for the map, each node's room, puzzle, packs, names, and boon offers derive via a small hash (e.g., `hash(runSeed, nodeId, streamName)`), so content for a node is stable regardless of when it is generated or how many reconnects occur.
- **Map generator:** layered DAG (§3.3) with validate-and-reroll; returns immutable map data. Batch tested over hundreds of seeds; fallback template always valid.
- **Room generator:** for each node, generate `{ layout, objective, packs, puzzle, modifiers? }`:
  - Layout generator: archetype selection, dimensions, pillar placement, player spawns, portal positions, free zones; validate clearance/reachability; reroll up to 50, then canonical fallback layout.
  - Encounter generator: choose depth pool, spend threat budget into packs/waves with caps; deterministic and checkable (budget within tolerance, allowed enemy types only, counts scaled to active player count at room entry).
  - Puzzle generator: Rune Relay picks glyph subset/order, pad count, positions; Ember Delivery picks ember/socket count, sockets, positions; ensures distances/clearance; validates.
  - Names: generated from word banks with uniqueness per map; cosmetic only.
- **Boon offers:** deterministic from `(runSeed, picksSoFar, roomId, stream)`; weighted by rarity; elite offers guarantee a rare if eligible; exclude max-tier.
- **No generation after a room has started affecting its current content** (except runtime RNG for minor AI variation); a reconnect must reconstruct identical pending room data from `(runSeed, nodeId)`.
- All constraint failures are logged as counter metrics in tests (and dev logs) with seed + node so regressions are diagnosable.

**Boons and modifiers:** `computeTeamModifiers(boons)` produces a frozen `TeamModifiers` (flat numeric fields/caps). Every use site reads from it; no scattered `if (boon === ...)` checks in physics/AI. `Nanny Lantern`, Twin Wick spread, pierce, damage/rate/range, HP, heal, shove, mass, revive, stationary armor, and Bean Dinner puff are all explicit fields. Boon definitions and test cases live in `game/src/content/boons.ts`.

**Scoring/stats:** per-player and team stats for kills, damage, revives, downs, shove launches, pinball hits, friendly bumps, wall bonks, stationary-blocked damage; awards computed at Results. Stats are server-owned and included in results snapshots.

### 4.6 Netcode and client-side feel

**InputFrame (client → server, 20 Hz):**

```ts
type InputFrame = {
  seq: number;       // strictly increasing per player, never reused
  moveX: number;     // clamped [-1, 1]
  moveY: number;     // clamped [-1, 1]
  aimX: number;      // aim direction; finite, normalized server-side (zero keeps facing)
  aimY: number;
  fire: boolean;     // held; server rate-limits by cooldown
  dash: boolean;     // pressed this input tick (edge)
  interact: boolean; // held (revive, carry/deposit)
  viewTick: number;  // server tick the client was rendering; clamped for rewind
};
```

- The client samples held inputs on a fixed 20 Hz accumulator (independent of render FPS), predicts locally, stores pending frames, and sends them. Aim is computed by projecting the mouse cursor (or right stick direction) onto the ground plane at the current camera; keyboard-only aiming is not supported in v0.1 (mouse required on desktop).
- Server queue: cap **4 frames**; consumes **at most one per tick**. Reject/drop frames with `seq ≤ lastApplied` or `seq > lastReceived + 8` (replay/banking). Inputs exceeding the token bucket are dropped and counted; persistent abuse closes the socket. Empty queue = idle tick.
- `aimX/aimY` are normalized; zero vector keeps facing. `fire` held triggers whenever cooldown is ready. `dash` edge triggers only if cooldown ready. `viewTick` is clamped server-side; it never controls any value other than the lag-compensation lookup.

**Frames (server → client, 20 Hz, volatile):**
- One compact frame per player per tick via `socket.volatile.emit("game:frame", frame)`. Contains `tick`, `ack` (last input seq applied for recipient), room type/objective/timer, your player id, all players (position, facing/aim, HP, status, dash/invuln, revive info, body radius/mass modifiers as needed), enemies/elites/boss (id, type, position, facing, HP, FSM state, telegraph kind/remaining), projectiles (id, type, position, velocity), puzzle state (Rune Relay: sequence + active index + pad states; Ember Delivery: ember locations/carriers/sockets), and any Hearth/timer state.
- Compact arrays/rounded numbers (positions 0.01, angles 0.001). **Budget ≤6 KB** worst case (4 players + 40 enemies + 64 projectiles); transport cap 8 KB. Default is compact JSON for inspectability; `encodeFrame`/`decodeFrame` in `protocol` are the seam to switch to a binary `DataView` codec if profiling requires it.
- Frames are complete snapshots (not deltas), so one lost/volatile-dropped frame is healed by the next. Each frame is a per-player envelope even though v0.1 has no hidden competitive state; future hidden mechanics can be filtered in one place.

**Events (server → client, reliable):**
- `game:events` batches ordered facts per tick with tick + index: beam fired/hit/miss/blocked, damage numbers, kills/deaths, orb spawn/impact, dash, shove launch, bonk (player bump / wall bonk), spawn rings, slam windup/impact, puzzle step/wrong/deposit/drop, room clear, phase changes. Events carry no authority; they drive VFX/audio/hit markers and can be lost without corrupting state.
- `room:snapshot` is the low-frequency per-player view for lobby, map, reward cards, votes, results, host/connection changes, and deadlines.

**Client prediction, reconciliation, and interpolation:**
- **Own player:** pending input frames (sent, not acked). On each frame: reset predicted state to authoritative self-state, drop `seq ≤ ack`, replay remaining pending inputs through `sim.stepPlayer` (static geometry + boons/move modifiers). This is exact for movement/dash in open floor; when the server has pushed the player due to actor collision, reconciliation corrects (smooth small corrections <0.75 u with a decaying render offset; snap large ones).
- **Cosmetic firing:** local muzzle flash, crosshair kick, and a provisional tracer/cooldown display are shown immediately; the authoritative beam, hit marker, damage, and kills come from events/frames. Shots use the client's `viewTick` so the server validates against the world the shooter saw.
- **Remote players, enemies, projectiles, boss, telegraphs:** render at `latestTick − 2` ticks (100 ms) interpolated between buffered frames; if starved, hold last pose (≤150 ms extrapolation optional). Dynamic actor collisions are visible from authoritative positions; local corrections smooth the rest.
- **Backgrounding:** input sampling pauses when the tab is hidden; the server simulates on. On return, prediction resets from the latest frame.
- **Clock:** no wall-clock sync needed; render time derives from frame ticks. Vote/reward deadlines come as server timestamps + `serverNow`.

**Why WebSockets + JSON + 20 Hz + prediction is enough:** inputs are tiny; frames are 2–4 KB typical; hits are validated with rewinds so aim feels fair at 100–150 ms RTT; interpolation hides remote jitter. WebRTC/WebTransport and binary codecs are explicitly deferred until measurements show they are the bottleneck.

### 4.7 Server, sessions, rooms, lifecycle

**Anonymous sessions:**
- `POST /api/session` issues/refreshes an opaque 256-bit random token in an `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookie; only its hash is stored in memory. No passwords/emails/third-party auth.
- No tokens in URLs/logs. One active socket per session; a second tab replaces the first (old tab gets "opened in another tab"). Actions are keyed to player id, never socket id.
- Sessions expire after 24 hours; rooms expire after 2 hours idle; cleanup sweeps periodically.

**Room lifecycle:**
- 6-char room codes from an unambiguous 31-char alphabet via CSPRNG, collision-checked; capacity 4. Lobby: create/join/kick (host)/start (host, 1–4 connected); disconnect grace 60 s; host migrates immediately; starting prunes offline players.
- On start: generate `runSeed`, map, reset stats/boons, enter MAP. No new players join once a run has started (reconnecting sessions allowed); offline lobby players dropped.
- MAP: validate vote command (outgoing node, phase, one vote/player; changeable until resolution). Resolve immediately when all connected players have voted or one option holds a strict majority of connected players; otherwise resolve at the 20 s deadline. Ties use the current host's recorded vote if it is among the tied options, then a seeded coin flip; hostless rooms still resolve by deadline/coin flip. Solo resolves on the first vote. If there is exactly one outgoing node, no vote is held: a 3 s countdown starts and the host may skip it.
- ROOM: RoomRunner starts from `(runSeed, nodeId, players, boons)`; enemy counts scale to the number of connected players at this moment. All rostered players spawn at generated spawn points for a 2 s title card (inputs ignored), then fight. On room clear: compute room-clear heals/revives, stop runner, emit results summary → REWARD (or RESULTS for boss). On defeat: stop runner → RESULTS.
- REWARD: offer 3 boons generated server-side; vote as for MAP; apply the chosen boon (heal/max HP immediately) → MAP for the next layer. After layer 4 the map has two elite nodes; after the elite reward it has one boss node (single-option countdown).
- RESULTS: host Play again (new seed, connected players, 1–4, reset run) or Back to lobby. Rematch requires 1–4 connected players.
- Reconnect: the session cookie reattaches the socket to the player; the server sends the current `room:snapshot` (map/reward/results/lobby) or, during a live room, the latest `game:frame` + `room:snapshot` with that player's input queue reset. Votes already cast stay counted and are changeable after reconnect before resolution. If all players disconnect during a live room, keep simulating for 20 s, then abandon to lobby. If all disconnect during map/reward/results, use the same 20 s grace, then dissolve the active run back to lobby (offline players dropped).
- Host migration: earliest-joined connected player. No host action is required to advance votes or single-option countdowns. Host-only actions in v0.1: start (lobby), kick (lobby), skip single-option countdown, **abandon run** (map/room/reward), rematch, back-to-lobby. There is no host override of vote results.
- Abandon run (user decision): `run:abandon` from the in-room menu after a client confirmation immediately stops the runner, discards the run without results/awards, removes offline players, and keeps everyone connected in the lobby. Non-hosts can't issue it; `room:leave` is only allowed in lobby and results (non-hosts who must leave mid-run simply disconnect; the host may abandon).

**RoomRunner (fixed-step loop):**
- One runner per live room with an injected scheduler (tests use a manual scheduler). A 25 ms interval adds clamped elapsed time (≤250 ms) to an accumulator; `floor(acc / 50 ms)` whole ticks run per wake, capped at **5 catch-up ticks**.
- Each tick consumes input, calls `game.stepRoom`, drains events, emits frames/events. The runner stops on room clear/defeat, abort, or server shutdown. No simulation runs in lobby/map/reward/results.
- Synchronous bounded tick (4 players, 40 enemies, 64 projectiles, ≤128 events) → no interleaving. Exceptions are logged with room/tick context; the run ends gracefully (defeat + results) rather than crashing the server.
- All room timers are tick-based; map/reward vote deadlines and disconnect grace use server wall-clock deadlines handled by RoomService (no gameplay rules depend on wall-clock beyond these lifecycle gates).

**Limits (initial defaults, configurable):**

| Limit | Value |
| --- | --- |
| Players per room | 4 |
| Active simulation rooms per instance | 100 (CPU safety cap; env-tunable) |
| Transport max message size | 8 KB |
| Input frames | 20/s nominal; token bucket ~35/s burst 40; queue 4; seq lead ≤8 |
| Commands / votes | 10/min per session; one vote per player per vote phase (changes allowed) |
| Join/create/session per IP | 20/min join+create; 30/min session creation |
| Enemies / enemy projectiles / events per tick | 40 / 64 / ≤128 |
| Frame budget | ≤6 KB worst case (asserted in tests) |
| Timer interval / accumulator / catch-up | 25 ms cadence; 250 ms max accumulator; 5 ticks per wake |
| Vote deadline / single-option countdown | 20 s / 3 s |
| All-players-disconnected grace | 20 s, then abandon run to lobby |
| Run hard cap / idle live-room cap | 45 min (ends run as Defeat, "out of time") / 5 min with zero player inputs (abandon to lobby) |

**Capacity target:** at least **20 concurrent 4-player rooms (80 players)** at steady 20 Hz on a small single instance (≈1 vCPU), verified by a headless load bot; 100-room cap is a ceiling, not a promise. Single process in v0.1; future sharding behind the RoomRunner boundary.

### 4.8 Client architecture and rendering

**UI shell vs 3D room**
- React owns Landing, Lobby, Map (SVG/DOM), Reward cards, Results, HUD updates, overlays, and accessible controls. The map is an illustrated parchment-style SVG with lantern paths, node icons, names, vote pips, and a "Enter" action; it loads with zero Three.js code.
- The R3F `<Canvas>` mounts only during a live room in a lazy-loaded chunk. A plain TypeScript **net store** outside React owns the socket, frame ring buffer, pending inputs, predicted self, event/FX queue, and interpolation clock. `useFrame` reads it via refs and mutates Three.js objects. **No React `setState` in `useFrame`.**
- HUD values (HP, Hearth HP, timers, objective, team status, dash cooldown) are pushed to React at **5–10 Hz** only when values change; transient feedback (hit markers, beam flashes, damage numbers) is rendered in-canvas via pools/DOM refs without React re-renders.

**Frame loop**
1. Read interpolated remote actors, projectiles, telegraphs and predicted self pose.
2. Update pooled meshes/instanced meshes, aim crosshair, beam pool, orb pool, particles, firelight/crystal glow, camera nudge, bonk animations.
3. Drain FX/audio queues from events.
4. R3F renders. Fixed 20 Hz input sampling runs from an accumulator in `useFrame`; aim projection uses the camera + pointer ground-plane intersection.

**Procedural art direction (zero external assets)**
- **Style:** nighttime tabletop diorama — faceted floating floor slabs, indigo/teal gloom, warm amber lantern beams, magenta/violet enemies, chunky silhouettes, fog, particles. Cute-creepy, never gory.
- **Rooms:** each layout archetype has a distinct floor silhouette/rim, pillar clusters, scattered crates/mushrooms/pines outside the playable rectangle; floor markings for Hearth, portals, pads, sockets. Camera is fixed-angle, framed to the room rectangle and aspect ratio. Portals are glowing cracks with ground-ring telegraphs.
- **Players:** rounded capsule/cloak lantern-bearers with cloak colors + HUD symbols/names; lantern glow; squash/lean/tumble procedural animation (no skeletal assets).
- **Enemies/elites/boss:** Gloomling blob; Skitter dart; Spitter bulb with glowing maw and orb; Bulwark rock-shouldered brute; Big Bully huge horned brute; Big Roller faceted boulder with a grin; The Long Night towering antlered shadow with a cold crown. Built from primitives, merged/instanced where practical.
- **VFX/feedback:** hitscan beam segments (pooled additive cylinders/quads) with impact sparks; telegraph ground rings (spawn, slam, charge line, orb ring, shockwave); dash trail; shove arcs; launch tumbling; ORB glows; bonk glyphs; Hearth hit ripple; low-HP vignette; dawn-like flash on victory. Screen shake/nudge respects reduced-motion.
- **Audio:** tiny Web Audio synth (no files): beam zap, hit marker tick, kill pop, dash whoosh, shove thump, bonk squeak, orb hum/impact, rune chime/error, ember pickup/drop, Hearth crackle, boss roar, victory/defeat stings, quiet ambient wind. Mute toggle persisted locally; audio unlocks on first gesture. No music in v0.1.

**Performance budget & techniques**
- Instanced meshes for enemies, pillars, trees, rocks, orbs/particle pools; shared geometries/materials created once; pooling for all FX/projectiles; zero per-frame allocations in hot paths.
- Caps: 40 enemies, 64 projectiles, 4 players; one shadow-casting light at most (or blob shadows); DPR capped at 2 and adaptively lowered (1.0–1.5 on mobile) via R3F performance monitor or a small frame-time watcher.
- Targets: 60 FPS desktop, 30+ FPS mid-range phone at worst-case caps. Degrade DPR/particles before gameplay fidelity.
- Bundle budgets: landing/lobby/map/reward/result initial JS **≤250 KB gzip**; total game route JS **≤700 KB gzip** (Three.js + R3F is the bulk; no physics engine/UI kit). Game chunk lazy-loaded.
- WebGL2 required; context loss shows a retry overlay and keeps the socket/session alive.

**Aiming & controls**
- Desktop: pointer position → `Raycaster` from camera through pointer → intersect with y=0 plane → aim direction from predicted player to hit point. A crosshair marker follows the projected aim point; keep the native cursor visible and do not use pointer lock. The player fires along the ground-projected aim, so screen-space perspective is accounted for.
- Touch: left stick move; right stick aim + fire while held; Dash/Interact buttons support multi-touch. `touch-action: none` on the game surface only. Buttons ≥48 px.
- Phone rooms are **landscape-only** (user decision): menus and votes work in portrait or landscape; entering a room in portrait shows a full-screen "Rotate your phone" overlay and sends no inputs until rotated. Trapped portrait players are idle and can be revived afterward. Baseline landscape room viewport: 844×390.
- Keyboard+only desktop is not a supported control scheme in v0.1 (mouse needed to aim). Gamepad comes later.
- Page visibility pauses local input sampling; server continues.

**Accessibility and UX**
- Screens: Landing (`/`), Join (`/r/:code`), Lobby, Map, Room, Reward, Results, plus reconnecting/replaced/kicked/abandoned/WebGL-fallback states. In-room menu includes host-only **Abandon run** with a confirmation dialog (no results/awards; everyone connected returns to lobby).
- Team identity: cloak color + HUD symbol + display name, never color alone. Enemy telegraphs use shape + ring + timing, not color alone. Rune glyphs each have unique shape + name in HUD.
- All non-gameplay UI keyboard-accessible with visible focus. `aria-live` announcements (throttled) for vote open/resolved, room start/clear, downed/revived, Hearth critical, puzzle step, results. Canvas has a label; gameplay is visual/motor by nature, no aim-assist without the boon (by design), but menus/votes/results are fully accessible.
- Reduced-motion setting disables camera shake and heavy particles; high-contrast HUD; mute toggle; no rapid flashing. Vote cards show countdown in text + bar. The 3-line how-to and controls are in the lobby and as a dismissible card at the start of the first room.

### 4.9 Persistence and deployment

- Single deployable: Fastify serves the built web app and Socket.IO on the same origin; Vite proxies `/api` and `/socket.io` (with WS upgrade) in dev.
- Docker multi-stage build: production-only deps, Node 26 LTS slim, non-root user, health check, `NODE_ENV=production`; CI builds the image every push. Provider-agnostic (Fly.io, Render, Railway, self-host); hosting deferred.
- Env (Zod-validated at boot): `PORT`, `APP_ORIGINS` (exact list, required in prod), `TRUST_PROXY`, `MAX_ACTIVE_ROOMS`, `LOG_LEVEL`, optional `E2E_FAST_BALANCE` (test-only profile explained in §6.2). No application secrets required.
- Headers/TLS: TLS by host; HSTS, CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`; cookies `Secure` in prod. CSP baseline: `default-src 'self'; script-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' wss://<app-host>; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`; styles self-hosted (document and test any style-only exception needed by canvas/R3F). WebSocket upgrades must be enabled at the proxy.
- Ops: `/healthz`; Pino JSON logs to stdout; graceful shutdown stops runners, closes sockets, flushes logs; deploy/restart ends active runs (in-memory limitation); rollback by previous image.

---

## 5. Security plan

Full threat model and test mapping live in `docs/security.md`; this is the baseline.

### 5.1 Trust boundaries and assets

- **Untrusted:** everything from the browser — inputs, aim vectors, `viewTick`, command/vote payloads, display names, Origin, frame sizes/rates, and any modified client code.
- **Trusted:** the server process and its in-memory state; TLS terminates at the proxy.
- **Assets:** integrity of the run (positions, collisions, cooldowns, hit registration, enemy/boss state, boons, map, votes, seeds, stats), availability of rooms/CPU, and session identity. No accounts, payments, chat, or hidden competitive information (PvE).

### 5.2 Threat model and controls

| Threat | Example | Control |
| --- | --- | --- |
| Aimbot/hit spoofing | Client claims a hit, picks target ids, shoots through walls, fires faster than cooldown | Only aim/fire intent is accepted; server owns cooldown, range, obstacles, rewind lookup, and damage. No target ids/hit claims. Strict InputFrame schema. Rate limits + cooldown. |
| Lag-comp abuse | Forge `viewTick` far in the past to shoot where enemies were | `viewTick` clamped to `[tick−5, tick]` (250 ms) and only affects the rewind lookup; history ring is 8 ticks; tests cover clamping. |
| Movement / collision hacks | Teleport, speed boost, walk through walls/pillars, ignore body blocking, fake dash-shove | Server integrates movement from inputs with fixed dt and shared step; pillar/bounds checks; actor collision resolution and impulses are server-side; dash validated by cooldown, shove once per enemy per dash. |
| Boon / map / vote tampering | Choose any node, pick any boon, vote twice, pick boon not offered, forge seed | Seeds generated server-side; map/offers generated and validated server-side; votes are one per player per phase, only for legal options; host tiebreak only; selected boon must be in the current offer. |
| Input flooding / queue abuse | 1000 inputs/s, replay seqs, bank inputs during lag | Token bucket (~35/s), queue cap 4, one input/tick, seq strictly increasing and lead ≤8; excess dropped/counted; repeat offenders disconnected. |
| Timer manipulation | Instant revive/puzzle steps, skip windups, freeze room timer | All cooldowns/windups/revives/puzzle holds/room timers are server tick-based. |
| Spoofing / session theft | Hijack another player's session | 256-bit opaque token in HttpOnly + SameSite cookie, hashed in memory, Secure in prod; no tokens in URLs/logs; one active socket per session. |
| CSWSH / cross-origin abuse | Malicious page opens a socket using the player's cookie | Same-origin; exact `APP_ORIGINS` allowlist on handshake and session endpoint; SameSite cookie; WebSocket-only transport; CSP; frame-ancestors none. |
| XSS / injection | Markup in names, room names, or error text | Name allowlist; React escaping; no `dangerouslySetInnerHTML`/eval/dynamic HTML; CSP without third-party scripts; generated content is server-side data rendered as text/SVG shapes. |
| DoS / resource exhaustion | Many rooms, huge frames, generator-heavy seeds, projectile spawn floods, join brute force | 8 KB transport cap; active-room cap 100; 4 players; 40 enemies; 64 projectiles; input/command limits; generator bounded rerolls (≤50) + canonical fallback; 6-char CSPRNG codes; rate-limited joins; 20 s all-disconnected abandonment; idle expiry. |
| Elevation of privilege | Non-host starts/rematches/kicks; kicked player keeps acting; host-only toggle abuse | Host/membership/phase checks derived from session identity in RoomService; host can't override vote outcomes except documented tiebreak via their own vote; kick unbinds room membership. |
| Griefing | Body-blocking friends maliciously, Bean Dinner shoves, idling; friendly fire only if the team picks Sibling Rivalry | Base beams never hurt allies; physical comedy only; Sibling Rivalry ally damage is clamped to leave 1 HP; host kick in lobby; host can abandon a run; fresh runs via rematch; no account/ban system in v0.1. |
| Supply chain | Compromised dependency/CI action | Minimal deps; frozen lockfile; audit; Dependabot; CI `permissions: read-all`; actions pinned to commit SHAs. |

### 5.3 Validation and logging rules

- **Display name:** normalized Unicode, whitespace collapsed/trimmed, 1–20 chars, letters/numbers + space + `' - _ .`; unique per room (case-insensitive).
- **InputFrame:** strict object; `seq` safe integer ≥0; `moveX/moveY/aimX/aimY` finite numbers; move clamped, aim normalized, zero aim handles facing; booleans for fire/dash/interact; `viewTick` safe integer, server-clamped. Unknown keys rejected; non-finite values rejected before entering simulation. Hand-rolled hot-path guard in `protocol` equivalent to Zod, fuzz-tested.
- **Commands/votes:** strict Zod schemas; only allowed phases; node id must be an outgoing neighbor; boon id must be in the active offer; one vote per player per phase; changes allowed only before resolution. Stable error codes; no stack traces to clients.
- **Transport/HTTP:** Socket.IO `maxHttpBufferSize: 8192`, `perMessageDeflate: false`, `transports: ["websocket"]`, session-authenticated handshake middleware; only `POST /api/session`, `GET /healthz`, static GETs, `/socket.io/`; small JSON body limits; no wildcard CORS; strict `TRUST_PROXY`.
- **Logs:** structured security events (session created, Origin failed, handshake failed, invalid input, rate limited, seq violation, viewTick clamp spikes, room abandoned, generator fallback, tick error) with session/room ids and counts — never cookies, tokens, full input streams, or IPs in message bodies. Generator fallback logs seed/node id (not secret).

### 5.4 Security verification (automated)

- **SEC-AIM-01:** hits register only against server-known enemies at rewound positions within range/LOS/width; fire rate enforced; no client hit/target fields accepted; `viewTick` clamped; shots through pillars blocked; extra beams require Twin Wick; Nanny Lantern only takes effect when owned (tier I bends, tier II auto-targets nearest).
- **SEC-NET-01:** movement/dash/collision cannot exceed speed or leave bounds/enter pillars under any input sequence; shove triggers once per enemy per dash; impulses bounded.
- **SEC-NET-02:** stale/future seq, 5th queued input, malformed frames, 1000 inputs/s rejected/dropped; token bucket triggers; persistent abuse disconnects.
- **SEC-RUN-01:** map/votes/offers/seed are server-generated; only outgoing nodes/offered boons accepted; one vote per player; double votes cannot change the tally beyond one; tiebreak uses host's vote; phase guards block commands in wrong phases; boons only from offer; run seed reset on rematch.
- **SEC-STATE-01:** revive/puzzle/cooldown/room timers complete only on server ticks; room clear rewards and results only from authoritative terminal state.
- **SEC-AUTH-01:** no session → handshake rejected; kicked/non-member commands rejected; host-only commands reject non-hosts; host migration immediate/unique.
- **SEC-CSWSH-01:** disallowed/missing Origin rejected on handshake and session endpoint; cookie flags verified; CSP/security headers verified on HTML.
- **SEC-DOS-01:** oversized frame rejected; room/player/enemy/projectile/input-queue/catch-up caps enforced; generators bounded; empty rooms expire/abandon.
- **SEC-XSS-01:** markup names rejected/inert; CSP blocks inline/third-party scripts.
- **SEC-BOUNDARY-01:** CI checks `apps/web` has no dependency/import of `@grouperer/game` or server code; server-only content, map/AI/boon logic, and seeds are absent from web bundles.
- **SEC-SUPPLY-01:** frozen lockfile, production audit, pinned actions.

Pre-launch: headless bot load test, DevTools inspection of inputs/frames, two-tab tests, adversarial `viewTick`/vote/boon tests, manual “modified client” attempts, OWASP ZAP baseline once hosted.

### 5.5 Privacy and supply chain

- Minimal data: display name + transient in-memory game/run state; no accounts, emails, analytics, ads, or persistent PII. Only a strictly necessary session cookie, so no cookie banner planned.
- Dependency policy: lockfile committed; frozen installs in CI; grouped Dependabot PRs; production audit; no unreviewed post-install scripts (pnpm blocks by default); no external asset CDNs.
- License: decide before public release; suggest MIT for code and CC BY 4.0 for original content. Private until then.

---

## 6. Quality and testing strategy

### 6.1 Test pyramid

| Layer | Tools | What it proves |
| --- | --- | --- |
| `sim` unit + properties | Vitest, fast-check | Input/aim normalization, dash cooldown/i-frames, bounds and pillar collision, determinism; random input sequences stay in bounds, never exceed max step, never tunnel pillars. |
| Map generator | Vitest + batch tests | Hundreds of seeds: exactly 6 layers/2 elites/1 boss, widths, every node reachable and reaches boss, every path has Attack+Defend+Puzzle, no 3 same in a row, no duplicate names, deterministic, fallback always valid. |
| Room layout generator | Vitest + batch tests | Non-overlapping pillars, valid spawn/objective/portal zones, reachability, bounds, seeded determinism, fallback; each room type/archetype represented. |
| `game` rules | Vitest, seeded RNG | Each room script win/lose path, waves/packs/threat budgets, enemy FSMs/attacks, orb collisions/body-blocking, dash-shove/launch/pinball, actor collision resolution, Hearth, revives/bleed-out/out, run flow, map/boon voting resolution, boon tiers/caps, elite/boss phases, awards. |
| `game` hit registration | Vitest | Hitscan range/width/pillar blocking, rewind at multiple viewTicks (0–250 ms), clamping, Twin Wick spread, pierce, Nanny Lantern tiers (bend + full auto-target), cooldown enforcement, dead-target handling. |
| `game` full-run bots | Node bots + seeded RNG | Deterministic runs: bots (aimbot allowed as test harness) complete seeded runs across room mixes; all rooms reachable; invariants hold; no stuck states; balance telemetry (duration, HP, downs, Hearth HP); every boost and defeat path represented. |
| Protocol | Vitest | Strict input/command/vote/frame/event schemas; round-trips; frame size ≤6 KB at worst case; error codes. |
| Server integration | Vitest + real Socket.IO on ephemeral port + clients, injected scheduler | Session/Origin/cookie; lobby→map→room→reward→map→boss→results→rematch with 4 scripted clients; votes; ties; reconnect in each phase; host migration; all-disconnect abandonment; lag-comp shots; viewTick/aim/rate/queue abuse; caps; SEC-* invariants. |
| Client netcode units | Vitest | 20 Hz input accumulator, aim screen→ground projection, prediction reconciliation with static collisions and pending frames, interpolation at tick−2, starvation hold, correction smoothing, cosmetic shot queue, event/FX queues. |
| Web components | Vitest + RTL + axe | Lobby, map voting, boon cards/voting, HUD, results/awards, connection states, keyboard/focus, live announcements, reduced-motion toggle, no serious axe issues in overlays. |
| E2E | Playwright (Chromium first) | Two clients complete a seeded fast-balance run: start → map vote → Attack → reward vote → Defend → Puzzle → Elite → Boss → results → rematch; reconnect; host leaves; mobile rooms in landscape (844×390) + portrait menus; overlays axe; bundle boundary check; canvas present/non-zero. |
| Load / budgets | Headless bots, size script | 20 concurrent 4-player rooms (80 players) for 60 s at 20 Hz with p95 tick ≤8 ms; initial JS ≤250 KB gzip; game route ≤700 KB gzip; worst-case frame ≤6 KB. |

### 6.2 Determinism and test rules

- All gameplay uses fixed ticks and seeded RNG streams; tests inject seeds. Server tests inject a manual scheduler/clock for tick loops; vote/disconnect deadlines use a fake clock. No arbitrary sleeps.
- Batch tests (e.g., 200 seeds per generator) run fast in CI and store named regression seeds for previously failing layouts.
- Headless bots use the real `stepRoom` with scripted inputs. A privileged **test-only aimbot** driver is allowed to make bots viable; it lives under `game/src/bots` (server-only, not used by production RoomService) and is never exposed over the wire.
- E2E uses an explicit **test balance profile** behind `E2E_FAST_BALANCE=1` (taken only by the test-mode server harness; production docs warn against it, and it cannot be enabled by clients). It shrinks room counts/HP/timers and uses fixed seeds so a full 6-room run finishes in under ~60 s; assertions use HUD roles/test ids, emitted events, and vote overlays — not canvas pixels. Canvas presence/size and WebGL availability are smoke-checked; visuals are covered by manual screenshot review.
- Netcode tests simulate RTT/jitter/loss by wrapping input/frame delivery in tests; assert hitscan registration at the shooter's view and reconciliation convergence after idle.
- Every bug fix starts with a failing test. New enemy/boon/puzzle/layout/archetype work ships with unit tests, generator constraint checks if applicable, and determinism checks.
- Coverage thresholds (V8): `packages/sim` and `packages/game` ≥90% branches and lines; `apps/server` ≥80% lines; no global getter-chasing metric.

### 6.3 Commands (target)

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install workspace dependencies (Node 26 LTS via Corepack). |
| `pnpm dev` | Server (watch) + Vite dev server with API/WS proxy. |
| `pnpm test` | Unit, property, generator batch, component, and server integration tests. |
| `pnpm test:sim` / `pnpm test:game` | Fast focused loops for sim/rules work. |
| `pnpm test:gen` | Batch map/room generator tests + constraint histograms. |
| `pnpm bots -- --runs 20 --seed 123` | Headless bot runs for invariants/balance telemetry. |
| `pnpm bots -- --rooms 20 --duration 60` | Load/soak bot runner. |
| `pnpm test:e2e` | Playwright E2E with the test server profile. |
| `pnpm lint` / `pnpm typecheck` | Biome check / `tsc --noEmit`. |
| `pnpm verify` | Format check + lint + typecheck + tests + build + bundle budgets. Commit/CI gate. |
| `pnpm build` / `pnpm start` | Production build / run built server locally. |

### 6.4 CI pipeline

GitHub Actions on every push/PR, pnpm store caching, `--frozen-lockfile`:

1. **Quality** — install, Biome, typecheck, unit/property/generator-batch/integration tests with coverage, build, bundle-size + dependency-boundary checks.
2. **E2E** — Playwright Chromium against built app + test-mode server (enabled when E2E lands in M4).
3. **Load smoke** — short bot run (e.g., 5 rooms × 4 players for 20 s), frame size check.
4. **Container** — Docker image build (no push on PRs).
5. **Release** (tags) — verify, curate changelog, publish artifacts; deployment is a separate manual/approved workflow once hosting is chosen.

A red check blocks merge. Solo work still lands through short-lived branches with a self-reviewed diff so `main` is always releasable.

---

## 7. Git, documentation, and AI-agent workflow

### 7.1 Repository standards

- Trunk-based: `main` always releasable. Branches `feat/…`, `fix/…`, `docs/…`, `test/…`, `chore/…`; short-lived and rebased before merge for linear history.
- Never rewrite `main`; never force-push shared branches; no WIP commits on `main`; no unrelated formatting/generated noise.
- Conventional Commits 1.0.0: `<type>(<scope>): <imperative summary ≤ 72 chars>`, body explains *why* when non-obvious. Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`, `revert`. Scopes: `protocol`, `sim`, `game`, `server`, `web`, `e2e`, `security`, `ci`, `docs`, `build`, `release`, `deps`.
- `commitlint` checks messages in CI (plus optional local hook). Each commit on a branch must pass `pnpm verify` before merge; focused tests while iterating, full gate before commit/push.
- SemVer tags (`v0.1.0` first) with a short hand-curated changelog generated from commits.
- One consistent author identity per environment; no tool-generated noise in messages.

### 7.2 Planned commit history

Exact sequence may adapt, but history should read like a guided tour. Target ~40 commits, each logical and green.

| # | Commit | What it contains |
| --- | --- | --- |
| 1 | `docs: add project plan and system contracts` | This v3.2 plan + locked contracts in `docs/system-contracts.md` (C1–C4, C6–C9) and `docs/generators.md` (C5); first commit on `main`. |
| 2 | `docs(adr): record roguelike architecture and netcode decisions` | ADRs 0001–0006. |
| 3 | `chore: bootstrap pnpm workspace and tooling` | Workspace, strict TS base, Biome, Vitest, package skeletons, `.gitignore`, `.nvmrc`, lockfile. |
| 4 | `ci: add continuous integration workflow` | Quality workflow, commitlint, Dependabot config. |
| 5 | `docs: add agent and contributor guides` | `AGENTS.md`, `README.md`, `CONTRIBUTING.md` with real commands. |
| 6 | `feat(protocol): define commands, inputs, frames, votes, and events` | Zod schemas, error codes, input/frame/event types. |
| 7 | `feat(sim): add shared movement, aiming, dash, and static collision` | Constants, vectors, aim/facing, dash state, rect/pillar collision, modifiers hook. |
| 8 | `test(sim): add determinism and boundary properties` | fast-check and replay tests for `stepPlayer`. |
| 9 | `feat(game): add arena, actor collision, and knockback physics` | Room floor/pillars, mass-weighted collisions, impulses, bonk/bump stats, push-out tests. |
| 10 | `feat(game): add lantern hitscan with rewound hit detection` | History ring, viewTick clamp, beams/range/pierce/Twin Wick/Nanny Lantern, events. |
| 11 | `feat(game): add enemy AI and projectile attacks` | Gloomling/Skitter/Spitter/Bulwark FSMs, steering, orbs, pack targeting. |
| 12 | `test(game): add hitscan and collision regression suite` | Rewind windows, LOS, shove, launch/pinball, caps, determinism. |
| 13 | `feat(game): add seeded branching map generator` | Layered DAG, type constraints, names, validation, fallback. |
| 14 | `feat(game): add procedural room layout generator` | Archetypes, dimensions, pillars, spawns, portals, clearance/reachability validation, fallback. |
| 15 | `feat(game): add Attack, Defend, and Rune Relay rooms` | Room scripts, encounter budgets, Hearth, Rune Relay state machine. |
| 16 | `feat(game): add Ember Delivery puzzle room` | Ember pickup/carry/drop/roll, sockets, harassment schedule. |
| 17 | `feat(game): add shared boons and reward offers` | Boon data, modifier aggregation, seeded offers, elite rare rule, caps. |
| 18 | `feat(game): add elite encounters and The Long Night boss` | Big Bully, Big Roller, boss phases/adds/enrage, scaling. |
| 19 | `feat(game): add run flow, revives, results, and awards` | Map/room/reward/results transitions, voting resolution, stats, awards. |
| 20 | `feat(game): add per-player frames, run snapshots, and events` | Compact frame builder, size budget, snapshot views, event batches. |
| 21 | `test(game): add batch generator and full-run bot tests` | 200-seed map/room batches, seeded bot runs, invariant/balance harness. |
| 22 | `feat(server): add sessions and socket authentication` | Session cookie endpoint, hashing, socket middleware, one-tab replacement. |
| 23 | `feat(server): add room service and lobby lifecycle` | In-memory repository, room codes, host rules, kick, expiry, config. |
| 24 | `feat(server): add run phases, map votes, and boon votes` | Phase state machine, deadlines, vote commands/tiebreaks, rewards. |
| 25 | `feat(server): add fixed-step room runners with sequenced inputs` | Injectable scheduler, accumulator, catch-up cap, input queues, acks. |
| 26 | `feat(server): stream per-player frames and gameplay events` | Volatile frames, reliable event batches, room snapshots. |
| 27 | `feat(server): support reconnect, host migration, and abandonment` | Reattach in every phase, lobby grace, all-disconnected cleanup. |
| 28 | `feat(server): enforce origin, rate, size, and vote limits` | Origin allowlist, token buckets, frame cap, WS-only, room caps, vote guards. |
| 29 | `feat(server): serve web assets with security headers` | Static fallback, `/healthz`, CSP/security headers, graceful shutdown. |
| 30 | `test(server): cover netcode, run authority, and limits` | Integration/security suite for SEC-* invariants. |
| 31 | `feat(web): scaffold React app, routing, and session bootstrap` | Vite app, router, tokens, socket/session bootstrap, error boundary. |
| 32 | `feat(web): add landing, join, and lobby screens` | Name entry, invite links, host controls, help overlay. |
| 33 | `feat(web): add lantern map and team voting screens` | SVG map, node previews, vote pips, countdown, solo auto-resolve UI. |
| 34 | `feat(web): add aim input, prediction reconciler, and interpolation` | Pointer→ground aim, 20 Hz sampler, pending-frame replay, correction smoothing, frame buffer. |
| 35 | `feat(web): render procedural 3D rooms, actors, and projectiles` | Lazy R3F canvas, arena/pillars/objectives, player/enemy/elite/boss pools, orb pool, camera, DPR baseline. |
| 36 | `feat(web): add telegraphs, VFX, bonk feedback, and synth audio` | Rune/ember visuals, spawn/slam/charge/orb-ring telegraphs, beam/orb/particle pools, bonk animations, Web Audio cues. |
| 37 | `feat(web): add HUD, boon rewards, results, and touch controls` | Crosshair, HP/team/Hearth/timers/puzzle HUD, boon cards/vote, awards, twin-stick controls. |
| 38 | `feat(web): polish responsiveness, accessibility, and recovery states` | Mobile/desktop layout, focus/live regions, reconnect/replaced/abandoned/WebGL-fallback screens. |
| 39 | `test(e2e): cover a two-player run and recovery flows` | Playwright fast-balance run, vote overlays, reconnect/host-leave, mobile viewport, axe, bundle check. |
| 40 | `build: add production container and bundle budgets` | Multi-stage Dockerfile, `.dockerignore`, container CI job, budget scripts. |
| 41 | `ci: add load smoke and dependency boundary checks` | Bot load smoke, forbidden-import check, workflow polish. |
| 42 | `docs: add game, generator, architecture, security, and operations docs` | Final rules/design, generators, architecture, security, testing, deployment, recipes. |
| 43 | `chore(release): prepare v0.1.0` | Version, changelog, release workflow/tag. |

### 7.3 Documentation set

- **README.md** — pitch, GIF/screenshots once available, quickstart, scripts, controls, docs links.
- **AGENTS.md** — concise agent map (≤160 lines): goal, commands, package map, dependency rules, determinism/netcode invariants, security rules, recipes, definition of done. Links to docs.
- **docs/system-contracts.md** — locked C1–C4 and C6–C9 contracts (physics, netcode, run/votes, boons, content, protocol, tests, UX) — the normative companion to this plan.
- **docs/game-design.md** — player-facing rules, controls, tuning constants, room/enemy/boon tables, awards, edge cases, playtest log.
- **docs/generators.md** — locked C5: map/layout/encounter/puzzle/boon generation, constraint lists, fallback policy, seed derivation, batch-test policy.
- **docs/architecture.md** — diagrams, tick order, hitscan lag compensation, collisions, prediction/reconciliation, protocol reference, phase/vote lifecycle.
- **docs/security.md** — assets, trust boundaries, threat model, validation, SEC test IDs and mapping, logging, emergency stop notes.
- **docs/testing.md** — how to run/write tests, fake scheduler, lag injection, test-only bots, E2E profile, coverage policy.
- **docs/deployment.md** — env vars, Docker, host checklist (TLS + WebSockets + `APP_ORIGINS`), rollback, in-memory limitation.
- **docs/recipes.md** — step-by-step guides: add an enemy, add a boon, add a puzzle archetype, add a layout archetype, add a SEC test, tune balance.
- **docs/adr/**
  - `0001` TypeScript pnpm monorepo; React/Vite + R3F 2.5D client; Fastify + Socket.IO server.
  - `0002` Fixed-step authoritative simulation; manual-aim hitscan with capped lag compensation; server-resolved solid-body collisions.
  - `0003` Roguelike structure: seeded branching map, authored building blocks + generated arrangements, shared team boons.
  - `0004` Anonymous sessions, in-memory rooms, no database in v0.1.
  - `0005` Security baseline for a realtime co-op action roguelike.
  - `0006` Procedural zero-asset art/audio; testing (determinism, generators, bots), CI, and budget strategy.

### 7.4 Agent playbook

Every task follows the same loop:

1. Read `AGENTS.md`, then the relevant docs/ADRs (game-design for rules, generators for content, architecture for netcode, security for limits).
2. Check `git status`; create/switch to a short-lived branch.
3. For behavior changes: write/update a failing test first (sim/game unit or property, generator batch, server integration, client netcode unit, component/E2E).
4. Implement in the right package — rules/AI/generators/boons in `game`, shared motion/static collision in `sim`, wire formats in `protocol`, orchestration in `server`, rendering/UI in `web`. Never leak game logic into React components or socket handlers.
5. Run focused tests (`pnpm test:sim`, `pnpm test:game`, `pnpm test:gen`), then `pnpm verify`. Update docs/recipes/ADRs when behavior/interfaces change.
6. Commit atomically with a Conventional Commit; no unrelated edits; no skipped hooks.
7. Merge to `main` only when CI is green; delete the branch.

**Non-negotiable invariants**

- A tick is a pure function of `(roomState, inputs, tick, rng)`. No wall-clock calls, sockets, or `Math.random()` inside `sim`/`game`.
- Clients send inputs and votes only. The server owns movement validation, collisions, targeting/hit registration, cooldowns, damage, seeds, map, offers, objectives, and results.
- Every ray-cast hit uses server-side history + clamped `viewTick`; clients never declare hit/target/damage. `Nanny Lantern` is the only aim assistance and only exists as a server-applied modifier when owned.
- Static geometry collision lives in `sim` and is identical on client and server. Dynamic actor collisions are server-authoritative; client predictions are cosmetic/correctable.
- Generation is deterministic from seeds, validates every constraint, rerolls bounded times, and always falls back to a valid template. Seeds and node ids appear in logs and tests.
- Boon effects flow through one `TeamModifiers` object derived from boon tiers; never branch on boon ids ad hoc in physics/AI.
- Per-player frame envelopes are the only high-frequency wire path; frames are complete snapshots, not deltas; events never carry authority.
- `web` never imports `@grouperer/game`; `game`/`sim` never import Fastify, Socket.IO, React, or DOM APIs.
- No React state updates in `useFrame`; no per-frame allocations in hot render/net paths; pools/instancing for enemies, orbs, and FX.
- No `any`, no non-null assertions to silence real errors, no `dangerouslySetInnerHTML`, no eval, no tokens/secrets in logs.
- Tests are deterministic (seeded RNG, injected scheduler, simulated latency); no sleeps; every SEC control has a test.
- Every change passes `pnpm verify`; docs stay in sync.

### 7.5 Definition of Done (per feature)

- Behavior matches `docs/game-design.md`/accepted change; edge cases and failure states handled.
- Tests added/updated at the right layer; determinism, generator constraints, hit registration, and security implications checked; `pnpm verify` green.
- No authority leak, no per-frame React churn, no unbudgeted allocations/draw calls; frame-size budget respected.
- UI changes keyboard-accessible where applicable, touch-tested (menus at 360 px portrait; rooms at 844×390 landscape), and respectful of reduced motion.
- Docs/recipes/ADR updated; commit(s) conventional and atomic; no WIP or unrelated changes.

---

## 8. Roadmap and estimates

Estimates assume focused, AI-assisted solo development and include buffer. **Fun check:** before polishing all content, a 2-player room slice (move, aim, solid bodies, dash-shove, revive, one Attack room) will be playable and tested as soon as the client netcode + basic room rendering are up.

| Milestone | Scope | Exit criteria | Estimate |
| --- | --- | --- | --- |
| **M0 — Foundations** | Workspace, tooling, CI, server skeleton/health, ADRs, AGENTS.md, README | `pnpm verify` and CI green on an empty skeleton; docs in place. | 0.5 day |
| **M1a — Core combat** | Protocol, `sim` movement/aim/dash/static collision, `game` arenas, solid-body physics, hitscan + rewind, 4 enemy types, bots/tests | Seeded bot tests prove hits, body blocking, shove/pinball, collisions, determinism; SEC-AIM/NET core tests pass. | 2.5–3 days |
| **M1b — Roguelike layer** | Map/room/encounter/puzzle generators, 2 puzzles, boons, elites, boss, run flow, results/awards, frames/snapshots, generator batch tests, full-run bots | Seeded 6-room runs complete with victory/defeat; 200-seed batches pass; frame budget ≤6 KB. | 2.5–3 days |
| **M2 — Realtime server** | Sessions, rooms, run phases, voting, RoomRunner, input queues/acks, frames/events, reconnect, host migration, limits, integration/security tests | Four scripted clients complete map→rooms→reward→boss→rematch with simulated latency; SEC tests pass. | 3–3.5 days |
| **M3 — 3D web client** | Landing/lobby/map/reward/results UI, R3F rooms/actors/projectiles/VFX, aim projection, prediction/interp, HUD, touch twin-stick, audio, recovery states | Four humans can play a full run locally on desktop + phones; **early 2-player fun check passes before content polish**; perf targets hold. | 5–6.5 days |
| **M4 — Hardening & v0.1.0** | E2E, load smoke, bundle budgets, accessibility pass, balance tuning with bots + playtests, container CI, docs, release | All success criteria met; three playtests; `v0.1.0` tagged. | 2–2.5 days |

**Total:** roughly **15–20 focused days** to `v0.1.0` (about 3–4 weeks of part-time sessions). A headless/scripted vertical slice exists at the end of M2 (~day 6); the human-playable full Act Zero arrives at the end of M3 (~day 12–14); the rest is hardening, balance, E2E, docs, and playtests.

**If time runs short, descope explicitly (not silently):** Ember Delivery and/or one elite variant slip to v0.2 only with your approval; Rune Relay, Attack, Defend, one elite, boss, manual aim, collisions, and boons are the non-negotiable core.

---

## 9. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation / trigger |
| --- | --- | --- | --- |
| Scope explosion (map + rooms + puzzles + boons + bosses + netcode + 3D) | High | High | Phased milestones; explicit non-goals; early fun check; timebox; pre-agreed descope list; no shop/classes/second act in v0.1. |
| Aim/hit netcode feels unfair at latency | Medium | High | Hitscan + viewTick lag compensation capped at 250 ms, server-authoritative; tests at 0/60/120/180 ms; tune rewind and interpolation; cosmetic firing feedback. If hitscan lag comp still feels off, evaluate fast server projectiles as a contained protocol change. |
| Actor collisions + prediction feel rubbery when body-blocking | Medium | High | Static movement predicted; server collision with smooth correction; masses/feedback tuned; test pushing against friend/enemy at 120 ms; fallback tuning path (approximate actor circles in prediction) only if measured. |
| Procedural rooms are unfair, boring, or broken | Medium | High | Authored building blocks + constrained generate-validate-reroll + canonical fallbacks; batch tests + named regression seeds; bots play every room type; keep layouts simple (no maze/navmesh). |
| Puzzle rooms are unclear or annoying | Medium | Medium | HUD/Obelisk shows sequence; immune to memory-test frustration; short light harassment; playtest; Ember Delivery is the first pre-agreed descope if needed. |
| Game is not fun / balance off (aim too hard on phone, body blocking frustrating, boons weak) | Medium | High | Early 2-player fun check; real-phone testing; headless bot telemetry; single `balance.ts`; boons/enemies data-driven; if two playtests fall flat, retune base aim/dash/collisions before adding content. |
| 3D perf with bullets/actors | Medium | Medium | Hard caps (40 enemies, 64 orbs), instancing/pools, one shadow light, DPR adaptation, lazy chunk; measure on real phone in M3. |
| Touch aiming feels bad | Medium | Medium | Twin-stick from the start, large controls, dead-zone tuning, aim reticle, test on real devices; gamepad post-v0.1; mouse is primary desktop control. |
| AI agents introduce drift or frame-loop bugs | Medium | Medium | `AGENTS.md`, ADRs, CI dependency checks, deterministic tests, one `TeamModifiers`, invariants, recipes, `pnpm verify`. |
| Voting/AFK stalls | Low | Medium | 20 s deadline resolves; solo instant; host migration; all-disconnect abandon; deterministic tie rules. |
| Server CPU overload / abuse | Medium | Medium | Input/vote/command limits, queue/seq caps, room/entity/projectile caps, catch-up cap, generator bounds, load smoke, single-process sync ticks. |
| Dependency/tooling churn | Medium | Low | Pin Node 26 LTS + pnpm, frozen lockfile, minimal deps, grouped Dependabot PRs reviewed in isolation. |
| No local Docker / deployment friction | Low | Low | Provider-agnostic Node build; container validated in CI; hosting deferred with explicit platform checklist. |

---

## 10. System contracts — locked

All nine contracts are written and locked (your answers applied on 2026-12-25). The normative documents are:

- **[`docs/system-contracts.md`](./docs/system-contracts.md)** — C1 physics/collision, C2 input/aim/netcode, C3 run/phase/vote/lifecycle, C4 boons & `TeamModifiers`, C6 content & balance v0, C7 protocol & snapshots, C8 test harness & bots, C9 UX/HUD/mobile.
- **[`docs/generators.md`](./docs/generators.md)** — C5 procedural generation (map, layouts, encounters, puzzles, fallbacks).

| # | Contract | Locked in | Applied by |
| --- | --- | --- | --- |
| **C1** | Physics, collisions, bracing, dash-shove, launches/pinball, orb interception, collision events | `docs/system-contracts.md` C1 | M1a |
| **C2** | InputFrame, aim projection, touch, fire cadence, ability conflicts, hitscan lag compensation, prediction/interpolation | `docs/system-contracts.md` C2 | M1a / M2 |
| **C3** | Run/phase/vote state machine, single-option countdown, disconnects, host migration, host abandon, caps | `docs/system-contracts.md` C3 | M1b / M2 |
| **C4** | 14 shared boons, formulas/caps, offer weights, Nanny/Twin interaction, cursed Sibling Rivalry friendly fire | `docs/system-contracts.md` C4 | M1b |
| **C5** | Seed/PRNG, map edges/types, room layouts, encounters, puzzles, fallbacks, batch tests | `docs/generators.md` | M1b |
| **C6** | Enemy/elite/boss stats & timelines, Hearth, puzzle rules, event list, balance targets | `docs/system-contracts.md` C6 | M1a |
| **C7** | Commands, acks, snapshots, compact 20 Hz frames (≤6 KB), reliable events, error codes | `docs/system-contracts.md` C7 | M1a / M2 |
| **C8** | Pure run engine, headless bots/bot policies, manual scheduler, lag/loss harness, E2E fast profile | `docs/system-contracts.md` C8 | M1a |
| **C9** | Screens, map/reward voting UI, HUD, landscape-only phone rooms, touch controls, accessibility, copy | `docs/system-contracts.md` C9 | M3 |

If any earlier wording in this plan conflicts with the contracts, the contracts win (they contain the later user decisions).

**Already settled; not re-opening unless playtests demand it:** stack (TypeScript monorepo, React/Vite/R3F, Fastify/Socket.IO), 2.5D diorama, 20 Hz authoritative simulation, manual hitscan aim with capped lag compensation, shared team boons, 6-room Act Zero structure, 1–4 players incl. solo, procedural zero-asset art/audio, local-first hosting.

**Order of work:** M0 foundations, then the first gameplay code is a tiny 2-player physics/netcode sandbox (move, aim, bump, shove, revive, simulated 120 ms RTT) under C1/C2/C8. Rooms, generators, boons, content, and UI follow only after that sandbox passes its latency checks and feel check. No new open design questions remain; starting balance numbers are expected to move via bot telemetry and playtests.

---

## 11. Confirmed decisions

Confirmed with you on 2026-12-25:

| Decision | Confirmed choice |
| --- | --- |
| **Game concept** | **Grouperer: 1–4 player 2.5D co-op action roguelike.** Lantern map, Attack/Defend/Puzzle/Elite/Boss rooms, manual twin-stick aim, solid bodies, body blocking, dash-shove, funny physics and awards, boss at the end. |
| **Scope** | **Full Act Zero:** 4 normal layers + elite layer + boss (6 rooms, 15–20 min), 2 puzzle variants, 4 normal enemy types, 2 elite boss rooms, 1 final boss, **14 shared boons (13 regular + 1 cursed)**, 1–4 players incl. solo. Est. **15–20 focused days**. |
| **Boons** | **Shared team boons.** Team votes on one of three cards after each cleared normal/elite room (majority + early lock, 20 s deadline); tiers stack; Nanny Lantern is the only aim-assistance powerup; Sibling Rivalry (cursed) is the only source of teammate beam damage. No shop/currency/personal items in v0.1. |
| **Aim & feel** | **Manual aim (mouse / right stick), hold-to-fire hitscan beams** with server lag compensation; no auto-aim except Nanny Lantern; **solid-body collisions** for players/enemies with bonk feedback, body blocking, brace ×2 mass, dash-shove launches, and pinball hits. |
| **Revive & friendly fire** | Reviver may aim/fire while holding revive (stand within 0.4 u; moving cancels). Base lantern beams never hurt allies; the cursed boon **Sibling Rivalry** enables ally beam damage (+30% team beam damage; 50% ally damage, never below 1 HP). |
| **Map & votes** | First layer offers a mix with **at least one Attack node guaranteed**. Votes resolve on all-voted, strict majority early lock, or 20 s deadline; ties use host's recorded vote then seeded coin; single-option gates auto-enter after 3 s. |
| **Quitting & mobile** | Host can **abandon run** from the in-room menu after confirm → lobby, no results, offline players dropped. Phones play rooms in **landscape only** (menus work in both orientations). |
| **Art and audio** | **Fully procedural zero-asset:** low-poly Three.js primitives, lighting, VFX, and synthesized Web Audio SFX; no external models, fonts, textures, or audio files. |
| **Stack** | **TypeScript pnpm monorepo:** React/Vite/R3F web, Fastify + Socket.IO server, shared `sim` + `protocol`, server-only `game`. |
| **Hosting** | **Build local-first and Docker-ready;** provider chosen and deployment done only with your approval. |
| **Title/theme** | Working title **Grouperer**, tagline *"Nobody keeps the fire alone."* Theme: cozy-ominous lantern-bearers vs the Gloom. |
| **License** | Decide before any public release; suggested MIT for code and CC BY 4.0 for original content. Private until then. |

---

## 12. Sources

1. GameDesign.gg — *Co-op Game Design: Playing Together by Design*: https://gamedesign.gg/articles/co-op-game-design
2. GameDesignerX — *Co-op Isn't Single-Player Times Two: Designing for Two to Four Players*: https://gamedesignerx.com/blog/co-op-isn-t-single-player-times-two-designing-for-two-to-four-players
3. GameDesignerX — *Procedural With Intent: What to Generate and What to Hand-Build*: https://gamedesignerx.com/blog/procedural-with-intent-what-to-generate-and-what-to-hand-build
4. Tim Keenan (Game Developer) — *Effective Co-Op Design* (player collisions, feedback, role awards): https://gamedeveloper.com/design/effective-co-op-design
5. Slay the Spire Wiki — *Map Generation*: https://slaythespire.wiki.gg/wiki/Map_Generation
6. teemo.dev — *Brotato: Shop, Economy & Run Structure Reference* (run structure, upgrades, elite/boss waves): https://teemo.dev/game-design/brotato/systems/shop-economy-and-run-structure-reference
7. Zach Simms — *Multiplayer game worlds* (authoritative loop, prediction/reconciliation, interpolation, lag compensation, anti-cheat, transports): https://zachsimms.com/typescript/realtime/game-worlds
8. Pita — *WebSockets vs. WebRTC for browser multiplayer games*: https://pita.sh/blog/websockets-vs-webrtc-for-browser-multiplayer-games
9. Gabriel Gambetta — *Fast-Paced Multiplayer* series: https://www.gabrielgambetta.com/client-server-game-architecture.html
10. React Three Fiber — *Scaling performance*: https://r3f.docs.pmnd.rs/advanced/scaling-performance
11. React Three Fiber — *Introduction*: https://r3f.docs.pmnd.rs/getting-started/introduction
12. Utsubo — *Three.js vs Babylon.js vs PlayCanvas: Which 3D Library Should You Choose in 2026?*: https://utsubo.com/blog/threejs-vs-babylonjs-vs-playcanvas-comparison
13. Three.js documentation: https://threejs.org/docs/
14. Socket.IO — *Emitting events* (acks, volatile events): https://socket.io/docs/v4/emitting-events/
15. Socket.IO — *Middlewares*: https://socket.io/docs/v4/middlewares/
16. Socket.IO — *Rooms*: https://socket.io/docs/v4/rooms/
17. OWASP Cheat Sheet Series — *WebSocket Security*: https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
18. OWASP Cheat Sheet Series — *Input Validation*: https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html
19. OWASP Cheat Sheet Series — *Content Security Policy*: https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html
20. OWASP Cheat Sheet Series — *Session Management*: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
21. Conventional Commits 1.0.0: https://www.conventionalcommits.org/en/v1.0.0/
22. AGENTS.md: https://agents.md/
23. pnpm — *Workspaces*: https://pnpm.io/workspaces
24. Node.js — *Releases* (Node 26 LTS status): https://nodejs.org/en/about/previous-releases
25. W3C — *WCAG 2.2 Quick Reference*: https://www.w3.org/WAI/WCAG22/quickref/
