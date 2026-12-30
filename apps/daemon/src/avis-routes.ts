// Les avis notés sans tour : noter, annuler, prévenir l'agent.
import type { FastifyInstance, FastifyReply } from "fastify";
import type { SessionManager } from "./sessions.ts";

export function routesAvis(app: FastifyInstance, manager: SessionManager): void {
  const faire = async (reply: FastifyReply, geste: () => unknown) => {
    try {
      await geste();
      return { ok: true };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  };
  const session = (params: unknown) => {
    const id = (params as { id: string }).id;
    if (!manager.get(id)) throw new Error("session inconnue");
    return id;
  };

  app.post("/api/sessions/:id/avis", (req, reply) => {
    const { seq, path } = (req.body ?? {}) as { seq?: unknown; path?: unknown };
    return faire(reply, () => {
      if (typeof seq !== "number" || typeof path !== "string" || !path) throw new Error("avis incomplet");
      manager.avis.noter(session(req.params), seq, path);
    });
  });
  app.delete("/api/sessions/:id/avis/:seq", (req, reply) => faire(reply, () => manager.avis.annuler(session(req.params), Number((req.params as { seq: string }).seq))));
  app.post("/api/sessions/:id/avis/prevenir", (req, reply) => faire(reply, () => manager.prevenirAvis(session(req.params))));
}
