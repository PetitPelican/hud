// Les gestes git de l'humain. Ces routes ne sont pas sous « /api/relay/ » : le jeton d'un agent n'y entre pas.
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Ailleurs } from "./ailleurs.ts";
import { commitDe, detailCommit, marquerAgent, pousser, recuperer, Refus, verifierServeur, type Montre } from "./depot.ts";
import { mergeRequestUrl } from "./worktree.ts";
import type { SessionManager } from "./sessions.ts";
import type { DepotEcran } from "../../../packages/protocol/src/depot.ts";

/** Entre deux lectures spontanées du serveur d'un même dépôt. */
const CALME = 2 * 60_000;

export function routesDepot(app: FastifyInstance, manager: SessionManager, lectures: Ailleurs): void {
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
  app.get<{ Params: { id: string }; Querystring: { court?: string } }>("/api/sessions/:id/depot", async (req, reply) => {
    const s = manager.get(req.params.id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    try {
      const court = req.query.court === "1";
      const lu = await lectures.lire("depot", s.kind === "chat" ? "" : s.cwd, tour, court);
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

  app.get<{ Params: { id: string; sha: string } }>("/api/sessions/:id/depot/commit/:sha", async (req, reply) => {
    const s = session(req.params.id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    try {
      return await detailCommit(s.cwd, req.params.sha);
    } catch (e) {
      return refuser(reply, e);
    }
  });

  // L'onglet s'ouvre : savoir si le serveur a avancé. Les fichiers ne bougent pas.
  geste("verifier", async (cwd) => {
    const deja = lues.get(cwd);
    if (deja && Date.now() - deja.quand < CALME) return { echec: deja.echec };
    const echec = await verifierServeur(cwd);
    lues.set(cwd, { quand: Date.now(), echec });
    return { echec };
  });

  geste("commit", (cwd, b) => {
    const fichiers = Array.isArray(b.fichiers) && b.fichiers.length <= 20000 && b.fichiers.every((f) => typeof f === "string") ? (b.fichiers as string[]) : null;
    if (!fichiers) throw new Refus("liste de fichiers illisible");
    return commitDe(cwd, typeof b.message === "string" ? b.message.slice(0, 5000) : "", fichiers);
  });

  geste("pousser", async (cwd, b) => {
    const mot = (v: unknown): string => {
      if (typeof v !== "string") throw new Refus("ce qui devait partir n'est pas précisé");
      return v;
    };
    const vu: Montre = { distant: mot(b.distant), adresse: mot(b.adresse), branche: mot(b.branche), head: mot(b.head), base: b.base === null ? null : mot(b.base) };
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

  geste("recuperer", async (cwd, _b, id) => {
    // Récupérer change les fichiers du dossier : aucun agent au travail dans ce même dépôt.
    const d = await lectures.lire("racine", cwd);
    for (const autre of auTravail()) {
      const o = manager.get(autre);
      if (autre !== id && o && d && (await lectures.lire("racine", o.cwd)) === d) throw new Refus(`« ${o.title} » travaille dans ce dépôt : récupérer changerait ses fichiers, attends la fin de son tour`);
    }
    const r = await recuperer(cwd);
    lues.delete(cwd);
    return r;
  });
}
