// Deux demandes de l'humain (28/12) : l'agent apprend par la garde du harnais que des messages attendent, au lieu
// d'aller lire la file ; et /compact passe en tête de la file, au lieu d'y attendre son rang.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-garde-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const faux = () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } });
const agent = { id: "agent-1", title: "Agent", kind: "message" as const };
const attendre = async (quoi: string, vrai: () => boolean) => {
  const fin = Date.now() + 10_000;
  while (!vrai() && Date.now() < fin) await new Promise((r) => setTimeout(r, 20));
  assert.ok(vrai(), quoi);
};
let n = 0;
async function poste(titre: string) {
  const files = join(dir, "files-" + ++n);
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux, filesDir: files });
  const s = await mgr.create({ provider: "claude", cwd: dir, title: titre });
  const tours: string[][] = [];
  let courant: string[] = [];
  mgr.on("event", (e: any) => {
    if (e.type === "user_message") courant.push(e.payload.text);
    if (e.type === "turn_complete") (tours.push(courant), (courant = []));
  });
  await mgr.prompt(s.id, "bonjour");
  await attendre("le premier tour", () => tours.length === 1);
  tours.length = 0;
  const conversation = () => store.getSession(s.id)!.providerSessionId!;
  const fiche = () => {
    const f = join(files, conversation() + ".json");
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
  };
  return { files, store, mgr, id: s.id, tours, conversation, fiche, fin: async () => (await mgr.shutdown(), store.close()) };
}
const textes = (p: { store: Store; id: string }) => p.store.queueState(p.id).items.map((i) => i.text);

test("la fiche de la garde suit la file : ajout, modification, retrait, pause, départ", async () => {
  const p = await poste("Fiche");
  try {
    assert.equal(p.fiche(), null, "rien n'attend : pas de fiche");
    p.mgr.pauseQueue(p.id, true);
    await p.mgr.prompt(p.id, "première\n  demande " + "x".repeat(200));
    await p.mgr.prompt(p.id, "seconde");
    assert.equal(p.fiche().paused, true);
    assert.equal(p.fiche().messages.length, 2);
    assert.match(p.fiche().messages[0], /^première demande x+$/);
    assert.equal(p.fiche().messages[0].length, 100, "le début seulement");
    const [un, deux] = p.store.queueState(p.id).items;
    p.mgr.editQueued(p.id, deux!.queueId, "seconde, revue");
    p.mgr.unqueue(p.id, un!.queueId);
    assert.deepEqual(p.fiche(), { paused: true, messages: ["seconde, revue"] });
    p.mgr.pauseQueue(p.id, false);
    assert.equal(p.fiche(), null, "partie : l'agent ne doit plus l'attendre quand il la reçoit");
    await attendre("le tour", () => p.tours.length === 1);
  } finally {
    await p.fin();
  }
});

test("la fiche ne compte que les demandes de l'humain, et disparaît avec la file vidée ou la session", async () => {
  const p = await poste("Humain");
  try {
    p.mgr.pauseQueue(p.id, true);
    await p.mgr.prompt(p.id, "d'un agent", [], agent);
    await p.mgr.prompt(p.id, "/compact");
    assert.equal(p.fiche(), null, "ni message d'agent, ni compaction");
    await p.mgr.prompt(p.id, "de l'humain");
    assert.deepEqual(p.fiche().messages, ["de l'humain"]);
    p.mgr.clearQueue(p.id);
    assert.equal(p.fiche(), null);
    p.mgr.pauseQueue(p.id, true);
    await p.mgr.prompt(p.id, "encore");
    assert.ok(p.fiche());
    await p.mgr.remove(p.id);
    assert.deepEqual(readdirSync(p.files), []);
  } finally {
    await p.fin();
  }
});

test("changer d'agent : la fiche suit la nouvelle conversation, l'ancienne s'en va", async () => {
  const p = await poste("Bascule");
  try {
    p.mgr.pauseQueue(p.id, true);
    await p.mgr.prompt(p.id, "j'attends");
    const avant = p.conversation();
    await p.mgr.switchProvider(p.id, "antigravity");
    assert.notEqual(p.conversation(), avant);
    assert.deepEqual(readdirSync(p.files), [p.conversation() + ".json"]);
    assert.deepEqual(p.fiche().messages, ["j'attends"]);
  } finally {
    await p.fin();
  }
});

test("au démarrage, la file gardée se redit et une fiche oubliée s'en va", async () => {
  const files = join(dir, "files-reprise");
  const base = join(dir, "reprise.db");
  let store = new Store(base);
  let mgr = new SessionManager(store, { roots: [dir], command: faux, filesDir: files });
  const s = await mgr.create({ provider: "claude", cwd: dir, title: "Reprise" });
  let finis = 0;
  mgr.on("event", (e: any) => e.type === "turn_complete" && finis++);
  await mgr.prompt(s.id, "bonjour");
  await attendre("le premier tour", () => finis === 1);
  mgr.pauseQueue(s.id, true);
  await mgr.prompt(s.id, "gardé");
  const sid = store.getSession(s.id)!.providerSessionId!;
  await mgr.shutdown();
  store.close();
  rmSync(files, { recursive: true, force: true });
  mkdirSync(files);
  writeFileSync(join(files, "conversation-oubliee.json"), "{}");
  store = new Store(base);
  mgr = new SessionManager(store, { roots: [dir], command: faux, filesDir: files });
  try {
    assert.deepEqual(readdirSync(files), [sid + ".json"]);
    assert.deepEqual(JSON.parse(readFileSync(join(files, sid + ".json"), "utf8")), { paused: true, messages: ["gardé"] });
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("/compact écrit pendant un tour passe devant tout ce qui attend, et part seul", async () => {
  const p = await poste("Compact");
  try {
    await p.mgr.prompt(p.id, "lent travail");
    await p.mgr.prompt(p.id, "un");
    await p.mgr.prompt(p.id, "d'un agent", [], agent);
    await p.mgr.prompt(p.id, "deux");
    await p.mgr.prompt(p.id, "/compact");
    assert.equal(textes(p)[0], "/compact");
    p.mgr.cancel(p.id);
    await attendre("trois tours", () => p.tours.length === 3);
    assert.deepEqual(p.tours[1], ["/compact"]);
    assert.deepEqual(new Set(p.tours[2]), new Set(["un", "deux", "d'un agent"]));
  } finally {
    await p.fin();
  }
});

test("« Compacter la session » pendant un tour : gardée pour la fin du tour, une seule fois", async () => {
  const p = await poste("Bouton");
  try {
    await p.mgr.prompt(p.id, "lent travail");
    await p.mgr.prompt(p.id, "la suite");
    await p.mgr.compact(p.id);
    await p.mgr.compact(p.id);
    assert.deepEqual(textes(p), ["/compact", "la suite"]);
    p.mgr.cancel(p.id);
    await attendre("trois tours", () => p.tours.length === 3);
    assert.deepEqual(p.tours, [["lent travail"], ["/compact"], ["la suite"]]);
  } finally {
    await p.fin();
  }
});

test("contexte plein à la fin d'un tour : la compaction de HUD passe devant la file, sans doubler celle de l'humain", async () => {
  for (const [titre, deja] of [["Auto", false], ["Auto et humain", true]] as const) {
    const p = await poste(titre);
    const cat = { maxContextTokens: 20_000, autoCompact: true, idleCompactMinutes: null };
    p.mgr.contextPolicy = () => ({ categories: { conseiller: { ...cat }, executant: { ...cat }, autre: { ...cat } }, agents: {} });
    try {
      p.mgr.pauseQueue(p.id, true);
      await p.mgr.prompt(p.id, "contexte 40000");
      await p.mgr.prompt(p.id, "la suite");
      for (const q of p.store.queueState(p.id).items) p.mgr.setQueuedTogether(p.id, q.queueId, false);
      if (deja) {
        await p.mgr.prompt(p.id, "/compact");
        p.mgr.moveQueued(p.id, p.store.queueState(p.id).items[0]!.queueId, 1);
      }
      p.mgr.pauseQueue(p.id, false);
      await attendre("trois tours", () => p.tours.length >= 3);
      await new Promise((r) => setTimeout(r, 300));
      assert.deepEqual(p.tours, [["contexte 40000"], ["/compact"], ["la suite"]]);
    } finally {
      await p.fin();
    }
  }
});
