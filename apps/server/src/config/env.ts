import { z } from "zod";
import { normalizeOrigin } from "../security/origin.js";
import { SERVER_LIMITS } from "./limits.js";

export type NodeEnv = "development" | "production" | "test";

export interface AppConfig {
  readonly nodeEnv: NodeEnv;
  readonly port: number;
  /** Exact allowed browser origins, serialized as scheme://host[:port]. */
  readonly appOrigins: readonly string[];
  /** Fastify trustProxy setting (strict: disabled unless explicitly enabled). */
  readonly trustProxy: boolean;
  readonly maxActiveRooms: number;
  readonly logLevel: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  readonly secureCookies: boolean;
  readonly sessionTtlMs: number;
  readonly sessionSweepIntervalMs: number;
  /** Guarded E2E fast-balance profile (true only when NODE_ENV=test and E2E_FAST_BALANCE=1). */
  readonly e2eFastBalance: boolean;
}

const DEFAULT_DEV_ORIGINS = ["http://localhost:5173", "http://localhost:3000"] as const;

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

const RawEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGINS: z.string().optional(),
  TRUST_PROXY: z.string().default("false"),
  MAX_ACTIVE_ROOMS: z.coerce.number().int().min(1).max(10_000).default(100),
  LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
  E2E_FAST_BALANCE: z.string().optional(),
});

function parseOrigins(raw: string | undefined, nodeEnv: NodeEnv): string[] {
  const entries = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    if (nodeEnv === "production") {
      throw new Error("APP_ORIGINS is required in production");
    }
    return [...DEFAULT_DEV_ORIGINS];
  }
  const origins: string[] = [];
  for (const entry of entries) {
    const normalized = normalizeOrigin(entry);
    if (normalized === null) {
      throw new Error(`Invalid origin in APP_ORIGINS: ${entry}`);
    }
    if (!origins.includes(normalized)) origins.push(normalized);
  }
  return origins;
}

function parseTrustProxy(raw: string): boolean {
  const value = raw.trim().toLowerCase();
  if (value === "" || value === "false" || value === "0") return false;
  if (value === "true") return true;
  throw new Error(`Invalid TRUST_PROXY: ${raw}`);
}

/** Validate and normalize server environment variables at boot (PLAN section 4.9). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = RawEnvSchema.safeParse(env);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment: ${detail}`);
  }
  const raw = parsed.data;
  const nodeEnv = raw.NODE_ENV;
  if (nodeEnv === "production" && raw.LOG_LEVEL === "trace") {
    throw new Error("LOG_LEVEL=trace is not allowed in production");
  }
  const appOrigins = parseOrigins(raw.APP_ORIGINS, nodeEnv);
  const trustProxy = parseTrustProxy(raw.TRUST_PROXY);
  return {
    nodeEnv,
    port: raw.PORT,
    appOrigins,
    trustProxy,
    maxActiveRooms: raw.MAX_ACTIVE_ROOMS,
    logLevel: raw.LOG_LEVEL,
    secureCookies: nodeEnv === "production",
    sessionTtlMs: SERVER_LIMITS.sessionTtlMs,
    sessionSweepIntervalMs: SERVER_LIMITS.sessionSweepIntervalMs,
    e2eFastBalance: nodeEnv === "test" && raw.E2E_FAST_BALANCE === "1",
  };
}
