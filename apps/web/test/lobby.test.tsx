// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { RoomSnapshot } from "@grouperer/protocol";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LobbyPage } from "../src/app/LobbyPage.js";
import { createNetStore } from "../src/net/store.js";
import { ToastViewport } from "../src/ui/Toast.js";
import { toastStore } from "../src/ui/toastStore.js";

beforeEach(() => {
  toastStore.clear();
});

afterEach(() => {
  cleanup();
});

function lobbySnapshot(host = true): RoomSnapshot {
  return {
    v: 1,
    serverNow: 1000,
    phase: "lobby",
    room: { code: "AB2DEF", hostId: "p1", maxPlayers: 4 },
    you: { playerId: host ? "p1" : "p2" },
    players: [
      {
        id: "p1",
        name: "Ada",
        color: "teal",
        symbol: "circle",
        isHost: true,
        connected: true,
      },
      {
        id: "p2",
        name: "Bea",
        color: "coral",
        symbol: "diamond",
        isHost: false,
        connected: true,
      },
      {
        id: "p3",
        name: "Cy",
        color: "gold",
        symbol: "triangle",
        isHost: false,
        connected: false,
      },
    ],
  };
}

describe("lobby", () => {
  it("renders host controls, slots, badges and connection state", () => {
    render(<LobbyPage snapshot={lobbySnapshot(true)} send={vi.fn()} />);
    expect(screen.getByRole("heading", { name: /room ab2def/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start run/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /kick bea/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /kick cy/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /kick ada/i })).not.toBeInTheDocument();
    expect(screen.getAllByText(/host/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/waiting for a grouperer/i)).toBeInTheDocument();
    expect(screen.getAllByText(/connected/i).length).toBeGreaterThan(1);
    expect(screen.getByText("Offline")).toBeInTheDocument();
  });

  it("shows non-host waiting view without host actions", () => {
    render(<LobbyPage snapshot={lobbySnapshot(false)} send={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(/waiting for host/i);
    expect(screen.queryByRole("button", { name: /start run/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /kick/i })).not.toBeInTheDocument();
  });

  it("sends start, kick and leave commands", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    const store = createNetStore();
    store.applySnapshot(lobbySnapshot(true));
    const { unmount } = render(
      <LobbyPage snapshot={lobbySnapshot(true)} send={send} store={store} />,
    );
    await user.click(screen.getByRole("button", { name: /start run/i }));
    expect(send).toHaveBeenCalledWith("game:start", {});
    await user.click(screen.getByRole("button", { name: /kick bea/i }));
    expect(send).toHaveBeenCalledWith("lobby:kick", { playerId: "p2" });
    await user.click(screen.getByRole("button", { name: /^leave$/i }));
    expect(send).toHaveBeenCalledWith("room:leave", {});
    await waitFor(() => expect(store.getState().snapshot).toBeNull());
    unmount();
  });

  it("copies the invite link and reports success", async () => {
    const user = userEvent.setup();
    const onCopyInvite = vi.fn(async () => {});
    render(
      <>
        <LobbyPage snapshot={lobbySnapshot(true)} send={vi.fn()} onCopyInvite={onCopyInvite} />
        <ToastViewport />
      </>,
    );
    await user.click(screen.getByRole("button", { name: /copy invite link/i }));
    expect(onCopyInvite).toHaveBeenCalledWith("http://localhost:3000/r/AB2DEF");
    expect(await screen.findByRole("status")).toHaveTextContent(/invite link copied/i);
  });

  it("opens help with ?, shows boons and host-only abandon confirm", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    render(<LobbyPage snapshot={lobbySnapshot(true)} send={send} />);
    await user.keyboard("?");
    expect(screen.getByRole("dialog", { name: /how to play/i })).toBeInTheDocument();
    expect(screen.getByText("Sharp Wick")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /abandon run/i }));
    const alert = screen.getByRole("alertdialog", { name: /abandon this run/i });
    expect(alert).toHaveTextContent(/no results or awards are saved/i);
    const keepPlaying = screen.getByRole("button", { name: /keep playing/i });
    await waitFor(() => expect(keepPlaying).toHaveFocus());
    await user.click(screen.getByRole("button", { name: /abandon run/i }));
    expect(send).toHaveBeenCalledWith("run:abandon", {});
  });

  it("hides abandon from non-hosts and closes help with Escape", async () => {
    const user = userEvent.setup();
    render(<LobbyPage snapshot={lobbySnapshot(false)} send={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /open help/i }));
    expect(screen.queryByRole("button", { name: /abandon run/i })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: /how to play/i })).not.toBeInTheDocument();
  });
});
