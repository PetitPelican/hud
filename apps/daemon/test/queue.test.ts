// File d'attente complète façon Antigravity : modifier, réordonner, envoyer maintenant (interruption), pause/reprise, tout vider.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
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
    // Chaque message de l'humain est décoché : un par tour, c'est ce que cet essai éprouve.
    mgr.on("event", (e: any) => e.type === "message_queued" && !e.payload.from && mgr.setQueuedTogether(e.sessionId, e.payload.queueId, false));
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

test("envoi immédiat (Ctrl+Entrée) : le message interrompt le tour et part avant la file ; au repos, il part comme un autre", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  const partis = () => store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "user_message").map((e) => (e.payload as any).text as string);
  const s = await mgr.create({ provider: "claude", cwd: dir, title: "Immédiat" });
  try {
    await mgr.prompt(s.id, "lent");
    await mgr.prompt(s.id, "apres-1");
    const fini = waitFor(mgr, s.id, (e) => e.type === "turn_complete" && partis().includes("apres-1"));
    await mgr.prompt(s.id, "urgent", [], undefined, "client-immediat-1", false, true);
    await fini;
    assert.equal(partis()[0], "lent");
    assert.match(partis()[1]!, /urgent/);
    assert.match(partis()[2]!, /apres-1/);
    // Le même envoi répété par l'écran ne part pas deux fois, et n'interrompt rien.
    await mgr.prompt(s.id, "urgent", [], undefined, "client-immediat-1", false, true);
    assert.equal(partis().length, 3);
    // Au repos : rien à interrompre, il part tout de suite.
    const seul = waitFor(mgr, s.id, (e) => e.type === "turn_complete");
    await mgr.prompt(s.id, "bonjour", [], undefined, "client-immediat-2", false, true);
    await seul;
    assert.equal(partis().length, 4);
    // File en pause : comme l'éclair, l'envoi immédiat la relance.
    mgr.pauseQueue(s.id, true);
    const relance = waitFor(mgr, s.id, (e) => e.type === "turn_complete");
    await mgr.prompt(s.id, "encore", [], undefined, "client-immediat-3", false, true);
    await relance;
    assert.match(partis()[4]!, /encore/);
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

test("file d'attente : modifier un message y ajoute et en retire des images, six au plus", async () => {
  const store = new Store(":memory:");
  const pieces = mkdtempSync(join(tmpdir(), "hud-file-images-"));
  const mgr = new SessionManager(store, { roots: [dir], command: faux, attachmentsDir: pieces });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "File" });
    mgr.pauseQueue(s.id, true);
    const png = { mimeType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" };
    await mgr.prompt(s.id, "avec une image", [png]);
    const item = () => (store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "queue_updated" || e.type === "message_queued").at(-1)!.payload as any).queued?.[0];
    const q = store.eventsSince(s.id, 0, "claude").find((e) => e.type === "message_queued")!.payload as any;
    const premiere = q.attachments[0].id as string;

    mgr.editQueued(s.id, q.queueId, "deux images", undefined, [png]);
    assert.equal(item().attachments.length, 2);

    mgr.editQueued(s.id, q.queueId, "une seule", undefined, [], [premiere]);
    assert.equal(item().attachments.length, 1);
    assert.equal(mgr.attachmentPath(s.id, premiere), null, "l'image retirée quitte le disque");

    // Refus : rien ne change, ni le texte ni les images.
    assert.throws(() => mgr.editQueued(s.id, q.queueId, "trop", undefined, Array(6).fill(png)), /6 images/);
    assert.throws(() => mgr.editQueued(s.id, q.queueId, "fausse", undefined, [{ mimeType: "image/png", data: "YWJj" }]), /image/);
    assert.throws(() => mgr.editQueued(s.id, q.queueId, " ", undefined, [], [item().attachments[0].id]), /message vide/);
    assert.equal(item().text, "une seule");
    assert.equal(readdirSync(join(pieces, s.id)).length, 1);
  } finally {
    await mgr.shutdown();
    store.close();
    rmSync(pieces, { recursive: true, force: true });
  }
});

test("après relance, un agent basculé sur Antigravity (ancien cli:) reprend sa file et aucun message neuf ne la double", async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), "hud-queue-cli-")), "s.db");
  const s1 = new Store(dbPath);
  const row = s1.createSession({ id: "sess-agy", provider: "antigravity", title: "HUD", cwd: dir, origin: "cli:old-conv" });
  s1.appendEvent(row.id, "antigravity", "message_queued", { queueId: "q1", text: "premier en file" });
  s1.appendEvent(row.id, "antigravity", "message_queued", { queueId: "q2", text: "second en file" });
  s1.close();

  const store = new Store(dbPath);
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  const sent: string[] = [];
  mgr.on("event", (e) => {
    if (e.type === "user_message") sent.push((e.payload as { text: string }).text);
  });
  try {
    // Un message neuf qui arrive avant resumeQueues ne passe jamais devant la file existante.
    await mgr.prompt(row.id, "troisieme apres");
    for (let i = 0; i < 80 && sent.length < 3; i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(sent, ["premier en file", "second en file", "troisieme apres"]);
  } finally {
    await mgr.shutdown();
    store.close();
    rmSync(join(dbPath, ".."), { recursive: true, force: true });
  }
});

test("resumeQueues relance la file d'un agent basculé sur Antigravity même avec une origine cli:", async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), "hud-queue-resume-")), "s.db");
  const s1 = new Store(dbPath);
  const row = s1.createSession({ id: "sess-agy2", provider: "antigravity", title: "HUD", cwd: dir, origin: "cli:old-conv" });
  s1.appendEvent(row.id, "antigravity", "message_queued", { queueId: "q1", text: "en attente au redemarrage" });
  s1.close();

  const store = new Store(dbPath);
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  const sent: string[] = [];
  mgr.on("event", (e) => {
    if (e.type === "user_message") sent.push((e.payload as { text: string }).text);
  });
  try {
    mgr.resumeQueues();
    for (let i = 0; i < 80 && sent.length < 1; i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(sent, ["en attente au redemarrage"]);
  } finally {
    await mgr.shutdown();
    store.close();
    rmSync(join(dbPath, ".."), { recursive: true, force: true });
  }
});

test("limite de quota : la file est préservée et mise en pause, puis resumeQuotaStopped la relance dans l'ordre", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "antigravity", cwd: dir, title: "Quota" });
    const sNoQueue = await mgr.create({ provider: "claude", cwd: dir, title: "QuotaSansFile" });

    // Session 1 : un tour en cours qui échoue sur quota + deux messages déjà en file.
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "quota_once premier");
    await mgr.prompt(s.id, "deuxieme en file");
    await mgr.prompt(s.id, "troisieme en file");

    const errEv = waitFor(mgr, s.id, (e) => e.type === "error");
    mgr.pauseQueue(s.id, false);
    await errEv;
    await new Promise((r) => setTimeout(r, 150));

    // La file n'a PAS été détruite : le message refusé est revenu en tête + les 2 suivants, et la file est en pause.
    const state = store.queueState(s.id);
    assert.equal(state.paused, true);
    assert.deepEqual(
      state.items.map((i) => i.text),
      ["quota_once premier", "deuxieme en file", "troisieme en file"],
    );
    assert.equal(mgr.list().find((x) => x.id === s.id)?.halted, "limit");

    // Session 2 : échoue sur quota sans rien en file.
    const err2 = waitFor(mgr, sNoQueue.id, (e) => e.type === "error");
    await mgr.prompt(sNoQueue.id, "quota_once seul");
    await err2;
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(mgr.list().find((x) => x.id === sNoQueue.id)?.halted, "limit");

    // Relance groupée de tous les agents arrêtés par quota : les 3 messages de s1, cochés, repartent ensemble et dans l'ordre.
    const completed: string[] = [];
    const doneAll = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("timeout resumeQuotaStopped")), 10_000);
      let s1Turns = 0;
      let s2Turns = 0;
      const onEv = (ev: any) => {
        if (ev.sessionId === s.id && ev.type === "user_message") completed.push(ev.payload.text);
        if (ev.sessionId === s.id && ev.type === "turn_complete") s1Turns++;
        if (ev.sessionId === sNoQueue.id && ev.type === "turn_complete") s2Turns++;
        if (s1Turns >= 1 && s2Turns >= 1) {
          clearTimeout(t);
          mgr.off("event", onEv);
          resolve();
        }
      };
      mgr.on("event", onEv);
    });

    const res = await mgr.resumeQuotaStopped();
    assert.equal(res.resumed.length, 2);
    await doneAll;
    assert.deepEqual(completed, ["quota_once premier", "deuxieme en file", "troisieme en file"]);
    assert.equal(store.queueState(s.id).items.length, 0);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("l'éclair : le message passe devant la file et interrompt le tour, sans second geste", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Éclair" });
    const started = waitFor(mgr, s.id, (e) => e.type === "user_message" && e.payload.text === "lent");
    await mgr.prompt(s.id, "lent");
    await started;
    await mgr.prompt(s.id, "apres");
    // L'éclair part le premier, « apres » ensuite ; on attend la fin des deux avant d'arrêter.
    const sent: string[] = [];
    mgr.on("event", (e: any) => { if (e.type === "user_message") sent.push(e.payload.text); });
    const fini = waitFor(mgr, s.id, (e) => e.type === "turn_complete" && sent.includes("apres"));
    await mgr.promptNow(s.id, "eclair", [], "client-eclair-1");
    await fini;
    assert.deepEqual(sent, ["eclair", "apres"]);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("un agent qui parle de quota n'est pas arrêté : son message ne revient pas en file", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir });
    const fini = waitFor(mgr, s.id, (e) => e.type === "turn_complete");
    await mgr.prompt(s.id, "où en est le quota ?"); // le faux agent répète la demande dans sa réponse
    await fini;
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(store.queueState(s.id).items, []);
    assert.equal(mgr.get(s.id)!.halted, undefined);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});
