// Les questions de l'agent à l'humain : le formulaire du protocole lu en
// boutons, la réponse rendue dans la forme de chaque agent, et ce qui arrive
// quand l'agent n'attend plus (réponse tardive), quand on interrompt, quand on écarte.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { checkAnswers, deferText, fromElicitation, lateText, toContent } from "../src/ask.ts";
import { QUESTION_DEFER_MS, SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
let dir: string;
let store: Store;
let mgr: SessionManager;
let events: NormalizedEvent[];

function manager(questionDeferMs?: number, o: { attachmentsDir?: string; env?: Record<string, string> } = {}): SessionManager {
  const m = new SessionManager(store, {
    roots: [dir],
    initTimeoutMs: 10000,
    ...(questionDeferMs !== undefined ? { questionDeferMs } : {}),
    ...(o.attachmentsDir ? { attachmentsDir: o.attachmentsDir } : {}),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...o.env } } }),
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
const texts = () => events.filter(of("assistant_text_delta")).map((e: any) => e.payload.text).join("");

before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-q-"));
});
beforeEach(async () => {
  await mgr?.shutdown();
  try {
    store?.close();
  } catch {
    /* déjà fermée par l'essai */
  }
  events = [];
  store = new Store(":memory:");
  mgr = manager();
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

// ── la lecture du formulaire ────────────────────────────────────────────

const AGY = {
  mode: "form",
  message: "The agent has 2 questions.",
  requestedSchema: {
    type: "object",
    properties: {
      q1: { type: "string", title: "Quelle couleur ?", oneOf: [{ const: "1", title: "Bleu" }, { const: "2", title: "Vert" }] },
      q1_other: { type: "string", title: "Other", description: "Optional free-form answer to: Quelle couleur ?" },
      q2: { type: "array", title: "Quelles briques ?", items: { anyOf: [{ const: "1", title: "Notifications" }, { const: "2", title: "Questions" }] } },
      q2_other: { type: "string", title: "Other" },
    },
  },
};

test("le formulaire d'Antigravity se lit en questions : le titre porte la question, le champ « Other » n'en est pas une", () => {
  const f = fromElicitation(AGY, "antigravity")!;
  assert.deepEqual(f.questions, [
    { question: "Quelle couleur ?", multiSelect: false, options: [{ label: "Bleu" }, { label: "Vert" }] },
    { question: "Quelles briques ?", multiSelect: true, options: [{ label: "Notifications" }, { label: "Questions" }] },
  ]);
  // La réponse repart avec SES valeurs ("1", "2"), pas avec nos libellés.
  assert.deepEqual(toContent(f.fields, [{ selected: ["Vert"] }, { selected: ["Notifications", "Questions"], other: "et l'aperçu" }]), {
    q1: "2",
    q2: ["1", "2"],
    q2_other: "et l'aperçu",
  });
  // Une réponse libre seule : le choix reste vide, le texte va dans le champ libre.
  assert.deepEqual(toContent(f.fields, [{ selected: [], other: "Jaune" }, { selected: ["Questions"] }]), { q1_other: "Jaune", q2: ["2"] });
});

test("le formulaire de Claude se lit en questions : étiquette dans le titre, question dans la description ou le message", () => {
  const seule = fromElicitation(
    {
      mode: "form",
      message: "Quelle base veux-tu ?",
      requestedSchema: {
        type: "object",
        properties: {
          question_0: { type: "string", title: "Base", oneOf: [{ const: "SQLite", title: "SQLite", description: "un fichier" }, { const: "Postgres", title: "Postgres" }] },
          question_0_custom: { type: "string", title: "Other" },
        },
      },
    },
    "claude",
  )!;
  assert.deepEqual(seule.questions, [
    { question: "Quelle base veux-tu ?", header: "Base", multiSelect: false, options: [{ label: "SQLite", description: "un fichier" }, { label: "Postgres" }] },
  ]);
  assert.deepEqual(toContent(seule.fields, [{ selected: ["SQLite"], other: "en mémoire" }]), { question_0: "SQLite", question_0_custom: "en mémoire" });
  const deux = fromElicitation(
    {
      mode: "form",
      message: "Please answer the following questions.",
      requestedSchema: {
        type: "object",
        properties: {
          question_0: { type: "string", title: "Base", description: "Quelle base ?", oneOf: [{ const: "SQLite", title: "SQLite" }] },
          question_0_custom: { type: "string", title: "Other" },
          question_1: { type: "array", title: "Briques", description: "Quelles briques ?", items: { anyOf: [{ const: "A", title: "A" }, { const: "B", title: "B" }] } },
          question_1_custom: { type: "string", title: "Other" },
        },
      },
    },
    "claude",
  )!;
  assert.deepEqual(deux.questions.map((q) => [q.header, q.question, q.multiSelect]), [["Base", "Quelle base ?", false], ["Briques", "Quelles briques ?", true]]);
});

test("les autres champs d'un formulaire : oui/non, texte, nombre, liste simple ; un type inconnu est ignoré", () => {
  const f = fromElicitation({
    mode: "form",
    message: "Réglages",
    requestedSchema: {
      type: "object",
      properties: {
        ok: { type: "boolean", title: "On continue ?" },
        nom: { type: "string", title: "Quel nom ?" },
        n: { type: "integer", title: "Combien ?" },
        env: { type: "string", title: "Où ?", enum: ["essai", "prod"], enumNames: ["Essai", "Production"] },
        bizarre: { type: "object", title: "?" },
      },
    },
  })!;
  assert.deepEqual(f.questions.map((q) => [q.question, q.options.map((o) => o.label)]), [["On continue ?", ["Oui", "Non"]], ["Quel nom ?", []], ["Combien ?", []], ["Où ?", ["Essai", "Production"]]]);
  assert.deepEqual(toContent(f.fields, [{ selected: ["Non"] }, { selected: [], other: " Cockpit " }, { selected: [], other: "3" }, { selected: ["Production"] }]), {
    ok: false,
    nom: "Cockpit",
    n: 3,
    env: "prod",
  });
  // TÉMOIN : rien de lisible → pas de formulaire du tout.
  assert.equal(fromElicitation({ mode: "form", requestedSchema: { type: "object", properties: { x: { type: "object" } } } }), null);
  assert.equal(fromElicitation({ mode: "form" }), null);
});

test("deux options de même libellé restent deux choix distincts", () => {
  const f = fromElicitation({ requestedSchema: { properties: { q: { type: "string", title: "Lequel ?", oneOf: [{ const: "a", title: "Même" }, { const: "b", title: "Même" }] } } } })!;
  assert.deepEqual(f.questions[0]!.options.map((o) => o.label), ["Même", "Même (2)"]);
  assert.deepEqual(toContent(f.fields, [{ selected: ["Même (2)"] }]), { q: "b" });
});

test("une réponse se vérifie : option inconnue, deux choix à une question simple, question sans réponse", () => {
  const qs = fromElicitation(AGY)!.questions;
  assert.deepEqual(checkAnswers(qs, [{ selected: ["Bleu", "Bleu"] }, { selected: [], other: "  rien  " }]), [{ selected: ["Bleu"] }, { selected: [], other: "rien" }]);
  assert.throws(() => checkAnswers(qs, [{ selected: ["Rose"] }, { selected: ["Questions"] }]), /n'est pas une option de la question 1/);
  assert.throws(() => checkAnswers(qs, [{ selected: ["Bleu", "Vert"] }, { selected: ["Questions"] }]), /n'accepte qu'un choix/);
  assert.throws(() => checkAnswers(qs, [{ selected: ["Bleu"] }, { selected: [], other: "  " }]), /il manque une réponse à la question 2/);
  assert.throws(() => checkAnswers(qs, [{ selected: ["Bleu"] }]), /une réponse par question/);
  assert.match(lateText(qs, [{ selected: ["Bleu"] }, { selected: ["Questions"], other: "vite" }]), /Quelle couleur \?\n {3}→ Bleu\n2\. Quelles briques \?\n {3}→ Questions ; réponse libre : « vite »/);
});

// ── de bout en bout avec le faux agent ──────────────────────────────────

test("une question attend l'humain, et sa réponse revient à l'agent dans la forme qu'il a demandée", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question");
  const q = (await until(of("question_request"))) as any;
  assert.deepEqual(q.payload.questions, [{ question: "Quelle couleur ?", multiSelect: false, options: [{ label: "Bleu" }, { label: "Vert" }, { label: "Rouge" }] }]);
  assert.equal(q.payload.toolCallId, "t-q", "l'écran sait quel appel d'outil cacher");
  assert.equal(mgr.get(s.id)!.status, "waiting_question");
  assert.throws(() => mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Rose"] }]), /n'est pas une option/);
  assert.equal(mgr.get(s.id)!.status, "waiting_question", "une réponse fausse ne ferme rien");
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Vert"] }]);
  await until(of("turn_complete"));
  assert.match(texts(), /réponse : \{"action":"accept","content":\{"q1":"2"\}\}/);
  const r = events.find(of("question_resolved")) as any;
  assert.deepEqual(r.payload, { requestId: q.payload.requestId, outcome: "answered", answers: [{ selected: ["Vert"] }] });
  assert.equal(mgr.get(s.id)!.status, "idle");
  assert.throws(() => mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Vert"] }]), /n'attend plus de réponse/);
});

test("plusieurs questions d'un coup, choix multiple et réponse libre, à la façon de Claude", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "question claude plusieurs");
  const q = (await until(of("question_request"))) as any;
  assert.deepEqual(q.payload.questions.map((x: any) => [x.header, x.question, x.multiSelect]), [["Base", "Quelle base ?", false], ["Briques", "Quelles briques ?", true]]);
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: [], other: "DuckDB" }, { selected: ["Notifications", "Aperçu"], other: "plus tard le reste" }]);
  await until(of("turn_complete"));
  const m = /réponse : (\{.*\})/.exec(texts())!;
  assert.deepEqual(JSON.parse(m[1]!), {
    action: "accept",
    content: { question_0_custom: "DuckDB", question_1: ["Notifications", "Aperçu"], question_1_custom: "plus tard le reste" },
  });
});

test("écarter une question la décline chez l'agent", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question");
  const q = (await until(of("question_request"))) as any;
  mgr.resolveQuestion(s.id, q.payload.requestId, null);
  await until(of("turn_complete"));
  assert.match(texts(), /réponse : \{"action":"decline"\}/);
  assert.equal((events.find(of("question_resolved")) as any).payload.outcome, "dismissed");
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("interrompre le tour annule la question en attente", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question");
  const q = (await until(of("question_request"))) as any;
  mgr.cancel(s.id);
  const end = (await until(of("turn_complete"))) as any;
  assert.equal(end.payload.stopReason, "cancelled");
  assert.deepEqual((events.find(of("question_resolved")) as any).payload, { requestId: q.payload.requestId, outcome: "cancelled" });
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("l'agent n'attend plus : la question reste ouverte, et la réponse tardive lui part en message", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question abandonne");
  const q = (await until(of("question_request"))) as any;
  await until(of("turn_complete"));
  assert.equal(events.filter(of("question_resolved")).length, 0, "rien n'a fermé la question");
  assert.equal(mgr.get(s.id)!.status, "waiting_question", "la session dit encore qu'elle attend l'humain");
  // TÉMOIN : un message ordinaire passe malgré la question ouverte, et la session y revient ensuite.
  await mgr.prompt(s.id, "autre chose");
  await until((e) => e.type === "turn_complete" && e.seq > q.seq + 5);
  assert.equal(mgr.get(s.id)!.status, "waiting_question");
  const avant = events.length;
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Rouge"], other: "le plus vif" }]);
  await until((e) => e.type === "turn_complete" && events.indexOf(e) >= avant);
  const suite = events.slice(avant);
  assert.deepEqual((suite.find(of("question_resolved")) as any).payload, { requestId: q.payload.requestId, outcome: "answered", answers: [{ selected: ["Rouge"], other: "le plus vif" }], late: true });
  const envoye = (suite.find(of("user_message")) as any).payload.text;
  assert.match(envoye, /Quelle couleur \?\n {3}→ Rouge ; réponse libre : « le plus vif »/);
  assert.ok(suite.some((e: any) => e.type === "assistant_text_delta" && e.payload.text.includes("reçu : ")), "l'agent a bien reçu la réponse et repris");
  assert.equal(mgr.get(s.id)!.status, "idle");
});

// ── l'humain absent : la question se met en attente, l'agent continue ────

/** Un service dont les questions se mettent en attente après `ms` sans réponse. */
async function absent(ms: number): Promise<void> {
  await mgr.shutdown();
  mgr = manager(ms);
}

test("sans réponse dans le délai, l'agent reçoit la consigne de continuer, et la question reste ouverte pour l'humain", async () => {
  await absent(60);
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "question claude plusieurs");
  const q = (await until(of("question_request"))) as any;
  const d = (await until(of("question_deferred"))) as any;
  assert.deepEqual(d.payload, { requestId: q.payload.requestId, afterMs: 60 });
  assert.equal(q.payload.deferAfterMs, 60, "l'écran en tire son décompte");
  await until(of("turn_complete"));
  const m = /réponse : (\{.*\})/.exec(texts())!;
  const rendu = JSON.parse(m[1]!);
  assert.equal(rendu.action, "accept");
  // Chaque question reçoit la consigne dans sa case libre, aucune option n'est cochée à la place de l'humain.
  assert.deepEqual(Object.keys(rendu.content).sort(), ["question_0_custom", "question_1_custom"]);
  assert.equal(rendu.content.question_0_custom, deferText(60));
  assert.match(deferText(5 * 60_000), /5 min/);
  assert.match(deferText(5 * 60_000), /todo/);
  assert.match(deferText(5 * 60_000), /ne la repose pas/i);
  assert.equal(events.filter(of("question_resolved")).length, 0, "la question n'est pas fermée");
  assert.equal(mgr.get(s.id)!.status, "waiting_question", "la session dit qu'une question attend l'humain");
  // L'humain revient et répond : sa réponse part en message.
  const avant = events.length;
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["SQLite"] }, { selected: ["Questions"] }]);
  await until((e) => e.type === "turn_complete" && events.indexOf(e) >= avant);
  const suite = events.slice(avant);
  assert.equal((suite.find(of("question_resolved")) as any).payload.late, true);
  assert.match((suite.find(of("user_message")) as any).payload.text, /Quelle base \?\n {3}→ SQLite/);
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("la consigne va dans le champ libre d'Antigravity aussi", async () => {
  await absent(60);
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question");
  await until(of("question_deferred"));
  await until(of("turn_complete"));
  assert.match(texts(), /réponse : \{"action":"accept","content":\{"q1_other":"Pas de réponse/);
});

test("une réponse donnée dans le délai part normalement, et rien ne se met en attente ensuite", async () => {
  await absent(150);
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question");
  const q = (await until(of("question_request"))) as any;
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Vert"] }]);
  await until(of("turn_complete"));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(events.filter(of("question_deferred")).length, 0);
  assert.match(texts(), /"content":\{"q1":"2"\}/);
});

test("une question écartée ou un tour interrompu ne se met pas en attente après coup", async () => {
  await absent(150);
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question");
  await until(of("question_request"));
  mgr.cancel(s.id);
  await until(of("turn_complete"));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(events.filter(of("question_deferred")).length, 0);
});

test("TÉMOIN : délai à 0, la question attend l'humain sans limite", async () => {
  await absent(0);
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question");
  const q = (await until(of("question_request"))) as any;
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(events.filter(of("question_deferred")).length, 0);
  assert.equal(mgr.get(s.id)!.status, "waiting_question");
  assert.equal(q.payload.deferAfterMs, undefined, "délai à 0 : pas de décompte à l'écran");
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Bleu"] }]);
  await until(of("turn_complete"));
});

test("le délai par défaut est de 5 minutes", () => {
  assert.equal(QUESTION_DEFER_MS, 5 * 60_000);
});

test("une réponse tardive donnée pendant que l'agent travaille attend la fin de son tour, au lieu d'être refusée", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question abandonne");
  const q = (await until(of("question_request"))) as any;
  await until(of("turn_complete"));
  await mgr.prompt(s.id, "lent");
  await until((e) => e.type === "user_message" && (e as any).payload.text === "lent");
  assert.equal(mgr.get(s.id)!.status, "running");
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Rouge"] }]);
  const file = (await until(of("message_queued"))) as any;
  assert.match(file.payload.text, /Quelle couleur \?\n {3}→ Rouge/);
  assert.equal((events.find(of("question_resolved")) as any).payload.late, true);
});

// Demandé le 22/12 : « quand j'y réponds, ça ne bypass pas … ça passe derrière la file, ça ne va pas ».
const reponseA = (e: NormalizedEvent) => e.type === "user_message" && /Quelle couleur \?\n {3}→ Rouge/.test((e as any).payload.text);

test("une réponse tardive passe devant les messages de l'humain qui attendaient déjà", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question abandonne");
  const q = (await until(of("question_request"))) as any;
  await until(of("turn_complete"));
  await mgr.prompt(s.id, "lent");
  await until((e) => e.type === "user_message" && (e as any).payload.text === "lent");
  await mgr.prompt(s.id, "autre chose");
  await until(of("message_queued"));
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Rouge"] }]);
  const avant = events.length;
  mgr.cancel(s.id);
  const parti = await until((e) => e.type === "user_message" && events.indexOf(e) >= avant);
  assert.ok(reponseA(parti), `la réponse part la première, pas « ${(parti as any).payload.text} »`);
});

test("file en pause, agent au repos : la réponse tardive part tout de suite, et la pause reste pour le reste", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question abandonne");
  const q = (await until(of("question_request"))) as any;
  await until(of("turn_complete"));
  mgr.pauseQueue(s.id, true);
  const avant = events.length;
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Rouge"] }]);
  await until((e) => reponseA(e) && events.indexOf(e) >= avant, 3000);
  await until((e) => e.type === "turn_complete" && events.indexOf(e) >= avant);
  // TÉMOIN : un message ordinaire, lui, reste en file tant que dure la pause.
  await mgr.prompt(s.id, "autre chose");
  await until((e) => e.type === "message_queued" && events.indexOf(e) >= avant);
  assert.equal(events.slice(avant).filter((e) => e.type === "user_message" && (e as any).payload.text === "autre chose").length, 0);
});

test("file en pause pendant un tour : la réponse tardive part à la fin du tour, les autres messages attendent la reprise", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question abandonne");
  const q = (await until(of("question_request"))) as any;
  await until(of("turn_complete"));
  await mgr.prompt(s.id, "lent");
  await until((e) => e.type === "user_message" && (e as any).payload.text === "lent");
  await mgr.prompt(s.id, "autre chose");
  mgr.pauseQueue(s.id, true);
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Rouge"] }]);
  const avant = events.length;
  mgr.cancel(s.id);
  await until((e) => reponseA(e) && events.indexOf(e) >= avant, 3000);
  await until((e) => e.type === "turn_complete" && events.indexOf(e) >= avant);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(events.slice(avant).filter((e) => e.type === "user_message" && (e as any).payload.text === "autre chose").length, 0, "la pause tient pour le reste");
});

test("une question restée ouverte survit au redémarrage du service et se répond encore", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question abandonne");
  const q = (await until(of("question_request"))) as any;
  await until(of("turn_complete"));
  await mgr.shutdown();
  mgr = manager(); // même base : le service repart
  assert.equal(mgr.get(s.id)!.status, "waiting_question");
  // Écartée tard : elle se ferme sans relancer l'agent.
  const avant = events.length;
  mgr.resolveQuestion(s.id, q.payload.requestId, null);
  assert.deepEqual((events[avant] as any).payload, { requestId: q.payload.requestId, outcome: "dismissed", late: true });
  assert.equal(events.slice(avant).filter(of("user_message")).length, 0);
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("un formulaire illisible est décliné tout de suite, sans carte", async () => {
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "question illisible");
  await until(of("turn_complete"));
  assert.equal(events.filter(of("question_request")).length, 0);
  assert.match(texts(), /réponse : \{"action":"decline"\}/);
});

test("une description collée au libellé par un tiret long en est séparée, et la valeur rendue reste celle de l'agent", () => {
  const f = fromElicitation({
    requestedSchema: {
      properties: {
        q1: {
          type: "string",
          title: "Quelle techno ?",
          oneOf: [
            { const: "1", title: "React — Application interactive." },
            { const: "2", title: "Astro", description: "déjà décrite — on n'y touche pas" },
            { const: "3", title: "Sans tiret long - juste un trait" },
          ],
        },
      },
    },
  })!;
  assert.deepEqual(f.questions[0]!.options, [
    { label: "React", description: "Application interactive." },
    { label: "Astro", description: "déjà décrite — on n'y touche pas" },
    { label: "Sans tiret long - juste un trait" },
  ]);
  assert.deepEqual(toContent(f.fields, [{ selected: ["React"] }]), { q1: "1" });
});

// ── des images avec la réponse ──────────────────────────────────────────

const png = (n: number) => ({ mimeType: "image/png", data: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`image-${n}`)]).toString("base64"), name: `n${n}.png` });
const gardeesDe = (id: string) => (existsSync(join(dir, "pieces", id)) ? readdirSync(join(dir, "pieces", id)).length : 0);

async function posee(texte: string, o: { env?: Record<string, string>; delai?: number } = {}) {
  await mgr.shutdown();
  mgr = manager(o.delai, { attachmentsDir: join(dir, "pieces"), ...(o.env ? { env: o.env } : {}) });
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, texte);
  const q = (await until(of("question_request"))) as any;
  return { s, q: q.payload };
}

test("image jointe à une réponse attendue : l'agent reçoit la réponse et l'image dans le même message", async () => {
  const { s, q } = await posee("question");
  assert.equal(q.images, true);
  mgr.resolveQuestion(s.id, q.requestId, [{ selected: ["Vert"], images: [png(1)] }]);
  await until(() => texts().includes("image(s) reçue(s)"));
  assert.match(texts(), /1 image\(s\) reçue\(s\) : image\/png 15 o — avec : Ma réponse[\s\S]*→ Vert ; image jointe/);
  const resolues = events.filter(of("question_resolved")) as any[];
  assert.deepEqual(resolues.map((e) => e.payload.outcome), ["answered"]);
  assert.equal(resolues[0].payload.answers[0].attachments.length, 1);
  assert.equal(resolues[0].payload.answers[0].images, undefined, "le contenu ne va pas au journal");
  const parti = events.filter((e: any) => e.type === "user_message").at(-1) as any;
  assert.deepEqual(parti.payload.attachments, resolues[0].payload.answers[0].attachments);
});

test("la réponse se reconnaît jusqu'au bout, le tour qu'elle coupe n'est pas un arrêt ; partie, elle ne repart pas", async () => {
  const { s, q } = await posee("question");
  mgr.resolveQuestion(s.id, q.requestId, [{ selected: ["Vert"], images: [png(1)] }]);
  await until(() => texts().includes("image(s) reçue(s)"));
  const par = (t: string) => events.filter(of(t)).map((e: any) => e.payload);
  assert.equal(par("message_queued").at(-1).repond, q.requestId);
  assert.equal(par("user_message").at(-1).repond, q.requestId);
  assert.deepEqual([par("turn_complete")[0].stopReason, par("turn_complete")[0].reponse], ["cancelled", true]);
  assert.throws(() => mgr.renvoyerReponse(s.id, q.requestId), /déjà partie/);
  assert.throws(() => mgr.renvoyerReponse(s.id, "inconnue"), /n'est plus là/);
  await until(() => par("turn_complete").length === 2);
  assert.equal(par("turn_complete")[1].reponse, undefined);
});

test("retirée avant de partir, la réponse se renvoie avec ses images, une seule fois", async () => {
  const { s, q } = await posee("question", { delai: 60 });
  await until(of("question_deferred"));
  await until(of("turn_complete"));
  await mgr.prompt(s.id, "lent");
  mgr.resolveQuestion(s.id, q.requestId, [{ selected: ["Vert"], images: [png(1)] }]);
  const file = (await until(of("message_queued"))) as any;
  assert.throws(() => mgr.renvoyerReponse(s.id, q.requestId), /attend déjà/);
  mgr.unqueue(s.id, file.payload.queueId);
  assert.equal(gardeesDe(s.id), 1, "l'image appartient à la réponse, elle reste");
  mgr.renvoyerReponse(s.id, q.requestId);
  assert.throws(() => mgr.renvoyerReponse(s.id, q.requestId), /attend déjà/);
  mgr.cancel(s.id);
  await until(() => texts().includes("1 image(s) reçue(s)"));
  assert.equal(events.filter((e: any) => e.type === "user_message" && e.payload.repond === q.requestId).length, 1);
});

test("plusieurs questions : chaque image reste à la sienne, et une image seule est une réponse", async () => {
  const { s, q } = await posee("question plusieurs");
  mgr.resolveQuestion(s.id, q.requestId, [{ selected: [], images: [png(1)] }, { selected: ["Questions"], images: [png(2), png(3)] }]);
  await until(() => texts().includes("image(s) reçue(s)"));
  assert.match(texts(), /3 image\(s\)[\s\S]*→ image jointe n° 1[\s\S]*→ Questions ; images jointes n° 2, 3/);
  const a = (events.find(of("question_resolved")) as any).payload.answers;
  assert.deepEqual(a.map((x: any) => x.attachments.map((p: any) => p.name)), [["n1.png"], ["n2.png", "n3.png"]]);
});

test("image refusée ou en trop : la question reste ouverte, rien n'est gardé", async () => {
  const { s, q } = await posee("question");
  assert.throws(() => mgr.resolveQuestion(s.id, q.requestId, [{ selected: ["Vert"], images: [png(1), { mimeType: "image/png", data: Buffer.from("du texte").toString("base64") }] }]), /pas une image reconnue/);
  assert.throws(() => mgr.resolveQuestion(s.id, q.requestId, [{ selected: ["Vert"], images: [1, 2, 3, 4, 5, 6, 7].map(png) }]), /6 images au plus/);
  assert.equal(gardeesDe(s.id), 0);
  assert.equal(events.filter(of("question_resolved")).length, 0);
  mgr.resolveQuestion(s.id, q.requestId, [{ selected: ["Vert"] }]);
  await until(of("turn_complete"));
});

test("un agent qui ne lit pas les images le dit dès la question et refuse la réponse qui en porte", async () => {
  const { s, q } = await posee("question", { env: { FAKE_NO_IMAGE: "1" } });
  assert.equal(q.images, false);
  assert.throws(() => mgr.resolveQuestion(s.id, q.requestId, [{ selected: ["Vert"], images: [png(1)] }]), /ne lit pas les images/);
  assert.equal(events.filter(of("question_resolved")).length, 0);
});

test("question mise de côté : la réponse tardive part avec ses images", async () => {
  const { s, q } = await posee("question", { delai: 60 });
  await until(of("question_deferred"));
  await until(of("turn_complete"));
  mgr.resolveQuestion(s.id, q.requestId, [{ selected: ["Vert"], images: [png(1)] }]);
  await until(() => texts().includes("image(s) reçue(s)"));
  assert.equal((events.find(of("question_resolved")) as any).payload.late, true);
});
