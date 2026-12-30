import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/env.js";
import { connectClient, issueSessionToken } from "./helpers/socketClient.js";
import { startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

afterEach(() => {
  // Creating a normal app resets the global fast profile in createApp; do it defensively too.
  loadConfig({ NODE_ENV: "test", APP_ORIGINS: ORIGIN });
});

describe("E2E_FAST_BALANCE guard", () => {
  it("applies only when NODE_ENV=test and E2E_FAST_BALANCE=1", () => {
    expect(
      loadConfig({ NODE_ENV: "test", APP_ORIGINS: ORIGIN, E2E_FAST_BALANCE: "1" }).e2eFastBalance,
    ).toBe(true);
    expect(
      loadConfig({ NODE_ENV: "development", APP_ORIGINS: ORIGIN, E2E_FAST_BALANCE: "1" })
        .e2eFastBalance,
    ).toBe(false);
    expect(
      loadConfig({ NODE_ENV: "production", APP_ORIGINS: ORIGIN, E2E_FAST_BALANCE: "1" })
        .e2eFastBalance,
    ).toBe(false);
    expect(
      loadConfig({ NODE_ENV: "test", APP_ORIGINS: ORIGIN, E2E_FAST_BALANCE: "0" }).e2eFastBalance,
    ).toBe(false);
  });

  it("uses the fixed fast seed and shortened vote deadline in a test app", async () => {
    const running = await startTestApp(testConfig({ e2eFastBalance: true }));
    try {
      const token = await issueSessionToken(running.url, ORIGIN);
      const client = connectClient(running.url, ORIGIN, token);
      try {
        expect(await client.connected).toBe(true);
        const snap = client.nextSnapshot((s) => s.phase === "lobby");
        expect(await client.emitAck("room:create", { name: "Ada" })).toEqual({ ok: true });
        await snap;
        const mapSnap = client.nextSnapshot((s) => s.phase === "map");
        expect(await client.emitAck("game:start", {})).toEqual({ ok: true });
        const map = await mapSnap;
        expect(map.run?.seed).toBe("E2E2E2");
        expect(map.vote?.deadlineMs).toBeLessThanOrEqual(map.serverNow + 3_000);
      } finally {
        client.close();
      }
    } finally {
      await running.handle.close();
    }
  });
});
