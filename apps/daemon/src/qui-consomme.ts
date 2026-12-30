// Qui consomme, compte par compte puis agent par agent, sur la fenêtre de cinq heures en cours de chacun.
// Les jetons viennent des journaux de Claude Code : la conversation d'un agent dans « <conversation>.jsonl », ses
// sous-agents à part, dans « <conversation>/subagents/*.jsonl ». Les comptes partagent ces dossiers : le compte d'un
// appel se lit dans ce que HUD a retenu du processus (ses périodes, et le compte de chaque tour). Sans cela, « compte
// inconnu » : rien n'est deviné.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import type { AgentConso, CompteConso, Conso, QuiConsomme } from "../../../packages/protocol/src/index.ts";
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
    const vieux = this.now() - 24 * 3_600_000;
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

type Appel = { cle: string; t: number; neufs: number; relus: number; cote: boolean };
const lus = new Map<string, { marque: string; appels: Appel[] }>();

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** Les appels au modèle d'un journal ; relu seulement quand le fichier a changé. */
async function appelsDe(fichier: string, depuis: number): Promise<Appel[]> {
  const st = await stat(fichier).catch(() => null);
  if (!st?.isFile() || st.mtimeMs < depuis) {
    lus.delete(fichier);
    return [];
  }
  const marque = `${st.mtimeMs}:${st.size}`;
  const garde = lus.get(fichier);
  if (garde?.marque === marque) return garde.appels;
  const parCle = new Map<string, Appel>();
  let n = 0;
  for (const ligne of (await readFile(fichier, "utf8")).split("\n")) {
    if (!ligne.includes("input_tokens")) continue;
    let j: any;
    try {
      j = JSON.parse(ligne);
    } catch {
      continue; // la dernière ligne peut être en cours d'écriture
    }
    const u = j?.message?.usage;
    const t = Date.parse(j?.timestamp);
    if (!u || !Number.isFinite(t)) continue;
    const neufs = num(u.input_tokens) + num(u.output_tokens) + num(u.cache_creation_input_tokens);
    const relus = num(u.cache_read_input_tokens);
    if (neufs + relus <= 0) continue;
    // Un même appel s'écrit sur plusieurs lignes, et une conversation reprise recopie les siens : un seul compte.
    const cle = j.message.id || j.requestId ? `${j.message.id ?? ""}:${j.requestId ?? ""}` : `${fichier}:${n++}`;
    parCle.set(cle, { cle, t, neufs, relus, cote: j.isSidechain === true });
  }
  const appels = [...parCle.values()];
  lus.set(fichier, { marque, appels });
  return appels;
}

const liste = (dir: string) => readdir(dir, { withFileTypes: true }).catch(() => []);

/** Les journaux des racines, chacun avec sa conversation et s'il est celui d'un sous-agent. */
async function journaux(racines: string[]): Promise<{ fichier: string; conversation: string; cote: boolean }[]> {
  const out: { fichier: string; conversation: string; cote: boolean }[] = [];
  const vues = new Set<string>();
  for (const r of racines) {
    const racine = await realpath(r).catch(() => null);
    if (!racine || vues.has(racine)) continue; // deux comptes peuvent partager le même dossier
    vues.add(racine);
    for (const projet of await liste(racine)) {
      const dossier = join(racine, projet.name);
      for (const e of await liste(dossier)) {
        if (e.name.endsWith(".jsonl")) out.push({ fichier: join(dossier, e.name), conversation: e.name.slice(0, -6), cote: false });
        else if (e.isDirectory()) {
          const sous = join(dossier, e.name, "subagents");
          for (const f of await liste(sous)) if (f.name.endsWith(".jsonl")) out.push({ fichier: join(sous, f.name), conversation: e.name, cote: true });
        }
      }
    }
  }
  return out;
}

const zero = (): Conso => ({ neufs: 0, relus: 0 });
const ajouter = (c: Conso, a: { neufs: number; relus: number }) => ((c.neufs += a.neufs), (c.relus += a.relus));
/** Le plus gros consommateur d'abord. */
export const poids = (a: AgentConso): number => a.agent.neufs + a.sousAgents.neufs;

export async function quiConsomme(o: {
  store: Store;
  periodes: Periodes;
  racines: string[];
  /** Les comptes Claude, chacun avec la remise à zéro connue de sa session de cinq heures. */
  comptes: { id: string; resetsAt: number | null }[];
  now?: number;
}): Promise<QuiConsomme> {
  const now = o.now ?? Date.now();
  const recent = now - CINQ_H;
  const fenetres = new Map(o.comptes.map((c) => {
    const borne = c.resetsAt !== null && c.resetsAt > now && c.resetsAt - CINQ_H <= now;
    return [c.id, { borne, depuis: borne ? c.resetsAt! - CINQ_H : recent }];
  }));

  const sessions = o.store.listSessions();
  const conversations = new Map<string, { id: string; titre: string }>();
  for (const s of sessions) {
    const fiche = { id: s.id, titre: s.title };
    for (const c of [s.providerSessions?.claude, s.provider === "claude" ? s.providerSessionId : null, ...anciennes(o.store, s.id, "claude")]) if (c) conversations.set(c, fiche);
  }

  const parCompte = new Map<string | null, Map<string | null, AgentConso>>(o.comptes.map((c) => [c.id, new Map()]));
  const compteA = o.periodes.lecteur(recent);
  const vus = new Set<string>();
  for (const j of await journaux(o.racines)) {
    const appels = await appelsDe(j.fichier, recent);
    const session = conversations.get(j.conversation);
    for (const a of appels) {
      if (a.t < recent || a.t > now + JEU || vus.has(a.cle)) continue;
      vus.add(a.cle);
      let compte = session ? compteA(session.id, a.t) : null;
      const f = compte === null ? undefined : fenetres.get(compte);
      if (compte !== null && !f) compte = null; // compte retiré depuis
      if (f && a.t < f.depuis) continue; // la période d'avant de ce compte
      const agents = parCompte.get(compte) ?? new Map<string | null, AgentConso>();
      parCompte.set(compte, agents);
      const cle = session?.id ?? null;
      const ligne = agents.get(cle) ?? { sessionId: cle, titre: session?.titre ?? "Hors de HUD", agent: zero(), sousAgents: zero() };
      agents.set(cle, ligne);
      ajouter(j.cote || a.cote ? ligne.sousAgents : ligne.agent, a);
    }
  }

  const comptes = [...parCompte].map(([accountId, agents]): CompteConso => {
    const l = [...agents.values()].sort((a, b) => poids(b) - poids(a) || a.titre.localeCompare(b.titre, "fr"));
    const total = zero();
    for (const a of l) (ajouter(total, a.agent), ajouter(total, a.sousAgents));
    const f = accountId === null ? undefined : fenetres.get(accountId);
    return { accountId, depuis: f?.depuis ?? recent, borne: f?.borne ?? false, total, agents: l };
  });
  comptes.sort((a, b) => Number(a.accountId === null) - Number(b.accountId === null));
  return { calcule: now, comptes };
}
