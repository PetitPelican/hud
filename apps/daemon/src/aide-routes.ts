// La route de l'aide, et ce que le service sait de la machine pour le bloc ÉTAT : ni secret, ni chemin, ni
// contenu de conversation. Le nom d'un agent est celui de son dossier, jamais le titre d'une conversation.
import { basename, dirname, join } from "node:path";
import type { FastifyInstance } from "fastify";
import { Aide, type AideOptions } from "./aide.ts";
import type { Sondes } from "./prerequis.ts";
import { lireGuide, type EtatAide, type Guide } from "./aide-lecture.ts";
import type { ProviderCommand } from "./config.ts";
import { findHarnaisRoot, findProfilsDir, inspectAgentHarnais, readHarnaisVersion, readProfileSheets } from "./harnais.ts";
import type { AideEchange, Prerequis } from "../../../packages/protocol/src/aide.ts";
import type { AccountState, SessionSummary } from "../../../packages/protocol/src/index.ts";

const SYSTEMES: Partial<Record<NodeJS.Platform, string>> = { win32: "Windows", darwin: "macOS", linux: "Linux" };
const ETATS: Partial<Record<SessionSummary["status"], string>> = { running: "travaille", waiting_permission: "t'attend", error: "en erreur" };

/** Un agent par dossier : ses sessions non archivées, hors conversations. */
export function agentsDe(sessions: SessionSummary[]): { cwd: string; nom: string; equipe: boolean; etat: string }[] {
  const vus = new Map<string, { cwd: string; nom: string; equipe: boolean; etat: string }>();
  for (const s of sessions) {
    if (s.archived || s.kind === "chat") continue;
    const cwd = s.worktree?.origin ?? s.cwd;
    const equipe = basename(dirname(cwd)) === "agents";
    const etat = ETATS[s.status] ?? "au repos";
    const a = vus.get(cwd);
    if (!a) vus.set(cwd, { cwd, equipe, etat, nom: equipe ? `${basename(dirname(dirname(cwd)))} · ${basename(cwd)}` : basename(cwd) });
    else if (etat !== "au repos") a.etat = etat;
  }
  return [...vus.values()];
}

export type AideRoutes = {
  dataDir: string;
  roots: string[];
  version: string;
  sessions: () => SessionSummary[];
  comptes: () => Promise<AccountState[]>;
  command: () => ProviderCommand;
  /** Pour les essais. */
  options?: Partial<AideOptions>;
  /** Python, Git et le paquet harnais ; et le geste qui obtient ce dernier. */
  poste: { lire: () => Promise<Prerequis>; installer: () => Promise<Prerequis> };
};

export function monterAide(app: FastifyInstance, d: AideRoutes): void {
  let guide: Guide | null = null;
  const etat = async (): Promise<EtatAide> => {
    const racine = findHarnaisRoot(d.roots);
    const comptes = await d.comptes();
    return {
      version: d.version,
      harnais: racine ? readHarnaisVersion(racine) : null,
      systeme: SYSTEMES[process.platform] ?? process.platform,
      comptes: (["claude", "antigravity", "opencode"] as const).map((p) => {
        const c = comptes.find((x) => x.provider === p);
        return { nom: { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" }[p], etat: !c ? "état inconnu" : !c.installed ? "pas installé" : c.connected === true ? "connecté" : c.connected === false ? "non connecté" : "état inconnu" };
      }),
      agents: agentsDe(d.sessions()).map((a, i) => ({ nom: a.nom, equipe: a.equipe, etat: a.etat, profil: i < 20 ? inspectAgentHarnais(a.cwd, a.nom, null).profileName : null })),
      profils: readProfileSheets(findProfilsDir(d.roots)).map((p) => p.id),
    };
  };
  const aide = new Aide({ command: d.command, dir: join(d.dataDir, "aide"), guide: () => (guide ??= lireGuide()), etat, ...d.options });
  app.addHook("onClose", () => aide.close());

  app.get("/api/prerequis", () => d.poste.lire());

  // Le paquet harnais, sur un clic. Sans corps : rien de ce qui part en ligne de commande ne vient de la demande.
  app.post("/api/prerequis/harnais", async (_req, reply) => {
    try {
      return await d.poste.installer();
    } catch (e) {
      return reply.code(409).send({ error: (e as Error).message });
    }
  });

  app.post("/api/aide/question", async (req, reply) => {
    const b = (req.body ?? {}) as { conversation?: unknown; question?: unknown; historique?: unknown; ecran?: unknown; demande?: unknown };
    const question = typeof b.question === "string" ? b.question.trim() : "";
    if (typeof b.conversation !== "string" || !/^[\w-]{8,64}$/.test(b.conversation) || !question || question.length > 8000) return reply.code(400).send({ error: "question mal formée" });
    const historique = (Array.isArray(b.historique) ? b.historique : [])
      .filter((h): h is AideEchange => (h?.de === "moi" || h?.de === "aide") && typeof h.texte === "string")
      .slice(-20)
      .map((h) => ({ de: h.de, texte: h.texte.slice(0, 4000) }));
    const texte = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : undefined);
    return aide.demander(b.conversation, question, historique, { ecran: texte(b.ecran, 40), demande: texte(b.demande, 4000) });
  });
}
