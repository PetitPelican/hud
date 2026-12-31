// Le panneau d'aperçu, à droite : sa place gardée, et le nom d'un livrable ouvert.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CLE_PLACE, lisPlace, livrable, relatif, sorte, titrePage } from "../src/lib/apercu-panneau.ts";
import type { Item } from "../src/lib/timeline.ts";

test("un fichier s'ouvre au milieu, sauf si l'humain l'a mis à côté ; un plein écran d'avant ne revient pas", () => {
  assert.equal(lisPlace("split_top"), "milieu");
  assert.equal(lisPlace("split_bottom"), "milieu");
  assert.equal(lisPlace("full"), "milieu");
  assert.equal(lisPlace("plein"), "milieu");
  assert.equal(lisPlace("droite"), "droite");
  assert.equal(lisPlace(null), "milieu");
  assert.equal(lisPlace("n'importe quoi"), "milieu");
  assert.notEqual(CLE_PLACE, "hud.centerLayout", "l'ancien réglage ne se relit pas");
});

test("un chemin entier et un chemin relatif désignent le même fichier du dossier", () => {
  assert.equal(relatif("C:\\p\\Essai\\docs\\plan.md", "c:\\p\\essai"), "docs/plan.md");
  assert.equal(relatif("./docs/plan.md", "/p/essai"), "docs/plan.md");
  assert.equal(relatif("/ailleurs/plan.md", "/p/essai"), "/ailleurs/plan.md");
  assert.equal(relatif("/p/essai-bis/a.md", "/p/essai"), "/p/essai-bis/a.md", "un voisin au nom proche reste entier");
});

const plan = (path: string, state: "approved" | "rejected"): Item => ({ kind: "plan", key: state, plan: { requestId: "r", title: "Plan : refondre l'accueil", content: "", path, state } });

test("le titre vient de l'agent ; un plan approuvé se dit tel", () => {
  const items: Item[] = [{ kind: "artifact", key: "1", path: "site/v.html", title: "Ancien titre" }, { kind: "artifact", key: "2", path: "site/v.html", title: "Visites" }, plan("/p/docs/plan.md", "approved"), plan("/p/docs/refus.md", "rejected")];
  assert.deepEqual(livrable("/p/site/v.html", "/p", items), { titre: "Visites", planApprouve: false });
  assert.deepEqual(livrable("docs/plan.md", "/p", items), { titre: "refondre l'accueil", planApprouve: true });
  assert.deepEqual(livrable("docs/refus.md", "/p", items), { titre: null, planApprouve: false }, "un plan renvoyé n'est pas approuvé");
  assert.deepEqual(livrable("autre/v.html", "/p", items), { titre: null, planApprouve: false }, "même nom, autre dossier");
});

test("le titre qu'une page se donne, ou rien", () => {
  assert.equal(titrePage("<head><title>\n  Visites &amp; lectures &#233; </title></head>"), "Visites & lectures é");
  assert.equal(titrePage("<p>sans titre</p>"), null);
  assert.equal(titrePage("<title>   </title>"), null);
  assert.equal(titrePage("<title>&inconnue; &#99999999;</title>"), "&inconnue; &#99999999;");
});

test("la sorte en clair", () => {
  assert.deepEqual((["html", "image", "markdown", "text", "pdf", "binary"] as const).map((k) => sorte(k, false)), ["Page web", "Image", "Document", "Document", "PDF", "Fichier"]);
  assert.equal(sorte("markdown", true), "Plan approuvé");
});

// À ne pas affaiblir : la page ouverte reste dans le même cadre isolé.
test("le cadre de la page garde ses protections", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "src", "components", "ApercuPanneau.tsx"), "utf8");
  const cadres = src.match(/<iframe[^>]*\/>/g) ?? [];
  assert.equal(cadres.length, 1);
  assert.match(cadres[0]!, /sandbox="allow-scripts allow-forms allow-modals" referrerPolicy="no-referrer"/);
});
