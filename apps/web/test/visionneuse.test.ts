import assert from "node:assert/strict";
import { test } from "node:test";
import { ancetres, cheminAbsolu, indentation, lireReglages, morceaux, REGLAGES, sommaire } from "../src/lib/visionneuse.ts";

test("chemin absolu : le dossier de la session, puis le chemin relatif, avec le séparateur du poste", () => {
  assert.equal(cheminAbsolu("C:\\Projets\\Atelier", "docs/notes.md"), "C:\\Projets\\Atelier\\docs\\notes.md");
  assert.equal(cheminAbsolu("C:\\Projets\\Atelier\\", "a.md"), "C:\\Projets\\Atelier\\a.md");
  assert.equal(cheminAbsolu("/home/x/atelier", "docs/notes.md"), "/home/x/atelier/docs/notes.md");
  assert.equal(cheminAbsolu("/home/x/atelier/", "a.md"), "/home/x/atelier/a.md");
});

test("chemin absolu : un fichier hors du dossier garde son chemin, au séparateur du poste", () => {
  assert.equal(cheminAbsolu("C:\\Projets\\Atelier", "C:/Users/x/plan.md"), "C:\\Users\\x\\plan.md");
  assert.equal(cheminAbsolu("/home/x/atelier", "/tmp/plan.md"), "/tmp/plan.md");
});

test("les dossiers à déplier pour montrer un fichier dans l'arborescence", () => {
  assert.deepEqual(ancetres("a/b/c.md"), ["a", "a/b"]);
  assert.deepEqual(ancetres("c.md"), []);
});

test("sommaire : les titres et leur ligne, sans ceux des blocs de code", () => {
  const texte = ["# Titre", "", "intro", "## Partie *un*", "```", "# pas un titre", "```", "### Détail ##", "~~~md", "## non plus", "~~~", "#pas un titre", "    # en retrait de code"].join("\n");
  assert.deepEqual(sommaire(texte), [
    { niveau: 1, titre: "Titre", ligne: 1 },
    { niveau: 2, titre: "Partie un", ligne: 4 },
    { niveau: 3, titre: "Détail", ligne: 8 },
  ]);
});

test("indentation : ses colonnes, une tabulation avançant au prochain arrêt", () => {
  assert.deepEqual(indentation("    x", 4), { fin: 4, colonnes: 4 });
  assert.deepEqual(indentation("\tx", 4), { fin: 1, colonnes: 4 });
  assert.deepEqual(indentation("  \tx", 4), { fin: 3, colonnes: 4 });
  assert.deepEqual(indentation("\t\tx", 2), { fin: 2, colonnes: 4 });
  assert.deepEqual(indentation("x", 4), { fin: 0, colonnes: 0 });
  assert.deepEqual(indentation("   ", 4), { fin: 3, colonnes: 3 });
});

test("morceaux : le texte et les blancs séparés, pour montrer les espaces", () => {
  assert.deepEqual(morceaux("a  b\tc"), [
    { blanc: false, s: "a" },
    { blanc: true, s: "  " },
    { blanc: false, s: "b" },
    { blanc: true, s: "\t" },
    { blanc: false, s: "c" },
  ]);
  assert.deepEqual(morceaux(""), []);
});

test("réglages : valeurs par défaut, et une valeur abîmée ne passe pas", () => {
  assert.deepEqual(lireReglages(null), REGLAGES);
  assert.deepEqual(lireReglages("pas du json"), REGLAGES);
  const lus = lireReglages(JSON.stringify({ retour: false, tabulation: 8, espaces: "oui", inconnu: 1 }));
  assert.equal(lus.retour, false);
  assert.equal(lus.tabulation, 8);
  assert.equal(lus.espaces, REGLAGES.espaces, "un booléen attendu");
  assert.equal("inconnu" in lus, false);
  assert.equal(lireReglages(JSON.stringify({ tabulation: 3 })).tabulation, REGLAGES.tabulation, "2, 4 ou 8 seulement");
});
