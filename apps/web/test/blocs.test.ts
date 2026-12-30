// Une longue réponse se lit par blocs : le rendu doit être celui du texte entier, au caractère près.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { decoupe } from "../src/lib/blocs.ts";

const rendu = (texte: string) => renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm], rehypePlugins: [[rehypeHighlight, { detect: false, ignoreMissing: true }]] }, texte));
/** Les retours à la ligne entre deux blocs n'ont pas de rendu ; ceux du code, si. */
const net = (html: string) => html.replace(/>\n+</g, "><").trim();
const parBlocs = (texte: string) => decoupe(texte).blocs.map(rendu).join("\n");

const CORPUS: Record<string, string> = {
  paragraphes: "Un.\n\nDeux\nsuite.\n\n\n\nTrois.",
  titres: "# A\n\ntexte\n\n## B\ntexte\n\nSous-titre\n===\n\nfin",
  "liste espacée": "Voici :\n\n- un\n\n- deux\n\n  suite de deux\n\n- trois\n\nAprès.",
  "liste numérotée": "1. un\n\n2. deux\n\n   ```js\n   let a = 1;\n\n   let b = 2;\n   ```\n\n3. trois\n\nFin.\n\n5. cinq",
  "liste collée au texte": "Voici :\n- un\n- deux\n\n- trois\n\nTexte.\n\n* autre\n\n* liste",
  "liste imbriquée": "- a\n  - b\n\n    c\n\n  - d\n\nfin",
  code: "Avant\n\n```ts\nconst a = 1;\n\n\nconst b = `x`;\n\n# pas un titre\n```\n\nAprès\n\n~~~\n```\n\nencore\n~~~\n\nfin",
  "code plus long": "````md\n```js\n\nlet a;\n```\n\nsuite\n````\n\nfin",
  "code en retrait": "Avant\n\n    ligne 1\n\n    ligne 2\n\nAprès",
  "code dans la phrase": "```pas une clôture``` ici\n\nsuite\n\n- a",
  tableau: "| a | b |\n|---|--:|\n| 1 | 2 |\n\n| c |\n|---|\n| 3 |\n\nfin",
  citation: "> a\n\n> b\n>\n> - c\n>\n> - d\n\nfin",
  "référence à distance": "Voir [le site][s].\n\nAutre.\n\n[s]: https://exemple.fr",
  "note de bas de page": "Un fait[^1].\n\nSuite.\n\n[^1]: La source.",
  "html ouvert": "<!-- a\n\n- b\n\n-->\n\nfin",
  "code jamais fermé": "Avant\n\n```js\nlet a = 1;\n\nlet b",
  "cases à cocher": "- [x] fait\n\n- [ ] reste\n\n---\n\nfin",
  windows: "Un.\r\n\r\n- a\r\n\r\n- b\r\n\r\n```\r\nx\r\n\r\ny\r\n```\r\n\r\nFin.",
  "titre sans blanc": "texte\n# A\ntexte\n***\n\n+ a\n1) b\n\n2) c",
};

for (const [nom, texte] of Object.entries(CORPUS)) {
  test(`par blocs comme en entier : ${nom}`, () => {
    assert.equal(decoupe(texte).blocs.join(""), texte, "aucun caractère perdu");
    assert.equal(net(parBlocs(texte)), net(rendu(texte)));
  });
}

test("à chaque longueur du texte qui s'écrit, le rendu reste celui du texte entier", () => {
  for (const [nom, texte] of Object.entries(CORPUS)) {
    for (let n = 0; n <= texte.length; n++) {
      const vu = texte.slice(0, n);
      assert.equal(net(parBlocs(vu)), net(rendu(vu)), `${nom}, ${n} caractères`);
    }
  }
});

test("une longue réponse : les blocs finis ne changent plus, le dernier reste court", () => {
  const partie = (i: number) => `## Titre ${i}\n\nUn paragraphe ${i}, de longueur ordinaire.\n\n\`\`\`ts\nconst x${i} = 1;\n\`\`\`\n\n`;
  const texte = Array.from({ length: 60 }, (_, i) => partie(i)).join("");
  const avant = decoupe(texte.slice(0, texte.length / 2)).blocs;
  const apres = decoupe(texte).blocs;
  assert.deepEqual(apres.slice(0, avant.length - 1), avant.slice(0, -1));
  assert.ok(apres.length >= 180);
  assert.ok(Math.max(...apres.map((b) => b.length)) < 80);
});

test("un code pas encore fermé se sait, pour ne le colorer qu'une fois fini", () => {
  assert.equal(decoupe("a\n\n```js\nlet a").ouvert, true);
  assert.equal(decoupe("a\n\n```js\nlet a\n```").ouvert, false);
  assert.equal(decoupe("a").ouvert, false);
  assert.deepEqual(decoupe(""), { blocs: [""], ouvert: false });
});
