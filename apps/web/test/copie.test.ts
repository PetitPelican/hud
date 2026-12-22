// La copie isolée côté écran : le geste suivant, l'état dit en une ligne, et où
// la session se range dans la barre latérale.
import assert from "node:assert/strict";
import { test } from "node:test";
import { groupSessions } from "../src/lib/groups.ts";
import { commitHint, nextStep, standingText, type Standing } from "../src/lib/worktree.ts";
import type { Project, SessionSummary } from "../../../packages/protocol/src/index.ts";

const s = (over: Partial<Standing>): Standing => ({ dirty: 0, ahead: 0, remote: "origin", unpushed: null, ...over });

test("le geste suivant : valider, puis pousser, puis plus rien", () => {
  assert.equal(nextStep(s({ dirty: 2 })), "commit");
  assert.equal(nextStep(s({ dirty: 1, ahead: 3, unpushed: 0 })), "commit"); // du neuf à valider passe devant
  assert.equal(nextStep(s({})), "nothing");
  assert.equal(nextStep(s({ ahead: 1 })), "publish");
  assert.equal(nextStep(s({ ahead: 2, unpushed: 1 })), "publish");
  assert.equal(nextStep(s({ ahead: 2, unpushed: 0 })), "published");
  assert.equal(nextStep(s({ ahead: 1, remote: null })), "local");
  // Une base qu'on ne retrouve plus : on ne sait pas compter l'avance, on laisse pousser.
  assert.equal(nextStep(s({ ahead: null })), "publish");
});

test("où en est la copie, en une ligne", () => {
  const w = { base: "main" };
  assert.equal(standingText(w, s({})), "rien de plus que main");
  assert.equal(standingText(w, s({ dirty: 1 })), "1 fichier à valider");
  assert.equal(standingText(w, s({ dirty: 3, ahead: 1 })), "3 fichiers à valider · 1 commit de plus que main · jamais poussée");
  assert.equal(standingText(w, s({ ahead: 2, unpushed: 0 })), "2 commits de plus que main · poussée");
  assert.equal(standingText(w, s({ ahead: 2, unpushed: 1 })), "2 commits de plus que main · 1 commit à pousser");
  assert.equal(standingText(w, s({ ahead: 3, unpushed: 2 })), "3 commits de plus que main · 2 commits à pousser");
  assert.equal(standingText(w, s({ ahead: 1, remote: null })), "1 commit de plus que main");
  assert.equal(standingText({ base: null }, s({ ahead: null, dirty: 0 })), "jamais poussée");
  assert.equal(standingText({ base: null }, s({ remote: null })), "rien de plus que le départ");
  assert.equal(commitHint("  Refaire\n l'accueil   du site "), "Refaire l'accueil du site");
  assert.equal(commitHint("x".repeat(100)).length, 72);
});

test("une session en copie isolée se range avec son dépôt, pas avec le dossier de sa copie", () => {
  const projects: Project[] = [{ name: "Depot", path: "C:\\Projets\\Atelier\\Depot", git: true }];
  const base = { provider: "claude", title: "t", model: null, mode: null, status: "idle", createdAt: 1, updatedAt: 1, lastSeq: 0, models: [], modes: [], options: [], commands: [] } as const;
  const simple: SessionSummary = { ...base, id: "a", cwd: "C:\\Projets\\Atelier\\Depot", worktree: null };
  const isolee: SessionSummary = { ...base, id: "b", cwd: "C:\\Donnees\\worktrees\\b", worktree: { repo: "C:\\Projets\\Atelier\\Depot", origin: "C:\\Projets\\Atelier\\Depot", dir: "C:\\Donnees\\worktrees\\b", branch: "cockpit/depot-b", base: "main" } };
  const groupes = groupSessions([simple, isolee], projects);
  assert.deepEqual(groupes.map((g) => [g.name, g.rows.map((r) => r.label)]), [["Atelier", ["Depot", "Depot"]]]);
});
