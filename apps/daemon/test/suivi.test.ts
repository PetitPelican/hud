// Les agents ouverts dans un terminal : HUD montre leur vrai état et leur fil, leur écrit
// là-bas, et ne lance jamais un deuxième Claude sur leur conversation.
import { permissionDialog } from "../src/demandeTerminal.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import type { NormalizedEvent, SessionSummary } from "../../../packages/protocol/src/index.ts";
import { REDEMANDE, SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { missedMessages, pasteable, readLine, readOutside, Suivi, type Dehors , openQuestion, readSettings, Terminal, toolImage } from "../src/suivi.ts";

const CONV = "11111111-2222-4333-8444-555555555555";
let dir: string, config: string, work: string, transcript: string;
let store: Store, mgr: SessionManager, suivi: Suivi;
let events: NormalizedEvent[], seen: SessionSummary[], sent: string[], ecarter: boolean[], launched: number;

const line = (type: string, content: unknown, more: object = {}, at = Date.now()) => JSON.stringify({ type, timestamp: new Date(at).toISOString(), message: { role: type, content }, ...more }) + "\n";
const fiche = (o: object = {}) => writeFileSync(join(config, "sessions", "4242.json"), JSON.stringify({ pid: 4242, sessionId: CONV, cwd: work, name: "Vitrine", kind: "interactive", entrypoint: "cli", status: "idle", tmux: "vitrine:@1.%2", ...o }));
const texts = (type: string) => events.filter((e) => e.type === type).map((e: any) => e.payload.text);
async function until(ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`jamais venu : ${what}`);
}

let screen = "";
let onSend = () => {};
/** La bascule : Antigravity et Claude s'ouvrent pour de faux, et Claude note le compte avec lequel on le lance. */
let bascule = false;
let refus = "";
const compte = () => join(dir, "compte-lance");
const fauxAgent = () => {
  const w = join(dir, "faux.mjs");
  writeFileSync(w, `import { writeFileSync } from "node:fs";
    writeFileSync(${JSON.stringify(compte())}, process.env.CLAUDE_CONFIG_DIR ?? "(aucun)");
    process.env.FAKE_KNOWN = ${JSON.stringify(CONV)};
    await import(${JSON.stringify(new URL("./fake-agent.mjs", import.meta.url).href)});`);
  return { ok: true as const, cmd: { command: process.execPath, args: [w], env: { ...process.env, CLAUDE_CONFIG_DIR: "/le/compte/actif" } } };
};
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "cockpit-suivi-")));
  config = join(dir, "config");
  work = join(dir, "vitrine");
  mkdirSync(join(config, "sessions"), { recursive: true });
  mkdirSync(work);
  const p = join(config, "projects", work.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(p, { recursive: true });
  transcript = join(p, CONV + ".jsonl");
  writeFileSync(transcript, line("user", "bonjour") + line("assistant", [{ type: "text", text: "Prêt." }]));
  fiche();
  store = new Store(join(dir, "s.db"));
  events = [];
  seen = [];
  sent = [];
  ecarter = [];
  launched = 0;
  screen = "";
  onSend = () => {};
  bascule = false;
  refus = "";
  mgr = new SessionManager(store, {
    roots: [work],
    claudeProjectsDir: join(config, "projects"),
    attachmentsDir: join(dir, "Jean Dupont", "images"), // un nom d'utilisateur Windows porte souvent une espace
    filesDir: join(dir, "files"),
    command: () => {
      if (bascule) return fauxAgent();
      launched++;
      return { ok: false, reason: "un deuxième Claude a été lancé" };
    },
    terminal: {
      send: async (_d, t, e) => void (onSend(), sent.push(t), ecarter.push(Boolean(e))),
      interrupt: async () => void sent.push("ÉCHAP"),
      exit: async () => {
        if (refus) throw new Error(refus);
        sent.push("SORTIE");
        rmSync(join(config, "sessions", "4242.json"));
      },
      model: async (_d, w) => void sent.push(`MODÈLE ${w.model ?? "="} ${w.effort ?? "="}`),
      mode: async (_d, m) => void sent.push(`MODE ${m}`),
      answer: async (_d, _q, a) => void sent.push(`RÉPONSE ${JSON.stringify(a)}`),
      permission: async () => permissionDialog(screen),
      decide: async (_d, key, o) => void sent.push(`DÉCISION ${key} ${o}`),
    },
  });
  mgr.on("event", (e: NormalizedEvent) => events.push(e));
  mgr.on("session", (s: SessionSummary) => seen.push(s));
  suivi = new Suivi(mgr, { configDirs: () => [config], alive: () => true });
});
afterEach(async () => {
  suivi.stop();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Attend que l'agent ait rendu la main. */
async function repos(id: string): Promise<void> {
  const t0 = Date.now();
  while (mgr.get(id)!.status !== "idle") {
    assert.ok(Date.now() - t0 < 8000, "l'agent ne rend pas la main");
    await new Promise((r) => setTimeout(r, 10));
  }
}

test("un agent ouvert dans un terminal apparaît, avec sa conversation d'avant", () => {
  suivi.start();
  const [s] = mgr.list();
  assert.equal(s?.title, "Vitrine");
  assert.equal(s?.outside, true);
  assert.equal(s?.status, "idle");
  assert.deepEqual(texts("history"), ["bonjour", "Prêt."]);
});

test("il travaille, écrit, finit : HUD le montre au fur et à mesure", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  fiche({ status: "busy" });
  await until(() => mgr.get(id)!.status === "running", "au travail");
  appendFileSync(transcript, line("user", "lance les essais") + line("assistant", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test" } }]));
  await until(() => events.some((e) => e.type === "tool_use_start"), "le geste");
  // Une ligne écrite en deux fois ne se lit qu'entière.
  const answer = line("assistant", [{ type: "text", text: "Tout est vert, été compris." }]);
  appendFileSync(transcript, line("user", [{ type: "tool_result", tool_use_id: "t1", content: "ok" }]) + answer.slice(0, 60));
  await until(() => events.some((e: any) => e.type === "tool_use_update" && e.payload.status === "completed"), "le résultat");
  appendFileSync(transcript, answer.slice(60));
  fiche({ status: "idle" });
  await until(() => events.some((e) => e.type === "turn_complete"), "la fin");
  assert.deepEqual(texts("user_message"), ["lance les essais"]);
  assert.deepEqual(texts("assistant_text_delta"), ["Tout est vert, été compris."]);
  assert.equal(events.at(-1)?.type, "turn_complete");
  assert.equal(mgr.get(id)!.status, "idle");
  assert.equal(mgr.get(id)!.preview, "Tout est vert, été compris.");
  assert.equal(launched, 0);
});

test("deux messages de suite de l'agent ne se collent pas ; les morceaux d'un même message, si", async () => {
  suivi.start();
  fiche({ status: "busy" });
  await until(() => mgr.list()[0]!.status === "running", "au travail");
  const dit = (id: string, text: string) => line("assistant", [{ type: "text", text }], { message: { id, role: "assistant", content: [{ type: "text", text }] } });
  appendFileSync(transcript, dit("m1", "Le compte ") + dit("m1", "actif.") + dit("m2", "Fait."));
  await until(() => texts("assistant_text_delta").length === 3, "les textes");
  assert.equal(texts("assistant_text_delta").join(""), "Le compte actif.\n\nFait.");
  // Un geste les sépare déjà : rien n'est ajouté.
  appendFileSync(transcript, line("assistant", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }]) + dit("m3", "Vu."));
  await until(() => texts("assistant_text_delta").length === 4, "la suite");
  assert.equal(texts("assistant_text_delta").at(-1), "Vu.");
});

test("un agent ouvert dans un terminal garde son compte : c'est dit, jamais fait semblant", () => {
  suivi.start();
  const s = mgr.list()[0]!;
  const avant = store.getSetting("claudeDirs");
  assert.throws(() => mgr.choisirCompte(s.id, ""), /ouvert dans un terminal/);
  assert.deepEqual(mgr.changerComptes("tous", ""), { changes: 0, terminal: ["Vitrine"] });
  assert.deepEqual(store.getSetting("claudeDirs"), avant);
});

test("ce qui s'est dit pendant que HUD ne suivait pas vient au fil, une fois", () => {
  const row = store.createSession({ id: "a", provider: "claude", title: "Vitrine", cwd: work, origin: "cli:" + CONV, providerSessionId: CONV });
  store.appendEvent(row.id, "claude", "history", { role: "user", text: "bonjour" });
  const later = Date.now() + 1000;
  appendFileSync(transcript, line("user", "et la suite ?", {}, later) + line("assistant", [{ type: "text", text: "La voici." }], {}, later));
  suivi.start();
  assert.deepEqual(texts("history"), ["et la suite ?", "La voici."]);
  assert.equal(mgr.list().length, 1);
});

test("un message part dans le terminal, s'affiche une fois, et ne lance aucun Claude", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  await mgr.prompt(id, "où en es-tu ?", [], undefined, "c1");
  await mgr.prompt(id, "où en es-tu ?", [], undefined, "c1"); // le renvoi après une coupure
  assert.deepEqual(sent, ["où en es-tu ?"]);
  fiche({ status: "busy" });
  await until(() => mgr.get(id)!.status === "running", "au travail");
  appendFileSync(transcript, line("user", "où en es-tu ?") + line("assistant", [{ type: "text", text: "Presque." }]));
  await until(() => texts("assistant_text_delta").length > 0, "la réponse");
  assert.deepEqual(texts("user_message"), ["où en es-tu ?"]);
  mgr.cancel(id);
  assert.deepEqual(sent.at(-1), "ÉCHAP");
  assert.equal(launched, 0);
});

test("une image part par son chemin sur le disque", async () => {
  suivi.start();
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await mgr.prompt(mgr.list()[0]!.id, "regarde", [{ mimeType: "image/png", data: png, name: "a.png" } as any]);
  assert.match(sent[0]!, /^regarde\n.*images.*\.png$/);
});

test("un message avec une image ne revient pas une seconde fois sous la forme que le terminal lui donne", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await mgr.prompt(id, "regarde\n\nici", [{ mimeType: "image/png", data: png, name: "a.png" } as any]);
  fiche({ status: "busy" });
  await until(() => mgr.get(id)!.status === "running", "au travail");
  // Le terminal remplace le chemin collé par « [Image #n] », en tête.
  const written = [{ type: "text", text: "[Image #2] regarde\nici" }, { type: "image", source: {} }];
  appendFileSync(transcript, line("user", written) + line("assistant", [{ type: "text", text: "Vu." }]));
  await until(() => texts("assistant_text_delta").length > 0, "la réponse");
  assert.deepEqual(texts("user_message"), ["regarde\n\nici"]);
});

const busy = async (id: string) => {
  fiche({ status: "busy" });
  await until(() => mgr.get(id)!.status === "running", "au travail");
};
const queued = () => events.filter((e: any) => e.type === "message_queued").map((e: any) => e.payload);

test("il travaille : un message attend dans la file, et part dans son terminal à la fin du tour", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  await busy(id);
  await mgr.prompt(id, "puis ceci", [], undefined, "c1");
  await mgr.prompt(id, "et cela", [], undefined, "c2");
  assert.deepEqual(sent, []);
  assert.deepEqual(queued().map((q) => q.text), ["puis ceci", "et cela"]);
  fiche({ status: "idle" });
  await until(() => texts("user_message").length === 1, "le premier parti");
  assert.deepEqual(sent, ["puis ceci"]); // un à la fois : le suivant attend la fin de ce tour-là
  await busy(id);
  fiche({ status: "idle" });
  await until(() => sent.length === 2, "le second");
  assert.deepEqual(sent, ["puis ceci", "et cela"]);
  assert.equal(launched, 0);
});

// « shell » : le tour est fini, un programme reste allumé en fond. L'agent attend à son invite (mesuré le 24/12).
test("un programme laissé en fond ne retient pas la file : le tour est fini", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  await busy(id);
  await mgr.prompt(id, "la suite", [], undefined, "c3");
  fiche({ status: "shell" });
  await until(() => sent.length === 1, "parti");
  assert.deepEqual(sent, ["la suite"]);
  assert.equal(mgr.get(id)!.status, "idle");
});

test("« Envoyer maintenant » pousse le message dans son terminal sans l'interrompre", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  await busy(id);
  await mgr.prompt(id, "tout de suite");
  mgr.sendQueuedNow(id, queued()[0]!.queueId);
  await until(() => texts("user_message").length === 1, "parti");
  assert.deepEqual(sent, ["tout de suite"]);
  assert.equal(events.filter((e: any) => e.type === "message_unqueued" && e.payload.reason === "sent").length, 1);
});

test("son terminal se ferme avec des messages en attente : la file se met en pause, rien ne se lance", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  await busy(id);
  await mgr.prompt(id, "plus tard");
  rmSync(join(config, "sessions", "4242.json"));
  await until(() => !mgr.get(id)!.outside, "fermé");
  assert.equal((events.filter((e) => e.type === "queue_updated").at(-1) as any)?.payload.paused, true);
  assert.equal(launched, 0);
  assert.deepEqual(sent, []);
});

test("devant une demande ouverte dans le terminal, le message de l'humain passe devant : elle est écartée et sera redemandée", async () => {
  fiche({ status: "waiting", waitingFor: "permission prompt" });
  suivi.start();
  const s = mgr.list()[0]!;
  assert.equal(s.status, "waiting_permission");
  await mgr.prompt(s.id, "plus urgent");
  assert.deepEqual(sent, [`plus urgent\n${REDEMANDE}`]);
  assert.deepEqual(ecarter, [true]);
});

test("une autre session n'écrit pas dans son terminal, et ses réglages ne lancent pas de double", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  await assert.rejects(mgr.prompt(id, "fais ceci", [], { id: "x", title: "X", kind: "message" }), /seul l'humain/);
  await assert.rejects(mgr.setModel(id, "opus"), /modèle inconnu/);
  await assert.rejects(mgr.remove(id), /archive-le/);
  assert.deepEqual(sent, []);
  assert.equal(launched, 0);
});

test("archivé puis réveillé par un message, il est toujours joint dans son terminal", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  mgr.archive(id, true);
  suivi.scan();
  await mgr.prompt(id, "tu es là ?");
  assert.deepEqual(sent, ["tu es là ?"]);
  assert.equal(mgr.get(id)!.archived, false);
  assert.equal(launched, 0);
});

test("un agent suivi porte le nom que la machine lui donne, sauf s'il a été renommé dans HUD", () => {
  suivi.start();
  const [s] = mgr.list();
  fiche({ name: "Vitrine neuf" });
  suivi.scan();
  assert.equal(mgr.list()[0]!.title, "Vitrine neuf");
  mgr.rename(s!.id, "Mon nom à moi");
  fiche({ name: "Autre" });
  suivi.scan();
  assert.equal(mgr.list()[0]!.title, "Mon nom à moi");
});

test("une nouvelle conversation dans le même terminal continue sur la même session", () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  const next = "99999999-2222-4333-8444-555555555555";
  writeFileSync(transcript.replace(CONV, next), line("user", "on repart", {}, Date.now() + 1000));
  fiche({ sessionId: next });
  suivi.scan();
  assert.equal(mgr.list().length, 1);
  assert.equal(mgr.list()[0]!.id, id);
  assert.equal(texts("history").at(-1), "on repart");
});

test("terminal fermé : la session redevient ordinaire", () => {
  suivi.start();
  rmSync(join(config, "sessions", "4242.json"));
  suivi.scan();
  assert.equal(mgr.list()[0]!.outside, undefined);
});

test("seuls les Claude ouverts à la main sont suivis, dans les dossiers permis", () => {
  const write = (pid: number, o: object) => writeFileSync(join(config, "sessions", pid + ".json"), JSON.stringify({ pid, sessionId: CONV, cwd: work, kind: "interactive", entrypoint: "cli", status: "idle", ...o }));
  write(1, { entrypoint: "sdk-ts" });
  write(2, { kind: "bg" });
  writeFileSync(join(config, "sessions", "3.json"), "{ à moit");
  assert.deepEqual(readOutside([config, config], () => true).map((d) => d.pid), [4242]);
  assert.deepEqual(readOutside([config], () => false), []);
  const away: Dehors = { conversation: "z", pid: 1, name: "Z", cwd: dir, status: "idle", tmux: null, projects: "", background: false, startedAt: 0 };
  assert.equal(mgr.adoptOutside(away, new Set()), null);
});

test("les lignes du journal : ce qui se montre, ce qui se tait", () => {
  const types = (l: string) => readLine(l)?.drafts.map((d) => d.type) ?? null;
  assert.equal(types(line("user", "consigne interne", { isMeta: true })), null);
  assert.equal(types(line("assistant", [{ type: "text", text: "sous-agent" }], { isSidechain: true })), null);
  assert.equal(types("{ pas du json"), null);
  assert.deepEqual(types(line("user", "<command-name>/compact</command-name>")), ["history"]);
  assert.deepEqual(types(line("assistant", [{ type: "tool_use", id: "e", name: "Edit", input: { file_path: "/a", old_string: "x", new_string: "y" } }])), ["tool_use_start", "tool_use_update"]);
  const mid = (kind: string) => JSON.stringify({ type: "attachment", timestamp: new Date().toISOString(), attachment: { type: "queued_command", commandMode: "prompt", origin: { kind }, prompt: "attends" } });
  assert.deepEqual(readLine(mid("human"))?.drafts, [{ type: "user_message", payload: { text: "attends" } }]);
  assert.equal(readLine(mid("peer")), null);
  // Relevé dans un vrai Claude (2.1.356) : un long collage s'habille, une interruption se note comme un message.
  assert.deepEqual(readLine(line("user", '<pasted_content id="acb1">\nun long texte\n</pasted_content>'))?.drafts, [{ type: "user_message", payload: { text: "un long texte" } }]);
  assert.equal(readLine(line("user", [{ type: "text", text: "[Request interrupted by user]" }])), null);
  assert.equal(missedMessages(line("user", "vieux", {}, 1000), 2000).length, 0);
});

test("ce qui se colle ne peut ni sortir du collage ni ouvrir un shell", () => {
  assert.equal(pasteable("a\u001b[201~b\r\nc\u0003"), "a[201~b\nc");
  assert.equal(pasteable("!rm -rf x"), " !rm -rf x");
});

test("un agent suivi prend les modèles d'un Claude de HUD, et ses réglages passent par son terminal", async () => {
  const donor = store.createSession({ id: "donneur", provider: "claude", title: "Donneur", cwd: work });
  store.updateSession(donor.id, {
    models: [{ id: "opus", name: "Opus" }],
    modes: [{ id: "default", name: "Manual" }, { id: "bypassPermissions", name: "Bypass" }],
    options: [{ id: "effort", name: "Effort", value: "high", choices: [{ id: "low", name: "Low" }, { id: "high", name: "High" }] }],
    commands: [{ name: "compact", description: "" }],
  });
  suivi.start();
  const s = mgr.list().find((x) => x.outside)!;
  assert.deepEqual(s.models.map((m) => m.id), ["opus"]);
  assert.deepEqual(s.modes.map((m) => m.id), ["default"]);
  await mgr.setModel(s.id, "opus");
  await mgr.setOption(s.id, "effort", "low");
  await mgr.setMode(s.id, "default");
  assert.deepEqual(sent, ["MODÈLE Opus =", "MODÈLE = low", "MODE default"]);
  assert.equal(mgr.list().find((x) => x.id === s.id)!.options[0]!.value, "low");
  assert.equal(launched, 0);
});

test("le modèle du journal prend le nom de la liste, jamais son code", () => {
  const donor = store.createSession({ id: "donneur", provider: "claude", title: "Donneur", cwd: work });
  store.updateSession(donor.id, { models: [{ id: "sonnet", name: "Sonnet 5.6" }], commands: [{ name: "compact", description: "" }] });
  appendFileSync(transcript, line("assistant", [{ type: "text", text: "Oui." }], { message: { role: "assistant", model: "claude-sonnet-5-6", content: [] } }));
  suivi.start();
  assert.equal(mgr.list().find((x) => x.outside)!.model, "sonnet");
});

test("le journal dit le mode, le modèle et l'effort en cours", () => {
  const lines = [
    { type: "permission-mode", permissionMode: "plan" },
    { type: "assistant", effort: "low", message: { model: "claude-sonnet-5-6" } },
    { type: "assistant", isSidechain: true, message: { model: "claude-haiku-5-5" } },
    { type: "assistant", message: { model: "<synthetic>" } },
  ];
  assert.deepEqual(readSettings(lines.map((l) => JSON.stringify(l)).join("\n")), { mode: "plan", model: "claude-sonnet-5-6", effort: "low" });
});

const demande = { type: "assistant", message: { content: [{ type: "tool_use", id: "toolu_q1", name: "AskUserQuestion", input: { questions: [{ question: "Quelle couleur ?", header: "Couleur", options: [{ label: "Vert" }, { label: "Rouge" }] }] } }] } };
const reponse = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_q1", content: "Vert" }] } };

test("la question d'un agent suivi est ouverte tant que le journal n'en a pas la réponse", () => {
  assert.equal(openQuestion(JSON.stringify(demande))?.id, "toolu_q1");
  assert.equal(openQuestion([demande, reponse].map((l) => JSON.stringify(l)).join("\n")), null);
  assert.equal(openQuestion(JSON.stringify({ ...demande, isSidechain: true })), null);
});

test("répondre à un agent suivi passe par son terminal, et la question ne revient pas", async () => {
  suivi.start();
  const s = mgr.list().find((x) => x.outside)!;
  const q = openQuestion(JSON.stringify(demande))!;
  mgr.asking(s.id, q);
  mgr.asking(s.id, q);
  assert.equal(events.filter((e) => e.type === "question_request").length, 1);
  mgr.resolveQuestion(s.id, "toolu_q1", [{ selected: ["Rouge"] }]);
  assert.throws(() => mgr.resolveQuestion(s.id, "toolu_q1", [{ selected: ["Vert"] }]), /n'attend plus/);
  await new Promise((r) => setImmediate(r));
  mgr.asking(s.id, q);
  assert.deepEqual(sent, ['RÉPONSE [{"selected":["Rouge"]}]']);
  assert.equal(events.filter((e) => e.type === "question_request").length, 1);
  assert.equal(events.filter((e) => e.type === "question_resolved").length, 1);
});

test("une question à laquelle on répond dans l'app Claude quitte l'écran", () => {
  suivi.start();
  const s = mgr.list().find((x) => x.outside)!;
  mgr.asking(s.id, openQuestion(JSON.stringify(demande)));
  mgr.asking(s.id, null);
  assert.equal(events.filter((e) => e.type === "question_resolved").length, 1);
});

const filet = "─".repeat(100), tirets = "╌".repeat(100);
const dialogue = (cmd: string) => `${filet}\n Bash command\n Créer un fichier\n${tirets}\n ${cmd}\n${tirets}\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n esc to cancel`;
const demandes = () => events.filter((e) => e.type === "permission_request").map((e: any) => e.payload);
const resolues = () => events.filter((e) => e.type === "permission_resolved").map((e: any) => e.payload);

test("la demande d'autorisation d'un agent suivi s'ouvre une fois, et la réponse part à son clavier", async () => {
  screen = dialogue("touch a");
  fiche({ status: "waiting", waitingFor: "permission prompt" });
  suivi.start();
  const id = mgr.list()[0]!.id;
  await until(() => demandes().length === 1, "la demande");
  suivi.scan();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(demandes().length, 1);
  mgr.resolvePermission(id, demandes()[0].requestId, "0");
  await until(() => resolues().length === 1, "la réponse");
  assert.equal(sent[0], `DÉCISION ${demandes()[0].requestId.split("_")[1]} 0`);
  assert.equal(resolues()[0].outcome, "selected");
  assert.throws(() => mgr.resolvePermission(id, demandes()[0].requestId, "0"), /n'attend plus/);
});

test("une demande réglée ailleurs quitte l'écran, et la suivante la remplace", async () => {
  screen = dialogue("touch a");
  fiche({ status: "waiting", waitingFor: "permission prompt" });
  suivi.start();
  await until(() => demandes().length === 1, "la demande");
  screen = dialogue("touch b");
  suivi.scan();
  await until(() => demandes().length === 2, "la suivante");
  assert.deepEqual(resolues().map((r) => [r.requestId, r.outcome]), [[demandes()[0].requestId, "cancelled"]]);
  fiche({ status: "busy" });
  suivi.scan();
  assert.equal(resolues().length, 2);
});

const sansTmux = (() => { try { execFileSync("tmux", ["-V"]); return false; } catch { return "tmux absent"; } })();

// Le service est lancé par launchd, sans LANG : tmux rendait alors les tabulations et les « ❯ » en « _ ».
test("un service sans réglage de langue joint quand même le terminal, accents compris", { skip: sansTmux }, async () => {
  const sockets = mkdtempSync("/tmp/hud-t-");
  const socket = join(sockets, "s"), out = join(sockets, "recu");
  // « TMUX » aussi : lancé depuis un tmux, le client se croit en UTF-8 et cacherait le défaut.
  const avant = { LANG: process.env.LANG, LC_ALL: process.env.LC_ALL, LC_CTYPE: process.env.LC_CTYPE, TMUX: process.env.TMUX };
  for (const k of Object.keys(avant)) delete process.env[k];
  try {
    execFileSync("tmux", ["-u", "-S", socket, "-f", "/dev/null", "new-session", "-d", "-s", "agent", `cat > ${out}`]);
    const [id, pid] = execFileSync("tmux", ["-u", "-S", socket, "list-panes", "-a", "-F", "#{pane_id} #{pane_pid}"]).toString().trim().split(" ");
    const d = { pid: Number(pid), tmux: `agent:@0.${id}` } as Dehors;
    const terminal = new Terminal("tmux", sockets);
    await terminal.send(d, "héllo ❯ ça va");
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(readFileSync(out, "utf8"), "héllo ❯ ça va\n");
    assert.match(await (await (terminal as any).volet(d)).screen(), /héllo ❯ ça va/);
  } finally {
    try { execFileSync("tmux", ["-S", socket, "kill-server"]); } catch {}
    for (const [k, v] of Object.entries(avant)) if (v !== undefined) process.env[k] = v;
    rmSync(sockets, { recursive: true, force: true });
  }
});

// Claude Code rogne une demande plus haute que sa fenêtre : son haut n'est plus à l'écran (PO, 24/12, 53 × 23).
test("une demande qui ne tient pas dans la fenêtre : HUD agrandit le terminal pour la lire en entier", { skip: sansTmux }, async () => {
  const sockets = mkdtempSync("/tmp/hud-t-");
  const socket = join(sockets, "s"), faux = join(sockets, "claude.mjs");
  writeFileSync(faux, `
    const filet = "─".repeat(40), tirets = "╌".repeat(40);
    const haut = [filet, " Bash command", " Envoyer la branche", tirets, ...Array.from({ length: 30 }, (_, i) => " ligne " + i), tirets];
    const bas = [" Do you want to proceed?", " ❯ 1. Yes", "   2. No", "", " tab to amend · esc to cancel"];
    const dessine = () => process.stdout.write("\\x1b[2J\\x1b[3J\\x1b[H" + (process.stdout.rows > 45 ? [...haut, ...bas] : [...haut.slice(-8), ...bas]).join("\\n"));
    process.stdout.on("resize", dessine);
    dessine();
    setInterval(() => {}, 1000);
  `);
  const t = (...a: string[]) => execFileSync("tmux", ["-u", "-S", socket, ...a]).toString().trim();
  try {
    execFileSync("tmux", ["-u", "-S", socket, "-f", "/dev/null", "new-session", "-d", "-s", "agent", "-x", "53", "-y", "23", `${process.execPath} ${faux}`]);
    const [id, pid] = t("list-panes", "-a", "-F", "#{pane_id} #{pane_pid}").split(" ");
    await new Promise((r) => setTimeout(r, 500));
    const demande = await new Terminal("tmux", sockets).permission({ pid: Number(pid), tmux: `agent:@0.${id}`, projects: "" } as Dehors);
    assert.equal(demande?.title, "Bash command");
    assert.match(demande!.detail, /ligne 0\n/);
    assert.equal(t("show-options", "-wqv", "-t", id!, "window-size"), "", "la taille redevient automatique");
  } finally {
    try { execFileSync("tmux", ["-S", socket, "kill-server"]); } catch {}
    rmSync(sockets, { recursive: true, force: true });
  }
});

test("une image qu'il a regardée se relit dans son journal, même son terminal fermé", async () => {
  const png = Buffer.from("fausse image").toString("base64");
  appendFileSync(
    transcript,
    line("assistant", [{ type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "/t/a.png" } }]) +
      line("user", [{ type: "tool_result", tool_use_id: "toolu_1", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: png } }] }]) +
      line("user", [{ type: "tool_result", tool_use_id: "toolu_2", content: [{ type: "image", source: { type: "base64", media_type: "text/html", data: png } }] }]),
  );
  suivi.start();
  const id = mgr.list()[0]!.id;
  const image = await mgr.toolImage(id, "toolu_1");
  assert.deepEqual([image?.type, image?.data.toString()], ["image/png", "fausse image"]);
  assert.equal(await mgr.toolImage(id, "toolu_2"), null, "seules des images sont rendues");
  assert.equal(await mgr.toolImage(id, "toolu_9"), null);
  assert.equal(await mgr.toolImage(id, '" x'), null);
  assert.equal(await mgr.toolImage("inconnue", "toolu_1"), null);
  mgr.setOutside(id, null);
  assert.equal((await mgr.toolImage(id, "toolu_1"))?.type, "image/png");
});

test("une image se retrouve dans un gros journal, lu par morceaux depuis la fin", async () => {
  const data = Buffer.from("x".repeat(300)).toString("base64");
  appendFileSync(
    transcript,
    line("user", [{ type: "tool_result", tool_use_id: "toolu_1", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data } }] }]) +
      line("assistant", [{ type: "text", text: "é".repeat(500) }]),
  );
  // Des morceaux bien plus courts qu'une ligne : la ligne de l'image en traverse plusieurs.
  assert.equal((await toolImage(transcript, "toolu_1", 64))?.data.length, 300);
  assert.equal(await toolImage(transcript, "toolu_9", 64), null);
});

test("un agent arrêté par la limite du forfait le dit dans la liste, jusqu'au message suivant", async () => {
  suivi.start();
  const id = mgr.list()[0]!.id;
  assert.equal(mgr.get(id)!.halted, undefined);
  // Le fil n'est lu que pendant que l'agent travaille : comme en vrai, il part, se heurte à la limite, s'arrête.
  fiche({ status: "busy" });
  await until(() => mgr.get(id)!.status === "running", "au travail");
  appendFileSync(transcript, line("user", "continue") + line("assistant", [{ type: "text", text: "You've hit your session limit · resets 1pm" }], { isApiErrorMessage: true, error: "rate_limit" }));
  fiche({ status: "idle" });
  await until(() => mgr.get(id)!.halted === "limit", "la limite dite");
  assert.match((events.find((e) => e.type === "error")!.payload as any).message, /session limit/);
  fiche({ status: "busy" });
  await until(() => mgr.get(id)!.status === "running", "reparti");
  appendFileSync(transcript, line("user", "reprends"));
  fiche({ status: "idle" });
  await until(() => mgr.get(id)!.halted === undefined, "la limite oubliée");
});

test("le message qu'on livre au terminal n'est déjà plus dans la liste de ce qui attend", async () => {
  fiche({ status: "busy" });
  suivi.start();
  const id = mgr.list()[0]!.id;
  await mgr.prompt(id, "le premier");
  await mgr.prompt(id, "le second");
  const file = join(dir, "files", `${CONV}.json`);
  const waiting = () => JSON.parse(readFileSync(file, "utf8")).messages;
  assert.deepEqual(waiting(), ["le premier", "le second"]);
  // Au moment de l'envoi, le harnais lit la liste : elle ne doit annoncer que la suite.
  let atSend: string[] = [];
  onSend = () => (atSend = waiting());
  fiche({ status: "idle" });
  await until(() => sent.length > 0, "l'envoi");
  assert.deepEqual(atSend, ["le second"]);
});

const geste = (id: string, name: string, input: object) => line("assistant", [{ type: "tool_use", id, name, input }]);
const rendu = (id: string, toolUseResult: object) => line("user", [{ type: "tool_result", tool_use_id: id, content: "ok" }], { toolUseResult });
const avis = (task: string, status = "completed") => line("user", `<task-notification>\n<task-id>${task}</task-id>\n<status>${status}</status>\n</task-notification>`, { origin: { kind: "task-notification" } });
const enFond = (id: string) => mgr.get(id)!.tasks?.map((t) => [t.id, t.kind, t.title]);

test("un programme resté en fond se voit : son nom, depuis quand, jusqu'à ce qu'il finisse", async () => {
  fiche({ status: "busy" });
  suivi.start();
  const id = mgr.list()[0]!.id;
  appendFileSync(transcript, geste("t1", "Bash", { command: "python3 long.py", description: "Capture les écrans" }) + rendu("t1", { backgroundTaskId: "b1" }));
  await until(() => !!enFond(id), "la tâche vue");
  assert.deepEqual(enFond(id), [["b1", "shell", "Capture les écrans"]]);
  assert.ok(mgr.get(id)!.tasks![0]!.since > 0);
  // Tour fini, le programme tourne encore : l'agent est au repos, la tâche reste.
  fiche({ status: "shell" });
  await until(() => mgr.get(id)!.status === "idle", "tour fini");
  assert.deepEqual(enFond(id), [["b1", "shell", "Capture les écrans"]]);
  // Il se réveille à l'avis de fin.
  fiche({ status: "busy" });
  await until(() => mgr.get(id)!.status === "running", "réveillé");
  appendFileSync(transcript, avis("b1"));
  await until(() => !mgr.get(id)!.tasks, "la tâche finie");
});

test("une tâche lancée avant que HUD suive est retrouvée ; fiche au repos, plus rien ne tourne", async () => {
  appendFileSync(transcript, geste("a", "Bash", { command: "serveur" }) + rendu("a", { backgroundTaskId: "b1" }) + geste("b", "Bash", { command: "autre" }) + rendu("b", { backgroundTaskId: "b2" }) + geste("c", "TaskStop", { task_id: "b2" }) + rendu("c", { task_id: "b2", task_type: "local_bash" }));
  fiche({ status: "shell" });
  suivi.start();
  const id = mgr.list()[0]!.id;
  assert.deepEqual(enFond(id), [["b1", "shell", "serveur"]]);
  assert.equal(mgr.get(id)!.status, "idle");
  seen.length = 0;
  fiche({ status: "idle" });
  await until(() => !mgr.get(id)!.tasks, "plus rien en fond");
  assert.equal(seen.at(-1)!.tasks, undefined, "les écrans l'apprennent");
});

test("une page servie en fond se distingue d'une tâche de fond", async () => {
  fiche({ status: "busy" });
  suivi.start();
  const id = mgr.list()[0]!.id;
  appendFileSync(transcript, geste("s1", "Bash", { command: "python3 ~/.hud-signing/page.py 8490", description: "Page d'installation" }) + rendu("s1", { backgroundTaskId: "p1" }));
  await until(() => !!enFond(id), "page servie vue");
  assert.deepEqual(enFond(id), [["p1", "serve", "Page d'installation"]]);
  fiche({ status: "idle" });
  await until(() => !mgr.get(id)!.tasks, "page fermée");
});

test("un programme en fond dont le journal ne dit plus rien se signale quand même", async () => {
  fiche({ status: "shell" });
  suivi.start();
  const id = mgr.list()[0]!.id;
  assert.deepEqual(enFond(id), [["?", "shell", "Tâche de fond"]]);
});

test("ce qu'il est en train de faire se dit : commande, lecture, modification, réflexion", async () => {
  fiche({ status: "busy" });
  suivi.start();
  const id = mgr.list()[0]!.id;
  const fait = async (more: string, quoi: string) => {
    appendFileSync(transcript, more);
    await until(() => mgr.get(id)!.doing === quoi, quoi);
    assert.equal(seen.at(-1)!.doing, quoi, "les écrans l'apprennent");
  };
  await fait(geste("t1", "Bash", { command: "npm test" }), "execute");
  await fait(rendu("t1", {}), "think");
  await fait(geste("t2", "Read", { file_path: "/a" }), "read");
  await fait(geste("t3", "Edit", { file_path: "/a" }), "edit");
  await fait(rendu("t3", {}), "read"); // la lecture, lancée avant, n'a pas rendu
  await fait(rendu("t2", {}) + line("assistant", [{ type: "text", text: "Voilà." }]), "write");
  fiche({ status: "idle" });
  await until(() => mgr.get(id)!.status === "idle", "fini");
  assert.equal(mgr.get(id)!.doing, undefined);
});

test("un programme d'une ouverture précédente de l'agent est mort avec elle", async () => {
  const hier = Date.now() - 86_400_000;
  appendFileSync(transcript, line("assistant", [{ type: "tool_use", id: "a", name: "Bash", input: { command: "vieux" } }], {}, hier) + line("user", [{ type: "tool_result", tool_use_id: "a", content: "ok" }], { toolUseResult: { backgroundTaskId: "b0" } }, hier));
  fiche({ status: "shell", startedAt: Date.now() - 3_600_000 });
  suivi.start();
  const id = mgr.list()[0]!.id;
  assert.deepEqual(enFond(id), [["?", "shell", "Tâche de fond"]]);
});

test("bascule d'un agent de terminal : HUD le ferme puis le mène sur le même fil, et le retour garde son compte", async () => {
  suivi.start();
  const id = mgr.list().find((x) => x.outside)!.id;
  bascule = true;
  const agy = await mgr.switchProvider(id, "antigravity");
  assert.deepEqual(sent, ["SORTIE"]);
  assert.equal(agy.provider, "antigravity");
  assert.ok(!agy.outside);
  assert.equal(store.getSession(id)!.providerSessions.claude, CONV);
  await repos(id); // le tour de reprise part à la bascule
  const claude = await mgr.switchProvider(id, "claude");
  assert.equal(claude.provider, "claude");
  assert.equal(store.getSession(id)!.providerSessionId, CONV);
  // Ni le compte actif de HUD, ni celui de la machine : celui de son terminal.
  assert.equal(readFileSync(compte(), "utf8"), config);
  assert.deepEqual(sent, ["SORTIE"], "le retour ne tape rien dans un terminal");
});

test("le signal du harnais réveille l'agent Antigravity du dossier, et lui seul, une fois", async () => {
  suivi.start();
  const id = mgr.list().find((x) => x.outside)!.id;
  const dossier = store.getSession(id)!.cwd;
  assert.equal(mgr.reveiller(dossier, "1"), "pas_antigravity", "sous Claude, on ne le touche pas");
  bascule = true;
  const nom = store.getSession(id)!.title;
  await mgr.switchProvider(id, "antigravity");
  assert.deepEqual([store.getSession(id)!.title, store.getSession(id)!.titleFixed], [nom, true], "le nom survit à la bascule");
  await repos(id); // le tour de reprise part à la bascule
  assert.equal(mgr.reveiller(join(dossier, "ailleurs"), "1"), "pas_antigravity");
  assert.equal(mgr.reveiller(dossier, "7"), "reveille");
  // Pendant son tour, un seul signal attend.
  assert.equal(mgr.reveiller(dossier, "8"), "en_file");
  assert.equal(mgr.reveiller(dossier, "9"), "deja_signale");
  // Une ancienne conversation Claude du même agent ne se reprend pas : un seul écrit dans le dossier.
  store.createSession({ id: "ancienne", provider: "claude", title: nom, cwd: dossier, titleFixed: true });
  store.updateSession("ancienne", { archived: true });
  assert.throws(() => mgr.archive("ancienne", false), /travaille maintenant sur Antigravity/);
  await assert.rejects(mgr.prompt("ancienne", "bonjour"), /travaille maintenant sur Antigravity/);
});

test("un agent au travail, en attente ou avec un programme en fond n'est pas fermé pour basculer", async () => {
  suivi.start();
  const id = mgr.list().find((x) => x.outside)!.id;
  bascule = true;
  for (const [etat, raison] of [
    [{ status: "busy" }, /travaille encore/],
    [{ status: "waiting", waitingFor: "permission prompt" }, /attend ta réponse/],
    [{ status: "shell" }, /en fond/],
    [{ tmux: undefined }, /ne peut pas fermer/],
  ] as const) {
    fiche(etat);
    mgr.setOutside(id, readOutside([config], () => true)[0]!);
    await assert.rejects(mgr.switchProvider(id, "antigravity"), raison);
  }
  assert.deepEqual(sent, []);
  assert.equal(mgr.get(id)!.provider, "claude");
});

test("son terminal refuse de se fermer : il reste sur Claude, toujours suivi", async () => {
  suivi.start();
  const id = mgr.list().find((x) => x.outside)!.id;
  bascule = true;
  refus = "du texte attend dans son terminal";
  await assert.rejects(mgr.switchProvider(id, "antigravity"), /du texte attend/);
  assert.equal(mgr.get(id)!.provider, "claude");
  assert.ok(mgr.get(id)!.outside);
});

test("HUD ferme un agent en tapant sa commande de sortie, jamais par-dessus un texte commencé", { skip: sansTmux }, async () => {
  const sockets = mkdtempSync("/tmp/hud-t-");
  const socket = join(sockets, "s"), faux = join(sockets, "claude.mjs");
  writeFileSync(faux, `
    let s = process.argv[2] ?? "";
    const dessine = () => process.stdout.write("\\x1b[2J\\x1b[H❯ " + s + "\\n");
    process.stdin.setRawMode(true);
    process.stdin.on("data", (d) => {
      for (const c of String(d)) {
        if (c === "\\x7f") s = s.slice(0, -1);
        else if (c === "\\r") { if (s === "/exit") process.exit(0); s = ""; }
        else s += c;
      }
      dessine();
    });
    dessine();
  `);
  const t = (...a: string[]) => execFileSync("tmux", ["-u", "-S", socket, ...a]).toString().trim();
  const lancer = async (nom: string, args = "") => {
    execFileSync("tmux", ["-u", "-S", socket, "-f", "/dev/null", "new-session", "-d", "-s", nom, `${process.execPath} ${faux} ${args}`]);
    const [id, pid] = t("list-panes", "-t", nom, "-F", "#{pane_id} #{pane_pid}").split(" ");
    await new Promise((r) => setTimeout(r, 500));
    return { pid: Number(pid), tmux: `${nom}:@0.${id}` } as Dehors;
  };
  try {
    const terminal = new Terminal("tmux", sockets);
    const occupe = await lancer("occupe", "brouillon");
    await assert.rejects(terminal.exit(occupe), /du texte attend/);
    await new Promise((r) => setTimeout(r, 300));
    assert.match(t("capture-pane", "-p", "-t", "occupe"), /❯ brouillon\s*$/m);
    const libre = await lancer("libre");
    await terminal.exit(libre, 5000);
    assert.throws(() => process.kill(libre.pid, 0));
  } finally {
    try { execFileSync("tmux", ["-S", socket, "kill-server"]); } catch {}
    rmSync(sockets, { recursive: true, force: true });
  }
});

test("écarter une demande : « Échap » puis le message ; une demande illisible à l'écran n'est pas touchée", async () => {
  const terminal = new Terminal() as any;
  const gestes: string[] = [];
  let ecran = "Do you want to proceed?\n❯ 1. Yes\n  2. No\nEsc to cancel";
  terminal.volet = async () => ({
    screen: async () => ecran,
    key: async (k: string) => { gestes.push(k); ecran = "❯ "; },
    wait: async () => {},
  });
  terminal.paste = async (_d: Dehors, t: string) => void gestes.push(t);
  await terminal.send({} as Dehors, "plus urgent", true);
  assert.deepEqual(gestes, ["Escape", "plus urgent"]);
  gestes.length = 0;
  await assert.rejects(terminal.send({} as Dehors, "encore", true), /n'est pas lisible/);
  assert.deepEqual(gestes, []);
});

test("un agent passé sur Antigravity ne crée jamais de doublon Claude si son terminal réapparaît", () => {
  const row = store.createSession({
    id: "cto-agy",
    provider: "antigravity",
    title: "CTO",
    cwd: work,
    origin: `cli:${CONV}`,
    providerSessionId: "agy-conv-1",
  });
  store.updateSession(row.id, { providerSessions: { claude: CONV, antigravity: "agy-conv-1" } });
  const before = store.listSessions().length;
  const d: Dehors = { pid: 4242, conversation: CONV, cwd: work, name: "CTO", tmux: "cto:@1.%2", projects: join(config, "projects"), status: "idle", background: false, startedAt: Date.now() };
  // Même conversation Claude ou nouvelle conversation dans le même dossier : aucun doublon créé.
  assert.equal(mgr.adoptOutside(d, new Set()), null);
  assert.equal(mgr.adoptOutside({ ...d, conversation: "autre-conv-claude" }, new Set()), null);
  assert.equal(store.listSessions().length, before);
});

test("répondre à un agent suivi avec une image : la réponse se colle en message, chemin de l'image compris", async () => {
  suivi.start();
  const s = mgr.list().find((x) => x.outside)!;
  mgr.asking(s.id, openQuestion(JSON.stringify(demande))!);
  assert.equal((events.find((e) => e.type === "question_request") as any).payload.images, true);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  mgr.resolveQuestion(s.id, "toolu_q1", [{ selected: ["Rouge"], images: [{ mimeType: "image/png", data: png }] }]);
  await until(() => events.some((e) => e.type === "question_resolved"), "la réponse résolue");
  assert.equal(sent.length, 1);
  assert.match(sent[0]!, /→ Rouge ; image jointe[\s\S]*images.*\.png$/);
  assert.ok(!sent[0]!.includes(REDEMANDE), "sa propre réponse n'a pas à être redemandée");
});
