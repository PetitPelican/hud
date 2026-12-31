// L'arrêt du service demandé par son lanceur : jeton dans l'en-tête, jamais par le témoin d'une page.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const dir = mkdtempSync(join(tmpdir(), "cockpit-arret-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

async function serveur(onStop?: () => void) {
  const store = new Store(":memory:");
  const token = "jeton-d-essai-0123456789abcdef";
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: new SessionManager(store, { roots: [dir] }), providers: () => [], ...(onStop ? { onStop } : {}) });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  return { app, store, token, base };
}

test("le lanceur arrête le service ; sans jeton, ou par le témoin d'une page, non", async () => {
  let stopped = 0;
  const s = await serveur(() => stopped++);
  try {
    const url = `${s.base}/api/service/stop`;
    assert.equal((await fetch(url, { method: "POST" })).status, 401);
    assert.equal((await fetch(url, { method: "POST", headers: { cookie: "cockpit_token=" + s.token } })).status, 403);
    assert.equal(stopped, 0);
    assert.equal((await fetch(url, { method: "POST", headers: { authorization: "Bearer " + s.token } })).status, 200);
    for (let i = 0; i < 100 && !stopped; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(stopped, 1, "l'arrêt part une fois la réponse envoyée");
  } finally {
    await s.app.close();
    s.store.close();
  }
});

test("un service sans arrêt branché le dit, et ne s'arrête pas", async () => {
  const s = await serveur();
  try {
    assert.equal((await fetch(`${s.base}/api/service/stop`, { method: "POST", headers: { authorization: "Bearer " + s.token } })).status, 501);
  } finally {
    await s.app.close();
    s.store.close();
  }
});

// Audit du CTO, 22/12 : l'installation contrôlait le repos, puis arrêtait ; un tour pouvait partir entre les deux.
const FAKE = join(import.meta.dirname, "fake-agent.mjs");
async function serveurAgent(onStop: () => void, o: { questionDeferMs?: number } = {}) {
  const store = new Store(":memory:");
  const token = "jeton-d-essai-0123456789abcdef";
  const manager = new SessionManager(store, { roots: [dir], ...o, command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
  const events: { type: string; payload: any }[] = [];
  manager.on("event", (e: any) => events.push(e));
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager, providers: () => [], onStop });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const until = async (pred: (e: { type: string; payload: any }) => boolean) => {
    for (let i = 0; i < 800; i++) {
      if (events.some(pred)) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("jamais venu : " + events.map((e) => e.type).join(", "));
  };
  const stop = (body?: unknown) => fetch(`${base}/api/service/stop`, { method: "POST", headers: { authorization: "Bearer " + token, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const fin = async () => {
    await app.close();
    await manager.shutdown();
    store.close();
  };
  return { manager, events, until, stop, fin, base, token };
}

test("l'arrêt « si au repos » est refusé pendant un tour ; accordé ensuite, et plus aucun tour ne part", async () => {
  let stopped = 0;
  const s = await serveurAgent(() => stopped++);
  try {
    const sess = await s.manager.create({ provider: "claude", cwd: dir });
    await s.manager.prompt(sess.id, "lent");
    await s.until((e) => e.type === "assistant_text_delta");
    const r = await s.stop({ siRepos: true });
    assert.equal(r.status, 409);
    assert.deepEqual(((await r.json()) as any).actives.map((a: any) => a.id), [sess.id]);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(stopped, 0);
    s.manager.cancel(sess.id);
    await s.until((e) => e.type === "turn_complete");
    assert.equal((await s.stop({ siRepos: true })).status, 200);
    // Un message arrivé après la décision attend en file (gardée sur disque), il ne lance pas de tour.
    await s.manager.prompt(sess.id, "trop tard");
    await s.until((e) => e.type === "message_queued");
    assert.equal(s.events.filter((e) => e.type === "user_message").length, 1);
    assert.equal(s.manager.get(sess.id)!.status, "idle");
    for (let i = 0; i < 100 && !stopped; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(stopped, 1);
  } finally {
    await s.fin();
  }
});

test("une question mise de côté ne bloque pas l'arrêt ; une question que l'agent attend encore, si", async () => {
  const s = await serveurAgent(() => {}, { questionDeferMs: 300 });
  try {
    const sess = await s.manager.create({ provider: "claude", cwd: dir });
    await s.manager.prompt(sess.id, "question");
    await s.until((e) => e.type === "question_request");
    const repos = async () => ((await (await fetch(`${s.base}/api/service/repos`, { headers: { authorization: "Bearer " + s.token } })).json()) as any).actives.length;
    assert.equal(await repos(), 1, "la question attend encore");
    await s.until((e) => e.type === "question_deferred");
    await s.until((e) => e.type === "turn_complete");
    assert.equal(s.manager.get(sess.id)!.status, "waiting_question", "la question reste ouverte pour l'humain");
    assert.equal(await repos(), 0, "mise de côté : l'arrêt ne coupe rien");
  } finally {
    await s.fin();
  }
});

// Une installation arrête le service exprès : les écrans le prenaient pour un plantage (« ne répond plus »).
test("l'arrêt d'une mise à jour s'annonce aux écrans avant de fermer leur fil ; un autre arrêt ou un refus, non", async () => {
  const s = await serveurAgent(() => {});
  const ws = new WebSocket(`${s.base.replace("http", "ws")}/ws`, { headers: { authorization: "Bearer " + s.token } } as never);
  const recus: any[] = [];
  ws.addEventListener("message", (e) => recus.push(JSON.parse(String(e.data))));
  const annonces = () => recus.filter((m) => m.type === "arret");
  const tour = async () => {
    const avant = recus.filter((m) => m.type === "pong").length;
    ws.send(JSON.stringify({ type: "ping" }));
    for (let i = 0; i < 500 && recus.filter((m) => m.type === "pong").length === avant; i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(recus.filter((m) => m.type === "pong").length > avant, "le fil répond");
  };
  try {
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    const sess = await s.manager.create({ provider: "claude", cwd: dir });
    await s.manager.prompt(sess.id, "lent");
    await s.until((e) => e.type === "assistant_text_delta");
    assert.equal((await s.stop({ siRepos: true, maj: true })).status, 409);
    await tour();
    assert.deepEqual(annonces(), [], "refusé : rien ne s'arrête, rien ne s'annonce");
    s.manager.cancel(sess.id);
    await s.until((e) => e.type === "turn_complete");
    assert.equal((await s.stop()).status, 200);
    await tour();
    assert.deepEqual(annonces(), [], "« Arrêter HUD » n'est pas une mise à jour");
    assert.equal((await s.stop({ siRepos: true, maj: true })).status, 200);
    await tour();
    assert.deepEqual(annonces(), [{ type: "arret", motif: "maj" }]);
  } finally {
    ws.close();
    await s.fin();
  }
});
