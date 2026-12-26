# Procedural Generation Contract (C5)

> Status: Locked for v0.1 (with user decisions applied) · Part of the plan in [`PLAN.md`](../PLAN.md) and [`docs/system-contracts.md`](./system-contracts.md).
> Scope: map, room layouts, encounters, puzzles, names, and boon offers. Everything here is **deterministic, pure, server-only** (`packages/game`), and never runs in the browser.

## 1. Ground rules

- **Authored building blocks, generated arrangement.** We author enemy types, boon cards, room-objective rules, layout archetypes, name/glyph banks, and fixed elite/boss encounters. The generators arrange and parameterize them. We do not noise-generate mazes or freeform geometry.
- **Determinism.** Generation is a pure function of `(runSeed, nodeId, streamName, playerCount)`; no `Math.random()`, no wall-clock, no locale-dependent behavior. The server stores the generated `RoomSpec` when a room starts so reconnects can never regenerate different content.
- **Bounded retries + fallback.** Every stochastic generator validates its candidate, rerolls with the same seeded RNG up to 50 attempts, then uses a precomputed canonical fallback and logs `{ seed, nodeId, generator, failedConstraint }`. Normal CI batches must record **zero fallbacks**; fallback paths are tested directly via fault injection.
- **Generated-on-demand, validated.** Map is generated at run start. A room is generated when entered from `(runSeed, nodeId, playerCount)`; names/types are already on the map.
- **Visible seeds.** `runSeed` is a server-generated 6-character code from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (31 chars). Display as `GRP-XXXXXX`. Seeds and node ids appear in logs and tests.

### 1.1 PRNG and streams

- Use a small standard 32-bit PRNG implemented in `packages/game/src/rng.ts` (e.g., `sfc32` seeded by a 128-bit state from a string hash such as `cyrb128`/FNV-1a mix). It must pass basic statistical smoke tests and produce identical output for identical strings across Node LTS versions (all generation runs server-side; cross-platform browser determinism is not required).
- Hash input string: `grouperer:v1|${runSeed}|${stream}|${nodeId ?? ""}|${playerCount ?? ""}`.
- **Stream names are fixed and independent** so adding calls in one subsystem never changes another: `map`, `names`, `reward`, `layout`, `encounter`, `puzzle`, plus optional `cosmetic`.
- Helpers: `int(n)` (uniform 0..n−1), `range(min,max)`, `pick(arr)`, `shuffle(arr)`, `weightedPick(items, weightFn)`. Calling order within a generator is fixed and covered by golden tests.

## 2. Map generation (`stream = "map"`)

### 2.1 Data model

```ts
type RoomType = "attack" | "defend" | "puzzle" | "elite" | "boss";
type EliteKind = "bully" | "roller";

type MapNode = {
  id: string;            // e.g. "n1-0" (layer-col)
  layer: number;         // 1..6
  col: number;           // 0..width-1
  x: number;             // normalized display x: (col + 1) / (width + 1)
  type: RoomType;
  name: string;          // generated, unique within map
  eliteKind?: EliteKind; // layer 5 only
};

type MapSpec = {
  seed: string;          // 6 chars
  layers: MapNode[][];   // index 0 = layer 1 ... index 5 = layer 6 (boss)
  nodes: MapNode[];
  edges: Array<[string, string]>; // only layer i -> i+1, sorted
  startNodeIds: string[];          // layer 1
  eliteNodeIds: string[];          // layer 5 (2)
  bossNodeId: string;              // layer 6
};
```

### 2.2 Widths and edges (exact algorithm)

1. `widths = [w1, w2, w3, 2, 2, 1]`, where `w1,w2,w3` are each drawn independently from `{2,3}` (seeded). Layer 4 is always width 2, layer 5 has exactly 2 elite nodes, layer 6 has exactly 1 boss node.
2. Create nodes `n{layer}-{col}` for each layer/col.
3. **Edges use the interval rule** (guarantees 1–2 children per node, ≥1 parent per non-start node, and no crossing edges):
   - For each adjacent layer pair with `wC` current nodes and `wN` next nodes:
     - For each parent `a` from `0..wC−1`: connect to every child `c` with `c ∈ [floor(a * wN / wC), floor((a + 1) * wN / wC)]`, clamped to `0..wN−1`.
   - Example `3 → 3`: parents give `{0,1}`, `{1,2}`, `{2}`. Example `2 → 1` (elite → boss): both elites connect to the boss. Example `2 → 2`: `{0,1}`, `{1}`.
   - Assertions: every node in layers 2–6 has ≥1 incoming edge; every node in layers 1–5 has 1–2 outgoing edges; edge pairs do not cross (`a1 < a2 ⇒ maxChild(a1) ≤ minChild(a2)`); all nodes reach the boss.
   - Node display x: `(col + 1) / (width + 1)`.
4. Elite kinds: layer 5 nodes get `eliteKind` by seeded shuffle of `["bully", "roller"]` — one of each. Layer 5 `type = "elite"`, layer 6 `type = "boss"`.

### 2.3 Type assignment (layers 1–4)

Constraints on **every complete path** from any layer-1 node to any layer-4 node (elite excluded):

1. Contains **at least one Attack, at least one Defend, and at least one Puzzle**.
2. Contains **at most two consecutive rooms of the same type**.
3. **Layer 1 contains at least one Attack node** (user decision, 2026-12-25). Other layer-1 nodes may be Defend or Puzzle; the team is never forced to start with Attack, but Attack is always available.

Algorithm:

- Enumerate all layer-1→layer-4 paths once (widths ≤3; at most a few dozen paths).
- Variable order: layer 1 cols, then layer 2 cols, etc. Try types in an order shuffled per node from stream `map`.
- Randomized backtracking with a **20,000-node step budget**; at leaves evaluate all constraints. Prune a branch as soon as a partially completed path already has three identical consecutive types, or cannot possibly include all three types in its remaining layers (e.g., only one slot left and two types still missing).
- If a full assignment is found, use it. If the budget is exhausted (expected to be effectively never), load the precomputed fallback type table for `(w1,w2,w3)` from `map-fallbacks.ts`, validate it, and log `map.type_fallback`. Fallback tables exist for all 8 width triples and are verified by tests.

### 2.4 Names

- Normal node names (layers 1–4) are generated from server-side word banks with templates such as: `The {adj} {noun}`, `The {noun} of {noun}`, `{number} {pluralNoun} and a {noun}`, `A Very {adj} {noun}`, `The {adj} {noun} Affair`. Keep ≤28 characters; sanitize to plain ASCII letters/spaces/apostrophes/hyphens.
- Elite names are fixed: *The Big Bully*, *The Big Roller*. Boss name is fixed: *The Long Night*.
- All normal names must be unique within a map. Draw up to 50 candidates per node from stream `names`; if exhausted, append a roman numeral (` II`, ` III`). Names are cosmetic and never parsed for gameplay.

### 2.5 Map validation and tests

- Assertions: layer count 6; widths as specified; layer 4 width 2; layer 5 width 2, types elite, one bully + one roller; layer 6 width 1 boss; edges sorted and adjacent-layer only; reachability; out/in degree; no crossings; path type constraints; layer-1 Attack present; unique non-empty names ≤28 chars; deterministic for the same seed.
- Batch test (CI): **200 seeds**, zero fallback, zero failed assertions, and histograms printed by `pnpm test:gen` (widths, types per layer, number of paths). Named regression seeds are kept in `packages/game/test/fixtures/seeds.ts`.

## 3. Room specification (`generateRoomSpec`)

Inputs: `runSeed`, `nodeId`, `playerCount` = connected players at room entry (1–4). Streams: `layout`, `encounter`, `puzzle`, `names` is not needed. Outputs (frozen):

```ts
type RoomSpec = {
  nodeId: string;
  type: "attack" | "defend" | "puzzle" | "elite" | "boss";
  depth: number;                 // 1..4 normal; 5 elite; 6 boss
  layout: LayoutSpec;
  encounter: EncounterSpec;      // Attack/Defend/Puzzle packs; Elite/Boss: eliteKind/bossKind
  puzzle?: PuzzleSpec;
};

type LayoutSpec = {
  archetype: "open" | "grove" | "twin_lanes" | "ring";
  halfW: number; halfD: number;  // playable rectangle [-halfW,halfW] x [-halfD,halfD]
  staticCircles: StaticCircle[]; // pillars + solid objective props; kind distinguishes visuals
  playerSpawns: Vec2[];          // always 4 slots, indexed by room roster slot
  portals: Vec2[];               // 6–8 edge points for enemy spawns
  hearth?: Vec2;                 // Defend
  bossSpawn?: Vec2;              // Elite/Boss
};

type StaticCircle = { x: number; z: number; r: number; kind: "pillar" | "hearth" | "obelisk" | "brazier" };
type Vec2 = { x: number; z: number };
```

### 3.1 Room dimensions and fixed fixtures

| Room depth | halfW | halfD |
| --- | --- | --- |
| 1 | 11 | 8 |
| 2 | 12 | 8.5 |
| 3 | 13 | 9.5 |
| 4 | 14 | 10 |
| 5 (elite) | 14 | 10.5 |
| 6 (boss) | 15 | 11 |

- **Player spawns (always 4):** `z = halfD − 2.2`; x positions evenly spaced: `-(halfW − 3)`, `-(halfW − 3)/3`, `+(halfW − 3)/3`, `+(halfW − 3)`. Roster slot `i` uses spawn `i`. (Solo/fewer players use their own slot; unused slots stay empty.)
- **Portals:** 8 candidate points inset 2.2 u from each wall (2 per side at ±40% of half-extent), each jittered by `rng.range(-0.8, 0.8)` along the wall, then validated to be ≥3.5 u from every player spawn and ≥2.5 u from each solid prop/pillar and inside bounds with 1.5 u clearance. Encounter batches choose a portal index from this list.
- **Elite/boss spawn:** `z = -(halfD − 3.2)`, `x = 0`.
- **Solid props:** Hearth r=1.1; Obelisk r=0.9; brazier r=0.9. They are added to `staticCircles` and therefore count for movement, collision, and path checks. Pads/sockets/embers are decals and non-solid.

### 3.2 Layout archetypes and placement rules

Archetype weights (seeded pick; if a candidate fails, the next attempt picks again):

| Archetype | Attack | Defend | Puzzle | Elite/Boss | Shape |
| --- | --- | --- | --- | --- | --- |
| `open` | 35% | 10% | 30% | 40% | 0–3 small pillars (r 0.7–1.0) |
| `grove` | 30% | 20% | 30% | 30% | 5–8 pillars (r 0.7–1.3) |
| `twin_lanes` | 20% | 30% | 20% | 30% | two clusters of 3–4 pillars (r 0.7–1.2) left/right of center, leaving a central lane ≥3.2 u wide between cluster edges |
| `ring` | 15% | 40% | 20% | not used | 5–7 pillars on a radius 4.0–5.2 ring around the objective/anchor with at least one angular gap ≥55° between adjacent pillar centers (≈ ≥3.5 u edge gap at r≈4.5) |

Placement order and constraints:

1. **Anchor first:** Defend → Hearth at a seeded point within 3.5 u of room center; Puzzle Rune → Obelisk within 2.5 u of center; Puzzle Ember → brazier within 2.5 u of center. Must be inside bounds with margin 4.0 u. Ring archetype centers its pillar ring on this anchor (for non-Ring rooms, the anchor is still the placement reference).
2. **Spawns** as above; **portals** as above.
3. **Pillars:** center inside bounds shrunk by `r + 2.0` (edge-to-wall clearance ≥2.0 u). Pairwise pillar **edge gap ≥2.4 u**. Pillar edge to any solid prop edge ≥2.4 u. On `ring`, pillars are placed on the ring around the anchor; on `twin_lanes`, clusters sit at x ≈ ±(0.42 × halfW) with z spread around center; other archetypes use rejection sampling inside the usable rectangle, avoiding the spawn/portal clearance zones (pillar edge ≥1.6 u from player spawn points and portal points).
4. **Reject and reroll** the whole layout (same archetype or new weighted pick) if any constraint fails, up to 50 attempts, then use the canonical fallback.

### 3.3 Defend Hearth

- `staticCircles` gets `{ kind:"hearth", r:1.1, ...hearth }`. Bound: no pillar/portal/spawn within the clearances above.
- The Hearth is never missing in Defend, and never present in other room types. No carry-over HP between rooms. Initial HP 180.

### 3.4 Puzzle components

All components are seeded from stream `puzzle` (after layout success; placed with clearance checks; if placement fails, reroll the whole room layout).

#### Rune Relay

- **Pads:** `4` for playerCount 1–2, `5` for 3–4. Each pad is a non-solid disc r=0.9 with a unique glyph from the six-glyph set `{moon, leaf, eye, key, star, spoon}` (shape + color + name).
- **Placement:** pad centers inside bounds with 1.5 u margin, ≥2.5 u from player spawns, ≥2.0 u from portals, ≥1.5 u from static circle edges, and pairwise ≥4.0 u apart.
- **Sequence:** length `3` for 1–2 players, `4` for 3–4, drawn without replacement from glyphs that were placed on pads. The remaining pad glyph(s) are decoys. The full sequence is always shown on the Obelisk/HUD (no memory test). Store `pads` in deterministic order by glyph id.
- **Obelisk:** solid prop r=0.9 at the anchor, added to `staticCircles`.

#### Ember Delivery

- **Embers / sockets:** `2` for 1–2 players, `3` for 3–4. Socket glyphs are unique, drawn from the six-glyph set (different from ember's carried glyph? each ember is bound one-to-one to a socket glyph). Embers start on the brazier at the anchor; sockets are placed in free zones.
- **Socket placement:** inside bounds with 1.5 u margin, ≥6.0 u from brazier center, ≥3.5 u from each other, ≥2.0 u from static circle edges, ≥2.0 u from player spawns, ≥2.0 u from portals.
- **Brazier:** solid prop r=0.9 at anchor, added to `staticCircles`.

### 3.5 Path and clearance validation

- Grid BFS at 0.25 u resolution over cells whose center lies inside bounds shrunk by 0.55 u and outside every static circle inflated by 0.55 u (player radius). Also check that a 0.95 u-radius actor (Bulwark radius 1.0 minus tolerance 0.05) has at least one route from the north boss/elite area to the anchor in Defend/Elite/Boss rooms? For non-Defend/Elite/Boss, only player connectivity is required; Bulwarks may be blocked by narrow gaps, which is acceptable body-blocking. In Defend rooms, the generated gaps are ≥2.4 u so Bulwarks can pass somewhere; do not require multiple routes.
- BFS start cells: each player spawn and each portal's nearest walkable cell. Required reachable: all player spawns mutually reachable; at least one walkable cell within interaction radius of every pad, socket, ember spawn, solid prop, and portal.
- Reroll layout if any required cell is unreachable; after 50 failures use the canonical fallback layout for `(room type, depth)`.

### 3.6 Canonical fallbacks

`room-fallbacks.ts` contains hand-authored (code-defined) valid layouts per room type and depth: fixed bounds, 4 spawns, 8 portals, a small pillar set, anchor, and puzzle components (for puzzles: fixed pads/sockets with valid distances). Every fallback is run through the same validators in unit tests. Fallbacks are never selected in normal 200-seed batches; tests invoke them directly.

## 4. Encounter generation (`stream = "encounter"`)

### 4.1 Enemy costs, pools, budgets

| Depth | Enemy pool | Guaranteed in pack (if allowed and budget permits) | Threat budgets |
| --- | --- | --- | --- |
| 1 | Gloomling(1), Skitter(1) | none | Attack 10/wave ×2; Defend 24 total/45 s; Puzzle 6 |
| 2 | + Spitter(2) | 1 Spitter | Attack 14/wave ×2; Defend 32 total/50 s; Puzzle 7 |
| 3 | + Bulwark(4) | 1 Spitter + 1 Bulwark | Attack 16/wave ×3; Defend 40 total/55 s; Puzzle 8 |
| 4 | all four | 1 Spitter + 1 Bulwark | Attack 20/wave ×3; Defend 48 total/60 s; Puzzle 10 |

- **Player scaling:** `scale = 1 + 0.35 × (playerCount − 1)`; `round(base × scale)` (round half up) for every base budget above and for Defend durations? **Durations are not scaled** (45/50/55/60 s). Wave counts fixed by depth.
- Threat weights/costs: Gloomling 1, Skitter 1, Spitter 2, Bulwark 4.

### 4.2 `buildPack(budget, pool, depth, rng)`

1. Start counts at zero. If depth ≥2 and budget ≥6: add 1 Spitter (cost 2). If depth ≥3 and remaining ≥4: add 1 Bulwark (cost 4). (Guarantees variety; pools by depth already gate this.)
2. While `remaining ≥ 1`, choose a type from the pool with cost ≤ remaining using weights: Gloomling 5, Skitter 4, Spitter 2 (if depth ≥2), Bulwark 1 (if depth ≥3). Bulwark count cap: 2 per pack at depth 3, 3 at depth 4 (including the guaranteed one); Spitter count cap: depth × 2. If the weighted roll hits a capped type, reroll from uncapped affordable types; if only 1-cost types remain, choose Gloomling/Skitter with weights 5/4. Add one enemy, subtract cost, repeat.
3. Return `{ threat: sum(cost×count) === budget, counts }`. Threat must equal the budget exactly (validated in tests).

### 4.3 Attack rooms (`EncounterSpec.kind = "attack"`)

- `waveCount = 2` at depth 1–2, `3` at depth 3–4. Wave budgets = scaled depth budget per wave (e.g., 4p depth 4: 20 × 2.05 = 41 per wave).
- For each wave, call `buildPack(waveBudget, pool, depth, rng)`.
- Split each wave's enemies into **batches of ≤8 enemies**, ordering types so each batch has at least one enemy. Batches spawn sequentially: batch `k` uses portal index `(basePortal + k * 3) mod portals.length` where `basePortal = rng.int(portals.length)`; batch schedule `atTick = 20 + k * 20` (telegraph starts at 1.0 s intervals, 1.2 s telegraph, materialize at +24 ticks). Scheduled spawns wait if active enemies are at cap 40.
- Next wave begins after all enemies of the current wave are dead and a **30-tick (1.5 s)** beat; it uses a newly seeded batch schedule from `rng`. Room clears when the last wave has no alive/pending enemies.
- `EncounterSpec` stores `[{ waveIndex, batches: [{ portal, atTick, enemies: counts }] }]` per wave.

### 4.4 Defend rooms (`EncounterSpec.kind = "defend"`)

- Total budget = rounded `baseTotal × scale` (e.g., 4p depth 1: 24×2.05 = 49).
- `batchCount = 2` at depth 1, `3` at depth 2, `4` at depth 3–4.
- Split total budget into `batchCount` shares: equal base shares, any remainder added to the earliest batches; each share must be ≥2. For each batch call `buildPack(share, pool, depth, rng)`.
- Focus: assign each batch `"hearth"` or `"players"`, alternating after a seeded starting focus, guaranteeing at least 40% (rounded down, minimum 1) are `hearth`. At depth 1 with two batches this yields one hearth and one players batch.
- Timing: telegraphs start at `0.5 s`, then evenly spaced so the last batch telegraphs at `duration − 8 s`; enemies materialize 1.2 s after their telegraph. Batch schedules are sorted by time; ties use batch index. Portals chosen distinctly per batch where possible.
- Hearth timer counts down only in `active`; at 0 → cleared (remaining enemies crumble and stop mattering); Hearth 0 → failed. Active enemy cap 40 applies (pending wait).

### 4.5 Puzzle harassment (`EncounterSpec.kind = "puzzle_harass"`)

- Budget = scaled depth base (6/7/8/10). Pool: depth 1 `{Gloomling, Skitter}`, depth 2 adds Spitter, depth 3–4 adds Bulwark with **pack cap 1** (so the guaranteed Bulwark rule in `buildPack` is applied once, only when depth ≥3).
- Call `buildPack(budget, restrictedPool, depth, rng)` with `bulwarkCap = depth ≥3 ? 1 : 0`. Split into batches of ≤2 enemies (types ordered Bulwark, Spitter, Skitter, Gloomling). First batch telegraphs at `3 s`; every next batch 5 s later.
- Harassment cap: **6 active harassment enemies** (spawns wait until active count drops below 6). Harassment stops immediately when the puzzle completes.

### 4.6 Elite and boss rooms

No packs are generated. `EncounterSpec` is `{ kind:"elite", eliteKind }` or `{ kind:"boss", bossKind:"long_night" }`; stats/timelines are fixed authored content in `game/src/content/` (see `docs/system-contracts.md` C6). Layout still comes from the layout generator (elite/boss archetypes, no center anchor prop).

## 5. Boon offers

Handled by `generateBoonOffer(runSeed, nodeId, roomType, ownedBoons, stream "reward")`, defined in C4 of `docs/system-contracts.md`: three distinct eligible boons; weights Common 3, Rare 1, Cursed 1; elite rooms guarantee at least one eligible non-common (rare or cursed) by replacing a common slot when needed. Not generated at the final boss.

## 6. Validation, fallbacks, and tests

- **No fallbacks in normal batches.** `pnpm test:gen` runs:
  - 200 map seeds: all invariants, zero fallbacks, zero type-solver fallbacks.
  - 200 seeds × each normal room type × depth 1–4 × playerCount ∈ {1,2,4}: valid layout, reachable objectives, valid puzzle placement, zero fallbacks. (If runtime is too long for CI, keep ≥50 seeds per combination and run 200 in the full/nightly suite; never go below 50.)
  - 200 seeds × depth/type/playerCount encounters: exact budget, allowed types, caps, deterministic equality on two calls.
  - Fallback fixtures: canonical fallback layouts and type tables pass validators; fallback selection is tested by injecting a 0-attempt limit into the generator.
- **Named regression seeds** in `packages/game/test/fixtures/seeds.ts` (e.g., one typical, one 4-player depth-4, one previously failing) are re-run after every generator change.
- **Determinism** tests hash generated specs for fixed seeds; any change to generator algorithms requires updating the golden hash intentionally in the same commit.
- **Error reporting:** fallback logs include seed, node id, generator name, and the failed constraint; never include player data.
- **Performance:** generation must complete in <5 ms p95 per room and <5 ms per map on a small instance (measured by `pnpm test:gen` benchmark); BFS/backtracking work is bounded.

## 7. Decision log for this contract

| Decision | Choice | Source |
| --- | --- | --- |
| Seed visibility | Shown in map header and results | Plan |
| Layer widths | L1–L3 ∈ {2,3}; L4=2; L5=2 elites; L6=1 boss | Plan |
| Layer-1 types | Mix of A/D/P with **at least one Attack guaranteed** | User, 2026-12-25 |
| Path variety | Every layer-1→4 path has A, D, P, and no 3 same in a row | Plan |
| Edge algorithm | Interval rule (non-crossing, 1–2 out, ≥1 in) | This contract |
| Maps/rooms per run | 1 map, 6 rooms (4 normal + elite + boss) | Plan |
| Puzzle variant counts | Rune Relay 4/5 pads, sequence 3/4; Ember Delivery 2/3 embers | This contract |
| Enemy counts scale by | Connected players at room entry | This contract |
| Normal enemy HP scaling | None (counts only); elites/boss use `[1.0, 1.4, 1.75, 2.0]` | Plan |
