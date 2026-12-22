// La copie de travail isolée : créée d'un commit, sur sa branche ; validée,
// poussée vers un dépôt distant (ici un dépôt local, rien ne sort de la machine) ;
// et retirée seulement si rien ne s'y perd.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { addWorktree, branchName, commitAll, discreet, mergeRequestUrl, publish, reason, remoteWeb, removeWorktree, slug, standing } from "../src/worktree.ts";

let dir: string;
let n = 0;
const g = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

/** Un dépôt d'essai avec un commit, une identité locale, et au besoin un dépôt distant local. */
function depot(distant = false): { repo: string; copies: string; bare: string } {
  const base = join(dir, "d" + ++n);
  const repo = join(base, "depot");
  mkdirSync(join(repo, "src"), { recursive: true });
  g(repo, "init", "-q", "-b", "main");
  g(repo, "config", "user.name", "Essai");
  g(repo, "config", "user.email", "essai@example.invalid");
  g(repo, "config", "commit.gpgsign", "false");
  g(repo, "config", "core.autocrlf", "false"); // sous Windows git changerait les fins de ligne à la copie
  writeFileSync(join(repo, "src", "a.txt"), "un\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "départ");
  const bare = join(base, "distant.git");
  if (distant) {
    g(base, "init", "-q", "--bare", "distant.git");
    g(repo, "remote", "add", "origin", bare);
    g(repo, "push", "-q", "origin", "main");
  }
  return { repo: realpathSync.native(repo), copies: join(base, "copies"), bare };
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-copie-"));
});
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

test("le nom de la branche : un préfixe, le dossier, un bout d'identifiant — rien que git refuserait", () => {
  assert.equal(slug("Projet d'Été — n°2 !"), "projet-d-ete-n-2");
  assert.equal(slug("  "), "");
  assert.equal(slug("¡Hola, monde"), "hola-monde"); // pas de tiret en tête
  assert.equal(slug("a".repeat(40) + " b"), "a".repeat(32));
  assert.equal(slug("abc def ghi", 4), "abc"); // coupé sur un tiret : le tiret part aussi
  assert.equal(branchName("cockpit/", "Mon Projet", "1A2b3c4d-5e6f"), "cockpit/mon-projet-1a2b3c4d");
  assert.equal(branchName("", "", "abc"), "session-abc");
  assert.equal(branchName("/moi//essai ~^:/", "x", "12345678"), "moi/essai/x-12345678");
});

test("ce que git répond se dit sans secret, en une ligne", () => {
  assert.equal(discreet("fatal: unable to access 'https://moi:jeton-secret@exemple.org/a/b.git/'"), "fatal: unable to access 'https://exemple.org/a/b.git/'");
  assert.equal(discreet("git@exemple.org:a/b.git"), "git@exemple.org:a/b.git");
  assert.equal(reason({ ok: false, out: "", err: "remote: Permission denied\nfatal: unable to access 'https://x:y@h.org/a/b'\n" }, "?"), "Permission denied");
  assert.equal(reason({ ok: false, out: "", err: "To https://x:y@h.org/a/b\n ! [rejected] main -> main (fetch first)\n" }, "?"), "! [rejected] main -> main (fetch first)");
  assert.equal(reason({ ok: false, out: "", err: "" }, "git a refusé"), "git a refusé");
});

test("la page de la demande de fusion se déduit de l'adresse du dépôt, chez les hébergeurs connus", () => {
  assert.deepEqual(remoteWeb("https://github.com/qui/quoi.git"), { host: "github.com", path: "qui/quoi" });
  assert.deepEqual(remoteWeb("git@github.com:qui/quoi.git"), { host: "github.com", path: "qui/quoi" });
  assert.deepEqual(remoteWeb("ssh://git@GitLab.exemple.org:2222/groupe/sous/projet.git"), { host: "gitlab.exemple.org", path: "groupe/sous/projet" });
  assert.deepEqual(remoteWeb("https://moi:jeton@github.com/qui/quoi"), { host: "github.com", path: "qui/quoi" });
  assert.equal(remoteWeb("C:\\depots\\distant.git"), null);
  assert.equal(remoteWeb("/srv/git/distant.git"), null);
  assert.equal(remoteWeb("file:///srv/git/distant.git"), null);
  assert.equal(remoteWeb("https://github.com/seul"), null);
  assert.equal(mergeRequestUrl("git@github.com:qui/quoi.git", "main", "cockpit/essai-1a2b"), "https://github.com/qui/quoi/compare/main...cockpit%2Fessai-1a2b?expand=1");
  assert.equal(mergeRequestUrl("https://moi:jeton@github.com/qui/quoi.git", null, "b"), "https://github.com/qui/quoi/compare/b?expand=1");
  assert.equal(
    mergeRequestUrl("https://gitlab.com/groupe/projet.git", "main", "cockpit/x"),
    "https://gitlab.com/groupe/projet/-/merge_requests/new?merge_request%5Bsource_branch%5D=cockpit%2Fx&merge_request%5Btarget_branch%5D=main",
  );
  assert.equal(mergeRequestUrl("ssh://git@revue.exemple.org:29418/projet/code", "main", "b"), null); // hébergeur inconnu : on pousse, sans deviner la page
  assert.equal(mergeRequestUrl("/srv/git/distant.git", "main", "b"), null);
  assert.equal(mergeRequestUrl("https://github.exemple.org/qui/quoi.git", "main", "b"), null); // un nom qui ressemble n'est pas l'hébergeur
});

test("une copie isolée part du dernier commit, sur sa branche, sans toucher au dépôt d'origine", async () => {
  const d = depot();
  writeFileSync(join(d.repo, "src", "en-cours.txt"), "pas validé\n"); // le travail en cours de l'humain dans son dépôt
  const { worktree: w, cwd } = await addWorktree(join(d.repo, "src"), join(d.copies, "s1"), "cockpit/essai-1");
  assert.equal(w.repo, d.repo);
  assert.equal(w.origin, join(d.repo, "src"));
  assert.equal(w.branch, "cockpit/essai-1");
  assert.equal(w.base, "main");
  assert.equal(w.dir, realpathSync.native(join(d.copies, "s1")));
  assert.equal(cwd, join(w.dir, "src")); // le même sous-dossier, dans la copie
  assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), "un\n");
  assert.equal(existsSync(join(cwd, "en-cours.txt")), false); // la copie part du commit, pas du travail en cours
  assert.equal(g(w.dir, "branch", "--show-current"), "cockpit/essai-1");
  assert.equal(g(d.repo, "branch", "--show-current"), "main");
  assert.equal(g(d.repo, "status", "--porcelain"), "?? src/en-cours.txt");
  assert.deepEqual(await standing(w), { dirty: 0, ahead: 0, remote: null, unpushed: null });
  // Deux sessions, deux copies : la même branche ne se prend pas deux fois, le même dossier non plus.
  await assert.rejects(() => addWorktree(d.repo, join(d.copies, "s2"), "cockpit/essai-1"), /copie isolée impossible/);
  await assert.rejects(() => addWorktree(d.repo, join(d.copies, "s1"), "cockpit/essai-2"), /existe déjà/);
  // Une branche qui existe déjà, même sortie nulle part, n'est jamais reprise ni remise à zéro.
  g(d.repo, "branch", "cockpit/ancienne");
  writeFileSync(join(d.repo, "src", "a.txt"), "deux\n");
  g(d.repo, "commit", "-q", "-am", "la suite");
  const ancienne = g(d.repo, "rev-parse", "cockpit/ancienne");
  await assert.rejects(() => addWorktree(d.repo, join(d.copies, "s3"), "cockpit/ancienne"), /copie isolée impossible/);
  assert.equal(g(d.repo, "rev-parse", "cockpit/ancienne"), ancienne);
  const autre = await addWorktree(d.repo, join(d.copies, "s2"), "cockpit/essai-2");
  assert.equal(autre.cwd, autre.worktree.dir);
});

/** Le nom court 8.3 d'un dossier sous Windows (vide si le volume n'en fabrique pas). */
function nomCourt(p: string): string {
  const out = execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", "(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:CHEMIN).ShortPath"], {
    env: { ...process.env, CHEMIN: p },
    encoding: "utf8",
  });
  return out.trim();
}

// Sous Windows, un dossier temporaire peut s'écrire en nom court (C:\Users\RUNNER~1\…, version publique du 22/12) :
// git rend le nom long, Node gardait le court, et le sous-dossier de la copie se perdait.
test("un dossier donné en nom court 8.3 : la copie garde son sous-dossier, les chemins sont canoniques", { skip: process.platform !== "win32" && "Windows seulement" }, async (t) => {
  const d = depot();
  const court = nomCourt(join(d.repo, "src"));
  if (!court || court.toLowerCase() === join(d.repo, "src").toLowerCase()) return t.skip("ce volume ne fabrique pas de noms courts");
  const { worktree: w, cwd } = await addWorktree(court, join(d.copies, "s1"), "cockpit/court");
  assert.equal(w.repo, d.repo);
  assert.equal(w.origin, join(d.repo, "src"));
  assert.equal(cwd, join(w.dir, "src"));
});

test("pas de copie isolée hors d'un dépôt, ni d'un dépôt sans commit", async () => {
  const hors = join(dir, "hors-git");
  mkdirSync(hors);
  await assert.rejects(() => addWorktree(hors, join(dir, "c-hors"), "b"), /pas un dépôt git/);
  const vide = join(dir, "vide");
  mkdirSync(vide);
  g(vide, "init", "-q");
  await assert.rejects(() => addWorktree(vide, join(dir, "c-vide"), "b"), /pas encore de commit/);
  assert.equal(existsSync(join(dir, "c-hors")), false);
  assert.equal(existsSync(join(dir, "c-vide")), false);
});

test("valider prend tout ce qui est modifié, sous un message ; rien à valider est dit", async () => {
  const d = depot();
  const { worktree: w } = await addWorktree(d.repo, join(d.copies, "s1"), "cockpit/v-1");
  await assert.rejects(() => commitAll(w, "rien"), /rien à valider/);
  writeFileSync(join(w.dir, "src", "a.txt"), "deux\n");
  writeFileSync(join(w.dir, "neuf.txt"), "neuf\n");
  assert.deepEqual(await standing(w), { dirty: 2, ahead: 0, remote: null, unpushed: null });
  await assert.rejects(() => commitAll(w, "   "), /il faut un message/);
  const court = await commitAll(w, "  Deux fichiers  ");
  assert.equal(court, g(w.dir, "rev-parse", "--short", "HEAD"));
  assert.equal(g(w.dir, "log", "-1", "--format=%s"), "Deux fichiers");
  assert.equal(g(w.dir, "show", "--stat", "--format=", "HEAD").includes("neuf.txt"), true);
  assert.deepEqual(await standing(w), { dirty: 0, ahead: 1, remote: null, unpushed: null });
  // Le dépôt d'origine, lui, n'a pas bougé.
  assert.equal(g(d.repo, "log", "--oneline").split("\n").length, 1);
  assert.equal(readFileSync(join(d.repo, "src", "a.txt"), "utf8"), "un\n");
});

test("pousser envoie la branche, et elle seule, vers le dépôt distant ; ce qui manque est dit", async () => {
  const sans = depot();
  const seul = (await addWorktree(sans.repo, join(sans.copies, "s1"), "cockpit/p-0")).worktree;
  await assert.rejects(() => publish(seul), /pas de dépôt distant/);
  const d = depot(true);
  g(d.repo, "remote", "add", "amont", join(dir, "ailleurs.git")); // un second dépôt distant, avant « origin » dans la liste
  const { worktree: w } = await addWorktree(d.repo, join(d.copies, "s1"), "cockpit/p-1");
  await assert.rejects(() => publish(w), /aucun commit de plus que main/);
  writeFileSync(join(w.dir, "neuf.txt"), "neuf\n");
  await assert.rejects(() => publish(w), /ne sont pas validées/);
  await commitAll(w, "Un fichier");
  assert.deepEqual(await standing(w), { dirty: 0, ahead: 1, remote: "origin", unpushed: null });
  assert.deepEqual(await publish(w), { remote: "origin", url: null }); // un dépôt local : aucune page à ouvrir
  assert.equal(g(d.bare, "rev-parse", "refs/heads/cockpit/p-1"), g(w.dir, "rev-parse", "HEAD"));
  assert.equal(g(d.bare, "rev-parse", "refs/heads/main"), g(d.repo, "rev-parse", "main")); // la branche principale du dépôt distant n'a pas bougé
  assert.deepEqual(await standing(w), { dirty: 0, ahead: 1, remote: "origin", unpushed: 0 });
  writeFileSync(join(w.dir, "suite.txt"), "suite\n");
  await commitAll(w, "La suite");
  assert.deepEqual(await standing(w), { dirty: 0, ahead: 2, remote: "origin", unpushed: 1 });
  // Un dépôt distant qui ne répond pas : dit en clair, sans rien d'autre.
  g(w.dir, "remote", "set-url", "origin", join(dir, "absent.git"));
  await assert.rejects(() => publish(w), /envoi refusé/);
});

test("supprimer la session ne perd rien : la copie reste tant qu'elle porte du travail non validé, la branche tant qu'elle n'est pas fusionnée", async () => {
  const d = depot();
  // 1. Rien n'a été fait : la copie et sa branche partent.
  const a = (await addWorktree(d.repo, join(d.copies, "a"), "cockpit/a")).worktree;
  assert.equal(await removeWorktree(a), "removed");
  assert.equal(existsSync(a.dir), false);
  assert.equal(g(d.repo, "branch", "--list", "cockpit/a"), "");
  // 2. Des modifications non validées : tout reste.
  const b = (await addWorktree(d.repo, join(d.copies, "b"), "cockpit/b")).worktree;
  writeFileSync(join(b.dir, "brouillon.txt"), "pas validé\n");
  assert.equal(await removeWorktree(b), "kept");
  assert.equal(readFileSync(join(b.dir, "brouillon.txt"), "utf8"), "pas validé\n");
  assert.notEqual(g(d.repo, "branch", "--list", "cockpit/b"), "");
  // 3. Un commit non fusionné : la copie part (rien n'y est en suspens), la branche reste avec son commit.
  const c = (await addWorktree(d.repo, join(d.copies, "c"), "cockpit/c")).worktree;
  writeFileSync(join(c.dir, "fait.txt"), "validé\n");
  await commitAll(c, "Du travail");
  const commit = g(c.dir, "rev-parse", "HEAD");
  assert.equal(await removeWorktree(c), "removed");
  assert.equal(existsSync(c.dir), false);
  assert.equal(g(d.repo, "rev-parse", "refs/heads/cockpit/c"), commit);
  // 4. Le dossier a déjà disparu (effacé à la main) : rien ne casse.
  const e = (await addWorktree(d.repo, join(d.copies, "e"), "cockpit/e")).worktree;
  rmSync(e.dir, { recursive: true, force: true });
  assert.equal(await removeWorktree(e), "removed");
  assert.equal(g(d.repo, "worktree", "list").split("\n").length, 2); // le dépôt, et la copie « b » gardée
});
