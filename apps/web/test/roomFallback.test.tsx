// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { RoomSnapshot } from "@grouperer/protocol";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import GameSurface from "../src/game/GameSurface.js";
import { supportsWebGL2 } from "../src/game/webgl.js";
import { createNetStore } from "../src/net/store.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const snapshot: RoomSnapshot = {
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
    portals: [{ x: 0, z: 10 }],
    playerSpawns: [
      { x: 0, z: -5 },
      { x: -2, z: -5 },
      { x: 2, z: -5 },
      { x: 0, z: -7 },
    ],
    objectiveKind: "attack",
  },
};

describe("room renderer fallback", () => {
  it("reports missing WebGL2 and renders a clear fallback", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(supportsWebGL2()).toBe(false);
    render(<GameSurface snapshot={snapshot} store={createNetStore()} />);
    expect(screen.getByRole("heading", { name: /webgl2 is required/i })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/enable hardware acceleration/i);
  });

  it("detects a WebGL2 context when available", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as unknown as RenderingContext,
    );
    expect(supportsWebGL2()).toBe(true);
  });
});
