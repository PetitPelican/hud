// Le dépôt est public : les textes de l'app ne nomment pas les produits d'un éditeur pour les rapports BI
// (décision de l'humain, 20/12/2026 : « Neutraliser les textes »). Les commandes gardent leur nom
// (`harnais pbi`, `/powerbi-pilote`) : seuls les mots affichés sont visés.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const racine = join(import.meta.dirname, "..", "..", "..");
const INTERDITS = /Power ?BI|\bFabric\b|\bDAX\b|\bPBIR\b/;

function fichiers(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? fichiers(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

test("aucun texte de l'app ne nomme les produits d'un éditeur de rapports BI", () => {
  const trouves: string[] = [];
  for (const dossier of ["apps/web/src", "apps/daemon/src", "packages/protocol/src"]) {
    for (const f of fichiers(join(racine, dossier))) {
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((ligne, i) => {
          if (INTERDITS.test(ligne)) trouves.push(`${f.slice(racine.length + 1)}:${i + 1}: ${ligne.trim()}`);
        });
    }
  }
  assert.deepEqual(trouves, []);
});
