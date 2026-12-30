import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";

/** Production/local server entry point with graceful SIGINT/SIGTERM shutdown (F-040). */
const config = loadConfig();
const handle = createApp({ config });

try {
  await handle.app.listen({ port: config.port, host: "0.0.0.0" });
} catch (error) {
  handle.app.log.error({ event: "listen_failed", error: String(error) }, "server failed to start");
  process.exitCode = 1;
  throw error;
}

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  handle.app.log.info({ event: "shutdown", signal }, "shutting down");
  try {
    await handle.close();
    process.exitCode = 0;
  } catch (error) {
    handle.app.log.error({ event: "shutdown_failed", error: String(error) }, "shutdown failed");
    process.exitCode = 1;
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});
process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});
