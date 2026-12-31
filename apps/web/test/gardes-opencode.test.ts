// Ce que l'écran dit des gardes chez OpenCode, selon ce que le service en a lu.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gardesDe, gardesOpencode } from "../src/lib/gardes.ts";

const base = { posee: null, temoin: null, temoinIllisible: false, chargee: false };
const vu = { quand: "2026-12-31T10:12:00", version: "9.9.9", dossier: "C:\\atelier\\A" };

test("la ligne d'un agent OpenCode : un geste, et jamais « retenu » sans chargement vu", () => {
  assert.equal(gardesOpencode(undefined), null);
  const rien = gardesOpencode(base)!;
  assert.deepEqual([rien.geste, rien.ton], ["poser", "accent"]);
  assert.match(rien.phrase, /Pas posées.*tous les agents OpenCode/);
  const jamais = gardesOpencode({ ...base, posee: "9.9.9" })!;
  assert.deepEqual([jamais.geste, jamais.ton], ["retirer", "accent"]);
  assert.match(jamais.phrase, /jamais vues chargées/);
  const autre = gardesOpencode({ ...base, posee: "9.9.9", temoin: { ...vu, version: "9.9.8" } })!;
  assert.match(autre.phrase, /9\.9\.8/);
  assert.equal(autre.ton, "accent");
  assert.match(gardesOpencode({ ...base, posee: "9.9.9", temoinIllisible: true })!.phrase, /ne se lit pas/);
  const bon = gardesOpencode({ ...base, posee: "9.9.9", temoin: vu, chargee: true })!;
  assert.deepEqual([bon.geste, bon.ton], ["retirer", "fait"]);
  assert.match(bon.phrase, /Dernier chargement : .*31\/12.*dans A\./);
  assert.equal(bon.technique, vu.dossier);
});

test("à la création d'un agent OpenCode : l'annonce suit l'état, sans nombre", () => {
  assert.match(gardesDe("opencode", true, base).phrase, /Aucune garde/);
  assert.match(gardesDe("opencode", true, { ...base, posee: "9.9.9" }).titre, /pas encore vues/);
  const bon = gardesDe("opencode", true, { ...base, posee: "9.9.9", temoin: vu, chargee: true });
  assert.equal(bon.entieres, true);
  assert.match(bon.phrase, /posées chez OpenCode/);
  assert.match(gardesDe("opencode", true, "en_lecture").phrase, /lit encore/);
});
