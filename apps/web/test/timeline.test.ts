// Le fil affiché, déduit des événements : regroupement des outils, réflexion
// refermée, demandes d'autorisation, et un événement rejoué deux fois ignoré.
import assert from "node:assert/strict";
import { test } from "node:test";
import { baseName, emptyTimeline, reduce, reduceAll, summarize, thinkingSeconds, toolLabel, type Item } from "../src/lib/timeline.ts";
import { decoupeErreur } from "../src/lib/fil.ts";
import { commencee, delaiLu, enAttente, obstacleImages, toAnswers, toggle } from "../src/lib/questions.ts";
import { ClientMessage, Payloads } from "../../../packages/protocol/src/index.ts";
import type { EventType, NormalizedEvent } from "../../../packages/protocol/src/index.ts";

let seq = 0;
const ev = (type: EventType, payload: unknown, timestamp = 1000 + seq * 100): NormalizedEvent => ({
  seq: ++seq,
  sessionId: "s",
  provider: "claude",
  timestamp,
  type,
  payload,
});
const tool = (id: string, kind: string, status = "completed", title = id) =>
  ev("tool_use_start", { toolCallId: id, title, kind, status, paths: [] });
const fresh = () => {
  seq = 0;
};

test("les outils consécutifs ne font qu'une ligne ; un texte entre deux en ouvre une autre", () => {
  fresh();
  const tl = reduceAll([
    ev("user_message", { text: "fais" }),
    tool("a", "read"),
    tool("b", "read"),
    tool("c", "edit"),
    ev("assistant_text_delta", { text: "Voilà " }),
    ev("assistant_text_delta", { text: "le point." }),
    tool("d", "execute", "in_progress"),
  ]);
  assert.deepEqual(tl.items.map((i) => i.kind), ["user", "tools", "assistant", "tools"]);
  const g1 = tl.items[1] as Extract<Item, { kind: "tools" }>;
  assert.equal(g1.tools.length, 3);
  assert.equal(summarize(g1.tools).text, "2 fichiers lus · 1 fichier modifié");
  assert.equal((tl.items[2] as any).text, "Voilà le point.");
  const g2 = tl.items[3] as Extract<Item, { kind: "tools" }>;
  assert.deepEqual(summarize(g2.tools), { text: "1 commande exécutée (en cours…)", running: true, failed: 0 });
  assert.equal(tl.running, true);
});

test("la mise à jour d'un outil le retrouve dans son groupe, même ancien", () => {
  fresh();
  const tl = reduceAll([
    tool("a", "execute", "pending", "npm test"),
    ev("assistant_text_delta", { text: "…" }),
    tool("b", "read"),
    ev("tool_use_update", { toolCallId: "a", status: "failed", output: "1 échec" }),
    ev("tool_use_update", { toolCallId: "b", diff: { path: "x", oldText: "1", newText: "2" } }),
    ev("tool_use_update", { toolCallId: "inconnu", status: "completed" }),
  ]);
  const a = (tl.items[0] as any).tools[0];
  assert.deepEqual([a.status, a.output, a.title], ["failed", "1 échec", "npm test"]);
  assert.deepEqual((tl.items[2] as any).tools[0].diff, { path: "x", oldText: "1", newText: "2" });
  assert.equal(summarize((tl.items[0] as any).tools).text, "1 commande exécutée · 1 échec");
});

test("la réflexion s'additionne, se referme quand la réponse commence, et dit sa durée", () => {
  fresh();
  const tl = reduceAll([
    ev("thinking_delta", { text: "je " }, 1000),
    ev("thinking_delta", { text: "pense" }, 3000),
    ev("assistant_text_delta", { text: "Réponse" }, 5200),
  ]);
  const th = tl.items[0] as Extract<Item, { kind: "thinking" }>;
  assert.deepEqual([th.text, th.endedAt], ["je pense", 5200]);
  assert.equal(thinkingSeconds(th, 99999), 4);
  // TÉMOIN : tant que rien ne suit, elle reste ouverte et sa durée court.
  fresh();
  const open = reduceAll([ev("thinking_delta", { text: "…" }, 1000)]).items[0] as Extract<Item, { kind: "thinking" }>;
  assert.equal(open.endedAt, null);
  assert.equal(thinkingSeconds(open, 8000), 7);
});

test("une demande d'autorisation attend, puis disparaît une fois répondue", () => {
  fresh();
  const user = ev("user_message", { text: "x" });
  const ask = ev("permission_request", { requestId: "r1", title: "echo", detail: "echo bonjour", options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }] });
  let tl = reduceAll([user, ask]);
  assert.deepEqual(tl.pending.map((p) => [p.requestId, p.detail]), [["r1", "echo bonjour"]]);
  tl = reduce(tl, ev("permission_resolved", { requestId: "r1", optionId: "allow", outcome: "selected" }));
  assert.equal(tl.pending.length, 0);
  assert.equal(tl.running, true);
});

test("le motif d'une garde suit la demande jusqu'à la carte ; une demande ordinaire n'en porte pas", () => {
  fresh();
  const options = [{ optionId: "allow", name: "Allow", kind: "allow_once" }];
  const tl = reduceAll([
    ev("user_message", { text: "x" }),
    ev("permission_request", { requestId: "g", title: "git push", guard: "GARDE : envoi vers la branche principale", options }),
    ev("permission_request", { requestId: "o", title: "echo", options }),
  ]);
  assert.deepEqual(tl.pending.map((p) => [p.requestId, p.guard]), [["g", "GARDE : envoi vers la branche principale"], ["o", undefined]]);
});

test("la fin du tour et une erreur arrêtent le tour et vident les demandes", () => {
  fresh();
  const fin = reduceAll([
    ev("user_message", { text: "x" }),
    ev("permission_request", { requestId: "r", title: "t", options: [] }),
    ev("turn_complete", { stopReason: "cancelled", durationMs: 1200 }),
  ]);
  assert.deepEqual([fin.running, fin.pending.length, fin.items.at(-1)!.kind], [false, 0, "turn_end"]);
  fresh();
  const err = reduceAll([ev("user_message", { text: "x" }), ev("error", { message: "panne" })]);
  assert.deepEqual([err.running, (err.items.at(-1) as any).message], [false, "panne"]);
});

test("un événement déjà vu est ignoré : rejouer ne double rien", () => {
  fresh();
  const events = [ev("user_message", { text: "x" }), ev("assistant_text_delta", { text: "abc" })];
  const tl = reduceAll(events);
  const again = reduceAll(events, tl);
  assert.equal(again, tl, "le même fil, pas une copie");
  assert.equal((again.items[1] as any).text, "abc");
  assert.equal(tl.lastSeq, 2);
});

test("le fil d'avant n'est jamais modifié", () => {
  fresh();
  const a = reduce(emptyTimeline(), ev("assistant_text_delta", { text: "un" }));
  const b = reduce(a, ev("assistant_text_delta", { text: " deux" }));
  assert.equal((a.items[0] as any).text, "un");
  assert.equal((b.items[0] as any).text, "un deux");
});

test("le résumé suit un ordre fixe et accorde les pluriels", () => {
  const t = (kind: string, status = "completed") => ({ id: kind + Math.random(), title: "", kind, status, paths: [] }) as any;
  assert.equal(
    summarize([t("execute"), t("read"), t("edit"), t("read"), t("read"), t("read"), t("read"), t("edit")]).text,
    "5 fichiers lus · 2 fichiers modifiés · 1 commande exécutée",
  );
  assert.equal(summarize([t("search"), t("other"), t("other")]).text, "1 recherche · 2 actions");
});

test("la ligne d'un outil dit le geste et le fichier, quel que soit le titre du fournisseur", () => {
  assert.equal(baseName("C:\\Users\\x\\Projet\\note.txt"), "note.txt");
  assert.equal(baseName("/C:/Users/x/Projet/src/a.ts"), "a.ts");
  assert.equal(toolLabel("read", "File /C:/Users/x/Projet/note.txt", ["C:\\Users\\x\\Projet\\note.txt"]), "Lire note.txt");
  assert.equal(toolLabel("edit", "Edit src/a.ts", ["/home/x/src/a.ts"]), "Modifier a.ts");
  // Une commande, une recherche, ou un fichier sans chemin connu : le titre du fournisseur reste.
  assert.equal(toolLabel("execute", "npm test", ["/home/x"]), "npm test");
  assert.equal(toolLabel("read", "Lecture en cours", []), "Lecture en cours");
  assert.equal(toolLabel(undefined, "Autre", ["/a/b"]), "Autre");
});

// ── les questions de l'agent ────────────────────────────────────────────

const Q = [{ question: "Quelle couleur ?", multiSelect: false, options: [{ label: "Bleu" }, { label: "Vert" }] }];

test("une question attend dans le fil et sur la carte ; répondue, elle garde ce qui a été répondu", () => {
  fresh();
  let tl = reduceAll([ev("user_message", { text: "go" }), ev("question_request", { requestId: "q1", questions: Q })]);
  assert.deepEqual(tl.asks.map((a) => a.requestId), ["q1"]);
  const it = tl.items[tl.items.length - 1] as Extract<Item, { kind: "question" }>;
  assert.equal(it.kind, "question");
  assert.equal(it.resolved, undefined);
  tl = reduce(tl, ev("question_resolved", { requestId: "q1", outcome: "answered", answers: [{ selected: ["Vert"] }] }));
  assert.equal(tl.asks.length, 0);
  assert.deepEqual((tl.items[tl.items.length - 1] as any).resolved, { outcome: "answered", answers: [{ selected: ["Vert"] }] });
});

const REP = "Ma réponse à la question que tu m'avais posée. Quelle couleur ? → Vert ; image jointe.";
const imagee = { selected: ["Vert"], attachments: [{ id: "i1", mimeType: "image/png" }] };
const vues = (tl: ReturnType<typeof reduceAll>) => tl.items.filter((i) => !(i.kind === "question" && i.ailleurs) && !(i.kind === "turn_end" && i.stopReason === "reponse")).map((i) => i.kind);
const ligne = (tl: ReturnType<typeof reduceAll>) => tl.items.findLast((i) => i.kind === "question") as Extract<Item, { kind: "question" }>;

test("une réponse avec image ne laisse qu'une trace : ni bulle, ni « Interrompu », ni message en attente", () => {
  fresh();
  let tl = reduceAll([ev("user_message", { text: "go" }), ev("question_request", { requestId: "q1", questions: Q }), ev("question_resolved", { requestId: "q1", outcome: "answered", answers: [imagee] }), ev("message_queued", { queueId: "f1", text: REP, answer: true, repond: "q1" }), ev("queue_updated", { queued: [{ queueId: "f1", text: REP, repond: "q1" }], paused: false })]);
  assert.equal(tl.queued.length, 0);
  assert.deepEqual(ligne(tl).envoi, { texte: REP, etat: "attente", queueId: "f1" });
  tl = reduceAll([ev("turn_complete", { stopReason: "cancelled", reponse: true, durationMs: 5 }), ev("message_unqueued", { queueId: "f1", reason: "sent" }), ev("user_message", { text: REP, repond: "q1" }), ev("assistant_text_delta", { text: "Vu." })], tl);
  assert.deepEqual(vues(tl), ["user", "question", "assistant"]);
  assert.deepEqual(ligne(tl).envoi, { texte: REP, etat: "parti" });
  assert.equal(tl.running, true);
  // Un vrai arrêt, lui, se dit toujours.
  tl = reduce(tl, ev("turn_complete", { stopReason: "cancelled", durationMs: 5 }));
  assert.equal((tl.items.at(-1) as any).stopReason, "cancelled");
});

test("une réponse qui n'est pas partie se dit sur sa ligne : retirée, perdue, ou coupée avant le départ", () => {
  const debut = () => (fresh(), [ev("question_request", { requestId: "q1", questions: Q }), ev("question_resolved", { requestId: "q1", outcome: "answered", answers: [imagee] })]);
  for (const reason of ["cancelled", "lost"]) {
    const tl = reduceAll([...debut(), ev("message_queued", { queueId: "f1", text: REP, repond: "q1" }), ev("message_unqueued", { queueId: "f1", reason })]);
    assert.equal(ligne(tl).envoi!.etat, "perdu");
    assert.deepEqual(vues(tl), ["question"], "sans bulle barrée à côté");
  }
  let tl = reduceAll([...debut(), ev("user_message", { text: REP, repond: "q1" }), ev("turn_complete", { stopReason: "cancelled_unsent", durationMs: 1 })]);
  assert.equal(ligne(tl).envoi!.etat, "perdu");
  tl = reduceAll([ev("user_message", { text: REP, repond: "q1" }), ev("turn_complete", { stopReason: "end_turn", durationMs: 1 })], tl);
  assert.equal(ligne(tl).envoi!.etat, "parti", "renvoyée");
});

test("une réponse tardive se lit là où elle est partie, une seule fois", () => {
  fresh();
  const tl = reduceAll([
    ev("question_request", { requestId: "q1", questions: Q }),
    ev("assistant_text_delta", { text: "Je continue." }),
    ev("question_resolved", { requestId: "q1", outcome: "answered", late: true, answers: [{ selected: ["Vert"] }] }),
    ev("user_message", { text: REP, repond: "q1" }),
    ev("assistant_text_delta", { text: "Vert, donc." }),
  ]);
  assert.deepEqual(vues(tl), ["assistant", "question", "assistant"]);
  assert.equal(new Set(tl.items.map((i) => i.key)).size, tl.items.length);
});

test("une question mise de côté reste à répondre, marquée comme telle sur la carte et dans le fil", () => {
  fresh();
  let tl = reduceAll([
    ev("user_message", { text: "go" }),
    ev("question_request", { requestId: "q1", questions: Q }),
    ev("question_request", { requestId: "q2", questions: Q }),
    ev("question_deferred", { requestId: "q1", afterMs: 300000 }),
  ]);
  assert.deepEqual(tl.asks.map((a) => [a.requestId, a.deferred]), [["q1", 300000], ["q2", undefined]]);
  const it = tl.items.find((i) => i.kind === "question" && i.requestId === "q1") as any;
  assert.equal(it.deferred, 300000);
  assert.equal(it.resolved, undefined);
  assert.deepEqual(enAttente(tl.asks), [
    { requestId: "q1", titre: "Quelle couleur ?", autres: 0, misDeCote: true },
    { requestId: "q2", titre: "Quelle couleur ?", autres: 0, misDeCote: false },
  ]);
  tl = reduce(tl, ev("question_resolved", { requestId: "q1", outcome: "answered", answers: [{ selected: ["Vert"] }], late: true }));
  assert.deepEqual(tl.asks.map((a) => a.requestId), ["q2"]);
  assert.deepEqual(enAttente(tl.asks).map((r) => r.requestId), ["q2"], "répondue, elle sort de la liste");
});

test("le délai se dit court", () => {
  assert.equal(delaiLu(300000), "5 min");
  assert.equal(delaiLu(45000), "45 s");
  assert.equal(delaiLu(60), "1 s");
});

test("une question survit à la fin du tour et à une erreur : elle reste à répondre ; une autorisation, non", () => {
  fresh();
  const tl = reduceAll([
    ev("user_message", { text: "go" }),
    ev("question_request", { requestId: "q1", questions: Q }),
    ev("permission_request", { requestId: "p1", title: "x", options: [] }),
    ev("turn_complete", { stopReason: "end_turn", durationMs: 1 }),
    ev("error", { message: "panne" }),
  ]);
  assert.deepEqual(tl.asks.map((a) => a.requestId), ["q1"]);
  assert.equal(tl.pending.length, 0);
  assert.equal(tl.running, false);
});

test("l'appel d'outil par lequel l'agent pose sa question ne se montre pas en plus de la carte", () => {
  fresh();
  const tl = reduceAll([
    ev("user_message", { text: "go" }),
    tool("lire", "read"),
    tool("t-q", "other", "pending", "ask_question"),
    ev("question_request", { requestId: "q1", questions: Q, toolCallId: "t-q" }),
    ev("tool_use_update", { toolCallId: "t-q", status: "completed" }),
    tool("t-q", "other", "completed", "ask_question"), // un agent qui le redit : toujours caché
  ]);
  const groupes = tl.items.filter((i) => i.kind === "tools") as Extract<Item, { kind: "tools" }>[];
  assert.deepEqual(groupes.map((g) => g.tools.map((t) => t.id)), [["lire"]]);
  // TÉMOIN : seul, l'appel de la question ne laisse pas un groupe vide derrière lui.
  fresh();
  const seul = reduceAll([tool("t-q", "other", "pending"), ev("question_request", { requestId: "q1", questions: Q, toolCallId: "t-q" })]);
  assert.deepEqual(seul.items.map((i) => i.kind), ["question"]);
});

test("la carte : un choix unique remplace le précédent, un choix multiple s'ajoute, recocher décoche", () => {
  const simple = Q[0]!;
  const multi = { ...simple, multiSelect: true };
  let d = { selected: [] as string[], other: "" };
  d = toggle(simple, d, "Bleu");
  d = toggle(simple, d, "Vert");
  assert.deepEqual(d.selected, ["Vert"]);
  assert.deepEqual(toggle(simple, d, "Vert").selected, []);
  let m = { selected: [] as string[], other: "" };
  m = toggle(multi, m, "Bleu");
  m = toggle(multi, m, "Vert");
  assert.deepEqual(m.selected, ["Bleu", "Vert"]);
  assert.deepEqual(toggle(multi, m, "Bleu").selected, ["Vert"]);
});

test("la carte n'envoie que si chaque question a une réponse, cochée ou écrite", () => {
  const deux = [Q[0]!, { ...Q[0]!, question: "Et après ?" }];
  assert.equal(toAnswers(deux, [{ selected: ["Bleu"], other: "" }, { selected: [], other: "   " }]), null);
  assert.deepEqual(toAnswers(deux, [{ selected: ["Bleu"], other: "" }, { selected: [], other: "  rien  " }]), [{ selected: ["Bleu"] }, { selected: [], other: "rien" }]);
  assert.deepEqual(toAnswers(Q, [{ selected: ["Vert"], other: "foncé" }]), [{ selected: ["Vert"], other: "foncé" }]);
});

// Les éléments discrets qui se suivent ne font qu'une ligne repliée, comme dans l'app Claude.
import { bundle, bundleLabel } from "../src/lib/timeline.ts";

test("avis, message reçu, réflexion finie et outils qui se suivent : une seule ligne", () => {
  const items: Item[] = [
    { kind: "user", key: "u", text: "fais" },
    { kind: "notice", key: "n", tag: "side-sessions-event", text: "x" },
    { kind: "user", key: "f", text: "rapport", from: { id: "q", title: "QA", kind: "message" } },
    { kind: "thinking", key: "t", text: "…", startedAt: 0, endedAt: 4000 },
    { kind: "tools", key: "o", tools: [{ id: "1", title: "ls", kind: "execute", status: "completed", paths: [] }] },
    { kind: "assistant", key: "a", text: "Voilà." },
    { kind: "tools", key: "o2", tools: [{ id: "2", title: "x", kind: "read", status: "completed", paths: [] }] },
  ];
  const shown = bundle(items);
  assert.deepEqual(shown.map((s) => s.kind), ["user", "bundle", "assistant", "tools"]);
  const b = shown[1] as Extract<ReturnType<typeof bundle>[number], { kind: "bundle" }>;
  assert.equal(b.items.length, 4);
  assert.equal(b.key, "b:n");
  assert.equal(bundleLabel(b.items).text, "1 avis · 1 message reçu · réflexion 4 s · 1 commande exécutée");
});

test("une réflexion en cours reste à part, un élément discret seul garde sa ligne", () => {
  const items: Item[] = [
    { kind: "tools", key: "o", tools: [{ id: "1", title: "ls", kind: "execute", status: "in_progress", paths: [] }] },
    { kind: "thinking", key: "t", text: "…", startedAt: 0, endedAt: null },
  ];
  assert.deepEqual(bundle(items).map((s) => s.kind), ["tools", "thinking"]);
  assert.equal(bundle([]).length, 0);
  const two: Item[] = [items[0]!, { kind: "notice", key: "n", tag: "x", text: "y" }];
  const l = bundleLabel((bundle(two)[0] as { items: Item[] }).items);
  assert.equal(l.running, true);
  assert.equal(l.text, "1 commande exécutée (en cours…) · 1 avis");
});

// La carte de question : une pastille lettre par option, et la touche qui la choisit.
import { optionKey, optionLetter } from "../src/lib/questions.ts";

test("les options portent A, B, C… et se choisissent par leur lettre ou leur rang", () => {
  assert.deepEqual([0, 1, 25, 26].map(optionLetter), ["A", "B", "Z", ""]);
  assert.equal(optionKey("b", 3), 1);
  assert.equal(optionKey("B", 3), 1);
  assert.equal(optionKey("2", 3), 1);
  assert.equal(optionKey("d", 3), -1, "pas de quatrième option");
  assert.equal(optionKey("Enter", 3), -1);
  assert.equal(optionKey("0", 3), -1);
});

// Les sous-agents : une ligne au lancement, leurs gestes à part, effacés de la barre au message suivant de l'humain.
import { memeSaufTexte, results } from "../src/lib/timeline.ts";

const agent = (id: string, state: string, plus: object = {}) => ev("subagent", { id, title: "Relire " + id, state, startedAt: 1, ...plus });
const pas = (id: string, toolCallId: string, status: string, plus: object = {}) => ev("subagent_step", { id, n: 1, toolCallId, title: "Read", kind: "read", status, paths: ["C:/a/lu.md"], ...plus });

test("un sous-agent : sa ligne au lancement une seule fois, ses gestes chez lui, jamais dans le fil", () => {
  fresh();
  const tl = reduceAll([ev("user_message", { text: "va" }), agent("a", "running"), pas("a", "1", "in_progress"), pas("a", "1", "completed"), pas("a", "2", "in_progress"), agent("a", "done", { endedAt: 9, result: "fait" })]);
  assert.deepEqual(tl.items.map((i) => i.kind), ["user", "subagent"]);
  assert.equal(tl.agents.length, 1);
  assert.deepEqual(tl.agents[0]!.gestes.map((g) => [g.id, g.status]), [["1", "completed"], ["2", "in_progress"]]);
  assert.equal(tl.agents[0]!.result, "fait");
  // Le geste d'un sous-agent dont on n'a pas lu le lancement ne fait rien tomber.
  assert.equal(reduceAll([pas("inconnu", "1", "completed")], tl).agents, tl.agents);
});

test("finis, ils s'effacent de la barre au message de l'humain, pas à celui d'un agent ; le fil y mène encore", () => {
  fresh();
  const cmd = (id: string, state: string) => ev("background_command", { id, toolCallId: "t" + id, title: "Essais", command: "npm test", state, suivie: true, startedAt: 1 });
  const base = reduceAll([ev("user_message", { text: "va" }), agent("a", "running"), agent("b", "running"), pas("a", "1", "completed"), cmd("c", "running"), cmd("c", "done"), agent("a", "done", { endedAt: 9 })]);
  const pair = reduceAll([ev("user_message", { text: "info", from: { id: "q", title: "QA", kind: "message" } })], base);
  assert.equal(pair.agents, base.agents);
  const apres = reduceAll([ev("user_message", { text: "suite" })], pair);
  assert.deepEqual(apres.agents.map((x) => [x.id, x.efface ?? false, x.gestes.length]), [["a", true, 1], ["b", false, 0]]);
  assert.equal(apres.commandes[0]!.efface, true);
  // Son résultat redit plus tard ne le fait pas revenir ; relancé, si, avec une nouvelle ligne et des gestes neufs.
  assert.equal(reduceAll([agent("a", "done", { endedAt: 9, result: "x" })], apres).agents[0]!.efface, true);
  const relance = reduceAll([agent("a", "running", { startedAt: 50 })], apres);
  assert.deepEqual(relance.agents.map((x) => [x.id, x.efface ?? false, x.gestes.length]), [["b", false, 0], ["a", false, 0]]);
  assert.equal(relance.items.filter((i) => i.kind === "subagent").length, 3);
});

test("des sous-agents lancés à la suite tiennent en une liste ; une parole la coupe", () => {
  fresh();
  const tl = reduceAll([agent("a", "running"), agent("b", "running"), ev("assistant_text_delta", { text: "puis" }), agent("c", "running")]);
  assert.deepEqual(bundle(tl.items).map((x) => (x.kind === "lancements" ? x.items.map((i) => i.id).join() : x.kind)), ["a,b", "assistant", "c"]);
});

test("un geste de sous-agent redessine la barre ; ce qu'il écrit compte dans les fichiers de la session", () => {
  fresh();
  const base = reduceAll([agent("a", "running")]);
  const tl = reduceAll([pas("a", "1", "completed", { kind: "edit", paths: ["C:/a/page.html"] }), pas("a", "2", "failed", { kind: "edit", paths: ["C:/a/rate.html"] })], base);
  assert.equal(memeSaufTexte(base, tl), false);
  assert.deepEqual(results(tl).map((r) => r.name), ["page.html"]);
});

test("une autorisation dit quel sous-agent la demande", () => {
  fresh();
  const tl = reduceAll([ev("permission_request", { requestId: "p", title: "rm", options: [], subagent: "Relire a" }), ev("permission_request", { requestId: "q", title: "ls", options: [] })]);
  assert.deepEqual(tl.pending.map((p) => p.subagent), ["Relire a", undefined]);
});

test("le rapport d'une session lancée garde sa carte : il coupe la ligne repliée", () => {
  const items: Item[] = [
    { kind: "notice", key: "n", tag: "x", text: "y" },
    { kind: "user", key: "r", text: "fait", from: { id: "q", title: "QA", kind: "report" } },
    { kind: "tools", key: "o", tools: [{ id: "1", title: "ls", kind: "execute", status: "completed", paths: [] }] },
  ];
  assert.deepEqual(bundle(items).map((s) => s.kind), ["notice", "user", "tools"]);
});

test("reduceAll réduit 15 000 événements en une passe O(N) sans muter l'état d'avant", () => {
  fresh();
  const base = reduceAll([ev("user_message", { text: "début" }), ev("assistant_text_delta", { text: "a" })]);
  const avant = JSON.stringify(base);
  const big: NormalizedEvent[] = [];
  for (let i = 0; i < 5000; i++) {
    big.push(ev("assistant_text_delta", { text: "x" }));
    big.push(tool(`t-${i}`, "read", "in_progress"));
    big.push(ev("tool_use_update", { toolCallId: `t-${i}`, status: "completed" }));
  }
  const t0 = performance.now();
  const next = reduceAll(big, base);
  const ms = performance.now() - t0;
  assert.equal(JSON.stringify(base), avant, "le fil d'avant ne doit jamais être muté");
  assert.equal(next.lastSeq, 2 + 15000);
  assert.ok(ms < 1000, `réduction trop lente : ${ms.toFixed(1)} ms`);
  // Un doublon de seq à l'intérieur d'un même lot est ignoré.
  const dup = reduceAll([
    { seq: 1, sessionId: "s", provider: "claude", timestamp: 1, type: "assistant_text_delta", payload: { text: "A" } },
    { seq: 1, sessionId: "s", provider: "claude", timestamp: 2, type: "assistant_text_delta", payload: { text: "B" } },
    { seq: 2, sessionId: "s", provider: "claude", timestamp: 3, type: "assistant_text_delta", payload: { text: "C" } },
  ]);
  assert.deepEqual(dup.items, [{ kind: "assistant", key: "e1", text: "AC" }]);
});

test("queue_updated met à jour l'ordre, le texte modifié et l'état de pause de la file", () => {
  fresh();
  const tl = reduceAll([
    ev("message_queued", { queueId: "q1", text: "un" }),
    ev("message_queued", { queueId: "q2", text: "deux" }),
    ev("queue_updated", { queued: [{ queueId: "q2", text: "deux-edite" }, { queueId: "q1", text: "un" }], paused: true }),
  ]);
  assert.equal(tl.queuePaused, true);
  assert.deepEqual(tl.queued.map((q) => [q.queueId, q.text]), [["q2", "deux-edite"], ["q1", "un"]]);
});

test("file d'attente : une information garde sa marque, à l'arrivée comme dans la file réordonnée", () => {
  fresh();
  const qa = { id: "s3", title: "QA", kind: "message" };
  const arrivee = reduceAll([ev("message_queued", { queueId: "q1", text: "pour info", from: qa, info: true }), ev("message_queued", { queueId: "q2", text: "humain" })]);
  assert.deepEqual(arrivee.queued.map((q) => [q.queueId, q.info ?? false]), [["q1", true], ["q2", false]]);
  const reordonnee = reduce(arrivee, ev("queue_updated", { queued: [{ queueId: "q2", text: "humain" }, { queueId: "q1", text: "pour info", from: qa, info: true }], paused: false }));
  assert.deepEqual(reordonnee.queued.map((q) => [q.queueId, q.info ?? false]), [["q2", false], ["q1", true]]);
});

test("file d'attente : le message d'un agent garde son auteur, celui de l'humain n'en a pas", () => {
  fresh();
  const archi = { id: "s2", title: "Archi", kind: "message" };
  const tl = reduceAll([
    ev("message_queued", { queueId: "q1", text: "de l'agent", from: archi }),
    ev("message_queued", { queueId: "q2", text: "de l'humain" }),
  ]);
  assert.deepEqual(tl.queued.map((q) => [q.queueId, q.from ?? null]), [["q1", archi], ["q2", null]]);
  const apres = reduceAll([ev("queue_updated", { queued: [{ queueId: "q2", text: "de l'humain" }, { queueId: "q1", text: "de l'agent", from: archi }], paused: true })], tl);
  assert.deepEqual(apres.queued.map((q) => [q.queueId, q.from ?? null]), [["q2", null], ["q1", archi]]);
  const faux = reduceAll([ev("message_queued", { queueId: "q3", text: "x", from: { id: 1 } })]);
  assert.equal(faux.queued[0]!.from, undefined);
});

// Une réponse restée dans la réflexion : l'agent n'a rien écrit d'autre avant sa
// question. Repliée, l'humain ne voit que la question (Harness, 21/12, mesuré dans
// la base de HUD) : la réflexion se montre alors comme une parole.
const Q1 = (key: string): Item => ({ kind: "question", key, requestId: key, questions: [] }) as unknown as Item;
const T = (key: string, text: string): Item => ({ kind: "thinking", key, text, startedAt: 0, endedAt: 2000 });

test("une réflexion seule avant une question se montre comme une parole", () => {
  const items: Item[] = [
    { kind: "user", key: "u", text: "c'est valable pour tous les agents ?" },
    { kind: "tools", key: "o", tools: [{ id: "1", title: "grep", kind: "execute", status: "completed", paths: [] }] },
    T("t", "Oui : le paquet vaut partout."),
    Q1("q"),
  ];
  const shown = bundle(items);
  assert.deepEqual(shown.map((s) => s.kind), ["user", "tools", "said_in_thought", "question"]);
  assert.equal((shown[2] as { text: string }).text, "Oui : le paquet vaut partout.");
});

test("une réflexion suivie d'une vraie parole reste repliée, comme toute réflexion", () => {
  const items: Item[] = [
    { kind: "user", key: "u", text: "et alors ?" },
    T("t", "je réfléchis"),
    { kind: "assistant", key: "a", text: "Voici ma réponse." },
    Q1("q"),
  ];
  assert.deepEqual(bundle(items).map((s) => s.kind), ["user", "thinking", "assistant", "question"]);
});

test("seule la dernière réflexion est montrée, et une parole d'avant le message de l'humain ne compte pas", () => {
  const items: Item[] = [
    { kind: "assistant", key: "a0", text: "Ancienne réponse." },
    { kind: "user", key: "u", text: "pourquoi ?" },
    T("t1", "d'abord ceci"),
    { kind: "tools", key: "o", tools: [{ id: "1", title: "ls", kind: "execute", status: "completed", paths: [] }] },
    T("t2", "Parce que."),
    Q1("q"),
    T("t3", "après la question : repliée"),
  ];
  const k = bundle(items).map((s) => s.kind);
  assert.deepEqual(k, ["assistant", "user", "bundle", "said_in_thought", "question", "thinking"]);
});

test("une réflexion vide ou encore en cours ne se montre pas comme une parole", () => {
  const vide: Item[] = [{ kind: "user", key: "u", text: "?" }, T("t", "  "), Q1("q")];
  assert.deepEqual(bundle(vide).map((s) => s.kind), ["user", "thinking", "question"]);
  const encours: Item[] = [{ kind: "user", key: "u", text: "?" }, { kind: "thinking", key: "t", text: "x", startedAt: 0, endedAt: null }, Q1("q")];
  assert.deepEqual(bundle(encours).map((s) => s.kind), ["user", "thinking", "question"]);
});

test("le plan soumis en sortant du mode plan : gardé avec son état, à approuver, approuvé ou renvoyé", () => {
  fresh();
  const plan = { title: "Plan : créer bonjour.txt", content: "# Plan : créer bonjour.txt\n", path: "C:/p/plan.md" };
  const options = [
    { optionId: "exit-plan-default", name: "Yes, manually approve edits", kind: "allow_once" },
    { optionId: "reject", name: "No, keep planning", kind: "reject_once" },
  ];
  let tl = reduceAll([ev("permission_request", { requestId: "r1", title: "Approve Plan", kind: "other", plan, options })]);
  assert.deepEqual(tl.pending[0]!.plan, plan);
  assert.deepEqual(tl.planDoc, { requestId: "r1", ...plan, state: "proposed" });
  tl = reduce(tl, ev("permission_resolved", { requestId: "r1", optionId: "reject", outcome: "selected" }));
  assert.equal(tl.planDoc!.state, "rejected");
  // Un nouveau plan remplace l'ancien ; approuvé, il le reste.
  tl = reduce(tl, ev("permission_request", { requestId: "r2", title: "Approve Plan", kind: "other", plan: { ...plan, title: "Plan v2" }, options }));
  assert.equal(tl.planDoc!.title, "Plan v2");
  tl = reduce(tl, ev("permission_resolved", { requestId: "r2", optionId: "exit-plan-default", outcome: "selected" }));
  assert.equal(tl.planDoc!.state, "approved");
  // Une autre demande résolue ne touche pas au plan ; un tour interrompu le renvoie.
  tl = reduce(tl, ev("permission_resolved", { requestId: "autre", optionId: null, outcome: "cancelled" }));
  assert.equal(tl.planDoc!.state, "approved");
  assert.equal(emptyTimeline().planDoc, null);
  // Chaque plan auquel l'humain a répondu reste lisible dans le fil, avec sa réponse.
  assert.deepEqual(tl.items.map((i) => (i.kind === "plan" ? [i.plan.title, i.plan.state, i.plan.content] : i.kind)), [[plan.title, "rejected", plan.content], ["Plan v2", "approved", plan.content]]);
  // La demande et sa réponse dans le même lot (rejeu) : le « non » se lit à son genre, quel que soit son identifiant.
  const lot = reduceAll([
    ev("permission_request", { requestId: "r3", title: "Approve Plan", kind: "other", plan, options: [{ optionId: "non-autre", name: "No", kind: "reject_once" }] }),
    ev("permission_resolved", { requestId: "r3", optionId: "non-autre", outcome: "selected" }),
  ]);
  assert.equal(lot.planDoc!.state, "rejected");
});

test("des demandes parties ensemble font une seule bulle, numérotée, chacune avec ses images ; un agent du lot garde sa carte", () => {
  fresh();
  const img = { id: "abcdefghijkl.png", mimeType: "image/png", size: 10 };
  const tl = reduceAll([
    ev("user_message", { text: "un", lot: { id: "L", rang: 1, total: 3 } }),
    ev("user_message", { text: "deux", attachments: [img], lot: { id: "L", rang: 2, total: 3 } }),
    ev("user_message", { text: "trois", lot: { id: "L", rang: 3, total: 3 }, from: { id: "a", title: "Harness", kind: "message" } }),
    ev("user_message", { text: "suivant" }),
  ]);
  assert.deepEqual(tl.items.map((i) => i.kind), ["user", "user", "user"]);
  const lot = tl.items[0] as Extract<Item, { kind: "user" }>;
  assert.deepEqual(lot.blocs, [{ rang: 1, text: "un" }, { rang: 2, text: "deux", attachments: [img] }]);
  assert.equal(lot.text, "un\n\ndeux");
  assert.deepEqual(lot.attachments, [img]);
  assert.equal((tl.items[1] as any).from.title, "Harness");
  assert.equal((tl.items[2] as any).blocs, undefined);
});

test("une image jointe répond à elle seule, part avec l'option et le texte, et commence la réponse", () => {
  const q = [{ question: "Quelle couleur ?", multiSelect: false, options: [{ label: "Vert" }] }];
  const image = { mimeType: "image/png", data: "AAAA", key: "k", url: "blob:x", size: 3 };
  assert.deepEqual(toAnswers(q, [{ selected: [], other: "" }], [[image]]), [{ selected: [], images: [{ mimeType: "image/png", data: "AAAA" }] }]);
  assert.equal(commencee([{ selected: [], other: "" }], [[image]]), true);
  assert.equal(commencee([{ selected: [], other: "" }], [[]]), false);
});

test("sans capacité annoncée, l'écran dit pourquoi l'image ne se joint pas", () => {
  assert.equal(obstacleImages(true), null);
  assert.match(obstacleImages(false)!, /ne lit pas les images/);
  assert.match(obstacleImages(undefined)!, /plus ancien/);
});

test("le protocole garde les images d'une réponse et la capacité annoncée par la question", () => {
  const images = [{ mimeType: "image/png", data: "AAAA" }];
  const m = ClientMessage.parse({ type: "answer", sessionId: "s", requestId: "r", answers: [{ selected: [], images }] });
  assert.deepEqual(m.type === "answer" && m.answers[0]!.images, images);
  const q = { question: "Quoi ?", options: [] };
  assert.equal(Payloads.question_request.parse({ requestId: "r", questions: [q], images: true }).images, true);
  assert.equal(Payloads.question_resolved.parse({ requestId: "r", outcome: "answered", answers: [{ selected: [], attachments: [{ id: "a", mimeType: "image/png", size: 1 }] }] }).answers![0]!.attachments!.length, 1);
});

test("conversation vidée : le repère reste au fil, et les compteurs repartent", () => {
  fresh();
  const tl = reduceAll([
    ev("user_message", { text: "avant" }),
    ev("context_usage", { used: 90000, size: 350000 }),
    ev("plan", { entries: [{ content: "à faire", status: "pending" }] }),
    ev("turn_complete", { stopReason: "end_turn", durationMs: 10 }),
    ev("history", { role: "notice", videe: true, text: "<conversation-videe>Conversation vidée.</conversation-videe>" }),
  ], emptyTimeline());
  assert.deepEqual(tl.items.map((i) => i.kind), ["user", "turn_end", "vidage"]);
  assert.equal(tl.usage, null);
  assert.equal(tl.plan, null);
});

test("un avertissement en route laisse le tour en cours : ni arrêt, ni « Le tour s'est arrêté »", () => {
  fresh();
  const tl = reduceAll([ev("user_message", { text: "x" }), ev("error", Payloads.error.parse({ message: "Conversation neuve", enCours: true }))]);
  assert.deepEqual([tl.running, (tl.items.at(-1) as any).enCours], [true, true]);
  assert.equal(decoupeErreur("Conversation neuve", true).suite, "");
});

/** Une liste laissée à moitié cochée restait au-dessus de la saisie des jours après la fin du travail. */
test("la liste de tâches inachevée s'en va quand un tour entier se termine sans y toucher", () => {
  const liste = (status: string) => ev("plan", { entries: [{ title: "Lancer les essais", status: "completed" }, { title: "Demander la fusion", status }] });
  const fin = (stopReason: string) => ev("turn_complete", { stopReason, durationMs: 1 });
  // Le tour qui l'a écrite la laisse : c'est là que l'agent s'est arrêté.
  let tl = reduceAll([ev("user_message", { text: "fusionne" }), liste("pending"), fin("end_turn")]);
  assert.equal(tl.plan?.length, 2);
  // Un tour coupé, ou l'arrêt du service, ne dit rien de l'avancée du travail.
  for (const raison of ["cancelled", "cancelled_unsent", "service_stopped"]) tl = reduceAll([ev("user_message", { text: "attends" }), fin(raison)], tl);
  assert.equal(tl.plan?.length, 2);
  // Pendant le tour suivant elle reste lisible ; il finit sans elle : elle s'en va.
  tl = reduce(tl, ev("user_message", { text: "c'est fait ?" }));
  assert.equal(tl.plan?.length, 2);
  tl = reduce(tl, fin("end_turn"));
  assert.equal(tl.plan, null);
  // L'agent la reprend : elle revient, et reste tant que ses tours la tiennent à jour.
  tl = reduceAll([ev("user_message", { text: "continue" }), liste("in_progress"), fin("end_turn"), ev("user_message", { text: "encore" }), liste("completed"), fin("end_turn")], tl);
  assert.equal(tl.plan?.[1]?.status, "completed");
});
