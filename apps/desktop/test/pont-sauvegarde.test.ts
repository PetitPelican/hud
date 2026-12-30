// L'ancienne voie de la sauvegarde (un pont depuis l'écran, des jetons gardés dans le coffre du système) est
// retirée : l'envoi se fait dans sa propre fenêtre, un code par envoi. Ici : rien n'en est resté, une seule fenêtre
// à la fois, et les seules pages qu'elle ouvre.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ouvrirPage } from "../src/envoi/main.ts";
import { envoiOuvert, prendreVerrou, tubeVerrou } from "../src/envoi/verrou.ts";

const SRC = join(import.meta.dirname, "..", "src");

test("l'écran ne demande plus rien à l'application, et plus aucun jeton n'est gardé dans un coffre", () => {
  assert.doesNotMatch(readFileSync(join(SRC, "preload.cjs"), "utf8"), /exposeInMainWorld|\.invoke\(/);
  for (const f of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
    if (/\.(ts|cjs|ps1)$/.test(f)) assert.doesNotMatch(readFileSync(join(SRC, f), "utf8"), /PasswordVault/, f);
  }
});

test("un seul envoi à la fois : le second est refusé et ramène la première fenêtre devant ; la fin libère", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-verrou-"));
  try {
    assert.equal(await envoiOuvert(dir), false);
    let devant = 0;
    const v = await prendreVerrou(dir, () => devant++);
    assert.ok(v);
    assert.equal(await envoiOuvert(dir), true);
    assert.equal(devant, 0, "demander l'état ne bouge pas la fenêtre");
    assert.equal(await prendreVerrou(dir, () => {}), null);
    assert.equal(await envoiOuvert(dir, true), true);
    for (let i = 0; i < 50 && !devant; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(devant, 1);
    await new Promise<void>((ok) => v.close(() => ok()));
    assert.equal(await envoiOuvert(dir), false);
    const w = await prendreVerrou(dir, () => {});
    assert.ok(w);
    await new Promise<void>((ok) => w.close(() => ok()));
    assert.notEqual(tubeVerrou(dir), tubeVerrou(dir + "-autre"), "chaque dossier de données a le sien");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("la fenêtre n'ouvre que GitHub, ou sa page locale de création", () => {
  for (const u of ["https://evil.example/", "http://github.com/login/device", "https://github.com.evil.example/x", "https://github.com/login/device?user_code=AAAA-BBBB", "https://github.com/x\" & calc", "file:///C:/x", "http://127.0.0.1:80/autre?state=ab"]) assert.throws(() => ouvrirPage(u), /refusée/, u);
});
