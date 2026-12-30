// Le Monitoring du harnais : les vérifications du CTO, lues, lancées à la main et leurs écarts envoyés sur un clic.
// HUD ne contient aucune règle de vérification : il lit la liste du paquet, affiche, et lance une commande de cette
// liste FERMÉE — jamais une commande libre (décision de l'humain relayée par le CTO, 22/12 ; format fixé avec Harness).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { findHarnaisRoot, readHarnaisVersion, runHarnais, stripAnsi } from "./harnais.ts";
import {
  ListeVerifications,
  ResultatVerification,
  texteEcart,
  type Verification,
  type CibleEcart,
  type EcartVerification,
  type EnvoiEcart,
  type MonitoringReport,
} from "../../../packages/protocol/src/index.ts";

const LISTE_TIMEOUT_MS = 20_000;
const ANCIEN = "Le paquet installé ne connaît pas encore les vérifications (publier la 0.21.3 ou plus).";

type Session = { id: string; title: string; cwd: string; updatedAt: number; archived: boolean };

async function lireListe(harnaisRoot: string): Promise<{ ok: true; liste: Verification[] } | { ok: false; etat: "ancien" | "erreur"; error: string }> {
  const res = await runHarnais(harnaisRoot, ["verifie", "--liste", "--json"], { timeoutMs: LISTE_TIMEOUT_MS });
  const stderr = stripAnsi(res.stderr).trim();
  if (/sous-commande inconnue/i.test(stderr)) return { ok: false, etat: "ancien", error: ANCIEN };
  if (res.code === null) return { ok: false, etat: "erreur", error: "La liste des vérifications n'a pas répondu à temps." };
  if (!res.ok) return { ok: false, etat: "erreur", error: stderr || `La liste des vérifications a échoué (code ${res.code}).` };
  let raw: unknown;
  try {
    raw = JSON.parse(res.stdout);
  } catch {
    return { ok: false, etat: "ancien", error: ANCIEN };
  }
  const parsed = ListeVerifications.safeParse(raw);
  if (!parsed.success) return { ok: false, etat: "erreur", error: "Liste des vérifications illisible." };
  return { ok: true, liste: parsed.data };
}

async function lireDossier(harnaisRoot: string): Promise<string | null> {
  const res = await runHarnais(harnaisRoot, ["verifie", "--dossier"], { timeoutMs: LISTE_TIMEOUT_MS });
  const d = res.ok ? res.stdout.trim().split(/\r?\n/).pop()?.trim() : "";
  return d ? resolve(d) : null;
}

/** Le dernier résultat d'une vérification ; null s'il n'y en a pas, une erreur s'il ne se lit pas. */
function lireResultat(dossier: string, nom: string): ResultatVerification | null | { illisible: string } {
  const f = join(dossier, `${nom}.json`);
  if (!existsSync(f)) return null;
  try {
    const parsed = ResultatVerification.safeParse(JSON.parse(readFileSync(f, "utf8")));
    return parsed.success ? parsed.data : { illisible: "format inattendu" };
  } catch {
    return { illisible: "fichier illisible" };
  }
}

/** Le nom d'un agent dans un écart : son dossier, ou « Projet/Agent ». */
const dernier = (agent: string) => basename(agent.replace(/[\\/]+$/, "").replace(/\\/g, "/"));
const memeChemin = (a: string, b: string) => resolve(a).replace(/[\\/]+$/, "").toLowerCase() === resolve(b).replace(/[\\/]+$/, "").toLowerCase();

/** Les segments d'un dossier, en minuscules : « C:/a/Stock/agents/PO » → [c:, a, stock, agents, po]. */
const segments = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase().split("/");

/**
 * Où part un écart : `destinataire` « agent » le rend à l'agent lui-même, sinon c'est le nom d'un agent (CTO, PO…).
 * La session de HUD qui le porte :
 * - un chemin : la session de ce dossier ;
 * - « Projet/Agent » : le dossier `…/Projet/agents/Agent` (ou `…/Projet/Agent`), jamais l'agent d'un autre projet ;
 * - un nom seul : même nom de dossier, sinon même titre ; et un seul dossier — plusieurs (cinq « PO ») : on ne devine pas.
 * Parmi les sessions d'un même dossier, la plus récente ; une session rangée en dernier recours. Aucune : null.
 */
export function cibleEcart(e: EcartVerification, sessions: Session[]): CibleEcart {
  const nom = e.destinataire === "agent" ? e.agent : e.destinataire;
  const chemin = /[\\/]/.test(nom) && /^([a-zA-Z]:|[\\/])/.test(nom);
  const parts = segments(nom);
  let vise: (s: Session) => boolean;
  if (chemin) vise = (s) => memeChemin(s.cwd, nom);
  else if (parts.length > 1) {
    const [projet, agent] = [parts[parts.length - 2]!, parts[parts.length - 1]!];
    vise = (s) => {
      const c = segments(s.cwd);
      const n = c.length;
      return c[n - 1] === agent && (c[n - 2] === projet || (c[n - 2] === "agents" && c[n - 3] === projet));
    };
  } else {
    // Le dossier d'abord (l'identité de l'agent) ; le titre, qui se renomme, seulement si aucun dossier ne porte ce nom.
    const parDossier = sessions.some((s) => segments(s.cwd).pop() === parts[0]);
    vise = parDossier ? (s) => segments(s.cwd).pop() === parts[0] : (s) => s.title.trim().toLowerCase() === parts[0];
  }
  const trouvees = sessions.filter(vise).sort((a, b) => Number(a.archived) - Number(b.archived) || b.updatedAt - a.updatedAt);
  const dossiers = new Set(trouvees.map((s) => segments(s.cwd).join("/")));
  const trouvee = dossiers.size === 1 ? trouvees[0] : undefined;
  return { nom: chemin ? dernier(nom) : nom, sessionId: trouvee?.id ?? null, titre: trouvee?.title ?? null };
}

/**
 * Les écarts déjà envoyés, gardés sur disque : un écart part une fois par résultat, même après un redémarrage.
 * Clé : la vérification et l'heure de son résultat ; un nouveau résultat repart à neuf.
 */
export class EnvoisVerif {
  private data: Record<string, Record<string, EnvoiEcart>> = {};
  private file: string;
  constructor(file: string) {
    this.file = file;
    try {
      const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
      if (raw && typeof raw === "object") this.data = raw as typeof this.data;
    } catch {
      /* rien d'envoyé encore */
    }
  }
  private cle = (r: ResultatVerification) => `${r.nom}|${r.quand}`;
  pour(r: ResultatVerification): Map<number, EnvoiEcart> {
    return new Map(Object.entries(this.data[this.cle(r)] ?? {}).map(([i, v]) => [Number(i), v]));
  }
  noter(r: ResultatVerification, i: number, envoi: EnvoiEcart): void {
    // Seul le résultat courant de chaque vérification compte : les anciens s'effacent.
    for (const k of Object.keys(this.data)) if (k.startsWith(`${r.nom}|`) && k !== this.cle(r)) delete this.data[k];
    (this.data[this.cle(r)] ??= {})[String(i)] = envoi;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data), "utf8");
    renameSync(tmp, this.file);
  }
}

// Les vérifications en cours, par nom : un second clic attend la même au lieu d'en lancer une autre.
const enCours = new Map<string, { depuis: number; run: Promise<LancementVerif> }>();

export async function lireMonitoring(roots: string[], deps: { envois: EnvoisVerif; sessions: Session[] }): Promise<MonitoringReport> {
  const vide = { liste: [], resultats: {}, illisibles: {}, enCours: {}, cibles: {}, envois: {} };
  const harnaisRoot = findHarnaisRoot(roots);
  if (!harnaisRoot) return { etat: "absent", version: null, error: "Paquet harnais introuvable sur cette machine.", ...vide };
  const version = readHarnaisVersion(harnaisRoot);
  const l = await lireListe(harnaisRoot);
  if (!l.ok) return { etat: l.etat, version, error: l.error, ...vide };
  const dossier = await lireDossier(harnaisRoot);
  if (!dossier) return { etat: "erreur", version, error: "Le paquet ne dit pas où il range ses vérifications.", ...vide, liste: l.liste };
  const rep: MonitoringReport = { etat: "ok", version, error: null, ...vide, liste: l.liste };
  for (const v of l.liste) {
    const en = enCours.get(v.nom);
    if (en) rep.enCours[v.nom] = en.depuis;
    const r = lireResultat(dossier, v.nom);
    if (!r) continue;
    if ("illisible" in r) {
      rep.illisibles[v.nom] = r.illisible;
      continue;
    }
    rep.resultats[v.nom] = r;
    rep.cibles[v.nom] = r.ecarts.map((e) => cibleEcart(e, deps.sessions));
    const faits = deps.envois.pour(r);
    if (faits.size) rep.envois[v.nom] = Object.fromEntries([...faits].map(([i, e]) => [String(i), e]));
  }
  return rep;
}

export type LancementVerif = { ok: true; resultat: ResultatVerification } | { ok: false; code: 400 | 500; error: string };

/** Lance une vérification de la liste du paquet, livrée ; tout autre nom est refusé sans rien exécuter. */
export async function lancerVerification(roots: string[], nom: string): Promise<LancementVerif> {
  const harnaisRoot = findHarnaisRoot(roots);
  if (!harnaisRoot) return { ok: false, code: 500, error: "Paquet harnais introuvable sur cette machine." };
  const l = await lireListe(harnaisRoot);
  if (!l.ok) return { ok: false, code: 500, error: l.error };
  const v = l.liste.find((x) => x.nom === nom);
  if (!v) return { ok: false, code: 400, error: "vérification inconnue du paquet" };
  if (!v.livree) return { ok: false, code: 400, error: "vérification pas encore livrée" };
  const deja = enCours.get(v.nom);
  if (deja) return deja.run;
  const run = executer(harnaisRoot, v).finally(() => enCours.delete(v.nom));
  enCours.set(v.nom, { depuis: Date.now(), run });
  return run;
}

async function executer(harnaisRoot: string, v: Verification): Promise<LancementVerif> {
  // Le délai : deux fois la durée prévue par le paquet, une minute au moins.
  const timeoutMs = Math.max(60, 2 * (v.duree_max_s ?? 60)) * 1000;
  const res = await runHarnais(harnaisRoot, ["verifie", v.nom, "--json"], { timeoutMs });
  const stderr = stripAnsi(res.stderr).trim();
  if (res.code === null) return { ok: false, code: 500, error: `« ${v.nom} » n'a pas fini dans les ${timeoutMs / 1000} s.` };
  if (!res.ok) return { ok: false, code: 500, error: stderr || `« ${v.nom} » a échoué (code ${res.code}).` };
  try {
    const parsed = ResultatVerification.safeParse(JSON.parse(res.stdout));
    if (parsed.success) return { ok: true, resultat: parsed.data };
  } catch {
    /* plus bas */
  }
  return { ok: false, code: 500, error: `Résultat de « ${v.nom} » illisible.` };
}

export type EnvoiDeps = { envois: EnvoisVerif; prompt: (sessionId: string, text: string) => Promise<void>; maintenant?: () => number };

/**
 * Envoie UN écart à sa cible, sur le clic de l'humain (seul appelant : la route du bouton). Refusé si l'écran
 * montrait un autre résultat (`quand`), si l'écart est déjà parti, ou si sa cible n'a pas de session dans HUD.
 */
export async function envoyerEcart(
  deps: EnvoiDeps,
  r: ResultatVerification,
  i: number,
  quand: string,
  cible: CibleEcart,
): Promise<{ ok: true; envoi: EnvoiEcart } | { ok: false; code: 400 | 409; error: string }> {
  if (quand !== r.quand) return { ok: false, code: 409, error: "un nouveau résultat est arrivé : relis-le avant d'envoyer" };
  const e = r.ecarts[i];
  if (!e) return { ok: false, code: 400, error: "écart inconnu" };
  if (deps.envois.pour(r).has(i)) return { ok: false, code: 409, error: "cet écart est déjà parti" };
  if (!cible.sessionId) return { ok: false, code: 400, error: `aucune session de ${cible.nom} dans HUD` };
  await deps.prompt(cible.sessionId, texteEcart(r, e));
  const envoi = { a: cible.titre ?? cible.nom, at: (deps.maintenant ?? Date.now)() };
  deps.envois.noter(r, i, envoi);
  return { ok: true, envoi };
}

/** Relit le résultat courant d'une vérification (pour l'envoi d'un écart, jamais d'après l'écran). */
export async function resultatCourant(roots: string[], nom: string): Promise<ResultatVerification | null> {
  const harnaisRoot = findHarnaisRoot(roots);
  if (!harnaisRoot || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(nom)) return null;
  const dossier = await lireDossier(harnaisRoot);
  if (!dossier) return null;
  const r = lireResultat(dossier, nom);
  return r && !("illisible" in r) ? r : null;
}

export { texteEcart };
