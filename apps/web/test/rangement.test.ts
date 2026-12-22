// Le menu de rangement de la liste : grouper, trier, afficher, comme dans l'app Claude.
import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, dateGroup, groupSessions, isDefault, RANGEMENT, readRangement, sectionRows, statusGroup, type Rangement } from "../src/lib/groups.ts";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";

const NOW = new Date(2026, 11, 11, 15, 0).getTime();
const H = 3_600_000;
let n = 0;
const S = (p: Partial<SessionSummary> & { cwd: string }): SessionSummary =>
  ({ id: "s" + ++n, provider: "claude", kind: "code", title: p.cwd.split("/").pop(), model: null, mode: null, status: "idle", createdAt: NOW - 100 * H, updatedAt: NOW - H, lastSeq: 0, models: [], modes: [], options: [], commands: [], worktree: null, archived: false, pinned: false, sectionId: null, parentId: null, preview: null, ...p }) as SessionSummary;

const a = S({ cwd: "/w/Atelier/Alpha", updatedAt: NOW - 30 * H, createdAt: NOW - 2 * H });
const b = S({ cwd: "/w/Atelier/Beta", updatedAt: NOW - H, createdAt: NOW - 50 * H, status: "running" });
const c = S({ cwd: "/w/Autre/Gamma", updatedAt: NOW - 24 * 40 * H, createdAt: NOW - 24 * 41 * H, status: "waiting_question" });
const fille = S({ cwd: "/w/Atelier/Delta", parentId: a.id, updatedAt: NOW - 2 * H });
const ALL = [a, b, c, fille];
const R = (p: Partial<Rangement>): Rangement => ({ ...RANGEMENT, ...p });
const names = (g: { name: string; rows: { label: string }[] }[]) => g.map((x) => [x.name, x.rows.map((r) => r.label)]);

test("par défaut, rien ne change : par dossier, par nom, la fille sous sa mère", () => {
  assert.deepEqual(names(groupSessions(ALL, [], RANGEMENT, NOW)), [
    ["Atelier", ["Alpha", "Delta", "Beta"]],
    ["Autre", ["Gamma"]],
  ]);
});

test("trier : par mise à jour ou par création, dans un sens ou dans l'autre", () => {
  assert.deepEqual(names(groupSessions(ALL, [], R({ group: "aucun", sort: "maj", dir: "desc" }), NOW)), [["", ["Beta", "Alpha", "Delta", "Gamma"]]]);
  assert.deepEqual(names(groupSessions(ALL, [], R({ group: "aucun", sort: "maj", dir: "asc" }), NOW)), [["", ["Gamma", "Alpha", "Delta", "Beta"]]]);
  assert.deepEqual(names(groupSessions(ALL, [], R({ group: "aucun", sort: "creation", dir: "desc" }), NOW))[0]![1]!.slice(0, 2), ["Alpha", "Delta"]);
  assert.deepEqual(names(groupSessions(ALL, [], R({ group: "aucun", sort: "nom", dir: "desc" }), NOW)), [["", ["Gamma", "Beta", "Alpha", "Delta"]]]);
});

test("grouper par date ou par état : les groupes dans leur ordre naturel, jamais alphabétique", () => {
  assert.deepEqual(
    groupSessions(ALL, [], R({ group: "date", sort: "maj", dir: "desc" }), NOW).map((g) => g.name),
    ["Aujourd'hui", "Hier", "Plus ancien"],
  );
  assert.deepEqual(
    groupSessions(ALL, [], R({ group: "statut" }), NOW).map((g) => g.name),
    ["T'attend", "En cours", "Au repos"],
  );
  assert.equal(dateGroup(NOW - 3 * 24 * H, NOW), "7 derniers jours");
  assert.equal(dateGroup(NOW - 20 * 24 * H, NOW), "30 derniers jours");
  assert.equal(statusGroup(S({ cwd: "/x", status: "error" })), "Erreur");
  assert.equal(statusGroup(S({ cwd: "/x", status: "closed" })), "Au repos");
});

test("afficher : les sessions lancées par une autre se masquent, dans Récents comme dans les sections", () => {
  assert.deepEqual(names(groupSessions(ALL, [], R({ launched: false }), NOW))[0], ["Atelier", ["Alpha", "Beta"]]);
  const sec = [S({ cwd: "/w/x", title: "Mère", sectionId: "k" }), S({ cwd: "/w/y", title: "Fille", sectionId: "k" })];
  sec[1]!.parentId = sec[0]!.id;
  assert.deepEqual(sectionRows(sec, "k").map((r) => [r.label, r.depth]), [["Mère", 0], ["Fille", 1]]);
  assert.deepEqual(sectionRows(sec, "k", R({ launched: false })).map((r) => r.label), ["Mère"]);
});

test("une fille d'un autre dossier (ou d'un autre agent) se range sous sa mère", () => {
  const mere = S({ cwd: "/w/Equipe/OPS", provider: "antigravity" });
  const fille = S({ cwd: "/w/essai/Depot", parentId: mere.id });
  const petite = S({ cwd: "/w/ailleurs/Loin", parentId: fille.id });
  const g = groupSessions([mere, fille, petite, a], [], RANGEMENT, NOW);
  assert.deepEqual(names(g), [
    ["Atelier", ["Alpha"]],
    ["Equipe", ["OPS", "Depot", "Loin"]],
  ]);
  assert.deepEqual(g[1]!.rows.map((r) => r.depth), [0, 1, 2]);
  // Une mère ailleurs (section, archives) : la fille reste dans son propre groupe.
  const rangee = { ...mere, sectionId: "k" };
  assert.deepEqual(names(groupSessions([rangee, fille], [], RANGEMENT, NOW)), [["essai", ["Depot"]]]);
});

test("une section suit le tri choisi", () => {
  const sec = [S({ cwd: "/w/x", title: "Zèbre", sectionId: "k", updatedAt: NOW }), S({ cwd: "/w/y", title: "Âne", sectionId: "k", updatedAt: NOW - 9 * H })];
  assert.deepEqual(sectionRows(sec, "k").map((r) => r.label), ["Âne", "Zèbre"]);
  assert.deepEqual(sectionRows(sec, "k", R({ sort: "maj", dir: "desc" })).map((r) => r.label), ["Zèbre", "Âne"]);
});

test("le rangement gardé sur l'appareil : relu sans faute, l'illisible revient au défaut", () => {
  assert.deepEqual(readRangement(null), RANGEMENT);
  assert.deepEqual(readRangement({ group: "date", sort: "bidon", dir: "asc", meta: "oui", hidden: ["recents", 3] }), { ...RANGEMENT, group: "date", dir: "asc", hidden: ["recents"] });
  assert.ok(isDefault(RANGEMENT));
  assert.ok(!isDefault(R({ meta: false })));
  // À égalité de clé : la plus récente d'abord.
  const x = { s: S({ cwd: "/a", updatedAt: 1 }), label: "Même" };
  const y = { s: S({ cwd: "/b", updatedAt: 2 }), label: "Même" };
  assert.ok(compare(RANGEMENT)(x, y) > 0);
});
