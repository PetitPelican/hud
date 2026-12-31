// Le tour que HUD n'a pas lancé : un message d'une autre session, glissé par
// Claude Code lui-même dans la file de l'agent. HUD en reçoit les gestes, mais
// aucune réponse à SA requête ne viendra dire que ce tour est fini. La session ne
// doit pas rester « au travail » pour toujours, ni garder ses messages en file.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
let dir: string;
let store: Store;
let mgr: SessionManager | undefined;
let events: NormalizedEvent[];

const AUTRE = { id: "pair", title: "autre session", kind: "message" as const };

function manager(o: { questionDeferMs?: number; outsideTurnIdleMs?: number; turnSilenceMs?: number }): SessionManager {
  const m = new SessionManager(store, {
    roots: [dir],
    initTimeoutMs: 10000,
    ...o,
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }),
  });
  m.on("event", (e: NormalizedEvent) => events.push(e));
  return m;
}

function until(pred: (e: NormalizedEvent) => boolean, ms = 8000): Promise<NormalizedEvent> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const f = events.find(pred);
      if (f) return resolve(f);
      if (Date.now() - t0 > ms) return reject(new Error("événement attendu jamais venu ; reçus : " + events.map((e) => e.type).join(", ")));
      setTimeout(tick, 10);
    };
    tick();
  });
}
const of = (type: string) => (e: NormalizedEvent) => e.type === type;
const said = (start: string) => (e: NormalizedEvent) => e.type === "assistant_text_delta" && String((e.payload as any).text).startsWith(start);
const texts = () => events.filter(of("assistant_text_delta")).map((e: any) => e.payload.text).join("");
/** L'avis que HUD écrit au fil quand il remet de lui-même une session au repos. */
const isRest = (e: NormalizedEvent) => e.type === "history" && (e.payload as any).role === "notice" && /^<tour-hors-hud>/.test((e.payload as any).text);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-hors-"));
});
beforeEach(async () => {
  await mgr?.shutdown();
  mgr = undefined;
  try {
    store?.close();
  } catch {
    /* déjà fermée */
  }
  events = [];
  store = new Store(":memory:");
});
after(async () => {
  await mgr?.shutdown();
  try {
    store?.close();
  } catch {
    /* déjà fermée */
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("PANNE REJOUÉE : question d'un tour hors HUD, délai écoulé, puis plus rien — la session revient au repos et le message en file part", async () => {
  mgr = manager({ questionDeferMs: 60, outsideTurnIdleMs: 300 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "pair question");
  await until(of("turn_complete")); // le tour de HUD finit tout de suite ; le pair réveille l'agent ensuite
  const q = (await until(of("question_request"))) as any;
  assert.equal(mgr.get(s.id)!.status, "waiting_question");
  await until(of("question_deferred"));
  const dernier = await until(said("je continue"));
  assert.equal(mgr.get(s.id)!.status, "running", "l'état de la panne : la session se croit au travail");
  await mgr.prompt(s.id, "message de l'humain");
  const file = (await until(of("message_queued"))) as any;
  // L'agent ne dit plus rien : HUD remet la session au repos, le dit au fil, et le message part.
  const avis = (await until(isRest, 5000)) as any;
  const silence = avis.timestamp - dernier.timestamp;
  assert.ok(silence >= 250, `le silence a duré le délai choisi (${silence} ms)`);
  assert.match(avis.payload.text, /hors de HUD/);
  const parti = (await until((e) => e.type === "message_unqueued" && (e.payload as any).queueId === file.payload.queueId)) as any;
  assert.equal(parti.payload.reason, "sent");
  assert.ok(parti.seq > avis.seq, "le message part après la remise au repos");
  await until((e) => e.type === "turn_complete" && e.seq > parti.seq);
  assert.match(texts(), /reçu : message de l'humain/);
  assert.equal(mgr.get(s.id)!.status, "waiting_question", "la question mise en attente reste ouverte pour l'humain");
  // La réponse tardive de l'humain part, elle aussi.
  const avant = events.length;
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Vert"] }]);
  await until((e) => e.type === "turn_complete" && events.indexOf(e) >= avant);
  assert.equal(mgr.get(s.id)!.status, "idle");
  assert.equal(events.filter(isRest).length, 1, "un seul avis");
});

test("la fin de tour que l'agent annonce (proposition du message suivant) remet la session au repos sans attendre le délai", async () => {
  mgr = manager({ questionDeferMs: 60, outsideTurnIdleMs: 60_000 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "pair question suggère");
  await until(of("turn_complete"));
  await until(of("question_request"));
  await mgr.prompt(s.id, "message d'un pair", [], AUTRE); // la question tient l'agent : le message attend
  const file = (await until(of("message_queued"))) as any;
  const t0 = Date.now();
  const sugg = (await until(of("suggestion"))) as any;
  assert.equal(sugg.payload.text, "oui, continue");
  const avis = (await until(isRest, 5000)) as any;
  assert.ok(Date.now() - t0 < 5000, "bien avant le délai du chien de garde");
  assert.ok(avis.seq > sugg.seq);
  assert.match(avis.payload.text, /a fini/);
  await until((e) => e.type === "message_unqueued" && (e.payload as any).queueId === file.payload.queueId && (e.payload as any).reason === "sent");
  await until((e) => e.type === "turn_complete" && e.seq > avis.seq);
  assert.match(texts(), /message d'un pair/);
});

test("TÉMOIN : une liste de propositions vide n'est pas une fin de tour (l'ACP la demande aussi quand un travail commence)", async () => {
  mgr = manager({ questionDeferMs: 60, outsideTurnIdleMs: 0 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "pair question retire");
  await until(of("question_deferred"));
  await until((e) => e.type === "suggestion" && (e.payload as any).text === "");
  await pause(300);
  assert.equal(mgr.get(s.id)!.status, "running");
  assert.equal(events.filter(isRest).length, 0);
});

test("une autorisation demandée hors HUD attend l'humain sans limite ; après sa réponse et le silence, la session revient au repos", async () => {
  mgr = manager({ outsideTurnIdleMs: 200 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "pair permission");
  await until(of("turn_complete"));
  const p = (await until(of("permission_request"))) as any;
  assert.equal(mgr.get(s.id)!.status, "waiting_permission");
  await mgr.prompt(s.id, "message d'un pair", [], AUTRE);
  const file = (await until(of("message_queued"))) as any;
  await pause(700);
  assert.equal(mgr.get(s.id)!.status, "waiting_permission", "une demande ouverte n'est jamais balayée");
  assert.equal(events.filter(isRest).length, 0);
  mgr.resolvePermission(s.id, p.payload.requestId, "allow");
  await until(said("geste du pair fini"));
  const avis = (await until(isRest, 5000)) as any;
  await until((e) => e.type === "message_unqueued" && (e.payload as any).queueId === file.payload.queueId && (e.payload as any).reason === "sent");
  await until((e) => e.type === "turn_complete" && e.seq > avis.seq);
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("TÉMOIN : un tour lancé par HUD, long et muet après une autorisation, n'est jamais remis au repos", async () => {
  mgr = manager({ outsideTurnIdleMs: 150 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "permission traîne");
  const p = (await until(of("permission_request"))) as any;
  mgr.resolvePermission(s.id, p.payload.requestId, "allow");
  assert.equal(mgr.get(s.id)!.status, "running");
  await mgr.prompt(s.id, "après");
  await until(of("message_queued"));
  await pause(900); // six fois le délai, sans un mot de l'agent
  assert.equal(mgr.get(s.id)!.status, "running");
  assert.equal(events.filter(isRest).length, 0);
  assert.equal(events.filter(of("message_unqueued")).length, 0, "le message attend la fin du vrai tour");
  mgr.cancel(s.id);
  const fin = (await until(of("turn_complete"))) as any;
  assert.equal(fin.payload.stopReason, "cancelled");
  await until((e) => e.type === "turn_complete" && e.seq > fin.seq);
  assert.match(texts(), /reçu : après/);
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("TÉMOIN : un travail hors HUD sans question ni autorisation laisse la session au repos, sans avis", async () => {
  mgr = manager({ outsideTurnIdleMs: 100 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "pair");
  await until(said("message d'une autre session"));
  await pause(400);
  assert.equal(mgr.get(s.id)!.status, "idle");
  assert.equal(events.filter(isRest).length, 0);
});

const statut = async (id: string, voulu: string, ms = 4000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await pause(10)) if (mgr!.get(id)!.status === voulu) return;
  assert.equal(mgr!.get(id)!.status, voulu);
};

for (const [cas, texte] of [["réveillé plus tard", "pair annoncé"], ["dans le même souffle que sa réponse", "pair annoncé enchaîne"]] as const)
  test(`DÉFAUT DU 31/12 : un agent réveillé par sa commande de fond est au travail jusqu'à la fin qu'il annonce (${cas})`, async () => {
    mgr = manager({ outsideTurnIdleMs: 100 });
    const s = await mgr.create({ provider: "claude", cwd: dir });
    await mgr.prompt(s.id, texte);
    await until(said("réveillé par sa commande"));
    await until(of("turn_complete"));
    await pause(250); // plus que le délai des tours sans fin annoncée
    assert.equal(mgr.get(s.id)!.status, "running");
    assert.equal(store.getSession(s.id)!.status, "running", "la garde d'installation lit la base");
    await mgr.prompt(s.id, "après");
    await until(of("message_queued"));
    assert.equal(events.filter(of("message_unqueued")).length, 0, "le message attend la fin de ce tour");
    await until((e) => e.type === "message_unqueued" && (e.payload as any).reason === "sent");
    await until((e) => e.type === "turn_complete" && events.filter(of("turn_complete")).length === 2);
    await statut(s.id, "idle");
    assert.equal(events.filter(isRest).length, 0, "aucun avis au fil : c'est la vie ordinaire de l'agent");
  });

test("« Interrompre » arrête un tour que l'agent a ouvert seul", async () => {
  mgr = manager({});
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "pair annoncé long");
  await until(said("réveillé par sa commande"));
  await statut(s.id, "running");
  mgr.cancel(s.id);
  await statut(s.id, "idle");
});

for (const [cas, texte] of [["l'agent l'arrête par son identifiant", "fantôme"], ["il refuse : l'interruption ordinaire, et l'écran dit qu'il travaille", "fantôme têtu"]] as const)
  test(`DÉFAUT DU 31/12 : interrompu dans sa première seconde, l'agent ne reste pas « au travail » (${cas})`, async () => {
    mgr = manager({ outsideTurnIdleMs: 60_000 });
    const s = await mgr.create({ provider: "claude", cwd: dir });
    const etats: string[] = [];
    mgr.on("session", (x) => x.id === s.id && etats.push(x.status));
    await mgr.prompt(s.id, texte);
    await until(said("j'attends…"));
    mgr.cancel(s.id);
    await until(of("turn_complete"));
    etats.length = 0;
    await pause(400);
    const tetu = texte.includes("têtu");
    assert.equal(mgr.get(s.id)!.status, tetu ? "running" : "idle");
    if (tetu) return;
    assert.ok(!etats.includes("running"), "jamais remontré au travail");
    assert.equal((mgr as any).live.get(s.id).paralleles.enTourSeul(), false);
    await mgr.prompt(s.id, "répète après");
    await until((e) => e.type === "assistant_text_delta" && (e.payload as any).text.includes("reçu : "));
  });

test("un tour que l'agent ouvre seul bien après une interruption n'est pas arrêté", async () => {
  mgr = manager({});
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await until(said("j'attends…"));
  mgr.cancel(s.id);
  await until(of("turn_complete"));
  await mgr.prompt(s.id, "pair annoncé long");
  await until(said("réveillé par sa commande"));
  await statut(s.id, "running");
  await pause(150);
  assert.equal(mgr.get(s.id)!.status, "running", "un message est reparti : l'interruption d'avant ne vaut plus");
});

test("« Forcer l'arrêt » ferme un agent qui n'obéit pas, le dit une fois, et la conversation reprend", async () => {
  mgr = manager({});
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "n'obéit pas");
  await until(said("j'attends…"));
  mgr.cancel(s.id);
  await pause(200);
  assert.equal(mgr.get(s.id)!.status, "running", "il n'a pas obéi");
  mgr.forcerArret(s.id);
  await statut(s.id, "idle");
  await pause(100);
  const erreurs = events.filter(of("error")).map((e) => (e.payload as any).message);
  assert.deepEqual(erreurs, ["L'agent ne s'arrêtait pas : HUD l'a fermé. Il reprend cette conversation à ton prochain message."]);
  await mgr.prompt(s.id, "répète la suite");
  await until((e) => e.type === "assistant_text_delta" && (e.payload as any).text.includes("la suite"));
});

test("un tour ouvert seul dont la fin ne vient jamais finit au repos, après le silence d'un tour de HUD", async () => {
  mgr = manager({ outsideTurnIdleMs: 50, turnSilenceMs: 500 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "pair annoncé sans fin");
  await until(said("réveillé par sa commande"));
  await pause(200);
  assert.equal(mgr.get(s.id)!.status, "running");
  await until(isRest);
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("le délai par défaut du chien de garde est de 3 minutes", async () => {
  const mod = (await import("../src/sessions.ts")) as Record<string, unknown>;
  assert.equal(mod.OUTSIDE_TURN_IDLE_MS, 3 * 60_000);
});

test("pendant un tour hors de HUD, le message de l'humain n'attend pas la question : elle est retirée et il part", async () => {
  mgr = manager({ questionDeferMs: 60_000, outsideTurnIdleMs: 60_000 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "pair question");
  await until(of("question_request"));
  await mgr.prompt(s.id, "plus urgent");
  await until(of("question_resolved"));
  await until((e) => e.type === "message_unqueued" && (e.payload as any).reason === "sent", 3000);
});

test("un avis de service de l'agent est un avis au fil, jamais l'aperçu de la session", async () => {
  mgr = manager({ questionDeferMs: 60, outsideTurnIdleMs: 60_000 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "avis de service");
  await until(of("turn_complete"));
  const avis = (await until(of("history"))) as any;
  assert.deepEqual(avis.payload, { role: "notice", text: "<avis-agent>Remote Control connected\nContinue ailleurs</avis-agent>" });
  assert.doesNotMatch(mgr.get(s.id)!.preview ?? "", /Remote Control/);
});
