// Le panneau des modifications et la page des dépôts, sans un programme par fichier (audit d'Archi, 28/12, M15).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { diffNeuf, gitState, listGitRepos } from "../src/git.ts";

const racine = mkdtempSync(join(tmpdir(), "hud-git-groupe-"));
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=essai", "-c", "user.email=essai@exemple.org", ...a], { cwd, encoding: "utf8", windowsHide: true });
const depot = join(racine, "depot");
before(() => {
  mkdirSync(join(depot, "sous dossier"), { recursive: true });
  git(depot, "init", "-q", "-b", "principale");
  git(depot, "config", "core.autocrlf", "false");
  git(depot, "commit", "-q", "--allow-empty", "-m", "début");
});
after(() => rmSync(racine, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

/** Le nombre de programmes git lancés pendant un geste : git écrit lui-même un fichier de suivi par programme. */
async function programmes(geste: () => Promise<unknown>): Promise<number> {
  const suivi = mkdtempSync(join(racine, "suivi-"));
  process.env.GIT_TRACE2_EVENT = suivi.replace(/\\/g, "/");
  try {
    await geste();
  } finally {
    delete process.env.GIT_TRACE2_EVENT;
  }
  return readdirSync(suivi).length;
}

test("un fichier neuf se montre comme git le montrerait", async () => {
  const cas: Record<string, string | Buffer> = {
    "a.txt": "un\ndeux\n",
    "une-ligne.txt": "seule\n",
    "sans-fin.txt": "un\ndeux",
    "vide.txt": "",
    "windows.txt": "un\r\ndeux\r\n",
    "sous dossier/été.md": "# été\n\n",
    "image.bin": Buffer.from([1, 0, 2, 3]),
  };
  for (const [nom, contenu] of Object.entries(cas)) {
    writeFileSync(join(depot, nom), contenu);
    const r = spawnSync("git", ["-c", "core.quotepath=false", "diff", "--no-index", "--", process.platform === "win32" ? "NUL" : "/dev/null", nom], { cwd: depot, encoding: "utf8", windowsHide: true });
    const attendu = r.stdout.replace(/^index .*\n/m, "");
    assert.equal((await diffNeuf(depot, nom))!.diff, attendu, nom);
  }
  assert.equal((await diffNeuf(depot, "sans-fin.txt"))!.added, 2);
  assert.equal(await diffNeuf(depot, "absent"), null);
});

test("cent fichiers neufs ne lancent pas cent programmes", async () => {
  for (let i = 0; i < 100; i++) writeFileSync(join(depot, `n${i}.txt`), "x\n");
  let etat: Awaited<ReturnType<typeof gitState>>;
  const n = await programmes(async () => (etat = await gitState(depot)));
  assert.ok(n > 0 && n <= 10, `${n} programmes`);
  assert.equal(etat!.files.filter((f) => /^n\d+\.txt$/.test(f.path) && f.added === 1).length, 100);
  assert.equal(etat!.branch, "principale");
});

test("la page des dépôts : branche, état et adresse, deux programmes par dépôt", async () => {
  const roots = join(racine, "atelier");
  for (const n of ["un", "deux", "trois"]) {
    mkdirSync(join(roots, n), { recursive: true });
    git(join(roots, n), "init", "-q", "-b", "b-" + n);
    git(join(roots, n), "commit", "-q", "--allow-empty", "-m", "début");
  }
  git(join(roots, "un"), "remote", "add", "origin", "https://github.com/exemple/un.git");
  writeFileSync(join(roots, "deux", "neuf.txt"), "x");
  git(join(roots, "trois"), "checkout", "-q", "--detach");
  let repos: Awaited<ReturnType<typeof listGitRepos>> = [];
  const n = await programmes(async () => (repos = await listGitRepos([roots], [])));
  assert.ok(n > 0 && n <= 6, `${n} programmes`);
  assert.deepEqual(repos.map((r) => [r.name, r.branch, r.dirty, r.forge]).sort(), [["deux", "b-deux", 1, "local"], ["trois", null, 0, "local"], ["un", "b-un", 0, "github"]]);
});
