// Décision du propriétaire, 22/12 (« Toi d'abord + groupé ») : le message de l'humain passe devant ceux des agents ;
// les messages d'agents en attente partent ensemble, en un seul tour ; une « information » ne lance pas de tour.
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

test("le message de l'humain passe devant trois messages d'agents, qui partent ensuite en un seul tour", async () => {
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
    await vu.attendre(2);
    await pause(200);
    assert.deepEqual(vu.tours, [["humain"], ["agent un", "agent deux", "agent trois"]]);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("une information seule ne lance rien ; elle part avec le tour suivant", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Information" });
    const vu = suivre(mgr, s.id);
    await mgr.prompt(s.id, "pour info", [], agent(1), undefined, true);
    await pause(400);
    assert.equal(vu.tours.length, 0, "aucun tour pour une information");
    assert.equal(mgr.get(s.id)?.status, "idle");
    assert.equal(store.queueState(s.id).items.length, 1, "elle attend en file");
    await mgr.prompt(s.id, "au travail");
    await vu.attendre(1);
    assert.deepEqual(vu.tours, [["pour info", "au travail"]]);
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
    await mgr.prompt(s.id, "constat", [], agent(2), undefined, true);
    await mgr.shutdown();
    mgr = new SessionManager(store, { roots: [dir], command: faux });
    const vu = suivre(mgr, s.id);
    mgr.resumeQueues();
    await pause(400);
    assert.equal(vu.tours.length, 0, "relue au démarrage, elle ne lance toujours rien");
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
