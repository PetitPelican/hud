// De ce que dit un agent à ce que l'écran montre : la liste de tâches, les
// commandes « / », les réglages, le message proposé. Fonctions pures, sans agent.
import assert from "node:assert/strict";
import { test } from "node:test";
import { commandsOf, exitPlan, fromUpdate, permissionDescription, permissionOptions, permissionDetail, permissionDiffs, permissionParams, readConfig, estRefusDeQuota, isQuotaLimitMessage } from "../src/normalize.ts";

const types = (u: unknown) => fromUpdate(u).map((d) => d.type);

test("la liste de tâches d'Antigravity se reconnaît à son outil, pas à la forme de ses arguments", () => {
  const steps = [{ title: "Lire", status: "done" }];
  const appel = (patch: object) => ({ sessionUpdate: "tool_call", toolCallId: "t", title: "Run", kind: "other", status: "in_progress", ...patch });
  assert.deepEqual(fromUpdate(appel({ name: "update_steps", rawInput: { steps } })), [{ type: "plan", payload: { entries: [{ title: "Lire", status: "completed" }] } }]);
  // Les arguments sous leur autre nom.
  assert.deepEqual(types(appel({ name: "update_steps", args: { steps } })), ["plan"]);
  // Sa mise à jour aussi : elle redit la liste.
  assert.deepEqual(types({ ...appel({ name: "update_steps", rawInput: { steps } }), sessionUpdate: "tool_call_update" }), ["plan"]);
  // Un autre outil qui aurait des « steps » reste un outil.
  assert.deepEqual(types(appel({ name: "run_pipeline", rawInput: { steps } })), ["tool_use_start"]);
  // Une liste vide ou illisible : rien à montrer en liste, l'appel reste un outil ordinaire.
  assert.deepEqual(types(appel({ name: "update_steps", rawInput: { steps: [] } })), ["tool_use_start"]);
  assert.deepEqual(types(appel({ name: "update_steps", rawInput: { steps: [{ status: "done" }] } })), ["tool_use_start"]);
  assert.deepEqual(types(appel({ name: "update_steps", rawInput: {} })), ["tool_use_start"]);
});

test("la liste de tâches du protocole : ses lignes, ses états, et son retrait", () => {
  assert.deepEqual(fromUpdate({ sessionUpdate: "plan", entries: [{ content: " Cadrer ", status: "completed" }, { content: "Suite", status: "nouveau" }, { content: "", status: "pending" }] }), [
    { type: "plan", payload: { entries: [{ title: "Cadrer", status: "completed" }, { title: "Suite", status: "pending" }] } },
  ]);
  assert.deepEqual(fromUpdate({ sessionUpdate: "plan", entries: [] }), [{ type: "plan", payload: { entries: [] } }]);
  assert.deepEqual(fromUpdate({ sessionUpdate: "plan" }), []);
  // Jamais plus de cent lignes, ni de titre sans fin.
  const longue = fromUpdate({ sessionUpdate: "plan", entries: Array.from({ length: 150 }, () => ({ content: "x".repeat(900), status: "pending" })) })[0]!.payload as any;
  assert.equal(longue.entries.length, 100);
  assert.equal(longue.entries[0].title.length, 500);
});

test("le message proposé par l'agent : son texte, ou vide quand il le retire", () => {
  const dit = (suggestions: unknown) => fromUpdate({ sessionUpdate: "prompt_suggestions_update", suggestions });
  assert.deepEqual(dit([{ prompt: [{ type: "text", text: " Lance " }, { type: "text", text: "les tests " }] }]), [{ type: "suggestion", payload: { text: "Lance les tests" } }]);
  assert.deepEqual(dit([]), [{ type: "suggestion", payload: { text: "" } }]);
  assert.deepEqual(dit("illisible"), []);
});

test("les commandes « / » : un nom propre chacune, sans doublon, avec ce qu'elles attendent", () => {
  const lire = (availableCommands: unknown) => commandsOf({ sessionUpdate: "available_commands_update", availableCommands });
  assert.deepEqual(lire([{ name: "goal", description: " Finir. ", input: { hint: " le but " } }, { name: "//compact" }, { name: "goal", description: "redite" }, { name: "deux mots" }, { name: "  " }, { description: "sans nom" }, { name: "x".repeat(81) }]), [
    { name: "goal", description: "Finir.", hint: "le but" },
    { name: "compact" },
  ]);
  assert.deepEqual(lire([]), []); // l'agent n'en a plus : la liste se vide
  assert.equal(lire("illisible"), null);
  assert.equal(commandsOf({ sessionUpdate: "plan", availableCommands: [] }), null);
  assert.equal(commandsOf(null), null);
});

test("les réglages : le modèle à part, le mode jamais, une bascule en deux choix, rien pour un choix unique", () => {
  const cfg = readConfig([
    { id: "thought_level", name: "Thinking Level", category: "thought_level", type: "select", currentValue: "high", options: [{ value: "low", name: "Low" }, { value: "high", name: "High", description: "plus lent" }] },
    { id: "model", name: "Model", category: "model", type: "select", currentValue: "g4", options: [{ value: "g4", name: "Gemini 4" }] },
    { id: "autre-modele", category: "model", type: "select", currentValue: "x", options: [{ value: "x", name: "X" }] },
    { id: "mode", name: "Mode", category: "mode", type: "select", currentValue: "default", options: [{ value: "default", name: "Default" }, { value: "plan", name: "Plan" }] },
    { id: "permissions", category: "mode", type: "select", currentValue: "a", options: [{ value: "a", name: "A" }, { value: "b", name: "B" }] },
    { id: "fast", name: "Fast mode", type: "boolean", currentValue: true },
    { id: "casse", name: "Cassé", type: "boolean", currentValue: "on" },
    { id: "seul", name: "Seul", type: "select", currentValue: "x", options: [{ value: "x", name: "X" }] },
    { id: "langue", name: "Langue", type: "select", currentValue: "fr", options: [{ group: "g", name: "Europe", options: [{ value: "fr", name: "Français" }, { value: "de" }] }] },
    { id: "", name: "sans identifiant", type: "select", currentValue: "a", options: [{ value: "a" }, { value: "b" }] },
    null,
  ]);
  // Le premier modèle annoncé fait foi.
  assert.deepEqual(cfg.model, { option: "model", choices: [{ id: "g4", name: "Gemini 4" }], value: "g4" });
  assert.deepEqual(cfg.booleans, ["fast"]);
  assert.deepEqual(cfg.options, [
    { id: "thought_level", name: "Effort", value: "high", choices: [{ id: "low", name: "Low" }, { id: "high", name: "High", description: "plus lent" }] },
    { id: "fast", name: "Mode rapide", value: "true", choices: [{ id: "true", name: "activé" }, { id: "false", name: "désactivé" }] },
    // Un réglage inconnu garde le nom de l'agent ; ses groupes sont aplatis, une valeur sans nom se nomme d'elle-même.
    { id: "langue", name: "Langue", value: "fr", choices: [{ id: "fr", name: "Français" }, { id: "de", name: "de" }] },
  ]);
  // L'effort de réflexion se reconnaît à sa catégorie, quel que soit son identifiant.
  assert.equal(cfg.effort, "thought_level");
  assert.deepEqual(readConfig("illisible"), { model: null, options: [], booleans: [], effort: null });
});

test("Antigravity : statut skipped dans update_steps, chemins dans rawInput sans locations et détail des permissions", () => {
  const plan = fromUpdate({
    sessionUpdate: "tool_call",
    toolCallId: "t-steps",
    name: "update_steps",
    rawInput: { steps: [{ title: "Fait", status: "done" }, { title: "Sauté", status: "skipped" }, { title: "Reste", status: "pending" }] },
  });
  assert.deepEqual(plan, [
    { type: "plan", payload: { entries: [{ title: "Fait", status: "completed" }, { title: "Sauté", status: "completed" }, { title: "Reste", status: "pending" }] } },
  ]);

  // Sans `locations`, le chemin d'une écriture Antigravity (`Path` ou `TargetFile`) est tout de même extrait (sert aussi à l'onglet Pages).
  const w = fromUpdate({ sessionUpdate: "tool_call", toolCallId: "t-w", name: "write_file", kind: "edit", status: "completed", rawInput: { Path: "rapport.html", Content: "<p>ok</p>" } });
  assert.deepEqual((w[0]!.payload as any).paths, ["rapport.html"]);
  const w2 = fromUpdate({ sessionUpdate: "tool_call", toolCallId: "t-w2", name: "write_to_file", kind: "edit", status: "completed", rawInput: { TargetFile: "b.html" } });
  assert.deepEqual((w2[0]!.payload as any).paths, ["b.html"]);

  assert.equal(permissionDetail({ rawInput: { TargetFile: "x.ts" } }), "x.ts");
  assert.equal(permissionDetail({ rawInput: { AbsolutePath: "/tmp/a.txt" } }), "/tmp/a.txt");
  assert.equal(permissionDetail({ rawInput: { DirectoryPath: "src/" } }), "src/");
  assert.equal(permissionDetail({ rawInput: { SearchPath: "apps/" } }), "apps/");
});

// La demande de sortie du mode plan, telle que l'adaptateur Claude 0.119.0 l'envoie (relevée le 22/12/2026).
const SORTIE_PLAN = {
  toolCallId: "toolu_015fDz2JnMaZxFVr1wHinEZb",
  name: "ExitPlanMode",
  status: "pending",
  title: "Approve Plan",
  kind: "switch_mode",
  rawInput: {
    plan: "# Plan : créer bonjour.txt\n\n1. **Contexte** : créer `bonjour.txt`.\n",
    planFilePath: "C:\\Users\\moi\\.claude\\plans\\pr-pare-un-plan-tr-s-memoized-wreath.md",
  },
};

test("la sortie du mode plan : le plan se reconnaît, avec son titre et son fichier", () => {
  assert.deepEqual(exitPlan(SORTIE_PLAN), {
    title: "Plan : créer bonjour.txt",
    path: "C:\\Users\\moi\\.claude\\plans\\pr-pare-un-plan-tr-s-memoized-wreath.md",
    content: "# Plan : créer bonjour.txt\n\n1. **Contexte** : créer `bonjour.txt`.\n",
  });
  // Sans fichier (Claude Code plus ancien) : le texte suffit ; sans titre, « Plan ».
  assert.deepEqual(exitPlan({ name: "ExitPlanMode", rawInput: { plan: "Faire A, puis B." } }), { title: "Plan", content: "Faire A, puis B." });
  // Tout autre outil, ou un plan vide : rien.
  assert.equal(exitPlan({ name: "Write", rawInput: { plan: "x", file_path: "a" } }), null);
  assert.equal(exitPlan({ name: "ExitPlanMode", rawInput: { plan: "  " } }), null);
  assert.equal(exitPlan(null), null);
});

test("une demande d'autorisation porte l'explication, les lignes changées, ou les paramètres d'un outil inconnu", () => {
  assert.equal(permissionDescription({ rawInput: { command: "npm test", description: " Lancer\n les essais " } }), "Lancer les essais");
  assert.equal(permissionDescription({ rawInput: { command: "npm test" } }), undefined);
  // Ce que l'agent joint l'emporte ; sinon, son appel est relu : Edit, MultiEdit, Write.
  assert.deepEqual(permissionDiffs({ content: [{ type: "diff", path: "a", oldText: "x", newText: "y" }], rawInput: { file_path: "a", old_string: "?", new_string: "?" } }), [{ path: "a", oldText: "x", newText: "y" }]);
  assert.deepEqual(permissionDiffs({ rawInput: { file_path: "a", old_string: "x", new_string: "" } }), [{ path: "a", oldText: "x", newText: "" }]);
  assert.equal(permissionDiffs({ rawInput: { file_path: "a", edits: [{ old_string: "1", new_string: "2" }, { old_string: "3", new_string: "4" }] } }).length, 2);
  assert.deepEqual(permissionDiffs({ rawInput: { file_path: "a", content: "neuf" } }), [{ path: "a", oldText: null, newText: "neuf" }]);
  assert.deepEqual(permissionDiffs({ rawInput: { file_path: "a" } }), []);
  const long = permissionDiffs({ rawInput: { file_path: "a", content: "x".repeat(30_000) } })[0]!;
  assert.deepEqual([long.newText.length, long.coupe], [20_000, true], "coupé, et dit");
  assert.match(permissionParams({ rawInput: { projet: "A", titre: "b" } })!, /"projet": "A"/);
  assert.equal(permissionParams({ rawInput: {} }), undefined);
});

test("un « toujours » que Claude ne sait plus nommer ne se propose pas ; les autres choix restent", () => {
  const o = (optionId: string, name: string, kind: string) => ({ optionId, name, kind });
  const ids = (nom: string) => permissionOptions([o("allow-once", "Yes", "allow_once"), o("allow-with-updates", nom, "allow_always"), o("reject", "No", "reject_once")]).map((x) => x.optionId);
  assert.deepEqual(ids("Yes, and don't ask again for similar commands"), ["allow-once", "reject"]);
  assert.deepEqual(ids("Yes, and allow access to docs/ and similar commands"), ["allow-once", "reject"]);
  assert.deepEqual(ids("Yes, and don't ask again for git push commands"), ["allow-once", "allow-with-updates", "reject"]);
});

test("une mise à jour d'outil porte l'entrée complète, sans le texte des fichiers", () => {
  const [u] = fromUpdate({ sessionUpdate: "tool_call_update", toolCallId: "t", rawInput: { command: "npm test", description: "Lancer les essais", content: "x", new_string: "y" } });
  assert.deepEqual((u!.payload as { input?: unknown }).input, { command: "npm test", description: "Lancer les essais" });
  assert.equal((fromUpdate({ sessionUpdate: "tool_call_update", toolCallId: "t", rawInput: {}, status: "completed" })[0]!.payload as { input?: unknown }).input, undefined);
});

test("un refus du forfait se reconnaît à la phrase du moteur, jamais à un mot de la réponse de l'agent", () => {
  // Les phrases reçues pour de vrai de Claude, puis celles des autres moteurs.
  for (const m of ["You've hit your 5-hour limit · resets 3:40pm (Europe/Paris)", "Internal error: You've hit your 5-hour limit · resets 3:40am (Europe/Paris)", "You've hit your session limit · resets 1pm", "RESOURCE_EXHAUSTED: You've hit your quota limit", "Claude AI usage limit reached"]) {
    assert.equal(estRefusDeQuota(m), true, m);
    assert.equal(isQuotaLimitMessage(m), true, m);
  }
  for (const m of ["Le quota est corrigé, la jauge suit son compte.", "L'API répond 429 : j'ajoute une attente.", "Le rate limit est maintenant de 10 par minute.", "Bonjour, reçu : quota 80", "Réglé : « You've hit your 5-hour limit » s'affiche en français."]) assert.equal(estRefusDeQuota(m), false, m);
});
