// « Interrompre » pendant que l'agent démarre, et la trace d'un tour coupé par un arrêt du service (audit d'Archi,
// 28/12, M13 et M14).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const DEMARRAGE = 700;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let dir: string;
let store: Store;
let mgr: SessionManager;

const manager = () =>
  new SessionManager(store, {
    roots: [dir],
    attachmentsDir: join(dir, "images"),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_DEMARRAGE_MS: String(DEMARRAGE) } } }),
  });
const fil = (id: string) => store.eventsSince(id, 0, "claude");
const dits = (id: string) => fil(id).filter((e) => e.type === "user_message").map((e) => (e.payload as { text: string }).text);
const fins = (id: string) => fil(id).filter((e) => e.type === "turn_complete").map((e) => (e.payload as { stopReason: string }).stopReason);
const reponses = (id: string) => fil(id).filter((e) => e.type === "assistant_text_delta").length;
const file = (id: string) => store.queueState(id).items.map((i) => i.text);
async function jusqua(vrai: () => boolean, quoi: string, ms = 8000): Promise<void> {
  for (const t0 = Date.now(); !vrai(); await pause(10)) if (Date.now() - t0 > ms) assert.fail("jamais vu : " + quoi);
}
/** Le démarrage en cours de l'agent, réussi ou non. Son absence est une faute : l'essai ne prouverait plus rien. */
function demarrage(id: string): Promise<unknown> {
  const p = (mgr as any).connecting.get(id) as Promise<unknown> | undefined;
  assert.ok(p, "l'agent est en train de démarrer");
  return p.catch(() => {});
}
/** Une session dont l'agent n'est pas lancé : le service vient de redémarrer. */
async function endormie(): Promise<string> {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.shutdown();
  mgr = manager();
  return s.id;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hud-interrompre-"));
  store = new Store(":memory:");
  mgr = manager();
});
afterEach(async () => {
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("« Interrompre » pendant le démarrage arrête le message tout de suite, et l'agent ne le reçoit jamais", async () => {
  const id = await endormie();
  const t0 = Date.now();
  void mgr.prompt(id, "un");
  await jusqua(() => dits(id).length === 1, "le message au fil");
  mgr.cancel(id);
  await jusqua(() => fins(id).length === 1, "la fin du tour");
  assert.ok(Date.now() - t0 < DEMARRAGE, "sans attendre l'agent");
  assert.deepEqual(fins(id), ["cancelled_unsent"]);
  assert.equal(store.getSession(id)!.status, "idle");
  await pause(DEMARRAGE + 300);
  assert.equal(reponses(id), 0);
  // La suite marche, avec l'agent qui a fini de démarrer entre-temps.
  await mgr.prompt(id, "deux");
  await jusqua(() => fins(id).length === 2, "le tour suivant");
  assert.equal(fins(id)[1], "end_turn");
  assert.ok(reponses(id) > 0);
});

test("les messages en file partent après l'interruption d'un départ, comme après celle d'un tour", async () => {
  const id = await endormie();
  void mgr.prompt(id, "un");
  await jusqua(() => dits(id).length === 1, "le message au fil");
  await mgr.prompt(id, "deux");
  mgr.cancel(id);
  await jusqua(() => fins(id).length === 2, "la fin du second");
  assert.deepEqual(dits(id), ["un", "deux"]);
  assert.deepEqual(fins(id), ["cancelled_unsent", "end_turn"]);
});

test("une file qui réveille l'agent : interrompue, elle reste entière et en pause ; « envoyer maintenant » ne la coupe pas", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await mgr.prompt(s.id, "un");
  await mgr.prompt(s.id, "deux");
  await mgr.shutdown();
  mgr = manager();
  mgr.resumeQueues();
  mgr.cancel(s.id);
  await jusqua(() => store.queueState(s.id).paused, "la file en pause");
  assert.deepEqual(file(s.id), ["un", "deux"]);
  await pause(DEMARRAGE + 300);
  assert.deepEqual(dits(s.id), ["lent"]);

  await mgr.shutdown();
  mgr = manager();
  mgr.pauseQueue(s.id, false);
  mgr.sendQueuedNow(s.id, store.queueState(s.id).items[1]!.queueId);
  await jusqua(() => dits(s.id).length >= 2, "le message lancé");
  assert.equal(dits(s.id)[1], "deux");
});

test("envoi immédiat pendant que l'agent démarre : le message part avec celui qui l'a réveillé, aucun n'est perdu", async () => {
  const id = await endormie();
  void mgr.prompt(id, "un");
  await jusqua(() => dits(id).length === 1, "le message au fil");
  await mgr.prompt(id, "apres");
  await mgr.prompt(id, "urgent", [], undefined, "client-depart-1", false, true);
  await jusqua(() => fins(id).length === 2, "la fin des deux tours");
  assert.deepEqual(dits(id), ["un", "urgent", "apres"]);
  assert.deepEqual(fins(id), ["end_turn", "end_turn"]);
  const recu = fil(id).filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as { text: string }).text).join("");
  assert.match(recu, /un[\s\S]*urgent/);
});

test("envoi immédiat d'une commande pendant le démarrage : elle ne se mêle pas au message qui part, et passe juste après", async () => {
  const id = await endormie();
  void mgr.prompt(id, "un");
  await jusqua(() => dits(id).length === 1, "le message au fil");
  await mgr.prompt(id, "apres");
  await mgr.prompt(id, "/compact", [], undefined, "client-depart-2", false, true);
  await jusqua(() => fins(id).length === 3, "la fin des trois tours");
  assert.deepEqual(dits(id), ["un", "/compact", "apres"]);
  assert.ok(!fins(id).includes("cancelled_unsent"));
});

test("fermer ou supprimer une session qui démarre : rien ne part, aucun agent ne reste", async () => {
  const id = await endormie();
  void mgr.prompt(id, "un");
  await jusqua(() => dits(id).length === 1, "le message au fil");
  let agent = demarrage(id);
  mgr.close(id);
  await agent; // il finit de démarrer, si lent que soit le poste : c'est là qu'il doit s'arrêter
  await jusqua(() => (mgr as any).live.size === 0, "l'agent arrêté après la fermeture");
  assert.equal(store.getSession(id)!.status, "closed");
  assert.equal(reponses(id), 0);

  void mgr.prompt(id, "deux");
  await jusqua(() => dits(id).length === 2, "le second au fil");
  agent = demarrage(id);
  await mgr.remove(id);
  await agent;
  await jusqua(() => (mgr as any).live.size === 0, "l'agent arrêté après la suppression");
  for (const nom of ["queues", "departs", "hudTurns", "turnFrom", "replies", "sentPrefs", "starting"]) assert.equal((mgr as any)[nom].has(id), false, nom);
});

test("un tour coupé par l'arrêt du service se dit dans le fil, une seule fois ; une question en attente n'en est pas un", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  const q = await mgr.create({ provider: "claude", cwd: dir });
  const repos = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await mgr.prompt(q.id, "question abandonne");
  await jusqua(() => fins(q.id).length === 1, "la question laissée ouverte");
  assert.equal(store.getSession(q.id)!.status, "waiting_question");
  for (let i = 0; i < 2; i++) {
    await mgr.shutdown();
    mgr = manager();
  }
  assert.deepEqual(fins(s.id), ["service_stopped"]);
  assert.equal(store.getSession(s.id)!.status, "idle");
  assert.equal(fins(q.id).length, 1);
  assert.deepEqual(fins(repos.id), []);
  assert.equal(store.aTourne(s.id), false);
  assert.equal(store.aTourne(q.id), true);
});
