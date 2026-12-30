// Les routes de l'interrupteur. Elles sont celles de ce poste : le relais vers un autre ne les porte pas.
import type { FastifyInstance } from "fastify";
import type { ReseauPrive } from "./reseau-prive.ts";

export function monterReseauPrive(app: FastifyInstance, reseau: ReseauPrive): void {
  app.get("/api/reseau-prive", async () => reseau.etat());
  app.post("/api/reseau-prive", async (req, reply) => {
    const { allume } = (req.body ?? {}) as { allume?: unknown };
    if (typeof allume !== "boolean") return reply.code(400).send({ error: "allume (booléen) attendu" });
    if (!allume) return reseau.eteindre();
    try {
      return reseau.allumer();
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.addHook("onClose", async () => void (await reseau.eteindre()));
}
