import { test } from "node:test";
import assert from "node:assert/strict";
import type { Plan, PlanEtat } from "../../../packages/protocol/src/plan.ts";
import { agentsDuPlan, decompte, ilYA, incomprises, planEnCours, planFini, quandMaj, vagueEnCours, vieux } from "../src/lib/plan-projet.ts";

const p = (numero: string, etat: PlanEtat, ...agents: string[]) => ({ numero, etat, agents, titre: numero, demandes: [] });
const plan: Plan = {
  titre: "X",
  incomprises: ["a"],
  vagues: [
    { titre: "V1", points: [p("1", "verifie", "Beta"), p("2", "abandonne", "Beta")], incomprises: [] },
    { titre: "V2", points: [p("3", "livre", "Alpha", "Beta"), p("4", "en-cours", "Alpha")], incomprises: ["b"] },
  ],
};

test("le décompte laisse les abandonnés de côté, et un livré n'est pas un vérifié", () => {
  assert.deepEqual(decompte(plan.vagues.flatMap((v) => v.points)), { total: 3, verifie: 1, livre: 1 });
  assert.deepEqual([vagueEnCours(plan), incomprises(plan), agentsDuPlan(plan)], [1, 2, ["Alpha", "Beta"]]);
});

test("on suit le premier plan pas fini ; un plan vide n'est pas fini", () => {
  const fini: Plan = { titre: "F", incomprises: [], vagues: [plan.vagues[0]!] };
  const vide: Plan = { titre: "Vide", incomprises: [], vagues: [] };
  assert.deepEqual([planFini(fini), planFini(plan), planFini(vide)], [true, false, false]);
  assert.deepEqual([planEnCours([fini, plan, vide]), planEnCours([fini, vide, plan]), planEnCours([fini])], [1, 1, -1]);
});

test("la date de mise à jour vient du fichier, et devient orange après deux heures", () => {
  const maj = new Date(2026, 11, 31, 11, 30).getTime();
  assert.equal(quandMaj("2026-12-31 11:30", 5), maj);
  assert.deepEqual([quandMaj("hier", 5), quandMaj(undefined, undefined)], [5, null]);
  const h = 3_600_000;
  assert.deepEqual([vieux(maj, maj + 2 * h), vieux(maj, maj + 2 * h + 1)], [false, true]);
  assert.deepEqual([ilYA(maj, maj), ilYA(maj, maj + 12 * 60_000), ilYA(maj, maj + 3 * h), ilYA(maj, maj + 72 * h)], ["à l'instant", "il y a 12 min", "il y a 3 h", "il y a 3 j"]);
});
