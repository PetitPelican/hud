// Les routes du CTO, et la pose du harnais chez lui.
import type { FastifyInstance } from "fastify";
import { CreateCto, type NormalizedEvent } from "../../../packages/protocol/src/index.ts";
import { lireGuide, lireReponse, type Guide } from "./aide-lecture.ts";
import { findProfilsDir, readProfileSheets } from "./harnais.ts";
import { chercherPoste, type Sondes } from "./prerequis.ts";
import type { SessionManager } from "./sessions.ts";

export function monterCto(app: FastifyInstance, manager: SessionManager, roots: string[], sondes?: Sondes): void {
  let guide: Guide | null = null;
  // Il vient peut-être d'installer Python ou Git : leur chemin est repris à la fin de son tour, sans relancer HUD.
  // Rien ne se pose ici : la pose part d'un clic. Les deux trouvés, on ne relit plus.
  let complet = false;
  const relire = (e: NormalizedEvent) => {
    if (complet || e.type !== "turn_complete" || !manager.get(e.sessionId)?.cto) return;
    void chercherPoste(sondes)
      .then(({ prerequis, python }) => (complet = python !== null && prerequis.git === "ok"))
      .catch((erreur: Error) => console.warn("Python et Git non relus :", erreur.message));
  };
  manager.on("event", relire);
  app.addHook("onClose", async () => void manager.off("event", relire));

  app.get("/api/cto", async () => manager.etatCto());

  // Sur la demande de l'écran seulement : rien ne le crée au démarrage.
  app.post("/api/cto", async (req, reply) => {
    const parsed = CreateCto.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "demande mal formée" });
    try {
      const cree = await manager.creerCto(parsed.data.provider);
      // Un seul clic en tout : le paquet déjà installé, ou en train de l'être, il le reçoit sans autre bouton.
      void manager.poserHarnais(sondes, true).catch((erreur: Error) => console.warn("harnais du CTO non posé :", erreur.message));
      return cree;
    } catch (e) {
      return reply.code(409).send({ error: (e as Error).message });
    }
  });

  // Lancer ou recommencer la pose. Sans corps : rien de ce qui part en ligne de commande ne vient de la demande.
  app.post("/api/cto/harnais", async (_req, reply) => {
    try {
      return await manager.poserHarnais(sondes);
    } catch (e) {
      return reply.code(409).send({ error: (e as Error).message });
    }
  });

  // Une réponse du CTO : son texte sans le bloc `proposition`, et l'agent proposé, lu comme dans l'Aide.
  app.post("/api/cto/reponse", async (req, reply) => {
    const texte = (req.body as { texte?: unknown } | null)?.texte;
    if (typeof texte !== "string" || texte.length > 100_000) return reply.code(400).send({ error: "réponse mal formée" });
    const lu = lireReponse(texte, (guide ??= lireGuide()), readProfileSheets(findProfilsDir(roots)).map((p) => p.id));
    return { texte: lu.texte, proposition: lu.proposition };
  });
}
