// Les grosses lectures ne figent plus le service : elles se font à part, une seule fois à la fois, et une panne se dit.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ailleurs } from "../src/ailleurs.ts";
import { gitDuPoste } from "../src/programmes.ts";

test("la même lecture demandée deux fois n'est faite qu'une fois, et rend l'état du dépôt", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ailleurs-"));
  const a = new Ailleurs();
  try {
    execFileSync(gitDuPoste(), ["init", "-q", "-b", "principale"], { cwd: dir });
    writeFileSync(join(dir, "é.txt"), "un\ndeux\n");
    const un = a.lire("git", dir);
    assert.equal(a.lire("git", dir), un);
    const g = await un;
    assert.deepEqual([g.repo, g.branch, g.files], [true, "principale", [{ path: "é.txt", status: "??", added: 2, removed: 0 }]]);
    const deux = a.lire("git", dir);
    assert.notEqual(deux, un, "finie, elle se refait");
    await deux;
    assert.equal((await a.lire("git", tmpdir())).repo, false);
  } finally {
    await a.fermer();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("un fil arrêté en route rend une erreur, et la lecture suivante marche", async () => {
  const a = new Ailleurs();
  const perdue = a.lire("harnais", [tmpdir()]);
  const vue = assert.rejects(perdue, /interrompue/);
  await a.fermer();
  await vue;
  assert.equal((await a.lire("harnais", [mkdtempSync(join(tmpdir(), "vide-"))])).atelierRoot !== null, true);
  await a.fermer();
});

test("Windows nomme sa variable « Path » : git se trouve quand même dans le fil à part", { skip: process.platform !== "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "ailleurs-"));
  try {
    execFileSync(gitDuPoste(), ["init", "-q", "-b", "principale"], { cwd: dir });
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^path$/i.test(k))), Path: process.env.PATH };
    const code = `import { Ailleurs } from ${JSON.stringify(new URL("../src/ailleurs.ts", import.meta.url).href)};
      const a = new Ailleurs(); console.log((await a.lire("git", process.argv[1])).branch); await a.fermer();`;
    assert.equal(execFileSync(process.execPath, ["-e", code, dir], { env, encoding: "utf8" }).trim(), "principale");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
