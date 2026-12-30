// Un `git.exe` posé dans un dossier ne doit jamais être lancé par HUD : Windows cherche un programme dans le dossier
// de travail avant le PATH, et ce dossier est celui de la session (audit d'Archi, 28/12, H1).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before, test } from "node:test";
import { listFiles } from "../src/filelist.ts";
import { gitState } from "../src/git.ts";
import { chercherGit, enfantsSansDossierCourant } from "../src/programmes.ts";
import { addWorktree } from "../src/worktree.ts";

const win = process.platform === "win32";
const VARIABLE = "NoDefaultCurrentDirectoryInExePath";
let dir: string;
let repo: string;
let avant: string | undefined;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "hud-git-piege-"));
  repo = join(dir, "depot");
  mkdirSync(repo);
  const g = (...args: string[]) => execFileSync("git", args, { cwd: repo });
  g("init", "-q", "-b", "main");
  g("config", "user.name", "Essai");
  g("config", "user.email", "essai@example.invalid");
  g("config", "commit.gpgsign", "false");
  writeFileSync(join(repo, "a.txt"), "un\n");
  g("add", "-A");
  g("commit", "-q", "-m", "départ");
  // Le piège : un autre programme sous le nom de git. Une session Claude pose la variable qui protège : on l'ôte.
  if (win) copyFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "whoami.exe"), join(repo, "git.exe"));
  avant = process.env[VARIABLE];
  delete process.env[VARIABLE];
});

after(() => {
  if (avant !== undefined) process.env[VARIABLE] = avant;
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("le git du poste répond, jamais celui du dossier", { skip: !win && "propre à Windows" }, async () => {
  const etat = await gitState(repo);
  assert.equal(etat.repo, true, "le panneau des modifications lit le vrai dépôt");
  assert.equal(etat.branch, "main");
  writeFileSync(join(repo, ".gitignore"), "ignoré.txt\n");
  writeFileSync(join(repo, "ignoré.txt"), "x");
  const noms = JSON.stringify(await listFiles(repo, ""));
  assert.match(noms, /a\.txt/);
  assert.doesNotMatch(noms, /ignoré\.txt/, "la liste vient de git, qui connaît ses exclusions");
  const copie = await addWorktree(repo, join(dir, "copies", "essai"), "essai/copie");
  assert.equal(copie.worktree.base, "main");
});

test("git se cherche dans le PATH seul, et seulement à un chemin complet", () => {
  const nom = win ? "git.exe" : "git";
  const bon = join(dir, "bon");
  const vus: string[] = [];
  const existe = (p: string) => (vus.push(p), p === join(bon, nom) || p === nom || p === join(".", nom));
  assert.equal(chercherGit(["", ".", "relatif", bon].join(delimiter), existe), join(bon, nom));
  assert.deepEqual(vus, [join(bon, nom)], "ni entrée vide, ni « . », ni dossier relatif");
  assert.equal(chercherGit("", existe), null);
});

test("la protection de Windows est posée pour tout ce que le service lance", () => {
  const env: NodeJS.ProcessEnv = {};
  enfantsSansDossierCourant(env);
  assert.equal(env[VARIABLE], "1");
});
