// Qui consomme, compte par compte puis agent par agent, sur la fenêtre de cinq heures en cours de chacun.
// Les jetons viennent des journaux de Claude Code : la conversation d'un agent dans « <conversation>.jsonl », ses
// sous-agents à part, dans « <conversation>/subagents/*.jsonl ». Les comptes partagent ces dossiers : le compte d'un
// appel se lit dans ce que HUD a retenu du processus (ses périodes, et le compte de chaque tour). Sans cela, « compte
// inconnu » : rien n'est deviné.
import type { AgentConso, CompteConso, Conso, ConsoAgents, LigneConso, PeriodeConso, ProviderId, QuiConsomme } from "../../../packages/protocol/src/index.ts";
import { lireAppels, type AppelsConversation } from "./journaux-conso.ts";
import { cumuler, type Natures } from "./nature-conso.ts";
import type { Store } from "./store.ts";
import { anciennes } from "./vider.ts";

export const CINQ_H = 5 * 3_600_000;
/** Un tour et son premier appel ne sont pas à la milliseconde. */
const JEU = 2000;
const CLE = "comptesPeriodes";

/** `s` : la session ; `c` : le compte ; `a` nul : le processus tourne encore. */
type Periode = { s: string; c: string; de: number; a: number | null; tty?: true };

export class Periodes {
  private readonly store: Store;
  private readonly now: () => number;

  constructor(store: Store, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
    // Au démarrage, plus aucun processus d'avant ne vit : sa période finit à la dernière activité de sa session.
    this.changer((l) => l.map((p) => (p.a === null ? { ...p, a: Math.max(p.de, store.getSession(p.s)?.updatedAt ?? p.de) } : p)));
  }

  private toutes(): Periode[] {
    return this.store.getSetting<Periode[]>(CLE) ?? [];
  }

  private changer(f: (l: Periode[]) => Periode[]): void {
    const vieux = this.now() - 8 * 24 * 3_600_000; // « 7 jours » demande encore quel compte a payé
    this.store.setSetting(CLE, f(this.toutes()).filter((p) => p.a === null || p.a > vieux));
  }

  /** Un processus part sur ce compte ; rend de quoi noter sa fin. */
  ouvrir(s: string, c: string, tty = false): () => void {
    const de = this.now();
    this.changer((l) => [...l, { s, c, de, a: null, ...(tty ? { tty: true as const } : {}) }]);
    return () => this.changer((l) => l.map((p) => (p.s === s && p.c === c && p.de === de && p.a === null ? { ...p, a: this.now() } : p)));
  }

  /** L'agent suivi dans un terminal : `c` nul, son terminal est fermé. Redit à chaque lecture, noté une fois. */
  terminal(s: string, c: string | null): void {
    const ouverte = this.toutes().find((p) => p.s === s && p.tty && p.a === null);
    if ((ouverte?.c ?? null) === c) return;
    if (ouverte) this.changer((l) => l.map((p) => (p.s === s && p.tty && p.a === null ? { ...p, a: this.now() } : p)));
    if (c !== null) this.ouvrir(s, c, true);
  }

  /** Le compte de cette session à cet instant, d'après le dernier processus parti qui la couvre, puis d'après ses tours. */
  lecteur(since: number): (s: string, t: number) => string | null {
    const periodes = this.toutes();
    const tours = new Map<string, { de: number; a: number; c: string }[]>();
    for (const r of this.store.toursDepuis(since)) {
      let p: { accountId?: unknown; durationMs?: unknown };
      try {
        p = JSON.parse(r.payload);
      } catch {
        continue;
      }
      if (typeof p.accountId !== "string") continue;
      const l = tours.get(r.sessionId) ?? [];
      l.push({ de: r.ts - (typeof p.durationMs === "number" ? p.durationMs : 0), a: r.ts, c: p.accountId });
      tours.set(r.sessionId, l);
    }
    return (s, t) => {
      const tour = tours.get(s)?.find((x) => t >= x.de - JEU && t <= x.a + JEU);
      if (tour) return tour.c;
      let choisie: Periode | undefined;
      for (const p of periodes) if (p.s === s && t >= p.de - JEU && t <= (p.a ?? Infinity) + JEU && (!choisie || p.de >= choisie.de)) choisie = p;
      return choisie?.c ?? null;
    };
  }
}

const zero = (): Conso => ({ neufs: 0, relus: 0 });
const ajouter = (c: Conso, a: { neufs: number; relus: number }) => ((c.neufs += a.neufs), (c.relus += a.relus));
/** Le plus gros consommateur d'abord. */
export const poids = (a: AgentConso): number => a.agent.neufs + a.sousAgents.neufs;

export type Mesure = {
  store: Store;
  periodes: Periodes;
  racines: string[];
  /** Les comptes Claude, chacun avec la remise à zéro connue de sa session de cinq heures. */
  comptes: { id: string; resetsAt: number | null }[];
  now?: number;
  /** La lecture des journaux ; le service la fait dans un autre fil. */
  lire?: (racines: string[], depuis: number, maintenant: number) => Promise<AppelsConversation[]>;
};

type AgentMesure = AgentConso & { natures: Natures };
type Fenetre = { borne: boolean; depuis: number };
function fenetresDe(comptes: Mesure["comptes"], now: number): Map<string, Fenetre> {
  return new Map(comptes.map((c) => {
    const borne = c.resetsAt !== null && c.resetsAt > now && c.resetsAt - CINQ_H <= now;
    return [c.id, { borne, depuis: borne ? c.resetsAt! - CINQ_H : now - CINQ_H }];
  }));
}

/** Compte par compte, puis agent par agent. `fenetres` : le début propre à chaque compte, sinon `depuis` pour tous. */
async function mesurer(o: Mesure, now: number, depuis: number, fenetres: Map<string, Fenetre> | null): Promise<Map<string | null, Map<string | null, AgentMesure>>> {
  const conversations = new Map<string, { id: string; titre: string }>();
  for (const s of o.store.listSessions()) {
    const fiche = { id: s.id, titre: s.title };
    for (const c of [s.providerSessions?.claude, s.provider === "claude" ? s.providerSessionId : null, ...anciennes(o.store, s.id, "claude")]) if (c) conversations.set(c, fiche);
  }
  const parCompte = new Map<string | null, Map<string | null, AgentMesure>>(o.comptes.map((c) => [c.id, new Map()]));
  const compteA = o.periodes.lecteur(depuis);
  const vus = new Set<string>();
  for (const j of await (o.lire ?? lireAppels)(o.racines, depuis, now)) {
    const session = conversations.get(j.conversation);
    for (const a of j.appels) {
      if (a.t < depuis || a.t > now + JEU || vus.has(a.cle)) continue;
      vus.add(a.cle);
      let compte = session ? compteA(session.id, a.t) : null;
      if (compte !== null && !parCompte.has(compte)) compte = null; // compte retiré depuis
      if (compte !== null && fenetres && a.t < fenetres.get(compte)!.depuis) continue; // la période d'avant de ce compte
      const agents = parCompte.get(compte) ?? new Map<string | null, AgentMesure>();
      parCompte.set(compte, agents);
      const cle = session?.id ?? null;
      const ligne = agents.get(cle) ?? { sessionId: cle, titre: session?.titre ?? "Hors de HUD", agent: zero(), sousAgents: zero(), natures: {} };
      agents.set(cle, ligne);
      ajouter(j.cote || a.cote ? ligne.sousAgents : ligne.agent, a);
      cumuler(ligne.natures, a.natures);
    }
  }
  return parCompte;
}

const parPoids = (a: AgentConso, b: AgentConso) => poids(b) - poids(a) || a.titre.localeCompare(b.titre, "fr");

export async function quiConsomme(o: Mesure): Promise<QuiConsomme> {
  const now = o.now ?? Date.now();
  const recent = now - CINQ_H;
  const fenetres = fenetresDe(o.comptes, now);
  const comptes = [...(await mesurer(o, now, recent, fenetres))].map(([accountId, agents]): CompteConso => {
    const l = [...agents.values()].sort(parPoids).map(({ natures: _, ...a }): AgentConso => a);
    const total = zero();
    for (const a of l) (ajouter(total, a.agent), ajouter(total, a.sousAgents));
    const f = accountId === null ? undefined : fenetres.get(accountId);
    return { accountId, depuis: f?.depuis ?? recent, borne: f?.borne ?? false, total, agents: l };
  });
  comptes.sort((a, b) => Number(a.accountId === null) - Number(b.accountId === null));
  return { calcule: now, comptes };
}

const minuit = (now: number) => new Date(now).setHours(0, 0, 0, 0);
const nombre = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** Tous les agents du poste, tous moteurs et tous comptes réunis, sur la période demandée. */
export async function consoAgents(o: Mesure, periode: PeriodeConso): Promise<ConsoAgents> {
  const now = o.now ?? Date.now();
  const depuis = periode === "5h" ? now - CINQ_H : periode === "jour" ? minuit(now) : now - 7 * 24 * 3_600_000;
  const lignes = new Map<string, LigneConso & { parCompte: Map<string, number> }>();
  const ligne = (sessionId: string | null, titre: string, provider: ProviderId) => {
    const cle = `${sessionId}:${provider}`;
    const l = lignes.get(cle) ?? { sessionId, titre, provider, comptes: [], agent: zero(), sousAgents: zero(), parCompte: new Map<string, number>() };
    lignes.set(cle, l);
    return l;
  };
  for (const [compte, agents] of await mesurer(o, now, depuis, periode === "5h" ? fenetresDe(o.comptes, now) : null)) {
    for (const a of agents.values()) {
      const l = ligne(a.sessionId, a.titre, "claude");
      ajouter(l.agent, a.agent);
      ajouter(l.sousAgents, a.sousAgents);
      cumuler((l.natures ??= {}), a.natures);
      if (compte !== null) l.parCompte.set(compte, (l.parCompte.get(compte) ?? 0) + poids(a));
    }
  }
  // Les autres moteurs disent leurs jetons à la fin de chaque tour, quand ils les disent. Claude, lui, a ses journaux :
  // ils portent aussi ses sous-agents, et ne se comptent pas deux fois.
  const titres = new Map(o.store.listSessions().map((s) => [s.id, s.title]));
  const muets = new Map<string, ConsoAgents["sansJetons"][number]>();
  for (const r of o.store.toursTermines(depuis)) {
    if (r.provider === "claude" || r.ts > now + JEU) continue;
    const titre = titres.get(r.sessionId) ?? r.sessionId;
    const u = lireUsage(r.payload);
    if (!u) {
      muets.set(r.sessionId, { sessionId: r.sessionId, titre, provider: r.provider });
      continue;
    }
    const l = ligne(r.sessionId, titre, r.provider);
    ajouter(l.agent, u);
    if (u.compte) l.parCompte.set(u.compte, (l.parCompte.get(u.compte) ?? 0) + u.neufs);
  }
  const mesures = new Set([...lignes.values()].map((l) => l.sessionId));
  return {
    calcule: now,
    periode,
    depuis,
    lignes: [...lignes.values()].sort(parPoids).map(({ parCompte, ...l }) => ({ ...l, comptes: [...parCompte].sort((a, b) => b[1] - a[1]).map(([c]) => c) })),
    sansJetons: [...muets.values()].filter((m) => !mesures.has(m.sessionId)).sort((a, b) => a.titre.localeCompare(b.titre, "fr")),
  };
}

function lireUsage(payload: string): (Conso & { compte: string | null }) | null {
  let p: { usage?: Record<string, unknown> | null; accountId?: unknown };
  try {
    p = JSON.parse(payload);
  } catch {
    return null;
  }
  const u = p.usage;
  if (!u || typeof u !== "object") return null;
  const neufs = nombre(u.inputTokens ?? u.input_tokens) + nombre(u.outputTokens ?? u.output_tokens) + nombre(u.cachedWriteTokens ?? u.cache_creation_input_tokens);
  const relus = nombre(u.cachedReadTokens ?? u.cache_read_input_tokens);
  return neufs + relus > 0 ? { neufs, relus, compte: typeof p.accountId === "string" ? p.accountId : null } : null;
}
