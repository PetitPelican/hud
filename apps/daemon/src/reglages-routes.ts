// Les routes des réglages par défaut (contrat : `packages/protocol/src/reglages.ts`).
import type { FastifyInstance, FastifyReply } from "fastify";
import type { z } from "zod";
import type { Project } from "../../../packages/protocol/src/index.ts";
import { LotReglages, ReglagesPatch, RepriseDeparts } from "../../../packages/protocol/src/reglages.ts";
import type { Ailleurs, EnRetard } from "./reglages-conversations.ts";
import { appliquerLot, changerReglages, etatReglages, faireSuivre, refuserAutorisation, ReglageInconnu, reprendreDeparts } from "./reglages-etat.ts";
import type { Store } from "./store.ts";

export function monterReglages(app: FastifyInstance, store: Store, projets: () => Project[], ailleurs: Ailleurs, enRetard: EnRetard, contournement: { permis: () => boolean; refus: string }): void {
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
  // Une adresse à elle : un HUD d'avant, qui lit l'autre forme, dit qu'il ne sait pas au lieu de mal l'afficher.
  app.get("/api/reglages/moteurs", async () => etatReglages(store, projets(), ailleurs, enRetard));
  app.post("/api/reglages/suivre", async () => faireSuivre(store, projets(), ailleurs, enRetard));
  app.put("/api/reglages/moteurs", async (req, reply) =>
    servir(reply, ReglagesPatch, req.body, (p) => {
      refuserAutorisation(store, p, contournement.permis, contournement.refus);
      return changerReglages(store, projets(), p, ailleurs, enRetard);
    }),
  );
  app.post("/api/reglages/lot", async (req, reply) => servir(reply, LotReglages, req.body, (l) => appliquerLot(store, projets(), l, ailleurs, enRetard)));
  app.post("/api/reglages/reprise", async (req, reply) => servir(reply, RepriseDeparts, req.body, (d) => reprendreDeparts(store, projets(), d)));
}
