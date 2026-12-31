// Les réglages sous la saisie : modèle, effort et mode, chacun son menu, en français.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedModel, costly, defaultEffortLabel, effortName, isEffort, isOrchestrator, modeLabel, modelKeys, splitModels, toggle, modesDuMenu } from "../src/lib/reglages.ts";

// Ce que l'adaptateur de Claude annonce (relevé sur une vraie session).
const MODELS = [
  { id: "default", name: "Default (recommended)", description: "Fable 5.2" },
  { id: "opus", name: "Opus 5.5" },
  { id: "fable", name: "Fable 5.2" },
  { id: "sonnet", name: "Sonnet 5.5" },
  { id: "haiku", name: "Haiku 5.5" },
  { id: "claude-opus-5", name: "Opus 5" },
  { id: "claude-sonnet-5", name: "Sonnet 5" },
];

test("les modèles : « par défaut » est une étiquette sur celui qu'il désigne, quatre d'emblée, les autres à part", () => {
  const s = splitModels(MODELS, "opus");
  assert.deepEqual(s.primary.map((m) => m.id), ["opus", "fable", "sonnet", "haiku"]);
  assert.deepEqual(s.more.map((m) => m.id), ["claude-opus-5", "claude-sonnet-5"]);
  assert.equal(s.byDefault, "fable");
  assert.equal(s.label, "Opus 5.5");
  // Réglé sur « par défaut » : le bouton dit le vrai modèle, et c'est lui qui est coché.
  const d = splitModels(MODELS, "default");
  assert.equal(d.label, "Fable 5.2");
  assert.equal(checkedModel("default", d.byDefault), "fable");
  assert.equal(checkedModel("opus", d.byDefault), "opus");
  // Sans désignation lisible : « Par défaut », rien de coché.
  const n = splitModels([{ id: "default", name: "Default" }, { id: "a", name: "A" }], "default");
  assert.equal(n.label, "Par défaut");
  assert.equal(n.byDefault, null);
  // Un modèle inconnu de la liste garde son identifiant ; rien choisi, pas d'étiquette.
  assert.equal(splitModels(MODELS, "mystere").label, "mystere");
  assert.equal(splitModels(MODELS, null).label, null);
});

test("l'effort : reconnu chez les deux agents, ses niveaux en français", () => {
  assert.ok(isEffort({ id: "effort", name: "Effort" }));
  assert.ok(isEffort({ id: "thought_level", name: "Thinking Level" }));
  assert.ok(isEffort({ id: "x", name: "Thinking Level" }));
  assert.ok(!isEffort({ id: "fast", name: "Mode rapide" }));
  assert.deepEqual(
    ["default", "low", "medium", "high", "xhigh", "max"].map((id) => effortName({ id, name: id })),
    ["Par défaut", "Faible", "Moyen", "Élevé", "Extra", "Max"],
  );
  assert.equal(effortName({ id: "bas", name: "Bas" }), "Bas"); // inconnu : le nom de l'agent
  // « Par défaut » dit l'effort que l'agent a vraiment pris au dernier tour, sinon qu'on le saura au premier
  assert.equal(defaultEffortLabel("high"), "Par défaut (Élevé)");
  assert.equal(defaultEffortLabel("XHigh"), "Par défaut (Extra)");
  assert.equal(defaultEffortLabel(null), "Par défaut (connu après le premier message)");
  assert.ok(costly({ id: "max", name: "Max" }));
  assert.ok(costly({ id: "xhigh", name: "Extra" }));
  assert.ok(!costly({ id: "high", name: "High" }));
  assert.ok(isOrchestrator({ id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" }));
  assert.ok(!isOrchestrator({ id: "gemini-4-neon", name: "Gemini 4 Neon" }));
});

test("les modes : nommés et décrits en français, le dangereux signalé, l'inconnu tel que dit", () => {
  assert.equal(modeLabel({ id: "default", name: "Manual" }).name, "Manual");
  assert.equal(modeLabel({ id: "acceptEdits", name: "Accept edits" }).name, "Accept edits");
  assert.equal(modeLabel({ id: "accept-edits", name: "Accept edits" }).name, "Accept edits");
  assert.equal(modeLabel({ id: "dont-ask", name: "Don't ask" }).name, "Don't ask");
  assert.ok(modeLabel({ id: "bypassPermissions", name: "Bypass" }).danger);
  assert.ok(modeLabel({ id: "bypass-permissions", name: "Bypass" }).danger);
  assert.ok(!modeLabel({ id: "auto", name: "Auto" }).danger);
  assert.deepEqual(modeLabel({ id: "planning", name: "Planification", description: "réfléchit" }), { name: "Planification", description: "réfléchit", danger: false });
  assert.deepEqual(modeLabel({ id: "x", name: "X" }), { name: "X", description: null, danger: false });
});

test("un réglage marche/arrêt devient un interrupteur ; les autres restent des choix", () => {
  assert.deepEqual(toggle({ id: "fast", name: "Mode rapide", value: "off", choices: [{ id: "off", name: "Off" }, { id: "on", name: "On" }] }), { on: "on", off: "off" });
  assert.deepEqual(toggle({ id: "b", name: "B", value: "false", choices: [{ id: "true", name: "Oui" }, { id: "false", name: "Non" }] }), { on: "true", off: "false" });
  assert.equal(toggle({ id: "seul", name: "Seul", value: "x", choices: [{ id: "x", name: "X" }] }), null);
  assert.equal(toggle({ id: "t", name: "T", value: "a", choices: [{ id: "a", name: "A" }, { id: "b", name: "B" }] }), null);
});

test("les chiffres du menu des modèles : comme l'app Claude, le modèle coché n'en a pas", () => {
  const s = splitModels(MODELS, "opus");
  const keys = modelKeys(s.primary, checkedModel("opus", s.byDefault));
  assert.deepEqual([...keys], [["fable", 1], ["sonnet", 2], ["haiku", 3]]);
  // Rien de coché : tous numérotés dans l'ordre.
  assert.deepEqual([...modelKeys(s.primary, null)].map(([, n]) => n), [1, 2, 3, 4]);
  // Au-delà de 9, plus de chiffre.
  const many = Array.from({ length: 12 }, (_, i) => ({ id: "m" + i, name: "M" + i }));
  assert.equal(modelKeys(many, null).size, 9);
});

test("interrupteur éteint, le menu retire le mode dangereux et dit lequel ; allumé ou en cours, il le montre", () => {
  const modes = [{ id: "default", name: "Manual" }, { id: "bypassPermissions", name: "Bypass" }];
  const lu = (courant: string, permis: boolean) => {
    const r = modesDuMenu(modes, courant, permis);
    return [r.montres.map((m) => m.id), r.masques];
  };
  assert.deepEqual(lu("default", false), [["default"], ["Bypass permissions"]]);
  assert.deepEqual(lu("default", true), [["default", "bypassPermissions"], []]);
  assert.deepEqual(lu("bypassPermissions", false), [["default", "bypassPermissions"], []]);
});
