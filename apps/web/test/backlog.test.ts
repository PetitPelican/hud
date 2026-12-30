// Le Backlog côté calcul : qui attend encore, la pastille de l'onglet, le décompte et les âges.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aMontrer, attend, decompte, dUnGeste, ilYa, memeQuestion, parUrgence, pastille, sansPosees } from "../src/lib/questions.ts";
import { reduceAll } from "../src/lib/timeline.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

let seq = 0;
const ev = (type: string, payload: unknown, timestamp = 1000): NormalizedEvent => ({ seq: ++seq, sessionId: "s", provider: "claude", type, payload, timestamp }) as NormalizedEvent;
const pose = (requestId: string, plus: object = {}, t = 1000) => ev("question_request", { requestId, questions: [{ question: "Laquelle ?", options: [{ label: "A" }] }], ...plus }, t);

test("la question porte son heure et son délai ; la mise de côté, la sienne", () => {
  const tl = reduceAll([pose("q", { deferAfterMs: 300_000 }), ev("question_deferred", { requestId: "q", afterMs: 300_000 }, 301_000)]);
  assert.deepEqual([tl.asks[0]!.askedAt, tl.asks[0]!.deferAfterMs, tl.asks[0]!.deferredAt, attend(tl.asks[0]!)], [1000, 300_000, 301_000, false]);
});

test("tour fini sans réponse : la question reste, plus personne ne l'attend", () => {
  const tl = reduceAll([pose("q", { deferAfterMs: 300_000 }), ev("turn_complete", { stopReason: "end_turn" })]);
  assert.equal(tl.asks.length, 1);
  assert.equal(attend(tl.asks[0]!), false);
  assert.equal(decompte(tl.asks[0]!, 2000), null);
});

test("la pastille : ambre si une question attend, grise si tout est de côté, rien sinon", () => {
  const a = { requestId: "a" };
  const b = { requestId: "b", deferred: 1 };
  assert.equal(pastille([a, b]), "attend");
  assert.equal(pastille([b]), "cote");
  assert.equal(pastille([]), null);
  assert.equal(pastille([a], ["a"]), null, "envoyée, elle ne compte plus");
});

test("le décompte : m:ss et la part qui reste ; rien sans heure, sans délai, ou passé l'échéance", () => {
  const a = { askedAt: 1000, deferAfterMs: 300_000 };
  assert.deepEqual(decompte(a, 49_000), { texte: "4:12", part: 84 });
  assert.equal(decompte(a, 0)!.texte, "5:00", "une horloge en retard ne dépasse pas le délai");
  assert.equal(decompte(a, 301_000), null);
  assert.equal(decompte({ askedAt: 1000 }, 2000), null);
  assert.equal(decompte({ deferAfterMs: 300_000 }, 2000), null);
});

test("l'âge dit court", () => {
  assert.deepEqual([48_000, 18 * 60_000, 3_600_000, 3 * 86_400_000].map((d) => ilYa(0, d)), ["il y a 48 s", "il y a 18 min", "il y a 1 h", "il y a 3 j"]);
});

test("l'ordre : le décompte le plus court, puis sans délai, puis mises de côté, la plus ancienne en tête", () => {
  const l = [
    { requestId: "cote1", deferred: 1 },
    { requestId: "cote2", deferred: 1 },
    { requestId: "sans" },
    { requestId: "tard", askedAt: 1000, deferAfterMs: 300_000 },
    { requestId: "vite", askedAt: 2000, deferAfterMs: 60_000 },
  ];
  assert.deepEqual(parUrgence(l).map((a) => a.requestId), ["vite", "tard", "sans", "cote1", "cote2"]);
  assert.equal(l[0]!.requestId, "cote1", "la liste d'origine ne bouge pas");
});

test("la carte ne change pas pendant qu'on remplit une réponse, sauf si on en choisit une autre", () => {
  const l = [{ requestId: "vite", askedAt: 1, deferAfterMs: 60_000 }, { requestId: "tard", askedAt: 1, deferAfterMs: 300_000 }];
  assert.equal(aMontrer(l, null, () => false)?.requestId, "vite");
  assert.equal(aMontrer(l, null, (id) => id === "tard")?.requestId, "tard");
  assert.equal(aMontrer(l, "vite", (id) => id === "tard")?.requestId, "vite");
  assert.equal(aMontrer(l, "partie", () => false)?.requestId, "vite");
  assert.equal(aMontrer([], null, () => true), undefined);
});

test("un clic n'envoie que pour une seule question à choix unique", () => {
  const q = { question: "Laquelle ?", options: [{ label: "A" }] } as Parameters<typeof dUnGeste>[0][number];
  assert.equal(dUnGeste([q]), true);
  assert.equal(dUnGeste([{ ...q, multiSelect: true }]), false);
  assert.equal(dUnGeste([q, q]), false);
});

test("une tâche retrouve la même question, jamais une autre", () => {
  const a = (question: string) => ({ questions: [{ question, options: [] }] }) as unknown as Parameters<typeof memeQuestion>[1][number];
  const l = [a("Pousser ?"), a("Tu fais le premier envoi maintenant ?")];
  assert.equal(memeQuestion("**Tu fais le premier envoi maintenant ?** 1 oui / 2 non", l), l[1]);
  assert.equal(memeQuestion("pousser", l), l[0]);
  assert.equal(memeQuestion("Pousser le site en ligne", l), undefined, "trop court pour être contenu");
  assert.equal(memeQuestion("", l), undefined);
});

test("une question déjà posée au-dessus ne se répète pas dans « À faire »", () => {
  const asks = [{ questions: [{ question: "Tu fais le premier envoi maintenant ?", options: [] }] }] as unknown as Parameters<typeof sansPosees>[1];
  const lignes = [{ t: "Tu fais le premier envoi maintenant ? 1 oui / 2 non" }, { t: "Choisir le nom du site" }];
  assert.deepEqual(sansPosees(lignes, asks), [lignes[1]]);
  assert.deepEqual(sansPosees(lignes, []), lignes);
});
