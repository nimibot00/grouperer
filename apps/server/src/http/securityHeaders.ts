import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../config/env.js";

export function buildContentSecurityPolicy(appOrigins: readonly string[]): string {
  const connectSources = new Set<string>(["'self'"]);
  for (const origin of appOrigins) {
    if (origin.startsWith("https://")) connectSources.add(`wss://${origin.slice(8)}`);
    else if (origin.startsWith("http://")) connectSources.add(`ws://${origin.slice(7)}`);
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${[...connectSources].join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Apply baseline security headers to every HTTP response (PLAN §4.9, SEC-CSWSH-01). */
export function registerSecurityHeaders(app: FastifyInstance, config: AppConfig): void {
  const csp = buildContentSecurityPolicy(config.appOrigins);
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.removeHeader("x-powered-by");
    reply.header("Content-Security-Policy", csp);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    );
    reply.header("X-Frame-Options", "DENY");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Cross-Origin-Resource-Policy", "same-origin");
    if (config.nodeEnv !== "development") {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return payload;
  });
}
