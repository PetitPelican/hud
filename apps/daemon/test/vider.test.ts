// Vider la conversation : la même fiche, une session neuve du moteur. Rien ne s'efface du fil, rien d'avant ne repart
// vers l'agent, et après un redémarrage c'est la conversation vidée qui revient.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import type { ProviderId } from "../../../packages/protocol/src/index.ts";
import { estVider } from "../../../packages/protocol/src/notices.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { anciennes } from "../src/vider.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let dir: string;
let store: Store;
let mgr: SessionManager;

const appels = () => join(dir, "appels.jsonl");
const refus = () => join(dir, "refus");
const manager = (env: Record<string, string> = {}) =>
  new SessionManager(store, { roots: [dir], initTimeoutMs: 10_000, claudeProjectsDir: null, antigravityBrainDir: null, command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_APPELS_FILE: appels(), FAKE_NEW_REFUS: refus(), ...env } } }) });
type Appel = { method: string; pid: number; sessionId: string | null; texte?: string };
const lus = (): Appel[] => (existsSync(appels()) ? readFileSync(appels(), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
const fil = (id: string) => store.eventsSince(id, 0, store.getSession(id)!.provider);
const reperes = (id: string) => fil(id).filter((e) => e.type === "history" && (e.payload as { videe?: true }).videe);
const tours = (id: string) => fil(id).filter((e) => e.type === "turn_complete").length;
async function jusqua(vrai: () => boolean, quoi: string, ms = 8000): Promise<void> {
  for (const t0 = Date.now(); !vrai(); await pause(10)) if (Date.now() - t0 > ms) assert.fail("jamais vu : " + quoi);
}
async function dire(id: string, texte: string): Promise<void> {
  const n = tours(id);
  await mgr.prompt(id, texte);
  await jusqua(() => tours(id) > n && store.getSession(id)!.status !== "running", "la fin du tour « " + texte + " »");
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hud-vider-"));
  store = new Store(":memory:");
  mgr = manager();
});
afterEach(async () => {
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

for (const provider of ["claude", "antigravity", "opencode"] as ProviderId[]) {
  test(`${provider} : la même fiche, une session neuve dans un processus neuf, et le fil garde tout`, async () => {
    const mere = await mgr.create({ provider, cwd: dir });
    const s = await mgr.create({ provider, cwd: dir });
    mgr.place(s.id, { parentId: mere.id });
    mgr.rename(s.id, "Comptable");
    mgr.pin(s.id, true);
    await dire(s.id, "retiens le mot girafe");
    const avant = store.getSession(s.id)!;
    const ancienPid = lus().filter((a) => a.method === "session/prompt").at(-1)!.pid;

    assert.deepEqual(await mgr.vider(s.id), {});

    const apres = store.getSession(s.id)!;
    assert.notEqual(apres.providerSessionId, avant.providerSessionId);
    assert.deepEqual(apres.providerSessions, { [provider]: apres.providerSessionId });
    for (const k of ["id", "title", "cwd", "provider", "parentId", "sectionId", "model", "mode", "effort"] as const) assert.equal(apres[k], avant[k], k);
    assert.equal(mgr.get(s.id)!.pinned, true);
    assert.deepEqual(anciennes(store, s.id, provider), [avant.providerSessionId]);
    assert.equal(reperes(s.id).length, 1);
    assert.ok(fil(s.id).some((e) => e.type === "user_message" && (e.payload as { text: string }).text.includes("girafe")), "l'ancienne reste dans le fil");
    // Démarrage d'une session neuve : un processus neuf, `initialize` puis `session/new`, ni reprise ni rejeu.
    const neufs = lus().filter((a) => a.pid === lus().at(-1)!.pid).map((a) => a.method);
    assert.notEqual(lus().at(-1)!.pid, ancienPid);
    assert.deepEqual(neufs, ["initialize", "session/new"]);

    await dire(s.id, "répète");
    const recu = lus().filter((a) => a.method === "session/prompt").at(-1)!;
    assert.equal(recu.sessionId, apres.providerSessionId);
    assert.ok(!recu.texte!.includes("girafe"), "rien d'avant ne part à l'agent");
  });
}

test("après un redémarrage du service, c'est la conversation vidée qui revient, jamais l'ancienne", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await dire(s.id, "avant");
  const ancienne = store.getSession(s.id)!.providerSessionId!;
  await mgr.vider(s.id);
  const neuve = store.getSession(s.id)!.providerSessionId!;
  await dire(s.id, "après");
  await mgr.shutdown();
  rmSync(appels());
  mgr = manager({ FAKE_LOAD_ANY: "1", FAKE_RESUME: "1" });
  await dire(s.id, "encore");
  const reprises = lus().filter((a) => a.method === "session/resume" || a.method === "session/load");
  assert.deepEqual(reprises.map((a) => a.sessionId), [neuve]);
  assert.ok(!lus().some((a) => a.sessionId === ancienne));
});

test("vidée puis redémarrée sans un mot : le moteur n'a rien gardé, et le fil ne crie pas à la perte", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await dire(s.id, "avant");
  await mgr.vider(s.id);
  await mgr.shutdown();
  mgr = manager();
  await dire(s.id, "bonjour");
  console.log(fil(s.id).filter((e) => e.type === "error").map((e) => e.payload));
  assert.deepEqual(fil(s.id).filter((e) => e.type === "error"), []);
});

test("deux demandes n'en font qu'une, et une conversation déjà vide ne se vide pas", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  assert.deepEqual(await mgr.vider(s.id), { deja: true });
  await dire(s.id, "un");
  await Promise.all([mgr.vider(s.id), mgr.vider(s.id)]);
  assert.deepEqual(await mgr.vider(s.id), { deja: true });
  assert.equal(reperes(s.id).length, 1);
  assert.equal(lus().filter((a) => a.method === "session/new").length, 2);
});

test("« /clear », « /reset » et « /new » écrits seuls vident ; aucun ne part à l'agent", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  for (const [i, commande] of ["/clear", " /reset ", "/new"].entries()) {
    await dire(s.id, "tour " + i);
    await mgr.prompt(s.id, commande, [], undefined, "envoi-" + i);
    assert.equal(reperes(s.id).length, i + 1);
  }
  // Le renvoi d'un envoi déjà reçu ne vide pas une seconde fois.
  await dire(s.id, "après");
  await mgr.prompt(s.id, "/clear", [], undefined, "envoi-2");
  assert.equal(reperes(s.id).length, 3);
  assert.ok(!lus().some((a) => /^\s*\/(clear|reset|new)/.test(a.texte ?? "")));
  assert.equal(estVider("/clear tout", "claude", []), false);
  assert.equal(estVider("/clear", "claude", [{ name: "clear" }]), false, "la commande de l'humain garde son nom");
});

test("un message écrit pendant le vidage part dans la neuve, sous le repère", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await dire(s.id, "avant");
  const vidage = mgr.vider(s.id);
  const envoi = mgr.prompt(s.id, "pendant");
  await Promise.all([vidage, envoi]);
  await jusqua(() => tours(s.id) === 2, "le second tour");
  const seqMessage = fil(s.id).find((e) => e.type === "user_message" && (e.payload as { text: string }).text === "pendant")!.seq;
  assert.ok(seqMessage > reperes(s.id)[0]!.seq);
  assert.equal(lus().filter((a) => a.method === "session/prompt").at(-1)!.sessionId, store.getSession(s.id)!.providerSessionId);
});

test("si la session neuve ne s'ouvre pas, l'ancienne reste intacte et répond", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await dire(s.id, "avant");
  const avant = store.getSession(s.id)!;
  const pid = lus().at(-1)!.pid;
  writeFileSync(refus(), "1");
  await assert.rejects(mgr.vider(s.id), /n'a pas été vidée : .*ouverture impossible/);
  assert.equal(store.getSession(s.id)!.providerSessionId, avant.providerSessionId);
  assert.equal(reperes(s.id).length, 0);
  assert.deepEqual(fil(s.id).filter((e) => e.type === "error"), []);
  await dire(s.id, "toujours là");
  assert.equal(lus().at(-1)!.pid, pid, "le même agent");
  assert.equal(lus().at(-1)!.sessionId, avant.providerSessionId);
});

test("refusé en clair pendant un travail, une autorisation, une question, et avec un message en file", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await dire(s.id, "un");
  await mgr.prompt(s.id, "lent");
  await jusqua(() => store.getSession(s.id)!.status === "running", "au travail");
  await assert.rejects(mgr.vider(s.id), /l'agent travaille/);
  await assert.rejects(mgr.prompt(s.id, "/clear"), /l'agent travaille/);
  mgr.pauseQueue(s.id, true);
  await mgr.prompt(s.id, "en file");
  mgr.cancel(s.id);
  await jusqua(() => store.getSession(s.id)!.status === "idle", "au repos");
  await assert.rejects(mgr.vider(s.id), /file/);
  mgr.clearQueue(s.id);

  await mgr.prompt(s.id, "permission");
  await jusqua(() => store.getSession(s.id)!.status === "waiting_permission", "l'autorisation");
  await assert.rejects(mgr.vider(s.id), /autorisation/);
  mgr.cancel(s.id);
  await jusqua(() => store.getSession(s.id)!.status === "idle", "au repos");

  await mgr.prompt(s.id, "question");
  await jusqua(() => store.getSession(s.id)!.status === "waiting_question", "la question");
  await assert.rejects(mgr.vider(s.id), /question/);
  assert.equal(reperes(s.id).length, 0);
});

test("les compteurs repartent : jauge à zéro, liste de tâches retirée, plus d'arrêt sur erreur", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await dire(s.id, "un");
  mgr.feed(s.id, [{ type: "context_usage", payload: { used: 90_000, size: 350_000 } }, { type: "plan", payload: { entries: [{ content: "à faire", status: "pending" }] } }, { type: "error", payload: { message: "You've hit your usage limit" } }]);
  assert.equal(store.halted(s.id), "limit");
  await mgr.vider(s.id);
  assert.deepEqual(store.lastEvent(s.id, "context_usage", "claude")!.payload, { used: 0, size: 350_000 });
  assert.deepEqual(store.lastEvent(s.id, "plan", "claude")!.payload, { entries: [] });
  assert.equal(store.halted(s.id), undefined);
});

test("changer de moteur après un vidage ne transmet rien d'avant", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await dire(s.id, "retiens le mot girafe");
  await mgr.vider(s.id);
  await dire(s.id, "le mot zèbre");
  await mgr.switchProvider(s.id, "antigravity");
  await jusqua(() => lus().some((a) => a.texte?.includes("<reprise-conversation")), "la reprise");
  const reprise = lus().find((a) => a.texte?.includes("<reprise-conversation"))!.texte!;
  assert.ok(reprise.includes("zèbre"));
  assert.ok(!reprise.includes("girafe"));
});
