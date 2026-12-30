# Grouperer — System Contracts (C1–C4, C6–C9)

> **Status:** Locked for v0.1 · **Date:** 2026-12-25
> Companion docs: [`PLAN.md`](../PLAN.md) · [`docs/generators.md`](./generators.md) (contract C5).
> These contracts turn the plan into testable rules. **No application code has been written yet.** Starting balance numbers are explicitly marked as tunable; structural rules (ticks, authority, state transitions) are locked.

## 0. Decisions locked from your answers

| Question | Your choice | Where reflected |
| --- | --- | --- |
| Reviver can aim/fire while reviving? | **Yes — stand and shoot** | C2 §5, C6 |
| Can teammate lantern beams hurt you? | **Only via a cursed boon** — base beams pass through allies; the cursed boon **Sibling Rivalry** enables ally beam damage for +30% team damage | C4, C6 |
| First map layer | Mix of A/D/P with **at least one Attack node guaranteed** on layer 1 | C5 §2.3 (generators doc) |
| Vote resolution | Majority + early lock (all voted or strict majority), else 20 s; ties use host's recorded vote, then seeded coin; solo instant | C3 §4 |
| Quitting early | **Host abandons to lobby** from the in-room menu after confirmation; no results/awards; connected players kept, offline dropped | C3 §6, C9 |
| Mobile room orientation | **Landscape-only rooms**; menus/votes work both orientations; portrait in a room shows a rotate overlay | C9 §6 |
| Everything else | As previously confirmed: Full Act Zero, 14 shared boons (was 13 + new cursed boon), 1–4 incl. solo, TypeScript monorepo, procedural zero-asset, local-first | All |

**Global locked constants:** `TICK_HZ = 20`, `DT = 0.05 s`, input cadence 20 Hz, frame cadence 20 Hz, world plane `x/z` with `y` up for rendering only. All gameplay timers are ticks; only vote deadlines, disconnects/grace, and lifecycle caps are wall-clock server timestamps. All HP and damage are integers; rounding is round-half-up.

---

## C1 — Physics, collisions & body blocking

### 1. Coordinate system and geometry

- 2D world plane `(x, z)`; room bounds are an axis-aligned rectangle `[-halfW, +halfW] × [-halfD, +halfD]` defined in C5.
- Static colliders are **circles**: pillars/rocks and solid objective props (Hearth r 1.1, Obelisk r 0.9, brazier r 0.9). No interior walls, no polygons, no vertical collision.
- Actors are circles: `{ id, kind, x, z, radius, mass, kbX, kbZ, ... }`. IDs are stable integers in deterministic order (players 1–4, enemies from 100 up; tie-breaks use lowest id).
- Out players and spawned telegraphs have no collider. Embers, orbs, pads, sockets are not solid against actors.
- Static geometry used for prediction is identical on client/server via `@grouperer/sim.resolveStatic(pos, radius, roomGeometry)`.

| Actor | Radius (u) | Mass | Notes |
| --- | --- | --- | --- |
| Player | 0.55 | 2.0 × (1 + 0.30 × Big Boots tier) | ×2.0 effective mass when braced; downed players stay solid at base mass (no brace); out players have no collider. |
| Gloomling | 0.55 | 1.0 | Shovable, launchable. |
| Skitter | 0.42 | 0.6 | Shovable, launchable. |
| Spitter | 0.60 | 1.2 | Shovable, launchable. |
| Bulwark | 1.00 | 6.0 | Nudged by shove, never launched. |
| Big Bully | 1.70 | 14.0 | Cannot be held or launched; dash-shove does 6 damage, no push. |
| Big Roller | 1.50 | 12.0 | Dash-shove slows ×0.5 for 1.5 s and deflects by 15°; no launch. |
| The Long Night | 2.20 | 24.0 | Boss; shoves everyone; immune to shove. |

### 2. Bracing

- A player becomes **braced** after **4 consecutive ticks** with `|moveInput| < 0.05`, `speed < 0.2 u/s`, not dashing, and not downed/out. Any other tick resets the counter to 0.
- While braced, effective collision mass is **×2.0** (base 2.0 → 4.0; Big Boots tier II: 3.2 → 6.4). Bracing does not reduce damage (that is Doorstop's job) and does not apply to knockback velocity.
- Consequence: small enemies cannot push a braced player; one braced player (4.0) is slowly nudged by a Bulwark (6.0); two braced players (8.0) in a lane, especially with a pillar/wall behind them, stop a Bulwark. The boss (24.0) shoves everyone.

### 3. Per-tick integration order (normative)

This is the order inside the player/enemy movement-and-collision phase; the full room tick order is in C2 §9.

1. **Compute base velocities.** Players: input/normalized move velocity (5.2 u/s × Big Boots × carrier 0.85; zero while channeling? no — channeling limits displacement, see C2), plus dash velocity if dashing. Enemies: AI desired velocity. Knockback velocity `(kbX, kbZ)` is kept separately and decays every tick: `kb *= 0.85`, zeroed below 0.05 u/s; magnitude clamped to 20 u/s.
2. **Integrate positions** by `(baseVel + kb) × DT`; update `speed` and brace state.
3. **Static collision:** for every actor, resolve against room bounds and static circles with axis clamping and circle push-out (surface distance 0). A dash that collides with static geometry emits a `wall_bonk` event (stat: `wallBonks`).
4. **Actor–actor collision (3 deterministic passes).** Broadphase by `(x,z)` sort or uniform grid; pairs ordered by actor id. For each overlapping pair (excluding out players; including downed players):
   - Let `n` be the unit normal from A to B, `overlap = rA + rB − dist` (>0). If centers coincide, use deterministic `n = (1,0)`.
   - Push apart: `A -= n × overlap × (wA/(wA+wB))`, `B += n × overlap × (wB/(wA+wB))`, where `w = 1/effectiveMass`. Then re-clamp static collision for both.
   - If either actor has knockback/dash-shove velocity, transfer a fraction: the relative normal velocity component `vn = dot((vB−vA), n)`; if approaching (`vn < 0`), apply impulse `j = −(1+e) × vn / (wA + wB)` with restitution `e = 0.15` to knockback velocities only (`A.kb -= n×j×wA`, `B.kb += n×j×wB`). Base input/AI velocities are never modified by impulses.
5. **Downed/out bookkeeping:** after collision, any actor displacement caused this tick updates revive-channel positions; out players are removed from the actor list at the moment bleed-out expires (no collider).
6. **Shove triggers (during step 4 passes):** see §4.

Guarantees after the 3 passes: no actor overlaps static geometry by >0.01 u; no actor ends outside bounds; all actor positions finite. If an actor is trapped between static geometry and another actor, static clamping wins and the other actor is pushed out on the next pass.

### 4. Dash-shove, launches, and pinball

- A player may hit each enemy at most **once per dash** (`dashId` set). Trigger condition: player `dashTicksRemaining > 0` (4 ticks; see C2) and circles touch during an actor collision pass.
- **Shove damage:** `round(10 × shoveDamageMult)` to the enemy (never to players). **Shove impulse speed:** `11.0 × shoveForceMult × 1/(1 + targetMass/4)` u/s along the dash direction, added to the target's knockback velocity (capped at 20).
  - Launch threshold: enemies of kind Gloomling/Skitter/Spitter (mass ≤ 1.2) that receive shove speed ≥ 5.0 u/s become **launched**. Bulwark/elites/boss never launch; Big Roller uses the deflect rule; Big Bully/boss take damage only.
- **Launched state:** lasts up to **24 ticks (1.2 s)**, or ends after **2 pinball hits**, on becoming downed/dead, or when knockback speed drops below 1.0 u/s. While launched: AI is suspended, movement is knockback velocity only; collisions with other enemies (not yet hit by this launch) deal **8 damage** to the struck enemy, **3 damage** to the launched enemy, emit a `pinball_hit` event, increment the shover's `pinballHits` stat, and count one hit. Launched enemies colliding with standing players apply `4 u/s` knockback, no damage, and do not consume a pinball hit. Launched enemies can be hit by beams/shoves normally. A launched enemy is removed from the launched state when its source dies? No — it keeps its last `launchedBy` credit.
- **Launch cap:** at most 12 launched enemies at once; shoves on further enemies still deal damage/knockback but do not launch.
- **Player knockback:** Bulwark slam 6 u/s, Big Bully charge 10, boss stomp 9, Big Roller contact 8, Bean Dinner 7, launched-enemy bump 4. Knockback is added to `kb`, does not interrupt firing, and resets bracing on the next tick (speed ≥0.2).
- **Player–player:** no damage; if relative approach speed ≥ 2.0 u/s and both standing, emit `bonk` (per-pair cooldown 0.5 s). Credit `friendlyBumps` to the player whose velocity toward the other is larger (tie: lower id). Downed players are pushed silently (no bonk stat).
- **Wall bonk:** any tick of a dash where the player's static push-out is > 0.02 u emits one `wall_bonk` per dash (stat `wallBonks` +1, one per dash).

### 5. Damage interceptions and states

- **Enemy orbs** hit the first player circle they touch, standing or downed? Downed and out players are ignored by orbs (orbs pass through them); standing players block them. On contact the orb is consumed. If the player has active i-frames, emit `orb_blocked` and deal 0 damage; otherwise apply damage and the standard damage pipeline. A player behind the blocker takes no damage.
- **Dash i-frames** (5 ticks from dash start) make the player invulnerable but still solid: orbs are consumed for 0 damage; melee/slam/charge hits deal 0 damage and apply no knockback.
- **Invulnerability sources:** post-hit 0.35 s (7 ticks), dash i-frames (5 ticks), revive (1.5 s = 30 ticks), room-clear/room-intro (20 ticks). Multiple sources overlap; track as max remaining ticks.
- **Downed/out:** a standing player reaching 0 HP becomes downed (bleed-out 25 s = 500 ticks, revive progress 0, ember dropped, channeling cancels). Downed players remain solid with base mass, can crawl, cannot fire/dash/interact, and are ignored as targets and by orbs/AoE damage. When bleed-out expires they become **out**: collider removed immediately, avatar hidden by VFX, untargetable, until room clear.
- **Damage application order (normative):**
  1. If target dead/downed/out or invulnerable → no change (emit miss/immune if relevant).
  2. Compute raw damage; for players, apply Doorstop if braced ≥8 ticks (`× (1 − 0.20×tier)`); `Sibling Rivalry` ally-beam damage uses its own 50% factor (C4) but otherwise goes through this same pipeline.
  3. `hp = max(0, hp − dmg)`. If hp becomes 0 → downed transition. Any positive damage to a standing player drops a carried ember and resets their revive channel (they are likely knocked/moved; if still within 0.4 u and holding Interact, the channel resets to 0 and may restart next tick if still downed target exists — define: taking damage resets revive progress contributions of that reviver to 0 and sets a 0.3 s re-channel lock for that reviver).
  4. Ally beam damage (`Sibling Rivalry`): applied only to **standing allies** (not self, not downed/out) after the full standard pipeline; clamp so it can never reduce a player below **1 HP** (apply `min(dmg, max(0, hp − 1))`); if the clamped damage is 0, no hit/damage event and no ember drop.

### 6. Collision event taxonomy

| Event | Trigger | Stat / credit | Limit |
| --- | --- | --- | --- |
| `bonk` | Two standing players approach at ≥2.0 u/s | +1 `friendlyBumps` to the faster approacher (lower id tie) | Once per player pair per 0.5 s |
| `wall_bonk` | Active dash collides with bounds/pillar/prop | +1 `wallBonks` to that player | Once per dash |
| `shove` | Dash touches an enemy | Damage; sets `lastShover`; launches if threshold | Once per enemy per dash |
| `launch` | Enemy enters launched state | `shoves` count for shover | Max 12 concurrent launched |
| `pinball_hit` | Launched enemy collides with another enemy | 8 dmg to victim, 3 to self; +1 `pinballHits` to `launchedBy` | 2 per launch |
| `bonk_orb` | Standing player overlaps enemy orb | Damage or 0 if i-framed; orb consumed | Orb removed |
| `doorstop_block` | Standing still braced damage reduced by Doorstop | Tracks `stationaryDamageBlocked` for award | — |
| `hearth_hit` | Enemy damages Hearth | Hearth HP −dmg, event | — |

### 7. Acceptance tests (C1)

- Random-input property tests: 2,000 ticks never leave bounds, never overlap static circles >0.01 u, all positions finite, speed ≤ max(6.24, 20).
- Braced player effective mass test; one braced vs Bulwark is displaced; two braced players in a pillar gap hold a Bulwark for 5 s with Hearth damage 0; moving breaks brace; boss pushes both.
- Shove triggers once per enemy per dash; launch only for small enemies; pinball damage/credit/hit cap; Bulwark not launched; Big Roller deflect/slow; Big Bully/boss no push.
- Orb body-block: friend behind takes 0; dashing i-frame blocks for 0; downed/out players don't block.
- Ally beam damage never takes an ally below 1 HP and is absent without Sibling Rivalry.
- Golden deterministic scenario hashes for a scripted collision/shove/pinball run.

---

## C2 — Input, aiming, abilities & netcode contract

### 1. InputFrame

```ts
type InputFrame = {
  seq: number;       // safe integer, starts at 0 per input epoch; strictly increasing
  moveX: number;     // finite, clamped [-1, 1] per axis; magnitude normalized if > 1
  moveY: number;
  aimX: number;      // finite, clamped [-1, 1]; normalized server-side; (0,0) keeps facing
  aimY: number;
  fire: boolean;     // held
  dash: boolean;     // pressed this input tick (edge)
  interact: boolean; // held
  viewTick: number;  // safe int >= 0; server clamps to [tick - 5, tick]
};
```

- Strict object: reject unknown keys, non-finite numbers, non-booleans, out-of-range seq/viewTick, non-integer seq/viewTick. Move vectors clamp/normalize; aim vectors clamp/normalize (if resulting length < 0.001 → zero → keep facing).
- **Input epoch:** the server keeps a monotonic `inputEpoch` per room and sends it in frames. Epoch increments when a room transitions intro→active, when a socket reattaches to a player, and when a new room starts. On a new epoch the client clears pending inputs and resets `seq = 0`; the server clears that player's queue and sets `lastReceived = lastApplied = -1`. Frames with an older epoch are ignored by the client.
- **Queue / sequencing (server, per player):** accept a frame only if `seq > lastReceived`; drop if `seq > lastReceived + 8` (banking); enqueue while `queue.length < 4`, otherwise drop and count `queueOverflow`. Each tick consumes **at most one** queued frame; if empty, the player gets a neutral idle input (zero move, no edge buttons, fire/interact false). Frames dropped by rate limiting simply create a gap in applied inputs; later seqs are still accepted if within the lead window.
- **Rate limit:** token bucket 35 frames/s, burst 40; over-limit frames dropped and counted. After 60 dropped/violation frames within 10 s, disconnect the socket with `RATE_LIMITED`. Non-input command limit: 10/min per session.
- **Intro:** inputs are not accepted during room intro (2.0 s = 40 ticks). The input epoch increments and the client begins sending when the first `intro→active` frame arrives.

### 2. Client input sampling

- Fixed 20 Hz accumulator inside the client frame loop: add clamped frame `dt`; while accumulator ≥ 50 ms: sample state, assign next `seq`, predict locally, send, subtract 50 ms; cap 3 samples per render frame. Input cadence is independent of display FPS.
- Target render tick for `viewTick` = latest received frame tick − 2 (100 ms interpolation delay), clamped to ≥0. `viewTick` is sent as an integer.
- On tab hidden/blur: clear held keys/stick state and stop sampling; server idles. On return, resume sampling on the next frame with the current epoch/seq.

### 3. Aiming

- **Desktop:** `pointermove` tracking on window. Project the latest pointer client position through the active camera onto plane `y = 0` using a ray-plane intersection (via `THREE.Raycaster` or equivalent math from the same camera). If the pointer has never been valid, aim = facing. If the projected point is within 0.25 u of the predicted player, keep facing. Otherwise aim direction = normalize(point − predictedPlayerPosition). Restrict the aim point to `[-halfW−1, halfW+1] × [-halfD−2, halfD+1]` so off-room cursor positions still yield sensible directions. A crosshair marker is drawn at the projected aim point; the native cursor stays visible; no pointer lock.
- Firing input: LMB down over the game surface (or continuing a held LMB from the game surface) sets `fire = true`; mouseup/blur clears it. The help overlay (Esc) sends neutral inputs while open; the simulation continues.
- **Touch:** left half of the screen = move stick (origin at touchstart; radius 56 px; dead zone 0.15). Right half = aim stick: when active and outside dead zone, `aim = normalized stick vector` and `fire = true`; releasing stops firing and keeps facing. The knobs are rendered at touch positions. Dash and Interact are buttons tracking their own pointer IDs; Interact is held. Multi-touch uses pointer capture per pointerId; sticks ignore touches that begin on buttons. `touch-action: none` only on the game surface.
- **Keyboard:** WASD + arrows = move (W/Up = −z, S/Down = +z, A/Left = −x, D/Right = +x); Space = dash edge; E = interact held. Clear all keys on blur/visibilitychange. Prevent default scrolling for arrows/Space while the game surface has focus. No keyboard-only aiming; mouse is required on desktop. No gamepad in v0.1.
- **Facing:** initial facing `(0, −1)`. Every tick with nonzero aim input, `facing = aim` (normalized). Zero aim keeps facing. Move input does **not** change facing. Dash with `|move| ≥ 0.2` uses move direction; otherwise uses facing.

### 4. Firing and cooldown cadence (exact)

- Per player `fireCooldown` (seconds, float, starts 0). Exact tick algorithm, in this order, on each active tick:
  1. If `fireCooldown > 0`: `fireCooldown = max(-DT, fireCooldown − DT)` (it may land on 0 or on a small negative remainder).
  2. If `fireCooldown <= 0`: if the player can fire (standing, not dashing, not carrying an ember, not downed/out, room active) **and** `input.fire === true`: fire one volley and set `fireCooldown += interval`; otherwise set `fireCooldown = 0` (no banked shots).
  - `interval = 0.30 / (1 + 0.12 × Hot Hands tier)` seconds. At most one volley per tick. Firing happens after movement/timers and before enemy damage resolution.
- Base interval 0.30 s fires every 6 ticks. Hot Hands tiers produce intervals 0.2679 / 0.2419 / 0.2206 s; adding the interval to the carried negative remainder yields cadences of 6,5,6,5,… ticks (long-run 5.36 / 4.84 / 4.41 ticks per shot). Tests simulate 100 shots and assert the shot count and each interval sequence.
- **Volley:** center aim = input aim (or facing if zero). Apply Nanny Lantern (C4) to center aim; then apply Twin Wick spread: beam offsets evenly from `−5°×(beamCount−1)` to `+5°×(beamCount−1)` (2 beams at ±5°; 3 beams at −10°, 0°, +10°). Each beam is a hitscan with range `11 × rangeMult`, half-width `0.175 × widthMult`, damage `round(14 × damageMult)` (then ally rule if applicable), pierce = Skewer tier. Each beam is resolved independently; multiple beams may hit the same enemy.
- **Hitscan resolution (per beam):**
  1. Ray origin = shooter's authoritative position at the firing tick; direction = final beam direction (unit).
  2. Find the nearest static-circle or bounds intersection along the ray; `tMax = min(range, staticDistance)`.
  3. Enemy candidates: entities alive at the current tick (downed/out players excluded; enemies that died earlier in this tick are excluded), positioned at the `clampedViewTick` history snapshot. Enemies alive now but not present in history snapshot (spawned after viewTick) use their spawn position at the current tick (cannot be hit earlier than they existed? simplify: they are skipped by rewind and tested at current position; document in code). Sort hits by distance; keep up to `1 + pierce` nearest hits; each beam stops at `tMax` or after `1 + pierce` hits.
  4. Apply damage in hit order to live enemy entities; emit event `beam { shooterId, beamIndex, from, to, hits:[{enemyId, x, z}], blocked: boolean }` and `hit`/`kill` events. Do not apply damage to enemies already dead earlier in the tick.
  5. With Sibling Rivalry, before or alongside enemy hits, test the same ray against **standing ally** circles at their **current** positions (no rewind): all allies intersected along the ray up to `tMax` take ally damage (50% of beam final damage, min 1, clamped to leave ≥1 HP) subject to i-frames; allies do **not** consume pierce or stop the beam. Nanny Lantern target selection still considers enemies only.
- **Enemy target history:** server keeps a ring buffer of the last 8 ticks of every enemy's `{id, x, z, radius, alive}`. `viewTick` is clamped to `[tick − 5, tick]`; the nearest recorded tick ≤ clamped viewTick is used (history is recorded every tick). A `viewTick` far in the past yields max rewind, never more.
- **Cosmetic client shots:** the client draws an immediate provisional center tracer and muzzle flash/cooldown pip; authoritative beam endpoints, hits, damage numbers, and hit markers come from server events. `viewTick` means the server validates against what the shooter rendered; hits still resolve on the server's current tick.

### 5. Abilities and conflicts

| Ability | Rules |
| --- | --- |
| **Dash** | Edge-triggered by `dash`; allowed if `dashCooldown === 0`, standing, not in intro; no firing during the 4 dash ticks. Costs: 4 ticks at 14.4 u/s along dash direction (2.88 u total), static collision slides, i-frames for ticks 0–4 (5 ticks, 0.25 s). Cooldown set to 44 ticks (2.2 s) at start. Shove per C1. Allowed while carrying an ember. Triggering a dash while channeling a revive is allowed and immediately cancels it via displacement. |
| **Revive** | Hold Interact within 2.2 u of a downed ally, standing, not downed/out, not carrying? (carrying is allowed). Each reviver has a channel anchor (position when the channel started; a reviver contributes only while `interact` held, within 2.2 u of target, within 0.4 u of their anchor, not downed, no re-channel lock). Progress is per downed target: while ≥1 valid reviver contributes, progress += DT; with none, progress resets to 0 (no decay). Two revivers do not stack speed. At progress ≥ `2.5 × (1 − 0.25 × Helping Hands tier)` s: revive completes; target stands with `round(maxHp × (0.50 + 0.10 × tier))` HP, i-frames 30 ticks (1.5 s), progress cleared. Reviver may aim and fire while channeling. Taking damage resets that reviver's contribution and applies a 0.3 s (6 ticks) re-channel lock. Releasing Interact, moving >0.4 u from anchor, being knocked beyond 0.4 u, being downed, or target no longer downed cancels/reset as defined. |
| **Interact priority** | Evaluated every active tick while `interact` is held, in this order: (1) if carrying an ember and within 1.6 u of its matching socket → deposit. (2) else if a downed ally is within 2.2 u → contribute revive to the nearest such ally (ties lowest player id). (3) else if not carrying an ember and an ember is within 1.4 u and not pickup-locked → pick it up. A single Interact press cannot deposit and pick up on the same tick; deposit takes precedence. |
| **Ember carrying** | Carrier move speed ×0.85; cannot fire; can dash (shove works); can revive. On taking positive damage (after i-frames/Doorstop, including ally beam damage) the ember drops: position = carrier's position, roll direction = normalized horizontal direction from damage source to carrier (if no source, opposite facing; if zero, (0,1)), roll 2.5 u at 7.14 u/s for 0.35 s (7 ticks), stops early at static circles/bounds, pickup lock 0.6 s. Downed/out carriers drop automatically. |
| **Downed** | Can crawl at 1.2 u/s using move input; cannot fire, dash, interact; solid; ignored by enemies/orbs/AoE; bleed-out 25 s. Any tick taking damage? No damage can be applied to downed players by any source (ally beams skip downed). |
| **Out** | At bleed-out 0: collider removed, untargetable, no input. Returns at room clear. |
| **Room-clear recovery** | On clear, before the 1.2 s cleared phase: standing players heal `round(maxHp × (0.15 + 0.12 × Second Helpings tier))` (cap maxHp); downed/out players are placed at their spawn slot with `max(1, round(maxHp × 0.35))` HP, standing, i-frames 20 ticks, bleed/revive cleared; all projectiles/telegraphs removed; ember carry states cleared. |
| **Start of room** | 40-tick intro (inputs closed, actors static, 20-tick spawn i-frames applied when active begins); at tick 40 active begins, input epoch increments, enemy batch schedules use tick relative to active start (tick 0). |

### 6. Client prediction, reconciliation, interpolation

- **Predict own player:** on each 20 Hz sample, apply `sim.stepPlayer` (input/dash/static geometry/boons that affect movement: Big Boots speed, ember carry speed) from the current predicted state; store pending `{seq, input}`. Server-side actor collisions and knockback are not predicted. 
- **On `game:frame` for the current epoch:** drop pending inputs with `seq ≤ ack`; base = authoritative self state from the frame (position, dash/i-frame timers, carried/revive flags as needed for movement); replay remaining pending inputs through `sim.stepPlayer`; let `corr = replayed − previouslyRenderedPrediction`; add `corr` to a render offset that decays exponentially (half-life 35 ms). If `|corr| > 0.75 u` or the frame's dash state disagrees with prediction (server rejected a dash), snap (render offset = 0) and continue from corrected state. Stale/other-epoch frames ignored.
- **Render remote entities:** buffer frames in a 16-tick ring; render tick = `latestTick − 2`. Interpolate player/enemy/projectile positions linearly between the frames bracketing render tick. Discrete fields (FSM state, telegraph, HP, status) use the lower frame; telegraph/windup progress is computed from `windupEndTick − renderTick`. If no bracketing lower frame exists, hold the latest; if starved for >150 ms, hold the last pose (no long extrapolation). FX events play on arrival at current time, not delayed to render tick.
- **Tick/clock:** no wall-clock sync for gameplay. Vote/countdown deadlines arrive as server timestamps plus `serverNow`; the client computes an offset once per snapshot and renders countdowns.

### 7. Input/aim/netcode acceptance tests

- Input schema fuzz: malformed/NaN/out-of-range/unknown keys rejected; queue/seq/lead/rate tests; input epoch resets on reconnect/room start.
- Cooldown cadence exact for tiers 0–3 (shot times, no banked shots); dash exact 4 ticks/2.88 u/5 i-frames/44 cooldown; cannot fire during dash; ember carrier cannot fire; revive allows fire.
- Revive cases: anchor 0.4 u, release, target out/downed/revived, two revivers no stacking, damage resets + 0.3 s lock, Helping Hands timings and HP rounding.
- Interact priority cases; ember drop/roll/lock/stop-at-wall; carrier 0.85 speed.
- Hitscan tests at 0/60/120/180 ms RTT: hits match the shooter's `viewTick` view, viewTick clamp, pillar blocking, pierce ordering, Twin Wick spreads, Nanny tiers 1/2, Sibling Rivalry ally damage + 1-HP clamp + no pierce consumption.
- Reconciliation convergence under simulated RTT/jitter/loss; snap threshold; interpolation buffer starvation; cosmetic-shot queue.
- Golden input→state transcript for a scripted 20-tick aiming/dashing/reviving run.

---

## C3 — Run, phases, votes & lifecycle

### 1. Room phases and player roles

- `RoomPhase = "lobby" | "map" | "room" | "reward" | "results"`. Room sub-phase in `room`: `intro` (40 ticks) → `active` → `cleared` (24 ticks) | `failed` (24 ticks). All room-phase timers tick inside `game.stepRoom`; map/reward/results/lobby transitions are command- or deadline-driven.
- `playerId` is a server-generated opaque id (UUID or 16-hex) tied to a session. Room roster max 4, join order preserved (`joinedAt`/sequence). Host = earliest-joined **connected** player (recomputed immediately when host disconnects; original host does not regain on reconnect).
- Player color/symbol assigned at join from fixed slots 0..3: colors `teal, coral, gold, violet`; symbols `circle, triangle, diamond, square`; freed on leave; retained across reconnect.
- Run start (`game:start`, host, lobby, 1–4 connected): prune offline lobby players, assign new `runSeed`, generate map, reset run stats, set all players `hp=100, status=up`, boons empty, phase = map. No new joins after start (`RUN_IN_PROGRESS`); reconnects allowed.

### 2. Phase state machine

```text
lobby ──game:start──► map ──(vote resolved | single-option countdown ends / host skips)──► room(intro→active)
  ▲                    ▲                                                                     │
  │                    │                                        cleared + not boss ──► reward ─┘ (then map)
  │                    │                                        cleared + boss ──► results(victory)
  │                    └──────────────────────────────────────── failed ──► results(defeat)
  └──game:toLobby / run:abandon / all-disconnect abandon / idle-room abandon── ...
results ──game:rematch──► map (new seed, same connected players)     results ──game:toLobby──► lobby
```

- **map entry:** `currentNodeId = null` at run start; reachable = layer 1 nodes. If `reachable.length > 1`, open a 20 s map vote. If `reachable.length === 1` (boss after elite), no vote: set `singleOption = { nodeId, deadlineMs = now + 3000 }`; host may `map:enter`; when the deadline passes, auto-enter. A resolved vote or countdown expiry starts the room: generate `RoomSpec` with `playerCount = connectedCount`, assign `currentNodeId`, phase = room, runner starts at intro.
- **room intro (40 ticks):** actors at spawn, no enemies active, no input accepted. At tick 40: active begins, epoch increments, schedule tick 0.
- **room active:** C6 rules. On clear: apply room-clear recovery; enter `cleared` (24 ticks; inputs neutral, actors frozen, no damage, FX allowed). At the end of `cleared`: stop runner. If the cleared node is the boss → results (victory, reason `boss_defeated`, no reward). Else → reward phase, generate boon offer for `(runSeed, nodeId, roomType, boons)` (elite rooms use elite guarantee).
- **room failed:** detected on a tick (all players down/out, Hearth 0, or hard cap); enter `failed` (24 ticks); at end stop runner → results (defeat, reason `wipe` | `hearth_destroyed` | `time_cap`).
- **reward:** 3 cards; same 20 s vote rules. On resolution, increment that boon's tier (cap), apply immediate effects (Hearty Stew max/current HP; modifiers recompute), phase = map. This map step has outgoing nodes from the just-cleared node. (After layer 4 → two elite nodes, vote; after elite → boss node, single-option countdown; after final boss there is no reward.)
- **results:** computed in the same transition that ends the cleared/failed countdown. Host actions: `game:rematch` (connected players 1–4; offline players dropped from roster; new runSeed; phase=map) or `game:toLobby` (connected kept in lobby; offline dropped; run cleared). Non-host `room:leave` is allowed in results (remove from room; host migrates if needed).
- **On run start, rematch, toLobby, abandon:** the input epoch is reset when the next room starts; pending inputs/queues cleared; per-player input state reset.
- **No phase skipping:** every command is phase-guarded. Invalid commands return `INVALID_PHASE`/`NOT_HOST`/`INVALID_OPTION` etc. with no state change.

### 3. Vote model

```ts
type Vote = {
  id: string;                     // unique per vote phase, e.g. "map:L1" / "reward:n3-1"
  kind: "map" | "reward";
  options: string[];              // node ids (outgoing, sorted by col) or boon ids (offer order)
  votes: Record<playerId, string>;
  openedAtMs: number; deadlineMs: number; // deadline = opened + 20_000
  resolved?: { choice: string; reason: "all_voted" | "majority" | "plurality" | "host_tiebreak" | "seeded_tiebreak" | "no_votes_seeded"; lockedAtMs: number };
};
```

- **Cast:** `vote:cast { voteId, option }`; requires current phase map/reward with an open vote matching `voteId`, option ∈ options, player connected in room. One vote per player; later calls before resolution replace that player's vote. Invalid/closed → error. Each call re-evaluates resolution.
- **Eligible voters:** connected players in the room at evaluation time. Disconnected players' earlier votes remain counted (and visible) but they are not counted in "all connected voted" or the majority denominator. On reconnect they may change their vote while the vote is open.
- **Resolution evaluation (in order):**
  1. If no eligible voters → wait for deadline/abandon; (all-disconnected timer handles abandonment).
  2. **All voted:** every connected player has cast a vote → choose plurality (most votes; ties resolved by step 3).
  3. **Strict majority:** if some option has `count > connectedCount / 2` → resolve that option immediately (`reason: "majority"`).
  4. Otherwise wait. At `deadlineMs`: count votes; top-voted option(s) win (`plurality`); if tied, choose the option that the **current host's recorded vote** selected if it is among the tied options (`host_tiebreak`); else choose a tied option uniformly with the seeded stream `tie:${voteId}` (`seeded_tiebreak`); if zero votes, choose among all options with the same seeded rule (`no_votes_seeded`). If connectedCount is 1 and that player has voted, step 2 resolves immediately.
  5. `resolved` is final; late votes error `VOTE_CLOSED`; no vote fields change afterward.
- The vote result is applied immediately on resolution (map → room entry; reward → apply boon + map). If the seat host changes mid-vote, later tie-breaks use the new host's recorded vote.
- Deadlines are checked by a RoomService timer and on every relevant event; tests inject a fake clock. Deadline values are absolute server epoch ms.

### 4. Room lifecycle, disconnects, abandonment, host powers

- **Lobby:** `room:create/join` allowed (capacity 4, unique names case-insensitive, valid names per C7). Disconnect: mark offline; keep 60 s then remove; host migrates immediately. `lobby:kick { playerId }` host-only, lobby only; kicked session loses membership and returns to landing (may join another room). `room:leave` removes the player immediately (host migrates if needed; host leaving transfers host before removal; last player leaving destroys room after removal? If empty, room becomes closed/expired immediately).
- **Room runtime disconnect:** mark player `connected=false`; avatar remains in the room, input queue ignored/cleared; host migration if needed; no abandon while ≥1 connected. If connectedCount hits 0 in any run phase, start a 20 s abandon timer; if any player reconnects before it expires, cancel it. On expiry: clear run, phase = lobby, remove offline players, retain connected players (none at that moment); room persists 60 s then expires.
- **Reconnect:** an existing roster player (including during run/results) attaches on socket connect; epoch increments; snapshot + current frame (if room live) sent. If the room is in lobby and player was removed after the grace, they are not a member (must rejoin). Reconnect during `room` active: they resume at their avatar's current state (possibly downed/out), inputs open. If the room was still in intro/cleared/failed, inputs open only at active start.
- **New joins:** rejected for any phase other than lobby (`RUN_IN_PROGRESS`), including map/reward/results. Join with wrong/expired code → `ROOM_NOT_FOUND`; full → `ROOM_FULL`.
- **Host migration:** new host = connected player with smallest join sequence. Host powers in v0.1: `lobby:kick`, `game:start`, `map:enter` (skip 3 s single-option countdown), `run:abandon`, `game:rematch`, `game:toLobby`. No host override of votes.
- **Host abandon (user decision):** `run:abandon {}` host-only, allowed in map/room/reward phases (including while runner live). Immediately: stop runner, discard run state/map/boons/stats/offers without results, remove offline players, keep connected players in the room, phase = lobby (host stays host). The client shows a confirmation dialog before sending; the server command itself is immediate (no second confirm flag required). Not allowed in lobby/results (`INVALID_PHASE`).
- **`room:leave {}`:** allowed in lobby (any member) and results (any member); not allowed in map/room/reward (`INVALID_PHASE`) — non-host players who must leave simply disconnect; the host can abandon. In results, a leaving host migrates host to the earliest-joined remaining connected player; if no one remains, room closes.
- **Rematch:** host-only in results with 1–4 connected players; offline players removed from roster; new seed, fresh map, hp reset, boons cleared, stats cleared, phase = map.
- **Hard caps:** run duration > **45 min** → failure transition (`time_cap`); live room with zero accepted player inputs (all connected players) for **5 min** → abandon to lobby (even if connected); idle room in lobby/results with no activity for 2 h → expire (cleanup sweep). Per-session expiry 24 h (socket auth fails after expiry; reconnect requires new session).
- **Server restart:** in-memory rooms/runs lost; documented.

### 5. Results payload

`Results = { outcome: "victory" | "defeat"; reason: "boss_defeated" | "wipe" | "hearth_destroyed" | "time_cap"; durationMs; roomsCleared; seed; boons: {id,tier}[]; team: { kills, revives, downs, shoveLaunches, pinballHits, friendlyBumps, wallBonks, hearthDamageTaken }; players: [{ playerId, name, color, symbol, stats: { kills, damageDealt, revives, downs, pinballHits, friendlyBumps, wallBonks, stationaryDamageBlocked }, awards: Award[] }] }`.

Awards per player: at most one instance each; assigned to the highest stat if > 0 (ties: lowest player id); no award if the max is 0. Titles/quips fixed:
- **Doorstop of the Year** — highest `stationaryDamageBlocked` (damage absorbed while braced with Doorstop; if no Doorstop, 0).
- **Pinball Wizard** — highest `pinballHits`.
- **Best Supporting Actor** — highest `revives`.
- **Wall Inspector** — highest `wallBonks`.
- **Trip Hazard** — highest `friendlyBumps`.
Team stats always shown; awards cosmetic.

### 6. Acceptance tests (C3)

- Exhaustive phase-transition tests (valid + invalid commands at every phase), including grant of `run:abandon` only in run phases and host-only.
- Vote tests: all-voted, majority early lock (3/4, 2/3, 1/2), plurality at deadline, host-vote tiebreak, host disconnected changes tiebreak, no-votes seeded pick, vote changes, closed votes, vote after disconnect/reconnect, solo instant, all options validation. Seeded tie results deterministic.
- Single-option countdown auto-entry and host skip; reward→map transitions after each layer; elite rare guarantee; boss results bypass reward.
- Disconnect/reconnect during every phase (intro/active/cleared/failed/map/reward/results) and during votes; 20 s abandonment cancel/expiry; room removal on rematch; offline drop; host migration.
- Hard caps: 45 min run, 5 min zero-input abandonment (fake clock); 2 h room expiry.
- Fuzz event sequences: no unhandled state; version increments; snapshots never expose inconsistent phase.

---

## C4 — Boons & `TeamModifiers`

### 1. Model

- Boons are **team-wide**, persist for the run, and have tiers. `ownedBoons: Record<BoonId, number>` (tier ≥1). `computeTeamModifiers(ownedBoons)` returns a frozen object; all gameplay reads modifiers from it (never ad-hoc `if (boon)` checks in physics/AI). Immediate boon application (Hearty Stew HP) is an explicit effect function called only when a reward resolves.
- **14 boons total:** 10 Common, 3 Rare, 1 Cursed (Sibling Rivalry, enabled by user decision). Max 5 picks per run (after 4 normal rooms + elite). Boons reset on rematch.
- Rarity weights for offers: Common 3, Rare 1, Cursed 1. Reward offers: 3 distinct eligible boons (`tier < maxTier`), deterministic stream `reward:${nodeId}`. Elite rooms (layer 5) require at least one non-common (Rare or Cursed) if any eligible; if the weighted sample has none, replace the last selected Common with a seeded uniform pick among eligible non-commons. With 14 boons and 5 picks, ≥9 boons remain eligible at every offer; assert ≥3. Boss rooms do not generate offers.
- Cards show current owned tier → tier after pick, computed description, rarity, flavor. Descriptions generated by data templates and covered by golden tests.

### 2. Boon table (numeric rules are normative; all values are starting balance)

`baseHP=100`, base move 5.2 u/s, base interval 0.30 s, base beam 14 dmg / 11 u / width 0.35 u, base shove dmg 10 / force 11.0, base revive 2.5 s, base room-clear heal 15% max HP (tuned in `balance.ts`, F-059).

| Boon | Rarity | Max tier | Modifiers at tier `t` |
| --- | --- | --- | --- |
| **Sharp Wick** | Common | 3 | `damageMult += 0.15 × t` |
| **Hot Hands** | Common | 3 | `fireInterval = 0.30 / (1 + 0.12 × t)` |
| **Long Reach** | Common | 2 | `rangeMult = 1 + 0.15 × t`; `widthMult = 1 + 0.10 × t` |
| **Hearty Stew** | Common | 3 | `bonusMaxHp += 20 × t`; on each pick: every player's maxHp increases by 20 and every standing player heals 20 (cap maxHp); downed/out players' current HP unchanged |
| **Second Helpings** | Common | 2 | `roomClearHealPct = 0.15 + 0.12 × t` |
| **Big Boots** | Common | 2 | `moveSpeedMult = 1 + 0.10 × t`; base collision mass ×(1 + 0.30 × t) (brace then ×2.0) |
| **Shoulder Pads** | Common | 2 | `shoveForceMult = 1 + 0.35 × t`; `shoveDamageMult = 1 + 0.50 × t` |
| **Doorstop** | Common | 2 | `bracedDamageTakenMult = 1 − 0.20 × t` when braced ≥ 8 consecutive ticks (C2/C1 definition) |
| **Helping Hands** | Common | 2 | `reviveTimeMult = 1 − 0.25 × t` (2.5 s → 1.875 / 1.25 s); `reviveHpPct = 0.50 + 0.10 × t` |
| **Skewer** | Common | 2 | `pierce = t` |
| **Nanny Lantern** | Rare | 2 | t=1: center aim bends toward nearest enemy within 4.0 u perpendicular distance of the aim ray and within beam range, max 35°. t=2: center aim targets the nearest enemy within beam range regardless of input aim (ties lowest entity id); no target in range → input aim. Never fires without `fire` input. Applied to center aim before Twin Wick spread. |
| **Twin Wick** | Rare | 2 | `beamCount = 1 + t`; beams fan evenly from −5°(beamCount−1) to +5°(beamCount−1) around final center aim; each beam resolves independently |
| **Bean Dinner** | Rare | 1 | `damageMult += 0.20`; on each dash start emit a 2.5 u radius puff from the player's position: applies 7 u/s knockback (mass-scaled by `1/(1+mass/4)`, capped) away from the player to every other actor (standing/downed players and enemies), no damage; source excluded; out players unaffected; once per dash; Big Bully/boss resist ×0.1 |
| **Sibling Rivalry** *(cursed)* | Cursed | 1 | `damageMult += 0.30`; `allyBeamDamagePct = 0.50`; `friendlyFireEnabled = true`: beams also hit standing allies along the beam path for 50% of the beam's final damage (round half up, minimum 1), clamped so ally HP never drops below 1. Allies do not block the beam or consume pierce. Standard i-frame/Doorstop/ember-drop pipeline applies; invulnerable allies take 0. Nanny aim selects enemies only. |

**Derived values:** `damage = max(1, round(14 × (1 + 0.15×SharpWick + 0.20×BeanDinner + 0.30×SiblingRivalry)))`; ally beam damage = `max(1, round(damage × 0.50))`, clamped to leave ≥1 HP. `maxHp = 100 + 20×HeartyStew`. `fireInterval` is used with carry-over remainder per C2 §4. `shoveSpeed = 11.0 × shoveForceMult / (1 + targetMass/4)`; `shoveDamage = max(1, round(10 × shoveDamageMult))`. Bean Dinner puff speed on target = `7.0 / (1 + targetMass/4)` (0.1× for Bully/boss). All fractions round half up.

### 3. TeamModifiers shape (single source of truth)

```ts
type TeamModifiers = Readonly<{
  damageMult: number; fireInterval: number; rangeMult: number; widthMult: number;
  beamCount: number; pierce: number; nannyTier: 0|1|2; friendlyFireEnabled: boolean; allyBeamDamagePct: number;
  bonusMaxHp: number; roomClearHealPct: number; moveSpeedMult: number; massMult: number;
  shoveForceMult: number; shoveDamageMult: number; bracedDamageTakenMult: number;
  reviveTimeMult: number; reviveHpPct: number; beanDinner: boolean;
}>;
```

- `computeTeamModifiers` is pure and exhaustively unit-tested across all tier combinations (sample + property checks for bounds).
- Offer/pick tests lock descriptions to computed numbers.

### 4. Acceptance tests (C4)

- Golden table for every boon tier and representative combinations (damage, interval, beam count, ally damage, HP, shove speed/damage, revive time/HP, mass, room-clear heal).
- Sibling Rivalry: ally hit damage + 1 HP clamp (ally at 2 HP hit for 15 stays at 1), no hit on downed/out allies, i-frame immunity, ember drop on ally damage, no friendly damage without the boon, beams not blocked/pierce unaffected, Nanny II ignores allies, Twin Wick spread can hit multiple allies.
- Nanny × Twin Wick: tier II center aim targets nearest; off-center beams fan and are not auto-targeted. No target in range keeps input aim.
- Offer determinism, exclusivity (no duplicates), max-tier exclusion, elite guarantee, ≥3 eligibility across a full 5-pick run.
- Hearty Stew pick-up edge cases (downed players, cap), Second Helpings additive heal, Doorstop threshold and rounding, Helping Hands thresholds/HP.
- Bean Dinner puff triggers once per dash, affects allies and enemies, excludes source/out, no damage, respects mass scaling.

---

## C5 — Procedural generation

See [`docs/generators.md`](./generators.md). It is normative for seeds/RNG, map graph, layer-1 "at least one Attack" constraint, layout generation, encounter budgets, puzzle placement, fallbacks, and batch tests.

---

## C6 — Content & balance v0

All numbers are **starting values** stored in `packages/game/src/balance.ts` plus typed content modules; structural behavior (states, caps, timing) is locked. Rounding: half up.

### 1. Global

`TICK_HZ=20`, `DT=0.05`; caps: 4 players, 40 active enemies, 64 enemy projectiles, 12 launched enemies, 6 puzzle-harassment enemies, 128 events/tick. Rectangular rooms per generators doc. Player base values as in C2. Static props: Hearth HP 180, r 1.1; Obelisk r 0.9; brazier r 0.9.

### 2. Normal enemies (targeting per room script; pack focus in generators doc)

| Enemy | HP | Speed | Radius/Mass | Attack timeline & damage |
| --- | --- | --- | --- | --- |
| **Gloomling** | 30 | 2.9 | 0.55 / 1.0 | Approach nearest standing player (in Defend `hearth` packs: Hearth). If target within reach (edge gap ≤0.25 u): windup 6 ticks (0.30 s), strike: if target still within reach +0.25 u at strike tick → 8 dmg (players) / 6 dmg (Hearth); recover 10 ticks (0.50 s). Chase otherwise. Never attacks downed/out. |
| **Skitter** | 18 | 4.8 | 0.42 / 0.6 | Targets Hearth in Defend rooms, else nearest standing player. Reach edge gap ≤0.15 u; windup 4 ticks (0.20 s); strike 7 dmg; recover 7 ticks (0.35 s). |
| **Spitter** | 26 | 2.4 | 0.60 / 1.2 | Target per pack focus (nearest standing player, or Hearth in `hearth` packs). Maintains range: if dist < 6 u move away; if > 10 u move closer; else stop. When target within 5–11 u and LOS (segment not blocked by static circles) and attack cooldown ready: windup 12 ticks (0.60 s), lock aim direction at fire tick toward target position, spawn orb (radius 0.22 u, speed 7 u/s, lifetime 4 s = 80 ticks, 12 dmg to first standing player it touches, 12 dmg to Hearth if it reaches Hearth; destroyed by static circles). Cooldown 48 ticks (2.4 s) between shots (measured from fire). Spitters target players only when pack focus is players; Hearth in `hearth` packs. |
| **Bulwark** | 150 | 1.7 | 1.00 / 6.0 | Target nearest standing player, or Hearth in `hearth` packs. Triggers slam when the edge-to-edge gap to its target is ≤ 0.6 u (for Hearth, when touching it) and slam cooldown is ready: slam windup 18 ticks (0.90 s), stationary; ring radius 3.2 u centered on the Bulwark at windup start. At impact: standing players with center within 3.2 u take 20 dmg + 6 u/s knockback; Hearth takes 18 if the slam circle overlaps it (center distance ≤ 3.2 + Hearth radius). Recover 24 ticks (1.2 s); cooldown 56 ticks (2.8 s) from slam start. Otherwise approach at 1.7 u/s. |

- **Generic melee reach** uses edge gaps and radius sums; target validity re-checked at the strike tick. Any enemy windup is interrupted (no strike) if the enemy dies; if the target becomes invalid (downed/out), the strike whiffs. Enemies retarget only while in `approach` (not mid-windup), except Bulwark slam hits whatever is in radius.
- **Projectiles** obey C1/C2. No enemy projectiles hit enemies or downed/out players.

### 3. Elites (layer 5; HP scales ×`[1.0, 1.4, 1.75, 2.0]` for 1–4 players)

#### The Big Bully — base HP 520, r 1.7, mass 14, speed 1.4 u/s

- FSM: `approach` → (`slam` | `charge`) → `recover` / `stunned` → `approach`. Target = nearest standing player. No adds.
- **Slam:** if target center ≤ 3.2 u and slam cooldown ready (3.0 s): windup 16 ticks (0.80 s), static telegraph circle r 3.2 u; impact deals 18 dmg + 6 u/s knockback to standing players with center ≤ 3.2 u; recover 20 ticks (1.0 s).
- **Line charge:** if target center in 5–12 u and charge cooldown ready (4.0 s): windup 18 ticks (0.90 s) showing a line of length `min(14 u, distance to first static obstacle along aim)` and width 2.2 u toward target's position at windup start (direction locked); then rush at 15 u/s along that line, stopping at the first of: 14 u traveled, static obstacle hit, or standing player hit. A hit player takes 22 dmg + 10 u/s knockback; the charge ends. If the charge ends by static obstacle → `stunned` 24 ticks (1.2 s) and takes +50% damage from all sources while stunned; then recover 16 ticks (0.8 s). If it hits a player or reaches max distance → recover 16 ticks. Out/downed players are not hit.
- Contact with a standing player outside attacks: 10 dmg with per-player 0.8 s cooldown (touch).

#### The Big Roller — base HP 460, r 1.5, mass 12, speed 6.5 u/s

- Moves at constant speed 6.5 u/s and reflects off static bounds/pillars (vector reflection on the collision normal; deterministic). Contact with a standing player deals 14 dmg + 8 u/s knockback (per-player 0.8 s cooldown); it does not stop rolling.
- Every 7.0 s (140 ticks), it stops for 1.0 s (20 ticks) and fires an 8-orb ring (every 45° from a seeded initial angle) with orb speed 6.5 u/s, 11 dmg, radius 0.22, lifetime 4 s; then resumes its previous velocity (or, if its velocity was zeroed, a seeded direction toward the player half-plane). During the stop it is stationary and vulnerable.
- Dash-shove: deals 6 dmg, slows it ×0.5 for 1.5 s, and deflects its travel direction by 15° away from the dash direction; once per dash. No launch/knockback displacement.

### 4. The Long Night — final boss (layer 6)

Base HP 1,600 ×`[1.0, 1.4, 1.75, 2.0]`; r 2.2, mass 24, speed 1.4 u/s; target = nearest standing player; no Hearth. Contact: 12 dmg + 8 u/s knockback (per-player 0.9 s cooldown). Phases: P1 >66% HP, P2 66–33%, P3 <33%. Add waves: at crossing 66% spawn 4 adds (2 Gloomling + 2 Skitter); at 33% spawn 4 adds; at 15% spawn 3 adds (2 Gloomling + 1 Skitter). Each add wave uses edge portals, 1.2 s telegraph, and respects the 40-enemy cap (pending).

Ability cooldown between casts: P1 90 ticks (4.5 s), P2 80 ticks (4.0 s), P3 64 ticks (3.2 s); it moves between casts and stands still during each cast's windup. Each cast picks from the legal ability list with the stream `boss` (weighted/rotating: no same ability more than twice in a row):

| Ability | Legal phases | Timeline / effect |
| --- | --- | --- |
| **Stomp** | P1–P3 | 20-tick (1.0 s) telegraph circle radius 3.8 u centered at the target player's position at windup start. At impact: standing players within 3.8 u take 24 dmg + 9 u/s knockback. |
| **Volley** | P1–P3 | 14-tick (0.70 s) windup; at fire, launch orbs toward the target's position in a fan: 6 orbs P1/P2, 8 orbs P3, evenly spread over 60°, speed 6.0 u/s, 12 dmg, radius 0.25, lifetime 4 s. |
| **Shockwave** | P2–P3 | 16-tick (0.80 s) telegraph (ground ring at boss); at trigger, a ring expands from radius 2.5 u to 8.5 u at 12 u/s over 10 ticks (0.50 s). A standing player is hit once when `|dist − waveRadius| ≤ 0.45 u` while the wave is active (unless i-framed); 16 dmg + 6 u/s knockback. Players can dash through or move outside 8.5 u. |

- Boss death ends the run in victory immediately; adds dissolve; no reward phase. Boss/enemy projectiles are removed at victory.

### 5. Room rules (consolidated)

- **Attack:** waves per generators doc; next wave begins after 30 ticks with no enemies alive and no pending spawns from the previous wave; room clears when all waves are spawned and no enemies/pending remain.
- **Defend:** Hearth HP 180, timers 45/50/55/60 s (depth 1–4); scaled packs per generators doc; Skitters in any pack target the Hearth; `hearth` packs target Hearth, `players` packs target players; Spitter/Hearth rules in C6 §2. At timer 0 → cleared (active enemies crumble; no further damage); Hearth HP 0 at any time → failed; all players down/out → failed.
- **Puzzles:** enemy harassment schedule per generators doc (stops at completion; completion clears room; remaining enemies poof). Fail only on all players down/out.
  - **Rune Relay:** pads and sequence per generators doc. Standing player occupancy only (center within pad radius 0.9 u; downed/out ignored). Per pad, occupancy ticks accumulate while ≥1 standing player is on it, reset when none. When a pad reaches 12 ticks (0.60 s), evaluate that tick's completed pads in ascending pad order: if pad glyph equals `sequence[activeIndex]` → advance `activeIndex` (pad becomes lit; if `activeIndex === sequence.length` → solved); else → reset `activeIndex = 0`, unlight all pads, emit error event + soot VFX. A single tick may both advance and then reset if a wrong pad is also completed later in order. Lit pads stay lit when correct; stepping on a lit pad does nothing. The sequence is always visible in the HUD and on the Obelisk.
  - **Ember Delivery:** embers/sockets per generators doc; pickup 1.4 u, deposit 1.6 u, roll/lock per C2. Socket accepts only its matching ember; wrong socket rejects (sound event, no state change). Completing all sockets clears the room. Embers are non-solid; a dropped ember stops at static geometry; if it would stop overlapping a socket? It may be delivered from wherever it rests within 1.6 u. Carried ember position follows carrier center (offset visual only). On room clear, carried embers are discarded.
- **Elite/Boss:** clear when elite/boss dies; no Hearth, no puzzle; adds dissolve at boss death.
- **Max run time:** 45 min wall-clock → failure `time_cap` (if in a room, stop runner; no results before).

### 6. Events / VFX / audio cue list (minimum)

`spawn_telegraph`, `spawn`, `beam` (shooter, beams endpoints/hits/blocked), `hit`, `kill`, `orb_spawn`, `orb_hit_player`, `orb_blocked`, `orb_hit_world`, `orb_hit_hearth`, `dash`, `shove`, `launch`, `pinball_hit`, `bonk` (p1,p2,point), `wall_bonk`, `slam_telegraph` (enemy id, center, radius, endTick), `slam_impact`, `charge_telegraph` (from,to,width), `charge_impact`, `charge_stun`, `roller_ring`, `boss_stomp_telegraph`, `boss_stomp_impact`, `boss_volley`, `boss_shockwave_telegraph`, `boss_shockwave_tick`, `boss_summon`, `boss_phase`, `boss_death`, `rune_pad_complete`, `rune_error`, `rune_solved`, `ember_pickup`, `ember_drop`, `ember_roll`, `ember_deposit`, `ember_wrong_socket`, `revive_start` (optional, derived from flags), `revive_complete`, `downed`, `out`, `room_clear`, `room_failed`, `hearth_damage`, `wave_start`, `boon_acquired`. Each maps to procedural VFX/audio in the web client; missing event -> no harm.

### 7. Balance targets & tuning loop

- Starting targets: 4-player run 15–20 min; room durations roughly Attack 50–100 s, Defend 45–60 s, Puzzle 40–90 s, Elite 45–90 s, Boss 75–150 s; bot telemetry at 1/2/4 players (win rate, fire/HP/revive/duration) plus playtests. Bots may use a test-only aimbot; numbers marked "starting" are expected to be tuned in `balance.ts` only (no structural changes without an ADR).

### 8. Acceptance tests (C6)

- One test per enemy/elite/boss windup→impact timeline, reach, damage, cooldown, retargeting, and Hearth interaction (fake RNG).
- Rune Relay completion/error/reset/occupancy ordering cases; Ember Delivery pickup/deposit/wrong/drop/roll/lock cases.
- Room script tests: Attack wave sequencing; Defend timer/survival/failure; Elite/Boss phase thresholds, adds, death; room-clear recovery math; hard cap.
- Boon-content consistency: Sibling Rivalry and all C4 values; event list coverage (every emitted event has a client mapping test and vice versa).

---

## C7 — Protocol, snapshots & errors

### 1. Transport & connection

- Socket.IO 4, **`transports: ["websocket"]`** only on server and client; `maxHttpBufferSize: 8192`; `perMessageDeflate: false`; connection-state recovery disabled; path default `/socket.io/`; same-origin. Origin allowlist applies to handshake and HTTP session endpoint.
- HTTP (Fastify): `POST /api/session` (no body; issues/refreshes anonymous cookie; Origin-checked; rate-limited) → `204`; `GET /healthz` → `200 {"ok":true}` (no auth, no details); static SPA.
- Handshake middleware: requires valid session cookie; rejects with `connect_error` message code; one active socket per session (new connection sends `session:replaced` to old socket and disconnects it after 100 ms). Session/room membership is derived from the cookie; never from payload ids (except target ids for host kick/vote options, which are validated).
- All command handlers use ack callbacks: `{ok:true}` or `{ok:false, error:{code, message}}` (message is human-readable fallback; clients map by code). `input` is fire-and-forget with no ack (acked via frames).

### 2. Client → server events

| Event | Payload | Phase / permission |
| --- | --- | --- |
| `room:create` | `{ name }` | no room; valid session; name validated; creator becomes host |
| `room:join` | `{ code, name }` | lobby only; code normalized uppercase ×6; capacity 4; name unique within room |
| `room:leave` | `{}` | lobby or results only; removes membership |
| `lobby:kick` | `{ playerId }` | host, lobby only |
| `game:start` | `{}` | host, lobby, 1–4 connected players |
| `vote:cast` | `{ voteId, option }` | open vote in map/reward; option ∈ options; one vote per player, changeable |
| `map:enter` | `{}` | host, map with active single-option countdown |
| `run:abandon` | `{}` | host, map/room/reward only |
| `game:rematch` | `{}` | host, results, 1–4 connected players |
| `game:toLobby` | `{}` | host, results |
| `session:replaced` (server→client) | `{}` | old tab display only |

### 3. Server → client events

- **`room:snapshot`** (reliable, versioned per room) — sent on connect/reconnect, phase changes, host/connection changes, vote open/update/resolve, single-option countdown start/skip, reward results, results. Shape:

```ts
type RoomSnapshot = {
  v: number; serverNow: number;              // server epoch ms
  phase: "lobby" | "map" | "room" | "reward" | "results";
  room: { code: string; hostId: string; maxPlayers: 4 };
  you: { playerId: string };
  players: Array<{ id: string; name: string; color: Color; symbol: Symbol; isHost: boolean; connected: boolean; hp?: number; maxHp?: number; status?: "up"|"down"|"out" }>;
  run?: { seed: string; currentNodeId: string | null; clearedNodeIds: string[]; boons: Array<{ id: BoonId; tier: number }>; roomsCleared: number; elapsedMs: number };
  map?: { nodes: Array<{ id: string; layer: number; type: RoomType; name: string; x: number; eliteKind?: EliteKind }>; edges: Array<[string, string]>; reachable: string[]; current: string | null };
  roomMeta?: { nodeId: string; type: RoomType; title: string; roomPhase: "intro"|"active"|"cleared"|"failed"; objectiveText: string; playerCount: number };
  roomScene?: { archetype: "open"|"grove"|"twin_lanes"|"ring"; halfW: number; halfD: number; staticCircles: Array<{ x: number; z: number; r: number; kind: "pillar"|"hearth"|"obelisk"|"brazier" }>; portals: Array<{ x: number; z: number }>; playerSpawns: Array<{ x: number; z: number }>; bossSpawn?: { x: number; z: number }; objectiveKind: "attack"|"defend"|"puzzle_rune"|"puzzle_ember"|"elite"|"boss" };
  vote?: { id: string; kind: "map"|"reward"; options: VoteOption[]; votes: Record<string,string>; yourVote: string | null; deadlineMs: number; connectedCount: number };
  singleOption?: { nodeId: string; deadlineMs: number };
  results?: Results;                         // C3 §5
  notice?: { code: string; message: string }; // e.g., kicked, abandoned, host changed
};
type VoteOption = { id: string; label: string; sublabel?: string; icon?: string; description?: string; rarity?: "common"|"rare"|"cursed"; tierBefore?: number; tierAfter?: number };
```

- `roomScene` is the client's render-only view of the generated room layout (bounds, static circles/props, portals, spawn points, optional boss spawn, objective kind). It is sent with `roomMeta` when a room is entered and remains available during the room; it contains no encounter packs, AI data, yield tables, or other server-only content. The renderer draws static geometry from `roomScene` and dynamic state (players, enemies, projectiles, pads, sockets, embers, Hearth HP/timer, telegraphs) from `game:frame`.

- **`game:frame`** (volatile, 20 Hz while room runner is live, one per player per tick) — compact JSON arrays, rounded; `epoch`, `tick`, `ack` (last input seq applied), room phase (`intro/active/cleared/failed`), objective state, players, enemies (incl. elites/boss), projectiles. Exact tuple fields live in `packages/protocol/src/frame.ts`; the contract fixes:
  - Every frame is a complete snapshot; one lost/volatile-dropped frame is healed by the next.
  - Frame contains complete objective state needed for HUD, including Rune sequence/lit/active index/pad occupancy-relevant data, Ember positions/carriers/sockets/locks, Hearth HP + timer, wave/alive counts, boss phase; FSM/windup fields for telegraphs.
  - **Worst-case encoded frame ≤ 6 KB** with 4 players, 40 enemies, 64 projectiles; budget test constructs this max case. Transport cap 8 KB.
  - Players tuple (fixed length, numeric codes): `[id, x, z, aimX, aimZ, hp, maxHp, status, flags, dashCdTicks, reviveProgTicks, bleedTicks]`; flags bits: braced, dashing, invulnerable, carrying ember, channeling, re-channel lock, out. Status: 0 up / 1 downed / 2 out.
  - Enemy tuple: `[id, kind, x, z, facingX, facingZ, hp, maxHp, fsmState, windupRemainingTicks, flags]` (elites/boss included with distinct kind codes; boss HP/phase available from kind+fsm).
  - Projectile tuple: `[id, x, z, vx, vz, ttlTicks]` (orbs; radius fixed by source type code if needed; orb radius constant 0.22/0.25 can be derived from `kind` field if two sizes—use `[id, kind, x, z, vx, vz, ttlTicks]`).
  - Input epoch/tick/ack numeric; `ack = -1` until first input applied.
- **`game:events`** (reliable, batched per tick): `{ e: epoch, t: tick, ev: Array<[eventCode, ...args]> }`; ≤128 events/tick; ordered within batch. Types/args correspond to C6 §6; exact codes in `packages/protocol/src/events.ts`. Events never carry authoritative state changes that are not also derivable from frames.
- **`session:replaced`** as above; disconnect reason via Socket.IO `disconnect` or middleware error code.

### 4. Error codes (stable enum; client maps to copy)

`UNAUTHENTICATED`, `SESSION_EXPIRED`, `SESSION_REPLACED`, `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`, `NAME_INVALID`, `NAME_TAKEN`, `ROOM_NOT_FOUND`, `ROOM_FULL`, `ALREADY_IN_ROOM`, `NOT_IN_ROOM`, `NOT_HOST`, `RUN_IN_PROGRESS`, `INVALID_PHASE`, `INVALID_STATE`, `INVALID_OPTION`, `VOTE_CLOSED`, `NOTHING_TO_DO`, `UNSUPPORTED_TRANSPORT`, `INTERNAL_ERROR`.

### 5. Size/budget verification

- Protocol tests encode the worst-case frame (4 players, 40 enemies, 64 projectiles, Rune Relay with 5 pads / length-4 sequence, and Ember Delivery with 3 embers) and assert byte length ≤ 6144. If exceeded, compact keys/field widths or binary codec (seam: `encodeFrame`/`decodeFrame`) — no change to game rules.
- InputFrame JSON is tiny (<200 B typical); event batch worst case must stay ≤ 4 KB (cap 128 events; tests).
- Commands/acks are tiny; room snapshots ≤ 8 KB typical (results screen with awards < 12 KB; no transport concern as it is reliable and non-hot-path but still validated; budget target ≤ 16 KB).

### 6. Acceptance tests (C7)

- Schema accept/reject tables for every command/ack/event; unknown keys, wrong types, oversized strings, invalid phases; error code mapping snapshots.
- Frame encode/decode round-trip and worst-case size; event batch ordering/cap; stale snapshot version ignored. Clients track the highest applied snapshot version (`shouldApplySnapshot`) and ignore snapshots whose version is not strictly newer.
- WebSocket-only transport test (polling upgrade disabled/rejected), oversize frame rejection, Origin checks (C5 of PLAN §5), session replacement.
- Snapshot consistency during votes/reconnect/final results (golden snapshot fixtures).

---

## C8 — Test harness, bots & clocks

### 1. Pure run engine + RoomRunner

- All run rules (map, votes, rewards, run transitions, abandon, hard caps) live in `@grouperer/game` as pure `RunState` functions (`createRun`, `applyRunCommand`, `advanceRunClock(state, nowMs)`, etc.), with injected `nowMs` and seed. `apps/server` wraps this in `RoomService`, owns sockets, wall-clock timers, and the actual `RoomRunner` loop. This lets tests/bots replay full runs in-process without sockets.
- `RoomRunner` uses an injectable scheduler: `{ setInterval/clearInterval }` or a manual `step(dtMs)` for tests. Accumulator logic: on each wake, `acc = min(acc + (now − last), 250)`; run `floor(acc / 50)` ticks capped at 5; drop remainder above cap (log `catchupDropped`). In tests, a `ManualScheduler.advance(ms)` drives exact ticks.

### 2. Headless bots (`packages/game/src/bots`, server-only, never exposed)

- Bot policy interface: `decide(view: BotView): { moveX, moveY, aimX, aimY, fire, dash, interact }` — `BotView` is a full read-only world snapshot for tests (not wire data). Bots use a seeded PRNG for tie-breaking.
- Standard policies: `idle`, `fighter` (aimbot toward nearest threat, kite, dash from telegraphed slams, shoot, revive nearby), `team` (fighter + objective roles: intercept Embers, step on Rune pads, body-block Defend lanes), and `testOnlyAimbot` flag (perfect aim is allowed for solvability/balance tests, never in production server).
- Deterministic voting policies for bots: map preference (e.g., favor Attack then Defend then Puzzle, or seeded random), boon preference (seeded or weighted). Test scenarios can force exact votes.
- `runHeadlessRun({ seed, playerCount, policies, tickBudget }) → RunReport`:
  - Drives map votes, room entries, ticks through `stepRoom`, reward votes, results. Votes resolve per C3.
  - Report: outcome, reason, seed, node path + types, per-room ticks, total duration, boons, per-player stats/awards, Hearth HP, peak enemy/projectile counts, invariant violations (must be empty), frame size stats (or separate).
- Scripts: `pnpm bots -- --runs 20 [--players 1|2|4] [--seed X] [--policy team] [--json]` for balance telemetry; `pnpm bots -- --rooms 20 --duration 60 --load` for load smoke (simulate N 4-player rooms at 20 Hz via RoomRunner without sockets, report tick p95 and catch-up drops).
- Tests use named seeds in `packages/game/test/fixtures/seeds.ts` (typical, 4p boss, edge layouts, previously failing) and assert deterministic RunReport equality (except timing fields if simulated ticks are fixed — everything is tick-based, so reports must match exactly).

### 3. Server integration tests

- Boot real Fastify + Socket.IO on an ephemeral port (`listen(0)`), connect 4 `socket.io-client` clients with a cookie jar; inject fake clock/scheduler into RoomService; wrap deliveries with a lag/loss simulator.
- Mandatory scenarios: create/join/kick/start; full seeded run (votes → rooms → rewards → boss → results → rematch); host migration; reconnect in every phase; abandon; all-disconnect grace; rate/queue/seq/viewTick abuse; Origin/cookie checks; Sibling Rivalry friendly-fire; hitscan at 0/60/120/180 ms RTT with 2% loss; frame size ≤6 KB; events match frames.
- Lag/loss simulator: seeded `deliver(msg, delayMs, jitterMs, dropRate)` wrapper; WebSocket is ordered/reliable so "loss" is modeled as transport stalls/latency spikes or by dropping frames server-side before emit; tests assert convergence and no desync.
- Security tests map 1:1 to PLAN §5.4 IDs (SEC-AIM-01, SEC-NET-01/02, SEC-RUN-01, SEC-STATE-01, SEC-AUTH-01, SEC-CSWSH-01, SEC-DOS-01, SEC-XSS-01, SEC-BOUNDARY-01, SEC-SUPPLY-01); each has a named test file/suite.

### 4. E2E fast-balance profile

- Guard: applied **only** when `NODE_ENV === "test"` and `E2E_FAST_BALANCE === "1"`; in production boot it is ignored with a warning; no client input can toggle it; no extra endpoints. It only changes balance values and fixed seed for new runs in the test harness (C6), not rules.
- Profile (starting): fixed seed `E2E001` (or chosen valid seed with known map), Attack packs of 3 weak enemies (1 HP, speed ×0.5), Defend timer 8 s with 2 weak enemies, Puzzle sequence length 2 and harassment 1 weak enemy every 3 s, Elite/Boss HP 40/60 with slowed timers, intro 10 ticks, cleared/failed 10 ticks, vote deadline 3 s (votes still resolve when both test clients cast), no cap-shortening of logic. All rules (puzzles, votes, revives, Sibling Rivalry, shove) remain active and testable.
- Playwright scenarios:
  1. Two browser contexts complete a full run (6 rooms) via the map/reward UI, ending in victory → Play again resets to a new seed.
  2. Defeat path (force wipe) → results → back to lobby.
  3. Reconnect mid-room (set offline then reload/connect) and during a vote; host closes tab → host migrates.
  4. Mobile emulation: menus in portrait, room in landscape; touch sticks/buttons; rotate overlay in portrait.
  5. Overlay accessibility (axe) on lobby, map, reward, results, help overlay; keyboard-only navigation through menus/votes.
  6. Global checks: canvas present/non-zero; no forbidden server code in web bundle; CSP/headers.
- Selectors: roles/test ids; no fixed sleeps (Playwright `expect.poll`/web-first assertions); traces/screenshots on first retry in CI.

### 5. Clocks, fake time, determinism rules

- Server tests inject `{ now(): number, setTimeout, clearTimeout, setInterval, clearInterval }`; all deadlines use these. Game code receives `nowMs` only for votes/lifecycle caps; tick simulation never reads wall clock.
- No `Date.now()`, `performance.now()`, `Math.random()` in `sim`/`game` tick paths (lint rule/test). `game` generators use only seeded PRNG.
- Test commands: `pnpm test:sim`, `test:game`, `test:gen`, `test` (all unit/integration), `test:e2e`. CI runs quality + generator batches + E2E (when present) + container + short load smoke.

### 6. Coverage / gates

- Coverage (V8): `packages/sim`, `packages/game` ≥90% branches and lines; `apps/server` ≥80% lines; protocol modules ≥95% statements. Exclusions only for generated/typed-only files and verified fallback files (fallback selection itself must be covered via injected failure).
- Required CI gates: `pnpm verify` (format/lint/typecheck/tests/build/budgets), generator batch, SEC suites, E2E, worst-case frame ≤6 KB, bundle budgets, dependency boundary check, container build.
- Named golden hashes: scripted input→state transcript, fixed-seed full run, fixed-seed generator specs; intentional updates only with commit message note.

---

## C9 — UX flow, HUD & mobile controls

### 1. Route/screen map

| Route/state | Purpose | Key elements |
| --- | --- | --- |
| `/` Landing | Pitch + create/join | logo/title, 3-sentence pitch, name input (remembered locally), **Create room**, join code input (6 chars) + **Join**, short "How to play" steps, connection/error toast. |
| `/r/:code` Invite | Auto-fill join | same name/join UI, code prefilled/read-only; states: joining, lobby, room-not-found, run-in-progress ("This run is underway; ask the host to return to the lobby"), full. |
| Lobby | Assemble party | room code + copy invite link, player list (4 slots; color/symbol, name, host badge, connection indicator), host: **Start run** (1–4 connected) and kick per non-host player; non-host: "Waiting for host"; controls card (Move WASD / Aim mouse / Fire LMB / Dash Space / Revive E, touch equivalent); **Leave**; no seed yet. |
| Map | Choose route / countdown | illustrated SVG map, seed `GRP-XXXXXX`, boon strip, team mini-HP; nodes/paths; current marker; reachable nodes; preview on hover/focus/tap (type icon, name, objective line); vote pips per player; 20 s countdown; your selection highlight; after resolution selected node highlight → transition. Single outgoing: shows countdown 3 s + host-only **Enter now**. |
| Room (intro) | Load + title card | lazy-loading canvas spinner; 2 s title card: room icon/type, name, objective line, controls reminder; inputs locked. |
| Room (active) | Play | 3D scene + HUD (below). |
| Reward | Pick shared boon | "Room cleared" summary (including room-clear heal/revive note) + 3 boon cards (name, rarity, tier before→after, generated numeric description, flavor); tap/click card to vote; voter pips; 20 s countdown; resolves to selected card highlight → map. |
| Results | Outcome + awards | Victory/Defeat banner + reason; seed; time; rooms cleared; boons list; team stats; per-player cards with stats + award titles/quips; host: **Play again** (primary) + **Back to lobby**; non-host: waiting text + **Leave**. |
| Overlays | Help, rotate, reconnect, replaced, abandoned | Help menu (Esc/?): controls, objective reminder, boons list, host-only **Abandon run** (confirm dialog), **Close**. Rotate overlay in portrait for rooms. Reconnecting banner; session-replaced full screen; run-abandoned toast → lobby. |

### 2. HUD during rooms (must be readable at a glance)

- **Top center:** objective panel —
  - Attack: `Wave {w}/{n}` + `Enemies left {count}`.
  - Defend: Hearth icon + HP bar (`{hp}/180`, critical state <30%) + timer bar/`{seconds}s`.
  - Rune Relay: sequence chips (glyph icons) with completed/active/upcoming states + progress `{i}/{len}`.
  - Ember Delivery: ember pips `{delivered}/{total}` + socket glyph hints; carrier prompt appears contextually.
  - Elite/Boss: name + HP bar `{hp}/{max}` + phase pips for boss (3 phases).
- **Top left:** team panel — up to 4 rows: symbol/color, name, HP bar, status text/icon (`UP`, `DOWN {bleed}s`, `OUT`), revive progress ring when being revived, ember-carry icon. Local player's row highlighted.
- **Top right:** boon strip (icons + tier pips; hover/tap/long-press shows tooltip/description), seed, **?** help button (pointer/touch-friendly, ≥44 px). 
- **Around local player / aim:** crosshair at aim point; subtle fire-cooldown arc/pip near reticle or player ring; dash cooldown ring under player; contextual world prompt near interactables: `[Hold E] Revive`, `[Hold E] Pick up ember`, `[Hold E] Deposit`, with progress bar where relevant. 
- **Corner/edge touch controls:** visible only on touch devices; left stick zone + right aim stick zone (floating, show base/knob when active), Dash button, Interact button (highlighted when an Interact action is available; hold). On desktop hide touch UI; show small control legend for first 15 s of first room; help overlay lists controls forever.
- **Downed overlay:** desaturated/pulsing vignette, "DOWN — crawl to an ally" + bleed-out bar + "Out in Xs"; movement crawl still active; fire/dash/interact disabled; contextual ally proximity prompt. 
- **Out overlay:** "OUT UNTIL NEXT ROOM — spectating", controls hidden, camera stays on room; no inputs. 
- **Reconnecting/session:** small top banner while reconnecting, full dim + spinner if >2 s; input sampling stops. Reconnect restores exact HUD from snapshot/frame.
- **Feedback:** hit markers (white for enemies, red for ally-beam damage), damage numbers optional (can be disabled via reduced-motion/settings), enemy hit flashes, low-HP vignette, Hearth hit ripple, bonk text pop, Sibling Rivalry indicator (crosshair turns red when an ally is in the beam path if within line of sight — optional accuracy helper: show red ally target ring). Reduced-motion setting disables camera shake and particles; high-contrast toggle not in v0.1 (HUD already high contrast).

### 3. Map and vote UI behavior

- Map renders bottom (layer 1) to top (layer 6 boss); icons by type (Attack: crossed lantern/swords; Defend: shield/hearth; Puzzle: rune; Elite: horned mask with elite glyph; Boss: crown). Paths: faint for future, bright for chosen/current; reachable nodes get warm glow.
- Vote interaction: click/tap/keyboard focus + Enter on a reachable node; shows your pip; clicking another moves your pip (before resolution). Pips use player color + symbol; hover shows names. Countdown text `20s` + progress bar (no reliance on color only). After lock (majority/all voted), remaining time replaced with "Resolved" briefly. 
- On resolution: selected node pulses and is announced via `aria-live`; after ~600 ms transition overlay to room intro. If a vote deadline passes with no votes, seeded pick announced.
- Reward vote mirrors map vote: cards are buttons; click/tap selects; voter pips appear; host tiebreak is automatic at deadline (no host action). Cards show boon name, rarity tag, tier transition, full numeric description, flavor one-liner.
- No chat or emote UI in v0.1.

### 4. Onboarding and copy

- Landing 3-step how-to: "Follow the lantern map with up to 4 friends. Aim and blast the Gloom, shove trouble out of the way, and revive friends. Clear rooms, pick a shared boon, beat The Long Night."
- First-run tooltip card in lobby + room intro reminder: Move · Aim · Fire · Dash · Revive. Full controls in Help.
- Seeded map has at least one Attack choice on layer 1 (user decision) so new players can opt into a straightforward opening.
- Error copy mapped from C7 codes (e.g., `ROOM_FULL` → "That room already has four Grouperers.", `RUN_IN_PROGRESS` → "A run is already in progress — wait for the lobby.", `VOTE_CLOSED` → silent refresh snapshot, `RATE_LIMITED` → "Slow down a moment — reconnecting.").
- Results copy: Victory "Dawn breaks. The Long Night blinks first."; Defeat reasons: wipe "The Gloom got the whole group.", hearth "The Hearth went out.", time cap "The night would not end."; Abandon: toast "Run abandoned. Back to the lobby." (only when host abandons).
- Host abandon: Help/menu → "Abandon run" (danger style) → confirm dialog: title "Abandon this run?", body "Everyone connected returns to the lobby. No results or awards are saved.", buttons "Keep playing" (default focus) / "Abandon run". Non-hosts never see the button. If host is downed/out and the help is accessible? Downed players can still open help; if host is downed they can abandon; allowed. 

### 5. State handling & transitions

- Snapshot-driven: UI renders from `room:snapshot`; live room overlays read the net store. On reconnect, clear ephemeral UI (open dialogs/tooltips), apply latest snapshot/frame, restore vote selection from `yourVote`.
- When phase changes away from room, dispose R3F canvas and pools (lazy chunk may remain cached in memory); release pointer/keyboard listeners except global menu keys.
- Leaving/reloading: browser refresh reattaches via session cookie if still a member; UI restores phase.
- Room live + hidden tab: on return, show "Welcome back — you were away" cue for 1.5 s if hidden >5 s; do not pause.

### 6. Mobile specifics (user decision: landscape-only rooms)

- Menus (landing, lobby, map, reward, results, help) support portrait and landscape with responsive layout; minimum width 320 px; tap targets ≥44 px; no hover-only info (use tap to preview; focusable nodes for keyboard on desktop).
- Entering a room while the viewport is portrait (`innerHeight > innerWidth`) shows a full-screen **Rotate your phone** overlay (CSS/SVG phone icon) and the canvas does not start the room until landscape (or the player rotates). Game logic continues on the server; no inputs are sent while the overlay is up; a player who stays portrait is idle and can be revived later. Automation/touch tests run rooms at 844×390 (landscape) and menus at 390×844 (portrait).
- Landscape room baseline: 844×390 CSS px. HUD scales; team panel collapses to compact chips on very short heights; controls overlay must not cover more than ~35% of each lower corner. Use safe-area insets for notched phones. 
- Touch controls: as C2 §3; show stick bases at default positions when idle (semi-transparent) so players know where to touch; active sticks float; buttons at bottom-center-left (Interact) and bottom-center-right (Dash) placed clear of the zones. Fire = right aim stick held. 
- Touch aim has no aim-assist by default (only Nanny Lantern, if owned). 
- Prevent accidental browser gestures on the game surface (`touch-action: none`, `user-select: none`, no double-tap zoom via viewport meta); menus scroll normally.

### 7. Accessibility & settings

- Menus/votes/results: full keyboard operability, logical DOM order, visible focus, dialog focus trap for confirm/help, Esc closes, `aria-live="polite"` announcements for vote open/resolved, phase changes, round result; map nodes are buttons with accessible names ("Layer 2, Attack room, The Slightly Haunted Pantry, reachable").
- Room HUD: live announcements throttled (wave start, downed, revived, Hearth critical, puzzle step, room cleared) via a hidden live region; canvas labeled. Gameplay itself requires pointer/touch aiming (by design); menus and team decisions do not.
- Settings (stored in localStorage, applied immediately): **Mute** (default off/sound on after unlock), **Reduced motion** (no camera shake, reduced particles, no damage-number floaters by default), **Show damage numbers** toggle (off when reduced motion), **Show control hints** (toggle; auto-hide anyway). No colorblind mode needed beyond shape/symbol/text redundancy; contrast target WCAG AA for HUD text and menus.
- Audio unlock on first pointer/key gesture; no audio autoplay errors; mute is honored by synth engine.

### 8. Acceptance tests (C9)

- Component tests: lobby host/non-host actions, map voting eligibility/pips/disabled states/countdown formatting, reward cards and vote lock, results awards rendering, confirm dialog focus/default, rotate overlay logic, host-only Abandon visibility, error copy mapping, live-region announcements.
- E2E (mobile landscape + desktop): complete fast run; vote by clicking/tapping nodes/cards; reconnect during vote/room; host leaves → migration; host abandons → lobby; rotate overlay in portrait; touchsticks fire/aim; no horizontal scroll at 320 px; axe on overlays; reduced-motion setting changes animation behavior (class/flag check).
- Visual/manual checklist: HUD readable over busiest wave, touch zones don't overlap buttons, safe-area insets on notch devices, destructor releases listeners/canvas.

---

## 10. Open questions status

All user-facing open questions from this planning round were answered on 2026-12-25 (see §0). No blocking design questions remain for M0–M1. Remaining unknowns are **tuning values** (explicitly marked starting values) and will be resolved by the headless bot telemetry and the 2-player fun check; changes to structure require an ADR amendment, not a silent edit.
