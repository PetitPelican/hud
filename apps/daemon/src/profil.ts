// Changer le profil d'un agent (`harnais profil`, paquet 1.4.0) : aperçu, puis, sur le clic de l'humain, agent
// arrêté, fiche posée, modèle, effort et plafond réglés à part, redémarrage et état relu.
// Le dossier vient de l'agent que HUD connaît, la fiche de la liste qu'il montre, l'appel est une liste d'arguments.
import { resolve } from "node:path";
import type { FastifyInstance } from "fastify";
import { DemandeProfil, SortieProfil, type ApercuProfil, type CaseFiche, type EtatProfil, type ResultatProfil } from "../../../packages/protocol/src/profil.ts";
import type { CreateAgentRequest, CreateAgentResult } from "../../../packages/protocol/src/index.ts";
import { listProjects } from "./git.ts";
import { computeDeniedTools, findHarnaisRoot, findProfilsDir, HARNAIS_TOOL_TYPES, readProfileSheets, runHarnais, stripAnsi } from "./harnais.ts";
import { ecrireReglages, lireReglages } from "./atomique.ts";
import { casesEcrasees, poserFiche, remettreFiche } from "./profil-reglages.ts";
import { agentKey } from "./profiles.ts";
import { AuTravail, type SessionManager } from "./sessions.ts";

const DELAI_MS = 60_000;

type Lecture = { rapport: SortieProfil | null; absent: boolean; erreur: string | null; detail: string | null };

/** La réponse du paquet, refus compris. `absent` : il n'a pas la commande. */
async function lancer(racine: string, args: string[]): Promise<Lecture> {
  const res = await runHarnais(racine, ["profil", ...args, "--json"], { timeoutMs: DELAI_MS });
  if (res.code === null) return { rapport: null, absent: false, erreur: `Pas de réponse des outils partagés en ${DELAI_MS / 1000} secondes : arrêté.`, detail: null };
  const stderr = stripAnsi(res.stderr);
  if (/sous-commande inconnue/i.test(stderr)) return { rapport: null, absent: true, erreur: null, detail: null };
  let brut: unknown = null;
  try {
    brut = JSON.parse(res.stdout.trim().split(/\r?\n/).pop() ?? "");
  } catch {
    /* dit juste après, avec ce que le paquet a écrit */
  }
  const lu = SortieProfil.safeParse(brut);
  if (lu.success) return { rapport: lu.data, absent: false, erreur: null, detail: null };
  return { rapport: null, absent: false, erreur: "Le profil ne se lit pas. Mets à jour les outils partagés de ce poste.", detail: `Code ${res.code}. ${stderr.slice(-300)}`.trim() };
}

/** Les fiches qu'on peut donner, et leur dossier. Sans dossier de fiches, aucune : les gabarits intégrés ne se posent pas. */
function fiches(roots: string[]): { dossier: string | null; liste: { id: string; nom: string; resume: string }[] } {
  const dossier = findProfilsDir(roots);
  return { dossier, liste: dossier ? readProfileSheets(dossier).filter((p) => p.path?.startsWith("claude-profils/")).map((p) => ({ id: p.id, nom: p.name, resume: p.tagline })) : [] };
}

/** Le dossier de l'agent tel que HUD le connaît ; `null` pour tout autre chemin venu de l'écran. */
function agentConnu(roots: string[], cwd: string): string | null {
  const voulu = agentKey(cwd);
  return listProjects(roots).find((p) => agentKey(p.path) === voulu)?.path ?? null;
}

// Un changement à la fois : le paquet n'en tient qu'un aussi.
let enCours = false;

export async function appliquerProfil(manager: SessionManager, roots: string[], demande: { dossier: string; vers?: string; empreinte?: string; vues?: CaseFiche[] }): Promise<ResultatProfil> {
  const refus = (code: string, message: string): ResultatProfil => ({ ok: false, code, message, rapport: null, etat: null, relance: null, manques: [], sessionId: null });
  const racine = findHarnaisRoot(roots);
  if (!racine) return refus("absent", "Paquet harnais introuvable sur cette machine.");
  const { dossier, vers, empreinte } = demande;
  const ou = vers ? fiches(roots) : null;
  if (vers && !ou!.liste.some((f) => f.id === vers)) return refus("profil_inconnu", `Aucune fiche « ${vers} ».`);
  if (vers && !empreinte) return refus("apercu_perime", "L'aperçu manque.");
  if (enCours) return refus("occupe", "Un autre changement de profil est en cours.");
  enCours = true;
  try {
    let lu: Lecture = { rapport: null, absent: false, erreur: null, detail: null };
    const manques: string[] = [];
    const tour = await manager.aLArret(dossier, async (arretes) => {
      const args = vers ? [dossier, "--vers", vers, "--go", "--empreinte", empreinte!, "--fiches", ou!.dossier!] : [dossier, "--annule", "--go"];
      // Sans agent arrêté d'ici, le paquet juge lui-même d'après sa dernière écriture (il peut tourner ailleurs).
      lu = await lancer(racine, [...args, ...(arretes ? ["--agent-arrete"] : [])]);
      const r = lu.rapport;
      if (!r?.ok) return;
      try {
        const rendu = vers ? null : remettreFiche(manager, roots, dossier, r.avant);
        // Changement fait hors de HUD : rien de gardé, la fiche retrouvée est reposée.
        manques.push(...(rendu ?? poserFiche(manager, roots, dossier, r, demande.vues)).manques);
      } catch (e) {
        manques.push(`Modèle, effort et plafond non réglés : ${(e as Error).message}`);
      }
    });
    const { rapport, erreur, absent, detail } = lu as Lecture;
    const relu = await lancer(racine, [dossier]);
    manques.push(...tour.echecs.map((e) => `Il n'a pas redémarré : ${e}`));
    if (rapport?.ok && tour.relances.length) manques.push(...manager.ecartsReglages(tour.relances));
    if (rapport?.ok && vers && relu.rapport?.avant !== vers) manques.push(`Relu après coup, son profil est « ${relu.rapport?.avant ?? "inconnu"} » au lieu de « ${vers} ».`);
    if (relu.erreur) manques.push(`Son état n'a pas pu être relu : ${relu.erreur}`);
    return {
      ok: rapport?.ok === true,
      code: rapport ? rapport.code : absent ? "absent" : "illisible",
      message: rapport ? rapport.message : erreur,
      detail,
      rapport,
      etat: relu.rapport,
      relance: tour.echecs.length ? "echec" : tour.relances.length ? "fait" : "plus_tard",
      manques,
      sessionId: tour.sessionId,
    };
  } catch (e) {
    if (e instanceof AuTravail) return refus("agent_au_travail", e.message);
    throw e;
  } finally {
    enCours = false;
  }
}

/** À la création d'un agent neuf : sa fiche entière, et pas seulement la ligne qui la cite. Rend ce qui a manqué. */
export async function profilALaCreation(manager: SessionManager, roots: string[], req: CreateAgentRequest, result: CreateAgentResult, compte?: string): Promise<string | null> {
  const id = /^claude-profils\/([a-z0-9][a-z0-9-]*)\.md$/.exec(req.profileSheet ?? "")?.[1];
  if (!result.ok || result.dryRun || req.mode === "team_project" || !id || !result.harnaisApplied) return null;
  const racine = findHarnaisRoot(roots, undefined, compte);
  const { dossier: ou, liste } = fiches(roots);
  if (!racine || !ou || !liste.some((f) => f.id === id)) return null;
  const sansProfil = "Sa fiche est citée dans ses consignes, mais son profil complet n'est pas posé";
  // Un dossier qui existait peut porter un agent au travail : son profil se change depuis sa page.
  if (result.alreadyExists) return `${sansProfil} : ce dossier existait. Fais-le depuis sa page, « Changer de profil ».`;
  const dossier = result.cwd;
  const base = [dossier, "--vers", id, "--fiches", ou];
  const apercu = await lancer(racine, base);
  if (apercu.absent) return null;
  if (!apercu.rapport?.ok || !apercu.rapport.empreinte) return `${sansProfil} : ${apercu.rapport?.message ?? apercu.erreur}`;
  const pose = await lancer(racine, [...base, "--go", "--empreinte", apercu.rapport.empreinte]);
  if (!pose.rapport?.ok) return `${sansProfil} : ${pose.rapport?.message ?? pose.erreur}`;
  garderChoixOutils(dossier, req.enabledToolTypes);
  const { manques } = poserFiche(manager, roots, dossier, pose.rapport);
  return manques.join(" ") || null;
}

/** La fiche pose ses outils ; ce que l'humain a coché dans la création l'emporte. */
function garderChoixOutils(dossier: string, coches: string[]): void {
  const chemin = resolve(dossier, ".claude", "settings.json");
  const reglages = lireReglages(chemin);
  const perms = (reglages.permissions as { deny?: string[] } | undefined) ?? {};
  const connus = new Set(HARNAIS_TOOL_TYPES.flatMap((t) => t.tools));
  const deny = [...new Set([...(perms.deny ?? []).filter((t) => !connus.has(t)), ...computeDeniedTools(coches).deniedTools])];
  reglages.permissions = { ...perms, deny };
  ecrireReglages(chemin, JSON.stringify(reglages, null, 2) + "\n");
}

/** Les routes, derrière la connexion de l'humain comme le reste : le jeton de relais des agents ne les ouvre pas. */
export function routesProfil(app: FastifyInstance, roots: string[], manager: SessionManager): void {
  const inconnu = { error: "ce dossier n'est pas un agent de HUD" };

  app.get<{ Querystring: { cwd?: string } }>("/api/harnais/profil", async (req, reply): Promise<EtatProfil | typeof inconnu> => {
    const dossier = agentConnu(roots, req.query.cwd ?? "");
    if (!dossier) return reply.code(403).send(inconnu);
    const racine = findHarnaisRoot(roots);
    if (!racine) return { disponible: false, ancien: false };
    const lu = await lancer(racine, [dossier]);
    if (lu.absent) return { disponible: false, ancien: true };
    return { disponible: true, etat: lu.rapport, fiches: fiches(roots).liste, erreur: lu.erreur, detail: lu.detail };
  });

  app.post("/api/harnais/profil/apercu", async (req, reply) => {
    const d = DemandeProfil.safeParse(req.body);
    if (!d.success) return reply.code(400).send({ error: "demande de profil invalide" });
    const dossier = agentConnu(roots, d.data.cwd);
    if (!dossier) return reply.code(403).send(inconnu);
    const racine = findHarnaisRoot(roots);
    if (!racine) return reply.code(400).send({ error: "paquet harnais introuvable sur cette machine" });
    const { vers } = d.data;
    const ou = vers ? fiches(roots) : null;
    if (vers && !ou!.liste.some((f) => f.id === vers)) return reply.code(400).send({ error: `aucune fiche « ${vers} »` });
    const lu = await lancer(racine, vers ? [dossier, "--vers", vers, "--fiches", ou!.dossier!] : [dossier, "--annule"]);
    const r = lu.rapport;
    const ecrase = vers && r?.ok ? casesEcrasees(manager, dossier, r.fiche) : [];
    return { rapport: r, code: r ? r.code : "illisible", message: r ? r.message : (lu.erreur ?? "Le paquet n'a pas cette commande."), detail: lu.detail, ecrase } satisfies ApercuProfil;
  });

  app.post("/api/harnais/profil/appliquer", async (req, reply) => {
    const d = DemandeProfil.safeParse(req.body);
    if (!d.success) return reply.code(400).send({ error: "demande de profil invalide" });
    const dossier = agentConnu(roots, d.data.cwd);
    if (!dossier) return reply.code(403).send(inconnu);
    return appliquerProfil(manager, roots, { dossier, vers: d.data.vers, empreinte: d.data.empreinte, vues: d.data.vues });
  });
}
