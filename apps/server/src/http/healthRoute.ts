import type { FastifyInstance } from "fastify";

/** Minimal unauthenticated health probe (C7 §1): status only, no details. */
export function registerHealthRoute(app: FastifyInstance): void {
  app.get("/healthz", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return reply.code(200).send({ ok: true });
  });
}
