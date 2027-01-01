import { describe, expect, it } from "vitest";
import {
  buildSessionCookieHeader,
  hashSessionToken,
  isOriginAllowed,
  KeyedTokenBucket,
  loadConfig,
  normalizeOrigin,
  parseCookies,
  readCookie,
  SESSION_TOKEN_BYTES,
  SESSION_TOKEN_LENGTH,
} from "../src/index.js";

describe("origin allowlist (SEC-CSWSH-01)", () => {
  it("normalizes only exact http(s) origins", () => {
    expect(normalizeOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(normalizeOrigin("https://App.Example.com/")).toBe("https://app.example.com");
    expect(normalizeOrigin("https://app.example.com/path")).toBeNull();
    expect(normalizeOrigin("https://app.example.com?x=1")).toBeNull();
    expect(normalizeOrigin("https://user@app.example.com")).toBeNull();
    expect(normalizeOrigin("javascript:alert(1)")).toBeNull();
    expect(normalizeOrigin("")).toBeNull();
  });

  it("requires an exact match and rejects missing/null/wildcard origins", () => {
    const allowed = ["http://test.local", "https://app.example.com"];
    expect(isOriginAllowed("http://test.local", allowed)).toBe(true);
    expect(isOriginAllowed("https://app.example.com", allowed)).toBe(true);
    expect(isOriginAllowed("http://evil.local", allowed)).toBe(false);
    expect(isOriginAllowed("http://test.local.evil.local", allowed)).toBe(false);
    expect(isOriginAllowed("http://test.local/path", allowed)).toBe(false);
    expect(isOriginAllowed("null", allowed)).toBe(false);
    expect(isOriginAllowed(undefined, allowed)).toBe(false);
    expect(isOriginAllowed([], allowed)).toBe(false);
    expect(isOriginAllowed("*", ["*"])).toBe(false);
  });
});

describe("cookie parsing and flags", () => {
  it("parses cookie headers defensively", () => {
    const header = 'a=1; grp_session=token.value; bad; empty=; quoted="hello"';
    expect(readCookie(header, "grp_session")).toBe("token.value");
    expect(parseCookies(header).get("a")).toBe("1");
    expect(parseCookies(header).get("empty")).toBe("");
    expect(parseCookies(header).get("quoted")).toBe("hello");
    expect(readCookie(undefined, "grp_session")).toBeUndefined();
    expect(readCookie("grp_session=%E0%A4%A", "grp_session")).toBeUndefined();
  });

  it("builds an HttpOnly SameSite=Lax cookie with Secure only when requested", () => {
    const dev = buildSessionCookieHeader("abc", { secure: false, maxAgeSeconds: 86_400 });
    expect(dev).toBe("grp_session=abc; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400");
    const prod = buildSessionCookieHeader("abc", { secure: true, maxAgeSeconds: 86_400 });
    expect(prod).toBe("grp_session=abc; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400; Secure");
  });
});

describe("session token hashing", () => {
  it("hashes tokens with SHA-256 (never equal to the raw token)", () => {
    const hash = hashSessionToken("raw-token");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe("raw-token");
    expect(hash).toBe(hashSessionToken("raw-token"));
    expect(hash).not.toBe(hashSessionToken("other-token"));
  });

  it("keeps shared token constants aligned", () => {
    expect(SESSION_TOKEN_BYTES).toBe(32);
    expect(SESSION_TOKEN_LENGTH).toBe(43);
  });
});

describe("KeyedTokenBucket", () => {
  it("allows capacity tokens, denies the next, and refills over the window", () => {
    const limiter = new KeyedTokenBucket({
      capacity: 3,
      refillTokens: 3,
      refillWindowMs: 60_000,
    });
    expect(limiter.consume("a", 0)).toBe(true);
    expect(limiter.consume("a", 0)).toBe(true);
    expect(limiter.consume("a", 0)).toBe(true);
    expect(limiter.consume("a", 0)).toBe(false);
    expect(limiter.consume("b", 0)).toBe(true);
    expect(limiter.consume("a", 60_000)).toBe(true);
    expect(limiter.consume("a", 60_000)).toBe(true);
    expect(limiter.consume("a", 60_000)).toBe(true);
    expect(limiter.consume("a", 60_000)).toBe(false);
  });

  it("cleans up fully refilled buckets", () => {
    const limiter = new KeyedTokenBucket({
      capacity: 2,
      refillTokens: 2,
      refillWindowMs: 10_000,
    });
    limiter.consume("a", 0);
    limiter.consume("a", 0);
    expect(limiter.size).toBe(1);
    expect(limiter.cleanup(5_000)).toBe(0);
    expect(limiter.cleanup(10_000)).toBe(1);
    expect(limiter.size).toBe(0);
  });

  it("validates options", () => {
    expect(
      () => new KeyedTokenBucket({ capacity: 0, refillTokens: 1, refillWindowMs: 1000 }),
    ).toThrow();
    expect(
      () => new KeyedTokenBucket({ capacity: 1, refillTokens: 1, refillWindowMs: 0 }),
    ).toThrow();
  });
});

describe("loadConfig environment validation", () => {
  it("requires APP_ORIGINS in production and sets Secure cookies", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/APP_ORIGINS/);
    const config = loadConfig({
      NODE_ENV: "production",
      APP_ORIGINS: "https://app.example.com, https://www.example.com/",
    });
    expect(config.appOrigins).toEqual(["https://app.example.com", "https://www.example.com"]);
    expect(config.secureCookies).toBe(true);
  });

  it("uses dev defaults and parses strict trust proxy / limits", () => {
    const dev = loadConfig({ NODE_ENV: "development" });
    expect(dev.appOrigins).toEqual(["http://localhost:5173", "http://localhost:3000"]);
    expect(dev.secureCookies).toBe(false);
    expect(dev.trustProxy).toBe(false);
    expect(dev.maxActiveRooms).toBe(100);

    const tuned = loadConfig({
      NODE_ENV: "test",
      APP_ORIGINS: "http://test.local",
      TRUST_PROXY: "true",
      MAX_ACTIVE_ROOMS: "25",
      PORT: "4100",
      LOG_LEVEL: "warn",
    });
    expect(tuned.trustProxy).toBe(true);
    expect(tuned.maxActiveRooms).toBe(25);
    expect(tuned.port).toBe(4100);
    expect(tuned.logLevel).toBe("warn");
  });

  it("rejects LOG_LEVEL=trace in production while keeping it available elsewhere", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        APP_ORIGINS: "https://app.example.com",
        LOG_LEVEL: "trace",
      }),
    ).toThrow(/LOG_LEVEL/);
    expect(
      loadConfig({
        NODE_ENV: "production",
        APP_ORIGINS: "https://app.example.com",
        LOG_LEVEL: "debug",
      }).logLevel,
    ).toBe("debug");
    expect(loadConfig({ NODE_ENV: "development", LOG_LEVEL: "trace" }).logLevel).toBe("trace");
  });

  it("rejects invalid origins, trust proxy, and ports", () => {
    expect(() =>
      loadConfig({ NODE_ENV: "test", APP_ORIGINS: "https://ok.example.com,not-an-origin" }),
    ).toThrow(/Invalid origin/);
    expect(() =>
      loadConfig({ NODE_ENV: "test", APP_ORIGINS: "http://ok.local", TRUST_PROXY: "yes" }),
    ).toThrow(/TRUST_PROXY/);
    expect(() =>
      loadConfig({ NODE_ENV: "test", APP_ORIGINS: "http://ok.local", PORT: "70000" }),
    ).toThrow(/Invalid server environment/);
  });
});
