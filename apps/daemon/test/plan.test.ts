// Le plan d'un projet : ce qui se lit, ce qui se signale, et jusqu'où HUD va le chercher.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { corbeilleFactice } from "../src/corbeille.ts";
import { deplacerPlan, lirePlan, lirePlans, retirerPlan } from "../src/plan-lecture.ts";
import { ordonnerPlans, supprimerPlan, vuePlan } from "../src/plan.ts";
import { NotesTodo } from "../src/todo-notes.ts";
import { Store } from "../src/store.ts";

const EXEMPLE = `# Plan — Refonte de l'accueil
> maj : 2026-12-31 11:30
> responsable : Agent Alpha
> depot : organisation/depot
> branche : dev

## Vague 1 — Le socle
- [x] 1.1 (Beta) Les copies se rejouent
      demande → 101
      preuve → rejouées, 0 écart
- [~] 1.2 (Gamma) L'écran d'accueil s'ouvre sans réseau
      demande → 104, 105

## Vague 2 — L'offre
- [>] 2.1 (Beta) Les droits de l'offre dans la base
- [!] 2.2 (Delta, Beta) La page des tarifs
      bloqué → Beta : attend les droits de 2.1
      couleur → bleu
- [ ] 2.3 (Gamma) Le message quand la limite est atteinte
      attend → Camille : valider le texte
`;

test("le plan d'exemple : 2 vagues, 5 points, 1 vérifié, 1 livré, 1 bloqué, 1 qui attend l'humain", () => {
  const p = lirePlan(EXEMPLE);
  const points = p.vagues.flatMap((v) => v.points);
  assert.deepEqual([p.titre, p.maj, p.responsable, p.depot, p.branche], ["Refonte de l'accueil", "2026-12-31 11:30", "Agent Alpha", "organisation/depot", "dev"]);
  assert.deepEqual([p.vagues.length, points.length], [2, 5]);
  const nb = (e: string) => points.filter((x) => x.etat === e).length;
  assert.deepEqual([nb("verifie"), nb("livre"), nb("bloque"), points.filter((x) => x.attend).length], [1, 1, 1, 1]);
  assert.deepEqual([points[1]!.demandes, points[3]!.agents, points[3]!.bloque, points[4]!.attend], [[104, 105], ["Delta", "Beta"], { qui: "Beta", pourquoi: "attend les droits de 2.1" }, "valider le texte"]);
  // Un champ inconnu s'ignore : il n'est pas une ligne illisible.
  assert.deepEqual([p.incomprises, ...p.vagues.map((v) => v.incomprises)], [[], [], []]);
});

test("une ligne mal formée, un numéro déjà pris ou une adresse libre restent visibles", () => {
  const p = lirePlan(`# Plan — X\n> depot : https://exemple.fr/a\n## V\n- [?] 1.1 (Beta) Marque inconnue\n- [x] 1.2 (Beta) Bon\n- [x] 1.2 (Beta) Doublon\nphrase perdue\r\n- [ ] 1.3 (Beta) <img src=x onerror=alert(1)>\n`);
  assert.equal(p.depot, undefined);
  assert.deepEqual(p.incomprises, ["> depot : https://exemple.fr/a"]);
  assert.deepEqual(p.vagues[0]!.incomprises, ["- [?] 1.1 (Beta) Marque inconnue", "- [x] 1.2 (Beta) Doublon", "phrase perdue"]);
  assert.deepEqual(p.vagues[0]!.points.map((x) => x.titre), ["Bon", "<img src=x onerror=alert(1)>"]);
});

test("« attend » qui nomme un agent du plan n'attend rien de l'humain", () => {
  const p = lirePlan("## V\n- [ ] 1 (Beta) Un\n  attend → Gamma : finir\n- [ ] 2 (Gamma) Deux\n");
  assert.equal(p.vagues[0]!.points[0]!.attend, undefined);
});

test("un agent voit son plan ; sans plan à lui, ses seuls points dans celui de l'équipe ; rien hors des dossiers autorisés", (t) => {
  const racine = mkdtempSync(join(tmpdir(), "hud-plan-"));
  t.after(() => rmSync(racine, { recursive: true, force: true }));
  const agent = (n: string) => join(racine, "projet", "agents", n);
  for (const n of ["alpha", "beta", "gamma"]) mkdirSync(agent(n), { recursive: true });
  const s = (n: string) => ({ id: n, cwd: agent(n) });
  assert.deepEqual(vuePlan(s("beta"), [racine]), { plans: [], cle: null, plan: null });
  writeFileSync(join(agent("alpha"), "plan.md"), EXEMPLE);
  assert.equal(vuePlan(s("alpha"), [racine]).plan!.vagues.flatMap((v) => v.points).length, 5, "celui qui le tient le voit en entier");
  const part = vuePlan(s("beta"), [racine]);
  assert.equal(part.plan!.titre, "Refonte de l'accueil");
  assert.deepEqual(part.plan!.vagues.map((v) => v.points.map((p) => p.numero)), [["1.1"], ["2.1", "2.2"]]);
  assert.equal(part.empreinte, undefined, "le plan d'un autre se lit, sans plus");
  mkdirSync(agent("omega"));
  assert.deepEqual(vuePlan(s("omega"), [racine]), { plans: [], cle: null, plan: null }, "rien pour lui, pas d'onglet");
  writeFileSync(join(agent("beta"), "plan.md"), "# Plan — Autre\n");
  assert.deepEqual(vuePlan(s("beta"), [racine]).plans.map((p) => p.cle), ["beta"]);
  assert.match(vuePlan(s("beta"), [racine], "alpha").erreur!, /n'existe plus/);
  // Une clé n'est jamais un chemin ; un plan disparu se dit.
  assert.match(vuePlan(s("beta"), [racine], "../../secret").erreur!, /n'existe plus/);
  assert.throws(() => vuePlan(s("beta"), [join(racine, "ailleurs")]), /hors des dossiers autorisés/);
});

const TROIS = "note d'avant\n# Plan — Un\n> maj : 2026-12-31 11:30\n\n## V\n- [x] 1.1 (Beta) Fait\n\n# Plan — Deux\n## V\n- [ ] 1.1 (Beta) À faire\n### détail\n# Trois\n## V\n- [ ] 1 (Beta) Plus tard";

test("plusieurs plans dans un fichier : chacun ses vagues et ses numéros, dans l'ordre du fichier", () => {
  const l = lirePlans(TROIS);
  assert.deepEqual(l.map((p) => p.titre), ["Un", "Deux", "Trois"]);
  assert.deepEqual(l.map((p) => p.vagues[0]!.points.map((x) => x.numero)), [["1.1"], ["1.1"], ["1"]]);
  assert.deepEqual([l[0]!.incomprises, l[1]!.vagues[0]!.incomprises], [["note d'avant"], ["### détail"]]);
  assert.deepEqual(lirePlans(EXEMPLE), [lirePlan(EXEMPLE)], "un seul plan se lit comme avant");
  assert.equal(lirePlans("## V\n- [ ] 1 (Beta) Sans titre\n").length, 1);
});

test("changer l'ordre déplace un plan entier sans perdre une ligne", () => {
  const neuf = deplacerPlan(TROIS, 2, 0)!;
  assert.deepEqual(lirePlans(neuf).map((p) => p.titre), ["Trois", "Un", "Deux"]);
  const pleines = (t: string) => t.split(/\r?\n/).filter((x) => x.trim()).sort();
  assert.deepEqual(pleines(neuf), pleines(TROIS));
  assert.ok(neuf.startsWith("note d'avant\n# Trois\n"));
  assert.equal(deplacerPlan(TROIS, 1, 1), TROIS);
  assert.equal(deplacerPlan(TROIS, 0, 3), null);
  const windows = "\uFEFF" + TROIS.replace("note d'avant\n", "").replaceAll("\n", "\r\n") + "\r\n";
  const tourne = deplacerPlan(windows, 0, 1)!;
  assert.ok(tourne.startsWith("\uFEFF# Plan — Deux\r\n") && tourne.endsWith("\r\n") && !/[^\r]\n/.test(tourne));
  assert.deepEqual(lirePlans(tourne).map((p) => p.titre), ["Deux", "Un", "Trois"]);
});

test("l'humain réordonne : le fichier change et l'agent l'apprend ; un fichier qui a bougé est laissé tel quel", (t) => {
  const racine = mkdtempSync(join(tmpdir(), "hud-plans-"));
  const store = new Store(":memory:");
  t.after(() => (store.close(), rmSync(racine, { recursive: true, force: true })));
  const notes = new NotesTodo(store);
  const f = join(racine, "plan.md");
  writeFileSync(f, TROIS);
  const s = { id: "s1", cwd: racine };
  const vue = vuePlan(s, [racine]);
  const ordre = { cle: vue.cle!, empreinte: vue.empreinte!, de: 1, vers: 0 };
  assert.deepEqual(ordonnerPlans(s, [racine], notes, ordre).suite!.map((p) => p.titre), ["Deux", "Un", "Trois"]);
  assert.match(notes.bloc("s1")!.texte, /« Deux » passe en 1/);
  const garde = readFileSync(f, "utf8");
  assert.throws(() => ordonnerPlans(s, [racine], notes, ordre), /vient de changer son plan/);
  assert.throws(() => ordonnerPlans(s, [racine], notes, { ...ordre, cle: "../ailleurs" }), /n'existe plus/);
  assert.equal(readFileSync(f, "utf8"), garde);
});

test("supprimer un plan : il part à la Corbeille, les autres ne bougent pas d'un mot, l'agent l'apprend", async (t) => {
  const racine = mkdtempSync(join(tmpdir(), "hud-plans-"));
  const jetes = mkdtempSync(join(tmpdir(), "hud-jetes-"));
  const store = new Store(":memory:");
  t.after(() => (store.close(), [racine, jetes].forEach((d) => rmSync(d, { recursive: true, force: true }))));
  const notes = new NotesTodo(store);
  const f = join(racine, "plan.md");
  writeFileSync(f, TROIS);
  const s = { id: "s1", cwd: racine };
  const demande = (place: number) => ({ cle: vuePlan(s, [racine]).cle!, empreinte: vuePlan(s, [racine]).empreinte!, place });
  const refus = { possible: async () => null, jeter: async () => Promise.reject(new Error("La Corbeille ne peut pas le prendre.")) };
  await assert.rejects(supprimerPlan(s, [racine], notes, refus, demande(1)), /n'a pas été supprimé/);
  assert.deepEqual([readFileSync(f, "utf8"), readdirSync(racine)], [TROIS, ["plan.md"]], "refusé : rien n'a changé, rien ne traîne");
  await assert.rejects(supprimerPlan(s, [racine], notes, refus, { ...demande(1), empreinte: "vieille" }), /vient de changer son plan/);

  const corbeille = corbeilleFactice(jetes);
  const vue = await supprimerPlan(s, [racine], notes, corbeille, demande(1));
  assert.deepEqual(vue.suite!.map((p) => p.titre), ["Un", "Trois"]);
  assert.equal(readFileSync(f, "utf8"), TROIS.replace("# Plan — Deux\n## V\n- [ ] 1.1 (Beta) À faire\n### détail\n", ""));
  assert.equal(readFileSync(join(jetes, readdirSync(jetes)[0]!), "utf8"), "# Plan — Deux\n## V\n- [ ] 1.1 (Beta) À faire\n### détail\n");
  assert.match(notes.bloc("s1")!.texte, /supprimé de plan\.md le plan « Deux »/);
  await assert.rejects(supprimerPlan(s, [racine], notes, corbeille, demande(5)), /n'est plus là/);

  writeFileSync(f, "# Plan — Seul\n");
  assert.deepEqual(await supprimerPlan(s, [racine], notes, corbeille, demande(0)), { plans: [], cle: null, plan: null });
  assert.equal(existsSync(f), false, "le dernier part avec son fichier");
  assert.equal(readFileSync(join(jetes, "plan.md"), "utf8"), "# Plan — Seul\n");
});

test("retirer le dernier plan garde la fin du fichier", () => {
  assert.equal(retirerPlan("# A\n\n# B\n", 1)!.reste, "# A\n");
  assert.equal(retirerPlan("# A\n", 3), null);
});
