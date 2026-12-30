// La barre latérale en groupes, la jauge de contexte et les fichiers produits :
// ce que l'écran déduit, sans rien demander à l'humain.
import assert from "node:assert/strict";
import { test } from "node:test";
import { groupSessions, groupState, nomsPartages, place, reorderIds, sectionRows, sousNom } from "../src/lib/groups.ts";
import { partContexte } from "../src/lib/contexte.ts";
import { emptyTimeline, reduce, reduceAll, results } from "../src/lib/timeline.ts";
import type { EventType, NormalizedEvent, Project, SessionSummary } from "../../../packages/protocol/src/index.ts";

const PROJETS: Project[] = [
  { name: "CTO", path: "C:\\Atelier\\CTO", git: true },
  { name: "Equipe", path: "C:\\Atelier\\Equipe", git: true },
  { name: "Equipe · OPS", path: "C:\\Atelier\\Equipe\\agents\\OPS", git: true },
  { name: "Equipe · QA", path: "C:\\Atelier\\Equipe\\agents\\QA", git: true },
];

let n = 0;
const session = (cwd: string, patch: Partial<SessionSummary> = {}): SessionSummary => ({
  id: "s" + ++n,
  provider: "claude",
  title: "titre " + n,
  cwd,
  model: null,
  mode: null,
  status: "idle",
  createdAt: n,
  updatedAt: n,
  lastSeq: 0,
  models: [],
  modes: [],
  ...patch,
});

test("un dossier se range : l'agent d'une équipe sous son équipe, un projet seul sous son dossier parent", () => {
  assert.deepEqual(place("C:\\Atelier\\Equipe\\agents\\OPS", PROJETS), { group: "Equipe", label: "OPS" });
  assert.deepEqual(place("C:\\Atelier\\CTO", PROJETS), { group: "Atelier", label: "CTO" });
  // Le même dossier écrit autrement (barres, casse) est reconnu.
  assert.deepEqual(place("c:/atelier/equipe/agents/qa/", PROJETS), { group: "Equipe", label: "QA" });
  // Un dossier que le service ne liste pas : on se rabat sur son nom et celui de son parent.
  assert.deepEqual(place("/home/moi/essais/bac", PROJETS), { group: "essais", label: "bac" });
  assert.deepEqual(place("bac", []), { group: "Sessions", label: "bac" });
});

test("les sessions se groupent, dans un ordre qui ne bouge pas quand un agent travaille", () => {
  n = 0;
  const liste = [
    session("C:\\Atelier\\Equipe\\agents\\QA"),
    session("C:\\Atelier\\CTO"),
    session("C:\\Atelier\\Equipe\\agents\\OPS"),
    session("C:\\Atelier\\Equipe\\agents\\OPS"), // deux sessions dans le même dossier
  ];
  const lire = (l: SessionSummary[]) => groupSessions(l, PROJETS).map((g) => [g.name, g.rows.map((r) => `${r.label}:${r.s.id}`)]);
  assert.deepEqual(lire(liste), [
    ["Atelier", ["CTO:s2"]],
    ["Equipe", ["OPS:s4", "OPS:s3", "QA:s1"]], // même dossier : la plus récente d'abord
  ]);
  // TÉMOIN : la session du CTO vient de travailler — rien ne change de place.
  const apres = liste.map((s) => (s.id === "s1" ? { ...s, updatedAt: 99, status: "running" as const } : s));
  assert.deepEqual(lire(apres), lire(liste));
});

test("un groupe replié dit encore qu'on y attend l'humain, avant de dire qu'on y travaille", () => {
  n = 0;
  const g = (statuts: SessionSummary["status"][]) => groupSessions(statuts.map((status) => session("C:\\Atelier\\CTO", { status })), PROJETS)[0]!;
  assert.equal(groupState(g(["idle", "closed"])), "idle");
  assert.equal(groupState(g(["idle", "running"])), "running");
  assert.equal(groupState(g(["running", "waiting_question"])), "waiting");
  assert.equal(groupState(g(["waiting_permission"])), "waiting");
});

// ── ce que le panneau de droite déduit du fil ───────────────────────────

let seq = 0;
const ev = (type: EventType, payload: unknown): NormalizedEvent => ({ seq: ++seq, sessionId: "s", provider: "antigravity", timestamp: 1000 + seq, type, payload });
const outil = (id: string, kind: string, path: string, status = "completed") => ev("tool_use_start", { toolCallId: id, title: id, kind, status, paths: [path] });

test("la jauge de contexte garde la dernière valeur dite, et se lit en pour cent", () => {
  seq = 0;
  let tl = reduceAll([ev("context_usage", { used: 0, size: 1000 }), ev("context_usage", { used: 254, size: 1000 })]);
  assert.deepEqual(tl.usage, { used: 254, size: 1000 });
  assert.equal(partContexte(tl.usage, null), 25);
  // La fin du tour ne l'efface pas.
  tl = reduce(tl, ev("turn_complete", { stopReason: "end_turn", durationMs: 1 }));
  assert.equal(partContexte(tl.usage, null), 25);
  assert.equal(partContexte(emptyTimeline().usage, null), null);
  assert.equal(partContexte({ used: 5000, size: 1000 }, null), 100);
  assert.equal(partContexte({ used: 1, size: 0 }, null), null);
});

test("les résultats : les fichiers réellement écrits par l'agent, chacun une fois, le plus récent d'abord", () => {
  seq = 0;
  const tl = reduceAll([
    outil("a", "read", "C:\\p\\lu.txt"), // lu, pas écrit : pas un résultat
    outil("b", "edit", "C:\\p\\un.txt"),
    outil("c", "edit", "C:\\p\\deux.txt"),
    outil("d", "execute", "C:\\p\\x"),
    outil("e", "edit", "/c:/P/un.txt"), // le même fichier, écrit à la façon d'un autre agent (barres, casse) : il repasse devant
    outil("f", "edit", "C:\\p\\rate.txt", "failed"), // raté : rien de produit
    outil("g", "edit", "C:\\p\\attend.txt", "pending"), // attend encore l'accord de l'humain : rien de produit
    outil("h", "edit", "C:\\p\\deux.txt", "failed"), // un échec après une réussite ne l'efface pas
  ]);
  assert.deepEqual(results(tl).map((r) => r.name), ["un.txt", "deux.txt"]);
  assert.deepEqual(results(emptyTimeline()), []);
});

test("un fichier vu seulement par sa différence compte aussi comme résultat", () => {
  seq = 0;
  const tl = reduceAll([
    ev("tool_use_start", { toolCallId: "a", title: "Modifier", kind: "edit", status: "pending", paths: [] }),
    ev("tool_use_update", { toolCallId: "a", status: "completed", diff: { path: "src/app.ts", oldText: "a", newText: "b" } }),
  ]);
  assert.deepEqual(results(tl).map((r) => r.name), ["app.ts"]);
});

// Trois lignes par dossier, puis « Afficher plus » ; ce qui demande l'œil ne se cache jamais.
import { computeTree, foldRows, sessionDot } from "../src/lib/groups.ts";

test("un dossier montre trois sessions, et garde en vue celle qui attend ou qu'on regarde", () => {
  const r = (id: string) => ({ s: { id } as never, label: id });
  const rows = ["a", "b", "c", "d", "e"].map(r);
  assert.deepEqual(foldRows(rows, () => false).shown.map((x) => x.label), ["a", "b", "c"]);
  assert.equal(foldRows(rows, () => false).hidden, 2);
  const kept = foldRows(rows, (x) => x.label === "e");
  assert.deepEqual(kept.shown.map((x) => x.label), ["a", "b", "c", "e"]);
  assert.equal(kept.hidden, 1);
  assert.deepEqual(foldRows(rows.slice(0, 3), () => false), { shown: rows.slice(0, 3), hidden: 0 });
});

test("pastille d'état devant un agent : rien au repos lu, gris en cours, bleu terminé, orange question/accord, rouge erreur", () => {
  assert.equal(sessionDot({ status: "idle" }, false), null);
  assert.equal(sessionDot({ status: "closed" }, false), null);
  assert.equal(sessionDot({ status: "idle" }, true), "done");
  assert.equal(sessionDot({ status: "running" }, false), "running");
  assert.equal(sessionDot({ status: "running" }, true), "running");
  assert.equal(sessionDot({ status: "waiting_question" }, false), "waiting");
  assert.equal(sessionDot({ status: "waiting_permission" }, false), "waiting");
  assert.equal(sessionDot({ status: "waiting_question" }, true), "waiting");
  assert.equal(sessionDot({ status: "error" }, false), "error");
});

test("computeTree calcule les branches Git (tronc parent, rails ancêtres, dernière fille, famille)", () => {
  const row = (id: string, depth = 0) => ({ s: { id } as never, label: id, depth });
  const t = computeTree([
    row("solo", 0),
    row("QA", 0),
    row("OPS", 1),
    row("OPS-sub", 2),
    row("PO", 1),
  ]);
  // Ligne isolée : ni enfant ni famille
  assert.deepEqual(t[0], { depth: 0, hasChildren: false, rails: [], isLast: true, familyId: null });
  // Parent racine QA
  assert.deepEqual(t[1], { depth: 0, hasChildren: true, rails: [], isLast: true, familyId: "QA" });
  // Première fille OPS (a une sous-fille ET une sœur PO après)
  assert.deepEqual(t[2], { depth: 1, hasChildren: true, rails: [], isLast: false, familyId: "QA" });
  // Petite-fille OPS-sub (rail ancêtre col 0 continue vers PO, elle-même est dernière fille de OPS)
  assert.deepEqual(t[3], { depth: 2, hasChildren: false, rails: [true], isLast: true, familyId: "QA" });
  // Dernière fille PO (ferme la branche de QA)
  assert.deepEqual(t[4], { depth: 1, hasChildren: false, rails: [], isLast: true, familyId: "QA" });
});

test("reorderIds et sort manuel placent une session avant ou après une cible et persistent l'ordre personnalisé", () => {
  const s1 = session("C:\\Atelier\\A", { id: "a", title: "Projet A", sectionId: "sec1" });
  const s2 = session("C:\\Atelier\\B", { id: "b", title: "Projet B", sectionId: "sec1" });
  const s3 = session("C:\\Atelier\\C", { id: "c", title: "Projet C", sectionId: "sec1" });
  const s4 = session("C:\\Atelier\\D", { id: "d", title: "Projet D", sectionId: "sec1" });

  // Déplacer D avant B
  const ord1 = reorderIds(["a", "b", "c", "d"], "d", "b", "before");
  assert.deepEqual(ord1, ["a", "d", "b", "c"]);
  assert.deepEqual(
    sectionRows([s1, s2, s3, s4], "sec1", { sort: "manuel", dir: "asc", launched: true, customOrder: ord1 }).map((r) => r.s.id),
    ["a", "d", "b", "c"],
  );

  // Déplacer A après C tout en préservant l'ordre d'une autre section ("autre-1")
  const ord2 = reorderIds(["a", "d", "b", "c"], "a", "c", "after", ["autre-1", ...ord1]);
  assert.deepEqual(ord2, ["autre-1", "d", "b", "c", "a"]);
  assert.deepEqual(
    sectionRows([s1, s2, s3, s4], "sec1", { sort: "manuel", dir: "asc", launched: true, customOrder: ord2 }).map((r) => r.s.id),
    ["d", "b", "c", "a"],
  );
});

test("sous le nom d'un agent : l'état utile, le titre entre homonymes, jamais le début d'un message", () => {
  const etats = { running: "en cours", waiting_question: "te pose une question", idle: "" };
  const s = session("C:\\Atelier\\CTO", { title: "Bonjour, peux-tu", preview: "Tu as raison : les machines" });
  const o = { label: "CTO", partage: false, etats };
  assert.deepEqual(sousNom(s, o), { etat: "", titre: "" });
  assert.deepEqual(sousNom({ ...s, status: "running" }, o), { etat: "", titre: "" }, "les trois points le disent déjà");
  assert.equal(sousNom({ ...s, status: "waiting_question" }, o).etat, "te pose une question");
  assert.equal(sousNom({ ...s, status: "waiting_question" }, { ...o, muet: "Vu il y a 3 min" }).etat, "Vu il y a 3 min", "poste muet : son état n'est plus sûr");
  assert.equal(sousNom(s, { ...o, partage: true }).titre, "Bonjour, peux-tu");
  assert.equal(sousNom({ ...s, title: "CTO" }, { ...o, partage: true }).titre, "", "le nom ne se redit pas");
  assert.deepEqual([...nomsPartages([s, session("C:\\Atelier\\CTO"), session("C:\\Atelier\\Equipe\\agents\\QA")], PROJETS)], ["CTO"]);
});

test("un agent renommé porte son nom dans son dossier aussi, pas celui du dossier", () => {
  const s = session("C:\\Atelier\\CTO", { title: "Dessinateur", titleFixed: true });
  assert.deepEqual(groupSessions([s], PROJETS).map((g) => [g.name, g.rows.map((r) => r.label)]), [["Atelier", ["Dessinateur"]]]);
});
