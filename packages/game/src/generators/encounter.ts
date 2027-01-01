import type { EliteKind } from "../content/elites.js";
import type { EnemyKindForContent } from "../content/enemyKinds.js";
import { HEARTH_CONFIG } from "../content/hearth.js";
import {
  ATTACK_ROOM_CONFIG,
  DEFEND_ROOM_CONFIG,
  ENCOUNTER_DEPTHS,
  ENEMY_SPAWN_WEIGHT,
  ENEMY_THREAT_COST,
  PUZZLE_HARASSMENT_CONFIG,
  scaleEncounterBudget,
} from "../content/rooms.js";
import { roundHalfUp } from "../math.js";
import type { Rng } from "../rng.js";
import { rngForStream } from "../rng.js";

export type EncounterEnemyKind = EnemyKindForContent;

export type EnemyCounts = Readonly<Record<EncounterEnemyKind, number>>;

export interface SpawnBatchSpec {
  readonly portal: number;
  /** Telegraph start tick (enemies materialize 24 ticks later). */
  readonly atTick: number;
  readonly enemies: EnemyCounts;
}

export interface AttackWaveSpec {
  readonly waveIndex: number;
  readonly batches: readonly SpawnBatchSpec[];
}

export interface AttackEncounterSpec {
  readonly kind: "attack";
  readonly waves: readonly AttackWaveSpec[];
}

export interface DefendBatchSpec extends SpawnBatchSpec {
  readonly focus: "hearth" | "players";
}

export interface DefendEncounterSpec {
  readonly kind: "defend";
  readonly durationTicks: number;
  readonly batches: readonly DefendBatchSpec[];
}

export interface PuzzleHarassBatchSpec extends SpawnBatchSpec {
  readonly enemies: EnemyCounts;
}

export interface PuzzleHarassEncounterSpec {
  readonly kind: "puzzle_harass";
  readonly maxActive: number;
  readonly batches: readonly PuzzleHarassBatchSpec[];
}

export interface EliteEncounterSpec {
  readonly kind: "elite";
  readonly eliteKind: EliteKind;
}

export interface BossEncounterSpec {
  readonly kind: "boss";
  readonly bossKind: "long_night";
}

export type EncounterSpec =
  | AttackEncounterSpec
  | DefendEncounterSpec
  | PuzzleHarassEncounterSpec
  | EliteEncounterSpec
  | BossEncounterSpec;

export type EncounterKind = "attack" | "defend" | "puzzle_harass" | "elite" | "boss";

export interface GenerateEncounterInput {
  readonly runSeed: string;
  readonly nodeId: string;
  readonly kind: EncounterKind;
  readonly depth: number;
  readonly playerCount: number;
  /** Number of portals in the room layout (6-8 normally). */
  readonly portalCount: number;
  /** Required for elite encounters. */
  readonly eliteKind?: EliteKind;
  /** Defaults to "long_night" for boss encounters. */
  readonly bossKind?: "long_night";
}

export interface BuildPackOptions {
  readonly bulwarkCap?: number;
  readonly spitterCap?: number;
}

export interface BuiltPack {
  /** Exact threat spent (always equals the requested budget). */
  readonly threat: number;
  readonly counts: EnemyCounts;
}

/** Canonical type ordering used when expanding packs into spawn batches. */
export const PACK_BATCH_ORDER: readonly EncounterEnemyKind[] = Object.freeze([
  "bulwark",
  "spitter",
  "skitter",
  "gloomling",
]);

export function emptyEnemyCounts(): EnemyCounts {
  return Object.freeze({ gloomling: 0, skitter: 0, spitter: 0, bulwark: 0 });
}

export function packThreat(counts: EnemyCounts): number {
  return PACK_BATCH_ORDER.reduce((sum, kind) => sum + counts[kind] * ENEMY_THREAT_COST[kind], 0);
}

export function packSize(counts: EnemyCounts): number {
  return PACK_BATCH_ORDER.reduce((sum, kind) => sum + counts[kind], 0);
}

/** Expand counts into a deterministic enemy list ordered Bulwark, Spitter, Skitter, Gloomling. */
export function expandPackToEnemyList(counts: EnemyCounts): EncounterEnemyKind[] {
  const list: EncounterEnemyKind[] = [];
  for (const kind of PACK_BATCH_ORDER) {
    for (let i = 0; i < counts[kind]; i += 1) list.push(kind);
  }
  return list;
}

/** Split a pack into ordered batches of at most `maxBatchSize` enemies (each batch non-empty). */
export function splitPackIntoBatches(counts: EnemyCounts, maxBatchSize: number): EnemyCounts[] {
  if (!Number.isInteger(maxBatchSize) || maxBatchSize < 1) {
    throw new RangeError("maxBatchSize must be a positive integer");
  }
  const list = expandPackToEnemyList(counts);
  const batches: EnemyCounts[] = [];
  for (let start = 0; start < list.length; start += maxBatchSize) {
    const slice = list.slice(start, start + maxBatchSize);
    const batch: Record<EncounterEnemyKind, number> = {
      gloomling: 0,
      skitter: 0,
      spitter: 0,
      bulwark: 0,
    };
    for (const kind of slice) batch[kind] += 1;
    batches.push(Object.freeze(batch));
  }
  return batches;
}

function defaultBulwarkCap(depth: number): number {
  if (depth >= 4) return PACK_BUILD_LIMITS_DEPTH[4] ?? 3;
  if (depth === 3) return PACK_BUILD_LIMITS_DEPTH[3] ?? 2;
  return 0;
}

const PACK_BUILD_LIMITS_DEPTH: Readonly<Record<number, number>> = Object.freeze({
  3: 2,
  4: 3,
});

function defaultSpitterCap(depth: number): number {
  return Math.max(0, depth) * 2;
}

/**
 * Build a pack whose threat equals `budget` exactly (C5 §4.2).
 * Guarantees: depth >=2 & budget >=6 -> 1 Spitter; depth >=3 & remaining >=4 -> 1 Bulwark.
 * Packs fill remaining threat with weighted picks (Gloomling 5, Skitter 4, Spitter 2,
 * Bulwark 1) from uncapped affordable types, rerolling when a capped type is hit.
 */
export function buildPack(
  budget: number,
  pool: readonly EncounterEnemyKind[],
  depth: number,
  rng: Rng,
  options: BuildPackOptions = {},
): BuiltPack {
  if (!Number.isInteger(budget) || budget < 0) {
    throw new RangeError("pack budget must be a non-negative integer");
  }
  if (!Number.isInteger(depth) || depth < 1 || depth > 4) {
    throw new RangeError("pack depth must be 1-4");
  }
  const uniquePool = [...new Set(pool)];
  if (uniquePool.length === 0) throw new RangeError("pack pool must be non-empty");
  const bulwarkCap = options.bulwarkCap ?? defaultBulwarkCap(depth);
  const spitterCap = options.spitterCap ?? defaultSpitterCap(depth);
  const counts: Record<EncounterEnemyKind, number> = {
    gloomling: 0,
    skitter: 0,
    spitter: 0,
    bulwark: 0,
  };
  const has = (kind: EncounterEnemyKind): boolean => uniquePool.includes(kind);
  let remaining = budget;

  if (depth >= 2 && budget >= 6 && has("spitter")) {
    counts.spitter += 1;
    remaining -= ENEMY_THREAT_COST.spitter;
  }
  if (depth >= 3 && remaining >= 4 && has("bulwark") && bulwarkCap > 0) {
    counts.bulwark += 1;
    remaining -= ENEMY_THREAT_COST.bulwark;
  }

  const isCapped = (kind: EncounterEnemyKind): boolean =>
    (kind === "bulwark" && counts.bulwark >= bulwarkCap) ||
    (kind === "spitter" && counts.spitter >= spitterCap);
  const affordable = (): EncounterEnemyKind[] =>
    uniquePool.filter((kind) => ENEMY_THREAT_COST[kind] <= remaining);
  const weightOf = (kind: EncounterEnemyKind): number => ENEMY_SPAWN_WEIGHT[kind];

  while (remaining >= 1) {
    const candidates = affordable();
    if (candidates.length === 0) {
      throw new Error(
        `cannot spend remaining threat ${remaining} from pool ${uniquePool.join(",")}`,
      );
    }
    let chosen = rng.weightedPick(candidates, weightOf);
    if (isCapped(chosen)) {
      const uncapped = candidates.filter((kind) => !isCapped(kind));
      if (uncapped.length === 0) {
        throw new Error("all affordable enemy types are capped");
      }
      chosen = rng.weightedPick(uncapped, weightOf);
    }
    counts[chosen] += 1;
    remaining -= ENEMY_THREAT_COST[chosen];
  }

  return {
    threat: budget - remaining,
    counts: Object.freeze(counts),
  };
}

function freezeEnemyCounts(counts: EnemyCounts): EnemyCounts {
  return Object.freeze({
    gloomling: counts.gloomling,
    skitter: counts.skitter,
    spitter: counts.spitter,
    bulwark: counts.bulwark,
  });
}

function freezeBatch<T extends SpawnBatchSpec>(batch: T): T {
  return Object.freeze({ ...batch, enemies: freezeEnemyCounts(batch.enemies) });
}

function generateAttackEncounter(
  depth: 1 | 2 | 3 | 4,
  playerCount: number,
  portalCount: number,
  rng: Rng,
): AttackEncounterSpec {
  const config = ENCOUNTER_DEPTHS[depth];
  const waveBudget = scaleEncounterBudget(config.attackWaveBudget, playerCount);
  const waves: AttackWaveSpec[] = [];
  for (let waveIndex = 0; waveIndex < config.attackWaves; waveIndex += 1) {
    const pack = buildPack(waveBudget, config.pool, depth, rng);
    const chunks = splitPackIntoBatches(pack.counts, ATTACK_ROOM_CONFIG.maxBatchSize);
    const basePortal = rng.int(portalCount);
    const batches: SpawnBatchSpec[] = chunks.map((counts, k) =>
      freezeBatch({
        portal: (basePortal + k * ATTACK_ROOM_CONFIG.portalStep) % portalCount,
        atTick: ATTACK_ROOM_CONFIG.firstBatchTick + k * ATTACK_ROOM_CONFIG.batchIntervalTicks,
        enemies: counts,
      }),
    );
    waves.push(Object.freeze({ waveIndex, batches: Object.freeze(batches) }));
  }
  return Object.freeze({ kind: "attack", waves: Object.freeze(waves) });
}

function attackShareBudgets(total: number, batchCount: number): number[] {
  const base = Math.floor(total / batchCount);
  const remainder = total - base * batchCount;
  return Array.from({ length: batchCount }, (_, i) => base + (i < remainder ? 1 : 0));
}

function defendScheduleTicks(durationTicks: number, batchCount: number): number[] {
  const first = DEFEND_ROOM_CONFIG.firstTelegraphTick;
  const last = durationTicks - DEFEND_ROOM_CONFIG.lastTelegraphBeforeEndTicks;
  if (batchCount === 1) return [first];
  const ticks: number[] = [];
  for (let i = 0; i < batchCount; i += 1) {
    ticks.push(first + roundHalfUp((i * (last - first)) / (batchCount - 1)));
  }
  return ticks;
}

function generateDefendEncounter(
  depth: 1 | 2 | 3 | 4,
  playerCount: number,
  portalCount: number,
  rng: Rng,
): DefendEncounterSpec {
  const config = ENCOUNTER_DEPTHS[depth];
  const totalBudget = scaleEncounterBudget(config.defendTotalBudget, playerCount);
  const batchCount = DEFEND_ROOM_CONFIG.batchCountByDepth[depth];
  const shares = attackShareBudgets(totalBudget, batchCount);
  const packs = shares.map((share) => buildPack(share, config.pool, depth, rng));
  const startFocus: "hearth" | "players" = rng.int(2) === 0 ? "hearth" : "players";
  const focusFor = (index: number): "hearth" | "players" =>
    index % 2 === 0 ? startFocus : startFocus === "hearth" ? "players" : "hearth";
  const focusList = Array.from({ length: batchCount }, (_, i) => focusFor(i));
  const minHearth = Math.max(
    DEFEND_ROOM_CONFIG.minHearthBatches,
    Math.floor(batchCount * DEFEND_ROOM_CONFIG.minHearthFraction),
  );
  let hearthCount = focusList.filter((focus) => focus === "hearth").length;
  if (hearthCount < minHearth) {
    for (let i = 0; i < focusList.length && hearthCount < minHearth; i += 1) {
      if (focusList[i] === "players") {
        focusList[i] = "hearth";
        hearthCount += 1;
      }
    }
  }
  const portals = rng.shuffle(Array.from({ length: portalCount }, (_, i) => i));
  const durationTicks =
    HEARTH_CONFIG.defendDurationTicksByDepth[depth - 1] ??
    HEARTH_CONFIG.defendDurationTicksByDepth[0];
  const atTicks = defendScheduleTicks(durationTicks, batchCount);
  const batches: DefendBatchSpec[] = packs.map((pack, index) =>
    freezeBatch({
      portal: portals[index % portalCount] ?? 0,
      atTick: atTicks[index] ?? DEFEND_ROOM_CONFIG.firstTelegraphTick,
      focus: focusList[index] ?? "players",
      enemies: pack.counts,
    }),
  );
  batches.sort((a, b) => a.atTick - b.atTick);
  return Object.freeze({
    kind: "defend",
    durationTicks,
    batches: Object.freeze(batches),
  });
}

function generatePuzzleHarassEncounter(
  depth: 1 | 2 | 3 | 4,
  playerCount: number,
  portalCount: number,
  rng: Rng,
): PuzzleHarassEncounterSpec {
  const config = ENCOUNTER_DEPTHS[depth];
  const budget = scaleEncounterBudget(config.puzzleBudget, playerCount);
  const bulwarkCap = depth >= 3 ? PUZZLE_HARASSMENT_CONFIG.bulwarkPackCap : 0;
  const pack = buildPack(budget, config.pool, depth, rng, { bulwarkCap });
  const chunks = splitPackIntoBatches(pack.counts, PUZZLE_HARASSMENT_CONFIG.maxBatchSize);
  const portals = rng.shuffle(Array.from({ length: portalCount }, (_, i) => i));
  const batches: PuzzleHarassBatchSpec[] = chunks.map((counts, k) =>
    freezeBatch({
      portal: portals[k % portalCount] ?? 0,
      atTick:
        PUZZLE_HARASSMENT_CONFIG.firstTelegraphTick +
        k * PUZZLE_HARASSMENT_CONFIG.batchIntervalTicks,
      enemies: counts,
    }),
  );
  return Object.freeze({
    kind: "puzzle_harass",
    maxActive: PUZZLE_HARASSMENT_CONFIG.maxActive,
    batches: Object.freeze(batches),
  });
}

/**
 * Generate the deterministic encounter spec for a room (C5 §4) on the independent
 * `encounter` stream keyed by `(runSeed, nodeId, playerCount)`.
 */
export function generateEncounterSpec(input: GenerateEncounterInput): EncounterSpec {
  if (
    typeof input.runSeed !== "string" ||
    input.runSeed.length === 0 ||
    input.runSeed.length > 64
  ) {
    throw new RangeError("runSeed must be a non-empty string of at most 64 characters");
  }
  if (typeof input.nodeId !== "string") throw new RangeError("nodeId must be a string");
  if (!Number.isFinite(input.playerCount) || input.playerCount < 1 || input.playerCount > 4) {
    throw new RangeError("playerCount must be between 1 and 4");
  }
  if (!Number.isFinite(input.depth) || !Number.isInteger(input.depth)) {
    throw new RangeError("depth must be an integer");
  }
  if (!Number.isInteger(input.portalCount) || input.portalCount < 1) {
    throw new RangeError("portalCount must be a positive integer");
  }
  const playerCount = Math.floor(input.playerCount);
  const portalCount = input.portalCount;
  const depth = input.depth;
  if (input.kind === "elite") {
    if (depth !== 5) throw new RangeError("elite encounters require depth 5");
    const eliteKind = input.eliteKind;
    if (eliteKind !== "bully" && eliteKind !== "roller") {
      throw new RangeError("elite encounters require eliteKind bully or roller");
    }
    return Object.freeze({ kind: "elite", eliteKind });
  }
  if (input.kind === "boss") {
    if (depth !== 6) throw new RangeError("boss encounters require depth 6");
    if (input.bossKind !== undefined && input.bossKind !== "long_night") {
      throw new RangeError("unknown boss kind");
    }
    return Object.freeze({ kind: "boss", bossKind: "long_night" });
  }
  if (depth < 1 || depth > 4) {
    throw new RangeError(`${input.kind} encounters require depth 1-4`);
  }
  const normalDepth = depth as 1 | 2 | 3 | 4;
  const rng = rngForStream(input.runSeed, "encounter", input.nodeId, playerCount);
  if (input.kind === "attack") {
    return generateAttackEncounter(normalDepth, playerCount, portalCount, rng);
  }
  if (input.kind === "defend") {
    return generateDefendEncounter(normalDepth, playerCount, portalCount, rng);
  }
  return generatePuzzleHarassEncounter(normalDepth, playerCount, portalCount, rng);
}

/** Expected share budgets for Defend packs (equal base shares, remainder to earliest). */
export function defendShareBudgets(depth: number, playerCount: number): readonly number[] {
  const config = ENCOUNTER_DEPTHS[depth as 1 | 2 | 3 | 4];
  if (!config) throw new RangeError(`defend depth must be 1-4, got ${depth}`);
  const total = scaleEncounterBudget(config.defendTotalBudget, playerCount);
  const batchCount = DEFEND_ROOM_CONFIG.batchCountByDepth[depth as 1 | 2 | 3 | 4];
  return Object.freeze(attackShareBudgets(total, batchCount));
}

export { defendScheduleTicks };

function validateCounts(counts: EnemyCounts, fail: (message: string) => void): void {
  for (const kind of PACK_BATCH_ORDER) {
    const value = counts[kind];
    if (!Number.isInteger(value) || value < 0) {
      fail(`enemy count for ${kind} must be a non-negative integer`);
    }
  }
}

function validateBatchBasics(
  batch: SpawnBatchSpec,
  portalCount: number,
  fail: (message: string) => void,
): void {
  if (!Number.isInteger(batch.portal) || batch.portal < 0 || batch.portal >= portalCount) {
    fail(`portal index ${batch.portal} out of range 0-${portalCount - 1}`);
  }
  if (!Number.isInteger(batch.atTick) || batch.atTick < 0) {
    fail(`batch atTick must be a non-negative integer`);
  }
  if (packSize(batch.enemies) < 1) fail("batch must contain at least one enemy");
  validateCounts(batch.enemies, fail);
}

/**
 * Validate an encounter spec against C5 §4 for the given input context.
 * Returns error strings (empty when valid).
 */
export function validateEncounterSpec(
  encounter: EncounterSpec,
  context: {
    readonly depth: number;
    readonly playerCount: number;
    readonly portalCount: number;
    readonly eliteKind?: EliteKind;
  },
): string[] {
  const errors: string[] = [];
  const fail = (message: string): void => {
    errors.push(message);
  };
  const { depth, playerCount, portalCount } = context;
  if (encounter.kind === "elite") {
    if (depth !== 5) fail("elite encounter requires depth 5");
    if (context.eliteKind !== undefined && encounter.eliteKind !== context.eliteKind) {
      fail("eliteKind mismatch");
    }
    if (encounter.eliteKind !== "bully" && encounter.eliteKind !== "roller") {
      fail("invalid elite kind");
    }
    return errors;
  }
  if (encounter.kind === "boss") {
    if (depth !== 6) fail("boss encounter requires depth 6");
    if (encounter.bossKind !== "long_night") fail("bossKind must be long_night");
    return errors;
  }
  if (depth < 1 || depth > 4) {
    fail("normal encounters require depth 1-4");
    return errors;
  }
  const normalDepth = depth as 1 | 2 | 3 | 4;
  const config = ENCOUNTER_DEPTHS[normalDepth];
  const allowed = new Set<EncounterEnemyKind>(config.pool);

  if (encounter.kind === "attack") {
    const waveBudget = scaleEncounterBudget(config.attackWaveBudget, playerCount);
    if (encounter.waves.length !== config.attackWaves) {
      fail(`expected ${config.attackWaves} waves, got ${encounter.waves.length}`);
    }
    for (let w = 0; w < encounter.waves.length; w += 1) {
      const wave = encounter.waves[w];
      if (!wave) {
        fail(`wave ${w} is missing`);
        continue;
      }
      if (wave.waveIndex !== w) fail(`wave ${w} has wrong waveIndex ${wave.waveIndex}`);
      if (wave.batches.length === 0) fail(`wave ${w} has no batches`);
      let totalThreat = 0;
      let totalEnemies = 0;
      let basePortal: number | null = null;
      for (let k = 0; k < wave.batches.length; k += 1) {
        const batch = wave.batches[k];
        if (!batch) {
          fail(`wave ${w} batch ${k} is missing`);
          continue;
        }
        validateBatchBasics(batch, portalCount, fail);
        if (packSize(batch.enemies) > ATTACK_ROOM_CONFIG.maxBatchSize) {
          fail(`wave ${w} batch ${k} exceeds ${ATTACK_ROOM_CONFIG.maxBatchSize} enemies`);
        }
        const expectedTick =
          ATTACK_ROOM_CONFIG.firstBatchTick + k * ATTACK_ROOM_CONFIG.batchIntervalTicks;
        if (batch.atTick !== expectedTick) {
          fail(`wave ${w} batch ${k} atTick ${batch.atTick} != ${expectedTick}`);
        }
        const base =
          (((batch.portal - k * ATTACK_ROOM_CONFIG.portalStep) % portalCount) + portalCount) %
          portalCount;
        if (basePortal === null) basePortal = base;
        else if (base !== basePortal) fail(`wave ${w} portal progression mismatch`);
        for (const kind of PACK_BATCH_ORDER) {
          if (batch.enemies[kind] > 0 && !allowed.has(kind)) {
            fail(`enemy ${kind} not allowed at depth ${depth}`);
          }
        }
        totalThreat += packThreat(batch.enemies);
        totalEnemies += packSize(batch.enemies);
      }
      if (totalThreat !== waveBudget) {
        fail(`wave ${w} threat ${totalThreat} != ${waveBudget}`);
      }
      // The wave as a whole obeys pack guarantees/caps.
      const totals: Record<EncounterEnemyKind, number> = {
        gloomling: 0,
        skitter: 0,
        spitter: 0,
        bulwark: 0,
      };
      for (const batch of wave.batches) {
        if (!batch) continue;
        for (const kind of PACK_BATCH_ORDER) totals[kind] += batch.enemies[kind];
      }
      if (waveBudget >= 6 && depth >= 2 && totals.spitter < 1) {
        fail(`wave ${w} must include a guaranteed Spitter`);
      }
      if (depth >= 2 && totals.spitter > depth * 2) fail(`wave ${w} exceeds Spitter cap`);
      if (depth >= 3 && waveBudget - 2 >= 4 && totals.bulwark < 1) {
        fail(`wave ${w} must include a guaranteed Bulwark`);
      }
      const bulwarkCap = depth >= 4 ? 3 : depth === 3 ? 2 : 0;
      if (totals.bulwark > bulwarkCap) fail(`wave ${w} exceeds Bulwark cap`);
      if (totalEnemies < 1) fail(`wave ${w} is empty`);
    }
    return errors;
  }

  if (encounter.kind === "defend") {
    const totalBudget = scaleEncounterBudget(config.defendTotalBudget, playerCount);
    const batchCount = DEFEND_ROOM_CONFIG.batchCountByDepth[normalDepth];
    const expectedDuration = HEARTH_CONFIG.defendDurationTicksByDepth[normalDepth - 1] ?? 900;
    if (encounter.durationTicks !== expectedDuration) {
      fail(`defend durationTicks ${encounter.durationTicks} != ${expectedDuration}`);
    }
    if (encounter.batches.length !== batchCount) {
      fail(`expected ${batchCount} defend batches, got ${encounter.batches.length}`);
    }
    const shares = attackShareBudgets(totalBudget, batchCount);
    const expectedTicks = defendScheduleTicks(expectedDuration, batchCount);
    const sortedTicks = [...expectedTicks].sort((a, b) => a - b);
    let totalThreat = 0;
    let hearthCount = 0;
    const portalsSeen = new Set<number>();
    let previousFocus: "hearth" | "players" | null = null;
    for (let i = 0; i < encounter.batches.length; i += 1) {
      const batch = encounter.batches[i];
      if (!batch) {
        fail(`batch ${i} is missing`);
        continue;
      }
      validateBatchBasics(batch, portalCount, fail);
      if (batch.focus !== "hearth" && batch.focus !== "players") fail(`invalid focus`);
      if (batch.focus === "hearth") hearthCount += 1;
      if (previousFocus !== null && previousFocus === batch.focus) {
        fail("defend batch focuses must alternate");
      }
      previousFocus = batch.focus;
      if (batch.atTick !== sortedTicks[i]) {
        fail(`defend batch ${i} atTick ${batch.atTick} != ${sortedTicks[i]}`);
      }
      if (portalsSeen.has(batch.portal) && batchCount <= portalCount) {
        fail("defend portals must be distinct per batch");
      }
      portalsSeen.add(batch.portal);
      const threat = packThreat(batch.enemies);
      const share = shares[i] ?? 0;
      if (threat !== share) fail(`defend batch ${i} threat ${threat} != ${share}`);
      totalThreat += threat;
      for (const kind of PACK_BATCH_ORDER) {
        if (batch.enemies[kind] > 0 && !allowed.has(kind)) {
          fail(`enemy ${kind} not allowed at depth ${depth}`);
        }
      }
      if (share >= 6 && normalDepth >= 2 && batch.enemies.spitter < 1) {
        fail(`defend batch ${i} must include a guaranteed Spitter`);
      }
      const bulwarkCap = normalDepth >= 4 ? 3 : normalDepth === 3 ? 2 : 0;
      if (batch.enemies.bulwark > bulwarkCap) fail(`defend batch ${i} exceeds Bulwark cap`);
    }
    if (totalThreat !== totalBudget) fail(`defend threat ${totalThreat} != ${totalBudget}`);
    const minHearth = Math.max(1, Math.floor(batchCount * 0.4));
    if (hearthCount < minHearth) fail(`defend room requires at least ${minHearth} hearth batches`);
    return errors;
  }

  // puzzle_harass
  const budget = scaleEncounterBudget(config.puzzleBudget, playerCount);
  if (encounter.maxActive !== PUZZLE_HARASSMENT_CONFIG.maxActive) {
    fail(`puzzle harassment maxActive must be ${PUZZLE_HARASSMENT_CONFIG.maxActive}`);
  }
  let totalThreat = 0;
  let totalBulwark = 0;
  let totalSpitter = 0;
  for (let k = 0; k < encounter.batches.length; k += 1) {
    const batch = encounter.batches[k];
    if (!batch) {
      fail(`batch ${k} is missing`);
      continue;
    }
    validateBatchBasics(batch, portalCount, fail);
    if (packSize(batch.enemies) > PUZZLE_HARASSMENT_CONFIG.maxBatchSize) {
      fail(`puzzle batch ${k} exceeds ${PUZZLE_HARASSMENT_CONFIG.maxBatchSize} enemies`);
    }
    const expectedTick =
      PUZZLE_HARASSMENT_CONFIG.firstTelegraphTick + k * PUZZLE_HARASSMENT_CONFIG.batchIntervalTicks;
    if (batch.atTick !== expectedTick) {
      fail(`puzzle batch ${k} atTick ${batch.atTick} != ${expectedTick}`);
    }
    for (const kind of PACK_BATCH_ORDER) {
      if (batch.enemies[kind] > 0 && !allowed.has(kind)) {
        fail(`enemy ${kind} not allowed at depth ${depth}`);
      }
    }
    totalThreat += packThreat(batch.enemies);
    totalBulwark += batch.enemies.bulwark;
    totalSpitter += batch.enemies.spitter;
  }
  if (totalThreat !== budget) fail(`puzzle harassment threat ${totalThreat} != ${budget}`);
  if (depth >= 3 && totalBulwark > PUZZLE_HARASSMENT_CONFIG.bulwarkPackCap) {
    fail("puzzle harassment Bulwark cap is 1");
  }
  if (depth < 3 && totalBulwark > 0) fail("Bulwark cannot spawn in shallow puzzle harassment");
  if (depth >= 2 && budget >= 6 && totalSpitter < 1) {
    fail("puzzle harassment must include a guaranteed Spitter");
  }
  if (totalSpitter > depth * 2) fail("puzzle harassment exceeds Spitter cap");
  if (encounter.batches.length === 0) fail("puzzle harassment requires at least one batch");
  return errors;
}
