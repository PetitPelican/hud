// Ce qu'une réponse d'agent peut montrer ou ouvrir, d'après ses adresses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseFenetre, imageDuFil, localFileHref } from "../src/lib/liens.ts";

test("une image distante devient un lien qui dit où il mène, jamais une image chargée d'office", () => {
  assert.deepEqual(imageDuFil("https://ailleurs.example/p.png?d=SECRET"), { genre: "distante", href: "https://ailleurs.example/p.png?d=SECRET", hote: "ailleurs.example" });
  assert.deepEqual(imageDuFil("HTTP://ailleurs.example:81/p.png"), { genre: "distante", href: "HTTP://ailleurs.example:81/p.png", hote: "ailleurs.example:81" });
  assert.deepEqual(imageDuFil("//ailleurs.example/p.png"), { genre: "distante", href: "https://ailleurs.example/p.png", hote: "ailleurs.example" });
  assert.equal(imageDuFil("https://"), null);
});

test("une image du dossier s'ouvre dans HUD ; une adresse d'un autre genre, non", () => {
  assert.deepEqual(imageDuFil("captures/a.png"), { genre: "locale", chemin: "captures/a.png" });
  assert.deepEqual(imageDuFil("C:/projet/a.png"), { genre: "locale", chemin: "C:/projet/a.png" });
  assert.deepEqual(imageDuFil("file:///C:/mon%20projet/a.png"), { genre: "locale", chemin: "C:/mon projet/a.png" });
  assert.equal(imageDuFil("javascript:alert(1)"), null);
  assert.equal(imageDuFil("data:image/svg+xml,x"), null);
  assert.equal(imageDuFil(""), null);
});

test("un lien : le web et les ancres ne sont pas des fichiers", () => {
  assert.equal(localFileHref("https://example.com"), null);
  assert.equal(localFileHref("//example.com/x"), null);
  assert.equal(localFileHref("#titre"), null);
  assert.equal(localFileHref("src/a.ts#L12"), "src/a.ts");
});

test("un fichier ouvert dans sa fenêtre reste dans un cadre de HUD ; un PDF garde la visionneuse du navigateur", () => {
  assert.equal(adresseFenetre("/preview/jeton/a.html", "html"), "/fenetre/preview/jeton/a.html");
  assert.equal(adresseFenetre("/host-preview/h/jeton/a.svg", "image"), "/fenetre/host-preview/h/jeton/a.svg");
  assert.equal(adresseFenetre("/preview/jeton/a.pdf", "pdf"), "/preview/jeton/a.pdf");
});
