// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { RoomSnapshot } from "@grouperer/protocol";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, it, vi } from "vitest";
import { LandingPage } from "../src/app/JoinFlow.js";
import { LobbyPage } from "../src/app/LobbyPage.js";
import { MapPage } from "../src/app/MapPage.js";
import { ResultsPage } from "../src/app/ResultsPage.js";
import { RewardPage } from "../src/app/RewardPage.js";
import { createNetStore } from "../src/net/store.js";
import { RotateOverlay } from "../src/touch/RotateOverlay.js";
import {
  ConnectionErrorScreen,
  ReconnectSlowOverlay,
  SessionReplacedScreen,
} from "../src/ui/ConnectionOverlays.js";
import { ContextLossOverlay } from "../src/ui/ContextLossOverlay.js";
import { RoomHud } from "../src/ui/RoomHud.js";
import { expectAxeClean } from "./helpers/a11y.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const PLAYERS = [
  {
    id: "p1",
    name: "Ada",
    color: "teal" as const,
    symbol: "circle" as const,
    isHost: true,
    connected: true,
    hp: 80,
    maxHp: 100,
    status: "up" as const,
  },
  {
    id: "p2",
    name: "Bea",
    color: "coral" as const,
    symbol: "diamond" as const,
    isHost: false,
    connected: true,
    hp: 50,
    maxHp: 100,
    status: "up" as const,
  },
];

function baseSnapshot(phase: RoomSnapshot["phase"]): RoomSnapshot {
  return {
    v: 1,
    serverNow: 10_000,
    phase,
    room: { code: "AB2DEF", hostId: "p1", maxPlayers: 4 },
    you: { playerId: "p1" },
    players: PLAYERS,
    run: {
      seed: "R9W4TC",
      currentNodeId: "n1",
      clearedNodeIds: ["n1"],
      boons: [{ id: "sharp_wick", tier: 1 }],
      roomsCleared: 1,
      elapsedMs: 35_000,
    },
  };
}

function mapSnapshot(): RoomSnapshot {
  const snap = baseSnapshot("map");
  return {
    ...snap,
    map: {
      nodes: [
        { id: "n1", layer: 1, type: "attack", name: "First Room", x: 0.5 },
        { id: "n2", layer: 2, type: "puzzle", name: "Rune Hall", x: 0.5 },
        { id: "n3", layer: 6, type: "boss", name: "Long Night", x: 0.5 },
      ],
      edges: [
        ["n1", "n2"],
        ["n2", "n3"],
      ],
      reachable: ["n2"],
      current: "n1",
    },
    vote: {
      id: "vote-1",
      kind: "map",
      options: [{ id: "n2", label: "Rune Hall", sublabel: "puzzle", icon: "puzzle" }],
      votes: {},
      yourVote: null,
      deadlineMs: 30_000,
      connectedCount: 2,
    },
    singleOption: { nodeId: "n2", deadlineMs: 13_000 },
  };
}

function rewardSnapshot(): RoomSnapshot {
  const snap = baseSnapshot("reward");
  return {
    ...snap,
    vote: {
      id: "vote-r",
      kind: "reward",
      options: [
        {
          id: "sharp_wick",
          label: "Sharp Wick",
          rarity: "common",
          tierBefore: 1,
          tierAfter: 2,
          description: "Lantern beam damage ×1.30 (+30%).",
        },
        {
          id: "twin_wick",
          label: "Twin Wick",
          rarity: "rare",
          tierBefore: 0,
          tierAfter: 1,
          description: "2 beams fanned ±5° around center aim.",
        },
      ],
      votes: {},
      yourVote: null,
      deadlineMs: 30_000,
      connectedCount: 2,
    },
  };
}

function roomSnapshot(): RoomSnapshot {
  const snap = baseSnapshot("room");
  return {
    ...snap,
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

function resultsSnapshot(): RoomSnapshot {
  const snap = baseSnapshot("results");
  return {
    ...snap,
    results: {
      outcome: "victory",
      reason: "boss_defeated",
      durationMs: 425_000,
      roomsCleared: 6,
      seed: "R9W4TC",
      boons: [{ id: "sharp_wick", tier: 2 }],
      team: {
        kills: 42,
        revives: 3,
        downs: 5,
        shoveLaunches: 7,
        pinballHits: 4,
        friendlyBumps: 2,
        wallBonks: 1,
        hearthDamageTaken: 30,
      },
      players: [
        {
          playerId: "p1",
          name: "Ada",
          color: "teal",
          symbol: "circle",
          stats: {
            kills: 25,
            damageDealt: 900,
            revives: 2,
            downs: 2,
            pinballHits: 3,
            friendlyBumps: 1,
            wallBonks: 1,
            stationaryDamageBlocked: 40,
          },
          awards: [{ id: "top_kills", title: "Lantern Torch", quip: "Most kills." }],
        },
      ],
    },
  };
}

function frame() {
  return {
    e: 1,
    t: 1,
    a: 0,
    s: "active" as const,
    o: { k: "attack" as const, wave: 1, wavesTotal: 2, alive: 1, pending: 0 },
    p: [
      [1, 0, 0, 1, 0, 80, 100, 0, 0, 0, 0, 0] as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ],
      [2, 1, 0, 0, -1, 50, 100, 1, 0, 0, 20, 300] as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ],
    ],
    n: [],
    b: [],
  };
}

describe("overlay accessibility (axe)", () => {
  it("passes axe on landing and invite screens", async () => {
    const view = render(
      <MemoryRouter>
        <LandingPage send={vi.fn()} />
      </MemoryRouter>,
    );
    await expectAxeClean(view.container);
  });

  it("passes axe on lobby, help overlay and confirm dialog", async () => {
    const user = userEvent.setup();
    const store = createNetStore();
    const view = render(
      <LobbyPage snapshot={{ ...baseSnapshot("lobby") }} store={store} send={vi.fn()} />,
    );
    await expectAxeClean(view.container);
    await user.click(screen.getByRole("button", { name: /open help/i }));
    await expectAxeClean(document.body);
    await user.click(screen.getByRole("button", { name: /abandon run/i }));
    await expectAxeClean(document.body);
  });

  it("passes axe on map, reward, results and HUD screens", async () => {
    const map = render(<MapPage snapshot={mapSnapshot()} send={vi.fn()} now={() => 10_000} />);
    await expectAxeClean(map.container);
    map.unmount();

    const reward = render(
      <RewardPage snapshot={rewardSnapshot()} send={vi.fn()} now={() => 10_000} />,
    );
    await expectAxeClean(reward.container);
    reward.unmount();

    const results = render(
      <ResultsPage snapshot={resultsSnapshot()} send={vi.fn()} store={createNetStore()} />,
    );
    await expectAxeClean(results.container);
    results.unmount();

    const store = createNetStore();
    store.pushFrame(frame());
    const hud = render(<RoomHud snapshot={roomSnapshot()} store={store} pollIntervalMs={1000} />);
    await expectAxeClean(hud.container);
  });

  it("passes axe on rotate and context-loss overlays", async () => {
    const rotate = render(<RotateOverlay />);
    await expectAxeClean(rotate.container);
    rotate.unmount();

    const context = render(<ContextLossOverlay onRetry={vi.fn()} />);
    await expectAxeClean(context.container);
  });

  it("passes axe on terminal recovery screens", async () => {
    const replaced = render(<SessionReplacedScreen />);
    await expectAxeClean(replaced.container);
    replaced.unmount();

    render(<ConnectionErrorScreen code="SESSION_EXPIRED" />);
    await expectAxeClean(document.body);
  });

  it("passes axe on the slow reconnect overlay", async () => {
    render(<ReconnectSlowOverlay status="reconnecting" delayMs={0} />);
    await screen.findByTestId("reconnect-overlay");
    await expectAxeClean(document.body);
  });
});
