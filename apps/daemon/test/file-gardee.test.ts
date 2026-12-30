// La file d'attente ne se perd jamais : ni quand l'agent ne démarre pas, ni quand le service s'arrête pendant qu'il
// démarre (une réinstallation, où toutes les files repartent ensemble). Audit d'Archi, 28/12, H5.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60)]).toString("base64");
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

let dir: string;
let images: string;
let store: Store;
let mgr: SessionManager;
let panne = false;
let demarrages = 0;
let auDemarrage = () => {};

const manager = () =>
  new SessionManager(store, {
    roots: [dir],
    attachmentsDir: images,
    initTimeoutMs: 10_000,
    command: () => (demarrages++, auDemarrage(), panne ? { ok: false, reason: "agent introuvable" } : { ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }),
  });
const file = (id: string) => store.queueState(id).items.map((i) => i.text);
const fil = (id: string) => store.eventsSince(id, 0, "claude");
const dits = (id: string) => fil(id).filter((e) => e.type === "user_message").map((e) => (e.payload as { text: string }).text);
const nbImages = (id: string) => (existsSync(join(images, id)) ? readdirSync(join(images, id)).length : 0);
async function jusqua(vrai: () => boolean, quoi: string, ms = 8000): Promise<void> {
  for (const t0 = Date.now(); !vrai(); await pause(10)) if (Date.now() - t0 > ms) assert.fail("jamais vu : " + quoi);
}

/** Une session dont trois messages attendaient à l'arrêt du service, le deuxième avec une image. */
async function enAttente(): Promise<string> {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await mgr.prompt(s.id, "un");
  await mgr.prompt(s.id, "deux", [{ mimeType: "image/png", data: PNG }]);
  await mgr.prompt(s.id, "trois");
  await mgr.shutdown();
  mgr = manager();
  return s.id;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hud-file-gardee-"));
  images = join(dir, "images");
  store = new Store(":memory:");
  panne = false;
  demarrages = 0;
  auDemarrage = () => {};
  mgr = manager();
});
afterEach(async () => {
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("l'agent ne démarre pas : rien ne se perd, la file attend en pause, et repart sur « Reprendre »", async () => {
  const id = await enAttente();
  panne = true;
  mgr.resumeQueues();
  await jusqua(() => store.queueState(id).paused, "la file en pause");
  assert.deepEqual(file(id), ["un", "deux", "trois"]);
  assert.equal(nbImages(id), 1);
  assert.deepEqual(dits(id), ["lent"], "rien n'est dit parti");
  assert.equal(fil(id).filter((e) => e.type === "message_unqueued").length, 0);
  const erreurs = fil(id).filter((e) => e.type === "error").map((e) => (e.payload as { message: string }).message);
  assert.match(erreurs.at(-1) ?? "", /agent introuvable.*3 messages.*Reprendre/s);
  assert.equal(mgr.get(id)!.status, "idle");

  panne = false;
  mgr.pauseQueue(id, false);
  await jusqua(() => dits(id).length === 4, "les trois messages partis");
  assert.deepEqual(dits(id), ["lent", "un", "deux", "trois"]);
  assert.deepEqual(file(id), []);
});

test("le service s'arrête pendant que l'agent démarre : la file est intacte au lancement suivant", async () => {
  const id = await enAttente();
  mgr.resumeQueues();
  await pause(20); // l'agent est lancé, il n'a pas encore répondu
  await mgr.shutdown();
  assert.deepEqual(file(id), ["un", "deux", "trois"]);
  assert.equal(nbImages(id), 1);
  assert.equal(store.queueState(id).paused, false);
  assert.equal(fil(id).filter((e) => e.type === "error" || e.type === "message_unqueued").length, 0);
  mgr = manager();
  mgr.resumeQueues();
  await jusqua(() => dits(id).length === 4, "les trois messages partis");
});

test("un message direct dont l'agent ne démarre pas : ceux qui attendaient derrière sont gardés", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "patiente puis plante");
  await mgr.prompt(s.id, "derrière");
  panne = true;
  await jusqua(() => store.queueState(s.id).paused, "la file en pause");
  assert.deepEqual(file(s.id), ["derrière"]);
});

test("un message écrit pendant que la file repart prend sa place derrière, sans la doubler", async () => {
  const id = await enAttente();
  mgr.resumeQueues();
  await mgr.prompt(id, "quatre");
  await jusqua(() => dits(id).length === 5, "tous partis");
  assert.deepEqual(dits(id), ["lent", "un", "deux", "trois", "quatre"]);
});

test("les files repartent par petits groupes, pas toutes d'un coup", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    const s = await mgr.create({ provider: "claude", cwd: dir });
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "m" + i);
    ids.push(s.id);
  }
  await mgr.shutdown();
  for (const id of ids) store.appendEvent(id, "claude", "queue_updated", { queued: store.queueState(id).items, paused: false });
  mgr = manager();
  demarrages = 0;
  // À chaque démarrage, combien d'agents démarrent en même temps : compté sur les faits, pas sur une durée.
  let ensemble = 0;
  auDemarrage = () => (ensemble = Math.max(ensemble, demarrages - ids.filter((id) => dits(id).length === 1).length));
  mgr.resumeQueues();
  await jusqua(() => ids.every((id) => dits(id).length === 1), "toutes parties", 15_000);
  assert.equal(demarrages, 6);
  assert.equal(ensemble, 3, `${ensemble} agents lancés ensemble`);
});
