// Ouvrir dans VS Code ou l'Explorateur : seulement ce que l'écran a le droit de montrer (audit du CTO, 22/12).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { cibleOuvrable } from "../src/files.ts";
import { montrerSurDisque } from "../src/ouvrir.ts";

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "cockpit-ouvrir-")));
after(() => rmSync(base, { recursive: true, force: true }));
const proj = join(base, "proj");
const voisin = join(base, "proj-autre");
const cerveau = join(base, "cerveau");
for (const d of [proj, join(proj, "src"), join(proj, ".ssh"), voisin, cerveau, join(cerveau, "t1")]) mkdirSync(d, { recursive: true });
writeFileSync(join(proj, ".env"), "x");
writeFileSync(join(proj, "a.txt"), "x");
writeFileSync(join(voisin, "b.txt"), "x");
writeFileSync(join(cerveau, "t1", "plan.md"), "x");

test("un fichier admis et un dossier de la session s'ouvrent", () => {
  assert.equal(cibleOuvrable(proj, "a.txt"), join(proj, "a.txt"));
  assert.equal(cibleOuvrable(proj, join(proj, "src")), join(proj, "src"));
  assert.equal(cibleOuvrable(proj, "src"), join(proj, "src"));
  assert.equal(cibleOuvrable(proj, join(cerveau, "t1"), [], [cerveau]), join(cerveau, "t1"));
  assert.equal(cibleOuvrable(proj, join(cerveau, "t1", "plan.md"), [], [cerveau]), join(cerveau, "t1", "plan.md"));
});

test("un secret refusé ne revient pas par le repli", () => {
  assert.equal(cibleOuvrable(proj, ".env"), null);
  assert.equal(cibleOuvrable(proj, join(proj, ".env")), null);
  assert.equal(cibleOuvrable(proj, join(proj, ".ssh")), null);
});

test("un voisin au nom proche n'est pas sous le dossier de la session", () => {
  assert.equal(cibleOuvrable(proj, voisin), null);
  assert.equal(cibleOuvrable(proj, join(voisin, "b.txt")), null);
  assert.equal(cibleOuvrable(proj, join(cerveau + "-x")), null);
});

test("l'Explorateur s'ouvre sur le fichier, même dans un dossier à espace", () => {
  const l = montrerSurDisque("win32", "C:\\Mes docs\\a b.txt", false);
  assert.deepEqual([l.cmd, l.args, l.options], ["explorer.exe", ['/select,"C:\\Mes docs\\a b.txt"'], { windowsVerbatimArguments: true }]);
  assert.deepEqual(montrerSurDisque("win32", "C:\\Mes docs", true).args, ['"C:\\Mes docs"']);
  assert.deepEqual(montrerSurDisque("darwin", "/a b/c", false).args, ["-R", "/a b/c"]);
  assert.deepEqual(montrerSurDisque("linux", "/a b/c", false).args, ["/a b"]);
});
