// Un même dossier écrit de deux façons reste un seul agent : lien, casse, nom court de Windows.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { cheminReel, cleDossier, memeDossier } from "../src/dossier.ts";
import { listProjects } from "../src/git.ts";
import { changerReglages } from "../src/reglages-etat.ts";
import { reglageDe } from "../src/reglages-session.ts";
import { Store } from "../src/store.ts";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "hud-dossier-"));
  mkdirSync(join(dir, "vrai", "Agent"), { recursive: true });
  symlinkSync(join(dir, "vrai"), join(dir, "lien"), "junction");
});
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

test("un lien et le dossier qu'il montre ont la même clé ; un voisin en a une autre", () => {
  const [vrai, lien] = [join(dir, "vrai", "Agent"), join(dir, "lien", "Agent")];
  assert.equal(cleDossier(lien), cleDossier(vrai));
  assert.ok(memeDossier(lien, vrai));
  assert.equal(memeDossier(join(dir, "vrai"), vrai), false);
  assert.equal(cheminReel(lien), realpathSync.native(vrai));
});

test("un dossier disparu garde sa clé, sans erreur", () => {
  const parti = join(dir, "parti");
  assert.equal(cleDossier(parti + "/"), cleDossier(parti));
  assert.equal(memeDossier(parti, join(dir, "vrai")), false);
});

test("un agent rangé derrière un lien reçoit les réglages posés sur sa page", () => {
  const store = new Store(":memory:");
  try {
    const projets = listProjects([join(dir, "lien")]);
    changerReglages(store, projets, { agents: { [projets[0]!.path]: { plafond: 123_000 } } });
    // La conversation, elle, garde le vrai chemin de son dossier.
    const s = store.createSession({ id: "s", provider: "claude", title: "Agent", cwd: realpathSync.native(projets[0]!.path), model: null });
    assert.equal(reglageDe(store, s).plafond.valeur, 123_000);
  } finally {
    store.close();
  }
});

test("Windows : le nom court et le nom long d'un dossier sont le même", { skip: process.platform !== "win32" }, (t) => {
  const long = join(dir, "un nom de dossier assez long");
  mkdirSync(long);
  const court = spawnSync("cmd.exe", ["/d", "/s", "/c", `for %I in ("${long}") do @echo %~sI`], { encoding: "utf8", windowsVerbatimArguments: true }).stdout.trim();
  if (!court.includes("~")) return t.skip("noms courts éteints sur ce disque");
  assert.ok(memeDossier(court, long));
});
