import assert from "node:assert/strict";
import { test } from "node:test";
import { commandeDeBase, deplacer, filtrerGroupes, partagerOutils } from "../src/lib/commandes.ts";
import { skillLabel, toolVisual } from "../src/lib/harnaisVisuals.ts";

test("la liste n'affiche que la commande de base, sans options", () => {
  assert.equal(commandeDeBase("harnais repetitions --tous --jours 30"), "harnais repetitions");
  assert.equal(commandeDeBase("harnais pbi carte | cherche | connexion"), "harnais pbi");
  assert.equal(commandeDeBase("harnais ecart AVANT.png APRES.png"), "harnais ecart");
  assert.equal(commandeDeBase("harnais parcours [range --go]"), "harnais parcours");
  assert.equal(commandeDeBase("agents maj [--go] · harnais aligne"), "agents maj");
  assert.equal(commandeDeBase("/parcours · harnais parcours range"), "/parcours");
  assert.equal(commandeDeBase("/powerbi-pilote"), "/powerbi-pilote");
});

test("étape 3 : les outils de la fiche d'abord, les autres ensuite, dans l'ordre du catalogue", () => {
  const cat = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  const { fiche, autres } = partagerOutils(cat, new Set(["c", "a"]));
  assert.deepEqual(fiche.map((t) => t.id), ["a", "c"]);
  assert.deepEqual(autres.map((t) => t.id), ["b", "d"]);
});

test("aucun outil n'a le « + » de repli, qui se lit « ajouter »", () => {
  const ids = ["equipe-vue", "antigravity", "publish_docs", "parcours", "ecart", "pbi", "navigateur de l'utilisateur", "pages publiées", "terminal", "schémas", "shell du système", "flux multi-agents", "réveil programmé", "suggestions", "guide d'accueil", "rapport de revue", "inconnu"];
  for (const id of ids) assert.notEqual(toolVisual(id).icon, "M8 2.5v11M2.5 8h11", id);
});

test("chaque workflow et chaque type d'outil connu a son propre pictogramme, pas le point de repli", () => {
  const repli = toolVisual("inconnu").icon;
  for (const id of ["publish_docs", "parcours", "ecart", "pbi", "equipe-vue", "antigravity", "terminal", "suggestions"]) {
    assert.notEqual(toolVisual(id).icon, repli, id);
  }
});

test("une compétence s'affiche sous un nom lisible, l'identifiant restant dans la commande", () => {
  assert.equal(skillLabel("parcours"), "Parcours");
  assert.equal(skillLabel("powerbi-pilote"), "Rapport BI de A à Z");
  assert.equal(skillLabel("une-competence-neuve"), "Une competence neuve");
});

const groupes = [
  {
    title: "Maintenance",
    items: [
      { name: "Ménage", description: "Supprime les caches", command: "harnais menage" },
      { name: "Curateur", description: "Range la mémoire", command: "harnais curateur" },
    ],
  },
  { title: "Compétences", items: [{ name: "parcours", description: "La todo devient un parcours", command: "/parcours" }] },
  { title: "Vide", items: [] },
];

test("sans recherche, tous les groupes non vides restent", () => {
  assert.deepEqual(
    filtrerGroupes(groupes, "  ").map((g) => g.title),
    ["Maintenance", "Compétences"],
  );
});

test("la recherche porte sur le nom, la description et la commande, chaque mot compte", () => {
  assert.deepEqual(filtrerGroupes(groupes, "CACHES").flatMap((g) => g.items.map((i) => i.name)), ["Ménage"]);
  assert.deepEqual(filtrerGroupes(groupes, "/parc").flatMap((g) => g.items.map((i) => i.name)), ["parcours"]);
  assert.deepEqual(filtrerGroupes(groupes, "harnais range").flatMap((g) => g.items.map((i) => i.name)), ["Curateur"]);
});

test("un groupe sans ligne retenue disparaît", () => {
  assert.deepEqual(filtrerGroupes(groupes, "todo").map((g) => g.title), ["Compétences"]);
  assert.deepEqual(filtrerGroupes(groupes, "introuvable"), []);
});

test("le choix au clavier s'arrête aux bords", () => {
  assert.equal(deplacer(0, -1, 3), 0);
  assert.equal(deplacer(0, 1, 3), 1);
  assert.equal(deplacer(2, 1, 3), 2);
  assert.equal(deplacer(5, 0, 3), 2);
  assert.equal(deplacer(0, 1, 0), 0);
});
