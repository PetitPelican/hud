// Décision du propriétaire, 22/12 (« Toi d'abord + groupé ») : le message de l'humain passe devant ceux des agents ;
// les messages d'agents en attente partent ensemble, en un seul tour ; une « information » réveille
// aussitôt un agent au repos (sa décision du 28/12 : « tout de suite si il ne fait rien » ; reveil-infos.test.ts).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-priorite-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const faux = () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } });
const agent = (n: number) => ({ id: "agent-" + n, title: "Agent " + n, kind: "message" as const });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Les tours vus : pour chacun, les messages qui l'ont ouvert. */
function suivre(mgr: SessionManager, sid: string) {
  const tours: string[][] = [];
  let courant: string[] = [];
  const onEv = (ev: any) => {
    if (ev.sessionId !== sid) return;
    if (ev.type === "user_message") courant.push(ev.payload.text);
    if (ev.type === "turn_complete") {
      tours.push(courant);
      courant = [];
    }
  };
  mgr.on("event", onEv);
  const attendre = async (n: number, ms = 10_000) => {
    const fin = Date.now() + ms;
    while (tours.length < n && Date.now() < fin) await pause(20);
    assert.ok(tours.length >= n, `${n} tour(s) attendu(s), ${tours.length} vu(s)`);
  };
  return { tours, attendre, fin: () => mgr.off("event", onEv) };
}

// Demandé le 22/12 : « tu ne vois qu'un gros message pour tous les agents » ; les messages d'agents attendaient derrière
// chaque message de l'humain (5 messages restés 25 min en file). Ils partent désormais avec le sien, après lui.
test("le message de l'humain part en tête, et emporte avec lui les trois messages d'agents en un seul tour", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Priorité" });
    const vu = suivre(mgr, s.id);
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "agent un", [], agent(1));
    await mgr.prompt(s.id, "agent deux", [], agent(2));
    await mgr.prompt(s.id, "agent trois", [], agent(3));
    await mgr.prompt(s.id, "humain");
    mgr.pauseQueue(s.id, false);
    await vu.attendre(1);
    await pause(400); // aucun second tour ne doit suivre
    assert.deepEqual(vu.tours, [["humain", "agent un", "agent deux", "agent trois"]]);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("deux messages de l'humain en file : les agents partent avec le premier, jamais bloqués derrière le second", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Sans attente" });
    // Chaque message de l'humain est décoché : un par tour, c'est ce que cet essai éprouve.
    mgr.on("event", (e: any) => e.type === "message_queued" && !e.payload.from && mgr.setQueuedTogether(e.sessionId, e.payload.queueId, false));
    const vu = suivre(mgr, s.id);
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "agent un", [], agent(1));
    await mgr.prompt(s.id, "humain un");
    await mgr.prompt(s.id, "agent deux", [], agent(2));
    await mgr.prompt(s.id, "humain deux");
    mgr.pauseQueue(s.id, false);
    await vu.attendre(2);
    await pause(200);
    assert.deepEqual(vu.tours, [["humain un", "agent un", "agent deux"], ["humain deux"]]);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("une information réveille aussitôt un agent au repos ; en file, elle part avec le message suivant", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Information" });
    const vu = suivre(mgr, s.id);
    await mgr.prompt(s.id, "pour info", [], agent(1), undefined, true);
    await vu.attendre(1);
    assert.deepEqual(vu.tours, [["pour info"]]);
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "seconde info", [], agent(1), undefined, true);
    await pause(400);
    assert.equal(vu.tours.length, 1, "file en pause : aucun tour");
    assert.equal(mgr.get(s.id)?.status, "idle");
    assert.equal(store.queueState(s.id).items.length, 1, "elle attend en file");
    await mgr.prompt(s.id, "au travail");
    mgr.pauseQueue(s.id, false);
    await vu.attendre(2);
    assert.deepEqual(vu.tours[1], ["seconde info", "au travail"]);
    assert.equal(store.queueState(s.id).items.length, 0);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("une information garde sa marque après un redémarrage, et l'humain peut l'envoyer lui-même", async () => {
  const fichier = join(dir, "info.db");
  const store = new Store(fichier);
  let mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Reprise" });
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "constat", [], agent(2), undefined, true);
    await mgr.shutdown();
    mgr = new SessionManager(store, { roots: [dir], command: faux });
    const vu = suivre(mgr, s.id);
    mgr.resumeQueues();
    await pause(400);
    assert.equal(vu.tours.length, 0, "relue au démarrage, elle respecte la pause");
    const q = store.queueState(s.id).items[0]!;
    assert.equal(q.info, true);
    mgr.sendQueuedNow(s.id, q.queueId);
    await vu.attendre(1);
    assert.deepEqual(vu.tours, [["constat"]]);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("l'humain ne peut pas marquer son propre message comme information", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Humain" });
    const vu = suivre(mgr, s.id);
    await mgr.prompt(s.id, "humain", [], undefined, undefined, true);
    await vu.attendre(1);
    assert.deepEqual(vu.tours, [["humain"]]);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});
