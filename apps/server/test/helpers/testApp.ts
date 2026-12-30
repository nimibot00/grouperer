import { FakeClock } from "@grouperer/game";
import {
  type AppConfig,
  type AppHandle,
  createApp,
  loadConfig,
  type ServerClock,
} from "../../src/index.js";

export interface TestClock {
  readonly fake: FakeClock;
  readonly clock: ServerClock;
}

/** Adapt the game testkit FakeClock to the server clock interface. */
export function createTestClock(startMs = 1_700_000_000_000): TestClock {
  const fake = new FakeClock(startMs);
  const clock: ServerClock = {
    now: () => fake.now(),
    setTimeout: (callback, ms) => fake.setTimeout(callback, ms),
    clearTimeout: (handle) => fake.clearTimeout(handle as number),
    setInterval: (callback, ms) => fake.setInterval(callback, ms),
    clearInterval: (handle) => fake.clearInterval(handle as number),
  };
  return { fake, clock };
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const base = loadConfig({ NODE_ENV: "test", APP_ORIGINS: "http://test.local" });
  const nodeEnv = overrides.nodeEnv ?? base.nodeEnv;
  return {
    nodeEnv,
    port: overrides.port ?? base.port,
    appOrigins: overrides.appOrigins ?? base.appOrigins,
    trustProxy: overrides.trustProxy ?? base.trustProxy,
    maxActiveRooms: overrides.maxActiveRooms ?? base.maxActiveRooms,
    logLevel: overrides.logLevel ?? "silent",
    secureCookies: overrides.secureCookies ?? nodeEnv === "production",
    sessionTtlMs: overrides.sessionTtlMs ?? base.sessionTtlMs,
    sessionSweepIntervalMs: overrides.sessionSweepIntervalMs ?? 0,
    e2eFastBalance: overrides.e2eFastBalance ?? base.e2eFastBalance,
  };
}

export interface RunningApp {
  readonly handle: AppHandle;
  readonly url: string;
}

export async function startTestApp(
  config: AppConfig = testConfig(),
  clock?: ServerClock,
): Promise<RunningApp> {
  const handle = createApp({
    config,
    ...(clock === undefined ? {} : { clock }),
    logger: false,
  });
  await handle.app.listen({ port: 0, host: "127.0.0.1" });
  const address = handle.app.server.address();
  if (address === null || typeof address === "string") {
    await handle.close();
    throw new Error("Test server did not bind a TCP port");
  }
  return { handle, url: `http://127.0.0.1:${address.port}` };
}
