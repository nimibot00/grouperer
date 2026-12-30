// @vitest-environment jsdom

import type { GameFrame, RoomSnapshot } from "@grouperer/protocol";
import { createPlayerSimState } from "@grouperer/sim";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InputController } from "../src/net/inputController.js";
import { RoomSession } from "../src/net/roomSession.js";
import { createNetStore } from "../src/net/store.js";

function snapshot(): RoomSnapshot {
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
    ],
    run: {
      seed: "R9W4TC",
      currentNodeId: "n1",
      clearedNodeIds: [],
      boons: [],
      roomsCleared: 0,
      elapsedMs: 0,
    },
    roomMeta: {
      nodeId: "n1",
      type: "attack",
      title: "Test",
      roomPhase: "active",
      objectiveText: "Clear the room.",
      playerCount: 1,
    },
    roomScene: {
      archetype: "open",
      halfW: 50,
      halfD: 50,
      staticCircles: [],
      portals: [{ x: 0, z: 0 }],
      playerSpawns: [
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 2, z: 0 },
        { x: 3, z: 0 },
      ],
      objectiveKind: "attack",
    },
  };
}

function activeFrame(t: number, e = 1): GameFrame {
  return {
    e,
    t,
    a: -1,
    s: "active",
    o: { k: "attack", wave: 1, wavesTotal: 1, alive: 1, pending: 0 },
    p: [[1, 0, 0, 1, 0, 100, 100, 0, 0, 0, 0, 0]],
    n: [],
    b: [],
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("InputController", () => {
  it("maps WASD/arrows, dash edge, interact hold and clears on blur", () => {
    const controller = new InputController();
    const surface = document.createElement("div");
    surface.tabIndex = 0;
    document.body.appendChild(surface);
    controller.attach(surface);

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
    const raw = controller.sampleRaw(createPlayerSimState());
    expect(raw).toMatchObject({
      moveX: 1,
      moveY: -1,
      dash: true,
      interact: true,
      fire: false,
    });
    const next = controller.sampleRaw(createPlayerSimState());
    expect(next?.dash).toBe(false);
    expect(next?.interact).toBe(true);

    window.dispatchEvent(new Event("blur"));
    const cleared = controller.sampleRaw(createPlayerSimState());
    expect(cleared).toMatchObject({
      moveX: 0,
      moveY: 0,
      dash: false,
      interact: false,
      fire: false,
    });
    controller.detach();
  });

  it("tracks pointer aim and mouse firing only on the surface", () => {
    const controller = new InputController();
    const surface = document.createElement("div");
    document.body.appendChild(surface);
    controller.attach(surface);
    const resolver = vi.fn(() => ({ aimX: 1, aimY: 0 }));

    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 200, clientY: 100 }));
    surface.dispatchEvent(
      new MouseEvent("mousedown", { button: 0, bubbles: true, clientX: 200, clientY: 100 }),
    );
    const raw = controller.sampleRaw(createPlayerSimState(), resolver);
    expect(raw?.fire).toBe(true);
    expect(raw?.aimX).toBe(1);
    expect(resolver).toHaveBeenCalledWith(200, 100, expect.objectContaining({ x: 0, z: 0 }));
    window.dispatchEvent(new MouseEvent("mouseup"));
    expect(controller.sampleRaw(createPlayerSimState(), resolver)?.fire).toBe(false);

    controller.setBlocked(true);
    expect(controller.sampleRaw(createPlayerSimState(), resolver)).toBeNull();
    controller.detach();
  });

  it("resolves pointer aim through a camera ray and tracks the ground aim point", () => {
    const controller = new InputController();
    const surface = document.createElement("div");
    document.body.appendChild(surface);
    controller.attach(surface);
    const resolve = RoomSession.rayResolver(
      () => ({
        origin: { x: 0, y: 10, z: 0 },
        direction: { x: 2, y: -10, z: 2 },
      }),
      { halfW: 10, halfD: 8 },
    );
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 300, clientY: 200 }));
    const player = createPlayerSimState({ x: 0, z: 0, facingX: 0, facingZ: -1 });
    const raw = controller.sampleRaw(player, resolve);
    expect(raw?.aimX).toBeCloseTo(Math.SQRT1_2);
    expect(raw?.aimY).toBeCloseTo(Math.SQRT1_2);
    expect(controller.getAimPoint().x).toBeCloseTo(2);
    expect(controller.getAimPoint().z).toBeCloseTo(2);
    controller.detach();
  });

  it("supports touch sticks and touch buttons with edge dash and held fire/interact", () => {
    const controller = new InputController();
    controller.setTouchMove(56, 0);
    controller.setTouchAim(0, -56, true);
    controller.pressTouchDash();
    controller.setTouchInteract(true);
    const raw = controller.sampleRaw(createPlayerSimState());
    expect(raw).toMatchObject({
      moveX: 1,
      moveY: 0,
      aimX: 0,
      aimY: -1,
      fire: true,
      dash: true,
      interact: true,
    });
    const second = controller.sampleRaw(createPlayerSimState());
    expect(second?.dash).toBe(false);
    controller.setTouchAim(0, 0, false);
    expect(controller.sampleRaw(createPlayerSimState())?.fire).toBe(false);
    controller.clearHeld();
    expect(controller.sampleRaw(createPlayerSimState())).toMatchObject({
      moveX: 0,
      interact: false,
    });
  });
});

describe("RoomSession", () => {
  it("samples and sends inputs only while active, predicting local movement", () => {
    const store = createNetStore();
    store.applySnapshot(snapshot());
    store.pushFrame(activeFrame(0), 0);
    const sent: unknown[] = [];
    const session = new RoomSession({
      store,
      sendInput: (frame) => sent.push(frame),
      scheduleFrame: () => 1,
      cancelFrame: () => {},
      now: () => 1000,
    });
    const surface = document.createElement("div");
    document.body.appendChild(surface);
    session.start(surface);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
    session.step(50, 1000);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ seq: 0, moveX: 1, moveY: 0, fire: false });
    expect(session.sampler.getPredictedState()?.x).toBeCloseTo(0.26);

    // Intro frames do not accept/send inputs.
    store.pushFrame({ ...activeFrame(1), s: "intro" }, 50);
    session.step(50, 1050);
    expect(sent).toHaveLength(1);

    // New epoch resets the sequence back to 0.
    store.pushFrame(activeFrame(2, 2), 100);
    session.step(50, 1100);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ seq: 0 });
    session.dispose();
  });
});
