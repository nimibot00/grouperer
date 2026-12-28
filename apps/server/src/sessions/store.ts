import { createHash, randomBytes } from "node:crypto";
import { SERVER_LIMITS } from "../config/limits.js";

export const SESSION_COOKIE_NAME = "grp_session";
export const SESSION_TTL_MS = SERVER_LIMITS.sessionTtlMs;
export const SESSION_TOKEN_BYTES = 32;
/** base64url length of a 256-bit token without padding. */
export const SESSION_TOKEN_LENGTH = 43;

export interface SessionRecord {
  readonly id: string;
  /** SHA-256 hex digest of the opaque cookie token; raw tokens are never stored. */
  readonly tokenHash: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
}

export type SessionResolveResult =
  | { readonly status: "ok"; readonly session: SessionRecord }
  | { readonly status: "expired" }
  | { readonly status: "missing" };

export interface IssueSessionResult {
  readonly token: string;
  readonly session: SessionRecord;
  readonly refreshed: boolean;
}

/** 256-bit opaque token, URL/cookie safe base64url (43 chars). */
export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * In-memory anonymous session store (C7 section 1, ADR 0004). Keys are token hashes only.
 * Time is always supplied by the caller so tests control expiry deterministically.
 */
export class SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();

  issue(
    existingToken: string | null | undefined,
    nowMs: number,
    ttlMs: number = SESSION_TTL_MS,
  ): IssueSessionResult {
    let existing: SessionRecord | null = null;
    if (typeof existingToken === "string" && existingToken.length > 0) {
      const resolved = this.resolve(existingToken, nowMs);
      if (resolved.status === "ok") existing = resolved.session;
    }

    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);

    if (existing !== null) {
      this.sessions.delete(existing.tokenHash);
      const refreshed: SessionRecord = {
        id: existing.id,
        tokenHash,
        createdAtMs: existing.createdAtMs,
        expiresAtMs: nowMs + ttlMs,
      };
      this.sessions.set(tokenHash, refreshed);
      return { token, session: refreshed, refreshed: true };
    }

    const session: SessionRecord = {
      id: randomBytes(16).toString("hex"),
      tokenHash,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
    };
    this.sessions.set(tokenHash, session);
    return { token, session, refreshed: false };
  }

  resolve(token: string, nowMs: number): SessionResolveResult {
    if (token.length === 0) return { status: "missing" };
    const tokenHash = hashSessionToken(token);
    const session = this.sessions.get(tokenHash);
    if (session === undefined) return { status: "missing" };
    if (nowMs >= session.expiresAtMs) {
      this.sessions.delete(tokenHash);
      return { status: "expired" };
    }
    return { status: "ok", session };
  }

  /** Remove sessions strictly past expiry; returns the number removed. */
  cleanup(nowMs: number): number {
    let removed = 0;
    for (const [tokenHash, session] of this.sessions) {
      if (session.expiresAtMs < nowMs) {
        this.sessions.delete(tokenHash);
        removed += 1;
      }
    }
    return removed;
  }

  get size(): number {
    return this.sessions.size;
  }

  /** Non-secret metadata snapshot for diagnostics/tests (contains hashes, never tokens). */
  snapshot(): ReadonlyArray<SessionRecord> {
    return [...this.sessions.values()].map((session) => ({ ...session }));
  }
}
