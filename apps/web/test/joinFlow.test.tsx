// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvitePage, LandingPage } from "../src/app/JoinFlow.js";
import { errorCopy } from "../src/lib/errors.js";
import { toastStore } from "../src/ui/toastStore.js";

beforeEach(() => {
  localStorage.clear();
  toastStore.clear();
});

afterEach(() => {
  cleanup();
});

describe("landing and invite flow", () => {
  it("remembers the display name and creates a room", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    localStorage.setItem("grouperer.playerName", "  Ada  ");
    render(<LandingPage send={send} />);
    const nameInput = screen.getByLabelText(/your name/i);
    expect(nameInput).toHaveValue("  Ada  ");
    await user.clear(nameInput);
    await user.type(nameInput, "  Ada  Lovelace ");
    await user.click(screen.getByRole("button", { name: /create room/i }));
    await waitFor(() => expect(send).toHaveBeenCalledWith("room:create", { name: "Ada Lovelace" }));
    expect(localStorage.getItem("grouperer.playerName")).toBe("Ada Lovelace");
    expect(screen.getByRole("button", { name: /creating room/i })).toBeDisabled();
  });

  it("joins with an uppercased six-character code", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    render(<LandingPage send={send} />);
    await user.type(screen.getByLabelText(/your name/i), "Bea");
    await user.type(screen.getByLabelText(/room code/i), "ab2def");
    await user.click(screen.getByRole("button", { name: /^join$/i }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith("room:join", { code: "AB2DEF", name: "Bea" }),
    );
  });

  it("validates names and room codes inline", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    render(<LandingPage send={send} />);
    await user.type(screen.getByLabelText(/your name/i), "!");
    await user.click(screen.getByRole("button", { name: /create room/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/use 1–20 letters/i);
    expect(send).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/your name/i));
    await user.type(screen.getByLabelText(/your name/i), "Bea");
    await user.type(screen.getByLabelText(/room code/i), "XY");
    await user.click(screen.getByRole("button", { name: /^join$/i }));
    expect(await screen.findByText(/6-character room code/i)).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });

  it("shows an invite form with read-only code and joins", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    render(
      <MemoryRouter>
        <InvitePage code="ab2def" send={send} />
      </MemoryRouter>,
    );
    expect(screen.getByDisplayValue("AB2DEF")).toHaveAttribute("readonly");
    await user.type(screen.getByLabelText(/your name/i), "Cy");
    await user.click(screen.getByRole("button", { name: /join room/i }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith("room:join", { code: "AB2DEF", name: "Cy" }),
    );
    expect(screen.getByRole("heading", { name: /joining room ab2def/i })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/asking the host/i);
  });

  it.each([
    ["ROOM_FULL", /that room already has four grouperers/i, /room is full/i],
    ["RUN_IN_PROGRESS", /run is already in progress/i, /run in progress/i],
    ["ROOM_NOT_FOUND", /room code does not exist/i, /room not found/i],
  ])("handles invite %s state", async (code, message, title) => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: false as const, error: { code, message: code } }));
    render(
      <MemoryRouter>
        <InvitePage code="AB2DEF" send={send} />
      </MemoryRouter>,
    );
    await user.type(screen.getByLabelText(/your name/i), "Cy");
    await user.click(screen.getByRole("button", { name: /join room/i }));
    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });

  it("shows invalid invite link state", () => {
    render(
      <MemoryRouter>
        <InvitePage code="nope" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: /invalid invite link/i })).toBeInTheDocument();
  });

  it("maps error codes to C9 copy", () => {
    expect(errorCopy("ROOM_FULL")).toBe("That room already has four Grouperers.");
    expect(errorCopy("RUN_IN_PROGRESS")).toBe("A run is already in progress — wait for the lobby.");
    expect(errorCopy("VOTE_CLOSED")).toBe("");
    expect(errorCopy("RATE_LIMITED")).toBe("Slow down a moment — reconnecting.");
    expect(errorCopy("UNKNOWN_CODE", "Custom fallback")).toBe("Custom fallback");
  });
});
