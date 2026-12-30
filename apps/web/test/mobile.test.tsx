// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { RoomSnapshot } from "@grouperer/protocol";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import GameSurface from "../src/game/GameSurface.js";
import { InputController } from "../src/net/inputController.js";
import { createNetStore } from "../src/net/store.js";
import { isPortraitViewport } from "../src/touch/orientation.js";
import { RotateOverlay } from "../src/touch/RotateOverlay.js";
import { isTouchDevice, TouchControls } from "../src/touch/TouchControls.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 768 });
});

function pointerEvent(type: string, init: Record<string, unknown>) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  for (const [key, value] of Object.entries(init)) {
    Object.defineProperty(event, key, { configurable: true, value });
  }
  return event;
}

function snapshot(): RoomSnapshot {
  return {
    v: 1,
    serverNow: 0,
    phase: "room",
    room: { code: "AB2DEF", hostId: "p1", maxPlayers: 4 },
    you: { playerId: "p1" },
    players: [],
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
      title: "Pantry",
      roomPhase: "active",
      objectiveText: "Clear the room.",
      playerCount: 1,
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

describe("orientation and rotate overlay", () => {
  it("treats portrait viewports as landscape-only rooms", () => {
    expect(isPortraitViewport(390, 844)).toBe(true);
    expect(isPortraitViewport(844, 390)).toBe(false);
    expect(isPortraitViewport(400, 400)).toBe(false);
    expect(isPortraitViewport(0, 0)).toBe(false);
    expect(isPortraitViewport(Number.NaN, 100)).toBe(false);
  });

  it("renders the full-screen rotate overlay copy", () => {
    render(<RotateOverlay />);
    expect(screen.getByTestId("rotate-overlay")).toHaveAttribute("role", "alertdialog");
    expect(screen.getByRole("heading", { name: /rotate your phone/i })).toBeInTheDocument();
    expect(screen.getByText(/play in landscape/i)).toBeInTheDocument();
  });

  it("blocks inputs and shows the rotate overlay instead of the canvas in portrait", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as unknown as RenderingContext,
    );
    const store = createNetStore();
    render(<GameSurface snapshot={snapshot()} store={store} />);
    expect(screen.getByTestId("rotate-overlay")).toBeInTheDocument();
    expect(screen.queryByTestId("room-surface")).not.toBeInTheDocument();
    await waitFor(() => expect(store.isInputBlocked()).toBe(true));
  });
});

describe("touch controls", () => {
  it("detects touch devices from coarse pointer or touch support", () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === "(pointer: coarse)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    })) as unknown as typeof window.matchMedia;
    expect(isTouchDevice()).toBe(true);
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    })) as unknown as typeof window.matchMedia;
    window.matchMedia = originalMatchMedia;
  });

  it("drives move, aim/fire and buttons with independent pointer ids", () => {
    const controller = new InputController();
    render(<TouchControls controller={controller} forceTouch />);
    const moveZone = screen.getByTestId("touch-move-zone");
    const aimZone = screen.getByTestId("touch-aim-zone");
    const dash = screen.getByTestId("touch-dash");
    const interact = screen.getByTestId("touch-interact");

    moveZone.dispatchEvent(
      pointerEvent("pointerdown", { pointerId: 1, clientX: 100, clientY: 300 }),
    );
    aimZone.dispatchEvent(
      pointerEvent("pointerdown", { pointerId: 2, clientX: 600, clientY: 300 }),
    );
    moveZone.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 1, clientX: 156, clientY: 300 }),
    );
    aimZone.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 2, clientX: 600, clientY: 244 }),
    );
    dash.dispatchEvent(pointerEvent("pointerdown", { pointerId: 3, clientX: 400, clientY: 340 }));
    interact.dispatchEvent(
      pointerEvent("pointerdown", { pointerId: 4, clientX: 320, clientY: 340 }),
    );

    const raw = controller.sampleRaw(null);
    expect(raw).toMatchObject({
      moveX: 1,
      moveY: 0,
      aimX: 0,
      aimY: -1,
      fire: true,
      dash: true,
      interact: true,
    });
    expect(controller.sampleRaw(null)?.dash).toBe(false);

    aimZone.dispatchEvent(pointerEvent("pointerup", { pointerId: 2, clientX: 600, clientY: 244 }));
    interact.dispatchEvent(pointerEvent("pointerup", { pointerId: 4 }));
    dash.dispatchEvent(pointerEvent("pointerup", { pointerId: 3 }));
    const afterRelease = controller.sampleRaw(null);
    expect(afterRelease?.fire).toBe(false);
    expect(afterRelease?.interact).toBe(false);
    // Move remains held until its own pointer releases.
    expect(afterRelease?.moveX).toBe(1);

    moveZone.dispatchEvent(pointerEvent("pointerup", { pointerId: 1 }));
    expect(controller.sampleRaw(null)?.moveX).toBe(0);
  });

  it("ignores pointer moves from a different pointer id and dead-zone touches", () => {
    const controller = new InputController();
    render(<TouchControls controller={controller} forceTouch />);
    const aimZone = screen.getByTestId("touch-aim-zone");
    aimZone.dispatchEvent(
      pointerEvent("pointerdown", { pointerId: 7, clientX: 600, clientY: 300 }),
    );
    aimZone.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 8, clientX: 700, clientY: 300 }),
    );
    expect(controller.sampleRaw(null)?.fire).toBe(false);
    aimZone.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 7, clientX: 604, clientY: 300 }),
    );
    expect(controller.sampleRaw(null)?.fire).toBe(false);
    aimZone.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 7, clientX: 656, clientY: 300 }),
    );
    expect(controller.sampleRaw(null)).toMatchObject({ aimX: 1, aimY: 0, fire: true });
  });

  it("hides controls on non-touch devices and when disabled", () => {
    const originalMatchMedia = window.matchMedia;
    const originalTouchPoints = navigator.maxTouchPoints;
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 0 });
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    })) as unknown as typeof window.matchMedia;
    const controller = new InputController();
    const first = render(<TouchControls controller={controller} />);
    if (isTouchDevice()) {
      expect(screen.getByTestId("touch-controls")).toBeInTheDocument();
    } else {
      expect(screen.queryByTestId("touch-controls")).not.toBeInTheDocument();
    }
    first.unmount();
    render(<TouchControls controller={controller} forceTouch disabled />);
    expect(screen.queryByTestId("touch-controls")).not.toBeInTheDocument();
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(navigator, "maxTouchPoints", {
      configurable: true,
      value: originalTouchPoints,
    });
  });
});
