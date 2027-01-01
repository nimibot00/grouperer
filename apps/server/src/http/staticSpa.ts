import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import { errorPayload } from "@grouperer/protocol";
import type { FastifyInstance } from "fastify";

/**
 * Serve built web assets and SPA fallback when a web dist directory exists (F-040).
 * API/socket paths are never rewritten to index.html.
 */
export function registerStaticSpa(app: FastifyInstance, staticDir: string | null): boolean {
  const enabled =
    staticDir !== null && existsSync(staticDir) && existsSync(join(staticDir, "index.html"));
  if (enabled && staticDir !== null) {
    app.register(fastifyStatic, {
      root: staticDir,
      prefix: "/",
      cacheControl: false,
      setHeaders(reply, filePath) {
        const normalized = filePath.replaceAll("\\", "/");
        if (normalized.includes("/assets/")) {
          reply.header("Cache-Control", "public, max-age=31536000, immutable");
        } else {
          reply.header("Cache-Control", "no-cache");
        }
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    const isApi =
      path.startsWith("/api/") || path.startsWith("/healthz") || path.startsWith("/socket.io/");
    if (
      enabled &&
      !isApi &&
      (request.method === "GET" || request.method === "HEAD") &&
      (request.headers.accept ?? "").includes("text/html")
    ) {
      reply.header("Cache-Control", "no-cache");
      return reply.type("text/html; charset=utf-8").sendFile("index.html");
    }
    if (isApi) {
      return reply
        .code(404)
        .send({ ok: false, error: errorPayload("NOTHING_TO_DO", "Not found.") });
    }
    return reply.code(404).send({ ok: false, error: errorPayload("NOTHING_TO_DO", "Not found.") });
  });

  return enabled;
}
