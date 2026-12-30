#!/usr/bin/env node
// Starts the built server with the guarded E2E fast-balance profile (test mode only).
process.env.NODE_ENV = "test";
process.env.E2E_FAST_BALANCE = "1";
process.env.PORT = process.env.PORT ?? "4173";
process.env.APP_ORIGINS = process.env.APP_ORIGINS ?? "http://127.0.0.1:4173,http://localhost:4173";
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? "warn";

await import("../apps/server/dist/main.js");
