// Le confort : nommer une session, la ranger aux archives, chercher dans ce qui
// s'est dit, et garder la machine éveillée pendant qu'un agent travaille.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { Awake, keeperFor, type Keeper } from "../src/awake.ts";
import { excerpt, find, fold, preview, searchSegments, segments, type Segment } from "../src/search.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const auth = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };
let dir: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;
let vus: SessionSummary[] = [];

const api = async (method: string, path: string, body?: unknown, headers: Record<string, string> = auth) => {
  const r = await fetch(`http://${base}${path}`, { method, headers: body === undefined ? { ...(headers.authorization ? { authorization: headers.authorization } : {}) } : headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
};
const repos = async (id: string) => {
  for (let i = 0; i < 600 && mgr.get(id)!.status !== "idle"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(mgr.get(id)!.status, "idle");
};

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-confort-"));
  mkdirSync(join(dir, "Projet"));
  store = new Store(":memory:");
  mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
  mgr.on("session", (s: SessionSummary) => vus.push(s));
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null }, manager: mgr, providers: () => [{ id: "claude", name: "Claude", available: true }] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `127.0.0.1:${(app.server.address() as { port: number }).port}`;
});
after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

// ── chercher ─────────────────────────────────────────────────────────────

test("la recherche ignore majuscules et accents, et rend le passage d'origine", () => {
  assert.equal(fold("Éléphant ÇA"), "elephant ca");
  assert.equal(find("Le Dépôt d'essai", fold("DEPOT")), 3);
  assert.equal(find("déjà là : le dépôt", "depot"), 13); // les accents d'avant ne décalent pas la place trouvée
  // Un texte dont les accents sont écrits à part (lettre, puis accent) : la place rendue est celle du texte d'origine.
  assert.equal(find("déjà là : le dépôt".normalize("NFD"), "depot"), 16);
  assert.equal(find("rien ici", "depot"), -1);
  assert.equal(find("quelque chose", ""), -1);
  const long = "a".repeat(100) + " le mot\ncherché  est ici " + "b".repeat(200);
  const i = find(long, "cherche");
  assert.equal(excerpt(long, i, 7), "…" + "a".repeat(32) + " le mot cherché est ici " + "b".repeat(70) + "…"); // 40 signes avant, 80 après
  assert.equal(excerpt("court texte", 0, 5), "court texte");
});

test("les morceaux d'une réponse se recollent, un outil ou la fin du tour les sépare", () => {
  const row = (id: string, seq: number, type: string, payload: unknown = {}) => ({ id, seq, type, payload: JSON.stringify(payload) });
  const rows = [
    row("s1", 1, "user_message", { text: "Bonjour" }),
    row("s1", 2, "assistant_text_delta", { text: "Voici le dé" }),
    row("s1", 3, "assistant_text_delta", { text: "pôt." }),
    row("s1", 4, "tool_use_start", { title: "Lire" }),
    row("s1", 5, "assistant_text_delta", { text: "Suite" }),
    row("s1", 6, "turn_complete"),
    row("s2", 1, "assistant_text_delta", { text: "Autre " }),
    row("s2", 2, "assistant_text_delta", { text: "session" }),
    row("s2", 3, "user_message", { text: "" }),
    row("s3", 1, "assistant_text_delta", { text: "seule" }),
  ];
  assert.deepEqual([...segments(rows)], [
    { sessionId: "s1", seq: 1, role: "user", text: "Bonjour" },
    { sessionId: "s1", seq: 2, role: "assistant", text: "Voici le dépôt." },
    { sessionId: "s1", seq: 5, role: "assistant", text: "Suite" },
    { sessionId: "s2", seq: 1, role: "assistant", text: "Autre session" },
    { sessionId: "s2", seq: 3, role: "user", text: "" },
    { sessionId: "s3", seq: 1, role: "assistant", text: "seule" },
  ]);
  // Deux sessions qui se suivent sans rien entre elles ne se recollent pas.
  assert.deepEqual([...segments([row("a", 1, "assistant_text_delta", { text: "fin" }), row("b", 1, "assistant_text_delta", { text: "début" })])].map((s) => s.text), ["fin", "début"]);
  // Le mot coupé entre deux morceaux se trouve quand même.
  assert.deepEqual(searchSegments(segments(rows), "depot"), [{ sessionId: "s1", seq: 2, role: "assistant", excerpt: "Voici le dépôt." }]);
});

test("la liste des passages : trois au plus par session, une limite, pas de recherche d'une lettre", () => {
  const seg = (sessionId: string, seq: number, text: string): Segment => ({ sessionId, seq, role: "user", text });
  const tout = [seg("a", 1, "mot un"), seg("a", 2, "mot deux"), seg("a", 3, "rien"), seg("a", 4, "mot trois"), seg("a", 5, "mot quatre"), seg("b", 1, "mot cinq"), seg("c", 1, "mot six")];
  assert.deepEqual(searchSegments(tout, " MOT ").map((h) => h.sessionId + h.seq), ["a1", "a2", "a4", "b1", "c1"]);
  assert.deepEqual(searchSegments(tout, "mot", 2).map((h) => h.sessionId + h.seq), ["a1", "a2"]);
  assert.deepEqual(searchSegments(tout, "mot", 20, 1).map((h) => h.sessionId + h.seq), ["a1", "b1", "c1"]);
  assert.deepEqual(searchSegments(tout, "m"), []);
  assert.deepEqual(searchSegments(tout, "   "), []);
  assert.deepEqual(searchSegments(tout, "absent"), []);
});

test("chercher dans les conversations par le service : avec le jeton, et dans ce qui s'est vraiment dit", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  await mgr.prompt(s.id, "parle-moi du Réséda");
  await repos(s.id);
  assert.equal((await api("GET", "/api/search?q=reseda", undefined, {})).status, 401);
  // Une seconde session, plus récente, parle du même mot : elle passe devant, et ses passages restent ensemble.
  const t = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  await mgr.prompt(t.id, "le réséda encore");
  await repos(t.id);
  assert.deepEqual((await api("GET", "/api/search?q=reseda")).body.hits.map((h: any) => h.sessionId), [t.id, t.id, s.id, s.id]);
  await mgr.remove(t.id);
  const r = (await api("GET", "/api/search?q=" + encodeURIComponent("RESEDA"))).body.hits;
  assert.deepEqual(r.map((h: any) => [h.sessionId, h.role]), [[s.id, "user"], [s.id, "assistant"]]);
  assert.equal(r[0].excerpt, "parle-moi du Réséda");
  assert.match(r[1].excerpt, /reçu : parle-moi du Réséda/); // « Bonjour, » et « reçu : … » arrivent en deux morceaux
  assert.deepEqual((await api("GET", "/api/search?q=introuvable-ici")).body, { hits: [], partiel: false });
  assert.deepEqual((await api("GET", "/api/search")).body, { hits: [], partiel: false });
  // Une session supprimée ne se trouve plus.
  await mgr.remove(s.id);
  assert.deepEqual((await api("GET", "/api/search?q=reseda")).body, { hits: [], partiel: false });
});

// ── nommer, ranger ───────────────────────────────────────────────────────

test("un nom donné par l'humain tient : le titre proposé ensuite par l'agent ne le remplace pas", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  assert.equal(s.title, "Projet");
  assert.equal("titleFixed" in s, false);
  // Sans nom donné, l'agent nomme la session.
  await mgr.prompt(s.id, "bonjour");
  await repos(s.id);
  assert.equal(mgr.get(s.id)!.title, "Titre donné par l'agent");
  const r = await api("PATCH", `/api/sessions/${s.id}`, { title: "  Refonte\n de l'accueil  " });
  assert.equal(r.status, 200);
  assert.equal(r.body.title, "Refonte de l'accueil");
  await mgr.prompt(s.id, "encore");
  await repos(s.id);
  assert.equal(mgr.get(s.id)!.title, "Refonte de l'accueil");
  assert.match((await api("PATCH", `/api/sessions/${s.id}`, { title: "   " })).body.error, /il faut un nom/);
  assert.equal((await api("PATCH", `/api/sessions/${s.id}`, { title: "x".repeat(300) })).body.title.length, 120);
  assert.equal((await api("PATCH", "/api/sessions/inconnue", { title: "x" })).status, 400);
  assert.equal((await api("PATCH", `/api/sessions/${s.id}`, { title: "pirate" }, { "content-type": "application/json" })).status, 401);
  // Le nom survit à un redémarrage : il est dans la base, avec sa marque.
  assert.equal(store.getSession(s.id)!.titleFixed, true);
});

test("archiver éteint l'agent et garde le fil ; pas en plein tour ; écrire ressort la session", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  assert.equal(s.archived, false);
  await mgr.prompt(s.id, "lent");
  for (let i = 0; i < 300 && mgr.get(s.id)!.status !== "running"; i++) await new Promise((r) => setTimeout(r, 10));
  const tot = await api("PATCH", `/api/sessions/${s.id}`, { archived: true });
  assert.equal(tot.status, 400);
  assert.match(tot.body.error, /travaille encore/);
  assert.equal(mgr.get(s.id)!.archived, false);
  mgr.cancel(s.id);
  await repos(s.id);
  const agent = (mgr as any).live.get(s.id).conn;
  const fil = store.eventsSince(s.id, 0, "claude").length;
  vus = [];
  const range = await api("PATCH", `/api/sessions/${s.id}`, { archived: true });
  assert.equal(range.body.archived, true);
  assert.equal(range.body.status, "idle");
  await agent.done; // son agent s'éteint
  assert.equal((mgr as any).live.has(s.id), false);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(store.eventsSince(s.id, 0, "claude").length, fil); // ni erreur ni rien d'autre écrit au fil
  assert.equal(vus.every((v) => v.status === "idle"), true);
  assert.equal(mgr.list().find((x) => x.id === s.id)!.archived, true); // elle reste dans la liste, marquée
  // La ressortir à la main, la ranger de nouveau, puis lui écrire : elle revient d'elle-même et répond.
  assert.equal((await api("PATCH", `/api/sessions/${s.id}`, { archived: false })).body.archived, false);
  assert.equal((await api("PATCH", `/api/sessions/${s.id}`, { archived: true })).body.archived, true);
  await mgr.prompt(s.id, "me revoilà");
  assert.equal(mgr.get(s.id)!.archived, false);
  await repos(s.id);
  assert.match(store.eventsSince(s.id, fil, "claude").filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join(""), /reçu : me revoilà/);
});

// ── garder la machine éveillée ───────────────────────────────────────────

test("la commande qui retient la veille dépend du système ; ailleurs, on ne fait rien", () => {
  assert.deepEqual(keeperFor("darwin"), { command: "caffeinate", args: ["-i"] });
  assert.equal(keeperFor("linux")!.command, "systemd-inhibit");
  const winPwsh = keeperFor("win32", { ProgramFiles: "C:\\Program Files" }, (p) => p.endsWith("pwsh.exe"))!;
  assert.match(winPwsh.command, /pwsh\.exe$/i);
  assert.match(winPwsh.args.join(" "), /SetThreadExecutionState\(2147483649\)/);
  const winFallback = keeperFor("win32", { WINDIR: "C:\\Windows" }, () => false)!;
  assert.match(winFallback.command, /conhost\.exe$/i);
  assert.equal(winFallback.args[0], "--headless");
  assert.equal(winFallback.args[1], "powershell.exe");
  assert.match(winFallback.args.join(" "), /SetThreadExecutionState\(2147483649\)/);
  assert.equal(keeperFor("freebsd"), null);
});

test("la machine est retenue tant qu'une session travaille, et relâchée un peu après la dernière", async () => {
  const K: Keeper = { command: "retient", args: [] };
  let lances = 0;
  let tues = 0;
  let sortie: (() => void) | null = null;
  const start = () => (lances++, { kill: () => void tues++, on: (e: string, cb: () => void) => void (e === "exit" && (sortie = cb)) });
  const a = new Awake({ keeper: K, start, lingerMs: 60 });
  assert.equal(a.held, false);
  a.note("s1", "idle");
  assert.equal(lances, 0);
  a.note("s1", "running");
  a.note("s2", "running");
  assert.deepEqual([lances, a.held], [1, true]); // une seule retenue pour deux sessions
  a.note("s1", "idle");
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual([tues, a.held], [0, true]); // l'autre travaille encore
  // Une session qui attend l'humain ne retient pas la machine.
  a.note("s2", "waiting_permission");
  assert.equal(a.held, true); // pas tout de suite : un message en attente peut repartir
  a.note("s2", "running");
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual([tues, a.held], [0, true]); // repartie à temps : le délai est annulé
  a.note("s2", "idle");
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual([lances, tues, a.held], [1, 1, false]);
  // Elle reprend au tour suivant ; la commande qui s'arrête d'elle-même est notée, puis relancée au besoin.
  a.note("s1", "running");
  assert.deepEqual([lances, a.held], [2, true]);
  sortie!();
  assert.equal(a.held, false);
  a.note("s2", "running");
  assert.equal(lances, 3);
  a.release();
  assert.deepEqual([tues, a.held], [2, false]);
  // Sans commande pour ce système, ou si elle ne se lance pas : rien ne casse.
  const sans = new Awake({ keeper: null, start });
  sans.note("s", "running");
  assert.deepEqual([lances, sans.held], [3, false]);
  const casse = new Awake({ keeper: K, start: () => { throw new Error("commande absente"); } });
  casse.note("s", "running");
  assert.equal(casse.held, false);
  casse.release();
  // Une session qui attend l'humain ne retient rien : la machine est relâchée, comme au repos.
  const attente = new Awake({ keeper: K, start, lingerMs: 30 });
  attente.note("s", "running");
  attente.note("s", "waiting_question");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(attente.held, false);
});

// ── l'aperçu et l'épinglage (la liste du téléphone) ─────────────────────

test("l'aperçu d'un message : une ligne lisible, sans code ni mise en forme, coupée sur un mot", () => {
  assert.equal(preview("## Bilan\n\n- **fait** : le `cockpit` tourne\n- voir [la notice](https://exemple.invalid/x)"), "Bilan fait : le cockpit tourne voir la notice");
  assert.equal(preview("Avant\n```ts\nconst secret = 1;\n```\nAprès"), "Avant Après");
  assert.equal(preview("Bloc ouvert\n```\nsans fin"), "Bloc ouvert");
  assert.equal(preview("> une citation\n1. premier\n2) second"), "une citation premier second");
  assert.equal(preview("   \n  "), null);
  assert.equal(preview("```\nque du code\n```"), null);
  const long = preview("alpha beta gamma ".repeat(20))!;
  assert.equal(long.endsWith("…"), true);
  assert.equal(long.length <= 161, true);
  assert.match(long, /(alpha|beta|gamma)…$/); // coupé entre deux mots, pas au milieu
  assert.equal(preview("x".repeat(200))!.length, 161); // un seul mot trop long : coupé net
  // Le seul espace est tout au début : couper là ne laisserait presque rien, on coupe net.
  assert.equal(preview("court " + "x".repeat(200))!.length, 161);
  assert.equal(preview("court", 160), "court");
});

test("l'aperçu suit la conversation : le message envoyé, puis la réponse à la fin du tour", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  assert.equal(s.preview, null);
  await mgr.prompt(s.id, "lent **demain**");
  for (let i = 0; i < 300 && mgr.get(s.id)!.status !== "running"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(mgr.get(s.id)!.preview, "lent demain"); // pendant le tour : ce qu'on a envoyé
  await mgr.cancel(s.id);
  await repos(s.id);
  await mgr.prompt(s.id, "bonjour");
  await repos(s.id);
  assert.equal(mgr.get(s.id)!.preview, "Bonjour, reçu : bonjour"); // après : le début de la réponse
  assert.equal(store.getSession(s.id)!.preview, "Bonjour, reçu : bonjour"); // gardé dans la base
  // Un tour sans texte de réponse garde l'aperçu de ce qu'on a envoyé.
  await mgr.prompt(s.id, "silence, s'il te plaît");
  await repos(s.id);
  assert.equal(mgr.get(s.id)!.preview, "silence, s'il te plaît");
  // Un agent qui meurt au milieu de sa réponse : ce début de réponse ne se mêle pas à celle d'après.
  await mgr.prompt(s.id, "plante");
  for (let i = 0; i < 300 && !["idle", "error"].includes(mgr.get(s.id)!.status); i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 100));
  await mgr.prompt(s.id, "bonjour");
  await repos(s.id);
  assert.equal(mgr.get(s.id)!.preview, "Bonjour, reçu : bonjour");
});

test("épingler garde la session en tête : par le service, avec le jeton, et ça tient", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  assert.equal(s.pinned, false);
  const r = await api("PATCH", `/api/sessions/${s.id}`, { pinned: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.pinned, true);
  assert.equal(r.body.archived, false); // épingler ne touche à rien d'autre
  assert.equal(store.getSession(s.id)!.pinned, true);
  assert.equal(vus.filter((x) => x.id === s.id).at(-1)!.pinned, true); // les autres écrans l'apprennent
  assert.equal((await api("PATCH", `/api/sessions/${s.id}`, { pinned: 0 })).body.pinned, true); // une valeur qui n'est pas oui ou non ne change rien
  assert.throws(() => mgr.pin("inconnue", true), /session inconnue/);
  assert.equal((await api("PATCH", `/api/sessions/${s.id}`, { pinned: false })).body.pinned, false);
  assert.equal((await api("PATCH", "/api/sessions/inconnue", { pinned: true })).status, 400);
  assert.equal((await api("PATCH", `/api/sessions/${s.id}`, { pinned: true }, { "content-type": "application/json" })).status, 401);
});
