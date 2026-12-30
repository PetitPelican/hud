// Les agents Claude ouverts hors de HUD (dans un terminal, pilotés par l'app Claude) : HUD les suit
// en direct et leur parle, sans jamais lancer un deuxième Claude sur la même conversation.
//
// Claude Code publie lui-même, par processus, une fiche `<config>/sessions/<pid>.json` (conversation,
// dossier, état, volet tmux), et écrit son fil dans `<config>/projects/…/<conversation>.jsonl`. Relevé
// le 23/12/2026 (2.1.355), sans contrat public : ce qui manque ou change se lit comme une absence.
// Rien ne tourne en boucle : le système prévient quand une fiche ou un fil change.
import { execFile } from "node:child_process";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync, watch, type FSWatcher } from "node:fs";
import { open } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { separerAvis } from "../../../packages/protocol/src/avis.ts";
import { noticeTag, Question, type QuestionAnswer, type SessionStatus } from "../../../packages/protocol/src/index.ts";
import { discoverClaudeConfigDirs } from "./accountProfiles.ts";
import { extractClaudeText, findTranscriptFile, readTranscriptTail } from "./claudeapp.ts";
import { fromUpdate, type Draft } from "./normalize.ts";
import { answerDialog, choiceOpen, permissionDialog, sansNom, type Demande, type PlanOf } from "./demandeTerminal.ts";
import { pickAnswers, pickMode, pickModel, type Volet } from "./reglagesTerminal.ts";
import { Taches, type Tache } from "./taches.ts";

export type Dehors = {
  conversation: string;
  pid: number;
  name: string;
  cwd: string;
  status: SessionStatus;
  /** La fiche dit « shell » : tour fini, un programme reste allumé en fond. */
  background: boolean;
  /** Quand ce processus s'est ouvert : rien de ce qui a été lancé avant ne tourne encore. */
  startedAt: number;
  /** « session:@fenêtre.%volet », ou `null` : on peut le suivre, pas lui écrire. */
  tmux: string | null;
  /** Le dossier des conversations de son compte. */
  projects: string;
};

function vivant(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Les plans du compte de cet agent : la fenêtre n'en montre que le début. Un seul fichier doit porter cette fin. */
const plans = (d: Dehors): PlanOf => (fin) => {
  try {
    const dir = join(d.projects, "..", "plans");
    const found = readdirSync(dir).filter((f) => f.endsWith(fin));
    return found.length === 1 ? readFileSync(join(dir, found[0]!), "utf8") : null;
  } catch {
    return null;
  }
};

function etat(status: unknown, waitingFor: unknown): SessionStatus {
  if (status === "waiting") return /permission|approv/i.test(String(waitingFor ?? "")) ? "waiting_permission" : "waiting_question";
  // « shell » : tour fini, un programme reste allumé en fond. L'agent attend à son invite, la file peut partir.
  return status === "idle" || status === "shell" ? "idle" : "running";
}

/** Les Claude ouverts à la main sur cette machine. Ceux que HUD lance lui-même (par le connecteur) n'en sont pas. */
export function readOutside(configDirs: string[], alive: (pid: number) => boolean = vivant): Dehors[] {
  const seen = new Set<string>();
  const out: Dehors[] = [];
  for (const config of configDirs) {
    let dir: string;
    let files: string[];
    try {
      dir = realpathSync(join(config, "sessions"));
      if (seen.has(dir)) continue; // deux comptes qui partagent leurs fiches
      seen.add(dir);
      files = readdirSync(dir).filter((f) => /^\d+\.json$/.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      let d: any;
      try {
        d = JSON.parse(readFileSync(join(dir, f), "utf8"));
      } catch {
        continue; // en cours d'écriture : le prochain signal la relira
      }
      if (d?.kind !== "interactive" || d.entrypoint !== "cli" || typeof d.sessionId !== "string" || typeof d.cwd !== "string" || !Number.isInteger(d.pid) || !alive(d.pid)) continue;
      out.push({
        conversation: d.sessionId,
        pid: d.pid,
        name: typeof d.name === "string" && d.name ? d.name : (d.cwd.split(/[\\/]/).pop() ?? "Claude"),
        cwd: d.cwd,
        status: etat(d.status, d.waitingFor),
        background: d.status === "shell",
        startedAt: typeof d.startedAt === "number" ? d.startedAt : 0,
        tmux: typeof d.tmux === "string" && /^.+:@\d+\.%\d+$/.test(d.tmux) ? d.tmux : null,
        projects: join(config, "projects"),
      });
    }
  }
  return out;
}

// ── le fil : une ligne du journal de Claude Code → ce que l'écran affiche ──

const KIND: Record<string, string> = { Read: "read", Edit: "edit", MultiEdit: "edit", Write: "edit", NotebookEdit: "edit", Bash: "execute", Grep: "search", Glob: "search", WebFetch: "fetch", WebSearch: "fetch", Task: "think", Agent: "think" };

/** La première image d'un résultat de geste, relue dans le journal : HUD n'en garde pas de copie. */
export async function toolImage(path: string, call: string, block = 8 << 20): Promise<{ type: string; data: Buffer } | null> {
  if (!/^[\w-]+$/.test(call)) return null;
  const mark = Buffer.from(`"tool_use_id":"${call}"`);
  const file = await open(path, "r");
  try {
    // Depuis la fin, par morceaux : un journal dépasse le gigaoctet, trop pour être lu d'un bloc,
    // et l'image demandée est presque toujours récente.
    let at = (await file.stat()).size;
    let head: Buffer<ArrayBufferLike> = Buffer.alloc(0); // la fin d'une ligne dont le début reste à lire
    while (at > 0) {
      const size = Math.min(block, at);
      at -= size;
      const chunk = Buffer.alloc(size);
      await file.read(chunk, 0, size, at);
      const data = Buffer.concat([chunk, head]);
      const first = at > 0 ? data.indexOf(10) : -1;
      if (at > 0 && first < 0) {
        head = data;
        continue;
      }
      head = data.subarray(0, at > 0 ? first : 0);
      const lines = data.subarray(first + 1);
      for (let i = lines.lastIndexOf(mark); i >= 0; ) {
        const from = lines.lastIndexOf(10, i) + 1;
        const to = lines.indexOf(10, i);
        const image = imageIn(lines.toString("utf8", from, to < 0 ? lines.length : to), call);
        if (image) return image;
        i = from > 0 ? lines.lastIndexOf(mark, from - 1) : -1;
      }
    }
    return null;
  } finally {
    await file.close();
  }
}

function imageIn(line: string, call: string): { type: string; data: Buffer } | null {
  try {
    const result = JSON.parse(line).message?.content?.find((b: any) => b?.type === "tool_result" && b.tool_use_id === call);
    const source = Array.isArray(result?.content) ? result.content.find((c: any) => c?.type === "image")?.source : null;
    if (source?.type === "base64" && /^image\/(png|jpeg|gif|webp)$/.test(source.media_type) && typeof source.data === "string") return { type: source.media_type, data: Buffer.from(source.data, "base64") };
  } catch {
    /* une ligne coupée */
  }
  return null;
}

function geste(b: any): unknown {
  const i = b.input ?? {};
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const path = s(i.file_path) || s(i.notebook_path) || s(i.path);
  if (b.name === "TodoWrite" && Array.isArray(i.todos)) return { sessionUpdate: "plan", entries: i.todos };
  const title =
    b.name === "Bash" ? s(i.command)
    : b.name === "AskUserQuestion" ? `Question : ${s(i.questions?.[0]?.question)}`
    : KIND[b.name] === "think" ? s(i.description)
    : `${b.name} ${path || s(i.pattern) || s(i.url) || s(i.query)}`.trim();
  const diff =
    b.name === "Edit" && path ? [{ type: "diff", path, oldText: s(i.old_string), newText: s(i.new_string) }]
    : b.name === "Write" && path ? [{ type: "diff", path, oldText: null, newText: s(i.content) }]
    : undefined;
  return { sessionUpdate: "tool_call", toolCallId: b.id, name: b.name, title: title || b.name, kind: KIND[b.name] ?? "other", status: "in_progress", rawInput: i, content: diff };
}

/** Ce que l'humain a écrit, sans l'habillage que Claude Code met autour d'un long collage ni sa mention d'interruption. */
const ecrit = (content: unknown) =>
  extractClaudeText(content)
    .replace(/<\/?pasted_content(?: id="[^"]*")?>\n?/g, "")
    .replace(/^\[Request interrupted by user[^\]]*\]$/, "")
    .trim();

export type Ligne = { at: number; drafts: Draft[] };

/** Ce que le journal dit des réglages en cours : le mode, et le modèle et l'effort du dernier tour. */
export type Reglages = { mode?: string; model?: string; effort?: string };

export function readSettings(text: string): Reglages {
  const out: Reglages = {};
  for (const line of text.split("\n")) {
    if (!line.includes('"permissionMode"') && !line.includes('"model"')) continue;
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e?.isSidechain === true) continue;
    if (typeof e?.permissionMode === "string") out.mode = e.permissionMode;
    if (e?.type !== "assistant" || typeof e.message?.model !== "string" || e.message.model.startsWith("<")) continue;
    out.model = e.message.model;
    if (typeof e.effort === "string") out.effort = e.effort;
    else delete out.effort;
  }
  return out;
}

/** La question qu'un agent ouvert ailleurs a posée et qui n'a pas encore sa réponse dans le journal. */
export function openQuestion(text: string): { id: string; questions: Question[] } | null {
  let open: { id: string; questions: Question[] } | null = null;
  for (const line of text.split("\n")) {
    if (!line.includes('"AskUserQuestion"') && !(open && line.includes(open.id))) continue;
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const blocks = e?.isSidechain !== true && Array.isArray(e?.message?.content) ? e.message.content : [];
    for (const b of blocks) {
      if (b?.type === "tool_use" && b.name === "AskUserQuestion") {
        const questions = Question.array().min(1).max(12).safeParse(b.input?.questions);
        open = questions.success ? { id: b.id, questions: questions.data } : null;
      } else if (b?.type === "tool_result" && b.tool_use_id === open?.id) open = null;
    }
  }
  return open;
}

/** Lit une ligne du journal ; `null` si elle ne se montre pas (réglages, sous-agents, messages pour le modèle seul). */
export function readLine(line: string): Ligne | null {
  let e: any;
  try {
    e = JSON.parse(line);
  } catch {
    return null;
  }
  // Un message de l'humain écrit pendant que l'agent travaille se note à part, quand l'agent le lit.
  const a = e?.type === "attachment" ? e.attachment : null;
  if (a?.type === "queued_command" && a.commandMode === "prompt" && a.origin?.kind === "human" && e.isSidechain !== true) {
    const { avis, reste: text } = separerAvis(ecrit(a.prompt) ?? "");
    const at = Date.parse(a.timestamp ?? e.timestamp);
    if (!text || noticeTag(text) !== null) return null;
    const drafts: Draft[] = [{ type: "user_message", payload: { text } }];
    if (avis) drafts.push({ type: "history", payload: { role: "notice", text: avis } });
    return { at: Number.isFinite(at) ? at : 0, drafts };
  }
  if ((e?.type !== "user" && e?.type !== "assistant") || e.isMeta === true || e.isSidechain === true || e.isCompactSummary === true) return null;
  const at = Date.parse(e.timestamp);
  const content = e.message?.content;
  const drafts: Draft[] = [];
  const blocks: any[] = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
  if (e.type === "assistant") {
    for (const b of blocks) {
      // Claude Code écrit ses propres pannes (limite du forfait, API) comme une réponse : ce sont des erreurs.
      if (b?.type === "text" && e.isApiErrorMessage === true) drafts.push({ type: "error", payload: { message: b.text } });
      else if (b?.type === "text") drafts.push(...fromUpdate({ sessionUpdate: "agent_message_chunk", content: b, messageId: e.message?.id ?? e.uuid }));
      else if (b?.type === "thinking" && b.thinking) drafts.push(...fromUpdate({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: b.thinking } }));
      else if (b?.type === "tool_use") drafts.push(...fromUpdate(geste(b)));
    }
  } else {
    for (const b of blocks)
      if (b?.type === "tool_result") {
        const output = extractClaudeText(b.content);
        drafts.push(...fromUpdate({ sessionUpdate: "tool_call_update", toolCallId: b.tool_use_id, status: b.is_error ? "failed" : "completed", ...(output ? { rawOutput: output } : {}) }));
      }
    const { avis, reste: text } = separerAvis(ecrit(content) ?? "");
    const tag = text ? noticeTag(text) : "silent";
    if (tag === null) drafts.push({ type: "user_message", payload: { text } });
    else if (tag !== "silent") drafts.push({ type: "history", payload: { role: "notice", text } });
    if (avis) drafts.push({ type: "history", payload: { role: "notice", text: avis } });
  }
  if (!drafts.length) return null;
  return { at: Number.isFinite(at) ? at : 0, drafts };
}

/** Les messages (sans les gestes) écrits après un moment : ce que HUD a manqué avant de suivre. */
export function missedMessages(text: string, since: number, max = 300): { role: "user" | "assistant" | "notice"; text: string }[] {
  const out: { role: "user" | "assistant" | "notice"; text: string }[] = [];
  for (const line of text.split("\n")) {
    const l = line ? readLine(line) : null;
    if (!l || l.at <= since) continue;
    for (const d of l.drafts) {
      const p = d.payload as any;
      const role = d.type === "user_message" ? "user" : d.type === "assistant_text_delta" || d.type === "error" ? "assistant" : d.type === "history" ? "notice" : null;
      const text: string = p.text ?? p.message;
      if (role) out.push({ role, text: text.length > 20_000 ? text.slice(0, 20_000) + " […]" : text });
    }
  }
  return out.slice(-max);
}

// ── écrire dans le terminal de l'agent ──

/** « -u » : sans réglage de langue (service lancé par launchd), tmux rend les tabulations et les « ❯ » en « _ ». */
const UTF8 = "-u";

const run = (cmd: string, args: string[], input?: string) =>
  new Promise<string>((ok, ko) => {
    const p = execFile(cmd, args, { timeout: 5000 }, (e, out) => (e ? ko(e) : ok(out)));
    if (input !== undefined) p.stdin!.end(input);
  });

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Ce qui se colle : ni séquence d'échappement (elle sortirait du collage), ni « ! » en tête (il ouvrirait un shell). */
export function pasteable(text: string): string {
  const t = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "").trim();
  return t.startsWith("!") ? " " + t : t;
}

export class Terminal {
  private readonly tmux: string;
  private readonly sockets: string;

  constructor(tmux = "tmux", sockets = join(process.env.TMUX_TMPDIR || (existsSync("/tmp") ? "/tmp" : tmpdir()), `tmux-${process.getuid?.() ?? 0}`)) {
    this.tmux = tmux;
    this.sockets = sockets;
  }

  /** Le volet de cet agent, vérifié : même nom de session, et l'agent tourne bien dedans. */
  private async pane(d: Dehors): Promise<{ socket: string; id: string }> {
    const m = /^(.+):@\d+\.(%\d+)$/.exec(d.tmux ?? "");
    if (!m) throw new Error("cet agent n'est pas dans un terminal que HUD peut joindre : écris-lui dans l'app Claude");
    const parents = new Set<number>();
    for (let pid = d.pid, i = 0; pid > 1 && i < 12; i++) {
      parents.add(pid);
      pid = Number((await run("ps", ["-o", "ppid=", "-p", String(pid)]).catch(() => "0")).trim());
    }
    for (const name of existsSync(this.sockets) ? readdirSync(this.sockets) : []) {
      const socket = join(this.sockets, name);
      const list = await run(this.tmux, [UTF8, "-S", socket, "list-panes", "-a", "-F", "#{pane_id}\t#{pane_pid}\t#{session_name}"]).catch(() => "");
      for (const l of list.split("\n")) {
        const [id, pid, session] = l.split("\t");
        if (id === m[2] && session === m[1] && parents.has(Number(pid))) return { socket, id: id! };
      }
    }
    throw new Error("le terminal de cet agent est introuvable : écris-lui dans l'app Claude");
  }

  /** Un geste à la fois : un message collé au milieu d'un choix dans une liste le validerait. */
  private turn: Promise<unknown> = Promise.resolve();

  private queue<T>(act: () => Promise<T>): Promise<T> {
    const next = this.turn.then(act, act);
    this.turn = next.catch(() => {});
    return next;
  }

  private async volet(d: Dehors): Promise<Volet> {
    const { socket, id } = await this.pane(d);
    const t = (...args: string[]) => run(this.tmux, [UTF8, "-S", socket, ...args]);
    if ((await t("display-message", "-p", "-t", id, "#{pane_in_mode}")).trim() === "1") await t("send-keys", "-t", id, "-X", "cancel");
    // Claude Code rogne une demande plus haute que la fenêtre. Sans personne devant ce terminal, HUD l'agrandit,
    // puis rend sa taille à l'automatique : elle tient jusqu'à ce que quelqu'un s'y branche.
    if (choiceOpen(sansNom(await t("capture-pane", "-p", "-t", id)))) {
      const [branches, lignes] = (await t("display-message", "-p", "-t", id, "#{session_attached} #{window_height}")).trim().split(" ").map(Number);
      if (!branches && lignes! < 200) {
        await t("resize-window", "-t", id, "-x", "160", "-y", "200");
        await t("set-option", "-w", "-u", "-t", id, "window-size");
        await pause(800); // le temps qu'il redessine
      }
    }
    return {
      screen: async () => sansNom(await t("capture-pane", "-p", "-t", id)),
      type: async (text) => void (await t("send-keys", "-t", id, "-l", "--", text)),
      key: async (name) => void (await t("send-keys", "-t", id, name)),
      wait: pause,
    };
  }

  model(d: Dehors, want: { model?: string; effort?: string }): Promise<void> {
    return this.queue(async () => pickModel(await this.volet(d), want));
  }

  mode(d: Dehors, mode: string): Promise<void> {
    return this.queue(async () => pickMode(await this.volet(d), mode));
  }

  answer(d: Dehors, questions: Question[], answers: QuestionAnswer[]): Promise<void> {
    return this.queue(async () => pickAnswers(await this.volet(d), questions, answers));
  }

  /** `ecarter` : une demande ouverte à l'écran est d'abord écartée (« Échap »), le message de l'humain passe devant. */
  send(d: Dehors, text: string, ecarter = false): Promise<void> {
    return this.queue(async () => {
      if (ecarter) await this.ecarter(await this.volet(d));
      await this.paste(d, text);
    });
  }

  /** Une demande qu'on ne reconnaît pas à l'écran n'est pas touchée : « Entrée » pourrait l'accepter. */
  private async ecarter(volet: Volet): Promise<void> {
    const ouverte = async () => {
      const screen = await volet.screen();
      return Boolean(permissionDialog(screen)) || choiceOpen(screen);
    };
    if (!(await ouverte())) throw new Error("sa demande n'est pas lisible dans son terminal : réponds-y, puis renvoie ton message");
    await volet.key("Escape");
    for (let i = 0; i < 20; i++) {
      await volet.wait(250);
      if (!(await ouverte())) return volet.wait(500); // le temps que la saisie revienne
    }
    throw new Error("sa demande ne se ferme pas : réponds-y, puis renvoie ton message");
  }

  /** La demande d'autorisation à l'écran, ou `null`. */
  permission(d: Dehors): Promise<Demande | null> {
    return this.queue(async () => permissionDialog(await (await this.volet(d)).screen(), plans(d)));
  }

  decide(d: Dehors, key: string, optionId: string): Promise<void> {
    return this.queue(async () => answerDialog(await this.volet(d), key, optionId, plans(d)));
  }

  private async paste(d: Dehors, text: string): Promise<void> {
    const { socket, id } = await this.pane(d);
    const t = (...args: string[]) => run(this.tmux, [UTF8, "-S", socket, ...args]);
    // Le volet qu'on relisait vers le haut n'écoute pas la frappe : on en sort d'abord.
    if ((await t("display-message", "-p", "-t", id, "#{pane_in_mode}")).trim() === "1") await t("send-keys", "-t", id, "-X", "cancel");
    // La fiche peut avoir un temps de retard : devant une demande, « Entrée » l'accepterait.
    const screen = await t("capture-pane", "-p", "-t", id);
    if (permissionDialog(screen) || choiceOpen(screen)) throw new Error("cet agent attend ton autorisation : réponds-y d'abord");
    const buffer = `hud-${process.pid}-${Date.now()}`;
    await run(this.tmux, [UTF8, "-S", socket, "load-buffer", "-b", buffer, "-"], pasteable(text));
    await t("paste-buffer", "-p", "-r", "-d", "-b", buffer, "-t", id);
    await pause(300); // le temps que l'écran de Claude range le collage, sinon « Entrée » en fait partie
    await t("send-keys", "-t", id, "Enter");
  }

  /**
   * Fait sortir l'agent de son terminal, et rend la main quand son Claude est mort. La commande est tapée
   * puis relue : un texte commencé au clavier partirait avec elle, devant une demande « Entrée » l'accepterait.
   */
  exit(d: Dehors, patience = 15_000): Promise<void> {
    return this.queue(async () => {
      const volet = await this.volet(d);
      const screen = await volet.screen();
      if (permissionDialog(screen) || choiceOpen(screen)) throw new Error("cet agent attend une réponse : donne-la d'abord");
      const command = "/exit";
      await volet.type(command);
      await volet.wait(700);
      if (!/^\s*❯\s+\/exit\s*$/m.test(await volet.screen())) {
        for (let i = 0; i < command.length; i++) await volet.key("BSpace");
        throw new Error("du texte attend dans son terminal : efface-le dans l'app Claude, puis recommence");
      }
      await volet.key("Enter");
      for (let waited = 0; vivant(d.pid); waited += 300) {
        if (waited >= patience) throw new Error("il ne s'est pas fermé : ferme-le dans l'app Claude, puis recommence");
        await volet.wait(300);
      }
    });
  }

  async interrupt(d: Dehors): Promise<void> {
    const { socket, id } = await this.pane(d);
    await run(this.tmux, [UTF8, "-S", socket, "send-keys", "-t", id, "Escape"]);
  }
}

// ── le suivi ──

/** Ce que le suivi demande au gestionnaire de sessions. */
export type Hote = {
  adoptOutside(d: Dehors, others: Set<string>): string | null;
  setOutside(id: string, d: Dehors | null): boolean;
  lastEventAt(id: string): number;
  hydrate(id: string): boolean;
  feed(id: string, drafts: Draft[]): void;
  settings(id: string, s: Reglages): void;
  asking(id: string, q: { id: string; questions: Question[] } | null): void;
  /** Il attend (ou n'attend plus) une autorisation à son écran. */
  permitting(id: string, waiting: boolean): void;
  tasks(id: string, list: Tache[]): void;
};

type Suivie = { d: Dehors; file: string | null; offset: number; watcher: FSWatcher | null; timer: ReturnType<typeof setTimeout> | null; since: number; taches: Taches };

export class Suivi {
  private readonly hote: Hote;
  private readonly dirs: () => string[];
  private readonly alive: (pid: number) => boolean;
  private readonly followed = new Map<string, Suivie>();
  private watchers: FSWatcher[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(hote: Hote, o: { configDirs?: () => string[]; alive?: (pid: number) => boolean } = {}) {
    this.hote = hote;
    this.dirs = o.configDirs ?? (() => [join(homedir(), ".claude"), ...discoverClaudeConfigDirs().map((p) => p.configDir!)]);
    this.alive = o.alive ?? vivant;
  }

  start(): void {
    const seen = new Set<string>();
    for (const c of this.dirs()) {
      try {
        const dir = realpathSync(join(c, "sessions"));
        if (seen.has(dir)) continue;
        seen.add(dir);
        const w = watch(dir, () => this.soon());
        w.on("error", () => w.close());
        this.watchers.push(w);
      } catch {
        /* pas de Claude Code ici, ou une version qui ne publie pas ses fiches */
      }
    }
    this.scan();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    for (const w of this.watchers) w.close();
    for (const id of [...this.followed.keys()]) this.drop(id);
  }

  private soon(): void {
    if (this.stopped) return;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.scan();
    }, 250);
  }

  /** Relit les fiches : qui est ouvert, dans quel état, sur quelle conversation. */
  scan(): void {
    if (this.stopped) return;
    const found = readOutside(this.dirs(), this.alive);
    const open = new Set(found.map((d) => d.conversation));
    const kept = new Set<string>();
    for (const d of found) {
      const id = this.hote.adoptOutside(d, open);
      if (!id || kept.has(id)) continue;
      const had = this.followed.get(id);
      if (!this.hote.setOutside(id, d)) continue; // HUD y mène un tour : on ne s'en mêle pas
      kept.add(id);
      if (!had || had.d.conversation !== d.conversation) {
        if (had) this.unwatch(had);
        this.followed.set(id, this.open(id, d));
      } else {
        const before = had.d.status;
        const moved = before !== d.status || had.d.background !== d.background;
        if (had.d.pid !== d.pid) had.taches = new Taches(); // relancé : rien de l'ancien ne tourne plus
        had.d = d;
        if (before === "idle" && d.status !== "idle") had.since = Date.now();
        if (moved) this.read(id);
        if (before !== "idle" && d.status === "idle") this.hote.feed(id, [{ type: "turn_complete", payload: { stopReason: "end_turn", durationMs: Date.now() - had.since } }]);
      }
      this.tend(id);
      this.tell(id);
    }
    for (const id of [...this.followed.keys()]) if (!kept.has(id)) this.drop(id);
  }

  /** On commence à suivre : ce que HUD a manqué vient au fil, puis on ne lit plus que la suite. */
  private open(id: string, d: Dehors): Suivie {
    const file = findTranscriptFile(d.cwd, d.conversation, d.projects);
    const s: Suivie = { d, file, offset: file ? statSync(file).size : 0, watcher: null, timer: null, since: Date.now(), taches: new Taches() };
    if (file && (d.background || d.status !== "idle")) s.taches.load(file);
    const last = this.hote.lastEventAt(id);
    if (!this.hote.hydrate(id) && file) {
      const missed = missedMessages(readTranscriptTail(d.cwd, d.conversation, d.projects) ?? "", last);
      if (missed.length) this.hote.feed(id, missed.map((m) => ({ type: "history", payload: m })));
    }
    if (file) this.hote.settings(id, readSettings(readTranscriptTail(d.cwd, d.conversation, d.projects) ?? ""));
    return s;
  }

  /** Ce qui tourne en fond, d'après le journal, recoupé avec la fiche. */
  private tell(id: string): void {
    const s = this.followed.get(id);
    if (!s || this.stopped) return;
    if (s.d.status === "idle" && !s.d.background) s.taches.noShell();
    const list = s.taches.list().filter((t) => t.since >= s.d.startedAt);
    // La fiche affirme qu'un programme tourne : on le dit même sans savoir lequel.
    this.hote.tasks(id, s.d.background && !list.length ? [{ id: "?", kind: "shell", title: "Tâche de fond", since: s.since }] : list);
  }

  /** Le fil n'est surveillé que pendant que l'agent travaille. */
  private tend(id: string): void {
    const s = this.followed.get(id)!;
    this.ask(id);
    if (s.d.status === "idle") return this.unwatch(s);
    if (s.watcher) return;
    s.file ??= findTranscriptFile(s.d.cwd, s.d.conversation, s.d.projects);
    if (!s.file) return;
    try {
      s.watcher = watch(s.file, () => {
        s.timer ??= setTimeout(() => {
          s.timer = null;
          this.read(id);
        }, 300);
      });
      s.watcher.on("error", () => this.unwatch(s));
      // Machine chargée : la surveillance peut s'établir après les premières lignes. On relit une fois.
      setTimeout(() => {
        if (s.watcher) this.read(id);
      }, 1000).unref();
    } catch {
      /* le fichier vient de partir */
    }
  }

  /** La question à montrer : seulement tant que sa fiche dit qu'il attend. */
  private ask(id: string): void {
    const s = this.followed.get(id);
    if (!s || this.stopped) return;
    const waiting = s.d.status === "waiting_question";
    this.hote.asking(id, waiting ? openQuestion(readTranscriptTail(s.d.cwd, s.d.conversation, s.d.projects) ?? "") : null);
    this.hote.permitting(id, s.d.status === "waiting_permission");
  }

  private unwatch(s: Suivie): void {
    s.watcher?.close();
    s.watcher = null;
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
  }

  private drop(id: string): void {
    const s = this.followed.get(id);
    if (!s) return;
    if (!this.stopped) this.read(id);
    this.unwatch(s);
    this.followed.delete(id);
    if (!this.stopped) this.hote.setOutside(id, null);
  }

  /** Lit ce que l'agent a écrit depuis la dernière fois, à la ligne près. */
  private read(id: string): void {
    const s = this.followed.get(id);
    if (!s || this.stopped) return;
    s.file ??= findTranscriptFile(s.d.cwd, s.d.conversation, s.d.projects);
    if (!s.file) return;
    let raw: Buffer;
    try {
      const size = statSync(s.file).size;
      if (size < s.offset) s.offset = size; // réécrit plus court : on repart de sa fin
      if (size === s.offset) return;
      const fd = openSync(s.file, "r");
      try {
        raw = Buffer.alloc(size - s.offset);
        raw = raw.subarray(0, readSync(fd, raw, 0, raw.length, s.offset));
      } finally {
        closeSync(fd);
      }
    } catch {
      return;
    }
    const end = raw.lastIndexOf(10) + 1; // une ligne en cours d'écriture attend sa fin
    s.offset += end;
    const text = raw.subarray(0, end).toString("utf8");
    this.hote.settings(id, readSettings(text));
    for (const line of text.split("\n")) {
      if (!line) continue;
      s.taches.read(line);
      const l = readLine(line);
      if (l) this.hote.feed(id, l.drafts);
    }
    this.ask(id);
    this.tell(id);
  }
}
