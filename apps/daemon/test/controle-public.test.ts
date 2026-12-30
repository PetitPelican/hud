// Le contrôle d'avant envoi refuse ce qui est privé, où que ce soit : un contenu, un commit, une étiquette.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const outil = join(import.meta.dirname, "..", "..", "..", "scripts", "controle-public.mjs");
const base = mkdtempSync(join(tmpdir(), "hud-controle-"));
after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const NEUTRE = "1+essai@users.noreply.github.com";
const PRIVEE = ["quelquun", "chez-lui.fr"].join("@");
const mots = join(base, "mots");
mkdirSync(mots);
writeFileSync(join(mots, "mots-prives.txt"), "zorglub\n");

function depot(nom: string) {
  const dir = join(base, nom);
  const git = (adresse: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=Essai", "-c", `user.email=${adresse}`, "-c", "tag.gpgsign=false", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8" });
  execFileSync("git", ["init", "-q", dir]);
  const poser = (texte: string, adresse = NEUTRE) => {
    writeFileSync(join(dir, "page.txt"), texte);
    git(adresse, "add", "-A");
    git(adresse, "commit", "-q", "-m", "une page");
  };
  const juger = (env: Record<string, string> = { CI: "1" }) => {
    const { CI: _ci, ...poste } = process.env;
    const r = spawnSync(process.execPath, [outil, "--tout"], { cwd: dir, encoding: "utf8", env: { ...poste, ...env } });
    return { sortie: r.status, dit: r.stderr };
  };
  return { git, poser, juger };
}

test("un dépôt propre passe", () => {
  const d = depot("propre");
  d.poser("rien à dire");
  d.git(NEUTRE, "tag", "-a", "v1", "-m", "v1");
  assert.equal(d.juger().sortie, 0);
});

test("une adresse dans un contenu, même effacée ensuite, est refusée", () => {
  const d = depot("contenu");
  d.poser(`écrire à ${PRIVEE}`);
  d.poser("effacé");
  const r = d.juger();
  assert.equal(r.sortie, 1);
  assert.match(r.dit, /adresse e-mail.*page\.txt/);
});

test("un commit ou une étiquette signés d'une vraie adresse sont refusés", () => {
  const c = depot("commit");
  c.poser("rien", PRIVEE);
  assert.match(c.juger().dit, /signature .* le commit/);
  const e = depot("etiquette");
  e.poser("rien");
  e.git(PRIVEE, "tag", "-a", "v1", "-m", "v1");
  const r = e.juger();
  assert.equal(r.sortie, 1);
  assert.match(r.dit, /signature .* une étiquette/);
});

test("sur le poste, un mot de la liste privée est refusé, quelle que soit sa casse", () => {
  const d = depot("mot");
  d.poser("le projet Zorglub");
  assert.equal(d.juger().sortie, 0, "la CI ne connaît pas la liste");
  const r = d.juger({ HUD_MOTS_PRIVES: mots });
  assert.equal(r.sortie, 1);
  assert.match(r.dit, /mot privé « zorglub »/);
});
