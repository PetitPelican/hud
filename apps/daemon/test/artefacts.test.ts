// Un agent montre un fichier à l'humain, comme un artefact de l'app Claude (l'humain, 28/12 : « il faut que les
// agents aient la même logique que dans Claude, montrer un artefact pour voir des maquettes ou autre »).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { relayToken } from "../src/relay.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";
import { reduceAll } from "../../web/src/lib/timeline.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const dir = mkdtempSync(join(tmpdir(), "cockpit-artefacts-"));
const projet = join(dir, "Designer");
const voisin = join(dir, "Voisin");
mkdirSync(join(projet, "livrables"), { recursive: true });
mkdirSync(voisin, { recursive: true });
writeFileSync(join(projet, "livrables", "maquette.html"), "<!doctype html><title>Maquette de la file</title><p>essai</p>");
writeFileSync(join(projet, ".env"), "CLE=essai");
writeFileSync(join(voisin, "autre.html"), "<p>pas à lui</p>");
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base = "";
const events: NormalizedEvent[] = [];

before(async () => {
  store = new Store(":memory:");
  mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: process.env } }) });
  mgr.on("event", (e: NormalizedEvent) => events.push(e));
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null }, manager: mgr, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  mgr.setRelay(base, TOKEN);
});

after(async () => {
  for (const s of mgr.list()) {
    const conn = (mgr as any).live.get(s.id)?.conn;
    await mgr.remove(s.id);
    if (conn) await conn.done;
  }
  await app.close();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** Ce que l'outil `show_artifact` envoie au service, au nom de la session. */
const montrer = (id: string, body: unknown) =>
  fetch(base + "/api/relay/show", { method: "POST", headers: { authorization: `Bearer ${relayToken(TOKEN, id)}`, "x-cockpit-session": id, "content-type": "application/json" }, body: JSON.stringify(body) });

test("montrer une maquette de son dossier : une carte dans son fil, et la page dans l'onglet Pages", async () => {
  const s = await mgr.create({ provider: "claude", cwd: projet, title: "Designer" });
  const r = await montrer(s.id, { path: join(projet, "livrables", "maquette.html"), title: "  Maquette   de la file " });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { path: "livrables/maquette.html", name: "maquette.html" });
  const vus = events.filter((e) => e.sessionId === s.id && e.type === "artifact").map((e) => e.payload);
  assert.deepEqual(vus, [{ path: "livrables/maquette.html", title: "Maquette de la file" }]);
  // L'écran en fait une carte, que le fil montre à sa place dans la conversation.
  const items = reduceAll(events.filter((e) => e.sessionId === s.id)).items.filter((i) => i.kind === "artifact");
  assert.deepEqual(items.map((i) => (i.kind === "artifact" ? [i.path, i.title] : null)), [["livrables/maquette.html", "Maquette de la file"]]);
  // L'onglet Pages la range avec les pages écrites.
  assert.ok(mgr.pages().pages.some((p) => p.sessionId === s.id && p.path === "livrables/maquette.html" && p.title === "Maquette de la file"));
  // Le même chemin, relatif à son dossier, vaut autant.
  assert.equal((await montrer(s.id, { path: "livrables/maquette.html" })).status, 200);
});

test("hors de son dossier, un fichier de secrets, un fichier absent : refusé, en clair, et rien dans le fil", async () => {
  const s = await mgr.create({ provider: "claude", cwd: projet, title: "Designer" });
  const avant = events.filter((e) => e.sessionId === s.id && e.type === "artifact").length;
  const dehors = await montrer(s.id, { path: join(voisin, "autre.html") });
  assert.equal(dehors.status, 400);
  assert.match(((await dehors.json()) as { error: string }).error, /hors du dossier/);
  const secret = await montrer(s.id, { path: ".env" });
  assert.equal(secret.status, 400);
  assert.match(((await secret.json()) as { error: string }).error, /secret/);
  const absent = await montrer(s.id, { path: "livrables/rien.html" });
  assert.equal(absent.status, 400);
  assert.match(((await absent.json()) as { error: string }).error, /n'existe pas/);
  assert.equal((await montrer(s.id, {})).status, 400);
  assert.equal(events.filter((e) => e.sessionId === s.id && e.type === "artifact").length, avant);
});

test("sans le jeton de sa session, on ne montre rien au nom d'une autre", async () => {
  const s = await mgr.create({ provider: "claude", cwd: projet, title: "Designer" });
  const autre = await mgr.create({ provider: "claude", cwd: projet, title: "Autre" });
  const r = await fetch(base + "/api/relay/show", {
    method: "POST",
    headers: { authorization: `Bearer ${relayToken(TOKEN, autre.id)}`, "x-cockpit-session": s.id, "content-type": "application/json" },
    body: JSON.stringify({ path: "livrables/maquette.html" }),
  });
  assert.notEqual(r.status, 200);
});
