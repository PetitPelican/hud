import assert from "node:assert/strict";
import { test } from "node:test";
import { ecrireReponse, ecrireTexte, joindreFichier, lireReponse, lireTexte, oublierReponse, piecesDe, rangerPieces, type Stockage } from "../src/lib/brouillons.ts";

function memoire(): Stockage & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

test("le message en cours se range par session : celui de l'une ne passe jamais à l'autre", () => {
  const s = memoire();
  ecrireTexte("A", "pour A", s);
  ecrireTexte("B", "pour B", s);
  assert.equal(lireTexte("A", s), "pour A");
  assert.equal(lireTexte("B", s), "pour B");
  assert.equal(lireTexte("C", s), "");
  ecrireTexte("A", "", s);
  assert.equal(s.m.has("cockpit:draft:A"), false, "vidé, il ne laisse rien");
});

test("la réponse commencée sur une question se retrouve, et s'oublie une fois envoyée", () => {
  const s = memoire();
  assert.deepEqual(lireReponse("q1", 2, s), [{ selected: [], other: "" }, { selected: [], other: "" }]);
  ecrireReponse("q1", [{ selected: ["Vert"], other: "" }, { selected: [], other: "plus tard" }], s);
  assert.deepEqual(lireReponse("q1", 2, s), [{ selected: ["Vert"], other: "" }, { selected: [], other: "plus tard" }]);
  oublierReponse("q1", s);
  assert.deepEqual(lireReponse("q1", 2, s), [{ selected: [], other: "" }, { selected: [], other: "" }]);
});

test("une réponse rangée illisible ou d'une autre forme ne casse rien : on repart de vide", () => {
  const s = memoire();
  s.setItem("cockpit:reponse:q1", "{pas du json");
  assert.deepEqual(lireReponse("q1", 1, s), [{ selected: [], other: "" }]);
  ecrireReponse("q2", [{ selected: ["a"], other: "" }], s);
  assert.deepEqual(lireReponse("q2", 2, s), [{ selected: [], other: "" }, { selected: [], other: "" }], "le nombre de questions ne colle pas");
  ecrireReponse("q3", [{ selected: [], other: "" }], s);
  assert.equal(s.m.has("cockpit:reponse:q3"), false, "rien de coché ni d'écrit : rien de rangé");
});

test("un stockage qui refuse n'empêche pas d'écrire", () => {
  const casse: Stockage = { getItem: () => { throw new Error("refus"); }, setItem: () => { throw new Error("plein"); }, removeItem: () => { throw new Error("refus"); } };
  assert.doesNotThrow(() => ecrireTexte("A", "x", casse));
  assert.equal(lireTexte("A", casse), "");
  assert.equal(lireTexte("A", null), "");
});

test("les pièces jointes restent à leur session", () => {
  rangerPieces("A", { images: ["img-A"], textes: [] });
  assert.deepEqual(piecesDe("A"), { images: ["img-A"], textes: [] });
  assert.deepEqual(piecesDe("B"), { images: [], textes: [] });
  const copie = piecesDe<string, string>("A");
  copie.images.push("ajout");
  assert.deepEqual(piecesDe("A").images, ["img-A"], "rendues en copie : rien ne s'y ajoute par la bande");
  rangerPieces("A", { images: [], textes: [] });
  assert.deepEqual(piecesDe("A"), { images: [], textes: [] });
});

test("joindre un fichier comme contexte : « @chemin » à la fin du message de SA session", () => {
  const s = memoire();
  assert.equal(joindreFichier("A", "docs/notes.md", s), "@docs/notes.md ");
  ecrireTexte("B", "relis", s);
  assert.equal(joindreFichier("B", "a.md", s), "relis @a.md ");
  assert.equal(joindreFichier("B", "mes notes/b.md", s), 'relis @a.md @"mes notes/b.md" ');
  assert.equal(lireTexte("A", s), "@docs/notes.md ", "l'autre session n'a rien reçu");
});