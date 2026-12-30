// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { GameFrame, RoomSnapshot } from "@grouperer/protocol";
import { act, cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNetStore } from "../src/net/store.js";
import { RoomHud } from "../src/ui/RoomHud.js";
import { toastStore } from "../src/ui/toastStore.js";

beforeEach(() => {
  toastStore.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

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
      {
        id: "p2",
        name: "Bea",
        color: "coral",
        symbol: "diamond",
        isHost: false,
        connected: true,
        hp: 100,
        maxHp: 100,
        status: "down",
      },
    ],
    run: {
      seed: "R9W4TC",
      currentNodeId: "n1",
      clearedNodeIds: [],
      boons: [{ id: "sharp_wick", tier: 1 }],
      roomsCleared: 0,
      elapsedMs: 0,
    },
    roomMeta: {
      nodeId: "n1",
      type: "attack",
      title: "The Pantry",
      roomPhase: "active",
      objectiveText: "Clear the room.",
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
      objectiveKind: "attack",
    },
  };
}

function attackFrame(patch: Partial<GameFrame> = {}): GameFrame {
  return {
    e: 1,
    t: 5,
    a: 0,
    s: "active",
    o: { k: "attack", wave: 1, wavesTotal: 2, alive: 2, pending: 1 },
    p: [
      [1, 0, 0, 1, 0, 100, 100, 0, 0, 0, 0, 0],
      [2, 1.5, 0, 0, -1, 0, 100, 1, 0, 0, 25, 300],
    ],
    n: [],
    b: [],
    ...patch,
  };
}

describe("room HUD", () => {
  it("renders objective, team rows, prompts, seed and indicators", () => {
    const store = createNetStore();
    store.pushFrame(attackFrame());
    render(<RoomHud snapshot={snapshot()} store={store} pollIntervalMs={20} />);
    const objective = screen.getByTestId("objective-panel");
    expect(objective).toHaveTextContent(/wave 1\/2/i);
    expect(objective).toHaveTextContent(/enemies left 3/i);
    expect(screen.getByTestId("team-row-p1")).toHaveTextContent(/ada/i);
    expect(screen.getByTestId("team-row-p1")).toHaveTextContent("UP");
    expect(screen.getByTestId("team-row-p2")).toHaveTextContent(/DOWN 15s/i);
    expect(screen.getByRole("progressbar", { name: /revive progress for bea/i })).toHaveAttribute(
      "aria-valuenow",
      "50",
    );
    expect(screen.getByTestId("interact-prompt")).toHaveTextContent("[Hold E] Revive");
    expect(screen.getByTestId("dash-indicator")).toHaveTextContent(/dash ready/i);
    expect(screen.getByText("GRP-R9W4TC")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sharp wick, tier 1 of 3/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /open help/i })).toBeInTheDocument();
  });

  it("shows downed, out and low-HP overlays", () => {
    const downStore = createNetStore();
    downStore.pushFrame(
      attackFrame({
        p: [
          [1, 0, 0, 1, 0, 0, 100, 1, 0, 0, 0, 250],
          [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
        ],
      }),
    );
    const { unmount } = render(
      <RoomHud snapshot={snapshot()} store={downStore} pollIntervalMs={20} />,
    );
    expect(screen.getByTestId("downed-overlay")).toHaveTextContent(/down — crawl to an ally/i);
    expect(screen.getByTestId("downed-overlay")).toHaveTextContent(/out in 13s/i);
    expect(screen.queryByTestId("interact-prompt")).not.toBeInTheDocument();
    unmount();

    const outStore = createNetStore();
    outStore.pushFrame(
      attackFrame({
        p: [
          [1, 0, 0, 1, 0, 0, 100, 2, 0, 0, 0, 0],
          [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
        ],
      }),
    );
    const out = render(<RoomHud snapshot={snapshot()} store={outStore} pollIntervalMs={20} />);
    expect(screen.getByTestId("out-overlay")).toHaveTextContent(/out until next room/i);
    out.unmount();

    const lowStore = createNetStore();
    lowStore.pushFrame(
      attackFrame({
        p: [
          [1, 0, 0, 1, 0, 20, 100, 0, 0, 0, 0, 0],
          [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
        ],
      }),
    );
    render(<RoomHud snapshot={snapshot()} store={lowStore} pollIntervalMs={20} />);
    expect(screen.getByTestId("low-hp-vignette")).toBeInTheDocument();
  });

  it("shows the intro title card during room intro", () => {
    const store = createNetStore();
    store.pushFrame(attackFrame({ s: "intro" }));
    render(<RoomHud snapshot={snapshot()} store={store} pollIntervalMs={20} />);
    expect(screen.getByTestId("room-intro")).toHaveTextContent(/the pantry/i);
    expect(screen.getByTestId("room-intro")).toHaveTextContent(/clear the room/i);
  });

  it("renders defend/elite objective variants", () => {
    const store = createNetStore();
    store.pushFrame(
      attackFrame({
        o: { k: "defend", timerTicks: 420, hearth: [0, 0, 40, 180] },
      }),
    );
    const base = snapshot();
    const roomMeta = base.roomMeta;
    if (roomMeta === undefined) throw new Error("fixture missing roomMeta");
    const defend = render(
      <RoomHud
        snapshot={{ ...base, roomMeta: { ...roomMeta, type: "defend" } }}
        store={store}
        pollIntervalMs={20}
      />,
    );
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/40\/180/);
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/critical/i);
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/21s/);
    defend.unmount();

    const eliteStore = createNetStore();
    eliteStore.pushFrame(
      attackFrame({
        o: { k: "elite", eliteKind: "bully" },
        n: [[60, 5, 0, 0, 0, -1, 120, 240, 0, 0, 0]],
      }),
    );
    render(<RoomHud snapshot={snapshot()} store={eliteStore} pollIntervalMs={20} />);
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/the big bully/i);
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/120\/240/);
  });

  it("announces meaningful transitions deterministically on the poll tick", () => {
    vi.useFakeTimers();
    const store = createNetStore();
    store.pushFrame(attackFrame());
    render(<RoomHud snapshot={snapshot()} store={store} pollIntervalMs={125} />);
    store.pushFrame(
      attackFrame({
        t: 6,
        o: { k: "attack", wave: 2, wavesTotal: 2, alive: 1, pending: 0 },
      }),
    );
    act(() => {
      vi.advanceTimersByTime(125);
    });
    expect(screen.getByTestId("hud-live")).toHaveTextContent(/wave 2 of 2/i);
  });

  it("opens host abandon with blocked input and restores it on cancel", async () => {
    const user = userEvent.setup();
    const store = createNetStore();
    store.pushFrame(attackFrame());
    const send = vi.fn(async () => ({ ok: true as const }));
    render(<RoomHud snapshot={snapshot()} store={store} send={send} pollIntervalMs={1000} />);
    await user.click(screen.getByRole("button", { name: /open help/i }));
    expect(store.isInputBlocked()).toBe(true);
    await user.click(screen.getByRole("button", { name: /abandon run/i }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(/no results or awards are saved/i);
    await user.click(screen.getByRole("button", { name: /keep playing/i }));
    expect(store.isInputBlocked()).toBe(false);
  });

  it("renders rune, ember and boss objective variants", () => {
    const base = snapshot();
    const roomMeta = base.roomMeta;
    if (roomMeta === undefined) throw new Error("fixture missing roomMeta");

    const runeStore = createNetStore();
    runeStore.pushFrame(
      attackFrame({
        o: {
          k: "rune",
          seq: ["moon", "star"],
          activeIndex: 1,
          pads: [[0, 0, "moon", 1, 0]],
        },
      }),
    );
    const rune = render(
      <RoomHud
        snapshot={{ ...base, roomMeta: { ...roomMeta, type: "puzzle" } }}
        store={runeStore}
        pollIntervalMs={1000}
      />,
    );
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/rune relay/i);
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/1\/2/i);
    expect(screen.getByLabelText(/moon completed/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/star active/i)).toBeInTheDocument();
    rune.unmount();

    const emberStore = createNetStore();
    emberStore.pushFrame(
      attackFrame({
        o: {
          k: "ember",
          sockets: [
            [0, 5, 0, "star", 1],
            [1, -5, 0, "key", 0],
          ],
          embers: [[0, 0, 0, 1, 1, 0, 0]],
        },
        p: [
          [1, 0, 0, 1, 0, 100, 100, 0, 8, 0, 0, 0],
          [2, 50, 50, 0, -1, 100, 100, 0, 0, 0, 0, 0],
        ],
      }),
    );
    const ember = render(
      <RoomHud
        snapshot={{ ...base, roomMeta: { ...roomMeta, type: "puzzle" } }}
        store={emberStore}
        pollIntervalMs={1000}
      />,
    );
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/ember delivery/i);
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/1\/2/i);
    expect(screen.getAllByText(/carrying ember/i).length).toBeGreaterThan(0);
    ember.unmount();

    const bossStore = createNetStore();
    bossStore.pushFrame(
      attackFrame({
        o: { k: "boss", phase: 2 },
        n: [[60, 7, 0, 0, 0, -1, 500, 1000, 0, 0, 0]],
      }),
    );
    render(
      <RoomHud
        snapshot={{ ...base, roomMeta: { ...roomMeta, type: "boss" } }}
        store={bossStore}
        pollIntervalMs={1000}
      />,
    );
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/the long night/i);
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/500\/1000/i);
    expect(screen.getByTestId("objective-panel")).toHaveTextContent(/phase 2\/3/i);
  });

  it("hides abandon for non-hosts", async () => {
    const user = userEvent.setup();
    const store = createNetStore();
    store.pushFrame(attackFrame());
    const base = snapshot();
    render(
      <RoomHud
        snapshot={{ ...base, you: { playerId: "p2" } }}
        store={store}
        send={vi.fn(async () => ({ ok: true as const }))}
        pollIntervalMs={20}
      />,
    );
    await user.click(screen.getByRole("button", { name: /open help/i }));
    expect(screen.queryByRole("button", { name: /abandon run/i })).not.toBeInTheDocument();
  });
});
