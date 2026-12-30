# Grouperer — Game Design (Act Zero v0.1)

> Normative rules live in [`docs/system-contracts.md`](./system-contracts.md) and
> [`docs/generators.md`](./generators.md). This document explains the player experience,
> design intent, tuning notes and playtest record.

## 1. Pitch and pillars

Grouperer is a **1–4 player co-op action roguelike for the browser**. You and up to three
friends are tiny lantern-bearers raiding the Gloom along a procedurally drawn lantern map.

| Pillar | What it means in play |
| --- | --- |
| **Manual lantern combat** | Aim with mouse or right stick; hitscan beams reward tracking and positioning. Only the rare Nanny Lantern boon assists aim. |
| **Solid-body co-op** | Everyone is a physical body. Brace to hold a lane, body-block orbs, dash-shove enemies into each other, and revive downed friends by holding Interact. |
| **Shared fate** | One team, one shared pool of boons, one Hearth, one run. No personal inventories or currency. |
| **Cozy-dread diorama** | Procedural low-poly 3D rooms, warm hearth-fire against cool gloom, synthesized beeps/pops, and silly end-of-run awards. |

## 2. Core loop

1. **Land / invite** — enter a display name (remembered locally), create a room, or open an
   invite link `/r/:code`.
2. **Lobby** — up to four players assemble; host starts the run, kicks players, copies the invite
   link; everyone sees a controls card and Help (Esc/?).
3. **Lantern map** — a six-layer branching map. Connected players vote on the next room (20 s
   deadline, early lock on majority/all-voted, host tiebreak then seeded coin); a single outgoing
   path auto-enters after 3 s (host may Enter now).
4. **Room** — 2 s intro card → active play → cleared/failed → reward (or results on boss).
5. **Reward** — after each normal/elite room, 3 shared boon cards are offered; players vote (20 s,
   same rules); the winning boon upgrades the whole team's `TeamModifiers`.
6. **Boss / Results** — defeat The Long Night for a Victory results screen with team stats and
   individual awards, then host chooses **Play again** (fresh seed) or **Back to lobby**.

A run is one Act Zero: four normal rooms (Attack/Defend/Puzzle), one elite room (layer 5), and one
final boss room (layer 6), typically 15–20 minutes.

## 3. Controls

| Action | Desktop | Touch (landscape) |
| --- | --- | --- |
| Move | WASD / arrows | Left floating stick (dead zone 0.15 of 56 px) |
| Aim | Mouse pointer projected to ground | Right stick |
| Fire | Hold LMB | Hold right stick outside dead zone |
| Dash | Space (edge-triggered) | Dash button |
| Interact / Revive | Hold E | Hold Interact button |
| Help | Esc / ? or Help button | ? button |

Portrait rooms show a **Rotate your phone** overlay; input sampling stops and the canvas does not
start until landscape. Menus work in both orientations down to 320 px.

## 4. Rooms and objectives

| Room | Objective | Notes |
| --- | --- | --- |
| **Attack** | Clear 2–3 waves of Gloomlings/Skitters/Spitters/Bulwarks. | Portals telegraph spawns; short beat between waves. |
| **Defend** | Protect the **Hearth (180 HP)** for 45–60 s by depth. | Enemies focus the Hearth or body-block lanes; Hearth reaching 0 ends the run. |
| **Puzzle: Rune Relay** | Stand on rune pads in the shown sequence (12-tick occupancy each). | Wrong pad resets progress; sequence is always visible in the HUD. |
| **Puzzle: Ember Delivery** | Carry 2–3 embers from the brazier to matching-glyph sockets. | Carrying slows you ×0.85 and blocks firing; damage drops the ember; pickup lock 0.6 s. |
| **Elite (layer 5)** | Defeat **The Big Bully** (slam/charge/stun) or **The Big Roller** (rolling contact, orb rings, shove-slow/deflect). | HP scales with player count. |
| **Boss (layer 6)** | Defeat **The Long Night**: 3 HP phases, adds at 66/33/15%, Stomp/Volley/Shockwave. | Victory triggers results. |

Every room has a hard active-tick cap; timeout counts as a failed room. A party wipe (all players
downed/out) ends a run.

## 5. Combat and co-op rules of thumb

- **Lantern beam:** 14 damage, 11 u range, 0.35 u width, 0.30 s base interval (Hot Hands shortens
  it; remainder carried, no banked shots). Beams pierce with Skewer.
- **Dash:** 4 ticks (2.88 u), 5 i-frames, 44-tick cooldown; touching an enemy during dash triggers
  one shove per enemy per dash. Small enemies launched at sufficient shove speed can pinball for
  8/3 damage up to 2 hits.
- **Bracing:** standing still for 4 ticks doubles mass; Doorstop (8+ ticks) reduces incoming
  damage. Two braced players can hold a lane against a Bulwark.
- **Revive:** hold Interact within 2.2 u of a downed ally while staying within 0.4 u of your
  channel anchor; progress is per downed target (revivers do not stack speed); damage resets
  progress and locks 0.3 s. Downed players bleed out over 25 s → out until room clear.
- **Friendly fire:** none in the base kit; only the cursed **Sibling Rivalry** boon lets beams
  damage standing allies (50%, never below 1 HP, still drops carried embers).

## 6. Shared boons (14)

10 Common, 3 Rare, 1 Cursed. Offer weights Common 3 / Rare 1 / Cursed 1 without replacement;
elite rooms guarantee at least one non-common; max 5 picks per run; max-tier boons are never
offered.

| Boon | Rarity | Max tier | Team effect (summary) |
| --- | --- | --- | --- |
| Sharp Wick | Common | 3 | +15/30/45% beam damage |
| Hot Hands | Common | 3 | Faster fire interval (0.30 / (1 + 0.12×tier)) |
| Long Reach | Common | 2 | +15/30% range and width |
| Hearty Stew | Common | 3 | +20/40/60 max HP; picking heals standing allies 20 HP |
| Second Helpings | Common | 2 | Room-clear heal 10/22/34% of max HP |
| Big Boots | Common | 2 | +10/20% move speed, +30/60% collision mass |
| Shoulder Pads | Common | 2 | +35/70% shove force, +50/100% shove damage |
| Doorstop | Common | 2 | Braced damage −20/40% while braced 8+ ticks |
| Helping Hands | Common | 2 | Revive time −25/50%; revived HP 60/70% |
| Skewer | Common | 2 | Beams pierce 1/2 extra enemies |
| Nanny Lantern | Rare | 2 | T1 bends center aim up to 35° toward nearest enemy within 4 u; T2 locks onto nearest enemy in range |
| Twin Wick | Rare | 2 | 2/3 beams fanned ±5°/±10° around center aim |
| Bean Dinner | Rare | 1 | On dash: 2.5 u puff knocks actors back 7 u/s (no damage) |
| Sibling Rivalry | Cursed | 1 | Team damage +30%; beams hit standing allies for 50% (never below 1 HP) |

Descriptions on reward cards are generated from the same `computeTeamModifiers` values used in
simulation (`packages/game/src/content/boons.ts`).

## 7. Failure, recovery and awards

- Standing players heal at room clear (base 10% max HP, boosted by Second Helpings); downed/out
  players return at spawn with 35% max HP and spawn i-frames.
- Results show outcome banner + reason copy, seed, duration, rooms cleared, boons, team stats,
  per-player stats and up to five awards (Doorstop of the Year, Pinball Wizard, Best Supporting
  Actor, Wall Inspector, Trip Hazard).
- Host can abandon from the in-room Help menu after confirmation (no results/awards); all
  connected players return to lobby.
- Loss conditions: wipe, Hearth destroyed in Defend, or the 45-minute hard run cap.

## 8. Accessibility and onboarding

- Menus, map, reward cards and results are keyboard operable; dialogs trap focus and restore it;
  Esc closes; Help lists controls, objective reminder, boons and settings.
- Map nodes are buttons with descriptive names ("Layer 2, Attack room, …, reachable"); vote pips
  use shape + color + text; live regions announce vote open/resolved, waves, downed/revived,
  Hearth critical, puzzle steps and room cleared.
- Settings (localStorage, applied immediately): Mute audio, Reduced motion (no camera shake,
  reduced particles, damage numbers off), Show damage numbers, Show control hints.
- Touch controls include idle stick bases, floating active sticks, 44 px+ buttons, safe-area
  insets and short-height HUD compaction.

## 9. Balance and telemetry

Starting balance values live in `packages/game/src/balance.ts` and content modules; enemy/elite/boss
HP scales with connected player count (`×1.0 / 1.4 / 1.75 / 2.0`). Bot telemetry is available via
`pnpm bots -- --runs N --players 1|2|3|4 [--policy team] [--json]` and headless runs also enforce
frame/entity/cap invariants. The guarded E2E fast-balance profile (`NODE_ENV=test` +
`E2E_FAST_BALANCE=1` only) shortens rooms/votes for Playwright CI without changing rules.

## 10. Playtests and tuning record (G-3)

> **Environment note (2026-12-30):** This release was produced in an automated engineering
> environment with no human participants available. The G-3 sessions below were executed as
> automated, bot-assisted playtest proxies using the same authoritative simulation and (for the
> 2-player session) the Playwright two-browser full-run scenario. Human playtests remain
> recommended before public release and should be appended to this log.

### Automated session log

| Session | Setup | Result | Notes |
| --- | --- | --- | --- |
| 2-player sandbox fun check | Playwright two-browser fast-balance full run + 2-player bot telemetry | Complete run → results → rematch; no stuck states after navigation fixes | Observed ember carriers cannot fire while carrying; autopilot flows fixed to deliver before fighting. No product rule change required. |
| Solo playtest (proxy) | 1-player headless team bots, multiple seeds | See bot telemetry snapshot below | Solo run is tight but completable with team bots; defeat outcomes are mostly wipes in later rooms. |
| 2-player playtest (proxy) | 2-player headless + Playwright 2-context E2E | Victory path and forced-wipe defeat path verified | Revives/shoves/boons all exercised; no invariant violations. |
| 3–4 player playtest (proxy) | 4-player headless batch / load smoke | 6 rooms complete; peak enemies/projectiles within caps; frames ≤6 KB | Scaling and caps hold; no P0/P1 defects found. |

### Bot telemetry before/after tuning

See `CHANGELOG.md` and the release PR description for the recorded `pnpm bots` summary used for
this release. No balance table values were changed after telemetry review beyond the guarded E2E
test-profile additions; normal-mode golden hashes remain locked.

### Open observations for future human sessions

- Watch Hearth frustration in depth 3–4 Defend rooms with 2 players.
- Watch Ember Delivery clarity on touch (carrier cannot fire; contextual prompt helps).
- Watch boss add density in 4-player phase 3.
- No new `B-nnn` issues were required from the automated proxy sessions.
