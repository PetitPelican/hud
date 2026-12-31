import assert from "node:assert/strict";
import { test } from "node:test";
import type { Plan, PlanEtat } from "../../../packages/protocol/src/plan.ts";
import type { TodoLigne } from "../../../packages/protocol/src/todo.ts";
import { avancement, type Avancement } from "../src/lib/parcours.ts";

const plan = (titre: string, ...vagues: PlanEtat[][]): Plan => ({ titre, incomprises: [], vagues: vagues.map((etats, v) => ({ titre: `Vague ${v + 1} — Lot ${"ABCDE"[v]}`, incomprises: [], points: etats.map((etat, i) => ({ etat, numero: `${v + 1}.${i + 1}`, agents: ["Beta"], titre: `Point ${v + 1}.${i + 1}`, demandes: [] })) })) });
const tache = (s: TodoLigne["s"], t: string, ...etats: ("fait" | "ici" | "a-faire")[]): TodoLigne => ({ cle: t, s, c: ">", t, d: "", fin: "", ...(etats.length ? { etapes: etats.map((etat, i) => ({ etat, titre: `Étape ${i + 1}` })) } : {}) });
const court = (a: Avancement | null) => a && [a.de, a.titre, `${a.fait}/${a.jalons.length}`, a.jalons.map((j) => `${j.titre}:${j.etat}`).join(" ")];

test("un plan en cours passe devant la todo : une étape par vague, faite, à vérifier, en cours ou à faire", () => {
  const suite = [plan("Un", ["verifie"]), plan("Deux", ["verifie", "abandonne"], ["livre", "verifie"], ["verifie", "en-cours"], ["a-faire"], ["abandonne"]), plan("Trois", ["a-faire"])];
  assert.deepEqual(court(avancement(suite, [tache("cours", "Autre", "ici")])), ["plan", "Deux", "2/4", "Lot A:fait Lot B:livre Lot C:ici Lot D:suite"]);
});

test("une seule vague : ses points sont les étapes ; sans point annoncé en cours, on en est au premier qui reste", () => {
  assert.deepEqual(court(avancement([plan("P", ["verifie", "a-faire", "bloque", "abandonne"])], [])), ["plan", "P", "1/3", "Point 1.1:fait Point 1.2:ici Point 1.3:suite"]);
  assert.deepEqual(court(avancement([plan("P", ["verifie", "livre"])], [])), ["plan", "P", "2/2", "Point 1.1:fait Point 1.2:livre"], "tout est livré : il reste à vérifier");
});

test("sans plan en cours, les étapes de la tâche en cours de la todo", () => {
  const lignes = [tache("suite", "Plus tard"), tache("cours", "Chantier", "fait", "ici", "a-faire")];
  assert.deepEqual(court(avancement([plan("Fini", ["verifie", "abandonne"])], lignes)), ["todo", "Chantier", "1/3", "Étape 1:fait Étape 2:ici Étape 3:suite"]);
});

test("rien en cours, ou rien qui se compte : rien ne se montre", () => {
  assert.equal(avancement([], []), null);
  assert.equal(avancement([plan("Vide")], [tache("suite", "Plus tard")]), null);
  assert.equal(avancement([], [tache("cours", "Peindre")]), null, "une tâche sans étapes");
  assert.equal(avancement([], [tache("cours", "Chantier", "fait", "fait")]), null, "un chantier fini");
});
