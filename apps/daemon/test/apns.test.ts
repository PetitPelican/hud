// L'app iPhone : ses alertes (scellées, par Apple) et ses réponses sans fil ouvert.
import assert from "node:assert/strict";
import { createDecipheriv, generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { apnsJwt, loadApns, seal, type ApnsRequest } from "../src/apns.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const DEVICE = "ab".repeat(32);
const KEY = randomBytes(32);
const sent: ApnsRequest[] = [];
let dir: string, store: Store, mgr: SessionManager, app: FastifyInstance, base: string;
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });

const open = (data: string) => {
  const raw = Buffer.from(data, "base64");
  const d = createDecipheriv("aes-256-gcm", KEY, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(12, -16)), d.final()]).toString("utf8"));
};
const api = (path: string, body: unknown, token = TOKEN) =>
  fetch(`http://${base}${path}`, { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify(body) });
async function eventually<T>(f: () => T | undefined | null | false, ms = 8000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("jamais venu");
    await new Promise((r) => setTimeout(r, 15));
  }
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-apns-"));
  mkdirSync(join(dir, "Projet"));
  writeFileSync(join(dir, "cle.p8"), privateKey.export({ format: "pem", type: "pkcs8" }));
  writeFileSync(join(dir, "apns.json"), JSON.stringify({ keyFile: join(dir, "cle.p8"), keyId: "KEYID12345", teamId: "TEAMID1234", topic: "org.example.hud" }));
  store = new Store(":memory:");
  mgr = new SessionManager(store, {
    roots: [dir],
    attachmentsDir: join(dir, "attachments"),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }),
  });
  app = await buildServer({
    config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null, allowedHosts: [] },
    manager: mgr,
    providers: () => [{ id: "claude", name: "Claude", available: true }],
    push: { apns: async (r: ApnsRequest) => (sent.push(r), "ok") },
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `127.0.0.1:${(app.server.address() as { port: number }).port}`;
});

after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("le jeton présenté à Apple est signé de la clé du compte", () => {
  const [h, p, s] = apnsJwt(loadApns(dir)!, 1_700_000_000_000).split(".") as [string, string, string];
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "ES256", kid: "KEYID12345" });
  assert.deepEqual(JSON.parse(Buffer.from(p, "base64url").toString()), { iss: "TEAMID1234", iat: 1_700_000_000 });
  assert.ok(verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
});

test("sans réglage, pas d'alertes iPhone", () => {
  assert.equal(loadApns(join(dir, "nulle-part")), null);
});

test("ce qui est scellé pour l'iPhone ne se lit qu'avec sa clé", () => {
  const data = seal({ title: "secret" }, KEY.toString("base64url"));
  assert.ok(!Buffer.from(data, "base64").toString("latin1").includes("secret"));
  assert.deepEqual(open(data), { title: "secret" });
});

test("un appareil ne s'inscrit qu'avec un jeton et une clé lisibles", async () => {
  assert.equal((await api("/api/push/apns", { token: "pas hexa", key: KEY.toString("base64url") })).status, 400);
  assert.equal((await api("/api/push/apns", { token: DEVICE, key: "court" })).status, 400);
  assert.equal((await api("/api/push/apns", { token: DEVICE, key: KEY.toString("base64url") }, "faux")).status, 401);
  const r = await api("/api/push/apns", { token: DEVICE, key: KEY.toString("base64url"), sandbox: true });
  assert.deepEqual(await r.json(), { ok: true, ready: true });
});

test("un agent qui attend une autorisation alerte l'iPhone, qui répond sans fil ouvert", async () => {
  const s = (await (await api("/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).json()) as { id: string };
  assert.equal((await api(`/api/sessions/${s.id}/prompt`, { text: "permission", clientId: "essai-0001" })).status, 200);
  const req = await eventually(() => sent.find((r) => (r.payload as any).aps.category === "HUD_PERMISSION"));
  assert.equal(req.deviceToken, DEVICE);
  assert.equal(req.sandbox, true);
  assert.equal(req.collapseId, s.id);
  const payload = req.payload as any;
  assert.equal(payload.aps["mutable-content"], 1);
  // Apple ne lit ni le nom de la session ni la commande.
  assert.ok(!JSON.stringify(payload.aps).includes("Projet"));
  const clair = open(payload.hud);
  assert.equal(clair.sessionId, s.id);
  assert.ok(clair.requestId && clair.allow && clair.reject);
  assert.equal((await api(`/api/sessions/${s.id}/permission`, { requestId: clair.requestId, optionId: clair.allow })).status, 200);
  await eventually(() => sent.find((r) => (r.payload as any).aps.category === "HUD_DONE"));
  const encore = await api(`/api/sessions/${s.id}/permission`, { requestId: clair.requestId, optionId: clair.allow });
  assert.equal(encore.status, 409);
});

test("une question se répond depuis la notification", async () => {
  sent.length = 0;
  const s = (await (await api("/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).json()) as { id: string };
  await api(`/api/sessions/${s.id}/prompt`, { text: "question claude", clientId: "essai-0002" });
  const req = await eventually(() => sent.find((r) => (r.payload as any).aps.category === "HUD_QUESTION"));
  const clair = open((req.payload as any).hud);
  assert.match(clair.body, /couleur/i);
  // Les réponses proposées voyagent scellées : elles deviennent les boutons de l'alerte.
  assert.ok(clair.choices.length >= 2 && clair.choices.every((c: unknown) => typeof c === "string"));
  const r = await api(`/api/sessions/${s.id}/answer`, { requestId: clair.requestId, answers: [{ selected: [], other: "bleu nuit" }] });
  assert.equal(r.status, 200);
  await eventually(() => mgr.get(s.id)!.status === "idle");
});

test("un message à une session inconnue se dit", async () => {
  assert.equal((await api("/api/sessions/inconnue/prompt", { text: "x" })).status, 404);
});
