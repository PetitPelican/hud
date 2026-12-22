// Les dossiers autorisés : ceux d'un poste se lisent dans ses données, jamais écrits dans le code (audit d'Archi, 22/12).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { projectRoots } from "../src/config.ts";

const dir = mkdtempSync(join(tmpdir(), "hud-racines-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const sansEnv = <T>(f: () => T): T => {
  const avant = process.env.COCKPIT_ROOTS;
  delete process.env.COCKPIT_ROOTS;
  try {
    return f();
  } finally {
    if (avant !== undefined) process.env.COCKPIT_ROOTS = avant;
  }
};

test("le fichier « racines » du dossier de données donne les dossiers, ~ compris, commentaires ignorés", () => {
  const donnees = join(dir, "d1");
  const home = join(dir, "h1");
  mkdirSync(donnees, { recursive: true });
  writeFileSync(donnees + "/racines", "# les dossiers du poste\r\n~/Atelier\r\n\r\n" + join(dir, "ailleurs") + "\n");
  assert.deepEqual(sansEnv(() => projectRoots(donnees, home)), [join(home, "Atelier"), resolve(join(dir, "ailleurs"))]);
});

test("sans fichier : ~/Projects s'il existe, sinon le dossier personnel ; jamais un dossier d'un poste", () => {
  const home = join(dir, "h2");
  mkdirSync(home, { recursive: true });
  assert.deepEqual(sansEnv(() => projectRoots(join(dir, "vide"), home)), [home]);
  mkdirSync(join(home, "Projects"));
  mkdirSync(join(home, "Documents", "CLAUDE"), { recursive: true });
  assert.deepEqual(sansEnv(() => projectRoots(join(dir, "vide"), home)), [join(home, "Projects")]);
});
