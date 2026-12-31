// Les sous-agents et les commandes en arrière-plan, tels que la barre les dit ; et un geste d'agent rendu lisible.
import assert from "node:assert/strict";
import { test } from "node:test";
import { commandeUtile, compteDiff, gesteEnClair, gestesCaches, lieuDe, lireGeste, resumeGestes, sorteDetail } from "../src/lib/gestes.ts";
import { dureeCourte, etatDit, lignesParallele, premiereLigne, rangeParallele, typeDit } from "../src/lib/parallele.ts";
import type { CommandeVue, SousAgentVu, Tool } from "../src/lib/timeline.ts";

const g = (kind: Tool["kind"], plus: Partial<Tool> = {}): Tool => ({ id: "1", title: "Outil", kind, status: "completed", paths: [], ...plus });
const agent = (id: string, plus: Partial<SousAgentVu> = {}): SousAgentVu => ({ id, title: "Relire " + id, state: "running", startedAt: 1000, gestes: [], ...plus });
const cmd = (id: string, plus: Partial<CommandeVue> = {}): CommandeVue => ({ id, toolCallId: "t", title: "Lancer les essais", command: "npm test", state: "running", suivie: true, startedAt: 2000, ...plus });
const une = (a: SousAgentVu) => lignesParallele({ agents: [a], commandes: [] })[0]!;

test("un fichier se dit par son nom et son dossier, vu de la session", () => {
  const cwd = "C:\\Atelier\\Site";
  assert.deepEqual(lireGeste(g("read", { paths: ["/C:/Atelier/Site/docs/pages/a.html"] }), { cwd }), { ic: "read", titre: "a.html", detail: "docs/pages", lieu: true, ouvre: "/C:/Atelier/Site/docs/pages/a.html" });
  assert.equal(lireGeste(g("edit", { status: "in_progress", paths: ["C:/Atelier/Site/a.html"] }), { cwd }).ouvre, undefined);
  assert.equal(lieuDe("C:/Autre/un/deux/trois/a.md", cwd), "deux/trois");
  // « SiteBis » n'est pas dans « Site ».
  assert.equal(lieuDe("C:/Atelier/SiteBis/x/a.md", cwd), "SiteBis/x");
});

test("une commande dit la description de l'agent, sinon son outil, jamais une intention devinée", () => {
  const c = (command: string, description?: string) => lireGeste(g("execute", { title: command, input: { command, ...(description ? { description } : {}) } }));
  assert.equal(c("npm test", "Lancer les essais").titre, "Lancer les essais");
  assert.deepEqual(c(`cd "C:/a b" && grep -rn "prix total" src`), { ic: "search", titre: "Recherche dans les fichiers", detail: "« prix total »" });
  assert.deepEqual(c("grep -rn prix src"), { ic: "search", titre: "Recherche dans les fichiers" });
  assert.equal(c("PYTHONUTF8=1 python - <<'E'\nprint(1)\nE").titre, "Script Python");
  assert.equal(c("git status --short").titre, "Git status");
  assert.equal(c("npm run build\nautre").titre, "npm run build");
  assert.equal(commandeUtile("cd /x; A=1 B=2 ls"), "ls");
});

test("les outils branchés ont un nom lisible", () => {
  assert.deepEqual(lireGeste(g("other", { title: "mcp__cockpit__send_message", input: { to: "42", message: "Bonjour" } }), { nom: () => "QA" }), { ic: "message", titre: "Message envoyé à QA", detail: "Bonjour" });
  assert.equal(lireGeste(g("other", { title: "cockpit: send_message", input: { to: "42" } })).titre, "Message envoyé");
  assert.equal(lireGeste(g("other", { title: "cockpit:list_agents" })).titre, "List agents");
  assert.equal(lireGeste(g("fetch", { title: "x", input: { url: "https://exemple.fr/a" } })).detail, "exemple.fr/a");
});

test("le geste du moment se dit au présent", () => {
  assert.equal(gesteEnClair(g("read", { paths: ["C:/a/offres.html"] })), "Lit offres.html");
  assert.equal(gesteEnClair(g("edit", { paths: ["C:/a/offres.html"] })), "Écrit offres.html");
  assert.equal(gesteEnClair(g("search", { input: { pattern: "prix" } })), "Recherche dans les fichiers : « prix »");
});

test("le résumé compte les gestes, les échecs à part ; au-delà de neuf, les huit derniers", () => {
  assert.deepEqual(resumeGestes([g("read", { paths: ["a"] }), g("read", { paths: ["b"], status: "failed" }), g("execute", { title: "grep x" })]), { parts: ["2 fichiers lus", "1 commande"], echecs: 1, enCours: false });
  assert.deepEqual([9, 10, 20].map((n) => gestesCaches(n, false)), [0, 2, 12]);
  assert.equal(gestesCaches(20, true), 0);
  assert.deepEqual(compteDiff({ oldText: "a\nb\nc", newText: "a\nx\ny\nc" }), { plus: 2, moins: 1 });
  assert.deepEqual(compteDiff({ oldText: null, newText: "a\nb" }), { plus: 2, moins: 0 });
  assert.equal(sorteDetail(g("read", { output: "x" })), null);
  assert.equal(sorteDetail(g("edit", { coupe: { diff: 3 } })), "diff");
});

test("chaque état d'un sous-agent a sa phrase", () => {
  assert.equal(une(agent("a")).dit, "Démarre");
  assert.equal(une(agent("a", { gestes: [g("read", { paths: ["C:/a/lu.md"] })] })).dit, "Lit lu.md");
  assert.deepEqual([une(agent("a", { state: "waiting" }))].map((l) => [l.etat, l.dit, l.ton]), [["travail", "Attend ton accord", "accent"]]);
  assert.deepEqual([une(agent("a", { state: "failed" }))].map((l) => [l.etat, l.dit, l.ton]), [["echec", "Arrêté sur une erreur", "bad"]]);
  assert.equal(une(agent("a", { state: "failed", error: "Limite atteinte\ntrace" })).dit, "Limite atteinte");
  assert.equal(une(agent("a", { state: "cancelled", parToi: true })).dit, "Arrêté par toi");
  assert.equal(une(agent("a", { state: "lost" })).dit, "Arrêté avec l'agent");
  assert.equal(une(agent("a", { state: "done", result: "\n## **Trois** pages [ici](x)\n- suite" })).dit, "Trois pages ici");
  assert.equal(premiereLigne("---\n| a |\n"), "| a |");
});

test("une commande que personne ne suit n'est jamais dite au travail, et ne compte pas", () => {
  const l = lignesParallele({ agents: [agent("a")], commandes: [cmd("c", { suivie: false }), cmd("d", { startedAt: 3000 })] });
  assert.deepEqual(l.map((x) => [x.id, x.etat]), [["a", "travail"], ["c", "inconnu"], ["d", "travail"]]);
  assert.equal(rangeParallele(l).auTravail, 2);
  assert.equal(etatDit(l[1]!, 722_000), "Lancée il y a 12 min");
  assert.equal(lignesParallele({ agents: [], commandes: [cmd("c", { state: "failed", code: 1 })] })[0]!.dit, "Échec, code 1");
  assert.equal(lignesParallele({ agents: [], commandes: [cmd("c", { surveillance: true })] })[0]!.dit, "Surveillance");
  assert.ok(l.every((x) => x.sorte === "agent" || !x.arretable), "un service d'avant ne sait pas l'arrêter");
  const une = (o: object) => lignesParallele({ agents: [], commandes: [cmd("c", { arretable: true, ...o })] })[0]!;
  assert.equal(une({}).arretable, true);
  assert.deepEqual([une({ state: "cancelled", parToi: true })].map((x) => [x.arretable, x.dit]), [[false, "Arrêtée par toi"]]);
});

test("au travail et en échec devant, les finis ensuite, les effacés nulle part", () => {
  const r = rangeParallele(lignesParallele({ agents: [agent("a", { state: "done" }), agent("b"), agent("c", { state: "failed" }), agent("d", { state: "done", efface: true })], commandes: [cmd("arretee", { state: "cancelled" }), cmd("perdue", { state: "lost" })] }));
  assert.deepEqual([r.devant.map((x) => x.id), r.finis.map((x) => x.id).sort()], [["b", "c"], ["a", "arretee", "perdue"]]);
});

test("le modèle qui répond et l'effort, dans les mots de la saisie ; rien quand on ne les connaît pas", () => {
  const dit = (o: object) => (({ modele, effort }) => [modele, effort])(une(agent("a", o)));
  assert.deepEqual(dit({ model: "Opus 5.6", effort: "high" }), ["Opus 5.6", "Élevé"]);
  assert.deepEqual(dit({}), ["", ""]);
});

test("les durées et le type", () => {
  assert.deepEqual([-5000, 45_000, 185_000, 3_900_000].map(dureeCourte), ["0 s", "45 s", "3 min", "1 h 05"]);
  assert.deepEqual(["Explore", "Plan", "general-purpose", "relecteur", undefined].map(typeDit), ["recherche", "plan", "", "relecteur", ""]);
  assert.equal(etatDit(une(agent("a", { state: "done", endedAt: 181_000 })), 0, "Explore"), "Fini en 3 min, recherche");
  assert.equal(etatDit(une(agent("a", { state: "cancelled", endedAt: 31_000 })), 0), "Arrêté après 30 s");
  assert.equal(etatDit(une(agent("a", { state: "cancelled", parToi: true, endedAt: 3_000 })), 0, "Explore"), "Arrêté par toi après 2 s");
});
