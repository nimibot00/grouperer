// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { RoomSnapshot } from "@grouperer/protocol";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResultsPage, resultsBannerCopy } from "../src/app/ResultsPage.js";
import { RewardPage } from "../src/app/RewardPage.js";
import { formatDuration, roomClearHealPct, roomClearNote } from "../src/lib/format.js";
import { createNetStore } from "../src/net/store.js";
import { ToastViewport } from "../src/ui/Toast.js";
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
    hp: 100,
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
    hp: 70,
    maxHp: 100,
    status: "up" as const,
  },
];

function rewardSnapshot(): RoomSnapshot {
  return {
    v: 2,
    serverNow: 10_000,
    phase: "reward",
    room: { code: "AB2DEF", hostId: "p1", maxPlayers: 4 },
    you: { playerId: "p1" },
    players: PLAYERS,
    run: {
      seed: "R9W4TC",
      currentNodeId: "n1",
      clearedNodeIds: ["n1"],
      boons: [{ id: "second_helpings", tier: 2 }],
      roomsCleared: 1,
      elapsedMs: 30_000,
    },
    vote: {
      id: "vote-reward-1",
      kind: "reward",
      options: [
        {
          id: "sharp_wick",
          label: "Sharp Wick",
          rarity: "common",
          tierBefore: 0,
          tierAfter: 1,
          description: "Lantern beam damage ×1.15 (+15%).",
        },
        {
          id: "twin_wick",
          label: "Twin Wick",
          rarity: "rare",
          tierBefore: 1,
          tierAfter: 2,
          description: "3 beams fanned ±10° around center aim.",
        },
        {
          id: "sibling_rivalry",
          label: "Sibling Rivalry",
          rarity: "cursed",
          tierBefore: 0,
          tierAfter: 1,
          description: "Team damage ×1.3 (+30%); beams hit standing allies for 50%.",
        },
      ],
      votes: {},
      yourVote: null,
      deadlineMs: 30_000,
      connectedCount: 2,
    },
  };
}

function resultsSnapshot(
  outcome: "victory" | "defeat" = "victory",
  reason: "boss_defeated" | "wipe" | "hearth_destroyed" | "time_cap" = "boss_defeated",
): RoomSnapshot {
  return {
    v: 9,
    serverNow: 99_000,
    phase: "results",
    room: { code: "AB2DEF", hostId: "p1", maxPlayers: 4 },
    you: { playerId: "p1" },
    players: PLAYERS,
    run: {
      seed: "R9W4TC",
      currentNodeId: "boss",
      clearedNodeIds: ["n1"],
      boons: [{ id: "sharp_wick", tier: 2 }],
      roomsCleared: 6,
      elapsedMs: 425_000,
    },
    results: {
      outcome,
      reason,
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
        {
          playerId: "p2",
          name: "Bea",
          color: "coral",
          symbol: "diamond",
          stats: {
            kills: 17,
            damageDealt: 610,
            revives: 1,
            downs: 3,
            pinballHits: 1,
            friendlyBumps: 1,
            wallBonks: 0,
            stationaryDamageBlocked: 10,
          },
          awards: [],
        },
      ],
    },
  };
}

describe("reward vote", () => {
  it("renders cards, rarity, tier transitions, descriptions, flavor and clear note", () => {
    render(<RewardPage snapshot={rewardSnapshot()} send={vi.fn()} />);
    expect(screen.getByRole("heading", { name: /pick a shared boon/i })).toBeInTheDocument();
    expect(screen.getByText(/standing grouperers heal 34% hp/i)).toBeInTheDocument();
    expect(screen.getByText("Sharp Wick")).toBeInTheDocument();
    expect(screen.getByText("Twin Wick")).toBeInTheDocument();
    expect(screen.getByText("Sibling Rivalry")).toBeInTheDocument();
    expect(screen.getAllByText(/new boon · tier 1/i)).toHaveLength(2);
    expect(screen.getByText(/tier 1 → 2/i)).toBeInTheDocument();
    expect(screen.getByText(/team damage ×1.3/i)).toBeInTheDocument();
    expect(screen.getByText(/brighter beams, sharper elbows/i)).toBeInTheDocument();
    expect(screen.getByText("20s")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/reward vote open/i);
  });

  it("casts and changes votes, then shows resolved state with pips", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    render(<RewardPage snapshot={rewardSnapshot()} send={send} />);
    await user.click(screen.getByRole("button", { name: /twin wick/i }));
    expect(send).toHaveBeenCalledWith("vote:cast", {
      voteId: "vote-reward-1",
      option: "twin_wick",
    });
    expect(screen.getByRole("button", { name: /twin wick/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: /sharp wick/i }));
    expect(send).toHaveBeenLastCalledWith("vote:cast", {
      voteId: "vote-reward-1",
      option: "sharp_wick",
    });
    expect(screen.getByRole("button", { name: /sharp wick/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    cleanup();
    const base = rewardSnapshot();
    const vote = base.vote;
    if (vote === undefined) throw new Error("fixture missing vote");
    render(
      <RewardPage
        snapshot={{
          ...base,
          vote: { ...vote, votes: { p1: "sharp_wick", p2: "twin_wick" }, yourVote: "sharp_wick" },
        }}
        send={vi.fn()}
      />,
    );
    expect(screen.getAllByText("Resolved").length).toBeGreaterThan(0);
    expect(screen.getByRole("status")).toHaveTextContent(/reward vote resolved/i);
    expect(screen.getByTitle("Bea")).toBeInTheDocument();
  });

  it("silently ignores VOTE_CLOSED and toasts other errors", async () => {
    const user = userEvent.setup();
    const closed = vi.fn(async () => ({
      ok: false as const,
      error: { code: "VOTE_CLOSED", message: "closed" },
    }));
    const { unmount } = render(
      <>
        <RewardPage snapshot={rewardSnapshot()} send={closed} />
        <ToastViewport />
      </>,
    );
    await user.click(screen.getByRole("button", { name: /sharp wick/i }));
    expect(toastStore.getToasts()).toHaveLength(0);
    unmount();

    const failed = vi.fn(async () => ({
      ok: false as const,
      error: { code: "INVALID_OPTION", message: "nope" },
    }));
    render(
      <>
        <RewardPage snapshot={rewardSnapshot()} send={failed} />
        <ToastViewport />
      </>,
    );
    await user.click(screen.getByRole("button", { name: /sharp wick/i }));
    await waitFor(() => expect(toastStore.getToasts()).toHaveLength(1));
  });
});

describe("results and awards", () => {
  it("maps outcome and defeat copy", () => {
    const victory = resultsSnapshot().results;
    const wipe = resultsSnapshot("defeat", "wipe").results;
    const hearth = resultsSnapshot("defeat", "hearth_destroyed").results;
    const timeCap = resultsSnapshot("defeat", "time_cap").results;
    if (
      victory === undefined ||
      wipe === undefined ||
      hearth === undefined ||
      timeCap === undefined
    ) {
      throw new Error("fixture missing results");
    }
    expect(resultsBannerCopy(victory)).toBe("Dawn breaks. The Long Night blinks first.");
    expect(resultsBannerCopy(wipe)).toBe("The Gloom got the whole group.");
    expect(resultsBannerCopy(hearth)).toBe("The Hearth went out.");
    expect(resultsBannerCopy(timeCap)).toBe("The night would not end.");
    expect(formatDuration(425_000)).toBe("7:05");
    expect(formatDuration(-5)).toBe("0:00");
    expect(roomClearHealPct([])).toBe(10);
    expect(roomClearNote([{ id: "second_helpings", tier: 1 }])).toContain("22%");
  });

  it("renders results stats, boons, player cards and awards", () => {
    render(<ResultsPage snapshot={resultsSnapshot()} send={vi.fn()} store={createNetStore()} />);
    expect(screen.getAllByText("Victory").length).toBeGreaterThan(0);
    expect(screen.getByText(/dawn breaks/i)).toBeInTheDocument();
    expect(screen.getByText("GRP-R9W4TC")).toBeInTheDocument();
    expect(screen.getByText("7:05")).toBeInTheDocument();
    expect(screen.getByText("6")).toBeInTheDocument();
    expect(screen.getByText("Sharp Wick · Tier 2")).toBeInTheDocument();
    expect(screen.getByText("Shove launches")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ada" })).toBeInTheDocument();
    expect(screen.getByText("Lantern Torch")).toBeInTheDocument();
    expect(screen.getByText("Most kills.")).toBeInTheDocument();
  });

  it("lets hosts play again or return to lobby", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    render(<ResultsPage snapshot={resultsSnapshot()} send={send} store={createNetStore()} />);
    await user.click(screen.getByRole("button", { name: /play again/i }));
    expect(send).toHaveBeenCalledWith("game:rematch", {});
    await user.click(screen.getByRole("button", { name: /back to lobby/i }));
    expect(send).toHaveBeenCalledWith("game:toLobby", {});
  });

  it("shows non-host waiting text and lets them leave", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    const store = createNetStore();
    const snapshot = resultsSnapshot();
    store.applySnapshot(snapshot);
    render(
      <ResultsPage snapshot={{ ...snapshot, you: { playerId: "p2" } }} send={send} store={store} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/waiting for the host/i);
    expect(screen.queryByRole("button", { name: /play again/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^leave$/i }));
    expect(send).toHaveBeenCalledWith("room:leave", {});
    await waitFor(() => expect(store.getState().snapshot).toBeNull());
  });
});
