import { describe, expect, it } from "vitest";
import {
  generateSessionToken,
  hashSessionToken,
  SESSION_TOKEN_LENGTH,
  SESSION_TTL_MS,
  SessionStore,
} from "../src/index.js";

describe("SessionStore", () => {
  it("generates 256-bit tokens and stores only their hashes", () => {
    const store = new SessionStore();
    const issued = store.issue(undefined, 1_000);
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(issued.token).toHaveLength(SESSION_TOKEN_LENGTH);
    expect(issued.refreshed).toBe(false);
    expect(issued.session.tokenHash).toBe(hashSessionToken(issued.token));
    expect(issued.session.tokenHash).not.toContain(issued.token);

    const snapshot = store.snapshot();
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0]?.tokenHash).toBe(hashSessionToken(issued.token));
    expect(JSON.stringify(snapshot)).not.toContain(issued.token);
    expect(store.size).toBe(1);

    const tokens = new Set<string>();
    for (let i = 0; i < 50; i += 1) tokens.add(generateSessionToken());
    expect(tokens.size).toBe(50);
  });

  it("resolves valid tokens and reports missing/expired tokens", () => {
    const store = new SessionStore();
    const issued = store.issue(undefined, 1_000);
    expect(store.resolve(issued.token, 1_000)).toMatchObject({
      status: "ok",
      session: { id: issued.session.id },
    });
    expect(store.resolve("not-a-real-token", 1_000)).toEqual({ status: "missing" });
    expect(store.resolve("", 1_000)).toEqual({ status: "missing" });

    expect(store.resolve(issued.token, 1_000 + SESSION_TTL_MS - 1)).toMatchObject({
      status: "ok",
    });
    expect(store.resolve(issued.token, 1_000 + SESSION_TTL_MS)).toEqual({ status: "expired" });
    expect(store.size).toBe(0);
  });

  it("refreshes an existing session by rotating the token and keeping the id", () => {
    const store = new SessionStore();
    const first = store.issue(undefined, 1_000);
    const refreshed = store.issue(first.token, 10_000);
    expect(refreshed.refreshed).toBe(true);
    expect(refreshed.session.id).toBe(first.session.id);
    expect(refreshed.session.createdAtMs).toBe(1_000);
    expect(refreshed.session.expiresAtMs).toBe(10_000 + SESSION_TTL_MS);
    expect(refreshed.token).not.toBe(first.token);
    expect(store.size).toBe(1);

    expect(store.resolve(first.token, 10_000)).toEqual({ status: "missing" });
    expect(store.resolve(refreshed.token, 10_000)).toMatchObject({ status: "ok" });
  });

  it("issues a fresh session when an existing token is invalid or expired", () => {
    const store = new SessionStore();
    const first = store.issue(undefined, 0);
    const replacement = store.issue(first.token, SESSION_TTL_MS + 1);
    expect(replacement.refreshed).toBe(false);
    expect(replacement.session.id).not.toBe(first.session.id);
    expect(store.size).toBe(1);
  });

  it("cleans up strictly expired sessions", () => {
    const store = new SessionStore();
    store.issue(undefined, 0);
    store.issue(undefined, 500);
    expect(store.cleanup(SESSION_TTL_MS)).toBe(0);
    expect(store.cleanup(SESSION_TTL_MS + 1)).toBe(1);
    expect(store.size).toBe(1);
    expect(store.cleanup(SESSION_TTL_MS + 501)).toBe(1);
    expect(store.size).toBe(0);
  });
});
