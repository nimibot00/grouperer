import { describe, expect, it, vi } from "vitest";
import { ensureSession, SessionRequestError } from "../src/lib/session.js";
import { createNetStore } from "../src/net/store.js";
import { createToastStore } from "../src/ui/toastStore.js";

describe("web scaffold bootstrap", () => {
  it("ensureSession posts to /api/session with same-origin credentials", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    await ensureSession(fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/session",
      expect.objectContaining({ method: "POST", credentials: "same-origin" }),
    );
  });

  it("ensureSession surfaces stable protocol error codes", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ok: false,
            error: { code: "RATE_LIMITED", message: "Slow down" },
          }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        ),
    );
    await expect(ensureSession(fetchMock as unknown as typeof fetch)).rejects.toMatchObject({
      name: SessionRequestError.name,
      code: "RATE_LIMITED",
    });
  });

  it("net store ignores stale snapshots and connects state changes", () => {
    const store = createNetStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const base = {
      v: 2,
      serverNow: 1000,
      phase: "lobby" as const,
      room: { code: "ABCDEF", hostId: "p1", maxPlayers: 4 as const },
      you: { playerId: "p1" },
      players: [
        {
          id: "p1",
          name: "P1",
          color: "teal" as const,
          symbol: "circle" as const,
          isHost: true,
          connected: true,
        },
      ],
    };
    expect(store.applySnapshot(base)).toBe(true);
    expect(store.applySnapshot({ ...base, v: 2 })).toBe(false);
    expect(store.applySnapshot({ ...base, v: 1 })).toBe(false);
    expect(store.getState().snapshot?.v).toBe(2);
    store.setConnection({ status: "connected" });
    expect(store.getState().connection.status).toBe("connected");
    expect(listener).toHaveBeenCalled();
  });

  it("toast store adds and dismisses notifications", () => {
    const toasts = createToastStore();
    const id = toasts.add("Hello", "success");
    expect(toasts.getToasts()).toHaveLength(1);
    toasts.dismiss(id);
    expect(toasts.getToasts()).toHaveLength(0);
  });
});
