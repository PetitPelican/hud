// La liste à sections : chaque session sous celle qui la gère, comme dans l'app Claude.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toMarkdown } from "../src/lib/comfort.ts";
import { followRows, groupSessions, rowLabel, rowsState, sectionRows, sideWidth, signeAgent } from "../src/lib/groups.ts";
import { noticeLabel, readFrom, reduceAll } from "../src/lib/timeline.ts";
import { noticeTag } from "../../../packages/protocol/src/notices.ts";
import type { NormalizedEvent, Project, SessionSummary } from "../../../packages/protocol/src/index.ts";

const base = { provider: "claude", kind: "code", model: null, mode: null, status: "idle", createdAt: 0, updatedAt: 1, lastSeq: 0, models: [], modes: [], options: [], commands: [], worktree: null, archived: false, pinned: false, preview: null, parentId: null, sectionId: null, origin: null } as const;
const projects: Project[] = [{ name: "Alpha", path: "/p/Atelier/Alpha", git: false }];
const s = (id: string, title: string, over: Partial<SessionSummary> = {}): SessionSummary => ({ ...base, id, title, cwd: "/p/Atelier/Alpha", ...over });

test("une section en arbre : la mère, puis ses filles en retrait, dans l'ordre des noms", () => {
  const all = [
    s("qa", "ALPHA-QA", { sectionId: "P" }),
    s("po", "ALPHA-PO", { sectionId: "P", parentId: "qa" }),
    s("ops", "ALPHA-OPS", { sectionId: "P", parentId: "qa" }),
    s("sub", "Sous-OPS", { sectionId: "P", parentId: "ops" }),
    s("beta", "BETA-QA", { sectionId: "P", parentId: "cto" }), // sa mère est ailleurs : à la racine
    s("cto", "CTO", { sectionId: "PC" }),
    s("arch", "Rangée", { sectionId: "P", archived: true }),
    s("pin", "Épinglée", { sectionId: "P", pinned: true }),
    s("chat", "Conversation", { sectionId: "P", kind: "chat" }),
  ];
  assert.deepEqual(
    sectionRows(all, "P").map((r) => [r.label, r.depth]),
    [
      ["ALPHA-QA", 0],
      ["ALPHA-OPS", 1],
      ["Sous-OPS", 2],
      ["ALPHA-PO", 1],
      ["BETA-QA", 0],
    ],
  );
  assert.deepEqual(
    sectionRows(all, "PC").map((r) => r.label),
    ["CTO"],
  );
  assert.deepEqual(sectionRows(all, "vide"), []);
});

test("une boucle de mères ne perd ni ne répète aucune session", () => {
  const all = [s("a", "A", { sectionId: "P", parentId: "b" }), s("b", "B", { sectionId: "P", parentId: "a" })];
  const rows = sectionRows(all, "P");
  assert.equal(rows.length, 2);
  assert.deepEqual(new Set(rows.map((r) => r.s.id)), new Set(["a", "b"]));
});

test("rangée dans une section : elle quitte Récents, et se nomme par son titre", () => {
  const all = [s("a", "ALPHA-QA", { sectionId: "P" }), s("b", "Titre de l'agent")];
  assert.deepEqual(
    groupSessions(all, projects).map((g) => g.rows.map((r) => r.s.id)),
    [["b"]],
  );
  assert.equal(rowLabel(all[0]!, projects), "ALPHA-QA");
  assert.equal(rowLabel(all[1]!, projects), "Alpha");
});

test("un agent ouvert dans un terminal porte son nom, pas celui de son dossier", () => {
  assert.equal(rowLabel(s("a", "ALPHA", { outside: true }), projects), "ALPHA");
});

test("dans Récents aussi, une fille se range sous sa mère quand elles partagent le dossier", () => {
  const all = [s("chef", "Chef", { updatedAt: 1 }), s("adj", "Adjoint", { parentId: "chef", updatedAt: 9 }), s("autre", "Autre", { updatedAt: 5 })];
  const rows = groupSessions(all, projects)[0]!.rows;
  assert.deepEqual(
    rows.map((r) => [r.s.id, r.depth]),
    [
      ["autre", 0],
      ["chef", 0],
      ["adj", 1],
    ],
  );
});

test("un message venu d'une autre session se lit au fil, avec qui l'a dit", () => {
  let seq = 0;
  const ev = (payload: unknown): NormalizedEvent => ({ seq: ++seq, sessionId: "m", provider: "claude", timestamp: seq, type: "user_message", payload });
  const tl = reduceAll([ev({ text: "fini", from: { id: "f", title: "Fille", kind: "report" } }), ev({ text: "à toi", from: { id: "x", title: 3, kind: "report" } }), ev({ text: "moi" })]);
  const users = tl.items.filter((i) => i.kind === "user") as { from?: unknown; text: string }[];
  assert.deepEqual(users[0]!.from, { id: "f", title: "Fille", kind: "report" });
  assert.equal(users[1]!.from, undefined); // illisible : un message ordinaire
  assert.equal(users[2]!.from, undefined);
  assert.equal(readFrom({ id: "a", title: "B", kind: "autre" }), null);
  assert.match(toMarkdown({ title: "Mère", provider: "claude", cwd: "/p", createdAt: 0, worktree: null }, tl), /## Rapport de Fille\n\nfini/);
});

test("la conversation d'avant au fil : les avis de l'app repliés sur une ligne, les rappels système absents", () => {
  let seq = 0;
  const ev = (payload: unknown): NormalizedEvent => ({ seq: ++seq, sessionId: "q", provider: "claude", timestamp: seq, type: "history", payload });
  const tl = reduceAll([
    ev({ role: "user", text: "question" }),
    // Relu par un cockpit d'avant le tri : rangé comme message de l'humain.
    ev({ role: "user", text: "<side-sessions-event>None of the sessions…</side-sessions-event>" }),
    ev({ role: "user", text: "<system-reminder>pour le modèle</system-reminder>" }),
    ev({ role: "notice", text: "<command-name>/compact</command-name>\n<command-message>compact</command-message>" }),
    ev({ role: "notice", text: "<local-command-stdout>fait</local-command-stdout>" }),
    ev({ role: "notice", text: "<system-reminder>jamais</system-reminder>" }),
    ev({ role: "notice", text: "sans balise" }),
    ev({ role: "user", text: "<b>gras</b> puis du texte" }),
    ev({ role: "assistant", text: "<b>réponse</b>" }),
  ]);
  assert.deepEqual(
    tl.items.map((i) => [i.kind, i.kind === "notice" ? i.tag : (i as { text: string }).text]),
    [
      ["user", "question"],
      ["notice", "side-sessions-event"],
      ["notice", "command-name"],
      ["notice", "local-command-stdout"],
      ["notice", "avis"],
      ["user", "<b>gras</b> puis du texte"],
      ["assistant", "<b>réponse</b>"],
    ],
  );
  const labels = tl.items.filter((i) => i.kind === "notice").map((i) => noticeLabel(i.tag, i.text));
  assert.deepEqual(labels, ["Avis de l'app sur les sessions liées", "Commande /compact", "Sortie d'une commande", "Avis de l'app · avis"]);
  assert.equal(noticeLabel("command-name", "<command-name>clear</command-name>"), "Commande /clear");
  assert.equal(noticeLabel("avis-agent", "<avis-agent>Remote Control connected\nContinue ailleurs</avis-agent>"), "Remote Control connected");
  assert.equal(noticeLabel("command-args", "<command-args>x</command-args>"), "Commande");
  assert.equal(noticeLabel("inconnue", ""), "Avis de l'app · inconnue");
  assert.equal(noticeLabel("tour-hors-hud", "<tour-hors-hud>…</tour-hors-hud>"), "Tour hors HUD : session remise au repos");
  assert.equal(tl.running, false);
  assert.match(toMarkdown({ title: "Q", provider: "claude", cwd: "/p", createdAt: 0, worktree: null }, tl), /\*\(Commande \/compact\)\*/);
});

test("ce qui est un avis, et ce qui est un vrai message", () => {
  assert.equal(noticeTag("<system-reminder>x</system-reminder>"), "silent");
  assert.equal(noticeTag("  <local-command-caveat>x</local-command-caveat>"), "silent");
  assert.equal(noticeTag("<side-sessions-event a=\"1\">x</side-sessions-event>"), "side-sessions-event");
  assert.equal(noticeTag("<command-name>/x</command-name><command-args></command-args>"), "command-name");
  assert.equal(noticeTag("<user-prompt-submit-hook>ok</user-prompt-submit-hook> et la suite"), "user-prompt-submit-hook");
  assert.equal(noticeTag("<b>gras</b> puis du texte"), null);
  assert.equal(noticeTag("bonjour <tag>x</tag>"), null);
  assert.equal(noticeTag("<a>x</b>"), null);
});

test("une section repliée dit qu'on y attend, ou qu'on y travaille", () => {
  const rows = (st: SessionSummary["status"][]) => st.map((status, i) => ({ s: s(String(i), "x", { status }), label: "x" }));
  assert.equal(rowsState(rows(["idle", "running", "waiting_question"])), "waiting");
  assert.equal(rowsState(rows(["idle", "running"])), "running");
  assert.equal(rowsState(rows(["idle"])), "idle");
});

test("la largeur de la liste tirée à la main reste entre ses bornes", () => {
  assert.equal(sideWidth(288), 288);
  assert.equal(sideWidth(100), 268);
  assert.equal(sideWidth(900), 560);
  assert.equal(sideWidth(301.6), 302);
  assert.equal(sideWidth(Number("abc")), 288);
  assert.equal(sideWidth(Infinity), 288);
});

test("à suivre : qui attend, qui a fini sans être lu, ce qui est en pause, qui travaille, ce qui tourne en fond", () => {
  const tache = [{ id: "b1", kind: "shell" as const, title: "Captures", since: 1 }];
  const page = [{ id: "p1", kind: "serve" as const, title: "Page d'installation", since: 1 }];
  const all = [
    s("calme", "calme"),
    s("page", "page", { tasks: page }),
    s("fond", "fond", { tasks: tache }),
    s("actif", "actif", { status: "running" }),
    s("pause", "pause", { queuePaused: true }),
    s("fini", "fini"),
    s("demande", "demande", { status: "waiting_question" }),
    s("rangee", "rangee", { tasks: tache, archived: true }),
  ];
  const ids = (held: string | null) => followRows(all, projects, (x) => x.id === "fini", held).map((r) => r.s.id);
  // Une page servie seule ne fait pas remonter l'agent dans « À suivre ».
  assert.deepEqual(ids(null), ["demande", "fini", "pause", "actif", "fond"]);
  // Ouvrir celle qui a une tâche de fond ne la fait pas monter.
  assert.deepEqual(ids("fond"), ["demande", "fini", "pause", "actif", "fond"]);
  // Celle qu'on vient d'ouvrir ne saute pas sous le pointeur.
  assert.deepEqual(followRows(all, projects, () => false, "fini").map((r) => r.s.id), ["demande", "fini", "pause", "actif", "fond"]);
});

test("un agent ne montre qu'un signe à la fois, l'état avant ce qui tourne en fond", () => {
  const tache = [{ id: "t", title: "essais", kind: "command", since: 0 }] as unknown as SessionSummary["tasks"];
  const page = [{ id: "p", title: "maquette", kind: "serve", since: 0 }] as unknown as SessionSummary["tasks"];
  const signe = (status: SessionSummary["status"], tasks: SessionSummary["tasks"], neuf = false) => signeAgent(s("a", "a", { status, tasks }), neuf);
  assert.equal(signe("running", tache), "running");
  assert.equal(signe("waiting_question", tache), "waiting");
  assert.equal(signe("error", page), "error");
  assert.equal(signe("idle", tache, true), "done");
  assert.equal(signe("idle", tache), "task");
  assert.equal(signe("idle", [...page!, ...tache!]), "task");
  assert.equal(signe("idle", page), "serve");
  assert.equal(signe("idle", []), null);
});

test("une compaction écrite deux fois dans un ancien fil se montre une fois ; deux vraies compactions, deux", () => {
  let seq = 0;
  const ev = (timestamp: number): NormalizedEvent => ({ seq: ++seq, sessionId: "k", provider: "claude", timestamp, type: "history", payload: { role: "notice", text: "<compaction>Contexte de la session compacté.</compaction>" } });
  const avis = (...quand: number[]) => reduceAll(quand.map(ev)).items.filter((i) => i.kind === "notice").map((i) => noticeLabel(i.tag, i.text));
  assert.deepEqual(avis(10_000, 10_110), ["Contexte compacté"]);
  assert.deepEqual(avis(10_000, 10_110, 200_000, 200_090), ["Contexte compacté", "Contexte compacté"]);
});
