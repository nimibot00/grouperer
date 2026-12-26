import { describe, expect, it } from "vitest";
import {
  CLIENT_COMMAND_NAMES,
  DisplayNameSchema,
  normalizeDisplayName,
  parseClientCommand,
  RoomCodeSchema,
} from "../src/index.js";

describe("DisplayNameSchema", () => {
  it("normalizes unicode, whitespace, and allowed punctuation", () => {
    expect(normalizeDisplayName("  Ana   María  ")).toBe("Ana María");
    expect(normalizeDisplayName("O'Neil._-Jr")).toBe("O'Neil._-Jr");
    expect(DisplayNameSchema.parse("  Ana   María  ")).toBe("Ana María");
  });

  it.each(["", "   ", "A".repeat(21), "-Ana", "Ana!", "Ana😀", "Ana\nB", "<script>", "Ana\u0000"])(
    "rejects %j",
    (name) => {
      expect(normalizeDisplayName(name)).toBeNull();
      expect(DisplayNameSchema.safeParse(name).success).toBe(false);
    },
  );

  it("accepts exactly 20 unicode code points", () => {
    expect(normalizeDisplayName("é".repeat(20))).toBe("é".repeat(20));
    expect(normalizeDisplayName("é".repeat(21))).toBeNull();
  });
});

describe("RoomCodeSchema", () => {
  it("normalizes case and whitespace", () => {
    expect(RoomCodeSchema.parse(" k7m2qx ")).toBe("K7M2QX");
  });

  it.each(["K7M2Q", "K7M2QXX", "K7M2Q0", "K7M2QI", "K7M2Q!", "-------"])("rejects %j", (code) => {
    expect(RoomCodeSchema.safeParse(code).success).toBe(false);
  });
});

describe("client commands", () => {
  it("lists every command and parses valid payloads", () => {
    expect(CLIENT_COMMAND_NAMES).toContain("room:create");
    expect(CLIENT_COMMAND_NAMES).toContain("vote:cast");
    expect(CLIENT_COMMAND_NAMES).toContain("run:abandon");

    const create = parseClientCommand("room:create", { name: "  Ana  " });
    expect(create).toEqual({
      ok: true,
      command: { name: "room:create", payload: { name: "Ana" } },
    });

    const join = parseClientCommand("room:join", { code: "k7m2qx", name: "Ana" });
    expect(join).toEqual({
      ok: true,
      command: { name: "room:join", payload: { code: "K7M2QX", name: "Ana" } },
    });

    const vote = parseClientCommand("vote:cast", { voteId: "reward:n3-1", option: "twin_wick" });
    expect(vote.ok).toBe(true);
    expect(parseClientCommand("room:leave", {}).ok).toBe(true);
    expect(parseClientCommand("lobby:kick", { playerId: "p_1" }).ok).toBe(true);
  });

  it.each([
    ["room:create", {}],
    ["room:create", { name: "Ana", extra: true }],
    ["room:join", { code: "bad", name: "Ana" }],
    ["room:join", { code: "K7M2QX", name: "" }],
    ["room:leave", []],
    ["lobby:kick", { playerId: "../etc" }],
    ["vote:cast", { voteId: "v1" }],
    ["game:start", { force: true }],
    ["run:abandon", { confirm: true }],
  ])("rejects invalid payload for %s", (name, payload) => {
    expect(parseClientCommand(name, payload)).toEqual({ ok: false, reason: "invalid-payload" });
  });

  it("rejects unknown commands", () => {
    expect(parseClientCommand("game:hack", {})).toEqual({ ok: false, reason: "unknown-command" });
  });
});
