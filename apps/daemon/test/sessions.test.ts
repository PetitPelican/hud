import { DatabaseSync } from "node:sqlite";
// Le chef d'orchestre, éprouvé avec le faux agent : un tour complet, une
// autorisation donnée, refusée, « toujours », une interruption, une panne, une reprise.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { ALWAYS, buildHandoffContext, REDEMANDE, SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent, SessionSummary } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
let dir: string;
let store: Store;
let mgr: SessionManager;
let events: NormalizedEvent[];
let extraEnv: Record<string, string> = {};

function manager(over: Record<string, unknown> = {}): SessionManager {
  const m = new SessionManager(store, {
    roots: [dir],
    claudeProjectsDir: null,
    antigravityBrainDir: null, antigravitySummaries: null,
    initTimeoutMs: 10000,
    filesDir: join(dir, "files"),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...extraEnv } } }),
    ...over,
  });
  m.on("event", (e: NormalizedEvent) => events.push(e));
  return m;
}

/** Attend qu'un événement réponde au critère (déjà reçu ou à venir). */
function until(pred: (e: NormalizedEvent) => boolean, ms = 8000): Promise<NormalizedEvent> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const f = events.find(pred);
      if (f) return resolve(f);
      if (Date.now() - t0 > ms) return reject(new Error("événement attendu jamais venu ; reçus : " + events.map((e) => e.type).join(", ")));
      setTimeout(tick, 10);
    };
    tick();
  });
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-"));
});
beforeEach(async () => {
  await mgr?.shutdown();
  try {
    store?.close();
  } catch {
    /* déjà fermée par l'essai */
  }
  extraEnv = {};
  events = [];
  store = new Store(":memory:");
  mgr = manager();
});
after(async () => {
  await mgr?.shutdown();
  try {
    store?.close();
  } catch {
    /* déjà fermée */
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("une session naît avec les modèles et les modes de l'agent", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  assert.equal(s.status, "idle");
  assert.deepEqual(s.models.map((m) => m.id), ["petit", "grand"]);
  assert.equal(s.model, "petit");
  assert.equal(s.mode, "default");
});

test("un dossier hors des dossiers autorisés est refusé", async () => {
  await assert.rejects(() => mgr.create({ provider: "claude", cwd: tmpdir() }), /hors des dossiers autorisés/);
  await assert.rejects(() => mgr.create({ provider: "claude", cwd: join(dir, "nulle-part") }), /n'existe pas/);
  assert.equal(mgr.list().length, 0);
});

test("un tour complet : message, réflexion, outils, texte, fin — numérotés sans trou", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "salut");
  await until((e) => e.type === "turn_complete");
  const types = events.map((e) => e.type);
  assert.deepEqual(types, [
    "user_message",
    "session_info",
    "thinking_delta",
    "tool_use_start",
    "tool_use_update",
    "tool_use_start",
    "tool_use_update",
    "assistant_text_delta",
    "assistant_text_delta",
    "turn_complete",
  ]);
  assert.deepEqual(events.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const diff = events[6]!.payload as any;
  assert.deepEqual(diff.diff, { path: "a.txt", oldText: "un", newText: "deux" });
  assert.equal((events[9]!.payload as any).usage.inputTokens, 10);
  const after = mgr.get(s.id)!;
  assert.equal(after.status, "idle");
  assert.equal(after.title, "Titre donné par l'agent");
  assert.equal(after.lastSeq, 10);
  // Ce que l'écran rejoue après une coupure : la suite, et seulement elle.
  assert.deepEqual(mgr.eventsSince(s.id, 7).map((e) => e.seq), [8, 9, 10]);
});

test("une autorisation attend l'humain, puis l'agent repart", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "permission");
  const ask = await until((e) => e.type === "permission_request");
  const p = ask.payload as any;
  assert.equal(p.detail, "echo bonjour");
  assert.deepEqual(p.options.map((o: any) => o.optionId), ["allow", ALWAYS, "deny"], "« toujours » est ajouté par le cockpit");
  assert.equal(mgr.get(s.id)!.status, "waiting_permission");
  assert.equal(events.some((e) => e.type === "turn_complete"), false, "TÉMOIN : rien ne part sans réponse");
  mgr.resolvePermission(s.id, p.requestId, "allow");
  await until((e) => e.type === "turn_complete");
  const texts = events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text);
  assert.deepEqual(texts, ["commande exécutée"]);
  assert.throws(() => mgr.resolvePermission(s.id, p.requestId, "allow"), /n'attend plus/);
});

test("la sortie du mode plan : la demande porte le plan, son titre et son fichier ; ses choix restent ceux de l'agent, sauf le contournement que le réglage éteint interdit", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "planifie");
  const ask = await until((e) => e.type === "permission_request" && e.sessionId === s.id);
  const p = ask.payload as any;
  assert.equal(p.plan.title, "Plan : créer bonjour.txt");
  assert.match(p.plan.path, /plan-essai.md$/);
  assert.match(p.plan.content, /Écrire le fichier/);
  // L'agent propose déjà ses « oui » durables : le cockpit n'ajoute pas le sien.
  assert.deepEqual(p.options.map((o: any) => o.optionId), ["exit-plan-default", "exit-plan-auto", "reject"]);
  assert.throws(() => mgr.resolvePermission(s.id, p.requestId, "exit-plan-bypass"), /réponse inconnue/, "ni offert, ni accepté");
  mgr.resolvePermission(s.id, p.requestId, "exit-plan-default");
  await until((e) => e.type === "turn_complete" && e.sessionId === s.id);
  assert.ok(events.some((e) => e.type === "assistant_text_delta" && (e.payload as any).text === "plan approuvé"));
});

test("un refus arrive à l'agent", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "permission");
  const ask = await until((e) => e.type === "permission_request");
  mgr.resolvePermission(s.id, (ask.payload as any).requestId, "deny");
  await until((e) => e.type === "turn_complete");
  assert.ok(events.some((e) => e.type === "assistant_text_delta" && (e.payload as any).text === "commande refusée"));
  assert.throws(() => mgr.resolvePermission(s.id, "inconnue", "allow"));
});

test("« toujours autoriser » vaut pour la suite de la session, pas pour une autre", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "permission");
  const ask = await until((e) => e.type === "permission_request");
  assert.match((ask.payload as any).options.find((o: any) => o.optionId === ALWAYS).name, /l'outil |ce genre d'action/, "le bouton dit ce qu'il couvre");
  mgr.resolvePermission(s.id, (ask.payload as any).requestId, ALWAYS);
  await until((e) => e.type === "turn_complete");
  events.length = 0;
  await mgr.prompt(s.id, "permission encore");
  await until((e) => e.type === "turn_complete");
  const auto = events.find((e) => e.type === "permission_resolved")!;
  assert.equal((auto.payload as any).optionId, ALWAYS, "la seconde demande est accordée sans l'humain, et tracée");
  assert.equal(mgr.get(s.id)!.status, "idle");
  // TÉMOIN : une autre session redemande.
  const autre = await mgr.create({ provider: "antigravity", cwd: dir });
  events.length = 0;
  await mgr.prompt(autre.id, "permission");
  await until((e) => e.type === "permission_request" && e.sessionId === autre.id);
  assert.equal(mgr.get(autre.id)!.status, "waiting_permission");
});

/** Donne « toujours » sur une demande ordinaire, puis vide les événements. */
async function toujoursDonne(): Promise<string> {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "permission");
  const ask = await until((e) => e.type === "permission_request");
  mgr.resolvePermission(s.id, (ask.payload as any).requestId, ALWAYS);
  await until((e) => e.type === "turn_complete");
  events.length = 0;
  return s.id;
}

test("une demande forcée par une garde attend toujours l'humain, même après « toujours »", async () => {
  const id = await toujoursDonne();
  await mgr.prompt(id, "permission garde");
  const ask = await until((e) => e.type === "permission_request");
  const p = ask.payload as any;
  assert.equal(p.guard, "GARDE : envoi vers la branche principale", "le motif de la garde arrive à l'écran");
  assert.deepEqual(p.options.map((o: any) => o.optionId), ["allow", "deny"], "« toujours » n'est pas proposé sur une demande de garde");
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(events.some((e) => e.type === "permission_resolved"), false, "rien n'est accordé d'office");
  assert.equal(mgr.get(id)!.status, "waiting_permission");
  assert.throws(() => mgr.resolvePermission(id, p.requestId, ALWAYS), /pas proposé/, "« toujours » envoyé quand même est refusé");
  assert.equal(mgr.get(id)!.status, "waiting_permission", "la demande attend encore");
  mgr.resolvePermission(id, p.requestId, "allow");
  await until((e) => e.type === "turn_complete");
  // TÉMOIN : la demande ordinaire suivante est, elle, accordée d'office.
  events.length = 0;
  await mgr.prompt(id, "permission encore");
  await until((e) => e.type === "turn_complete");
  assert.equal((events.find((e) => e.type === "permission_resolved")!.payload as any).optionId, ALWAYS);
});

test("une demande sans étiquette n'est ni accordée d'office ni offerte à « toujours »", async () => {
  const id = await toujoursDonne();
  await mgr.prompt(id, "permission muette");
  const ask = await until((e) => e.type === "permission_request");
  const p = ask.payload as any;
  assert.equal(p.guard, undefined);
  assert.deepEqual(p.options.map((o: any) => o.optionId), ["allow", "deny"]);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(events.some((e) => e.type === "permission_resolved"), false, "on ne sait pas d'où elle vient : l'humain répond");
  assert.throws(() => mgr.resolvePermission(id, p.requestId, ALWAYS), /pas proposé/);
  mgr.resolvePermission(id, p.requestId, "deny");
  await until((e) => e.type === "turn_complete");
});

test("quand l'agent sait dire « toujours », le cockpit n'ajoute rien", async () => {
  extraEnv = { FAKE_ALWAYS: "1" };
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "permission");
  const ask = await until((e) => e.type === "permission_request");
  assert.deepEqual((ask.payload as any).options.map((o: any) => o.optionId), ["allow", "always", "deny"]);
});

test("un tour s'interrompt, la demande en attente tombe avec lui", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await until((e) => e.type === "assistant_text_delta");
  mgr.cancel(s.id);
  const fin = await until((e) => e.type === "turn_complete");
  assert.equal((fin.payload as any).stopReason, "cancelled");
  events.length = 0;
  await mgr.prompt(s.id, "permission");
  const ask = await until((e) => e.type === "permission_request");
  mgr.cancel(s.id);
  const res = await until((e) => e.type === "permission_resolved");
  assert.equal((res.payload as any).outcome, "cancelled");
  assert.equal((res.payload as any).requestId, (ask.payload as any).requestId);
  await until((e) => e.type === "turn_complete");
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("un agent qui meurt au milieu du tour laisse une erreur lisible et une session utilisable", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "plante");
  const err = await until((e) => e.type === "error");
  assert.match((err.payload as any).message, /arrêté/);
  assert.equal(mgr.get(s.id)!.status, "idle");
  assert.equal(events.filter((e) => e.type === "error").length, 1, "une seule erreur, pas deux");
  events.length = 0;
  await mgr.prompt(s.id, "salut");
  await until((e) => e.type === "turn_complete");
});

test("la liste dit qu'un agent s'est arrêté sur une erreur, puis l'oublie au message suivant", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "plante");
  await until((e) => e.type === "error");
  assert.equal(mgr.get(s.id)!.halted, "error");
  events.length = 0;
  await mgr.prompt(s.id, "salut");
  await until((e) => e.type === "turn_complete");
  assert.equal(mgr.get(s.id)!.halted, undefined);
});

test("la liste dit qu'un message attend dans une file en pause", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  const told: (boolean | undefined)[] = [];
  mgr.on("session", (x: { queuePaused?: boolean }) => told.push(x.queuePaused));
  await mgr.prompt(s.id, "lent");
  await until((e) => e.type === "assistant_text_delta");
  await mgr.prompt(s.id, "ensuite");
  assert.equal(mgr.get(s.id)!.queuePaused, undefined);
  mgr.pauseQueue(s.id, true);
  assert.equal(mgr.get(s.id)!.queuePaused, true);
  assert.equal(told.at(-1), true, "la liste ouverte l'apprend sans qu'on la recharge");
  mgr.pauseQueue(s.id, false);
  assert.equal(mgr.get(s.id)!.queuePaused, undefined);
  assert.equal(told.at(-1), undefined);
});

test("lue sur un appareil, une session l'est pour les autres, sans remonter dans la liste", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "salut");
  await until((e) => e.type === "turn_complete");
  const before = mgr.get(s.id)!;
  assert.equal(before.readSeq, undefined);
  const told: (number | undefined)[] = [];
  mgr.on("session", (x: { readSeq?: number }) => told.push(x.readSeq));
  mgr.read(s.id);
  mgr.read(s.id);
  assert.deepEqual(told, [before.lastSeq], "les autres écrans l'apprennent, une fois");
  assert.equal(mgr.get(s.id)!.readSeq, before.lastSeq);
  assert.equal(mgr.get(s.id)!.updatedAt, before.updatedAt);
  assert.throws(() => mgr.read("inconnue"), /inconnue/);
});

test("ce qui attend en file s'écrit pour le harnais, au nom de la conversation, et s'efface avec la file", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await until((e) => e.type === "assistant_text_delta");
  const file = join(dir, "files", `${store.getSession(s.id)!.providerSessionId}.json`);
  assert.equal(existsSync(file), false, "rien n'attend");
  await mgr.prompt(s.id, "x".repeat(300));
  await mgr.prompt(s.id, "ensuite");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { paused: false, messages: ["x".repeat(100), "ensuite"] });
  // Windows n'a pas ces droits : le dossier de l'utilisateur l'y protège.
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  mgr.pauseQueue(s.id, true);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).paused, true);
  // Le service relancé la réécrit : le fichier d'avant a pu se perdre.
  await mgr.shutdown();
  rmSync(file, { force: true });
  mgr = manager();
  mgr.resumeQueues();
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).messages.length, 2);
  mgr.clearQueue(s.id);
  assert.equal(existsSync(file), false);
});

test("après un redémarrage du service, la conversation reprend chez le fournisseur sans rejouer l'historique", async () => {
  const file = join(dir, "reprise.db");
  await mgr.shutdown();
  store.close();
  store = new Store(file);
  mgr = manager();
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "salut");
  await until((e) => e.type === "turn_complete");
  const sid = store.getSession(s.id)!.providerSessionId!;
  await mgr.shutdown();
  store.close();
  // Le service redémarre : même base, agent neuf qui connaît encore la conversation.
  events = [];
  extraEnv = { FAKE_KNOWN: sid };
  store = new Store(file);
  mgr = manager();
  assert.equal(mgr.get(s.id)!.lastSeq, 10);
  await mgr.prompt(s.id, "suite");
  await until((e) => e.type === "turn_complete");
  assert.equal(store.getSession(s.id)!.providerSessionId, sid, "la même conversation, pas une neuve");
  assert.equal(events.some((e) => e.type === "assistant_text_delta" && (e.payload as any).text.includes("REJEU")), false);
  assert.equal(events[0]!.seq, 11);
});

test("un état « en cours » laissé par un service mort est remis à plat au démarrage", async () => {
  const file = join(dir, "etat.db");
  await mgr.shutdown();
  store.close();
  store = new Store(file);
  const row = store.createSession({ id: "x", provider: "claude", title: "t", cwd: dir });
  store.updateSession(row.id, { status: "running" });
  mgr = manager();
  assert.equal(mgr.get("x")!.status, "idle");
});

test("changer de mode et de modèle se lit dans la session", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.setMode(s.id, "plan");
  await mgr.setModel(s.id, "grand");
  const now = mgr.get(s.id)! as SessionSummary;
  assert.equal(now.mode, "plan");
  assert.equal(now.model, "grand");
});

test("le modèle rangé parmi les options de configuration (connecteur de Claude) se lit et se change", async () => {
  extraEnv = { FAKE_CONFIG: "1" };
  const s = await mgr.create({ provider: "claude", cwd: dir });
  // Les modèles viennent de l'option « model », groupes aplatis ; l'autre option n'est pas prise pour des modèles.
  assert.deepEqual(s.models, [{ id: "petit", name: "Petit", description: "rapide" }, { id: "grand", name: "Grand" }]);
  assert.equal(s.model, "petit");
  // Le faux agent refuse ici l'ancienne demande : le changement passe forcément par l'option.
  await mgr.setModel(s.id, "grand");
  assert.equal(mgr.get(s.id)!.model, "grand");
  await assert.rejects(() => mgr.setModel(s.id, "inconnu"), /option inconnue/);
});

test("un agent qui donne une liste de modèles ET des options (Antigravity) : les options font foi", async () => {
  extraEnv = { FAKE_CONFIG: "double" };
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  // Pas « Petit (Haut) », « Petit (Bas) » : le modèle d'un côté, l'effort de l'autre.
  assert.deepEqual(s.models.map((m) => m.id), ["petit", "grand"]);
  assert.equal(s.model, "petit");
  assert.deepEqual(s.options.map((o) => o.id), ["effort", "fast"]);
});

test("la liste de tâches de l'agent arrive en liste, jamais en appel d'outil, sans redite", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "tâches et plan");
  await until((e) => e.type === "turn_complete");
  assert.deepEqual(events.filter((e) => e.type === "plan").map((e) => (e.payload as any).entries), [
    // L'outil d'Antigravity : redit quand il s'achève, écrit une fois.
    [{ title: "Lire", status: "in_progress" }, { title: "Écrire", status: "pending" }],
    // « done » vaut fini ; un état inconnu vaut « à faire » ; une ligne sans titre tombe.
    [{ title: "Lire", status: "completed" }, { title: "Écrire", status: "in_progress" }, { title: "Relire", status: "pending" }],
    // La forme du protocole.
    [{ title: "Cadrer", status: "completed" }, { title: "Construire", status: "in_progress" }],
    [], // l'agent a retiré sa liste
  ]);
  const outils = events.filter((e) => e.type === "tool_use_start").map((e) => (e.payload as any).toolCallId);
  // Les mises à jour de la liste ne sont pas des outils à l'écran ; une liste illisible reste un outil ordinaire.
  assert.deepEqual(outils, ["t-s3", "t-read", "t-edit"]);
  assert.equal(events.some((e) => e.type === "tool_use_update" && /^t-s[12]$/.test((e.payload as any).toolCallId)), false);
});

test("les commandes « / » annoncées par l'agent se rangent dans la session, propres et sans redite", async () => {
  // On compte les écritures de commandes dans le journal : l'agent les annonce deux fois.
  let ecrites = 0;
  const ecrire = store.updateSession.bind(store);
  store.updateSession = (id, patch) => {
    if (patch.commands) ecrites++;
    return ecrire(id, patch);
  };
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  const lire = () => mgr.get(s.id)!.commands;
  for (let i = 0; i < 200 && !lire().length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(lire(), [
    { name: "goal", description: "Run until the goal is finished.", hint: "le but" },
    { name: "compact", description: "Compact the conversation." }, // la barre de tête est retirée
  ]);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(ecrites, 1);
});

test("les réglages de la session se lisent et se changent : une liste, une bascule, jamais le modèle ni le mode", async () => {
  extraEnv = { FAKE_CONFIG: "1" };
  const s = await mgr.create({ provider: "claude", cwd: dir });
  const lire = () => mgr.get(s.id)!.options.map((o) => [o.id, o.name, o.value, o.choices.map((c) => c.id).join("/")]);
  // Le réglage à une seule valeur, le modèle et le mode n'y sont pas ; les noms connus sont dits en français.
  assert.deepEqual(lire(), [["effort", "Effort", "haut", "bas/haut"], ["fast", "Mode rapide", "false", "true/false"]]);
  await mgr.setOption(s.id, "effort", "bas");
  await mgr.setOption(s.id, "fast", "true"); // le faux agent refuse une bascule envoyée en texte
  // L'agent a remonté l'effort en passant en rapide : l'écran montre ce qu'il rend, pas ce qu'on croyait.
  assert.deepEqual(lire().map((o) => o[2]), ["haut", "true"]);
  await mgr.setOption(s.id, "effort", "bas");
  assert.deepEqual(lire().map((o) => o[2]), ["bas", "true"]);
  await assert.rejects(() => mgr.setOption(s.id, "effort", "énorme"), /valeur inconnue/);
  await assert.rejects(() => mgr.setOption(s.id, "model", "grand"), /n'existe pas/);
  await assert.rejects(() => mgr.setOption(s.id, "seul", "x"), /n'existe pas/);
  // Changer de modèle change un autre réglage chez l'agent : l'écran suit ce qu'il rend.
  await mgr.setModel(s.id, "grand");
  assert.deepEqual(lire().map((o) => o[2]), ["haut", "true"]);
});

test("après une reprise qui ne redit pas les réglages, une bascule part toujours en vrai ou faux", async () => {
  extraEnv = { FAKE_CONFIG: "1" };
  const s = await mgr.create({ provider: "claude", cwd: dir });
  mgr.close(s.id);
  // L'agent arrêté, la session n'est plus branchée : le réglage suivant la reprend.
  for (let i = 0; i < 300 && (mgr as unknown as { live: Map<string, unknown> }).live.has(s.id); i++) await new Promise((r) => setTimeout(r, 10));
  extraEnv = { FAKE_CONFIG: "1", FAKE_LOAD_ANY: "1", FAKE_LOAD_BARE: "1" };
  await mgr.setOption(s.id, "fast", "true"); // le faux agent refuse une bascule envoyée en texte
  assert.equal(mgr.get(s.id)!.options.find((o) => o.id === "fast")!.value, "true");
});

test("un agent qui accepte un réglage sans rien rendre, ou qui en change de lui-même : l'écran suit", async () => {
  extraEnv = { FAKE_CONFIG: "1", FAKE_MUET: "1" };
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.setOption(s.id, "fast", "true");
  assert.equal(mgr.get(s.id)!.options.find((o) => o.id === "fast")!.value, "true");
  assert.equal(mgr.get(s.id)!.options.find((o) => o.id === "effort")!.value, "haut");
  await mgr.prompt(s.id, "réglage");
  await until((e) => e.type === "turn_complete");
  assert.equal(mgr.get(s.id)!.options.find((o) => o.id === "effort")!.value, "bas");
  assert.equal(mgr.get(s.id)!.model, "grand"); // le modèle aussi, quand il est une option
});

test("le message que l'agent propose d'envoyer ensuite arrive, puis son retrait", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "suggestion");
  await until((e) => e.type === "turn_complete");
  assert.deepEqual(events.filter((e) => e.type === "suggestion").map((e) => (e.payload as any).text), ["Lance les tests", ""]);
});

test("une erreur de connexion au compte dit quoi faire, les autres restent telles quelles", async () => {
  const { humanError } = await import("../src/normalize.ts");
  assert.match(humanError("claude", "Authentication required"), /^Claude n'est pas connecté.*Réglages, Comptes.*Authentication required/s);
  assert.match(humanError("antigravity", "Please log in first"), /^Antigravity n'est pas connecté.*Réglages, Comptes/s);
  assert.match(humanError("claude", "Not logged in · Please run /login"), /Réglages, Comptes/);
  assert.doesNotMatch(humanError("claude", "Authentication required"), /terminal/);
  assert.equal(humanError("claude", "le fichier est introuvable"), "le fichier est introuvable");
});

test("la jauge de contexte de l'agent arrive à l'écran, sans redite ni valeur illisible", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "jauge");
  await until((e) => e.type === "turn_complete");
  assert.deepEqual(events.filter((e) => e.type === "context_usage").map((e) => e.payload), [{ used: 0, size: 1000 }, { used: 250, size: 1000 }]);
});

test("bascule d'agent (Claude ↔ Antigravity) sur le même fil : contexte repris, identifiants conservés, refus en plein tour", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir, title: "FilCommun" });
  mgr.rename(s.id, "FilCommun");
  await mgr.prompt(s.id, "premiere etape importante");
  await until((e) => e.type === "turn_complete");
  const claudeSid = store.getSession(s.id)!.providerSessionId!;
  assert.ok(claudeSid);

  // Vérifie le paquet de reprise construit depuis SQLite.
  const ctx = buildHandoffContext(store.eventsSince(s.id, 0, "claude"), "antigravity");
  assert.match(ctx, /<reprise-conversation vers="Antigravity">/);
  assert.match(ctx, /premiere etape importante/);
  assert.match(ctx, /a\.txt/);

  // Bascule vers Antigravity sur la même session : garde id, titre, dossier, et pose l'avis.
  events.length = 0;
  const switched = await mgr.switchProvider(s.id, "antigravity");
  assert.equal(switched.id, s.id);
  assert.equal(switched.provider, "antigravity");
  assert.equal(switched.title, "FilCommun");
  assert.equal(store.getSession(s.id)!.providerSessions.claude, claudeSid);
  assert.ok(events.some((e) => e.type === "history" && String((e.payload as any).text).includes("handoff-agent")));

  // La reprise part à la bascule même, sans attendre qu'on écrive.
  await until((e) => e.type === "turn_complete");
  const reply1 = events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("");
  assert.match(reply1, /reprise-conversation vers="Antigravity"/);
  assert.match(reply1, /premiere etape importante/);
  assert.equal(store.getSession(s.id)!.handoffPending, false);

  // Au second tour, pas de redite du paquet de reprise.
  events.length = 0;
  await mgr.prompt(s.id, "deuxieme tour normal");
  await until((e) => e.type === "turn_complete");
  const reply2 = events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("");
  assert.doesNotMatch(reply2, /reprise-conversation/);

  // Pendant un tour : la bascule est refusée proprement.
  events.length = 0;
  await mgr.prompt(s.id, "lent");
  await until((e) => e.type === "assistant_text_delta");
  await assert.rejects(mgr.switchProvider(s.id, "claude"), /travaille encore/);
  mgr.cancel(s.id);
  await until((e) => e.type === "turn_complete");

  // Retour vers Claude : son identifiant précédent avait bien été mémorisé.
  extraEnv = { FAKE_KNOWN: claudeSid };
  events.length = 0;
  const back = await mgr.switchProvider(s.id, "claude");
  assert.equal(back.provider, "claude");
  assert.equal(store.getSession(s.id)!.providerSessionId, claudeSid);
  // Le retour lance aussi sa reprise ; elle redit « lent », on l'arrête une fois commencée.
  await until((e) => e.type === "assistant_text_delta");
  mgr.cancel(s.id);
  await until((e) => e.type === "turn_complete");

  // Un message envoyé pendant le passage part chez le nouvel agent, jamais chez l'ancien qui se ferme.
  events.length = 0;
  extraEnv = { FAKE_KNOWN: store.getSession(s.id)!.providerSessions.antigravity! };
  const passage = mgr.switchProvider(s.id, "antigravity");
  await mgr.prompt(s.id, "envoye pendant le passage");
  await passage;
  // La reprise redit « lent » : le faux agent commence à répondre puis traîne, le début suffit.
  await until((e) => e.type === "assistant_text_delta" || e.type === "error");
  assert.deepEqual(events.filter((e) => e.type === "error").map((e) => e.payload), []);
  assert.ok(events.filter((e) => e.type === "assistant_text_delta").every((e) => e.provider === "antigravity"));
  mgr.cancel(s.id);
  await until((e) => e.type === "turn_complete");
  // Le message a emporté la reprise : un seul tour, pas un second pour redire la même chose.
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(events.filter((e) => e.type === "turn_complete").length, 1);
  assert.equal(store.getSession(s.id)!.handoffPending, false);
});

test("la reprise garde tout : ce qui s'est écrit hors de HUD, et rien n'est perdu si le tour échoue", async () => {
  const brain = join(dir, "brain");
  const projects = join(dir, "projects");
  mgr = manager({ claudeProjectsDir: projects, antigravityBrainDir: brain, handoffDir: join(dir, "handoffs") });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "depuis HUD");
  await until((e) => e.type === "turn_complete");
  const sid = store.getSession(s.id)!.providerSessionId!;
  const slug = join(projects, store.getSession(s.id)!.cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(slug, { recursive: true });
  writeFileSync(join(slug, `${sid}.jsonl`), JSON.stringify({ type: "user", timestamp: "2026-12-29T10:00:00Z", message: { content: "ecrit depuis l'app Claude" } }) + "\n");
  events.length = 0;
  extraEnv = {};
  await mgr.switchProvider(s.id, "antigravity");
  await until((e) => e.type === "turn_complete");
  const reply = events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("");
  assert.match(reply, /ecrit depuis l'app Claude/);
  assert.match(readFileSync(join(dir, "handoffs", `${s.id}.md`), "utf8"), /ecrit depuis l'app Claude/);

  // Un tour de reprise qui échoue : la reprise reste due.
  events.length = 0;
  store.updateSession(s.id, { handoffPending: true });
  await mgr.prompt(s.id, "quota_once");
  await until((e) => e.type === "error");
  await until(() => store.getSession(s.id)!.status === "idle");
  assert.equal(store.getSession(s.id)!.handoffPending, true);
});

test("après une relance, les agents qui tournaient reviennent sans message", async () => {
  const liveFile = join(dir, "live.json");
  mgr = manager({ liveFile });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  assert.deepEqual(JSON.parse(readFileSync(liveFile, "utf8")), [s.id]);
  mgr.garderActifs();
  await mgr.shutdown();
  mgr = manager({ liveFile });
  events.length = 0;
  assert.deepEqual(await mgr.relancerActifs(), [s.id]);
  assert.ok(!events.some((e) => e.type === "user_message" || e.type === "turn_complete"));
  assert.deepEqual(JSON.parse(readFileSync(liveFile, "utf8")), [s.id]);
});

test("un agent venu d'un terminal puis mené par HUD revient aussi ; pas celui qu'un terminal tient", async () => {
  const liveFile = join(dir, "live-terminal.json");
  const dehors = (conversation: string, name: string) => ({ conversation, pid: 1, name, cwd: dir, status: "idle" as const, background: false, startedAt: 0, tmux: null, projects: join(dir, "projects") });
  mgr = manager({ liveFile });
  const repris = mgr.adoptOutside(dehors("conv-reprise", "Harness"), new Set(["conv-reprise"]))!;
  const tenu = mgr.adoptOutside(dehors("conv-tenue", "CTO"), new Set(["conv-reprise", "conv-tenue"]))!;
  assert.notEqual(repris, tenu);
  mgr.garderActifs();
  await mgr.shutdown();
  writeFileSync(liveFile, JSON.stringify([repris, tenu]));
  mgr = manager({ liveFile });
  mgr.setOutside(tenu, dehors("conv-tenue", "CTO")); // le suivi le voit avant la réouverture
  assert.deepEqual(await mgr.relancerActifs(), [repris]);
});

test("une conversation Claude neuve, ouverte par une bascule, porte le nom de l'agent", async () => {
  mgr = manager();
  const s = await mgr.create({ provider: "antigravity", cwd: dir, title: "DA" });
  await mgr.switchProvider(s.id, "claude");
  await until(() => store.getSession(s.id)!.status === "idle");
  events.length = 0;
  await mgr.prompt(s.id, "mon-nom");
  await until((e) => e.type === "turn_complete");
  const reply = events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("");
  assert.match(reply, /nom=DA/);
});

test("le nom de l'agent est posé sur sa conversation Antigravity, et reposé après chaque tour", async () => {
  const file = join(dir, "resumes.db");
  const agy = new DatabaseSync(file);
  agy.exec("CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT)");
  mgr = manager({ antigravitySummaries: file });
  const s = await mgr.create({ provider: "antigravity", cwd: dir, title: "DA" });
  const sid = store.getSession(s.id)!.providerSessionId!;
  const titre = () => (agy.prepare("SELECT title FROM conversation_summaries WHERE conversation_id = ?").get(sid) as any).title;
  agy.prepare("INSERT INTO conversation_summaries VALUES (?, ?)").run(sid, "Titre inventé");
  await mgr.prompt(s.id, "bonjour");
  await until((e) => e.type === "turn_complete");
  assert.equal(titre(), "DA");
  agy.close();
});

test("mode sans aucune demande : refusé dès la création tant que le réglage l'interdit", async () => {
  await assert.rejects(() => mgr.create({ provider: "claude", cwd: dir, mode: "bypassPermissions" }), /contournement des autorisations est désactivé/);
});

test("devant une autorisation en attente, le message de l'humain passe devant : la demande est retirée", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "permission");
  await until((e) => e.type === "permission_request");
  await mgr.prompt(s.id, "plus urgent");
  await until((e) => e.type === "message_unqueued" && (e.payload as any).reason === "sent");
  await until(() => events.filter((e) => e.type === "turn_complete").length >= 2);
  const dits = events.filter((e) => e.type === "user_message").map((e) => (e.payload as any).text);
  assert.deepEqual(dits, ["permission", "plus urgent"]);
  assert.ok(events.some((e) => e.type === "permission_resolved"));
});

test("devant une question en attente, le message de l'humain passe devant, avec la consigne de la redemander", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question");
  await until((e) => e.type === "question_request");
  await mgr.prompt(s.id, "plus urgent");
  await until((e) => e.type === "question_resolved");
  await until(() => events.filter((e) => e.type === "turn_complete").length >= 2);
  assert.equal(mgr.get(s.id)!.status, "idle");
  assert.ok(events.some((e) => e.type === "assistant_text_delta" && JSON.stringify(e.payload).includes(REDEMANDE.slice(0, 20))), "l'agent a reçu la consigne");
});

test("après une relance du service, une autorisation que plus personne n'attend quitte l'écran, et c'est dit", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "permission");
  await until((e) => e.type === "permission_request");
  await mgr.shutdown();
  mgr = manager();
  assert.deepEqual(store.openPermissions(s.id), []);
  assert.match(JSON.stringify(store.eventsSince(s.id, 0, "antigravity")), /demande d'autorisation est tombée/);
});

test("un agent Antigravity part sur Néon moyen, tout autorisé, au lancement comme à la bascule ; un choix fait se garde", async () => {
  extraEnv = { FAKE_CONFIG: "1", FAKE_GEMINI: "1" };
  const reglage = (id: string) => {
    const s = mgr.get(id)!;
    return [s.model, s.options.find((o) => o.id === "effort")?.value, s.mode];
  };
  const neuf = await mgr.create({ provider: "antigravity", cwd: dir });
  assert.deepEqual(reglage(neuf.id), ["gemini-4-neon", "medium", "bypassPermissions"]);
  const choisi = await mgr.create({ provider: "antigravity", cwd: dir, model: "gemini-4-carbon", mode: "plan" });
  assert.deepEqual(reglage(choisi.id), ["gemini-4-carbon", "high", "plan"]);
  const passe = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.switchProvider(passe.id, "antigravity");
  assert.deepEqual(reglage(passe.id), ["gemini-4-neon", "medium", "bypassPermissions"]);
});

test("tout autorisé : le geste normal d'un agent Antigravity passe sans carte à valider ; un mode qui demande le remet", async () => {
  extraEnv = { FAKE_CONFIG: "1", FAKE_GEMINI: "1" };
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "permission");
  await until((e) => e.type === "turn_complete");
  assert.equal((events.find((e) => e.type === "permission_resolved")!.payload as any).outcome, "selected");
  assert.equal(events.some((e) => e.type === "session_info" && (e.payload as any).mode === "auto"), false);
  assert.equal(mgr.get(s.id)!.mode, "bypassPermissions");
  await mgr.setMode(s.id, "default");
  events.length = 0;
  await mgr.prompt(s.id, "permission");
  await until((e) => e.type === "permission_request");
  assert.equal(mgr.get(s.id)!.status, "waiting_permission");
});

test("tout autorisé : ce qu'une garde du harnais force reste posé à l'humain", async () => {
  extraEnv = { FAKE_CONFIG: "1", FAKE_GEMINI: "1" };
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "permission garde");
  const p = (await until((e) => e.type === "permission_request")) as any;
  assert.match(p.payload.guard, /GARDE/);
  assert.equal(mgr.get(s.id)!.status, "waiting_permission");
  assert.equal(events.some((e) => e.type === "permission_resolved"), false);
});
