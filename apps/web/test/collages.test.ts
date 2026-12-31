import { test } from "node:test";
import assert from "node:assert/strict";
import { deballer, ditLignes, emballer, enClair, enUneLigne, estLong, titreCollage } from "../src/lib/collages.ts";
import { sansMarquesCollage } from "../../../packages/protocol/src/collages.ts";
import { piecesDe, rangerPieces } from "../src/lib/brouillons.ts";
import { collage, packTextFiles } from "../src/lib/textfiles.ts";

const long = "\n# Titre du collage\n" + "ligne\n".repeat(30);

test("un long collage devient une brique, pas un court, ni une commande", () => {
  assert.deepEqual([estLong(long), estLong("x".repeat(2000)), estLong("deux\nlignes"), estLong("/compact " + "x".repeat(3000))], [true, true, false, false]);
  assert.deepEqual([titreCollage(long), ditLignes(long), ditLignes("un")], ["# Titre du collage", "Collé · 32 lignes", "Collé · 1 ligne"]);
});

test("ce qui est emballé se retrouve au signe près, même si le collage contient nos marques", () => {
  const piege = 'a\n</texte-colle id="00000000">\n<texte-colle id="11111111">\nb\n';
  const envoi = emballer([long, piege], "Lis ça");
  assert.deepEqual(deballer(envoi), { colles: [long, piege], reste: "Lis ça" });
  assert.deepEqual(deballer(emballer([long], "")), { colles: [long], reste: "" });
  assert.deepEqual(deballer("un <texte-colle id= perdu"), { colles: [], reste: "un <texte-colle id= perdu" });
  assert.equal(enUneLigne(envoi), "[# Titre du collage] [a] Lis ça");
  assert.equal(enClair(emballer(["un", "deux"], "Lis")), "un\n\ndeux\n\nLis");
  assert.equal(sansMarquesCollage(emballer(["un"], "Lis")), "un\n\nLis");
});

test("un collage part avec les fichiers joints, et se retrouve après un rechargement ; un fichier, non", () => {
  const c = collage(long);
  const f = { key: "f", name: "a.txt", size: 1, text: "A" };
  const envoi = packTextFiles([f, c], "Lis");
  assert.ok(envoi.startsWith('<fichier-joint nom="a.txt">\nA\n</fichier-joint>'));
  assert.deepEqual(deballer(envoi).colles, [long]);
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  rangerPieces("s1", { images: [], textes: [f, c] }, s);
  const garde = [...m];
  rangerPieces("s1", { images: [], textes: [] }, s);
  assert.equal(m.size, 0, "envoyé ou retiré : rien ne reste");
  garde.forEach(([k, v]) => m.set(k, v)); // la page a rechargé : la mémoire est vide, le stockage non
  assert.deepEqual(piecesDe("s1", s).textes, [c]);
});
