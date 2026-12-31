// Les gestes git de l'humain. Ces routes ne sont pas sous « /api/relay/ » : le jeton d'un agent n'y entre pas.
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Ailleurs } from "./ailleurs.ts";
import type { Corbeille } from "./corbeille.ts";
import { abandonner, ajouterServeur, basculer, comparer, creerBranche, creerEtiquette, defaireCommit, diffFichier, envoyerEtiquette, fusionner, ignorer, jeterChangements, mettreDeCote, oublierCote, renommerBranche, reprendreCommit, reprendreCote, retirerEtiquette, retirerServeur, supprimerBranche, voirCote } from "./depot-options.ts";
import { commitDe, detailCommit, HISTORIQUE, HISTORIQUE_MAX, marquerAgent, pousser, recuperer, Refus, verifierServeur, type Montre } from "./depot.ts";
import { mergeRequestUrl } from "./worktree.ts";
import type { SessionManager } from "./sessions.ts";
import type { DepotEcran } from "../../../packages/protocol/src/depot.ts";

/** Entre deux lectures spontanées du serveur d'un même dépôt. */
const CALME = 2 * 60_000;

export function routesDepot(app: FastifyInstance, manager: SessionManager, lectures: Ailleurs, corbeille: Corbeille): void {
  // Après un geste, la lecture ne doit pas reprendre celle qui était déjà en route.
  let tour = 0;
  const lues = new Map<string, { quand: number; echec: string | null }>();

  const session = (id: string) => {
    const s = manager.get(id);
    return s && s.kind !== "chat" ? s : null;
  };
  const auTravail = () => manager.nonAuRepos().map((a) => a.id);
  const refuser = (reply: FastifyReply, e: unknown) => {
    if (!(e instanceof Refus)) throw e;
    return reply.code(e.perime ? 409 : 400).send({ error: e.message });
  };

  /** Un geste de l'humain : jamais pendant le tour de l'agent. */
  const geste = (chemin: string, faire: (cwd: string, corps: Record<string, unknown>, id: string) => Promise<unknown>) =>
    app.post<{ Params: { id: string } }>(`/api/sessions/:id/depot/${chemin}`, async (req, reply) => {
      const s = session(req.params.id);
      if (!s) return reply.code(404).send({ error: "session inconnue" });
      if (auTravail().includes(s.id)) return reply.code(409).send({ error: "l'agent travaille encore : attends la fin du tour" });
      try {
        return await faire(s.cwd, (req.body ?? {}) as Record<string, unknown>, s.id);
      } catch (e) {
        return refuser(reply, e);
      } finally {
        tour++;
      }
    });

  // `?court=1`, après un commit : de quoi rendre « Pousser » sans attendre les fichiers ni l'historique.
  app.get<{ Params: { id: string }; Querystring: { court?: string; vue?: string; combien?: string } }>("/api/sessions/:id/depot", async (req, reply) => {
    const s = manager.get(req.params.id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    try {
      const court = req.query.court === "1";
      const lu = await lectures.lire("depot", s.kind === "chat" ? "" : s.cwd, tour, court, { vue: req.query.vue === "branche" ? "branche" : "toutes", combien: Math.min(HISTORIQUE_MAX, Math.max(1, Math.trunc(Number(req.query.combien)) || HISTORIQUE)) });
      const depot = await marquerAgent(lu, s.cwd, manager.writtenFiles(s.id));
      const standing = depot.repo && !court ? await manager.standing(s.id) : null;
      let copie: DepotEcran["copie"] = null;
      if (standing && s.worktree) {
        const envoyee = depot.envoi?.base && !depot.envoi.total && standing.ahead !== 0;
        copie = { ...standing, base: s.worktree.base, fusion: envoyee && depot.distant ? mergeRequestUrl(depot.distant.adresse, s.worktree.base, s.worktree.branch) : null };
      }
      return { ...depot, travail: auTravail().includes(s.id), verification: lues.get(s.cwd)?.echec ?? null, copie } satisfies DepotEcran;
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  /** Ce que change un commit, un travail mis de côté ou un fichier : lu à la demande, au dépliage. */
  const voir = (chemin: string, lire: (cwd: string, q: Record<string, string>) => Promise<unknown>) =>
    app.get<{ Params: { id: string; sha?: string }; Querystring: Record<string, string> }>(`/api/sessions/:id/depot/${chemin}`, async (req, reply) => {
      const s = session(req.params.id);
      if (!s) return reply.code(404).send({ error: "session inconnue" });
      try {
        return await lire(s.cwd, { ...req.query, sha: req.params.sha ?? "" });
      } catch (e) {
        return refuser(reply, e);
      }
    });
  voir("commit/:sha", (cwd, q) => (q.avec ? comparer(cwd, q.sha!, q.avec) : detailCommit(cwd, q.sha!)));
  voir("cote/:sha", (cwd, q) => voirCote(cwd, q.sha!));
  voir("fichier", (cwd, q) => diffFichier(cwd, q.path ?? ""));

  // L'onglet s'ouvre : savoir si le serveur a avancé. Les fichiers ne bougent pas. `demande` : l'humain a cliqué.
  geste("verifier", async (cwd, b) => {
    const deja = lues.get(cwd);
    if (b.demande !== true && deja && Date.now() - deja.quand < CALME) return { echec: deja.echec };
    const echec = await verifierServeur(cwd);
    lues.set(cwd, { quand: Date.now(), echec });
    return { echec };
  });

  const chemins = (v: unknown): string[] => {
    if (!Array.isArray(v) || v.length > 20000 || !v.every((f) => typeof f === "string")) throw new Refus("liste de fichiers illisible");
    return v as string[];
  };
  const mot = (v: unknown, quoi = "ce geste n'est pas assez précis"): string => {
    if (typeof v !== "string" || !v) throw new Refus(quoi);
    return v.slice(0, 5000);
  };
  const texte = (v: unknown): string => (typeof v === "string" ? v.slice(0, 5000) : "");

  geste("commit", (cwd, b) => commitDe(cwd, texte(b.message), chemins(b.fichiers), b.amende === undefined ? undefined : mot(b.amende)));

  geste("pousser", async (cwd, b) => {
    const dit = (v: unknown) => mot(v, "ce qui devait partir n'est pas précisé");
    const vu: Montre = { distant: dit(b.distant), adresse: dit(b.adresse), branche: dit(b.branche), head: dit(b.head), base: b.base === null ? null : dit(b.base) };
    try {
      const r = await pousser(cwd, vu);
      lues.delete(cwd);
      return r;
    } catch (e) {
      // Refusé par le serveur : relire ses références, pour montrer ce qu'il a de plus.
      if (e instanceof Refus && !e.perime) lues.set(cwd, { quand: Date.now(), echec: await verifierServeur(cwd) });
      throw e;
    }
  });

  /** Un geste qui change les fichiers du dossier, ou la branche : aucun agent au travail dans ce même dépôt. */
  const seul = async (cwd: string, id: string, quoi: string) => {
    const d = await lectures.lire("racine", cwd);
    for (const autre of auTravail()) {
      const o = manager.get(autre);
      if (autre !== id && o && d && (await lectures.lire("racine", o.cwd)) === d) throw new Refus(`« ${o.title} » travaille dans ce dépôt : ${quoi}, attends la fin de son tour`);
    }
  };
  const FICHIERS = "ce geste changerait ses fichiers";
  /** La branche d'une copie isolée est celle que HUD a créée pour elle : elle n'en change pas. */
  const pasCopie = (id: string) => {
    if (manager.get(id)?.worktree) throw new Refus("cette session a sa copie isolée, attachée à sa branche : change de branche depuis une session ordinaire");
  };

  geste("recuperer", async (cwd, _b, id) => {
    await seul(cwd, id, "récupérer changerait ses fichiers");
    const r = await recuperer(cwd);
    lues.delete(cwd);
    return r;
  });

  const aSeul = (chemin: string, faire: (cwd: string, b: Record<string, unknown>, id: string) => Promise<unknown>) =>
    geste(chemin, async (cwd, b, id) => {
      await seul(cwd, id, FICHIERS);
      return faire(cwd, b, id);
    });
  aSeul("defaire", (cwd, b) => defaireCommit(cwd, mot(b.head)));
  aSeul("jeter", (cwd, b) => jeterChangements(cwd, chemins(b.fichiers), corbeille));
  geste("ignorer", (cwd, b) => ignorer(cwd, mot(b.path)));
  aSeul("fusionner", (cwd, b) => fusionner(cwd, mot(b.nom), b.distante === true));
  aSeul("reprendre", (cwd, b) => reprendreCommit(cwd, mot(b.sha), b.inverse === true));
  aSeul("abandonner", (cwd) => abandonner(cwd));
  aSeul("basculer", (cwd, b, id) => (pasCopie(id), basculer(cwd, mot(b.nom), b.distante === true)));
  aSeul("branche", (cwd, b, id) => (b.aller === true && pasCopie(id), creerBranche(cwd, texte(b.nom), b.depuis ? mot(b.depuis) : null, b.aller === true)));
  aSeul("renommer", (cwd, b, id) => (pasCopie(id), renommerBranche(cwd, mot(b.ancien), texte(b.nom))));
  geste("supprimer", (cwd, b) => supprimerBranche(cwd, mot(b.nom)));
  aSeul("cote", (cwd, b) => mettreDeCote(cwd, chemins(b.fichiers), texte(b.texte)));
  aSeul("cote/reprendre", (cwd, b) => reprendreCote(cwd, mot(b.sha), b.garder === true));
  geste("cote/oublier", (cwd, b) => oublierCote(cwd, mot(b.sha)));
  geste("etiquette", (cwd, b) => creerEtiquette(cwd, texte(b.nom), mot(b.sha)));
  geste("etiquette/retirer", (cwd, b) => retirerEtiquette(cwd, mot(b.nom)));
  geste("etiquette/envoyer", (cwd, b) => envoyerEtiquette(cwd, mot(b.nom)));
  geste("serveur", (cwd, b) => ajouterServeur(cwd, texte(b.nom), texte(b.adresse)));
  geste("serveur/retirer", (cwd, b) => retirerServeur(cwd, mot(b.nom)));
}
