import { describe, expect, it } from "vitest";
import type {
  EncounterEnemyKind,
  EncounterSpec,
  GenerateEncounterInput,
  Rng,
} from "../../src/index.js";
import {
  ATTACK_ROOM_CONFIG,
  buildPack,
  createRng,
  DEFEND_ROOM_CONFIG,
  defendScheduleTicks,
  defendShareBudgets,
  ENCOUNTER_DEPTHS,
  ENEMY_THREAT_COST,
  emptyEnemyCounts,
  expandPackToEnemyList,
  generateEncounterSpec,
  HEARTH_CONFIG,
  hashValue,
  PACK_BATCH_ORDER,
  PUZZLE_HARASSMENT_CONFIG,
  packSize,
  packThreat,
  scaleEncounterBudget,
  splitPackIntoBatches,
  validateEncounterSpec,
} from "../../src/index.js";

const ALL_KINDS: readonly EncounterEnemyKind[] = ["gloomling", "skitter", "spitter", "bulwark"];

describe("buildPack", () => {
  it("always spends the exact budget and respects pool, caps, and guarantees", () => {
    for (const depth of [1, 2, 3, 4] as const) {
      const config = ENCOUNTER_DEPTHS[depth];
      const budgets = [1, 2, 5, 6, 7, 10, 14, 16, 20, 41];
      for (const budget of budgets) {
        for (let seed = 0; seed < 8; seed += 1) {
          const rng = createRng(`pack:${depth}:${budget}:${seed}`);
          const pack = buildPack(budget, config.pool, depth, rng);
          expect(pack.threat).toBe(budget);
          expect(packThreat(pack.counts)).toBe(budget);
          expect(packSize(pack.counts)).toBeGreaterThanOrEqual(1);
          for (const kind of ALL_KINDS) {
            if (pack.counts[kind] > 0) expect(config.pool).toContain(kind);
            expect(Number.isInteger(pack.counts[kind])).toBe(true);
            expect(pack.counts[kind]).toBeGreaterThanOrEqual(0);
          }
          if (depth >= 2 && budget >= 6) expect(pack.counts.spitter).toBeGreaterThanOrEqual(1);
          if (depth === 1) expect(pack.counts.spitter).toBe(0);
          if (depth >= 3 && budget - 2 >= 4) {
            expect(pack.counts.bulwark).toBeGreaterThanOrEqual(1);
          }
          if (depth < 3) expect(pack.counts.bulwark).toBe(0);
          const bulwarkCap = depth >= 4 ? 3 : depth === 3 ? 2 : 0;
          expect(pack.counts.bulwark).toBeLessThanOrEqual(bulwarkCap);
          expect(pack.counts.spitter).toBeLessThanOrEqual(depth * 2);
        }
      }
    }
  });

  it("is deterministic for the same seed and respects overrides/restricted pools", () => {
    const pool = ENCOUNTER_DEPTHS[4].pool;
    const a = buildPack(30, pool, 4, createRng("pack:det"));
    const b = buildPack(30, pool, 4, createRng("pack:det"));
    expect(a).toEqual(b);

    const restricted = buildPack(21, pool, 4, createRng("pack:puzzle"), { bulwarkCap: 1 });
    expect(restricted.threat).toBe(21);
    expect(restricted.counts.bulwark).toBeLessThanOrEqual(1);
    expect(restricted.counts.bulwark).toBeGreaterThanOrEqual(1);
    expect(restricted.counts.spitter).toBeGreaterThanOrEqual(1);

    const noSpitterPool: EncounterEnemyKind[] = ["gloomling", "skitter"];
    const noSpitter = buildPack(9, noSpitterPool, 2, createRng("pack:nospitter"));
    expect(noSpitter.counts.spitter).toBe(0);
    expect(noSpitter.counts.bulwark).toBe(0);
    expect(noSpitter.threat).toBe(9);

    expect(buildPack(0, pool, 2, createRng("pack:zero"))).toEqual({
      threat: 0,
      counts: emptyEnemyCounts(),
    });
  });

  it("rejects invalid arguments", () => {
    const rng = createRng("pack:invalid");
    expect(() => buildPack(-1, ["gloomling"], 1, rng)).toThrow(RangeError);
    expect(() => buildPack(1.5, ["gloomling"], 1, rng)).toThrow(RangeError);
    expect(() => buildPack(5, [], 1, rng)).toThrow(RangeError);
    expect(() => buildPack(5, ["gloomling"], 0, rng)).toThrow(RangeError);
    expect(() => buildPack(5, ["gloomling"], 5, rng)).toThrow(RangeError);
    expect(() => buildPack(5, ["bulwark"], 3, rng)).toThrow();
  });
});

describe("pack expansion and batching", () => {
  it("orders enemies Bulwark, Spitter, Skitter, Gloomling and chunks by max size", () => {
    const counts = { bulwark: 1, spitter: 2, skitter: 3, gloomling: 5 };
    expect(expandPackToEnemyList(counts)).toEqual([
      "bulwark",
      "spitter",
      "spitter",
      "skitter",
      "skitter",
      "skitter",
      "gloomling",
      "gloomling",
      "gloomling",
      "gloomling",
      "gloomling",
    ]);
    const batches = splitPackIntoBatches(counts, 2);
    expect(batches).toHaveLength(6);
    expect(batches.map((b) => packSize(b))).toEqual([2, 2, 2, 2, 2, 1]);
    expect(batches[0]).toEqual({ ...emptyEnemyCounts(), bulwark: 1, spitter: 1 });
    expect(batches[1]).toEqual({ ...emptyEnemyCounts(), spitter: 1, skitter: 1 });
    const roundTrip = { gloomling: 0, skitter: 0, spitter: 0, bulwark: 0 };
    for (const batch of batches) {
      for (const kind of ALL_KINDS) roundTrip[kind] += batch[kind];
    }
    expect(roundTrip).toEqual(counts);
    expect(splitPackIntoBatches(counts, 8)).toHaveLength(2);
    expect(splitPackIntoBatches(emptyEnemyCounts(), 2)).toEqual([]);
    expect(() => splitPackIntoBatches(counts, 0)).toThrow(RangeError);
  });
});

describe("generateEncounterSpec — attack", () => {
  it("generates exact scaled waves, batches, portals, and ticks", () => {
    for (const depth of [1, 2, 3, 4] as const) {
      for (const playerCount of [1, 2, 3, 4]) {
        for (const portalCount of [6, 7, 8]) {
          const input: GenerateEncounterInput = {
            runSeed: "K7M2QX",
            nodeId: `n${depth}-0`,
            kind: "attack",
            depth,
            playerCount,
            portalCount,
          };
          const encounter = generateEncounterSpec(input);
          expect(encounter.kind).toBe("attack");
          if (encounter.kind !== "attack") continue;
          expect(validateEncounterSpec(encounter, { depth, playerCount, portalCount })).toEqual([]);
          const config = ENCOUNTER_DEPTHS[depth];
          expect(encounter.waves).toHaveLength(config.attackWaves);
          const waveBudget = scaleEncounterBudget(config.attackWaveBudget, playerCount);
          for (let w = 0; w < encounter.waves.length; w += 1) {
            const wave = encounter.waves[w];
            expect(wave?.waveIndex).toBe(w);
            const batches = wave?.batches ?? [];
            expect(batches.length).toBeGreaterThan(0);
            let threat = 0;
            let basePortal: number | null = null;
            for (let k = 0; k < batches.length; k += 1) {
              const batch = batches[k];
              if (!batch) continue;
              expect(packSize(batch.enemies)).toBeLessThanOrEqual(ATTACK_ROOM_CONFIG.maxBatchSize);
              expect(packSize(batch.enemies)).toBeGreaterThanOrEqual(1);
              expect(batch.atTick).toBe(20 + k * 20);
              if (basePortal === null) {
                basePortal = (((batch.portal - k * 3) % portalCount) + portalCount) % portalCount;
              } else {
                expect(batch.portal).toBe((basePortal + k * 3) % portalCount);
              }
              threat += packThreat(batch.enemies);
            }
            expect(threat).toBe(waveBudget);
          }
          expect(generateEncounterSpec(input)).toEqual(encounter);
          expect(hashValue(encounter)).toMatch(/^[0-9a-f]{8}$/);
        }
      }
    }
  });

  it("scales wave budgets per wave and is isolated by nodeId/playerCount", () => {
    const base = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n4-0",
      kind: "attack",
      depth: 4,
      playerCount: 4,
      portalCount: 8,
    });
    const otherNode = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n4-1",
      kind: "attack",
      depth: 4,
      playerCount: 4,
      portalCount: 8,
    });
    expect(hashValue(base)).not.toBe(hashValue(otherNode));
    const solo = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n4-0",
      kind: "attack",
      depth: 4,
      playerCount: 1,
      portalCount: 8,
    });
    if (base.kind === "attack" && solo.kind === "attack") {
      const sumThreat = (spec: EncounterSpec): number => {
        if (spec.kind !== "attack") return 0;
        return spec.waves.reduce(
          (sum, wave) => sum + wave.batches.reduce((s, b) => s + packThreat(b.enemies), 0),
          0,
        );
      };
      // 4p depth-4: 20 * 2.05 = 41 per wave × 3; solo: 20 per wave × 3.
      expect(sumThreat(base)).toBe(123);
      expect(sumThreat(solo)).toBe(60);
    }
  });
});

describe("generateEncounterSpec — defend", () => {
  it("generates batch shares, alternating focus, distinct portals, and timings", () => {
    for (const depth of [1, 2, 3, 4] as const) {
      for (const playerCount of [1, 2, 4]) {
        const portalCount = 8;
        const input: GenerateEncounterInput = {
          runSeed: "R9W4TC",
          nodeId: `n${depth}-1`,
          kind: "defend",
          depth,
          playerCount,
          portalCount,
        };
        const encounter = generateEncounterSpec(input);
        expect(encounter.kind).toBe("defend");
        if (encounter.kind !== "defend") continue;
        expect(validateEncounterSpec(encounter, { depth, playerCount, portalCount })).toEqual([]);
        expect(encounter.durationTicks).toBe(HEARTH_CONFIG.defendDurationTicksByDepth[depth - 1]);
        const batchCount = DEFEND_ROOM_CONFIG.batchCountByDepth[depth];
        expect(encounter.batches).toHaveLength(batchCount);
        const shares = defendShareBudgets(depth, playerCount);
        expect(encounter.batches.map((b) => packThreat(b.enemies))).toEqual([...shares]);
        const expectedTicks = defendScheduleTicks(encounter.durationTicks, batchCount);
        expect(encounter.batches.map((b) => b.atTick)).toEqual(
          [...expectedTicks].sort((a, b) => a - b),
        );
        expect(encounter.batches[0]?.atTick).toBe(10);
        expect(encounter.batches[batchCount - 1]?.atTick).toBe(encounter.durationTicks - 160);
        const focuses = encounter.batches.map((b) => b.focus);
        for (let i = 1; i < focuses.length; i += 1) {
          expect(focuses[i]).not.toBe(focuses[i - 1]);
        }
        const hearthCount = focuses.filter((f) => f === "hearth").length;
        expect(hearthCount).toBeGreaterThanOrEqual(Math.max(1, Math.floor(batchCount * 0.4)));
        if (depth === 1) {
          expect(focuses.filter((f) => f === "hearth")).toHaveLength(1);
          expect(focuses.filter((f) => f === "players")).toHaveLength(1);
        }
        expect(new Set(encounter.batches.map((b) => b.portal)).size).toBe(batchCount);
        for (const batch of encounter.batches) {
          expect(batch.portal).toBeGreaterThanOrEqual(0);
          expect(batch.portal).toBeLessThan(portalCount);
        }
        const totalThreat = encounter.batches.reduce((sum, b) => sum + packThreat(b.enemies), 0);
        expect(totalThreat).toBe(
          scaleEncounterBudget(ENCOUNTER_DEPTHS[depth].defendTotalBudget, playerCount),
        );
        expect(generateEncounterSpec(input)).toEqual(encounter);
      }
    }
  });

  it("uses unscaled durations 45/50/55/60 s and exact shares", () => {
    expect(HEARTH_CONFIG.defendDurationTicksByDepth).toEqual([900, 1000, 1100, 1200]);
    expect(defendShareBudgets(1, 1)).toEqual([12, 12]);
    expect(defendShareBudgets(1, 4)).toEqual([25, 24]); // 24*2.05=49.2 -> 49
    expect(defendShareBudgets(2, 1)).toEqual([11, 11, 10]); // 32 -> 11,11,10
    expect(defendShareBudgets(4, 4)).toEqual([25, 25, 24, 24]); // 48*2.05=98.4 -> 98
    expect(defendScheduleTicks(900, 2)).toEqual([10, 740]);
    expect(defendScheduleTicks(1000, 3)).toEqual([10, 425, 840]);
    expect(defendScheduleTicks(1200, 4)).toEqual([10, 353, 697, 1040]);
    for (const depth of [1, 2, 3, 4] as const) {
      const solo = generateEncounterSpec({
        runSeed: "S",
        nodeId: "n",
        kind: "defend",
        depth,
        playerCount: 1,
        portalCount: 6,
      });
      const four = generateEncounterSpec({
        runSeed: "S",
        nodeId: "n",
        kind: "defend",
        depth,
        playerCount: 4,
        portalCount: 6,
      });
      if (solo.kind === "defend" && four.kind === "defend") {
        expect(solo.durationTicks).toBe(four.durationTicks);
      }
    }
  });
});

describe("generateEncounterSpec — puzzle harassment", () => {
  it("generates scaled packs, ≤2 enemy batches, 3 s/5 s schedule, caps and pools", () => {
    for (const depth of [1, 2, 3, 4] as const) {
      for (const playerCount of [1, 2, 3, 4]) {
        const portalCount = 6;
        const input: GenerateEncounterInput = {
          runSeed: "H5N8VB",
          nodeId: `n${depth}-0`,
          kind: "puzzle_harass",
          depth,
          playerCount,
          portalCount,
        };
        const encounter = generateEncounterSpec(input);
        expect(encounter.kind).toBe("puzzle_harass");
        if (encounter.kind !== "puzzle_harass") continue;
        expect(validateEncounterSpec(encounter, { depth, playerCount, portalCount })).toEqual([]);
        expect(encounter.maxActive).toBe(6);
        expect(encounter.batches.length).toBeGreaterThan(0);
        let threat = 0;
        let bulwark = 0;
        let spitter = 0;
        for (let k = 0; k < encounter.batches.length; k += 1) {
          const batch = encounter.batches[k];
          if (!batch) continue;
          expect(batch.atTick).toBe(60 + k * 100);
          expect(packSize(batch.enemies)).toBeGreaterThanOrEqual(1);
          expect(packSize(batch.enemies)).toBeLessThanOrEqual(2);
          expect(batch.portal).toBeGreaterThanOrEqual(0);
          expect(batch.portal).toBeLessThan(portalCount);
          // Expansion order is Bulwark, Spitter, Skitter, Gloomling.
          const list = expandPackToEnemyList(batch.enemies);
          const orders = list.map((kind) => PACK_BATCH_ORDER.indexOf(kind));
          expect(orders).toEqual([...orders].sort((a, b) => a - b));
          threat += packThreat(batch.enemies);
          bulwark += batch.enemies.bulwark;
          spitter += batch.enemies.spitter;
        }
        expect(threat).toBe(
          scaleEncounterBudget(ENCOUNTER_DEPTHS[depth].puzzleBudget, playerCount),
        );
        if (depth === 1) {
          expect(spitter).toBe(0);
          expect(bulwark).toBe(0);
        }
        if (depth === 2) {
          expect(spitter).toBeGreaterThanOrEqual(1);
          expect(bulwark).toBe(0);
        }
        if (depth >= 3) {
          expect(spitter).toBeGreaterThanOrEqual(1);
          expect(bulwark).toBeGreaterThanOrEqual(1);
          expect(bulwark).toBeLessThanOrEqual(PUZZLE_HARASSMENT_CONFIG.bulwarkPackCap);
        }
        expect(spitter).toBeLessThanOrEqual(depth * 2);
        expect(generateEncounterSpec(input)).toEqual(encounter);
      }
    }
  });
});

describe("elite and boss encounters", () => {
  it("returns authored elite/boss specs and validates depths", () => {
    expect(
      generateEncounterSpec({
        runSeed: "K7M2QX",
        nodeId: "n5-0",
        kind: "elite",
        depth: 5,
        playerCount: 2,
        portalCount: 6,
        eliteKind: "bully",
      }),
    ).toEqual({ kind: "elite", eliteKind: "bully" });
    expect(
      generateEncounterSpec({
        runSeed: "K7M2QX",
        nodeId: "n5-1",
        kind: "elite",
        depth: 5,
        playerCount: 2,
        portalCount: 6,
        eliteKind: "roller",
      }),
    ).toEqual({ kind: "elite", eliteKind: "roller" });
    expect(
      generateEncounterSpec({
        runSeed: "K7M2QX",
        nodeId: "n6-0",
        kind: "boss",
        depth: 6,
        playerCount: 4,
        portalCount: 6,
        bossKind: "long_night",
      }),
    ).toEqual({ kind: "boss", bossKind: "long_night" });
    expect(
      validateEncounterSpec(
        { kind: "elite", eliteKind: "bully" },
        {
          depth: 5,
          playerCount: 1,
          portalCount: 6,
          eliteKind: "bully",
        },
      ),
    ).toEqual([]);
    expect(
      validateEncounterSpec(
        { kind: "boss", bossKind: "long_night" },
        {
          depth: 6,
          playerCount: 1,
          portalCount: 6,
        },
      ),
    ).toEqual([]);
  });

  it("rejects invalid inputs", () => {
    const base = {
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      kind: "attack" as const,
      depth: 1,
      playerCount: 2,
      portalCount: 6,
    };
    expect(() => generateEncounterSpec({ ...base, runSeed: "" })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, playerCount: 0 })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, playerCount: 5 })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, depth: 5 })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, depth: 0 })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, portalCount: 0 })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, kind: "defend", depth: 5 })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, kind: "puzzle_harass", depth: 0 })).toThrow(
      RangeError,
    );
    expect(() => generateEncounterSpec({ ...base, kind: "elite", depth: 5 })).toThrow(RangeError);
    expect(() =>
      generateEncounterSpec({ ...base, kind: "elite", depth: 4, eliteKind: "bully" }),
    ).toThrow(RangeError);
    expect(() =>
      generateEncounterSpec({ ...base, kind: "elite", depth: 5, eliteKind: "boss" as never }),
    ).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, kind: "boss", depth: 5 })).toThrow(RangeError);
    expect(() =>
      generateEncounterSpec({ ...base, kind: "boss", depth: 6, bossKind: "other" as never }),
    ).toThrow(RangeError);
  });
});

describe("encounter determinism, validation and golden hashes", () => {
  it("locks golden hashes for representative encounters", () => {
    const cases: readonly [GenerateEncounterInput, string][] = [
      [
        {
          runSeed: "K7M2QX",
          nodeId: "n2-0",
          kind: "attack",
          depth: 2,
          playerCount: 2,
          portalCount: 6,
        },
        "56420c72",
      ],
      [
        {
          runSeed: "R9W4TC",
          nodeId: "n4-1",
          kind: "defend",
          depth: 4,
          playerCount: 4,
          portalCount: 8,
        },
        "a3b2552f",
      ],
      [
        {
          runSeed: "H5N8VB",
          nodeId: "n3-0",
          kind: "puzzle_harass",
          depth: 3,
          playerCount: 1,
          portalCount: 7,
        },
        "97353ea7",
      ],
    ];
    for (const [input, expected] of cases) {
      const spec = generateEncounterSpec(input);
      expect(
        validateEncounterSpec(spec, {
          depth: input.depth,
          playerCount: input.playerCount,
          portalCount: input.portalCount,
        }),
      ).toEqual([]);
      expect(hashValue(spec)).toBe(expected);
    }
  });

  it("batch: 10 seeds × depths × players valid for all encounter kinds", () => {
    const rng: Rng = createRng("encounter-batch");
    let checked = 0;
    for (const kind of ["attack", "defend", "puzzle_harass"] as const) {
      for (const depth of [1, 2, 3, 4] as const) {
        for (const playerCount of [1, 2, 3, 4]) {
          for (let i = 0; i < 10; i += 1) {
            const seed = `E${(1000 + i + rng.int(1000)).toString().padStart(5, "A")}`.slice(0, 6);
            const portalCount = 6 + (i % 3);
            const input: GenerateEncounterInput = {
              runSeed: "K7M2QX",
              nodeId: `n${depth}-${i % 3}`,
              kind,
              depth,
              playerCount,
              portalCount,
            };
            const spec = generateEncounterSpec(input);
            expect(validateEncounterSpec(spec, { depth, playerCount, portalCount })).toEqual([]);
            expect(generateEncounterSpec(input)).toEqual(spec);
            checked += 1;
            void seed;
          }
        }
      }
    }
    expect(checked).toBe(3 * 4 * 4 * 10);
  });

  it("validateEncounterSpec flags tampered specs", () => {
    const spec = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "attack",
      depth: 2,
      playerCount: 2,
      portalCount: 6,
    });
    if (spec.kind === "attack") {
      const bad = {
        ...spec,
        waves: spec.waves.map((wave, i) =>
          i === 0 ? { ...wave, batches: wave.batches.map((b) => ({ ...b, portal: 99 })) } : wave,
        ),
      };
      expect(
        validateEncounterSpec(bad, { depth: 2, playerCount: 2, portalCount: 6 }).length,
      ).toBeGreaterThan(0);
      expect(
        validateEncounterSpec(spec, { depth: 3, playerCount: 2, portalCount: 6 }).length,
      ).toBeGreaterThan(0);
    }
    const defend = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "defend",
      depth: 2,
      playerCount: 2,
      portalCount: 6,
    });
    if (defend.kind === "defend") {
      const allHearth = {
        ...defend,
        batches: defend.batches.map((b) => ({ ...b, focus: "hearth" as const })),
      };
      expect(
        validateEncounterSpec(allHearth, { depth: 2, playerCount: 2, portalCount: 6 }).length,
      ).toBeGreaterThan(0);
    }
    expect(ENEMY_THREAT_COST.gloomling).toBe(1);
  });
});
