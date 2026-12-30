// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { RoomSnapshot } from "@grouperer/protocol";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MapPage } from "../src/app/MapPage.js";
import { countdownPercent, formatCountdown } from "../src/lib/countdown.js";
import { BoonStrip } from "../src/ui/BoonStrip.js";
import { toastStore } from "../src/ui/toastStore.js";

beforeEach(() => {
  toastStore.clear();
});

afterEach(() => {
  cleanup();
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
    hp: 60,
    maxHp: 100,
    status: "up" as const,
  },
];

function mapSnapshot(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    v: 3,
    serverNow: 1_000_000,
    phase: "map",
    room: { code: "AB2DEF", hostId: "p1", maxPlayers: 4 },
    you: { playerId: "p1" },
    players: PLAYERS,
    run: {
      seed: "R9W4TC",
      currentNodeId: "n1",
      clearedNodeIds: ["n1"],
      boons: [{ id: "sharp_wick", tier: 2 }],
      roomsCleared: 1,
      elapsedMs: 12_000,
    },
    map: {
      nodes: [
        { id: "n1", layer: 1, type: "attack", name: "First Room", x: 0.5 },
        { id: "n2", layer: 2, type: "attack", name: "Pantry", x: 0.3 },
        { id: "n3", layer: 2, type: "puzzle", name: "Rune Hall", x: 0.7 },
        { id: "n4", layer: 3, type: "elite", name: "Bully Alley", x: 0.5, eliteKind: "bully" },
        { id: "n5", layer: 6, type: "boss", name: "Long Night", x: 0.5 },
      ],
      edges: [
        ["n1", "n2"],
        ["n1", "n3"],
        ["n2", "n4"],
        ["n3", "n4"],
        ["n4", "n5"],
      ],
      reachable: ["n2", "n3"],
      current: "n1",
    },
    vote: {
      id: "vote-map-1",
      kind: "map",
      options: [
        { id: "n2", label: "Pantry", sublabel: "attack", icon: "attack" },
        { id: "n3", label: "Rune Hall", sublabel: "puzzle", icon: "puzzle" },
      ],
      votes: {},
      yourVote: null,
      deadlineMs: 1_020_000,
      connectedCount: 2,
    },
    ...overrides,
  };
}

describe("lantern map", () => {
  it("renders layers, seed, boons and team health", () => {
    render(<MapPage snapshot={mapSnapshot()} send={vi.fn()} />);
    expect(screen.getByText("GRP-R9W4TC")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sharp wick, tier 2 of 3/i })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: /ada health/i })).toHaveAttribute(
      "aria-valuenow",
      "80",
    );
    expect(
      screen.getByRole("button", { name: "Layer 2, Attack room, Pantry, reachable" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Layer 6, Boss room, Long Night" }),
    ).toBeInTheDocument();
    expect(screen.getByText("20s")).toBeInTheDocument();
  });

  it("previews on focus and casts/changes votes on reachable nodes only", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    render(<MapPage snapshot={mapSnapshot()} send={send} />);

    const pantry = screen.getByRole("button", { name: "Layer 2, Attack room, Pantry, reachable" });
    const rune = screen.getByRole("button", { name: "Layer 2, Puzzle room, Rune Hall, reachable" });
    const boss = screen.getByRole("button", { name: "Layer 6, Boss room, Long Night" });

    await user.click(boss);
    expect(screen.getByText("Defeat The Long Night.")).toBeInTheDocument();
    expect(screen.getByText("Long Night")).toBeInTheDocument();

    await user.click(pantry);
    expect(send).toHaveBeenCalledWith("vote:cast", { voteId: "vote-map-1", option: "n2" });
    expect(pantry).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent(/you voted for pantry/i);

    await user.click(rune);
    expect(send).toHaveBeenLastCalledWith("vote:cast", { voteId: "vote-map-1", option: "n3" });
    expect(rune).toHaveAttribute("aria-pressed", "true");

    await user.click(boss);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("shows voter pips and resolved state when everyone voted", () => {
    const base = mapSnapshot();
    const baseVote = base.vote;
    if (baseVote === undefined) throw new Error("test fixture missing vote");
    const snapshot: RoomSnapshot = {
      ...base,
      vote: { ...baseVote, votes: { p1: "n2", p2: "n2" }, yourVote: "n2" },
    };
    render(<MapPage snapshot={snapshot} send={vi.fn()} />);
    expect(screen.getAllByText("Resolved").length).toBeGreaterThan(0);
    expect(screen.getByRole("status")).toHaveTextContent(/vote resolved/i);
  });

  it("shows single-option countdown and host-only Enter now", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    const base = mapSnapshot();
    if (base.map === undefined) throw new Error("test fixture missing map");
    const snapshot: RoomSnapshot = {
      ...base,
      vote: undefined,
      singleOption: { nodeId: "n2", deadlineMs: 1_003_000 },
      map: { ...base.map, reachable: ["n2"] },
    };
    const { unmount } = render(<MapPage snapshot={snapshot} send={send} />);
    expect(screen.getByText("3s")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /enter now/i }));
    expect(send).toHaveBeenCalledWith("map:enter", {});
    unmount();

    render(<MapPage snapshot={{ ...snapshot, you: { playerId: "p2" } }} send={send} />);
    expect(screen.queryByRole("button", { name: /enter now/i })).not.toBeInTheDocument();
    expect(screen.getByText(/waiting for the host/i)).toBeInTheDocument();
  });

  it("formats countdowns and shows boon tooltip details", async () => {
    expect(formatCountdown(20_000)).toBe("20s");
    expect(formatCountdown(1)).toBe("1s");
    expect(formatCountdown(0)).toBe("0s");
    expect(countdownPercent(10_000, 20_000)).toBe(50);

    const user = userEvent.setup();
    render(<BoonStrip boons={[{ id: "sibling_rivalry", tier: 1 }]} />);
    const button = screen.getByRole("button", { name: /sibling rivalry, tier 1 of 1/i });
    await user.click(button);
    await waitFor(() =>
      expect(screen.getByRole("tooltip")).toHaveTextContent(/brighter beams, sharper elbows/i),
    );
  });
});
