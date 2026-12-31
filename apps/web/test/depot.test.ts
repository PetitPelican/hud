// Ce que l'écran tire du dépôt : le cochage d'office, le dessin de l'historique, le diff d'un fichier.
import assert from "node:assert/strict";
import { test } from "node:test";
import { age, apresCommit, arbre, coche, coches, diffDe, graphe, groupes } from "../src/lib/depot-vue.ts";
import type { DepotEcran, FichierDepot } from "../../../packages/protocol/src/depot.ts";

const f = (path: string, agent: boolean, etat: FichierDepot["etat"] = "modifié"): FichierDepot => ({ path, agent, etat, plus: 1, moins: 0, secret: false });

test("un secret possible n'est jamais coché d'office, même écrit par l'agent ; l'humain peut le cocher", () => {
  const cle = { ...f("cle.pem", true), secret: true };
  assert.equal(coche(cle, undefined), false);
  assert.equal(coche(cle, { "cle.pem": true }), true);
});

test("juste après un commit : l'envoi de la lecture courte, les fichiers d'avant moins les partis", () => {
  const avant = { head: "a", envoi: null, fichiers: [f("x", true), f("y", false)], historique: ["h"], copie: null } as unknown as DepotEcran;
  const court = { head: "b", envoi: { base: "a", total: 1, commits: [] }, fichiers: [], historique: [], copie: null } as unknown as DepotEcran;
  const d = apresCommit(avant, court, ["x"]);
  assert.deepEqual([d.head, d.envoi?.total, d.fichiers.map((x) => x.path), d.historique], ["b", 1, ["y"], ["h"]]);
});

test("d'office les fichiers de l'agent ; le choix de l'humain passe devant ; jamais un conflit", () => {
  const liste = [f("a", true), f("b", false), f("c", true, "conflit")];
  assert.deepEqual(coches(liste, undefined), ["a"]);
  assert.deepEqual(coches(liste, { a: false, b: true, c: true }), ["b"]);
  assert.equal(coche(liste[2]!, { c: true }), false);
});

test("un historique droit tient sur une colonne", () => {
  const g = graphe([
    { sha: "c", parents: ["b"], propre: true },
    { sha: "b", parents: ["a"], propre: false },
    { sha: "a", parents: [], propre: false },
  ]);
  assert.equal(g.colonnes, 1);
  assert.deepEqual(g.rangees.map((r) => r.colonne), [0, 0, 0]);
  assert.equal(g.rangees[2]!.traits.filter((t) => !t.haut).length, 0, "rien sous le premier commit");
});

test("trois branches : une colonne chacune, qui rejoignent leur point de départ", () => {
  const g = graphe([
    { sha: "x", parents: ["base"], propre: true },
    { sha: "y", parents: ["base"], propre: false },
    { sha: "z", parents: ["base"], propre: false },
    { sha: "base", parents: [], propre: false },
  ]);
  assert.equal(g.colonnes, 3);
  assert.deepEqual(g.rangees.map((r) => r.colonne), [0, 1, 2, 0]);
  assert.deepEqual(g.rangees[3]!.traits.map((t) => [t.de, t.a, t.haut]), [[0, 0, true], [1, 0, true], [2, 0, true]]);
});

test("une fusion ouvre une colonne pour son second parent, puis la referme", () => {
  const g = graphe([
    { sha: "m", parents: ["a", "b"], propre: true },
    { sha: "b", parents: ["a"], propre: false },
    { sha: "a", parents: [], propre: false },
  ]);
  assert.equal(g.colonnes, 2);
  assert.ok(g.rangees[0]!.traits.some((t) => !t.haut && t.de === 0 && t.a === 1));
  assert.deepEqual(g.rangees.map((r) => r.colonne), [0, 1, 0]);
});

test("chaque ligne de travail a sa couleur ; celle de la branche courante est la première, même sous des commits à récupérer", () => {
  const g = graphe(
    [
      { sha: "serveur", parents: ["ici"] },
      { sha: "autre", parents: ["vieux"] },
      { sha: "ici", parents: ["vieux"] },
      { sha: "vieux", parents: [] },
    ],
    "ici",
  );
  assert.deepEqual(g.rangees.map((r) => r.teinte), [1, 2, 0, 0]);
});

test("les fichiers se rangent par groupe et par dossier ; des dossiers en enfilade tiennent sur une ligne", () => {
  const liste = [f("src/a/b/x.ts", true), f("src/a/b/y.ts", false), f("z.ts", true), f("c.ts", false, "conflit")];
  assert.deepEqual(groupes(liste).map((g) => [g.cle, g.fichiers.length]), [["conflit", 1], ["agent", 2], ["ailleurs", 1]]);
  const voir = (plies: string[]) => arbre(liste, new Set(plies)).map((l) => "  ".repeat(l.niveau) + ("dossier" in l ? l.nom + "/" : l.fichier.path));
  assert.deepEqual(voir([]), ["src/a/b/", "  src/a/b/x.ts", "  src/a/b/y.ts", "z.ts", "c.ts"]);
  assert.deepEqual(voir(["src/a/b"]), ["src/a/b/", "z.ts", "c.ts"]);
});

test("le diff d'un fichier s'isole, noms à espaces compris", () => {
  const diff = "diff --git a/x y.txt b/x y.txt\nindex 1..2\n--- a/x y.txt\n+++ b/x y.txt\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/z b/z\n@@ -0,0 +1 @@\n+z";
  assert.deepEqual(diffDe(diff, "x y.txt"), ["@@ -1 +1 @@", "-a", "+b"]);
  assert.deepEqual(diffDe(diff, "absent"), []);
});

test("l'âge d'un commit", () => {
  const t = 1_000_000_000;
  assert.equal(age(t, t + 30_000), "à l'instant");
  assert.equal(age(t, t + 60_000), "1 min");
  assert.equal(age(t, t + 3 * 3_600_000), "3 h");
  assert.equal(age(t, t + 50 * 3_600_000), "2 j");
});
