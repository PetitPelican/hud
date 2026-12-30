// Le serveur de bout en bout, avec le faux agent : rien sans jeton, un tour
// suivi par le fil, la reprise après une coupure, l'autorisation à distance.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { findPython } from "../src/harnais.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { ServerMessage } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
let dir: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-srv-"));
  mkdirSync(join(dir, "Projet"));
  mkdirSync(join(dir, "Equipe", "agents", "OPS"), { recursive: true });
  store = new Store(":memory:");
  mgr = new SessionManager(store, {
    roots: [dir],
    attachmentsDir: join(dir, "attachments"),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }),
  });
  app = await buildServer({
    config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null, allowedHosts: ["hud.example.org"] },
    manager: mgr,
    providers: () => [
      { id: "claude", name: "Claude", available: true },
      { id: "antigravity", name: "Antigravity", available: false, reason: "essai" },
    ],
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const a = app.server.address() as { port: number };
  base = `127.0.0.1:${a.port}`;
});

after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const auth = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };

/** Un fil ouvert, avec tout ce qu'il a reçu et de quoi attendre un message. */
function open(headers: Record<string, string> = { authorization: "Bearer " + TOKEN }) {
  const got: ServerMessage[] = [];
  // Le client WebSocket de Node accepte des en-têtes ; un navigateur enverrait le témoin de connexion.
  const ws = new WebSocket(`ws://${base}/ws`, { headers } as any);
  ws.addEventListener("message", (e) => got.push(JSON.parse(String(e.data))));
  const ready = new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", () => reject(new Error("fil refusé")));
  });
  const until = (pred: (m: ServerMessage) => boolean, ms = 8000) =>
    new Promise<ServerMessage>((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => {
        const f = got.find(pred);
        if (f) return resolve(f);
        if (Date.now() - t0 > ms) return reject(new Error("message attendu jamais venu : " + JSON.stringify(got.map((m) => m.type))));
        setTimeout(tick, 10);
      };
      tick();
    });
  const say = (m: unknown) => ws.send(JSON.stringify(m));
  return { ws, got, ready, until, say };
}

const isEvent = (type: string) => (m: ServerMessage) => m.type === "event" && m.event.type === type;

test("rien ne répond sans le jeton, sauf l'état de santé", async () => {
  assert.equal((await fetch(`http://${base}/api/health`)).status, 200);
  assert.equal((await fetch(`http://${base}/api/bootstrap`)).status, 401);
  assert.equal((await fetch(`http://${base}/api/bootstrap`, { headers: { authorization: "Bearer faux" } })).status, 401);
  assert.equal((await fetch(`http://${base}/api/sessions`, { method: "POST", body: "{}", headers: { "content-type": "application/json" } })).status, 401);
  await assert.rejects(() => open({}).ready, /refusé/);
});

// Audit du CTO, 21/12 : le routeur décode le chemin avant de choisir la route ; un contrôle fait sur
// l'adresse brute laissait passer « /%61pi/… » et « /w%73 » sans jeton. La décision suit la route choisie.
test("un chemin encodé n'échappe pas au jeton", async () => {
  for (const p of ["/%61pi/bootstrap", "/%61%70%69/bootstrap", "/api/%62ootstrap", "/host-preview/inconnu/x"]) {
    assert.equal((await fetch(`http://${base}${p}`)).status, 401, p);
  }
  const post = await fetch(`http://${base}/%61pi/sessions`, { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  assert.equal(post.status, 401);
  for (const p of ["/w%73", "/%77s", "/ws/host/%69nconnu"]) {
    const ws = new WebSocket(`ws://${base}${p}`);
    await assert.rejects(
      new Promise<void>((resolve, reject) => {
        ws.addEventListener("open", () => (ws.close(), resolve()));
        ws.addEventListener("error", () => reject(new Error("fil refusé")));
      }),
      /refusé/,
      p,
    );
  }
  // Ce qui reste public : l'état de santé, même encodé, et la connexion.
  assert.equal((await fetch(`http://${base}/%61pi/health`)).status, 200);
});

/** Une requête avec un en-tête Host choisi (fetch ne le laisse pas changer). */
function avecHote(path: string, host: string, headers: Record<string, string> = {}): Promise<number> {
  const [h, port] = base.split(":");
  return new Promise((resolve, reject) => {
    const r = httpRequest({ host: h, port: Number(port), path, setHost: host !== "", headers: host ? { ...headers, host } : headers }, (res) => (res.resume(), resolve(res.statusCode ?? 0)));
    r.on("error", reject);
    r.end();
  });
}

// Audit d'Archi et du CTO, 22/12 : sans contrôle du Host, une page d'un site dont le nom se résout soudain en
// 127.0.0.1 (rebinding DNS) parle au service comme si elle était chez elle. Seuls passent les adresses IP, localhost,
// les noms du tunnel privé et ceux qu'on déclare (COCKPIT_ALLOWED_HOSTS).
test("un nom d'hôte inconnu est refusé, même avec le jeton et sur les routes publiques", async () => {
  const port = base.split(":")[1];
  for (const p of ["/api/bootstrap", "/api/health", "/", "/api/login"]) {
    assert.equal(await avecHote(p, `attaque.example:${port}`, { authorization: "Bearer " + TOKEN }), 403, p);
  }
  // Sans Host du tout, Node refuse lui-même (400) : jamais 200.
  assert.ok([400, 403].includes(await avecHote("/api/bootstrap", "", { authorization: "Bearer " + TOKEN })), "sans Host");
  for (const h of [`127.0.0.1:${port}`, `localhost:${port}`, `LOCALHOST:${port}`, `[::1]:${port}`, `192.168.1.20:${port}`, "poste.tail1234.ts.net", "hud.example.org"]) {
    assert.equal(await avecHote("/api/bootstrap", h, { authorization: "Bearer " + TOKEN }), 200, h);
  }
  // Un nom proche d'un nom admis ne passe pas.
  for (const h of ["hud.example.org.attaque.example", "localhost.attaque.example", "ts.net.attaque.example"]) {
    assert.equal(await avecHote("/api/health", h), 403, h);
  }
});

test("la connexion pose un témoin, et un faux jeton n'en pose pas", async () => {
  const bad = await fetch(`http://${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "faux" }) });
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get("set-cookie"), null);
  const ok = await fetch(`http://${base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: TOKEN }) });
  assert.equal(ok.status, 200);
  const c = ok.headers.get("set-cookie")!;
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Strict/);
  const withCookie = await fetch(`http://${base}/api/bootstrap`, { headers: { cookie: c.split(";")[0]! } });
  assert.equal(withCookie.status, 200);
});

test("une page d'un autre site est refusée même avec le témoin", async () => {
  const r = await fetch(`http://${base}/api/bootstrap`, { headers: { ...auth, origin: "https://ailleurs.example" } });
  assert.equal(r.status, 403);
  const meme = await fetch(`http://${base}/api/bootstrap`, { headers: { ...auth, origin: `http://${base}` } });
  assert.equal(meme.status, 200);
});

test("le démarrage donne fournisseurs, dossiers (agents d'équipe compris) et sessions", async () => {
  const b = (await (await fetch(`http://${base}/api/bootstrap`, { headers: auth })).json()) as any;
  assert.deepEqual(b.providers.map((p: any) => [p.id, p.available]), [["claude", true], ["antigravity", false]]);
  assert.deepEqual(b.projects.map((p: any) => p.name), ["Equipe", "Equipe · OPS", "Projet"]);
  assert.equal(typeof b.machine, "string");
  assert.ok(b.machine.length > 0, "le service dit le nom de sa machine");
});

test("un tour suivi par le fil, puis la reprise après une coupure ne rend que la suite", async () => {
  const created = await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) });
  assert.equal(created.status, 200);
  const s = (await created.json()) as any;
  const a = open();
  await a.ready;
  a.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  await a.until((m) => m.type === "replay_done");
  a.say({ type: "prompt", sessionId: s.id, text: "salut" });
  await a.until(isEvent("turn_complete"));
  const seqs = a.got.filter((m) => m.type === "event").map((m: any) => m.event.seq);
  assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(a.got.some((m) => m.type === "session" && m.session.status === "running"), "l'état de la session suit");
  a.ws.close();
  // L'écran revient (sortie de veille) : il dit où il en était.
  const b = open();
  await b.ready;
  b.say({ type: "subscribe", sessionId: s.id, lastSeq: 7 });
  const done = (await b.until((m) => m.type === "replay_done")) as any;
  assert.equal(done.lastSeq, 10);
  assert.deepEqual(b.got.filter((m) => m.type === "event").map((m: any) => m.event.seq), [8, 9, 10]);
  // TÉMOIN : un fil non abonné ne reçoit aucun événement de cette session.
  const c = open();
  await c.ready;
  b.say({ type: "prompt", sessionId: s.id, text: "encore" });
  await b.until((m) => m.type === "event" && m.event.type === "turn_complete" && m.event.seq > 10);
  assert.equal(c.got.filter((m) => m.type === "event").length, 0);
  b.ws.close();
  c.ws.close();
});

test("une autorisation se donne par le fil, depuis un autre écran que celui qui a écrit", async () => {
  const s = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) })).json()) as any;
  const pc = open();
  const tel = open();
  await Promise.all([pc.ready, tel.ready]);
  pc.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  tel.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  pc.say({ type: "prompt", sessionId: s.id, text: "permission" });
  const ask = (await tel.until(isEvent("permission_request"))) as any;
  tel.say({ type: "permission", sessionId: s.id, requestId: ask.event.payload.requestId, optionId: "allow" });
  await pc.until(isEvent("turn_complete"));
  assert.ok(pc.got.some((m: any) => m.type === "event" && m.event.type === "assistant_text_delta" && m.event.payload.text === "commande exécutée"));
  // Une seconde réponse à la même demande est dite, pas avalée.
  tel.say({ type: "permission", sessionId: s.id, requestId: ask.event.payload.requestId, optionId: "allow" });
  const err = (await tel.until((m) => m.type === "error")) as any;
  assert.match(err.message, /n'attend plus/);
  pc.ws.close();
  tel.ws.close();
});

test("un message mal formé est signalé sans casser le fil", async () => {
  const a = open();
  await a.ready;
  a.ws.send("pas du json");
  a.say({ type: "prompt", sessionId: "x", text: "" });
  await a.until((m) => m.type === "error");
  a.say({ type: "ping" });
  await a.until((m) => m.type === "pong");
  a.ws.close();
});

test("les modifications d'un dossier se lisent : fichier changé, fichier neuf, compte des lignes", async () => {
  const repo = join(dir, "Projet");
  const g = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  g("init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "un\ndeux\n");
  g("add", "-A");
  g("-c", "user.name=essai", "-c", "user.email=essai@example.invalid", "commit", "-qm", "départ");
  writeFileSync(join(repo, "a.txt"), "un\ntrois\nquatre\n");
  writeFileSync(join(repo, "neuf.txt"), "x\ny\n");
  const s = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: repo }) })).json()) as any;
  const st = (await (await fetch(`http://${base}/api/sessions/${s.id}/git`, { headers: auth })).json()) as any;
  assert.equal(st.repo, true);
  assert.equal(st.branch, "main");
  const byPath = Object.fromEntries(st.files.map((f: any) => [f.path, f]));
  assert.deepEqual([byPath["a.txt"].added, byPath["a.txt"].removed], [2, 1]);
  assert.deepEqual([byPath["neuf.txt"].status, byPath["neuf.txt"].added], ["??", 2]);
  assert.deepEqual([st.added, st.removed], [4, 1]);
  assert.match(st.diff, /\+trois/);
  assert.match(st.diff, /neuf\.txt/);
  assert.equal((await fetch(`http://${base}/api/sessions/inconnue/git`, { headers: auth })).status, 404);
});

test("l'écran : un fichier construit après le démarrage est servi, un absent ne rend jamais la page", async () => {
  const web = join(dir, "ecran");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "<!doctype html><title>Cockpit</title>");
  const ecran = await buildServer({
    config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: web },
    manager: mgr,
    providers: () => [],
  });
  await ecran.listen({ host: "127.0.0.1", port: 0 });
  const b = `http://127.0.0.1:${(ecran.server.address() as { port: number }).port}`;
  try {
    writeFileSync(join(web, "assets", "neuf.js"), "export {};");
    const neuf = await fetch(b + "/assets/neuf.js");
    assert.equal(neuf.status, 200);
    assert.match(neuf.headers.get("content-type") ?? "", /javascript/);
    const absent = await fetch(b + "/assets/disparu.js");
    assert.equal(absent.status, 404);
    assert.doesNotMatch(await absent.text(), /doctype/i);
    const page = await fetch(b + "/une/adresse/de/l-ecran");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Cockpit/);
    assert.equal((await fetch(b + "/api/nulle-part", { headers: auth })).status, 404);
  } finally {
    await ecran.close();
  }
});

test("une question de l'agent se répond par le fil, depuis un autre écran ; une réponse fausse est dite", async () => {
  const s = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) })).json()) as any;
  const pc = open();
  const tel = open();
  await Promise.all([pc.ready, tel.ready]);
  pc.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  tel.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  pc.say({ type: "prompt", sessionId: s.id, text: "question plusieurs" });
  const q = (await tel.until(isEvent("question_request"))) as any;
  assert.equal(q.event.payload.questions.length, 2);
  await tel.until((m) => m.type === "session" && m.session.status === "waiting_question");
  tel.say({ type: "answer", sessionId: s.id, requestId: q.event.payload.requestId, answers: [{ selected: ["SQLite"] }] });
  const err = (await tel.until((m) => m.type === "error")) as any;
  assert.match(err.message, /une réponse par question/);
  assert.equal(err.requestId, q.event.payload.requestId, "le refus dit de quelle question il parle");
  tel.say({ type: "answer", sessionId: s.id, requestId: q.event.payload.requestId, answers: [{ selected: ["SQLite"] }, { selected: ["Questions", "Aperçu"] }] });
  await pc.until(isEvent("turn_complete"));
  assert.ok(pc.got.some((m: any) => m.type === "event" && m.event.type === "assistant_text_delta" && m.event.payload.text.includes('"q1":"1","q2":["2","3"]')));
  // Écarter une question déjà répondue est dit, pas avalé.
  const avant = tel.got.length;
  tel.say({ type: "dismiss", sessionId: s.id, requestId: q.event.payload.requestId });
  const tard = (await tel.until((m) => m.type === "error" && tel.got.indexOf(m) >= avant)) as any;
  assert.match(tard.message, /n'attend plus/);
  pc.ws.close();
  tel.ws.close();
});

test("une image part par le fil, se relit par son adresse — avec le jeton seulement", async () => {
  const s = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) })).json()) as any;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2 * 1024 * 1024)]); // plus gros que l'ancienne limite du fil
  const a = open();
  await a.ready;
  a.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  await a.until((m) => m.type === "replay_done");
  a.say({ type: "prompt", sessionId: s.id, text: "", images: [{ mimeType: "image/png", data: png.toString("base64"), name: "capture.png" }] });
  const u = ((await a.until(isEvent("user_message"))) as any).event.payload;
  await a.until(isEvent("turn_complete"));
  assert.deepEqual([u.text, u.attachments.length, u.attachments[0].name, u.attachments[0].size], ["", 1, "capture.png", png.length]);
  const url = `http://${base}/api/sessions/${s.id}/attachments/${u.attachments[0].id}`;
  assert.equal((await fetch(url)).status, 401);
  const r = await fetch(url, { headers: auth });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.match(r.headers.get("cache-control")!, /private/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), png);
  for (const faux of [`/api/sessions/${s.id}/attachments/absente12345.png`, `/api/sessions/inconnue/attachments/${u.attachments[0].id}`, `/api/sessions/${s.id}/attachments/..%2F..%2Fpush-keys.json`]) {
    assert.equal((await fetch(`http://${base}${faux}`, { headers: auth })).status, 404, faux);
  }
  // Un message vide, ou une fausse image : dit sur le fil, rien ne part.
  const avant = a.got.filter((m) => m.type === "event").length;
  a.say({ type: "prompt", sessionId: s.id, text: " " });
  assert.match(((await a.until((m) => m.type === "error")) as any).message, /message vide/);
  a.say({ type: "prompt", sessionId: s.id, text: "regarde", images: [{ mimeType: "image/png", data: Buffer.from("pas une image").toString("base64") }] });
  await a.until((m) => m.type === "error" && /pas une image/.test(m.message));
  assert.equal(a.got.filter((m) => m.type === "event").length, avant);
  a.ws.close();
});

test("un message en attente se retire par le fil ; le retirer deux fois est dit", async () => {
  const s = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) })).json()) as any;
  const a = open();
  await a.ready;
  a.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  await a.until((m) => m.type === "replay_done");
  a.say({ type: "prompt", sessionId: s.id, text: "lent" });
  await a.until(isEvent("assistant_text_delta"));
  a.say({ type: "prompt", sessionId: s.id, text: "à retirer" });
  const q = ((await a.until(isEvent("message_queued"))) as any).event.payload;
  assert.equal(q.text, "à retirer");
  a.say({ type: "unqueue", sessionId: s.id, queueId: q.queueId });
  assert.deepEqual(((await a.until(isEvent("message_unqueued"))) as any).event.payload, { queueId: q.queueId, reason: "cancelled" });
  a.say({ type: "unqueue", sessionId: s.id, queueId: q.queueId });
  assert.match(((await a.until((m) => m.type === "error")) as any).message, /n'attend plus/);
  a.say({ type: "cancel", sessionId: s.id });
  await a.until(isEvent("turn_complete"));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(a.got.filter(isEvent("user_message")).length, 1);
  a.ws.close();
});

test("les fichiers d'un projet se cherchent pour être cités, dans les dossiers autorisés seulement", async () => {
  const p = join(dir, "Citer");
  mkdirSync(join(p, "src"), { recursive: true });
  writeFileSync(join(p, "src", "accueil.ts"), "x");
  writeFileSync(join(p, "LISEZMOI.md"), "x");
  const lire = (q: string, entetes: Record<string, string> = auth) => fetch(`http://${base}/api/files?${q}`, { headers: entetes });
  assert.equal((await lire("cwd=" + encodeURIComponent(p), {})).status, 401);
  assert.deepEqual(await (await lire("cwd=" + encodeURIComponent(p) + "&q=acc")).json(), { files: ["src/accueil.ts"] });
  assert.deepEqual(((await (await lire("cwd=" + encodeURIComponent(p))).json()) as any).files.sort(), ["LISEZMOI.md", "src/accueil.ts"]);
  assert.equal((await lire("q=acc")).status, 400);
  const dehors = await lire("cwd=" + encodeURIComponent(tmpdir()) + "&q=a");
  assert.equal(dehors.status, 400);
  assert.match(((await dehors.json()) as any).error, /hors des dossiers autorisés/);
});

test("subscribe avec batch: true renvoie le rejeu groupé en lots `events` avant replay_done", async () => {
  const s = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) })).json()) as any;
  const a = open();
  await a.ready;
  a.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  await a.until((m) => m.type === "replay_done");
  a.say({ type: "prompt", sessionId: s.id, text: "salut lot" });
  await a.until(isEvent("turn_complete"));
  a.ws.close();

  const b = open();
  await b.ready;
  b.say({ type: "subscribe", sessionId: s.id, lastSeq: 0, batch: true });
  const done = (await b.until((m) => m.type === "replay_done")) as any;
  assert.equal(done.lastSeq, 10);
  const batches = b.got.filter((m) => m.type === "events") as Extract<ServerMessage, { type: "events" }>[];
  assert.equal(batches.length, 1, "tous les événements rejoués partent dans un seul lot");
  // Le rejeu est condensé : les deux bouts de la réponse (8 et 9) n'en font qu'un, au rang du dernier. Aucun texte ne se perd.
  assert.deepEqual(batches[0]!.events.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7, 9, 10]);
  const texte = (l: ServerMessage[]) => l.flatMap((m) => (m.type === "event" ? [m.event] : m.type === "events" ? m.events : [])).filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as { text: string }).text).join("");
  assert.ok(texte(a.got).length > 0);
  assert.equal(texte(b.got), texte(a.got), "le texte rejoué est celui reçu en direct");
  assert.equal(b.got.filter((m) => m.type === "event").length, 0, "aucun envoi événement par événement en mode lot");
  b.ws.close();
});

test("la santé du parc se relève par /api/harnais/sante, avec le jeton, sur la racine de l'atelier", async (t) => {
  if (!findPython()) return t.skip("aucun Python 3 sur ce poste");
  // Le faux paquet vit hors de la racine pour ne pas devenir un « projet » des autres essais.
  const paquet = mkdtempSync(join(tmpdir(), "cockpit-srv-paquet-"));
  const prev = process.env.HUD_HARNAIS_ROOT;
  try {
    mkdirSync(join(paquet, "py"));
    mkdirSync(join(paquet, ".claude-plugin"));
    writeFileSync(join(paquet, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "0.21.0" }));
    const fixture = join(import.meta.dirname, "fixtures", "mesure-format1.json");
    writeFileSync(
      join(paquet, "py", "main.py"),
      [
        "import json, sys",
        "a = sys.argv[1:]",
        'assert a[:2] == ["mesure", "--json"], a',
        `m = json.load(open(${JSON.stringify(fixture)}, encoding="utf-8"))`,
        'm["racine"] = a[a.index("--racine") + 1]',
        "print(json.dumps(m))",
        "",
      ].join("\n"),
    );
    process.env.HUD_HARNAIS_ROOT = paquet;
    assert.equal((await fetch(`http://${base}/api/harnais/sante`)).status, 401);
    const r = await fetch(`http://${base}/api/harnais/sante`, { headers: auth });
    assert.equal(r.status, 200);
    const body = (await r.json()) as any;
    assert.equal(body.etat, "ok", body.error);
    assert.equal(body.version, "0.21.0");
    assert.equal(body.racine, dir);
    assert.equal(body.mesure.racine, dir);
    assert.equal(body.mesure.agents.length, 3);

    // Paquet d'avant la mesure : un état « ancien » explicite, toujours en 200, jamais une liste vide.
    writeFileSync(join(paquet, "py", "main.py"), 'import sys\nsys.stderr.write("harnais : sous-commande inconnue\\n")\n');
    const old = (await (await fetch(`http://${base}/api/harnais/sante`, { headers: auth })).json()) as any;
    assert.equal(old.etat, "ancien");
    assert.equal(old.mesure, null);
    assert.match(old.error, /0\.21/);
  } finally {
    if (prev === undefined) delete process.env.HUD_HARNAIS_ROOT;
    else process.env.HUD_HARNAIS_ROOT = prev;
    rmSync(paquet, { recursive: true, force: true });
  }
});

test("Monitoring : lire ne lance rien, une vérification hors liste est refusée, un écart ne part que sur son clic et une seule fois", async (t) => {
  if (!findPython()) return t.skip("aucun Python 3 sur ce poste");
  const paquet = mkdtempSync(join(tmpdir(), "cockpit-srv-verif-"));
  const prev = process.env.HUD_HARNAIS_ROOT;
  try {
    const dossier = join(paquet, "verifications");
    const journal = join(paquet, "appels.jsonl");
    mkdirSync(join(paquet, "py"));
    mkdirSync(join(paquet, ".claude-plugin"));
    mkdirSync(dossier);
    writeFileSync(join(paquet, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "1.0.0" }));
    const liste = [{ numero: 1, nom: "versions", libelle: "Versions", frequence_h: 24, livree: true, duree_max_s: 30 }];
    const res = {
      numero: 1,
      nom: "versions",
      etat: "mauvais",
      quand: "2026-12-22T14:05:00+01:00",
      duree_s: 1,
      paquet: "1.0.0",
      claude_code: null,
      ecarts: [{ agent: "Projet", constat: "sert la 0.9.4", geste: "relancer au repos", destinataire: "agent" }],
      pas_mesure: [],
    };
    writeFileSync(join(dossier, "versions.json"), JSON.stringify(res));
    writeFileSync(
      join(paquet, "py", "main.py"),
      [
        "import json, sys",
        "a = sys.argv[1:]",
        `open(${JSON.stringify(journal)}, "a", encoding="utf-8").write(json.dumps(a) + "\\n")`,
        `if a == ["verifie", "--liste", "--json"]: print(${JSON.stringify(JSON.stringify(liste))})`,
        `elif a == ["verifie", "--dossier"]: print(${JSON.stringify(dossier)})`,
        `elif a == ["verifie", "versions", "--json"]: print(open(${JSON.stringify(join(dossier, "versions.json"))}, encoding="utf-8").read())`,
        "else: sys.exit(2)",
        "",
      ].join("\n"),
    );
    process.env.HUD_HARNAIS_ROOT = paquet;
    const s = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) })).json()) as any;
    const w = open();
    await w.ready;
    w.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
    await w.until((m) => m.type === "replay_done");

    assert.equal((await fetch(`http://${base}/api/harnais/verifications`)).status, 401);
    const rep = (await (await fetch(`http://${base}/api/harnais/verifications`, { headers: auth })).json()) as any;
    assert.equal(rep.etat, "ok", rep.error);
    assert.equal(rep.resultats.versions.etat, "mauvais");
    assert.equal(rep.cibles.versions[0].sessionId, s.id);
    const lus = readFileSync(journal, "utf8")
      .trim()
      .split("\n")
      .map((l) => (JSON.parse(l) as string[]).join(" "));
    assert.ok(
      lus.every((l) => l === "verifie --liste --json" || l === "verifie --dossier"),
      "lire ne lance rien",
    );

    const post = (path: string, body: unknown = {}) => fetch(`http://${base}${path}`, { method: "POST", headers: auth, body: JSON.stringify(body) });
    assert.equal((await post("/api/harnais/verifications/regles/lancer")).status, 400, "hors liste");
    assert.equal((await post("/api/harnais/verifications/..%2Fversions/lancer")).status, 400);
    const lance = await post("/api/harnais/verifications/versions/lancer");
    assert.equal(lance.status, 200);
    assert.equal(((await lance.json()) as any).resultat.nom, "versions");
    assert.ok(!w.got.some(isEvent("user_message")), "lancer n'envoie rien à un agent");

    assert.equal((await post("/api/harnais/verifications/versions/ecarts/0/envoyer", { quand: "2026-12-21T00:00:00+01:00" })).status, 409, "autre résultat");
    const env = await post("/api/harnais/verifications/versions/ecarts/0/envoyer", { quand: res.quand });
    assert.equal(env.status, 200);
    const msg = (await w.until(isEvent("user_message"))) as any;
    assert.match(msg.event.payload.text, /sert la 0\.9\.4/);
    assert.equal((await post("/api/harnais/verifications/versions/ecarts/0/envoyer", { quand: res.quand })).status, 409, "une seule fois");
    const apres = (await (await fetch(`http://${base}/api/harnais/verifications`, { headers: auth })).json()) as any;
    assert.ok(apres.envois.versions["0"].at > 0);
    w.ws.close();
  } finally {
    if (prev === undefined) delete process.env.HUD_HARNAIS_ROOT;
    else process.env.HUD_HARNAIS_ROOT = prev;
    rmSync(paquet, { recursive: true, force: true });
  }
});
// Audit du CTO, 22/12 : la fiche du harnais d'un agent lisait n'importe quel dossier du poste.
test("la fiche du harnais d'un agent ne lit que sous les dossiers autorisés", async () => {
  const dehors = mkdtempSync(join(tmpdir(), "cockpit-dehors-"));
  try {
    for (const cwd of [dehors, join(dir, ".."), join(dir, "Projet", "..", "..")]) {
      const r = await fetch(`http://${base}/api/harnais/agent?cwd=${encodeURIComponent(cwd)}`, { headers: auth });
      assert.equal(r.status, 403, cwd);
    }
    const ok = await fetch(`http://${base}/api/harnais/agent?cwd=${encodeURIComponent(join(dir, "Projet"))}`, { headers: auth });
    assert.equal(ok.status, 200);
  } finally {
    rmSync(dehors, { recursive: true, force: true });
  }
});

test("un envoi renvoyé après une coupure (même identifiant) n'écrit qu'un message, même après un redémarrage", async () => {
  const s = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) })).json()) as any;
  const a = open();
  await a.ready;
  a.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  await a.until((m) => m.type === "replay_done");
  a.say({ type: "prompt", sessionId: s.id, text: "bonjour", clientId: "envoi-0001" });
  assert.deepEqual(await a.until((m) => m.type === "ack"), { type: "ack", sessionId: s.id, clientId: "envoi-0001" });
  await a.until(isEvent("turn_complete"));
  a.ws.close();
  // L'écran n'a pas vu l'accusé : à la reconnexion, il renvoie.
  const b = open();
  await b.ready;
  b.say({ type: "subscribe", sessionId: s.id, lastSeq: 0 });
  await b.until((m) => m.type === "replay_done");
  b.say({ type: "prompt", sessionId: s.id, text: "bonjour", clientId: "envoi-0001" });
  await b.until((m) => m.type === "ack");
  // Pendant un tour, le doublon d'un message mis en file est ignoré aussi.
  b.say({ type: "prompt", sessionId: s.id, text: "lent", clientId: "envoi-0002" });
  await b.until(isEvent("assistant_text_delta"));
  b.say({ type: "prompt", sessionId: s.id, text: "ensuite", clientId: "envoi-0003" });
  await b.until(isEvent("message_queued"));
  b.say({ type: "prompt", sessionId: s.id, text: "ensuite", clientId: "envoi-0003" });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(b.got.filter(isEvent("message_queued")).length, 1);
  b.say({ type: "queue_clear", sessionId: s.id });
  b.say({ type: "cancel", sessionId: s.id });
  await b.until((m) => m.type === "event" && m.event.type === "turn_complete" && (m.event.payload as any).stopReason === "cancelled");
  b.ws.close();
  // Un autre service sur la même base (après un redémarrage) reconnaît l'envoi déjà écrit.
  const autre = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
  try {
    await autre.prompt(s.id, "bonjour", [], undefined, "envoi-0001");
  } finally {
    await autre.shutdown();
  }
  const bonjours = store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "user_message" && (e.payload as any).text === "bonjour");
  assert.equal(bonjours.length, 1);
});

test("subscribe avec tail ne renvoie que la fin allégée tout en gardant les demandes encore ouvertes", async () => {
  const s = store.createSession({ id: "tail-test", provider: "claude", title: "Tail", cwd: join(dir, "Projet") });
  store.appendEvent(s.id, "claude", "question_request", { requestId: "q-open", questions: [{ question: "On continue ?", options: [] }] });
  // Un message mis en file, réordonné (queue_updated), puis envoyé avant la fenêtre : ne doit PAS réapparaître.
  store.appendEvent(s.id, "claude", "message_queued", { queueId: "q-old", text: "déjà fait" });
  store.appendEvent(s.id, "claude", "queue_updated", { queued: [{ queueId: "q-old", text: "déjà fait" }], paused: false });
  store.appendEvent(s.id, "claude", "message_unqueued", { queueId: "q-old", reason: "sent" });
  for (let i = 0; i < 10; i++) {
    store.appendEvent(s.id, "claude", "tool_use_update", {
      toolCallId: `t-${i}`,
      status: "completed",
      output: "x".repeat(3000) + "\nhttps://claude.ai/artifact/abc123",
    });
  }
  const c = open();
  await c.ready;
  c.say({ type: "subscribe", sessionId: s.id, lastSeq: 0, batch: true, tail: 3 });
  await c.until((m) => m.type === "replay_done");
  const all = c.got.filter((m) => m.type === "events").flatMap((m: any) => m.events);
  // 1 question ouverte d'avant la fenêtre + 3 derniers événements (zéro fantôme de file).
  assert.equal(all.length, 4);
  assert.equal(all[0].type, "question_request");
  assert.equal(all[0].payload.requestId, "q-open");
  assert.ok(all[1].payload.output.length < 1000, "la sortie d'outil ancienne est allégée");
  assert.ok(all[1].payload.output.includes("https://claude.ai/artifact/abc123"), "le lien d'artefact est conservé");
  c.ws.close();
});
