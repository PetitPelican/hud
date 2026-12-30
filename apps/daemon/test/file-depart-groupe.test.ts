// La file part en un seul message (l'humain, 28/12 : « 2. Oui, et un interrupteur ») : demandes numérotées,
// chacune suivie de ses images, avec la consigne de HUD en tête ; une commande part seule ; ⚡ envoie une seule
// demande ; l'interrupteur « un par tour » est gardé d'un redémarrage à l'autre.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { consigneGroupe, SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-depart-groupe-"));
const images = join(dir, "images");
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const faux = () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } });
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("image")]).toString("base64");

/** Les tours, l'un après l'autre : les messages partis dans chacun, et ce que l'agent a répondu. */
function tours(mgr: SessionManager, sid: string) {
  const fini: { messages: string[]; images: number; reponse: string }[] = [];
  let cours = { messages: [] as string[], images: 0, reponse: "" };
  mgr.on("event", (ev: any) => {
    if (ev.sessionId !== sid) return;
    if (ev.type === "user_message") (cours.messages.push(ev.payload.text), (cours.images += ev.payload.attachments?.length ?? 0));
    if (ev.type === "assistant_text_delta") cours.reponse += ev.payload.text;
    if (ev.type === "turn_complete") (fini.push(cours), (cours = { messages: [], images: 0, reponse: "" }));
  });
  return {
    fini,
    attendre: async (n: number) => {
      for (let i = 0; i < 200 && fini.length < n; i++) await new Promise((r) => setTimeout(r, 50));
      assert.ok(fini.length >= n, `${n} tours attendus, ${fini.length} vus`);
    },
  };
}

test("par défaut, tout ce qui attend part en un seul tour : consigne en tête, demandes numérotées, chacune avec ses images", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux, attachmentsDir: images });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Groupé" });
    const t = tours(mgr, s.id);
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "un");
    await mgr.prompt(s.id, "deux", [{ mimeType: "image/png", data: PNG }]);
    await mgr.prompt(s.id, "trois");
    mgr.pauseQueue(s.id, false);
    await t.attendre(1);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(t.fini.length, 1, "un seul tour pour les trois demandes");
    assert.deepEqual(t.fini[0]!.messages, ["un", "deux", "trois"]);
    assert.equal(t.fini[0]!.images, 1);
    // Le fil reçoit le lot : même identifiant, rangs 1 à 3 sur 3 (il en fait une seule bulle).
    const lots = store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "user_message").map((e) => (e.payload as any).lot);
    assert.equal(new Set(lots.map((l) => l.id)).size, 1);
    assert.deepEqual(lots.map((l) => [l.rang, l.total]), [[1, 3], [2, 3], [3, 3]]);
    const r = t.fini[0]!.reponse;
    assert.ok(r.includes(consigneGroupe(3)), "la consigne de HUD part en tête");
    const p1 = r.indexOf("── Demande 1/3 ──\nun");
    const p2 = r.indexOf("── Demande 2/3 ──\ndeux");
    const p3 = r.indexOf("── Demande 3/3 ──\ntrois");
    assert.ok(p1 > r.indexOf("HUD : 3 demandes") && p2 > p1 && p3 > p2, "dans l'ordre de la file");
    assert.match(consigneGroupe(3), /note-les toutes en tête de ta todo/);
    assert.match(consigneGroupe(3), /point par point/);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("un message seul part sans consigne ni numéro, comme avant", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Seul" });
    const t = tours(mgr, s.id);
    await mgr.prompt(s.id, "bonjour");
    await t.attendre(1);
    assert.doesNotMatch(t.fini[0]!.reponse, /Demande 1|demandes sont arrivées/);
    assert.equal((store.eventsSince(s.id, 0, "claude").find((e) => e.type === "user_message")!.payload as any).lot, undefined);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("une commande part seule : ce qui la précède part avant, ce qui la suit part après", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Commande" });
    const t = tours(mgr, s.id);
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "un");
    await mgr.prompt(s.id, "deux");
    await mgr.prompt(s.id, "/review");
    await mgr.prompt(s.id, "trois");
    mgr.pauseQueue(s.id, false);
    await t.attendre(3);
    assert.deepEqual(
      t.fini.map((x) => x.messages),
      [["un", "deux"], ["/review"], ["trois"]],
    );
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("⚡ envoie une seule demande ; le reste part ensemble au tour suivant", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Éclair" });
    const t = tours(mgr, s.id);
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "un");
    await mgr.prompt(s.id, "deux");
    await mgr.prompt(s.id, "trois");
    const ids = store.queueState(s.id).items.map((i) => i.queueId);
    mgr.sendQueuedNow(s.id, ids[1]!);
    await t.attendre(2);
    assert.deepEqual(
      t.fini.map((x) => x.messages),
      [["deux"], ["un", "trois"]],
    );
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

// L'humain, 28/12 : « qqch pour chaque ligne de question, et si on coche, toutes les questions cochées […] partiront
// ensemble » ; aux boutons : « 1. Coché » par défaut, « 1. L'ordre d'abord ».
/** Met `textes` en file (en pause), décoche ceux de `seuls`, puis reprend. */
async function remplir(mgr: SessionManager, store: Store, sid: string, textes: string[], seuls: string[]) {
  mgr.pauseQueue(sid, true);
  for (const x of textes) await mgr.prompt(sid, x);
  for (const q of store.queueState(sid).items) if (seuls.includes(q.text)) mgr.setQueuedTogether(sid, q.queueId, false);
}

for (const [nom, textes, seuls, attendu] of [
  ["un message décoché en tête part seul ; les cochés partent ensemble au tour d'après", ["un", "deux", "trois"], ["un"], [["un"], ["deux", "trois"]]],
  ["le groupe part à la place de son premier coché ; le décoché du milieu attend le tour d'après", ["un", "deux", "trois"], ["deux"], [["un", "trois"], ["deux"]]],
  ["tous décochés : un message par tour, dans l'ordre", ["un", "deux", "trois"], ["un", "deux", "trois"], [["un"], ["deux"], ["trois"]]],
  ["une commande coupe toujours le groupe, même avec un décoché devant elle", ["un", "deux", "/review", "trois"], ["deux"], [["un"], ["deux"], ["/review"], ["trois"]]],
] as [string, string[], string[], string[][]][])
  test(`cases de la file : ${nom}`, async () => {
    const store = new Store(":memory:");
    const mgr = new SessionManager(store, { roots: [dir], command: faux });
    try {
      const s = await mgr.create({ provider: "claude", cwd: dir, title: "Cases" });
      const t = tours(mgr, s.id);
      await remplir(mgr, store, s.id, textes, seuls);
      mgr.pauseQueue(s.id, false);
      await t.attendre(attendu.length);
      await new Promise((r) => setTimeout(r, 150));
      assert.deepEqual(t.fini.map((x) => x.messages), attendu);
    } finally {
      await mgr.shutdown();
      store.close();
    }
  });

test("cases de la file : les messages d'agents partent avec le message décoché de l'humain, et n'ont pas de case", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Agents" });
    const t = tours(mgr, s.id);
    await remplir(mgr, store, s.id, ["un", "deux"], ["un"]);
    await mgr.prompt(s.id, "agent", [], { id: "a", title: "A", kind: "message" });
    const a = store.queueState(s.id).items.find((q) => q.from)!;
    assert.throws(() => mgr.setQueuedTogether(s.id, a.queueId, false), /agent/);
    assert.throws(() => mgr.setQueuedTogether(s.id, "absent", false), /n'attend plus/);
    mgr.pauseQueue(s.id, false);
    await t.attendre(2);
    assert.deepEqual(t.fini.map((x) => x.messages), [["un", "agent"], ["deux"]]);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("cases de la file : décocher tient après une modification et un redémarrage ; recocher remet dans le groupe", async () => {
  const store = new Store(":memory:");
  let mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Reprise" });
    await remplir(mgr, store, s.id, ["un", "deux", "trois"], ["un", "deux"]);
    const ids = store.queueState(s.id).items.map((q) => q.queueId);
    mgr.editQueued(s.id, ids[0]!, "un corrigé");
    mgr.setQueuedTogether(s.id, ids[1]!, true);
    await mgr.shutdown();
    mgr = new SessionManager(store, { roots: [dir], command: faux });
    assert.deepEqual(store.queueState(s.id).items.map((q) => Boolean(q.seul)), [true, false, false]);
    const t = tours(mgr, s.id);
    mgr.pauseQueue(s.id, false);
    await t.attendre(2);
    assert.deepEqual(
      t.fini.map((x) => x.messages),
      [["un corrigé"], ["deux", "trois"]],
    );
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("l'ancien interrupteur « un par tour » : ce qui attendait reste seul ; un message ajouté ensuite est coché", async () => {
  const store = new Store(":memory:");
  let mgr = new SessionManager(store, { roots: [dir], command: faux });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Un par un" });
    await remplir(mgr, store, s.id, ["un", "deux"], []);
    await mgr.shutdown();
    // Ce que la version d'avant laissait dans le fil : le mode de toute la file.
    const items = store.queueState(s.id).items;
    store.appendEvent(s.id, "claude", "queue_updated", { queued: items, paused: true, unParUn: true });
    mgr = new SessionManager(store, { roots: [dir], command: faux });
    const t = tours(mgr, s.id);
    await mgr.prompt(s.id, "trois");
    await mgr.prompt(s.id, "quatre");
    assert.deepEqual(store.queueState(s.id).items.map((q) => Boolean(q.seul)), [true, true, false, false]);
    mgr.pauseQueue(s.id, false);
    await t.attendre(3);
    assert.deepEqual(
      t.fini.map((x) => x.messages),
      [["un"], ["deux"], ["trois", "quatre"]],
    );
  } finally {
    await mgr.shutdown();
    store.close();
  }
});
