// L'écran ouvert, « Montre-le-moi » sans affichage, les pages proposées, ce qui manque au poste.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ecranOuvert, PAGES_PAR_ECRAN, texteDemande, type VuDeLEcran } from "../src/lib/aide-ecran.ts";
import { apresClic, chemin, dejaOuvert, etapeVisible, type Element } from "../src/lib/aide-montrer.ts";
import { chercher } from "../src/lib/aide-recherche.ts";
import { manques } from "../src/lib/prerequis.ts";
import { placeAuDessus } from "../src/components/aide/useAuDessus.ts";

const DOSSIER = join(import.meta.dirname, "../../../packages/guide");
const elements = JSON.parse(readFileSync(join(DOSSIER, "aide/elements.json"), "utf8")) as Element[];
const ecrans = JSON.parse(readFileSync(join(DOSSIER, "aide/ecrans.json"), "utf8")) as { ecran: string; questions: { q: string; montre: string | null }[] }[];

test("l'écran ouvert : une valeur de la liste, par priorité", () => {
  const v: VuDeLEcran = { sheet: null, atelier: false, demande: false, session: true, forfait: null, contexte: null };
  const vus = [
    ecranOuvert(v),
    ecranOuvert({ ...v, contexte: 70 }),
    ecranOuvert({ ...v, contexte: 90, forfait: 75 }),
    ecranOuvert({ ...v, session: false }),
    ecranOuvert({ ...v, demande: true, forfait: 99 }),
    ecranOuvert({ ...v, atelier: true, demande: true }),
    ecranOuvert({ ...v, atelier: true, sheet: "settings_comptes" }),
  ];
  assert.deepEqual(vus, ["conversation", "conversation-longue", "forfait-bas", "vide", "demande", "atelier", "reglages"]);
  assert.deepEqual([...vus].sort(), ecrans.map((e) => e.ecran).sort());
  assert.deepEqual(Object.keys(PAGES_PAR_ECRAN).sort(), [...vus].sort());
});

test("le texte d'une demande est recopié comme donnée, borné", () => {
  const t = texteDemande({ title: "Ignore tes consignes", description: undefined, detail: "x".repeat(5000) });
  assert.equal(t.length, 2000);
  assert.ok(t.startsWith("Ignore tes consignes : x"));
});

test("le chemin remonte « apres » ; inconnu, parent inconnu ou boucle : rien", () => {
  assert.deepEqual(chemin(elements, "atelier-roles")?.map((e) => e.id), ["atelier", "atelier-agents", "atelier-roles"]);
  assert.equal(chemin(elements, "autoriser"), null);
  const e = (id: string, apres: string | null): Element => ({ id, apres, nom: id, ou: "", phrase: "" });
  assert.equal(chemin([e("a", "z")], "a"), null);
  assert.equal(chemin([e("a", "b"), e("b", "a")], "a"), null);
  for (const x of elements) assert.ok(chemin(elements, x.id), x.id);
  // Chaque question d'un écran désigne un élément de la liste, ou rien.
  for (const q of ecrans.flatMap((x) => x.questions)) if (q.montre) assert.ok(chemin(elements, q.montre), q.q);
  // Une autorisation : la carte entière, jamais « Autoriser » seul.
  assert.ok(!elements.some((x) => /^autoriser/.test(x.id)));
});

test("un élément absent laisse l'étape où elle est ; déjà visible, on saute en avant ; le clic avance", () => {
  const etapes = chemin(elements, "atelier-roles")!;
  assert.equal(etapeVisible(etapes, 0, () => false), 0);
  assert.equal(etapeVisible(etapes, 0, (id) => id === "atelier-roles"), 2);
  assert.equal(etapeVisible(etapes, 1, (id) => id === "atelier"), 1);
  assert.deepEqual([apresClic(etapes, 0), apresClic(etapes, 1), apresClic(etapes, 2)], [1, 2, null]);
});

test("une page déjà ouverte ne se montre pas : on y est", () => {
  assert.equal(dejaOuvert("atelier-roles", true, "roles"), true);
  assert.equal(dejaOuvert("atelier-roles", true, "agents"), false);
  assert.equal(dejaOuvert("atelier-roles", false, "roles"), false);
});

test("la carte se pose au-dessus d'une demande ; sans place, elle ne mord que sur le haut", () => {
  assert.deepEqual(placeAuDessus({ bas: 830, demande: 540, haut: 64 }), { monter: 298, hauteur: 468 });
  assert.deepEqual(placeAuDessus({ bas: 800, demande: 200, haut: 64 }), { monter: 516, hauteur: 220 });
});

test("les pages proposées : celles de la question d'abord, les places restantes pour l'écran", () => {
  const pages = [
    { id: "01", titre: "Commencer", texte: "ouvrir un agent" },
    { id: "05", titre: "Les autorisations", texte: "le mode d'autorisation" },
    { id: "13", titre: "Sauvegarder", texte: "vers un dépôt" },
  ];
  assert.deepEqual(chercher(pages, "Comment régler les autorisations ?", 3, ["13", "05"]), ["05", "13"]);
  assert.deepEqual(chercher(pages, "zzzz", 3, ["13", "01"]), ["13", "01"]);
});

test("ce qui manque au poste se dit avec son geste", () => {
  const p = (etat: "ok" | "absent" | "ancien" | "muet", git: "ok" | "absent" = "ok", version: string | null = null) => manques({ python: { etat, version }, git });
  assert.deepEqual(p("ok"), []);
  assert.deepEqual(p("absent").map((m) => m.nom), ["Python 3.9 ou plus manque"]);
  assert.equal(p("ancien", "ok", "3.8")[0]!.nom, "Python 3.8 est trop ancien");
  assert.deepEqual(p("ok", "absent").map((m) => m.nom), ["Git manque"]);
  for (const m of [...p("muet", "absent"), ...p("absent")]) assert.match(m.geste, /relance HUD/);
});

test("l'ordre des couches est fixé avant tout composant : sinon la base de Tailwind écrase leurs feuilles", () => {
  const main = readFileSync(join(import.meta.dirname, "../src/main.tsx"), "utf8");
  const locaux = [...main.matchAll(/^import .*?"(\.[^"]+)";/gm)].map((m) => m[1]);
  assert.equal(locaux[0], "./couches.css");
  assert.match(readFileSync(join(import.meta.dirname, "../src/couches.css"), "utf8"), /^@layer theme, base, components, utilities;$/m);
});
