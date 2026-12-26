# ADR 0002: Authoritative simulation, manual-aim netcode and solid-body collisions

- Status: Accepted
- Date: 2026-12-26
- Related: `PLAN.md` §3.2, §4.5–4.6; `docs/system-contracts.md` C1, C2, C6; issues #7–#17, #30–#41

## Context

Combat must feel direct with manual mouse/right-stick aiming, 1–4 co-op players, dozens of enemies and projectiles, and physically solid bodies for body blocking and comedic shoves. Clients are untrusted: a modified browser must not be able to teleport, set cooldowns, or claim hits. WebSockets over TCP are the chosen transport; prediction/interpolation and fair hit registration must hide latency without opening cheat surfaces.

## Decision

- Run a **fixed-step 20 Hz authoritative simulation** (`DT = 0.05 s`) on the server. Inputs and frames run at 20 Hz; frames are complete per-player snapshots (no deltas) capped at **6 KB worst case**, sent via volatile Socket.IO emits. Reliable gameplay events are batched separately and never carry authority.
- Clients send **input intent only** (`InputFrame`: seq, move, aim, fire, dash, interact, viewTick). No client position/HP/cooldown/hit/target fields are accepted. Per-player input queues are capped at 4 frames; one frame is consumed per tick; sequence numbers are strictly increasing; input epochs reset on reattach and room activation.
- **Client prediction:** own movement and dash use the shared pure `sim.stepPlayer` against static geometry; frames carry `ack` and the client replays pending inputs, smoothing corrections under 0.75 u and snapping larger ones. Remote players, enemies, orbs, and telegraphs render via a 16-tick buffer at `latestTick - 2` (100 ms) with hold-on-starvation.
- **Player attacks are hitscan lantern beams** with server-side history (8 ticks) and lag compensation: `viewTick` is clamped to `[tick - 5, tick]`, beams test range/width/static blocking against rewound enemy circles, and damage resolves on live targets. Nanny Lantern, Twin Wick spread, pierce, and Sibling Rivalry are applied server-side; local tracers/hit markers are cosmetic until confirmed.
- **Enemy projectiles are server-simulated orbs**; the first standing player body hit consumes the orb; dash i-frames consume it for zero damage. No client hit claims exist.
- **Collisions are server-authoritative circle physics:** players, enemies, elites, and bosses are solid with mass; static pillars/props and rectangular bounds are solid. The server runs a deterministic three-pass mass-weighted push-out solver with bracing (×2 effective mass after 4 stationary ticks), knockback velocity decay, dash-shove triggers (once per enemy per dash), launches (small enemies only, max 12, max 2 pinball hits), and a collision-event taxonomy for stats/awards. Base beams never hurt allies; only the cursed boon Sibling Rivalry enables 50% ally beam damage clamped above 0 HP.
- **Firing cadence:** cooldown stored in fractional seconds (`0.30 / (1 + 0.12 × Hot Hands tier)`), decremented each active tick, with carried remainder (`fireCooldown += interval`) and at most one volley per tick. Dash is tick-exact: 4 ticks at 14.4 u/s (2.88 u), 5 i-frames, 44-tick cooldown; cannot fire during dash.
- Tick simulation (`sim`/`game`) is pure: no wall clock, sockets, DOM, or unseeded randomness. Only vote deadlines, disconnect grace, and lifecycle caps use injected server timestamps.

## Consequences

- Hits land where the shooter's rendered crosshair was, up to 250 ms of rewind; clients more than 250 ms behind must lead slightly.
- Own movement feels immediate; pushing against a braced teammate/enemy may need smoothing or, if tests show it, an approved approximation that feeds nearby actor circles into client replay (still server-authoritative).
- No client can declare hits, teleport, skip cooldowns, or bypass collision resolution; aimbots are limited to genuine aim vectors.
- JSON frames are inspectable now; `encodeFrame`/`decodeFrame` in `protocol` is the seam for a binary codec if profiling demands it. WebRTC/WebTransport is deferred until packet loss is measured as the bottleneck.

## Alternatives considered

- Client-authoritative relay: trivial to cheat and desync; rejected.
- Lockstep/rollback: unnecessary for co-op PvE at four players; adds input delay and complexity.
- Lag-compensated client projectiles: more moving parts and visual misprediction for little benefit in a PvE horde game; hitscan + rewound validation is simpler and fairer.
- Unreliable WebRTC/WebTransport in v0.1: extra handshake/UDP complexity; WebSockets are sufficient at 20 Hz co-op rates.
- Full physics engine (Rapier/Havok): unnecessary for flat circles, adds WASM bundle weight and cross-runtime determinism concerns.

## References

- `docs/system-contracts.md` C1, C2, C4, C7
- `docs/backlog.md` risks B-001–B-005, B-017–B-018
