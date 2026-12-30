// Les routes des réglages par défaut (contrat : `packages/protocol/src/reglages.ts`).
import type { FastifyInstance, FastifyReply } from "fastify";
import type { z } from "zod";
import type { Project } from "../../../packages/protocol/src/index.ts";
import { LotReglages, ReglagesPatch, RepriseDeparts } from "../../../packages/protocol/src/reglages.ts";
import type { Ailleurs } from "./reglages-conversations.ts";
import { appliquerLot, changerReglages, etatReglages, faireSuivre, ReglageInconnu, reprendreDeparts } from "./reglages-etat.ts";
import type { Store } from "./store.ts";

export function monterReglages(app: FastifyInstance, store: Store, projets: () => Project[], ailleurs: Ailleurs): void {
  const servir = <T>(reply: FastifyReply, forme: z.ZodType<T>, corps: unknown, faire: (v: T) => unknown) => {
    const lu = forme.safeParse(corps);
    if (!lu.success) return reply.code(400).send({ error: `réglage invalide : ${lu.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ")}` });
    try {
      return faire(lu.data);
    } catch (e) {
      if (!(e instanceof ReglageInconnu)) throw e;
      return reply.code(400).send({ error: e.message });
    }
  };
  app.get("/api/reglages", async () => etatReglages(store, projets(), ailleurs));
  app.post("/api/reglages/suivre", async () => faireSuivre(store, projets(), ailleurs));
  app.put("/api/reglages", async (req, reply) => servir(reply, ReglagesPatch, req.body, (p) => changerReglages(store, projets(), p, ailleurs)));
  app.post("/api/reglages/lot", async (req, reply) => servir(reply, LotReglages, req.body, (l) => appliquerLot(store, projets(), l, ailleurs)));
  app.post("/api/reglages/reprise", async (req, reply) => servir(reply, RepriseDeparts, req.body, (d) => reprendreDeparts(store, projets(), d)));
}
