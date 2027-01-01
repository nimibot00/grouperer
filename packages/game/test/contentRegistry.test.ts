import { DT } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import {
  ACTOR_STATS,
  ATTACK_ROOM_CONFIG,
  BASE_PLAYER_HP,
  BIG_BULLY_CONFIG,
  BIG_ROLLER_CONFIG,
  BOON_DEFINITIONS,
  BOSS_CONFIGS,
  BULWARK_CONFIG,
  bossPhaseFor,
  CONTRACT_EVENT_CODES,
  DEFEND_ROOM_CONFIG,
  ELITE_CONFIGS,
  EMBER_DELIVERY_CONFIG,
  ENCOUNTER_DEPTHS,
  ENCOUNTER_SCALING,
  ENEMY_SPAWN_WEIGHT,
  ENEMY_THREAT_COST,
  emberCountFor,
  eventCodeFor,
  GAMEPLAY_EVENT_CODES,
  GLOBAL_CAPS,
  GLOOMLING_CONFIG,
  HEARTH_CONFIG,
  INTERACT_CONFIG,
  INTERNAL_EVENT_CODE,
  PACK_BUILD_LIMITS,
  PLAYER_COUNT_HP_MULT,
  PUZZLE_HARASS_CONFIG,
  PUZZLE_HARASSMENT_CONFIG,
  ROOM_TIMINGS,
  RUN_CONFIG,
  RUNE_PLACEMENT,
  RUNE_RELAY_CONFIG,
  runePadCount,
  runeSequenceLength,
  SKITTER_CONFIG,
  SPITTER_CONFIG,
  scaleBossHp,
  scaleEncounterBudget,
  THE_LONG_NIGHT_CONFIG,
} from "../src/index.js";

describe("global caps and timings", () => {
  it("derives run starting HP from the single balance.ts player base (B-024)", () => {
    expect(RUN_CONFIG.startHp).toBe(BASE_PLAYER_HP);
    expect(ACTOR_STATS.player.maxHp).toBe(BASE_PLAYER_HP);
  });

  it("matches C6 §1 global caps and C3/C6 room timings", () => {
    expect(GLOBAL_CAPS).toEqual({
      maxPlayers: 4,
      maxActiveEnemies: 40,
      maxEnemyProjectiles: 64,
      maxLaunchedEnemies: 12,
      maxPuzzleHarassmentEnemies: 6,
      maxEventsPerTick: 128,
    });
    expect(ROOM_TIMINGS).toMatchObject({
      introTicks: 40,
      clearedTicks: 24,
      failedTicks: 24,
      spawnTelegraphTicks: 24,
      attackWaveBeatTicks: 30,
      attackFirstBatchTick: 20,
      attackBatchIntervalTicks: 20,
      defendFirstTelegraphTick: 10,
      defendLastTelegraphBeforeEndTicks: 160,
      puzzleFirstTelegraphTick: 60,
      puzzleBatchIntervalTicks: 100,
    });
  });
});

describe("event code registry", () => {
  it("locks the C6 §6 event code list and maps every internal event type", () => {
    expect(GAMEPLAY_EVENT_CODES).toEqual(CONTRACT_EVENT_CODES);
    expect(new Set(GAMEPLAY_EVENT_CODES).size).toBe(CONTRACT_EVENT_CODES.length);
    expect(GAMEPLAY_EVENT_CODES).toHaveLength(46);
    const internalTypes = Object.keys(INTERNAL_EVENT_CODE).sort();
    expect(internalTypes).toEqual(
      [
        "beam",
        "bonk",
        "boss_death",
        "boss_phase",
        "boss_shockwave_telegraph",
        "boss_shockwave_tick",
        "boss_stomp_impact",
        "boss_stomp_telegraph",
        "boss_summon",
        "boss_volley",
        "charge_impact",
        "charge_stun",
        "charge_telegraph",
        "dash",
        "downed",
        "ember_deposit",
        "ember_drop",
        "ember_pickup",
        "ember_roll",
        "ember_wrong_socket",
        "hearth_damage",
        "hit",
        "kill",
        "launch",
        "melee_hit",
        "orb_blocked",
        "orb_hit_hearth",
        "orb_hit_player",
        "orb_hit_world",
        "orb_spawn",
        "out",
        "pinball_hit",
        "revive_complete",
        "roller_ring",
        "room_clear",
        "room_failed",
        "rune_error",
        "rune_pad_complete",
        "rune_solved",
        "shove",
        "slam_impact",
        "slam_telegraph",
        "spawn",
        "spawn_telegraph",
        "wall_bonk",
        "wave_start",
      ].sort(),
    );
    for (const code of Object.values(INTERNAL_EVENT_CODE)) {
      expect(GAMEPLAY_EVENT_CODES).toContain(code);
    }
    expect(
      eventCodeFor({ type: "melee_hit", enemyId: 1, targetId: 2, damage: 8, x: 0, z: 0 }),
    ).toBe("hit");
    expect(eventCodeFor({ type: "wall_bonk", playerId: 1 })).toBe("wall_bonk");
  });
});

describe("enemy and actor content matches C6", () => {
  it("actor base stats match the C6 tables", () => {
    expect(ACTOR_STATS.player).toEqual({ radius: 0.55, baseMass: 2, maxHp: 100 });
    expect(ACTOR_STATS.gloomling).toEqual({ radius: 0.55, baseMass: 1, maxHp: 30 });
    expect(ACTOR_STATS.skitter).toEqual({ radius: 0.42, baseMass: 0.6, maxHp: 18 });
    expect(ACTOR_STATS.spitter).toEqual({ radius: 0.6, baseMass: 1.2, maxHp: 26 });
    expect(ACTOR_STATS.bulwark).toEqual({ radius: 1, baseMass: 6, maxHp: 150 });
    expect(ACTOR_STATS.big_bully).toEqual({ radius: 1.7, baseMass: 14, maxHp: 520 });
    expect(ACTOR_STATS.big_roller).toEqual({ radius: 1.5, baseMass: 12, maxHp: 460 });
    expect(ACTOR_STATS.long_night).toEqual({ radius: 2.2, baseMass: 24, maxHp: 1600 });
  });

  it("normal enemy configs match C6 §2", () => {
    expect(GLOOMLING_CONFIG).toEqual({
      kind: "gloomling",
      speed: 2.9,
      reach: 0.25,
      strikeReachSlack: 0.25,
      windupTicks: 6,
      recoverTicks: 10,
      damagePlayer: 8,
      damageHearth: 6,
    });
    expect(SKITTER_CONFIG).toEqual({
      kind: "skitter",
      speed: 4.8,
      reach: 0.15,
      strikeReachSlack: 0.25,
      windupTicks: 4,
      recoverTicks: 7,
      damagePlayer: 7,
      damageHearth: 7,
    });
    expect(SPITTER_CONFIG).toEqual({
      speed: 2.4,
      minRange: 6,
      maxRange: 10,
      attackMinRange: 5,
      attackMaxRange: 11,
      windupTicks: 12,
      cooldownTicks: 48,
      orbRadius: 0.22,
      orbSpeed: 7,
      orbDamage: 12,
      orbTtlTicks: 80,
    });
    expect(BULWARK_CONFIG).toEqual({
      speed: 1.7,
      slamPlayerGap: 0.6,
      slamWindupTicks: 18,
      slamRecoverTicks: 24,
      slamCooldownTicks: 56,
      slamRadius: 3.2,
      slamDamagePlayer: 20,
      slamDamageHearth: 18,
      slamKnockback: 6,
    });
  });
});

describe("elite configs match C6 §3", () => {
  it("HP scaling by connected players rounds half up and clamps 1-4", () => {
    expect(PLAYER_COUNT_HP_MULT).toEqual([1.0, 1.4, 1.75, 2.0]);
    expect([1, 2, 3, 4].map((p) => scaleBossHp(520, p))).toEqual([520, 728, 910, 1040]);
    expect([1, 2, 3, 4].map((p) => scaleBossHp(460, p))).toEqual([460, 644, 805, 920]);
    expect([1, 2, 3, 4].map((p) => scaleBossHp(1600, p))).toEqual([1600, 2240, 2800, 3200]);
    expect(scaleBossHp(520, 0)).toBe(520);
    expect(scaleBossHp(520, 9)).toBe(1040);
    // Half-up rounding: 460 * 1.75 = 805; 1600 * 1.75 = 2800.
    expect(scaleBossHp(100, 2)).toBe(140);
    expect(scaleBossHp(5, 2)).toBe(7); // 7.0
    expect(scaleBossHp(1, 3)).toBe(2); // 1.75 -> 2
  });

  it("Big Bully and Big Roller values match C6", () => {
    expect(BIG_BULLY_CONFIG).toMatchObject({
      kind: "bully",
      actorKind: "big_bully",
      baseHp: 520,
      radius: 1.7,
      mass: 14,
      speed: 1.4,
      slamRange: 3.2,
      slamWindupTicks: 16,
      slamDamage: 18,
      slamKnockback: 6,
      slamRecoverTicks: 20,
      slamCooldownTicks: 60,
      chargeMinRange: 5,
      chargeMaxRange: 12,
      chargeMaxDistance: 14,
      chargeWidth: 2.2,
      chargeWindupTicks: 18,
      chargeSpeed: 15,
      chargeDamage: 22,
      chargeKnockback: 10,
      chargeStunTicks: 24,
      chargeStunnedDamageMult: 1.5,
      chargeRecoverTicks: 16,
      chargeCooldownTicks: 80,
      touchDamage: 10,
      touchCooldownTicks: 16,
    });
    expect(BIG_ROLLER_CONFIG).toMatchObject({
      kind: "roller",
      actorKind: "big_roller",
      baseHp: 460,
      radius: 1.5,
      mass: 12,
      speed: 6.5,
      contactDamage: 14,
      contactKnockback: 8,
      contactCooldownTicks: 16,
      ringIntervalTicks: 140,
      ringStopTicks: 20,
      ringOrbCount: 8,
      ringAngleStepDeg: 45,
      ringOrbSpeed: 6.5,
      ringOrbDamage: 11,
      ringOrbRadius: 0.22,
      ringOrbTtlTicks: 80,
      shoveDamage: 6,
      shoveSlowMult: 0.5,
      shoveSlowTicks: 30,
      shoveDeflectDeg: 15,
    });
    expect(ELITE_CONFIGS.bully).toBe(BIG_BULLY_CONFIG);
    expect(ELITE_CONFIGS.roller).toBe(BIG_ROLLER_CONFIG);
    expect(ACTOR_STATS.big_bully.maxHp).toBe(BIG_BULLY_CONFIG.baseHp);
    expect(ACTOR_STATS.big_roller.maxHp).toBe(BIG_ROLLER_CONFIG.baseHp);
  });
});

describe("boss config matches C6 §4", () => {
  it("The Long Night values, phases, add waves, abilities and cooldowns", () => {
    expect(THE_LONG_NIGHT_CONFIG).toMatchObject({
      kind: "long_night",
      baseHp: 1600,
      radius: 2.2,
      mass: 24,
      speed: 1.4,
      contactDamage: 12,
      contactKnockback: 8,
      contactCooldownTicks: 18,
      addTelegraphTicks: 24,
      phaseThresholds: [0.66, 0.33],
      abilityCooldownTicksByPhase: { 1: 90, 2: 80, 3: 64 },
      stompRadius: 3.8,
      volleyOrbCountByPhase: { 1: 6, 2: 6, 3: 8 },
      volleySpreadDeg: 60,
      volleyOrbSpeed: 6,
      volleyOrbRadius: 0.25,
      volleyOrbTtlTicks: 80,
      shockwaveStartRadius: 2.5,
      shockwaveEndRadius: 8.5,
      shockwaveSpeed: 12,
      shockwaveDurationTicks: 10,
      shockwaveHitBand: 0.45,
      maxSameAbilityInRow: 2,
      enemyCapForAdds: 40,
    });
    expect(THE_LONG_NIGHT_CONFIG.addWaves).toEqual([
      {
        hpFraction: 0.66,
        adds: [
          { kind: "gloomling", count: 2 },
          { kind: "skitter", count: 2 },
        ],
      },
      {
        hpFraction: 0.33,
        adds: [
          { kind: "gloomling", count: 2 },
          { kind: "skitter", count: 2 },
        ],
      },
      {
        hpFraction: 0.15,
        adds: [
          { kind: "gloomling", count: 2 },
          { kind: "skitter", count: 1 },
        ],
      },
    ]);
    expect(THE_LONG_NIGHT_CONFIG.abilities.stomp).toEqual({
      kind: "stomp",
      legalPhases: [1, 2, 3],
      windupTicks: 20,
      damage: 24,
      knockback: 9,
    });
    expect(THE_LONG_NIGHT_CONFIG.abilities.volley).toEqual({
      kind: "volley",
      legalPhases: [1, 2, 3],
      windupTicks: 14,
      damage: 12,
      knockback: 0,
    });
    expect(THE_LONG_NIGHT_CONFIG.abilities.shockwave).toEqual({
      kind: "shockwave",
      legalPhases: [2, 3],
      windupTicks: 16,
      damage: 16,
      knockback: 6,
    });
    expect(BOSS_CONFIGS.long_night).toBe(THE_LONG_NIGHT_CONFIG);
    expect(ACTOR_STATS.long_night.maxHp).toBe(THE_LONG_NIGHT_CONFIG.baseHp);
  });

  it("keeps the Shockwave expansion consistent at 20 Hz (B-025)", () => {
    const config = THE_LONG_NIGHT_CONFIG;
    expect(config.shockwaveDurationTicks).toBe(10);
    expect(
      config.shockwaveStartRadius + config.shockwaveSpeed * DT * config.shockwaveDurationTicks,
    ).toBeCloseTo(config.shockwaveEndRadius, 10);
  });

  it("bossPhaseFor uses >66% P1, 66-33% P2, <33% P3", () => {
    expect(bossPhaseFor(1600, 1600)).toBe(1);
    expect(bossPhaseFor(1057, 1600)).toBe(1); // 66.06%
    expect(bossPhaseFor(1056, 1600)).toBe(2); // exactly 66%
    expect(bossPhaseFor(528, 1600)).toBe(2); // exactly 33%
    expect(bossPhaseFor(527, 1600)).toBe(3);
    expect(bossPhaseFor(0, 1600)).toBe(3);
    expect(bossPhaseFor(0, 0)).toBe(3);
  });
});

describe("hearth and puzzle configs match C6/C2/generators", () => {
  it("Hearth and prop config plus defend timers", () => {
    expect(HEARTH_CONFIG).toEqual({
      hp: 180,
      radius: 1.1,
      obeliskRadius: 0.9,
      brazierRadius: 0.9,
      defendDurationSecondsByDepth: [45, 50, 55, 60],
      defendDurationTicksByDepth: [900, 1000, 1100, 1200],
    });
  });

  it("Rune Relay and Ember Delivery counts, radii and timings", () => {
    expect([1, 2, 3, 4].map(runePadCount)).toEqual([4, 4, 5, 5]);
    expect([1, 2, 3, 4].map(runeSequenceLength)).toEqual([3, 3, 4, 4]);
    expect([1, 2, 3, 4].map(emberCountFor)).toEqual([2, 2, 3, 3]);
    expect(RUNE_RELAY_CONFIG).toEqual({ padRadius: 0.9, occupancyTicks: 12 });
    expect(EMBER_DELIVERY_CONFIG).toEqual({
      pickupRadius: 1.4,
      depositRadius: 1.6,
      rollDistance: 2.5,
      rollTicks: 7,
      rollSpeed: 2.5 / (7 * 0.05),
      pickupLockTicks: 12,
    });
    expect(EMBER_DELIVERY_CONFIG.rollSpeed).toBeCloseTo(7.142857, 5);
    expect(INTERACT_CONFIG).toEqual({
      reviveRadius: 2.2,
      reviveAnchorRadius: 0.4,
      reviveRechannelLockTicks: 6,
    });
    expect(RUNE_PLACEMENT).toEqual({
      margin: 1.5,
      spawnClearance: 2.5,
      portalClearance: 2.0,
      staticEdgeClearance: 1.5,
      padSpacing: 4.0,
    });
    expect(PUZZLE_HARASS_CONFIG).toMatchObject({
      firstTelegraphTick: 60,
      batchIntervalTicks: 100,
      maxBatchSize: 2,
      maxActive: 6,
      bulwarkPackCap: 1,
    });
  });
});

describe("encounter registry matches generators §4", () => {
  it("depth tables, costs, weights and guarantees", () => {
    expect(ENCOUNTER_DEPTHS[1]).toEqual({
      depth: 1,
      attackWaveBudget: 10,
      attackWaves: 2,
      defendTotalBudget: 24,
      puzzleBudget: 6,
      pool: ["gloomling", "skitter"],
      guarantees: [],
    });
    expect(ENCOUNTER_DEPTHS[2]).toEqual({
      depth: 2,
      attackWaveBudget: 14,
      attackWaves: 2,
      defendTotalBudget: 32,
      puzzleBudget: 7,
      pool: ["gloomling", "skitter", "spitter"],
      guarantees: [{ kind: "spitter", count: 1 }],
    });
    expect(ENCOUNTER_DEPTHS[3]).toEqual({
      depth: 3,
      attackWaveBudget: 16,
      attackWaves: 3,
      defendTotalBudget: 40,
      puzzleBudget: 8,
      pool: ["gloomling", "skitter", "spitter", "bulwark"],
      guarantees: [
        { kind: "spitter", count: 1 },
        { kind: "bulwark", count: 1 },
      ],
    });
    expect(ENCOUNTER_DEPTHS[4]).toEqual({
      depth: 4,
      attackWaveBudget: 20,
      attackWaves: 3,
      defendTotalBudget: 48,
      puzzleBudget: 10,
      pool: ["gloomling", "skitter", "spitter", "bulwark"],
      guarantees: [
        { kind: "spitter", count: 1 },
        { kind: "bulwark", count: 1 },
      ],
    });
    expect(ENEMY_THREAT_COST).toEqual({ gloomling: 1, skitter: 1, spitter: 2, bulwark: 4 });
    expect(ENEMY_SPAWN_WEIGHT).toEqual({ gloomling: 5, skitter: 4, spitter: 2, bulwark: 1 });
    expect(ENCOUNTER_SCALING.playerScalePerExtraPlayer).toBe(0.35);
    expect(PACK_BUILD_LIMITS).toEqual({
      bulwarkPackCapByDepth: { 3: 2, 4: 3 },
      spitterCapPerDepth: 2,
      guaranteedSpitterMinBudget: 6,
      guaranteedBulwarkMinBudget: 4,
    });
  });

  it("scales budgets by player count with half-up rounding", () => {
    expect([1, 2, 3, 4].map((p) => scaleEncounterBudget(20, p))).toEqual([20, 27, 34, 41]);
    expect([1, 2, 3, 4].map((p) => scaleEncounterBudget(24, p))).toEqual([24, 32, 41, 49]);
    expect([1, 2, 3, 4].map((p) => scaleEncounterBudget(10, p))).toEqual([10, 14, 17, 21]);
    expect(scaleEncounterBudget(5, 2)).toBe(7); // 6.75 -> 7
    expect(scaleEncounterBudget(1, 2)).toBe(1); // 1.35 -> 1
    expect(scaleEncounterBudget(10, 0)).toBe(10);
    expect(scaleEncounterBudget(10, 9)).toBe(21);
  });

  it("attack, defend, and puzzle-harassment configs match generators", () => {
    expect(ATTACK_ROOM_CONFIG).toEqual({
      maxBatchSize: 8,
      portalStep: 3,
      firstBatchTick: 20,
      batchIntervalTicks: 20,
      waveBeatTicks: 30,
    });
    expect(DEFEND_ROOM_CONFIG).toEqual({
      batchCountByDepth: { 1: 2, 2: 3, 3: 4, 4: 4 },
      minShare: 2,
      minHearthFraction: 0.4,
      minHearthBatches: 1,
      firstTelegraphTick: 10,
      lastTelegraphBeforeEndTicks: 160,
    });
    expect(PUZZLE_HARASSMENT_CONFIG).toEqual({
      firstTelegraphTick: 60,
      batchIntervalTicks: 100,
      maxBatchSize: 2,
      maxActive: 6,
      bulwarkPackCap: 1,
    });
  });

  it("keeps the boon registry complete inside the content package", () => {
    expect(Object.keys(BOON_DEFINITIONS)).toHaveLength(14);
    expect(BIG_BULLY_CONFIG.actorKind).not.toBe(BIG_ROLLER_CONFIG.actorKind);
  });
});
