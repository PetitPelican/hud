// Les gestes de l'humain sur les dossiers des agents. Aucune de ces routes n'est sous le relais des agents : leur
// jeton n'y ouvre rien, et aucun outil ne les appelle. La suppression est sous « corbeille », une famille que le
// relais vers un autre poste ne fait pas passer : elle se fait depuis les écrans de ce poste seulement.
import type { FastifyInstance } from "fastify";
import { basename, resolve } from "node:path";
import { GesteDossierRequest, type LectureSuppression, SupprimerDossierRequest } from "../../../packages/protocol/src/index.ts";
import type { Corbeille } from "./corbeille.ts";
import { cheminReel } from "./dossier.ts";
import { CLE_DOSSIERS, faireGeste, GesteRefuse, lireGarde, oublierDossier } from "./dossiers.ts";
import { listProjects } from "./git.ts";
import { type Contexte, dansLaSauvegarde, historique, mesurer, rattachesGardes, refusDePlace } from "./suppression.ts";
import type { SessionManager } from "./sessions.ts";

type Outils = {
  roots: string[];
  donnees: string;
  maison: string;
  manager: SessionManager;
  corbeille: Corbeille;
  /** Ferme ce que les écrans tiennent ouvert sur ces conversations (terminaux, aperçus). */
  lacher: (ids: string[]) => Promise<void>;
  /** La liste des conversations a changé. */
  dire: () => void;
};

/** La racine du programme qui tourne : le dépôt, ou le dossier de l'app installée. */
const PROGRAMME = resolve(import.meta.dirname, "..", "..", "..");

export function monterDossiers(app: FastifyInstance, o: Outils): void {
  const garde = () => lireGarde(o.manager.lireReglage(CLE_DOSSIERS));
  const contexte = (): Contexte => ({ roots: o.roots, projets: listProjects(o.roots), maison: o.maison, donnees: o.donnees, programme: PROGRAMME, garde: garde() });

  app.post("/api/harnais/dossiers", async (req, reply) => {
    const lu = GesteDossierRequest.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: "geste inconnu" });
    try {
      o.manager.garderReglage(CLE_DOSSIERS, faireGeste(garde(), lu.data, listProjects(o.roots), o.roots));
    } catch (e) {
      if (!(e instanceof GesteRefuse)) throw e;
      return reply.code(400).send({ error: e.message });
    }
    return { ok: true };
  });

  /** Tout ce qui se vérifie sur le dossier, à la lecture comme au moment du geste. */
  const examiner = async (cwd: string, c: Contexte): Promise<{ chemin: string; refus: string | null; fichiers: number; octets: number }> => {
    const place = refusDePlace(cwd, c);
    if (place) return { chemin: resolve(cwd), refus: place, fichiers: 0, octets: 0 };
    const chemin = cheminReel(cwd);
    const m = await mesurer(chemin);
    return { chemin, ...m, refus: m.refus ?? (await o.corbeille.possible(chemin, m.octets)) };
  };

  app.get<{ Querystring: { cwd?: string } }>("/api/corbeille/dossier", async (req, reply): Promise<LectureSuppression | void> => {
    const cwd = req.query.cwd?.trim();
    if (!cwd) return reply.code(400).send({ error: "dossier manquant" });
    const c = contexte();
    const vu = await examiner(cwd, c);
    const git = vu.refus ? null : await historique(vu.chemin);
    return {
      chemin: vu.chemin,
      nom: basename(vu.chemin),
      refus: o.manager.dossierOccupe(vu.chemin) ?? vu.refus,
      fichiers: vu.fichiers,
      octets: vu.octets,
      git,
      sauvegarde: dansLaSauvegarde(vu.chemin, o.roots, o.donnees),
      rattaches: rattachesGardes(vu.chemin, c),
    };
  });

  app.post("/api/corbeille/dossier", async (req, reply) => {
    const lu = SupprimerDossierRequest.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: "demande de suppression invalide" });
    // L'occupation d'abord : elle se dit avant de parcourir des milliers de fichiers.
    const occupe = o.manager.dossierOccupe(lu.data.cwd);
    if (occupe) return reply.code(409).send({ error: occupe });
    const vu = await examiner(lu.data.cwd, contexte());
    if (vu.refus) return reply.code(409).send({ error: vu.refus });
    if (lu.data.nom !== basename(vu.chemin)) return reply.code(400).send({ error: "Le nom écrit n'est pas celui du dossier : rien n'est supprimé." });
    try {
      await o.manager.retirerDossier(vu.chemin, async (ids) => {
        await o.lacher(ids);
        // Revu au moment même du geste : entre-temps, le dossier a pu changer.
        const place = refusDePlace(vu.chemin, contexte());
        if (place) throw new GesteRefuse(place);
        await o.corbeille.jeter(vu.chemin, vu.octets);
      });
    } catch (e) {
      return reply.code(409).send({ error: (e as Error).message });
    }
    o.manager.garderReglage(CLE_DOSSIERS, oublierDossier(garde(), vu.chemin));
    o.dire();
    return { ok: true };
  });
}
