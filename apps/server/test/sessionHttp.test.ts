import { afterEach, describe, expect, it } from "vitest";
import type { AppHandle } from "../src/index.js";
import { createApp, hashSessionToken, SESSION_COOKIE_NAME, SESSION_TTL_MS } from "../src/index.js";
import { createTestClock, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

function cookieHeader(setCookie: string | string[] | undefined): string {
  if (Array.isArray(setCookie)) return setCookie.join("; ");
  return setCookie ?? "";
}

function extractToken(setCookie: string): string {
  const match = /grp_session=([^;]+)/.exec(setCookie);
  if (match?.[1] === undefined) throw new Error(`No session cookie in: ${setCookie}`);
  return match[1];
}

describe("POST /api/session", () => {
  const apps: AppHandle[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const handle = apps.pop();
      if (handle !== undefined) await handle.close();
    }
  });

  function makeApp(overrides: Parameters<typeof testConfig>[0] = {}) {
    const { fake, clock } = createTestClock();
    const handle = createApp({ config: testConfig(overrides), clock, logger: false });
    apps.push(handle);
    return { handle, fake, clock };
  }

  it("issues an HttpOnly SameSite=Lax cookie and stores only its hash (SEC-AUTH-01)", async () => {
    const { handle } = makeApp();
    const response = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: ORIGIN },
      remoteAddress: "10.0.0.1",
    });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    const setCookie = cookieHeader(response.headers["set-cookie"]);
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Max-Age=86400");
    expect(setCookie).not.toContain("Secure");
    expect(response.headers["cache-control"]).toBe("no-store");

    const token = extractToken(setCookie);
    expect(token).toHaveLength(43);
    expect(handle.sessions.store.size).toBe(1);
    const stored = handle.sessions.store.snapshot();
    expect(stored[0]?.tokenHash).toBe(hashSessionToken(token));
    expect(JSON.stringify(stored)).not.toContain(token);
    expect(response.body).not.toContain(token);
  });

  it("adds Secure in production", async () => {
    const { handle } = makeApp({
      nodeEnv: "production",
      appOrigins: ["https://app.example.com"],
    });
    const response = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: "https://app.example.com" },
    });
    expect(response.statusCode).toBe(204);
    const setCookie = cookieHeader(response.headers["set-cookie"]);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Secure");
  });

  it("rejects missing and foreign Origins without creating a session (SEC-CSWSH-01)", async () => {
    const { handle } = makeApp();
    for (const headers of [{}, { origin: "http://evil.local" }, { origin: "null" }]) {
      const response = await handle.app.inject({
        method: "POST",
        url: "/api/session",
        headers,
        remoteAddress: "10.0.0.2",
      });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
    expect(handle.sessions.store.size).toBe(0);
  });

  it("refreshes an existing session with a rotated token", async () => {
    const { handle } = makeApp();
    const first = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: ORIGIN },
      remoteAddress: "10.0.0.3",
    });
    const firstToken = extractToken(cookieHeader(first.headers["set-cookie"]));

    const second = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: ORIGIN, cookie: `${SESSION_COOKIE_NAME}=${firstToken}` },
      remoteAddress: "10.0.0.3",
    });
    expect(second.statusCode).toBe(204);
    const secondToken = extractToken(cookieHeader(second.headers["set-cookie"]));
    expect(secondToken).not.toBe(firstToken);
    expect(handle.sessions.store.size).toBe(1);
    expect(handle.sessions.resolve(firstToken)).toEqual({ status: "missing" });
    expect(handle.sessions.resolve(secondToken)).toMatchObject({ status: "ok" });
  });

  it("rate limits session creation per IP and refills after a minute", async () => {
    const { handle, fake } = makeApp();
    for (let i = 0; i < 30; i += 1) {
      const response = await handle.app.inject({
        method: "POST",
        url: "/api/session",
        headers: { origin: ORIGIN },
        remoteAddress: "10.0.0.4",
      });
      expect(response.statusCode).toBe(204);
    }
    const limited = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: ORIGIN },
      remoteAddress: "10.0.0.4",
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    expect(limited.headers["set-cookie"]).toBeUndefined();

    const otherIp = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: ORIGIN },
      remoteAddress: "10.0.0.5",
    });
    expect(otherIp.statusCode).toBe(204);

    fake.advance(60_000);
    const refilled = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: ORIGIN },
      remoteAddress: "10.0.0.4",
    });
    expect(refilled.statusCode).toBe(204);
  });

  it("expires sessions after 24 hours and periodic sweeps remove them", async () => {
    const { handle, fake } = makeApp({ sessionSweepIntervalMs: 60 * 60 * 1000 });
    const response = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: ORIGIN },
      remoteAddress: "10.0.0.6",
    });
    const token = extractToken(cookieHeader(response.headers["set-cookie"]));
    expect(handle.sessions.store.size).toBe(1);

    fake.advance(SESSION_TTL_MS);
    expect(handle.sessions.resolve(token)).toEqual({ status: "expired" });
    expect(handle.sessions.store.size).toBe(0);

    const second = await handle.app.inject({
      method: "POST",
      url: "/api/session",
      headers: { origin: ORIGIN },
      remoteAddress: "10.0.0.6",
    });
    const secondToken = extractToken(cookieHeader(second.headers["set-cookie"]));
    expect(handle.sessions.store.size).toBe(1);
    fake.advance(SESSION_TTL_MS + 60 * 60 * 1000);
    expect(handle.sessions.resolve(secondToken)).toEqual({ status: "missing" });
    expect(handle.sessions.store.size).toBe(0);
  });
});
