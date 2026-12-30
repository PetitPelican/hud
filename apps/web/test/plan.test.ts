// La sortie du mode plan à l'écran : ses choix nommés en français, le dangereux caché sauf permission.
import assert from "node:assert/strict";
import { test } from "node:test";
import { planOptions } from "../src/lib/plan.ts";

// Les choix de l'adaptateur Claude 0.119.0, relevés le 22/12/2026.
const OPTIONS = [
  { optionId: "exit-plan-default", name: "Yes, manually approve edits", kind: "allow_once" as const },
  { optionId: "exit-plan-auto", name: "Yes, and use auto mode", kind: "allow_always" as const },
  { optionId: "exit-plan-bypass", name: "Yes, and bypass permissions", kind: "allow_always" as const },
  { optionId: "reject", name: "No, keep planning", kind: "reject_once" as const },
];

test("les choix du plan : en français, chacun le sien ; sans autorisations seulement s'il est permis", () => {
  assert.deepEqual(
    planOptions(OPTIONS, false).map((o) => [o.optionId, o.label]),
    [
      ["exit-plan-default", "Approuver, et valider chaque modification"],
      ["exit-plan-auto", "Approuver, en mode Auto"],
      ["reject", "Continuer à planifier"],
    ],
  );
  const tous = planOptions(OPTIONS, true);
  assert.deepEqual(tous.map((o) => o.optionId), ["exit-plan-default", "exit-plan-auto", "exit-plan-bypass", "reject"]);
  assert.equal(tous.find((o) => o.optionId === "exit-plan-bypass")!.danger, true);
  // Relevé sur l'adaptateur 0.120.1 : ce choix-là s'affichait en anglais.
  assert.equal(planOptions([{ optionId: "exit-plan-accept-edits", name: "Yes, auto-accept edits", kind: "allow_always" }], false)[0]!.label, "Approuver, et accepter les modifications");
  // Un choix inconnu garde le nom que lui donne l'agent.
  assert.deepEqual(planOptions([{ optionId: "neuf", name: "Something new", kind: "allow_once" }], false), [{ optionId: "neuf", name: "Something new", kind: "allow_once", label: "Something new", danger: false }]);
});
