// File d'attente complète façon Antigravity : modifier, réordonner, envoyer maintenant (interruption), pause/reprise, tout vider.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-queue-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const faux = () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } });

function waitFor(mgr: SessionManager, sid: string, pred: (ev: any) => boolean, ms = 8000): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      mgr.off("event", onEv);
      reject(new Error("délai dépassé sur l'attente d'un événement"));
    }, ms);
    const onEv = (ev: any) => {
      if (ev.sessionId === sid && pred(ev)) {
        clearTimeout(t);
        mgr.off("event", onEv);
        resolve(ev);
      }
    };
    mgr.on("event", onEv);
  });
}

test("file d'attente : pause sur session au repos, édition, réordonnancement, puis reprise dans l'ordre exact", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "File" });
    // Mise en pause à l'arrêt : les messages s'empilent sans partir.
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "premier");
    await mgr.prompt(s.id, "deuxieme");
    await mgr.prompt(s.id, "troisieme");

    const queued = store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "message_queued");
    assert.equal(queued.length, 3);
    assert.equal(store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "user_message").length, 0);

    const q1 = (queued[0]!.payload as any).queueId as string;
    const q2 = (queued[1]!.payload as any).queueId as string;
    const q3 = (queued[2]!.payload as any).queueId as string;

    // Modifier le 2e, et remonter le 3e en tête (index 0).
    mgr.editQueued(s.id, q2, "deuxieme-corrige");
    mgr.moveQueued(s.id, q3, 0);
    assert.throws(() => mgr.editQueued(s.id, q1, "   "), /message vide/);

    // Reprise : les 3 messages doivent partir dans l'ordre exact [troisieme, premier, deuxieme-corrige].
    const sent: string[] = [];
    let turns = 0;
    const allDone = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("timeout reprise")), 10_000);
      const onEv = (ev: any) => {
        if (ev.sessionId !== s.id) return;
        if (ev.type === "user_message") sent.push(ev.payload.text);
        if (ev.type === "turn_complete") {
          turns++;
          if (turns === 3) {
            clearTimeout(t);
            mgr.off("event", onEv);
            resolve();
          }
        }
      };
      mgr.on("event", onEv);
    });
    mgr.pauseQueue(s.id, false);
    await allDone;
    assert.deepEqual(sent, ["troisieme", "premier", "deuxieme-corrige"]);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("file d'attente : « envoyer maintenant » interrompt le tour en cours et passe le message en priorité", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "antigravity", cwd: dir, title: "Priorité" });
    const started = waitFor(mgr, s.id, (e) => e.type === "user_message" && e.payload.text === "lent");
    await mgr.prompt(s.id, "lent");
    await started;

    await mgr.prompt(s.id, "apres-1");
    await mgr.prompt(s.id, "urgent");
    const queued = store.eventsSince(s.id, 0, "antigravity").filter((e) => e.type === "message_queued");
    const urgentId = (queued[1]!.payload as any).queueId as string;

    const sent: string[] = [];
    const urgentDone = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("timeout urgent")), 10_000);
      let sawUrgent = false;
      const onEv = (ev: any) => {
        if (ev.sessionId !== s.id) return;
        if (ev.type === "user_message") {
          sent.push(ev.payload.text);
          if (ev.payload.text === "urgent") sawUrgent = true;
        }
        if (sawUrgent && ev.type === "turn_complete") {
          clearTimeout(t);
          mgr.off("event", onEv);
          resolve();
        }
      };
      mgr.on("event", onEv);
    });

    mgr.sendQueuedNow(s.id, urgentId);
    await urgentDone;
    assert.equal(sent[0], "urgent"); // « urgent » a doublé « apres-1 » et interrompu « lent »
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("file d'attente : pause pendant un tour retient le message suivant à la fin du tour", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Pause en cours" });
    const done1 = waitFor(mgr, s.id, (e) => e.type === "turn_complete");
    await mgr.prompt(s.id, "lent");
    await mgr.prompt(s.id, "doit-attendre");
    mgr.pauseQueue(s.id, true);
    mgr.cancel(s.id);
    await done1;
    // Laisse passer quelques tours d'horloge : le message en file ne doit PAS partir tant que la file est en pause.
    await new Promise((r) => setTimeout(r, 80));
    const users = store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "user_message").map((e) => (e.payload as any).text);
    assert.deepEqual(users, ["lent"]);
    // À la reprise, il part immédiatement.
    const done2 = waitFor(mgr, s.id, (e) => e.type === "turn_complete");
    mgr.pauseQueue(s.id, false);
    await done2;
    const usersAfter = store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "user_message").map((e) => (e.payload as any).text);
    assert.deepEqual(usersAfter, ["lent", "doit-attendre"]);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("file d'attente : « tout vider » annule tous les messages et lève la pause", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Vidage" });
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "a");
    await mgr.prompt(s.id, "b");
    mgr.clearQueue(s.id);
    const evs = store.eventsSince(s.id, 0, "claude");
    const cancelled = evs.filter((e) => e.type === "message_unqueued" && (e.payload as any).reason === "cancelled");
    assert.equal(cancelled.length, 2);
    const lastQ = evs.filter((e) => e.type === "queue_updated").at(-1);
    assert.deepEqual(lastQ?.payload, { queued: [], paused: false });
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("file d'attente : un message d'une autre session garde son auteur, jusque dans la file réordonnée", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Auteur" });
    mgr.pauseQueue(s.id, true);
    const archi = { id: "autre-session", title: "Archi", kind: "message" as const };
    await mgr.prompt(s.id, "de l'agent", [], archi);
    await mgr.prompt(s.id, "de l'humain");
    const evs = () => store.eventsSince(s.id, 0, "claude");
    const queued = evs().filter((e) => e.type === "message_queued").map((e) => e.payload as any);
    assert.deepEqual(queued[0].from, archi);
    assert.equal(queued[1].from, undefined);
    mgr.moveQueued(s.id, queued[1].queueId, 0);
    const lastQ = evs().filter((e) => e.type === "queue_updated").at(-1)!.payload as any;
    assert.deepEqual(lastQ.queued.map((q: any) => [q.text, q.from ?? null]), [["de l'humain", null], ["de l'agent", archi]]);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});
