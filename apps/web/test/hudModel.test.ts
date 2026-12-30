import type { GameFrame, RoomSnapshot, RoomType } from "@grouperer/protocol";
import { PLAYER_FLAG_BITS } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import { buildHudModel, diffHudAnnouncement, reviveTicksForSnapshot } from "../src/hud/hudModel.js";

type ObjectiveKind = NonNullable<RoomSnapshot["roomScene"]>["objectiveKind"];

function defaultObjectiveKind(roomType: RoomType): ObjectiveKind {
  return roomType === "puzzle" ? "puzzle_rune" : roomType;
}

function snapshot(
  roomType: RoomType = "attack",
  boons: readonly { id: string; tier: number }[] = [],
  objectiveKind: ObjectiveKind = defaultObjectiveKind(roomType),
): RoomSnapshot {
  return {
    v: 1,
    serverNow: 0,
    phase: "room",
    room: { code: "AB2DEF", hostId: "p1", maxPlayers: 4 },
    you: { playerId: "p1" },
    players: [
      {
        id: "p1",
        name: "Ada",
        color: "teal",
        symbol: "circle",
        isHost: true,
        connected: true,
        hp: 100,
        maxHp: 100,
        status: "up",
      },
      {
        id: "p2",
        name: "Bea",
        color: "coral",
        symbol: "diamond",
        isHost: false,
        connected: true,
        hp: 40,
        maxHp: 100,
        status: "down",
      },
    ],
    run: {
      seed: "R9W4TC",
      currentNodeId: "n1",
      clearedNodeIds: [],
      boons: boons.map((boon) => ({ id: boon.id, tier: boon.tier })),
      roomsCleared: 0,
      elapsedMs: 0,
    },
    roomMeta: {
      nodeId: "n1",
      type: roomType,
      title: "Test Room",
      roomPhase: "active",
      objectiveText: "Objective line.",
      playerCount: 2,
    },
    roomScene: {
      archetype: "open",
      halfW: 16,
      halfD: 12,
      staticCircles: [],
      portals: [{ x: 0, z: 0 }],
      playerSpawns: [
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 2, z: 0 },
        { x: 3, z: 0 },
      ],
      objectiveKind,
    },
  };
}

function frame(
  o: GameFrame["o"],
  p: GameFrame["p"] = [
    [1, 0, 0, 1, 0, 100, 100, 0, 0, 0, 0, 0],
    [2, 1, 0, 0, -1, 0, 100, 1, 0, 0, 25, 300],
  ],
  n: GameFrame["n"] = [],
): GameFrame {
  return { e: 1, t: 10, a: 0, s: "active", o, p, n, b: [] };
}

describe("HUD model", () => {
  it("builds team rows with status, revive progress and ember carry", () => {
    const model = buildHudModel(
      snapshot("attack"),
      frame({ k: "attack", wave: 1, wavesTotal: 2, alive: 2, pending: 1, nextWaveTicks: 80 }, [
        [1, 0, 0, 1, 0, 80, 100, 0, PLAYER_FLAG_BITS.carryingEmber, 11, 0, 0],
        [2, 1, 0, 0, -1, 0, 100, 1, 0, 0, 25, 300],
      ]),
    );
    expect(model.objective).toMatchObject({
      kind: "attack",
      wave: 1,
      wavesTotal: 2,
      enemiesLeft: 3,
      nextWaveSeconds: 4,
    });
    expect(model.team).toHaveLength(2);
    expect(model.local).toMatchObject({
      name: "Ada",
      isYou: true,
      hp: 80,
      carryingEmber: true,
      dashCooldownTicks: 11,
      dashReady: false,
      statusLabel: "UP",
    });
    const down = model.team.find((row) => row.playerId === "p2");
    expect(down).toMatchObject({
      status: "down",
      bleedoutSeconds: 15,
      reviveProgressTicks: 25,
      reviveProgressPct: 50,
      statusLabel: "DOWN 15s",
    });
    expect(model.dashReady).toBe(false);
    expect(reviveTicksForSnapshot(snapshot("attack", [{ id: "helping_hands", tier: 2 }]))).toBe(25);
  });

  it("builds defend, rune, ember, elite and boss objectives", () => {
    const defend = buildHudModel(
      snapshot("defend"),
      frame({ k: "defend", timerTicks: 420, hearth: [0, 2, 40, 180] }),
    );
    expect(defend.objective).toMatchObject({
      kind: "defend",
      hp: 40,
      maxHp: 180,
      critical: true,
      timerSeconds: 21,
    });
    const rune = buildHudModel(
      snapshot("puzzle", [], "puzzle_rune"),
      frame({
        k: "rune",
        seq: ["moon", "leaf", "eye"],
        activeIndex: 1,
        pads: [[0, 0, "moon", 1, 0]],
      }),
    );
    expect(rune.objective).toMatchObject({ kind: "rune", completed: 1, total: 3 });
    if (rune.objective.kind === "rune") {
      expect(rune.objective.chips.map((chip) => chip.state)).toEqual([
        "completed",
        "active",
        "upcoming",
      ]);
    }
    const ember = buildHudModel(
      snapshot("puzzle", [], "puzzle_ember"),
      frame(
        {
          k: "ember",
          sockets: [
            [0, 5, 0, "star", 1],
            [1, -5, 0, "key", 0],
          ],
          embers: [
            [0, 0, 0, 1, 1, 0, 0],
            [1, 1, 0, -1, 0, 0, 0],
          ],
        },
        [[1, 0, 0, 1, 0, 100, 100, 0, 0, 0, 0, 0]],
      ),
    );
    expect(ember.objective).toMatchObject({ kind: "ember", delivered: 1, total: 2 });
    expect(ember.prompt).toMatchObject({ kind: "pickup", label: "[Hold E] Pick up ember" });
    const elite = buildHudModel(
      snapshot("elite"),
      frame({ k: "elite", eliteKind: "roller" }, undefined, [
        [50, 6, 3, 0, 0, -1, 120, 240, 0, 0, 0],
      ]),
    );
    expect(elite.objective).toMatchObject({
      kind: "elite",
      name: "The Big Roller",
      hp: 120,
      maxHp: 240,
      hpPct: 50,
    });
    const boss = buildHudModel(
      snapshot("boss"),
      frame({ k: "boss", phase: 2 }, undefined, [[60, 7, 0, 0, 0, -1, 500, 1000, 0, 0, 0]]),
    );
    expect(boss.objective).toMatchObject({
      kind: "boss",
      name: "The Long Night",
      phase: 2,
      hp: 500,
      maxHp: 1000,
    });
  });

  it("prioritizes deposit, then revive, then pickup prompts", () => {
    const base = snapshot("puzzle", [], "puzzle_ember");
    const carryingFrame = frame(
      {
        k: "ember",
        sockets: [[0, 1, 0, "star", 0]],
        embers: [[0, 0, 0, 1, 0, 0, 0]],
      },
      [
        [1, 0, 0, 1, 0, 100, 100, 0, PLAYER_FLAG_BITS.carryingEmber, 0, 0, 0],
        [2, 1, 0, 0, -1, 0, 100, 1, 0, 0, 10, 300],
      ],
    );
    expect(buildHudModel(base, carryingFrame).prompt).toMatchObject({
      kind: "deposit",
      label: "[Hold E] Deposit",
    });

    const carryFarFromSocket = frame(
      {
        k: "ember",
        sockets: [[0, 10, 0, "star", 0]],
        embers: [[0, 0, 0, 1, 0, 0, 0]],
      },
      [
        [1, 0, 0, 1, 0, 100, 100, 0, PLAYER_FLAG_BITS.carryingEmber, 0, 0, 0],
        [2, 1, 0, 0, -1, 0, 100, 1, 0, 0, 10, 300],
      ],
    );
    expect(buildHudModel(base, carryFarFromSocket).prompt).toMatchObject({
      kind: "revive",
      label: "[Hold E] Revive",
      targetActorId: 2,
      progressPct: 20,
    });

    const emptyHands = frame(
      {
        k: "ember",
        sockets: [[0, 10, 0, "star", 0]],
        embers: [
          [0, 1, 0, -1, 0, 0, 0],
          [1, 1.7, 0, -1, 0, 0, 0],
          [2, 1.1, 0, -1, 0, 10, 0],
        ],
      },
      [
        [1, 0, 0, 1, 0, 100, 100, 0, 0, 0, 0, 0],
        [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
      ],
    );
    expect(buildHudModel(base, emptyHands).prompt).toMatchObject({ kind: "pickup" });

    const locked = frame(
      {
        k: "ember",
        sockets: [[0, 10, 0, "star", 0]],
        embers: [[2, 1.1, 0, -1, 0, 10, 0]],
      },
      [
        [1, 0, 0, 1, 0, 100, 100, 0, 0, 0, 0, 0],
        [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
      ],
    );
    expect(buildHudModel(base, locked).prompt).toBeNull();
  });

  it("flags downed, out and low-HP overlays", () => {
    const downed = buildHudModel(
      snapshot("attack"),
      frame({ k: "attack", wave: 1, wavesTotal: 1, alive: 1, pending: 0 }, [
        [1, 0, 0, 1, 0, 0, 100, 1, 0, 0, 0, 250],
        [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
      ]),
    );
    expect(downed.downed).toEqual({ bleedoutSeconds: 13, bleedoutPct: 50 });
    expect(downed.out).toBe(false);
    const out = buildHudModel(
      snapshot("attack"),
      frame({ k: "attack", wave: 1, wavesTotal: 1, alive: 1, pending: 0 }, [
        [1, 0, 0, 1, 0, 0, 100, 2, 0, 0, 0, 0],
        [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
      ]),
    );
    expect(out.out).toBe(true);
    const low = buildHudModel(
      snapshot("attack"),
      frame({ k: "attack", wave: 1, wavesTotal: 1, alive: 1, pending: 0 }, [
        [1, 0, 0, 1, 0, 20, 100, 0, 0, 0, 0, 0],
        [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
      ]),
    );
    expect(low.lowHp).toBe(true);
  });

  it("derives throttled live announcements for meaningful transitions", () => {
    const base = snapshot("attack");
    const first = buildHudModel(
      base,
      frame({ k: "attack", wave: 1, wavesTotal: 2, alive: 2, pending: 0 }),
    );
    const wave2 = buildHudModel(
      base,
      frame({ k: "attack", wave: 2, wavesTotal: 2, alive: 1, pending: 0 }),
    );
    expect(diffHudAnnouncement(null, first)).toBeNull();
    expect(diffHudAnnouncement(first, wave2)).toBe("Wave 2 of 2.");

    const hearthNormal = buildHudModel(
      snapshot("defend"),
      frame({ k: "defend", timerTicks: 100, hearth: [0, 0, 100, 180] }),
    );
    const hearthCrit = buildHudModel(
      snapshot("defend"),
      frame({ k: "defend", timerTicks: 100, hearth: [0, 0, 40, 180] }),
    );
    expect(diffHudAnnouncement(hearthNormal, hearthCrit)).toBe("Hearth critical!");

    const rune1 = buildHudModel(
      snapshot("puzzle", [], "puzzle_rune"),
      frame({ k: "rune", seq: ["moon", "leaf"], activeIndex: 0, pads: [[0, 0, "moon", 0, 0]] }),
    );
    const rune2 = buildHudModel(
      snapshot("puzzle", [], "puzzle_rune"),
      frame({ k: "rune", seq: ["moon", "leaf"], activeIndex: 1, pads: [[0, 0, "moon", 1, 0]] }),
    );
    expect(diffHudAnnouncement(rune1, rune2)).toBe("Rune step 2 of 2.");

    const ember1 = buildHudModel(
      snapshot("puzzle", [], "puzzle_ember"),
      frame({
        k: "ember",
        sockets: [[0, 5, 0, "star", 0]],
        embers: [],
      }),
    );
    const ember2 = buildHudModel(
      snapshot("puzzle", [], "puzzle_ember"),
      frame({
        k: "ember",
        sockets: [[0, 5, 0, "star", 1]],
        embers: [],
      }),
    );
    expect(diffHudAnnouncement(ember1, ember2)).toBe("Ember delivered 1 of 1.");

    const cleared = buildHudModel(base, {
      ...frame({ k: "attack", wave: 2, wavesTotal: 2, alive: 0, pending: 0 }),
      s: "cleared",
    });
    expect(diffHudAnnouncement(wave2, cleared)).toBe("Room cleared.");
  });
});
