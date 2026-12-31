// Ce qui travaille à côté du fil d'une session : ses sous-agents, et les commandes qu'elle a lancées en arrière-plan.
// Relevé sur le vrai connecteur de Claude (0.120.1, 29/12/2026) : au client qui annonce `subagents`, il donne à chaque
// sous-agent sa propre session. `subagent_update` la dit au travail puis au repos, `session_message` porte la demande et
// le résultat, et ses gestes arrivent sous SON identifiant. Ils ne se mêlent jamais à ceux de l'agent.
// La classe n'a d'effet que par les deux fonctions reçues ; les lectures de fichiers sont plus bas, à part.
import { closeSync, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { vivant, type CommandeFond, type EtatParallele, type EventType, type GesteSousAgent, type SousAgent } from "../../../packages/protocol/src/index.ts";
import { fromUpdate } from "./normalize.ts";

const TEXTE_MAX = 20_000;
/** Le détail d'un geste : de quoi comprendre, pas de quoi peser (un sous-agent en fait des dizaines). */
const DETAIL_MAX = 4000;
const CHAMP_MAX = 1500;
/** L'outil par lequel un sous-agent rend son travail : son contenu est le résultat, déjà montré comme tel. */
const REMISE = "SubagentHandback";
const ARRETS = new Set(["TaskStop", "KillShell", "KillBash"]);

const court = (s: string, max: number): string => (s.length > max ? s.slice(0, max) + " […]" : s);
const mot = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const texteDe = (content: unknown): string => (Array.isArray(content) ? content.map((c) => (c?.type === "text" && typeof c.text === "string" ? c.text : "")).join("") : "").trim();

/** Ce qu'un outil a reçu, ses longs textes coupés ; rien si même coupé il reste trop gros. */
function entree(input: unknown): unknown {
  if (!input || typeof input !== "object") return typeof input === "string" ? court(input, CHAMP_MAX) : input;
  const o = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === "string" ? court(v, CHAMP_MAX) : v]));
  return JSON.stringify(o).length > DETAIL_MAX ? undefined : o;
}

type Suivi = { etat: SousAgent; /** La session qui l'a lancé. */ lanceur: string; gestes: Map<string, GesteSousAgent>; ecartes: Set<string>; texte: string; dit: string; demande: boolean };

export class Paralleles {
  private readonly agents = new Map<string, Suivi>();
  private readonly fond = new Map<string, CommandeFond>();
  /** Les sous-agents que le rejeu d'une conversation a nommés : leurs gestes restent à eux, même s'ils se remettent au travail. */
  private readonly connus = new Map<string, { title?: string; kind?: string; model?: string; effort?: string }>();
  private readonly emettre: (type: EventType, payload: unknown) => void;
  private readonly change: () => void;
  /** Le vrai nom du modèle que la session a par défaut ; rien quand l'agent ne le dit pas. */
  private readonly parDefaut: () => string | undefined;
  /** L'agent vient d'ouvrir un tour de lui-même (`true`), ou de finir le dernier (`false`). */
  private readonly tourSeul: (ouvert: boolean) => void;
  private readonly toursSeuls = new Set<string>();

  constructor(emettre: (type: EventType, payload: unknown) => void, change: () => void, parDefaut: () => string | undefined = () => undefined, tourSeul: (ouvert: boolean) => void = () => {}) {
    this.emettre = emettre;
    this.change = change;
    this.parDefaut = parDefaut;
    this.tourSeul = tourSeul;
  }

  /** Un tour que l'agent a ouvert seul (réveillé par la fin d'une commande, une surveillance) est-il en cours ? */
  enTourSeul(): boolean {
    return this.toursSeuls.size > 0;
  }

  /** Les tours qu'il a ouverts seul, par leur identifiant : chacun s'arrête comme une commande de fond. */
  toursOuverts(): string[] {
    return [...this.toursSeuls];
  }

  /** Sa fin n'est jamais venue : il ne compte plus. */
  oublierToursSeuls(): void {
    this.toursSeuls.clear();
  }

  /** Les sous-agents encore au travail. */
  auTravail(): SousAgent[] {
    return [...this.agents.values()].map((a) => a.etat).filter((e) => vivant(e.state));
  }

  commandes(): CommandeFond[] {
    return [...this.fond.values()].filter((c) => vivant(c.state));
  }

  /** Le nom du sous-agent qui parle sous cette session ; rien si c'est l'agent lui-même. */
  nom(session: unknown): string | undefined {
    return typeof session === "string" ? this.agents.get(session)?.etat.title : undefined;
  }

  /** Pendant le rejeu d'une conversation : retenir qui est qui, sans rien écrire au fil. */
  connaitre(u: any): void {
    if (u?.sessionUpdate !== "subagent_update" || typeof u.sessionId !== "string") return;
    const avant = this.connus.get(u.sessionId);
    this.connus.set(u.sessionId, { ...avant, title: mot(u.title) ?? avant?.title, kind: mot(u.description) ?? avant?.kind });
  }

  /** Une mise à jour reçue sous `session`. Vrai : elle parle d'un sous-agent, le fil n'a rien à en faire. */
  prendre(session: unknown, u: any, suivie: () => boolean = () => false): boolean {
    if (!u || typeof u !== "object") return false;
    if (typeof u.sessionUpdate === "string" && u.sessionUpdate.startsWith("async_task_")) {
      this.tache(u);
      return true;
    }
    // Son accusé d'arrêt, en anglais : la ligne de la commande le dit déjà, dans les mots de HUD.
    if (u.sessionUpdate === "notice" && u.title === "Task stopped by user") return true;
    if (u.sessionUpdate === "subagent_update" && typeof u.sessionId === "string") {
      this.naitOuFinit(String(session), u);
      return true;
    }
    if (u.sessionUpdate === "session_message") {
      this.message(u);
      return true;
    }
    if (u.sessionUpdate === "config_option_update" && typeof session === "string" && this.connus.has(session)) {
      this.reglages(session, u.configOptions);
      return true;
    }
    const a = typeof session === "string" ? this.agents.get(session) : undefined;
    if (a) {
      // Sa surveillance ou sa commande de fond s'annonce à part : le texte se lit sur son appel.
      this.appel(u);
      this.geste(a, u);
      return true;
    }
    if (typeof session === "string" && this.connus.has(session)) return true;
    this.commande(u, suivie);
    return false;
  }

  /** Son modèle, lu sur ce qui lui a vraiment répondu, et l'effort appliqué : le connecteur les redit quand ils changent. */
  private reglages(id: string, options: unknown): void {
    if (!Array.isArray(options)) return;
    const n = this.connus.get(id)!;
    const a = this.agents.get(id);
    for (const o of options) {
      const valeur = mot(o?.currentValue);
      if (!valeur) continue;
      if (o.id === "model") {
        // « Default (recommended) » : le connecteur nomme ainsi celui qui répond quand c'est le modèle par défaut (mesuré le 29/12/2026).
        const nom = valeur === "default" ? this.parDefaut() : (mot((Array.isArray(o.options) ? o.options : []).find((c: any) => c?.value === valeur)?.name) ?? valeur);
        n.model = nom && court(nom, 80);
      }
      else if (o.id === "effort") n.effort = court(valeur, 40);
    }
    if (!a) return;
    a.etat = { ...a.etat, model: n.model, effort: n.effort };
    this.dire(a);
  }

  private dire(a: Suivi): void {
    const json = JSON.stringify(a.etat);
    if (json === a.dit) return;
    a.dit = json;
    this.emettre("subagent", structuredClone(a.etat));
  }

  private naitOuFinit(lanceur: string, u: any): void {
    const id = u.sessionId as string;
    this.connaitre(u);
    const nom = this.connus.get(id)!;
    let a = this.agents.get(id);
    const vif = u.state?.state === "running" || u.state?.state === "requires_action";
    // Relancé après avoir fini : un nouveau travail, avec sa propre demande.
    const nait = vif && (!a || !vivant(a.etat.state));
    if (nait) {
      const parent = this.agents.has(lanceur) ? lanceur : undefined;
      a = { etat: { id, title: court(nom.title ?? "Sous-agent", 200), ...(nom.model ? { model: nom.model } : {}), ...(nom.effort ? { effort: nom.effort } : {}), ...(parent ? { parent } : {}), state: "running", startedAt: Date.now() }, lanceur, gestes: new Map(), ecartes: new Set(), texte: "", dit: "", demande: false };
      this.agents.set(id, a);
    }
    if (!a) return; // jamais vu au travail : rien à dire de sa fin
    if (nom.title) a.etat.title = court(nom.title, 200);
    if (nom.kind) a.etat.kind = court(nom.kind, 80);
    if (vif) a.etat.state = u.state.state === "running" ? "running" : "waiting";
    else if (u.state?.state === "idle" || u.state?.state === "unknown") {
      const raison = u.state.stopReason;
      // Le connecteur ne dit rien d'un arrêt qu'il n'a pas vu : « unknown », ou au repos sans raison.
      const fin: EtatParallele = u.state.state === "unknown" ? "lost" : raison === "cancelled" ? "cancelled" : raison === undefined || raison === "end_turn" ? "done" : "failed";
      this.finir(a, fin, mot(u.state.error?.message));
      return;
    }
    this.dire(a);
    if (nait) this.change();
  }

  private finir(a: Suivi, state: EtatParallele, erreur?: string): void {
    if (!vivant(a.etat.state)) return;
    a.etat = { ...a.etat, state, endedAt: Date.now(), ...(erreur ? { error: court(erreur, 1000) } : {}), ...(state === "cancelled" && a.demande ? { parToi: true } : {}) };
    // Sans remise en forme de message, sa dernière parole est ce qu'il a rendu.
    if (state === "done" && !a.etat.result && a.texte.trim()) a.etat.result = court(a.texte.trim(), TEXTE_MAX);
    for (const g of a.gestes.values()) if (g.status === "pending" || g.status === "in_progress") this.direGeste(a, { ...g, status: state === "done" ? "completed" : "failed" });
    this.dire(a);
    this.change();
  }

  /** La demande va du lanceur au sous-agent, le résultat en revient ; le connecteur redit chacun dans les deux sessions. */
  private message(u: any): void {
    const texte = court(texteDe(u.content), TEXTE_MAX);
    if (!texte) return;
    const vers = this.agents.get(u.recipientSessionId);
    if (vers && u.senderSessionId === vers.lanceur) {
      if (!vers.etat.request) vers.etat = { ...vers.etat, request: texte };
      return this.dire(vers);
    }
    const de = this.agents.get(u.senderSessionId);
    if (de && u.recipientSessionId === de.lanceur) {
      de.etat = { ...de.etat, result: texte };
      this.dire(de);
    }
  }

  private geste(a: Suivi, u: any): void {
    if (u.name === REMISE && typeof u.toolCallId === "string") a.ecartes.add(u.toolCallId);
    if (a.ecartes.has(u.toolCallId)) return;
    for (const d of fromUpdate(u)) {
      const p = d.payload as any;
      if (d.type === "assistant_text_delta") a.texte = (a.texte + p.text).slice(-TEXTE_MAX);
      else if (d.type === "tool_use_start" || d.type === "tool_use_update") {
        a.texte = ""; // sa dernière parole est celle d'après son dernier geste
        const avant = a.gestes.get(p.toolCallId);
        if (!avant && d.type === "tool_use_update") continue;
        const g: GesteSousAgent = avant ? { ...avant } : { id: a.etat.id, n: a.gestes.size + 1, toolCallId: p.toolCallId, title: p.title, kind: p.kind, status: p.status, paths: [] };
        if (p.title) g.title = court(p.title, 300);
        if (d.type === "tool_use_start") g.kind = p.kind;
        if (p.status) g.status = p.status;
        if (p.paths?.length) g.paths = p.paths.slice(0, 10);
        if (p.input !== undefined) g.input = entree(p.input);
        if (typeof p.output === "string") g.output = court(p.output, DETAIL_MAX);
        if (p.diff) {
          if (!g.paths.length) g.paths = [p.diff.path];
          if ((p.diff.oldText?.length ?? 0) + p.diff.newText.length <= DETAIL_MAX) g.diff = p.diff;
        }
        this.direGeste(a, g);
      }
    }
  }

  private direGeste(a: Suivi, g: GesteSousAgent): void {
    const avant = a.gestes.get(g.toolCallId);
    a.gestes.set(g.toolCallId, g);
    if (JSON.stringify(avant) !== JSON.stringify(g)) this.emettre("subagent_step", { ...g });
  }

  // ── les commandes en arrière-plan ─────────────────────────────────────

  /** Ce que chaque appel d'outil a reçu, le temps de savoir s'il part en arrière-plan. */
  private readonly appels = new Map<string, { nom?: string; input: any }>();

  private appel(u: any): { nom?: string; input: any } | null {
    if ((u.sessionUpdate !== "tool_call" && u.sessionUpdate !== "tool_call_update") || typeof u.toolCallId !== "string") return null;
    const avant = this.appels.get(u.toolCallId);
    const appel = { nom: mot(u.name) ?? avant?.nom, input: u.rawInput && typeof u.rawInput === "object" && Object.keys(u.rawInput).length ? u.rawInput : avant?.input };
    this.appels.set(u.toolCallId, appel);
    return appel;
  }

  private commande(u: any, suivie: () => boolean): void {
    const appel = this.appel(u);
    if (!appel) return;
    const id = mot(u._meta?.claudeCode?.toolResponse?.backgroundTaskId);
    const sortie = mot(u._meta?.claudeCode?.toolResponse?.backgroundOutputPath);
    if (id && !this.fond.has(id)) this.nait({ id, toolCallId: u.toolCallId, suivie: suivie(), sortie });
    // Déjà annoncée par le connecteur : le journal, relu, dira son code.
    else if (id) (suivie(), this.preciser(id, { sortie }));
    if (u.status === "completed" && ARRETS.has(appel.nom ?? "")) this.commandeFinie(String(appel.input?.task_id ?? appel.input?.shell_id ?? ""), "cancelled");
    if (u.status === "completed" || u.status === "failed") this.appels.delete(u.toolCallId);
  }

  private nait(o: { id: string; toolCallId: string; suivie: boolean; titre?: string; sortie?: string; arretable?: true; surveillance?: true }): void {
    const input = this.appels.get(o.toolCallId)?.input;
    const command = court(String(input?.command ?? ""), DETAIL_MAX);
    const c: CommandeFond = { id: o.id, toolCallId: o.toolCallId, title: court(mot(input?.description) ?? o.titre ?? (command || "Commande"), 200), command, state: "running", suivie: o.suivie, startedAt: Date.now(), ...(o.sortie ? { sortie: o.sortie } : {}), ...(o.arretable ? { arretable: true } : {}), ...(o.surveillance ? { surveillance: true } : {}) };
    this.fond.set(o.id, c);
    this.emettre("background_command", { ...c });
    this.change();
  }

  private preciser(id: string, plus: { sortie?: string; arretable?: true; suivie?: true; surveillance?: true }): void {
    const c = this.fond.get(id);
    if (!c) return;
    const n: CommandeFond = { ...c, ...Object.fromEntries(Object.entries(plus).filter(([, v]) => v !== undefined)) };
    if (JSON.stringify(n) === JSON.stringify(c)) return;
    this.fond.set(id, n);
    this.emettre("background_command", { ...n });
  }

  /**
   * Une tâche de fond telle que le connecteur la suit : commande, surveillance ou enchaînement. Son identifiant est celui
   * de la commande, et elle s'arrête seule par « _session/async_task/stop » (mesuré le 30/12/2026, 0.120.1).
   */
  private tache(u: any): void {
    const id = mot(u.asyncTaskId);
    if (!id) return;
    if (u.sessionUpdate === "async_task_spawned") {
      if (u.taskType === "turn") {
        // Un tour que Claude ouvre seul : le fil en montre les gestes, l'état de la session dit qu'il travaille.
        this.toursSeuls.add(id);
        return this.tourSeul(true);
      }
      const arretable = u.canStop === true ? (true as const) : undefined;
      const surveillance = u.taskType === "monitor" ? (true as const) : undefined;
      if (this.fond.has(id)) this.preciser(id, { suivie: true, arretable, surveillance, sortie: mot(u.outputFilePath) });
      else this.nait({ id, toolCallId: mot(u.toolCallId) ?? id, suivie: true, titre: mot(u.name), sortie: mot(u.outputFilePath), arretable, surveillance });
    } else if (u.sessionUpdate === "async_task_progress") this.preciser(id, { sortie: mot(u.outputFilePath) });
    else if (u.sessionUpdate === "async_task_state_update") {
      const fin: EtatParallele | undefined = u.state === "completed" ? "done" : u.state === "failed" ? "failed" : u.state === "stopped" ? "cancelled" : undefined;
      if (!fin) return;
      if (!this.toursSeuls.delete(id)) return this.commandeFinie(id, fin, codeDit(mot(u.summary) ?? ""));
      if (!this.enTourSeul()) this.tourSeul(false);
    }
  }

  /** L'humain demande l'arrêt d'une commande : vrai s'il y en a une à arrêter, que son agent sait arrêter. */
  demanderArretCommande(id: string): boolean {
    const c = this.fond.get(id);
    if (!c?.arretable || !vivant(c.state)) return false;
    this.demandees.add(id);
    return true;
  }

  /** Le nom de ce que l'agent mène en parallèle, sous-agent ou commande. */
  titre(id: string): string | undefined {
    return this.fond.get(id)?.title ?? this.agents.get(id)?.etat.title;
  }

  /** L'arrêt a échoué : si elle finit plus tard, ce ne sera pas de son fait. */
  arretRefuse(id: string): void {
    this.demandees.delete(id);
  }

  private readonly demandees = new Set<string>();

  commandeFinie(id: string, state: EtatParallele, code?: number): void {
    const c = this.fond.get(id);
    if (!c) return;
    if (!vivant(c.state)) {
      // Deux sources disent sa fin ; le code n'est parfois que dans la seconde.
      if (code === undefined || c.code !== undefined || c.state !== state) return;
      this.fond.set(id, { ...c, code });
      return this.emettre("background_command", { ...c, code });
    }
    const n: CommandeFond = { ...c, state, endedAt: Date.now(), ...(code !== undefined ? { code } : {}), ...(state === "cancelled" && this.demandees.delete(id) ? { parToi: true } : {}) };
    this.fond.set(id, n);
    this.emettre("background_command", { ...n });
    this.change();
  }

  // ── les fins qui viennent d'ailleurs ──────────────────────────────────

  /** L'humain demande l'arrêt : vrai s'il y a quelque chose à arrêter. */
  demanderArret(id: string): boolean {
    const a = this.agents.get(id);
    if (!a || !vivant(a.etat.state)) return false;
    a.demande = true;
    return true;
  }

  /** L'arrêt demandé est resté sans réponse. */
  arreteSansReponse(id: string): void {
    const a = this.agents.get(id);
    if (a) this.finir(a, "cancelled");
  }

  /** L'agent s'éteint : tout ce qu'il menait s'arrête avec lui. */
  couper(): void {
    this.toursSeuls.clear();
    for (const a of this.agents.values()) this.finir(a, "lost");
    for (const c of this.fond.values()) this.commandeFinie(c.id, "lost");
  }
}

// ── la fin d'une commande en arrière-plan ───────────────────────────────

/** Le code rendu, lu dans la phrase de fin de Claude Code. */
function codeDit(phrase: string): number | undefined {
  const n = /exit code (-?\d+)/.exec(phrase)?.[1];
  return n === undefined ? undefined : Number(n);
}

export type FinCommande = { id: string; state: EtatParallele; code?: number };

/**
 * Les fins que Claude Code inscrit dans son journal, à la seconde, même pendant un tour : une ligne « queue-operation »
 * qui porte `<task-notification>` (relevé le 29/12/2026, 2.1.355). Le protocole, lui, n'en dit rien.
 */
export function finsDeCommandes(lignes: string): FinCommande[] {
  const out: FinCommande[] = [];
  for (const l of lignes.split("\n")) {
    if (!l.includes("<task-notification>") || !l.includes('"queue-operation"')) continue;
    let e: { type?: unknown; content?: unknown };
    try {
      e = JSON.parse(l);
    } catch {
      continue;
    }
    if (e.type !== "queue-operation" || typeof e.content !== "string") continue;
    const lu = (b: string) => new RegExp(`<${b}>([^<]*)</${b}>`).exec(e.content as string)?.[1]?.trim();
    const id = lu("task-id");
    const s = lu("status");
    if (!id || !s) continue;
    const code = codeDit(lu("summary") ?? "");
    out.push({ id, state: s === "completed" ? "done" : s === "failed" ? "failed" : "cancelled", ...(code !== undefined ? { code } : {}) });
  }
  return out;
}

const LECTURE_MAX = 8 * 1024 * 1024;

/** Lit les lignes entières ajoutées à un fichier depuis `de` ; rend aussi où reprendre. */
export function lireSuite(path: string, de: number, taille: number): { lignes: string; a: number } {
  if (taille <= de) return { lignes: "", a: taille };
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(Math.min(taille - de, LECTURE_MAX));
    const n = readSync(fd, buf, 0, buf.length, de);
    const fin = buf.lastIndexOf(10, n - 1);
    // Une ligne plus longue que la lecture ne porte aucune fin de commande : on la saute.
    if (fin < 0) return { lignes: "", a: n === LECTURE_MAX ? de + n : de };
    return { lignes: buf.toString("utf8", 0, fin), a: de + fin + 1 };
  } finally {
    closeSync(fd);
  }
}

const SORTIE_MAX = 64 * 1024;

/**
 * La fin de ce qu'une commande a écrit. Le chemin vient de l'agent : seul passe le fichier de CETTE commande, dans un
 * dossier « tasks » sous le dossier temporaire de Claude, liens résolus. `null` : rien à lire.
 */
export function lireSortie(c: Pick<CommandeFond, "id" | "sortie">, temp = tmpdir()): { texte: string; coupee: boolean } | null {
  if (!c.sortie || !/^[\w-]+$/.test(c.id)) return null;
  try {
    const reel = realpathSync.native(c.sortie);
    const base = realpathSync.native(join(temp, "claude")) + sep;
    if (!reel.toLowerCase().startsWith(base.toLowerCase()) || basename(reel) !== `${c.id}.output` || basename(dirname(reel)) !== "tasks") return null;
    const fd = openSync(reel, "r");
    try {
      const taille = fstatSync(fd).size;
      const buf = Buffer.alloc(Math.min(taille, SORTIE_MAX));
      const n = readSync(fd, buf, 0, buf.length, taille - buf.length);
      let texte = buf.toString("utf8", 0, n);
      const coupee = taille > SORTIE_MAX;
      if (coupee) texte = texte.slice(texte.indexOf("\n") + 1);
      return { texte, coupee };
    } finally {
      closeSync(fd);
    }
  } catch {
    return null; // Claude l'a déjà effacé, ou il n'a jamais existé
  }
}
