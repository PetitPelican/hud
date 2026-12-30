// Le compactage après inactivité, avant de l'allumer partout (50 min, toutes catégories) : il part une fois,
// au-delà de 30 000 jetons seulement ; il ne s'arme pas lui-même ; un arrêt pour installation ne lance rien.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ContextPolicy } from "../../../packages/protocol/src/index.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-inactivite-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** L'inactivité d'essai : 300 ms au lieu de 50 min. */
const DUREE_MS = 300;

/** La même politique pour les trois catégories ; sans plafond, l'auto-compactage immédiat ne s'en mêle pas. */
function politique(minutes: number): ContextPolicy {
  const cat = { maxContextTokens: null, autoCompact: true, idleCompactMinutes: minutes };
  return { categories: { conseiller: { ...cat }, executant: { ...cat }, autre: { ...cat } }, agents: {} };
}

/**
 * Un service avec le faux agent. La politique arrive au manager par `contextPolicy()`, relue dans la base et
 * validée (un nombre entier de minutes, 5 au moins) : 300 ms n'y passe pas. On remplace donc cette méthode, sur
 * cette instance seulement ; tout le reste du chemin (résolution par agent, minuteur, gardes) est celui du service.
 */
function service(store: Store, env: Record<string, string> = {}, minutes: number | null = DUREE_MS / 60_000) {
  const mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...env } } }) });
  if (minutes !== null) mgr.contextPolicy = () => politique(minutes);
  return mgr;
}

/** Ce qui se passe dans une session : tours finis, compactages lancés, avis de compactage, messages mis en file. */
function suivre(mgr: SessionManager, sid: string) {
  const vus: { type: string; payload: any; t: number }[] = [];
  const onEv = (ev: any) => {
    if (ev.sessionId === sid) vus.push({ type: ev.type, payload: ev.payload, t: Date.now() });
  };
  mgr.on("event", onEv);
  const de = (type: string, pred: (p: any) => boolean = () => true) => vus.filter((e) => e.type === type && pred(e.payload));
  const vu = {
    tours: () => de("turn_complete"),
    compactages: () => de("user_message", (p) => p.text === "/compact"),
    avis: () => de("history", (p) => String(p?.text ?? "").includes("<auto-compact>")),
    enFile: () => de("message_queued", (p) => p.text === "/compact"),
    attendre: async (quoi: string, cond: () => boolean, ms = 10_000) => {
      const fin = Date.now() + ms;
      while (!cond() && Date.now() < fin) await pause(10);
      assert.ok(cond(), `jamais venu : ${quoi} (vu : ${vus.map((e) => e.type).join(", ")})`);
    },
    fin: () => mgr.off("event", onEv),
  };
  return vu;
}

test("au repos, une fenêtre de 30 000 jetons se compacte une fois, après l'inactivité et pas avant", async () => {
  const store = new Store(":memory:");
  const mgr = service(store);
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Lourde" });
    const vu = suivre(mgr, s.id);
    const fiches: { status: string; compactage?: boolean; t: number }[] = [];
    mgr.on("session", (f: { id: string; status: string; compactage?: boolean }) => f.id === s.id && fiches.push({ status: f.status, compactage: f.compactage, t: Date.now() }));
    await mgr.prompt(s.id, "contexte 30000");
    await vu.attendre("le tour compacté", () => vu.tours().length >= 2);
    const finTour = vu.tours()[0]!.t;
    const depart = vu.compactages()[0]!.t;
    assert.ok(depart - finTour >= DUREE_MS - 20, `parti après ${depart - finTour} ms, avant l'inactivité`);
    assert.equal(vu.avis().length, 1, "l'avis du compactage s'affiche");
    // Pendant ce tour, la liste le sait : ce n'est pas un travail. Ensuite, sa date est celle de son dernier vrai tour.
    const pendant = fiches.filter((f) => f.status === "running" && f.t >= depart);
    assert.ok(pendant.length > 0 && pendant.every((f) => f.compactage === true), "le compactage de HUD est annoncé comme tel");
    assert.ok(fiches.filter((f) => f.t < depart && f.status === "running").every((f) => !f.compactage), "un vrai tour ne l'est jamais");
    await vu.attendre("la fin du compactage", () => mgr.get(s.id)?.status === "idle" && !mgr.get(s.id)?.compactage);
    assert.ok(mgr.get(s.id)!.updatedAt < depart, "il ne remonte pas dans la liste");
    // Plusieurs fois la durée encore : rien d'autre ne part.
    await pause(4 * DUREE_MS);
    assert.equal(vu.compactages().length, 1);
    assert.equal(vu.avis().length, 1);
    assert.equal(vu.tours().length, 2);
    assert.equal(mgr.get(s.id)?.status, "idle");
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("sous 30 000 jetons (29 999), l'inactivité ne compacte rien", async () => {
  const store = new Store(":memory:");
  const mgr = service(store);
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Légère" });
    const vu = suivre(mgr, s.id);
    await mgr.prompt(s.id, "contexte 29999");
    await vu.attendre("le tour", () => vu.tours().length >= 1);
    await pause(4 * DUREE_MS);
    assert.equal(vu.compactages().length, 0);
    assert.equal(vu.avis().length, 0);
    assert.equal(vu.tours().length, 1);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("pas de boucle : un compactage qui laisse encore 35 000 jetons n'en arme pas un autre ; un vrai tour, si", async () => {
  const store = new Store(":memory:");
  // Après compactage, le faux agent annonce 35 000 jetons : au-dessus du seuil, comme un vrai agent dont les
  // consignes, les outils et le résumé pèsent déjà lourd.
  const mgr = service(store, { FAKE_COMPACT_USED: "35000" });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Boucle" });
    const vu = suivre(mgr, s.id);
    await mgr.prompt(s.id, "contexte 40000");
    await vu.attendre("le tour compacté", () => vu.tours().length >= 2);
    await pause(5 * DUREE_MS);
    assert.equal(vu.compactages().length, 1, "le compactage ne s'est pas relancé lui-même");
    assert.equal(vu.tours().length, 2);
    // Le témoin : un vrai tour réarme bien le minuteur, l'absence d'avant n'est pas une panne.
    await mgr.prompt(s.id, "contexte 40000");
    await vu.attendre("le second compactage", () => vu.tours().length >= 4);
    await pause(4 * DUREE_MS);
    assert.equal(vu.compactages().length, 2);
    assert.equal(vu.avis().length, 2);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("après un compactage, la mesure d'avant ne compte plus : un tour sans mesure n'arme rien", async () => {
  const store = new Store(":memory:");
  // Le faux agent ne redit pas sa fenêtre après compactage ; le tour suivant (« silence ») n'en dit rien non plus.
  const mgr = service(store, { FAKE_COMPACT_USED: "aucun" });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Mesure" });
    const vu = suivre(mgr, s.id);
    await mgr.prompt(s.id, "contexte 40000");
    await vu.attendre("le tour compacté", () => vu.tours().length >= 2);
    await mgr.prompt(s.id, "silence");
    await vu.attendre("le tour muet", () => vu.tours().length >= 3);
    await pause(4 * DUREE_MS);
    assert.equal(vu.compactages().length, 1, "les 40 000 jetons d'avant le compactage ne relancent rien");
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("arrêt pour installation : le minuteur qui échoit ne lance aucun tour ; le /compact attend en file le redémarrage", async () => {
  const fichier = join(dir, "arret.db");
  const store = new Store(fichier);
  let mgr = service(store);
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Arrêt" });
    let vu = suivre(mgr, s.id);
    await mgr.prompt(s.id, "contexte 30000");
    await vu.attendre("le tour", () => vu.tours().length >= 1);
    // Tout est au repos, le minuteur est armé : l'arrêt est accordé.
    assert.deepEqual(mgr.fermerSiRepos(), []);
    await pause(4 * DUREE_MS);
    assert.equal(vu.compactages().length, 0, "aucun /compact n'est parti");
    assert.equal(vu.tours().length, 1, "aucun tour de plus");
    assert.equal(mgr.get(s.id)?.status, "idle");
    // Constat du 22/12/2026 : le /compact n'est pas perdu, il attend en file, gardé dans la base.
    assert.equal(vu.enFile().length, 1);
    assert.deepEqual(store.queueState(s.id).items.map((i) => i.text), ["/compact"]);
    vu.fin();
    // Au redémarrage, il part (sans politique d'inactivité cette fois : rien d'autre ne s'arme).
    await mgr.shutdown();
    mgr = service(store, {}, null);
    vu = suivre(mgr, s.id);
    mgr.resumeQueues();
    await vu.attendre("le compactage au redémarrage", () => vu.tours().length >= 1);
    assert.equal(vu.compactages().length, 1);
    assert.equal(store.queueState(s.id).items.length, 0);
    vu.fin();
  } finally {
    await mgr.shutdown();
    store.close();
  }
});
