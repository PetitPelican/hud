// Le panneau de droite : une largeur commune, bornée, gardée ; et les tableaux du
// fil qui ne coupent plus les mots lettre par lettre.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { bornePanneau, degreEntete, LARGEUR_MIN, lisLargeur, RESTE_CONVERSATION, surPlusieursRangs, VAR_LARGEUR } from "../src/lib/largeur.ts";

const src = join(import.meta.dirname, "..", "src");
const lis = (rel: string): string => readFileSync(join(src, rel), "utf8");

test("la largeur reste entre le minimum et ce que la conversation doit garder", () => {
  assert.equal(bornePanneau(100, 1600), LARGEUR_MIN);
  assert.equal(bornePanneau(500, 1600), 500);
  assert.equal(bornePanneau(5000, 1600), 1120); // 70 % de 1600, sous 1600 - 420
  assert.equal(bornePanneau(5000, 1300), 1300 - RESTE_CONVERSATION); // la conversation garde ses 420 px
  assert.equal(bornePanneau(5000, 1000), 580); // 1000 - 420, sous les 70 %
  assert.equal(bornePanneau(5000, 3000), 2100); // 70 % sur un très grand écran
  assert.equal(bornePanneau(500, 600), LARGEUR_MIN); // fenêtre étroite : le minimum tient
});

test("une largeur gardée illisible ou trop petite laisse la largeur par défaut", () => {
  assert.equal(lisLargeur(null), null);
  assert.equal(lisLargeur(""), null);
  assert.equal(lisLargeur("abc"), null);
  assert.equal(lisLargeur(String(LARGEUR_MIN - 1)), null);
  assert.equal(lisLargeur("432.6"), 433);
});

test("les quatre sections du panneau lisent la même largeur et portent la poignée", () => {
  const barre = lis("components/RightPanelBar.tsx");
  assert.match(barre, new RegExp(`LARGEUR_PANNEAU = "lg:w-\\[var\\(${VAR_LARGEUR},`));
  for (const f of ["components/Rail.tsx", "components/FilesPanel.tsx", "components/Chrome.tsx", "components/TerminalPanel.tsx"]) {
    const t = lis(f);
    // Le terminal agrandi garde sa moitié de fenêtre ; replié, il lit la largeur commune.
    assert.match(t, /\$\{(?:wide \? "[^"]*" : )?LARGEUR_PANNEAU\}/, `${f} : la largeur commune`);
    assert.ok(t.includes("<PoigneePanneau"), `${f} : la poignée`);
  }
});

test("une cellule de tableau ne coupe pas un mot pour se faire plus étroite", () => {
  const css = lis("styles.css");
  const bloc = css.match(/\.prose-msg th,\s*\.prose-msg td\s*\{([^}]*)\}/);
  assert.ok(bloc, "la règle des cellules");
  // « anywhere », hérité du texte, laisse une colonne se réduire à une lettre : « Suje / t ».
  assert.match(bloc[1], /overflow-wrap:\s*break-word/);
  assert.match(bloc[1], /word-break:\s*normal/);
});

test("la ligne sous la saisie est étroite dès qu'un de ses boutons passe au rang du dessous", () => {
  const b = (top: number, height = 28) => ({ getBoundingClientRect: () => ({ top, height, bottom: top + height }) });
  assert.equal(surPlusieursRangs([b(10), b(10), b(12, 24)]), false);
  assert.equal(surPlusieursRangs([b(10), b(40)]), true);
  assert.equal(surPlusieursRangs([b(10), b(0, 0)]), false, "un bouton masqué ne compte pas");
});

test("l'en-tête se resserre juste ce qu'il faut : rien ne déborde, le nom garde 80 px, ou sa longueur s'il est plus court", () => {
  const vus: number[] = [];
  const essai = (noms: number[], voulu = 200, deborde = -1) => (d: number) => (vus.push(d), { deborde: d <= deborde, nom: noms[d]!, voulu });
  assert.equal(degreEntete(3, essai([120, 150, 200, 200])), 0);
  assert.equal(degreEntete(3, essai([0, 60, 90, 120])), 2);
  assert.equal(degreEntete(3, essai([40, 40, 40, 40], 40)), 0, "un nom court entier ne resserre rien");
  assert.equal(degreEntete(3, essai([90, 90, 90, 90], 200, 0)), 1, "un nom lisible ne suffit pas si l'en-tête déborde");
  vus.length = 0;
  assert.equal(degreEntete(3, essai([0, 0, 0, 0])), 3);
  assert.deepEqual(vus, [0, 1, 2, 3], "le dernier degré est posé, faute de mieux");
});
