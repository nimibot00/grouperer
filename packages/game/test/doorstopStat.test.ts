import { describe, expect, it } from "vitest";
import type { LayoutSpec, RoomState } from "../src/index.js";
import {
  createCombatActor,
  createEnemyBrain,
  createRoomState,
  neutralInput,
  stepRoom,
} from "../src/index.js";

const layout: LayoutSpec = {
  archetype: "open",
  halfW: 8,
  halfD: 6,
  staticCircles: [],
  playerSpawns: [{ x: 0, z: 0 }],
  portals: [{ x: 0, z: -3 }],
};

function activeRoomWithGloomlingWindup(): RoomState {
  let state = createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n1-0",
    roomType: "attack",
    depth: 1,
    layout,
    encounter: {
      kind: "attack",
      waves: [
        {
          waveIndex: 0,
          batches: [
            {
              portal: 0,
              atTick: 0,
              enemies: { gloomling: 1, skitter: 0, spitter: 0, bulwark: 0 },
            },
          ],
        },
      ],
    },
    players: [{ id: 1, hp: 100, maxHp: 100 }],
    boons: { doorstop: 1 },
  });
  for (let i = 0; i < 40; i += 1) state = stepRoom(state, new Map()).state;
  // Pre-place a Gloomling mid-windup adjacent to the braced player.
  const enemy = createCombatActor({ id: 100, kind: "gloomling", x: 0, z: 1 });
  return {
    ...state,
    players: state.players.map((player) =>
      player.id === 1
        ? {
            ...player,
            actor: { ...player.actor, x: 0, z: 0, braceTicks: 20, invulnerableTicks: 0 },
            sim: { ...player.sim, x: 0, z: 0 },
          }
        : player,
    ),
    enemies: [
      {
        actor: enemy,
        brain: createEnemyBrain(100, {
          phase: "windup",
          windupTicks: 1,
          targetId: 1,
        }),
      },
    ],
    nextEnemyId: 101,
  };
}

describe("Doorstop absorbed damage stats (B-026)", () => {
  it("credits stationaryDamageBlocked when a braced Doorstop player is hit", () => {
    const state = activeRoomWithGloomlingWindup();
    const result = stepRoom(state, new Map());
    const melee = result.events.find((event) => event.type === "melee_hit");
    expect(melee).toMatchObject({ type: "melee_hit", targetId: 1, damage: 6 });
    expect(result.state.players[0]?.actor.hp).toBe(94);
    expect(result.state.stats.players[1]?.stationaryDamageBlocked).toBe(2);
  });

  it("does not credit stationaryDamageBlocked without Doorstop or while unbraced", () => {
    const withoutDoorstop = activeRoomWithGloomlingWindup();
    const unbracedState = stepRoom(withoutDoorstop, new Map()).state;
    // Doorstop tier is active in this fixture; removing brace ticks should disable the reduction/stats.
    const unbraced = {
      ...withoutDoorstop,
      players: withoutDoorstop.players.map((p) =>
        p.id === 1 ? { ...p, actor: { ...p.actor, braceTicks: 0 } } : p,
      ),
    };
    let state: RoomState = unbraced;
    for (let i = 0; i < 20; i += 1) {
      const result = stepRoom(state, new Map([[1, { ...neutralInput(i), moveX: 1 }]]));
      state = result.state;
      if (result.events.some((event) => event.type === "melee_hit")) break;
    }
    expect(unbracedState.stats.players[1]?.stationaryDamageBlocked).toBe(2);
    expect(state.stats.players[1]?.stationaryDamageBlocked).toBe(0);
  });
});
