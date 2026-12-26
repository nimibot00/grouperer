import { GLYPH_IDS } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import type {
  LayoutRoomKind,
  LayoutSpec,
  PuzzleSpec,
  RoomLayoutValidationContext,
  StaticCircle,
} from "../../src/index.js";
import {
  ARCHETYPE_WEIGHTS,
  buildFallbackPuzzle,
  FALLBACK_PUZZLE_SLOTS,
  generateRoomLayout,
  getRoomFallback,
  hashValue,
  ROOM_DEPTH_DIMENSIONS,
  roomLayoutClearances,
  validateRoomLayout,
} from "../../src/index.js";

const NORMAL_KINDS: readonly LayoutRoomKind[] = ["attack", "defend", "puzzle_rune", "puzzle_ember"];

function kindDepthPairs(): { kind: LayoutRoomKind; depth: number }[] {
  const pairs: { kind: LayoutRoomKind; depth: number }[] = [];
  for (const kind of NORMAL_KINDS) {
    for (const depth of [1, 2, 3, 4]) pairs.push({ kind, depth });
  }
  pairs.push({ kind: "elite", depth: 5 });
  pairs.push({ kind: "boss", depth: 6 });
  return pairs;
}

describe("canonical room fallbacks", () => {
  it("passes the shared layout/puzzle validators for every kind, depth and player count", () => {
    for (const { kind, depth } of kindDepthPairs()) {
      for (const playerCount of [1, 2, 3, 4]) {
        const fallback = getRoomFallback(kind, depth, playerCount);
        const errors = validateRoomLayout(fallback.layout, fallback.puzzle, {
          kind,
          depth,
          playerCount,
        });
        expect(errors, `${kind} depth ${depth} pc ${playerCount}`).toEqual([]);
        expect(fallback.layout.archetype).toBe("open");
        expect(fallback.layout.playerSpawns).toHaveLength(4);
        expect(fallback.layout.portals).toHaveLength(8);
      }
    }
  });

  it("includes the expected fixed props and puzzle components", () => {
    const defend = getRoomFallback("defend", 2, 2);
    expect(defend.layout.hearth).toEqual({ x: 0, z: 0 });
    expect(defend.layout.staticCircles.some((c) => c.kind === "hearth" && c.r === 1.1)).toBe(true);
    expect(defend.puzzle).toBeUndefined();

    const rune = getRoomFallback("puzzle_rune", 1, 1);
    expect(rune.puzzle?.kind).toBe("rune");
    if (rune.puzzle?.kind === "rune") {
      expect(rune.puzzle.pads).toHaveLength(4);
      expect(rune.puzzle.sequence).toHaveLength(3);
      expect(rune.layout.staticCircles.some((c) => c.kind === "obelisk")).toBe(true);
    }
    const runeLarge = buildFallbackPuzzle("puzzle_rune", 3, 4);
    expect(runeLarge.kind).toBe("rune");
    if (runeLarge.kind === "rune") {
      expect(runeLarge.pads).toHaveLength(5);
      expect(runeLarge.sequence).toHaveLength(4);
    }

    const ember = getRoomFallback("puzzle_ember", 4, 4);
    expect(ember.puzzle?.kind).toBe("ember");
    if (ember.puzzle?.kind === "ember") {
      expect(ember.puzzle.sockets).toHaveLength(3);
      expect(ember.puzzle.embers).toHaveLength(3);
      expect(ember.layout.staticCircles.some((c) => c.kind === "brazier")).toBe(true);
    }
    const emberSmall = buildFallbackPuzzle("puzzle_ember", 1, 2);
    if (emberSmall.kind === "ember") {
      expect(emberSmall.sockets).toHaveLength(2);
      expect(emberSmall.embers).toHaveLength(2);
    }
    expect(FALLBACK_PUZZLE_SLOTS.runePads).toHaveLength(5);
    expect(FALLBACK_PUZZLE_SLOTS.emberSockets).toHaveLength(3);
  });

  it("exposes dimensions and archetype weights matching C5", () => {
    expect(ROOM_DEPTH_DIMENSIONS).toEqual({
      1: { halfW: 11, halfD: 8 },
      2: { halfW: 12, halfD: 8.5 },
      3: { halfW: 13, halfD: 9.5 },
      4: { halfW: 14, halfD: 10 },
      5: { halfW: 14, halfD: 10.5 },
      6: { halfW: 15, halfD: 11 },
    });
    expect(ARCHETYPE_WEIGHTS.attack).toEqual({ open: 35, grove: 30, twin_lanes: 20, ring: 15 });
    expect(ARCHETYPE_WEIGHTS.defend).toEqual({ open: 10, grove: 20, twin_lanes: 30, ring: 40 });
    expect(ARCHETYPE_WEIGHTS.puzzle_rune).toEqual({
      open: 30,
      grove: 30,
      twin_lanes: 20,
      ring: 20,
    });
    expect(ARCHETYPE_WEIGHTS.elite.ring).toBe(0);
    expect(ARCHETYPE_WEIGHTS.boss.ring).toBe(0);
    expect(roomLayoutClearances().pillarPillarGap).toBe(2.4);
  });
});

describe("generateRoomLayout", () => {
  it("generates valid frozen deterministic layouts with fixed spawns and 6-8 portals", () => {
    for (const { kind, depth } of kindDepthPairs()) {
      for (const playerCount of [1, 4]) {
        const input = {
          runSeed: "K7M2QX",
          nodeId: `n${depth}-0`,
          kind,
          depth,
          playerCount,
        };
        const result = generateRoomLayout(input);
        expect(result.fallbackUsed, `${kind} d${depth} pc${playerCount}`).toBe(false);
        expect(result.attempts).toBeGreaterThanOrEqual(1);
        expect(result.attempts).toBeLessThanOrEqual(50);
        expect(result.logs).toEqual([]);
        const context: RoomLayoutValidationContext = { kind, depth, playerCount };
        expect(validateRoomLayout(result.layout, result.puzzle, context)).toEqual([]);
        expect(Object.isFrozen(result.layout)).toBe(true);
        expect(Object.isFrozen(result.layout.staticCircles)).toBe(true);

        const dims = ROOM_DEPTH_DIMENSIONS[depth];
        expect(result.layout.halfW).toBe(dims?.halfW);
        expect(result.layout.halfD).toBe(dims?.halfD);
        const edge = (dims?.halfW ?? 0) - 3;
        const spawnZ = (dims?.halfD ?? 0) - 2.2;
        expect(result.layout.playerSpawns).toEqual([
          { x: -edge, z: spawnZ },
          { x: -edge / 3, z: spawnZ },
          { x: edge / 3, z: spawnZ },
          { x: edge, z: spawnZ },
        ]);
        expect(result.layout.portals.length).toBeGreaterThanOrEqual(6);
        expect(result.layout.portals.length).toBeLessThanOrEqual(8);

        if (kind === "defend") {
          expect(result.layout.hearth).toBeDefined();
          expect(result.layout.staticCircles.filter((c) => c.kind === "hearth")).toHaveLength(1);
        } else {
          expect(result.layout.hearth).toBeUndefined();
        }
        if (kind === "elite" || kind === "boss") {
          expect(result.layout.bossSpawn).toEqual({ x: 0, z: -((dims?.halfD ?? 0) - 3.2) });
          expect(result.layout.archetype).not.toBe("ring");
        } else {
          expect(result.layout.bossSpawn).toBeUndefined();
        }

        if (kind === "puzzle_rune") {
          expect(result.puzzle?.kind).toBe("rune");
          if (result.puzzle?.kind === "rune") {
            expect(result.puzzle.pads).toHaveLength(playerCount >= 3 ? 5 : 4);
            expect(result.puzzle.sequence).toHaveLength(playerCount >= 3 ? 4 : 3);
            const glyphs = result.puzzle.pads.map((pad) => pad.glyph);
            expect(new Set(glyphs).size).toBe(glyphs.length);
            const order = glyphs.map((glyph) => GLYPH_IDS.indexOf(glyph));
            expect(order).toEqual([...order].sort((a, b) => a - b));
            for (const glyph of result.puzzle.sequence) expect(glyphs).toContain(glyph);
            expect(result.puzzle.obelisk).toEqual(
              result.layout.staticCircles.find((c) => c.kind === "obelisk")
                ? {
                    x: result.layout.staticCircles.find((c) => c.kind === "obelisk")?.x,
                    z: result.layout.staticCircles.find((c) => c.kind === "obelisk")?.z,
                  }
                : { x: NaN, z: NaN },
            );
          }
        } else if (kind === "puzzle_ember") {
          expect(result.puzzle?.kind).toBe("ember");
          if (result.puzzle?.kind === "ember") {
            const expected = playerCount >= 3 ? 3 : 2;
            expect(result.puzzle.sockets).toHaveLength(expected);
            expect(result.puzzle.embers).toHaveLength(expected);
            const glyphs = result.puzzle.sockets.map((socket) => socket.glyph);
            expect(new Set(glyphs).size).toBe(expected);
            for (const ember of result.puzzle.embers) {
              expect(ember.glyph).toBe(
                result.puzzle.sockets.find((s) => s.id === ember.socketId)?.glyph,
              );
            }
          }
        } else {
          expect(result.puzzle).toBeUndefined();
        }

        const replay = generateRoomLayout(input);
        expect(replay).toEqual(result);
      }
    }
  });

  it("covers all four archetypes across seeds and never uses ring for elite/boss", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i += 1) {
      const result = generateRoomLayout({
        runSeed: `A${(10000 + i).toString().padStart(5, "0")}`,
        nodeId: `n4-${i % 2}`,
        kind: "defend",
        depth: 4,
        playerCount: 2,
      });
      seen.add(result.layout.archetype);
      expect(
        validateRoomLayout(result.layout, result.puzzle, {
          kind: "defend",
          depth: 4,
          playerCount: 2,
        }),
      ).toEqual([]);
    }
    expect([...seen].sort()).toEqual(["grove", "open", "ring", "twin_lanes"]);
    for (let i = 0; i < 20; i += 1) {
      const elite = generateRoomLayout({
        runSeed: `B${(10000 + i).toString().padStart(5, "0")}`,
        nodeId: "n5-0",
        kind: "elite",
        depth: 5,
        playerCount: 2,
      });
      expect(elite.layout.archetype).not.toBe("ring");
    }
  });

  it("locks golden hashes for representative room specs", () => {
    const cases: readonly [LayoutRoomKind, number, number, string, string][] = [
      ["attack", 2, 2, "n2-0", "998e9ffa"],
      ["defend", 4, 4, "n4-1", "7440e7d1"],
      ["puzzle_rune", 3, 4, "n3-0", "108273c1"],
      ["puzzle_ember", 1, 2, "n1-1", "076d66b3"],
      ["elite", 5, 2, "n5-0", "8e5ddfb3"],
      ["boss", 6, 4, "n6-0", "98187c9a"],
    ];
    for (const [kind, depth, playerCount, nodeId, expectedHash] of cases) {
      const result = generateRoomLayout({
        runSeed: "K7M2QX",
        nodeId,
        kind,
        depth,
        playerCount,
      });
      expect(result.fallbackUsed).toBe(false);
      expect(hashValue({ layout: result.layout, puzzle: result.puzzle ?? null })).toBe(
        expectedHash,
      );
    }
  });

  it("uses the independent layout and puzzle streams by nodeId and playerCount", () => {
    const base = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "puzzle_rune",
      depth: 2,
      playerCount: 2,
    });
    const otherNode = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-1",
      kind: "puzzle_rune",
      depth: 2,
      playerCount: 2,
    });
    const otherPlayers = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "puzzle_rune",
      depth: 2,
      playerCount: 4,
    });
    expect(hashValue(base.layout)).not.toBe(hashValue(otherNode.layout));
    expect(hashValue(base.puzzle ?? null)).not.toBe(hashValue(otherNode.puzzle ?? null));
    expect(base.puzzle?.kind === "rune" && base.puzzle.pads.length).toBe(4);
    expect(otherPlayers.puzzle?.kind === "rune" && otherPlayers.puzzle.pads.length).toBe(5);
  });

  it("falls back to the canonical layout after exhausted attempts and logs it", () => {
    let chosen: { seed: string; nodeId: string } | null = null;
    for (let i = 0; i < 200 && chosen === null; i += 1) {
      const seed = `F${(10000 + i).toString().padStart(5, "0")}`;
      const result = generateRoomLayout(
        { runSeed: seed, nodeId: "n1-0", kind: "defend", depth: 1, playerCount: 2 },
        { maxAttempts: 1 },
      );
      if (result.fallbackUsed) chosen = { seed, nodeId: "n1-0" };
    }
    expect(chosen).not.toBeNull();
    if (chosen === null) return;
    const logs: unknown[] = [];
    const result = generateRoomLayout(
      { runSeed: chosen.seed, nodeId: chosen.nodeId, kind: "defend", depth: 1, playerCount: 2 },
      { maxAttempts: 1, onLog: (entry) => logs.push(entry) },
    );
    expect(result.fallbackUsed).toBe(true);
    expect(result.attempts).toBe(1);
    expect(result.logs).toEqual([
      {
        event: "room.layout_fallback",
        seed: chosen.seed,
        nodeId: chosen.nodeId,
        generator: "layout",
        failedConstraint: "layout_fallback",
      },
    ]);
    expect(logs).toEqual(result.logs);
    const fallback = getRoomFallback("defend", 1, 2);
    expect(result.layout).toEqual(fallback.layout);
    expect(result.puzzle).toBeUndefined();
    expect(
      validateRoomLayout(result.layout, result.puzzle, {
        kind: "defend",
        depth: 1,
        playerCount: 2,
      }),
    ).toEqual([]);
  });

  it("returns a valid fallback for puzzle rooms as well", () => {
    const result = generateRoomLayout(
      { runSeed: "K7M2QX", nodeId: "n1-0", kind: "puzzle_rune", depth: 1, playerCount: 4 },
      { maxAttempts: 1 },
    );
    expect(
      validateRoomLayout(result.layout, result.puzzle, {
        kind: "puzzle_rune",
        depth: 1,
        playerCount: 4,
      }),
    ).toEqual([]);
    if (result.fallbackUsed) {
      expect(result.logs[0]?.event).toBe("room.layout_fallback");
    }
  });

  it("rejects invalid generator inputs", () => {
    const valid = {
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      kind: "attack" as const,
      depth: 1,
      playerCount: 2,
    };
    expect(() => generateRoomLayout({ ...valid, runSeed: "" })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, runSeed: "x".repeat(65) })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, depth: 0 })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, depth: 7 })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, depth: 1.5 })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, kind: "elite", depth: 4 })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, kind: "boss", depth: 5 })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, kind: "defend", depth: 5 })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, playerCount: 0 })).toThrow(RangeError);
    expect(() => generateRoomLayout({ ...valid, playerCount: 5 })).toThrow(RangeError);
    expect(() => generateRoomLayout(valid, { maxAttempts: 0 })).toThrow(RangeError);
    expect(() => generateRoomLayout(valid, { maxAttempts: 1.5 })).toThrow(RangeError);
  });
});

describe("validateRoomLayout", () => {
  const baseContext = (kind: LayoutRoomKind, depth: number, playerCount = 2) => ({
    kind,
    depth,
    playerCount,
  });
  const cloneLayout = (layout: LayoutSpec): LayoutSpec => ({
    ...layout,
    staticCircles: [...layout.staticCircles],
    playerSpawns: [...layout.playerSpawns],
    portals: [...layout.portals],
  });

  it("accepts a valid generated layout and rejects dimensional/spawn/portal tampering", () => {
    const generated = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "attack",
      depth: 2,
      playerCount: 2,
    });
    expect(validateRoomLayout(generated.layout, undefined, baseContext("attack", 2))).toEqual([]);

    expect(
      validateRoomLayout(
        { ...cloneLayout(generated.layout), halfW: 11 },
        undefined,
        baseContext("attack", 2),
      ).length,
    ).toBeGreaterThan(0);
    const firstSpawn = generated.layout.playerSpawns[0] ?? { x: 0, z: 0 };
    const badSpawn: LayoutSpec = {
      ...cloneLayout(generated.layout),
      playerSpawns: [
        { x: firstSpawn.x + 0.5, z: firstSpawn.z },
        ...generated.layout.playerSpawns.slice(1),
      ],
    };
    expect(
      validateRoomLayout(badSpawn, undefined, baseContext("attack", 2)).length,
    ).toBeGreaterThan(0);
    const badPortal: LayoutSpec = {
      ...cloneLayout(generated.layout),
      portals: [{ x: firstSpawn.x, z: firstSpawn.z }, ...generated.layout.portals.slice(1)],
    };
    expect(
      validateRoomLayout(badPortal, undefined, baseContext("attack", 2)).length,
    ).toBeGreaterThan(0);
    const tooFewPortals: LayoutSpec = {
      ...cloneLayout(generated.layout),
      portals: generated.layout.portals.slice(0, 5),
    };
    expect(
      validateRoomLayout(tooFewPortals, undefined, baseContext("attack", 2)).length,
    ).toBeGreaterThan(0);
  });

  it("rejects incorrect props, boss spawn, and archetype constraints", () => {
    const attack = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "attack",
      depth: 2,
      playerCount: 2,
    });
    {
      const layout: LayoutSpec = { ...cloneLayout(attack.layout), hearth: { x: 0, z: 0 } };
      expect(
        validateRoomLayout(layout, undefined, baseContext("attack", 2)).length,
      ).toBeGreaterThan(0);
    }
    {
      const layout: LayoutSpec = {
        ...cloneLayout(attack.layout),
        bossSpawn: { x: 0, z: -5 },
      };
      expect(
        validateRoomLayout(layout, undefined, baseContext("attack", 2)).length,
      ).toBeGreaterThan(0);
    }
    {
      const defendFallback = getRoomFallback("defend", 1, 2);
      const { hearth: _hearth, ...withoutHearth } = defendFallback.layout;
      const layout: LayoutSpec = {
        ...cloneLayout(withoutHearth),
        staticCircles: defendFallback.layout.staticCircles.filter((c) => c.kind !== "hearth"),
      };
      expect(
        validateRoomLayout(layout, undefined, baseContext("defend", 1)).length,
      ).toBeGreaterThan(0);
    }
    {
      const layout: LayoutSpec = {
        ...cloneLayout(attack.layout),
        archetype: "ring",
      };
      expect(
        validateRoomLayout(layout, undefined, baseContext("attack", 2)).length,
      ).toBeGreaterThan(0);
    }
    {
      const elite = generateRoomLayout({
        runSeed: "K7M2QX",
        nodeId: "n5-0",
        kind: "elite",
        depth: 5,
        playerCount: 2,
      });
      const layout: LayoutSpec = { ...cloneLayout(elite.layout), archetype: "ring" };
      expect(validateRoomLayout(layout, undefined, baseContext("elite", 5)).length).toBeGreaterThan(
        0,
      );
      const badBoss: LayoutSpec = {
        ...cloneLayout(elite.layout),
        bossSpawn: { x: 1, z: -1 },
      };
      expect(
        validateRoomLayout(badBoss, undefined, baseContext("elite", 5)).length,
      ).toBeGreaterThan(0);
    }
  });

  it("rejects invalid puzzles (missing, wrong kind, counts, glyphs, clearance)", () => {
    const runeResult = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "puzzle_rune",
      depth: 2,
      playerCount: 1,
    });
    const rune = runeResult.puzzle;
    expect(rune?.kind).toBe("rune");
    expect(
      validateRoomLayout(runeResult.layout, undefined, baseContext("puzzle_rune", 2, 1)).length,
    ).toBeGreaterThan(0);
    expect(
      validateRoomLayout(runeResult.layout, runeResult.puzzle, baseContext("puzzle_rune", 2, 4))
        .length,
    ).toBeGreaterThan(0); // wrong pad count for 4 players
    if (rune?.kind === "rune") {
      const badPad: PuzzleSpec = {
        ...rune,
        pads: rune.pads.map((pad, i) =>
          i === 0
            ? {
                ...pad,
                x: runeResult.layout.playerSpawns[0]?.x ?? 0,
                z: runeResult.layout.playerSpawns[0]?.z ?? 0,
              }
            : pad,
        ),
      };
      expect(
        validateRoomLayout(runeResult.layout, badPad, baseContext("puzzle_rune", 2, 1)).length,
      ).toBeGreaterThan(0);
      const badSeq: PuzzleSpec = { ...rune, sequence: [...rune.sequence, "spoon"] };
      expect(
        validateRoomLayout(runeResult.layout, badSeq, baseContext("puzzle_rune", 2, 1)).length,
      ).toBeGreaterThan(0);
      const duplicateGlyph: PuzzleSpec = {
        ...rune,
        pads: rune.pads.map((pad) => ({ ...pad, glyph: rune.pads[0]?.glyph ?? "moon" })),
      };
      expect(
        validateRoomLayout(runeResult.layout, duplicateGlyph, baseContext("puzzle_rune", 2, 1))
          .length,
      ).toBeGreaterThan(0);

      const ember = generateRoomLayout({
        runSeed: "K7M2QX",
        nodeId: "n2-0",
        kind: "puzzle_ember",
        depth: 2,
        playerCount: 2,
      });
      expect(
        validateRoomLayout(runeResult.layout, ember.puzzle, baseContext("puzzle_rune", 2, 2))
          .length,
      ).toBeGreaterThan(0);
    }
    const emberResult = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "puzzle_ember",
      depth: 2,
      playerCount: 2,
    });
    expect(
      validateRoomLayout(emberResult.layout, emberResult.puzzle, baseContext("puzzle_ember", 2, 3))
        .length,
    ).toBeGreaterThan(0); // wrong count for 3 players
    if (emberResult.puzzle?.kind === "ember") {
      const wrongGlyph: PuzzleSpec = {
        ...emberResult.puzzle,
        embers: emberResult.puzzle.embers.map((ember, i) =>
          i === 0 ? { ...ember, glyph: ember.glyph === "moon" ? "leaf" : "moon" } : ember,
        ),
      };
      const wrongButMatching =
        wrongGlyph.kind === "ember" && wrongGlyph.embers[0]?.glyph === wrongGlyph.sockets[0]?.glyph;
      if (!wrongButMatching) {
        expect(
          validateRoomLayout(emberResult.layout, wrongGlyph, baseContext("puzzle_ember", 2, 2))
            .length,
        ).toBeGreaterThan(0);
      }
      const closeSocket: PuzzleSpec = {
        ...emberResult.puzzle,
        sockets: emberResult.puzzle.sockets.map((socket, i) =>
          i === 0
            ? {
                ...socket,
                x: emberResult.puzzle?.kind === "ember" ? emberResult.puzzle.brazier.x : 0,
                z: 0,
              }
            : socket,
        ),
      };
      expect(
        validateRoomLayout(emberResult.layout, closeSocket, baseContext("puzzle_ember", 2, 2))
          .length,
      ).toBeGreaterThan(0);
    }
    expect(
      validateRoomLayout(emberResult.layout, undefined, baseContext("puzzle_ember", 2, 2)).length,
    ).toBeGreaterThan(0);
  });

  it("detects unreachable portals/objectives via grid BFS", () => {
    const fallback = getRoomFallback("attack", 1, 1);
    const barrier: StaticCircle[] = [];
    for (let x = -10.5; x <= 10.5; x += 1.2) {
      barrier.push({ x, z: 2, r: 0.7, kind: "pillar" });
    }
    const blocked: LayoutSpec = {
      ...cloneLayout(fallback.layout),
      staticCircles: [...fallback.layout.staticCircles, ...barrier],
    };
    const errors = validateRoomLayout(blocked, undefined, baseContext("attack", 1, 1));
    expect(errors.some((e) => e.includes("not reachable") || e.includes("unreachable"))).toBe(true);
  });

  it("rejects a Bulwark-blocked anchor in Defend rooms", () => {
    const fallback = getRoomFallback("defend", 1, 1);
    // Tight ring around the Hearth blocks a 0.95-radius actor even though players fit.
    const cage: StaticCircle[] = [];
    const radius = 2.05;
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2;
      cage.push({
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        r: 0.25,
        kind: "pillar",
      });
    }
    const blocked: LayoutSpec = {
      ...cloneLayout(fallback.layout),
      staticCircles: [...fallback.layout.staticCircles, ...cage],
    };
    const errors = validateRoomLayout(blocked, undefined, baseContext("defend", 1, 1));
    expect(errors.some((e) => e.includes("Bulwark"))).toBe(true);
  });
});
