// Les notifications poussées de bout en bout dans le service : un appareil
// s'abonne, une session a besoin de l'humain, l'appareil est prévenu — et lui seul
// peut lire le message. Aucun message ne quitte la machine : l'envoi est capté ici.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { navigateur } from "./navigateur.ts";
import { newVapid } from "../src/push.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const auth = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };
let dir: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;
/** Ce que le service a voulu envoyer, et la réponse que le service de notification lui fera. */
let envois: { url: string; body: Buffer }[] = [];
let reponse = 201;

const post = (path: string, body: unknown) => fetch(`http://${base}${path}`, { method: "POST", headers: auth, body: JSON.stringify(body) });
const attendre = async (n: number) => {
  for (let i = 0; i < 400 && envois.length < n; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(envois.length >= n, true, `${envois.length} envoi(s) au lieu de ${n}`);
};

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-notif-"));
  mkdirSync(join(dir, "Projet"));
  store = new Store(":memory:");
  mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
  app = await buildServer({
    config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null },
    manager: mgr,
    providers: () => [{ id: "claude", name: "Claude", available: true }],
    push: {
      vapid: newVapid(),
      // L'envoi capté : rien ne part sur le réseau.
      fetch: (async (url: any, init: any) => (envois.push({ url: String(url), body: Buffer.from(init.body) }), new Response(null, { status: reponse }))) as unknown as typeof fetch,
    },
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `127.0.0.1:${(app.server.address() as { port: number }).port}`;
});
beforeEach(() => {
  for (const d of mgr.devices()) mgr.dropDevice(d.endpoint);
  envois = [];
  reponse = 201;
});
after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("un appareil s'abonne avec la clé du service, reçoit sa notification d'essai, puis se désabonne", async () => {
  assert.equal((await fetch(`http://${base}/api/push`)).status, 401);
  const etat = async () => (await (await fetch(`http://${base}/api/push`, { headers: auth })).json()) as { key: string; devices: number };
  assert.equal(Buffer.from((await etat()).key, "base64url").length, 65);
  // La clé donnée par les essais sert : aucune n'a été écrite dans le dossier de données.
  assert.equal(existsSync(join(dir, "push-keys.json")), false);
  const n = navigateur();
  assert.equal((await post("/api/push/subscribe", { endpoint: n.sub.endpoint, keys: { p256dh: n.sub.p256dh, auth: n.sub.auth } })).status, 200);
  assert.equal((await post("/api/push/subscribe", { endpoint: n.sub.endpoint, keys: { p256dh: n.sub.p256dh, auth: n.sub.auth } })).status, 200); // deux fois : un seul appareil
  assert.equal((await etat()).devices, 1);
  // Un second appareil abonné : l'essai ne part que vers celui qui le demande.
  const autre = navigateur("https://web.push.apple.com/un-autre-appareil");
  mgr.addDevice(autre.sub);
  assert.equal((await post("/api/push/test", { endpoint: n.sub.endpoint })).status, 200);
  assert.equal(envois.length, 1);
  mgr.dropDevice(autre.sub.endpoint);
  assert.equal(envois[0]!.url, n.sub.endpoint);
  assert.deepEqual(JSON.parse(n.lire(envois[0]!.body)), { title: "HUD", body: "Les notifications sont activées sur cet appareil.", tag: "cockpit-essai" });
  assert.equal((await post("/api/push/test", { endpoint: "https://fcm.googleapis.com/fcm/send/inconnu" })).status, 400);
  assert.equal((await post("/api/push/unsubscribe", { endpoint: n.sub.endpoint })).status, 200);
  assert.equal((await etat()).devices, 0);
});

test("un abonnement vers autre chose qu'un service de notification reconnu est refusé", async () => {
  const n = navigateur(`http://${base}/api/sessions`);
  const r = await post("/api/push/subscribe", { endpoint: n.sub.endpoint, keys: { p256dh: n.sub.p256dh, auth: n.sub.auth } });
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as any).error, /pas reconnu/);
  assert.equal(mgr.devices().length, 0);
});

test("une session qui attend l'humain prévient chaque appareil, une fois, puis dit quand elle a fini", async () => {
  const a = navigateur("https://fcm.googleapis.com/fcm/send/telephone");
  const b = navigateur("https://web.push.apple.com/tablette");
  mgr.addDevice(a.sub);
  mgr.addDevice(b.sub);
  const s = await mgr.create({ provider: "claude", cwd: join(dir, "Projet") });
  await mgr.prompt(s.id, "permission");
  await attendre(2);
  const titre = mgr.get(s.id)!.title;
  for (const [i, n] of [a, b].entries()) {
    assert.equal(envois[i]!.url, n.sub.endpoint);
    assert.deepEqual(JSON.parse(n.lire(envois[i]!.body)), { title: titre, body: "Claude attend ton autorisation", tag: s.id, sessionId: s.id });
  }
  // Le message de l'un ne se lit pas chez l'autre.
  assert.throws(() => b.lire(envois[0]!.body));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(envois.length, 2); // rien de plus tant que l'état ne change pas
  // L'humain répond : la session reprend, finit, et le dit.
  const pending = (mgr as any).live.get(s.id).pending as Map<string, unknown>;
  mgr.resolvePermission(s.id, [...pending.keys()][0]!, "allow");
  await attendre(4);
  assert.equal(JSON.parse(a.lire(envois[2]!.body)).body, "Claude a terminé");
  assert.equal(envois.length, 4);
});

test("un abonnement qui n'existe plus chez le service de notification est oublié", async () => {
  const a = navigateur("https://fcm.googleapis.com/fcm/send/perdu");
  mgr.addDevice(a.sub);
  reponse = 410;
  assert.equal((await post("/api/push/test", { endpoint: a.sub.endpoint })).status, 502);
  assert.equal(mgr.devices().length, 0);
});

test("sans appareil abonné, rien ne part", async () => {
  const s = await mgr.create({ provider: "claude", cwd: join(dir, "Projet") });
  await mgr.prompt(s.id, "bonjour");
  for (let i = 0; i < 300 && mgr.get(s.id)!.status !== "idle"; i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(envois.length, 0);
});
