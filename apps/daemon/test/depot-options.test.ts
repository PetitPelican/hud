// Branches, travail mis de côté, étiquettes, fichiers à jeter : chaque geste sur un vrai dépôt temporaire. Ce qu'on
// vérifie surtout : un geste refusé ne change rien, et ce qu'un geste enlève se retrouve.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { corbeilleFactice } from "../src/corbeille.ts";
import * as o from "../src/depot-options.ts";
import { commitDe, lireDepot, verifierServeur } from "../src/depot.ts";
import { gitState } from "../src/git.ts";
import { historique } from "../src/suppression.ts";
import { standing } from "../src/worktree.ts";

let dir: string;
let n = 0;
const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
const lire = (repo: string, f: string) => readFileSync(join(repo, f), "utf8");
const ecrire = (repo: string, f: string, t: string) => (mkdirSync(join(repo, f, ".."), { recursive: true }), writeFileSync(join(repo, f), t));
/** Tout ce qui compte d'un dépôt : ses références, son index et ses fichiers. */
const photo = (repo: string) => [g(repo, "for-each-ref"), g(repo, "rev-parse", "HEAD"), g(repo, "symbolic-ref", "HEAD"), g(repo, "status", "--porcelain", "-uall"), g(repo, "diff", "HEAD"), readdirSync(repo).join()].join("\n");

before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-options-"));
  writeFileSync(join(dir, "gitconfig"), "");
  process.env.GIT_CONFIG_GLOBAL = join(dir, "gitconfig");
  process.env.GIT_CONFIG_NOSYSTEM = "1";
});
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

function depot(): { repo: string; bare: string; commit: (f: string, t: string, m: string) => string } {
  const base = realpathSync.native(mkdirSync(join(dir, "o" + ++n), { recursive: true })!);
  const repo = join(base, "depot");
  const bare = join(base, "distant.git");
  mkdirSync(repo);
  g(repo, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "Essai"], ["user.email", "essai@example.invalid"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) g(repo, "config", k, v);
  const commit = (f: string, t: string, m: string) => (ecrire(repo, f, t), g(repo, "add", "--", f), g(repo, "commit", "-q", "-m", m, "--", f), g(repo, "rev-parse", "HEAD"));
  commit("a.txt", "un\n", "départ");
  commit("dossier/b.txt", "deux\n", "suite");
  g(base, "init", "-q", "--bare", "-b", "main", "distant.git");
  g(repo, "remote", "add", "origin", bare);
  g(repo, "push", "-q", "-u", "origin", "main");
  return { repo, bare, commit };
}

test("lire un dépôt ne prend jamais son verrou : HUD ne fait pas échouer le geste d'un agent", async () => {
  const { repo } = depot();
  const index = join(repo, ".git", "index");
  utimesSync(join(repo, "a.txt"), new Date(), new Date(Date.now() - 9e8));
  const { files, diff } = await gitState(repo);
  assert.deepEqual({ files, diff }, { files: [], diff: "" }, "une date changée n'est pas un changement");
  for (const [nom, lecture] of [
    ["les fichiers modifiés", () => gitState(repo)],
    ["l'onglet Git", () => lireDepot(repo)],
    ["la suppression d'un dossier", () => historique(repo)],
    ["une copie de travail", () => standing({ dir: repo, branch: "main", base: "main" } as Parameters<typeof standing>[0])],
  ] as const) {
    // Une date changée sans contenu changé : une lecture ordinaire de git en profiterait pour réécrire l'index.
    utimesSync(join(repo, "a.txt"), new Date(), new Date(Date.now() - 1e8 - Math.random() * 1e8));
    const avant = readFileSync(index);
    await lecture();
    assert.ok(readFileSync(index).equals(avant), `${nom} : l'index n'a pas bougé`);
  }
});

test("dépôt pris par un autre programme : le refus le dit en clair, et rien n'a changé", async () => {
  const { repo } = depot();
  ecrire(repo, "a.txt", "en cours\n");
  writeFileSync(join(repo, ".git", "index.lock"), "");
  await assert.rejects(o.mettreDeCote(repo, ["a.txt"], ""), /autre programme utilise ce dépôt/);
  await assert.rejects(commitDe(repo, "x", ["a.txt"]), /autre programme utilise ce dépôt/);
  assert.equal(lire(repo, "a.txt"), "en cours\n");
  assert.equal(g(repo, "stash", "list"), "");
});

test("le dernier commit s'amende et se défait tant qu'il n'est pas envoyé ; ensuite, non", async () => {
  const { repo, commit } = depot();
  const envoye = g(repo, "rev-parse", "HEAD");
  await assert.rejects(commitDe(repo, "autre", [], envoye), /déjà sur le serveur/);
  await assert.rejects(o.defaireCommit(repo, envoye), /déjà sur le serveur/);
  const mien = commit("a.txt", "trois\n", "brouillon");
  ecrire(repo, "neuf.txt", "x\n");
  await commitDe(repo, "", ["neuf.txt"], mien);
  assert.equal(g(repo, "log", "-1", "--format=%s"), "brouillon", "sans message, il garde le sien");
  assert.equal(g(repo, "show", "--name-only", "--format=", "HEAD"), "a.txt\nneuf.txt");
  await assert.rejects(commitDe(repo, "x", [], mien), /autre commit est arrivé/);
  await commitDe(repo, "propre", [], g(repo, "rev-parse", "HEAD"));
  assert.equal(g(repo, "log", "-1", "--format=%s"), "propre");
  assert.equal(g(repo, "rev-list", "--count", "origin/main..HEAD"), "1");
  const r = await o.defaireCommit(repo, g(repo, "rev-parse", "HEAD"));
  assert.equal(r.message, "propre");
  assert.equal(g(repo, "rev-parse", "HEAD"), envoye);
  assert.equal(lire(repo, "a.txt"), "trois\n", "les fichiers restent comme ils étaient");
  assert.deepEqual((await lireDepot(repo)).fichiers.map((f) => f.path).sort(), ["a.txt", "neuf.txt"]);
  await commitDe(repo, "refait", ["neuf.txt"]);
  assert.equal(g(repo, "show", "--name-only", "--format=", "HEAD"), "neuf.txt");
});

test("une branche : créée, quittée, renommée, supprimée ; jamais celle dont des commits n'existent que là", async () => {
  const { repo, commit } = depot();
  for (const mauvais of ["", " ", "-D", "a b", "a..b", "@{-1}", "x.lock"]) await assert.rejects(o.creerBranche(repo, mauvais, null, true), /nom possible/, mauvais);
  ecrire(repo, "a.txt", "en cours\n");
  await o.creerBranche(repo, "essai/un", null, true);
  assert.equal(lire(repo, "a.txt"), "en cours\n", "le travail en cours suit");
  await assert.rejects(o.creerBranche(repo, "main", null, false), /existe déjà/);
  await commitDe(repo, "sur la branche", ["a.txt"]);
  ecrire(repo, "a.txt", "encore\n");
  const avant = photo(repo);
  await assert.rejects(o.basculer(repo, "main", false), /seraient écrasés/);
  assert.equal(photo(repo), avant);
  g(repo, "checkout", "--", "a.txt");
  await o.basculer(repo, "main", false);
  await assert.rejects(o.supprimerBranche(repo, "main"), /en cours/);
  await assert.rejects(o.supprimerBranche(repo, "essai/un"), /1 commit de « essai\/un » n'existe nulle part/);
  await o.renommerBranche(repo, "essai/un", "deux");
  assert.deepEqual((await lireDepot(repo)).branches!.map((b) => b.nom).sort(), ["deux", "main"]);
  assert.deepEqual(await o.fusionner(repo, "deux", false), { fusionnes: 1 });
  const { sha } = await o.supprimerBranche(repo, "deux");
  assert.equal(g(repo, "cat-file", "-t", sha), "commit");
  commit("c.txt", "c\n", "c");
  await o.creerBranche(repo, "d'avant", sha, false);
  assert.equal(g(repo, "rev-parse", "refs/heads/d'avant"), sha);
});

test("une branche du serveur seulement : y aller la crée ici, reliée ; ouverte dans une copie, elle est laissée", async () => {
  const { repo, bare } = depot();
  g(repo, "push", "-q", "origin", "main:refs/heads/labo/x");
  let d = await lireDepot(repo);
  assert.deepEqual(d.branches!.filter((b) => b.distante).map((b) => b.nom), ["origin/labo/x"]);
  assert.deepEqual(d.historique[0]!.distantes!.sort(), ["origin/labo/x", "origin/main"]);
  await o.basculer(repo, "origin/labo/x", true);
  assert.equal(g(repo, "rev-parse", "--abbrev-ref", "@{u}"), "origin/labo/x");
  g(repo, "worktree", "add", "-q", join(bare, "..", "copie"), "main");
  d = await lireDepot(repo);
  assert.equal(d.branches!.find((b) => b.nom === "main")!.ailleurs, true);
  await assert.rejects(o.renommerBranche(repo, "main", "x"), /autre copie/);
  await assert.rejects(o.supprimerBranche(repo, "main"), /autre copie/);
});

test("fusion, reprise et annulation : un conflit ne laisse aucune trace", async () => {
  const { repo, commit } = depot();
  await o.creerBranche(repo, "cote", null, true);
  const conflit = commit("a.txt", "côté\n", "côté change a");
  const simple = commit("n.txt", "n\n", "côté ajoute n");
  await o.basculer(repo, "main", false);
  const mien = commit("a.txt", "principal\n", "principal change a");
  ecrire(repo, "dossier/b.txt", "pas fini\n");
  const avant = photo(repo);
  await assert.rejects(o.fusionner(repo, "cote", false), /ont changé a\.txt/);
  assert.equal(photo(repo), avant, "fusion");
  await assert.rejects(o.reprendreCommit(repo, conflit, false), /ont changé a\.txt/);
  assert.equal(photo(repo), avant, "reprise");
  await assert.rejects(o.reprendreCommit(repo, mien, false), /déjà dans cette branche/);
  await assert.rejects(o.reprendreCommit(repo, simple, true), /n'est pas dans cette branche/);
  await o.reprendreCommit(repo, simple, false);
  assert.equal(lire(repo, "n.txt"), "n\n");
  await o.reprendreCommit(repo, mien, true);
  assert.equal(lire(repo, "a.txt"), "un\n");
  assert.equal(lire(repo, "dossier/b.txt"), "pas fini\n");
});

test("une fusion restée en cours s'abandonne ; sans elle, rien à abandonner", async () => {
  const { repo, commit } = depot();
  await assert.rejects(o.abandonner(repo), /aucune opération/);
  await o.creerBranche(repo, "cote", null, true);
  commit("a.txt", "côté\n", "c");
  await o.basculer(repo, "main", false);
  commit("a.txt", "principal\n", "p");
  assert.throws(() => g(repo, "merge", "cote"));
  await assert.rejects(o.basculer(repo, "cote", false), /fusion/);
  await o.abandonner(repo);
  assert.equal(lire(repo, "a.txt"), "principal\n");
});

test("jeter : la version d'aujourd'hui part à la Corbeille, celle du commit revient ; si la Corbeille refuse, rien ne bouge", async () => {
  const { repo } = depot();
  const bac = join(repo, "..", "corbeille");
  mkdirSync(bac);
  const remettre = () => {
    ecrire(repo, "a.txt", "modifié\n");
    ecrire(repo, "neuf/é x.txt", "neuf\n");
    ecrire(repo, "annonce.txt", "indexé\n");
    g(repo, "add", "annonce.txt");
    g(repo, "mv", "dossier/b.txt", "dossier/renomme.txt");
    ecrire(repo, "garde.txt", "à garder\n");
  };
  remettre();
  const tous = ["a.txt", "neuf/é x.txt", "annonce.txt", "dossier/renomme.txt"];
  const avant = photo(repo);
  await assert.rejects(o.jeterChangements(repo, tous, { possible: async () => "non", jeter: async () => Promise.reject(new Error("pleine")) }), /rien n'a été jeté : pleine/);
  assert.equal(photo(repo), avant);
  await assert.rejects(o.jeterChangements(repo, ["../dehors.txt"], corbeilleFactice(bac)), /relis la liste/);
  assert.deepEqual(await o.jeterChangements(repo, tous, corbeilleFactice(bac)), { jetes: 4 });
  assert.equal(lire(repo, "a.txt"), "un\n");
  assert.equal(lire(repo, "dossier/b.txt"), "deux\n");
  assert.equal(g(repo, "status", "--porcelain", "-uall"), "?? garde.txt");
  const jete = join(bac, readdirSync(bac)[0]!);
  assert.deepEqual([lire(jete, "a.txt"), lire(jete, "neuf/é x.txt"), lire(jete, "annonce.txt"), lire(jete, "dossier/renomme.txt")], ["modifié\n", "neuf\n", "indexé\n", "deux\n"]);
  rmSync(join(repo, "a.txt"));
  await o.jeterChangements(repo, ["a.txt"], corbeilleFactice(bac));
  assert.equal(lire(repo, "a.txt"), "un\n", "un fichier supprimé revient");
});

test("mettre de côté ne prend que les fichiers choisis, et les rend entiers ou pas du tout", async () => {
  const { repo, commit } = depot();
  ecrire(repo, "a.txt", "à moi\n");
  ecrire(repo, "neuf.txt", "neuf\n");
  ecrire(repo, "dossier/b.txt", "reste\n");
  await o.mettreDeCote(repo, ["a.txt", "neuf.txt"], "mon essai");
  assert.equal(g(repo, "status", "--porcelain", "-uall"), " M dossier/b.txt");
  const [r] = (await lireDepot(repo)).remises!;
  assert.equal(r!.texte, "mon essai");
  assert.deepEqual((await o.voirCote(repo, r!.sha)).fichiers.map((f) => f.path).sort(), ["a.txt", "neuf.txt"]);
  ecrire(repo, "neuf.txt", "un autre\n");
  let avant = photo(repo);
  await assert.rejects(o.reprendreCote(repo, r!.sha, false), /neuf\.txt existe déjà/);
  assert.equal(photo(repo), avant);
  rmSync(join(repo, "neuf.txt"));
  await o.reprendreCote(repo, r!.sha, true);
  assert.equal(lire(repo, "a.txt"), "à moi\n");
  assert.equal((await lireDepot(repo)).remises!.length, 1, "gardé de côté aussi");
  rmSync(join(repo, "neuf.txt"));
  commit("a.txt", "ailleurs\n", "a change entre-temps");
  avant = photo(repo);
  await assert.rejects(o.reprendreCote(repo, r!.sha, false), /ont changé depuis \(a\.txt\)/);
  assert.equal(photo(repo), avant);
  await o.oublierCote(repo, r!.sha);
  await assert.rejects(o.oublierCote(repo, r!.sha), /n'est plus de côté/);
});

test("ignorer un fichier neuf, même au nom piégeux ; un fichier suivi, non", async () => {
  const { repo } = depot();
  writeFileSync(join(repo, ".gitignore"), "bruit");
  ecrire(repo, "note [1].txt", "x");
  ecrire(repo, "note 1.txt", "x");
  await o.ignorer(repo, "note [1].txt");
  assert.deepEqual((await lireDepot(repo)).fichiers.map((f) => f.path).sort(), [".gitignore", "note 1.txt"]);
  ecrire(repo, "a.txt", "z");
  await assert.rejects(o.ignorer(repo, "a.txt"), /suit déjà/);
});

test("étiquettes : posée, envoyée seule, retirée d'ici ; celle du serveur n'est jamais remplacée", async () => {
  const { repo, bare, commit } = depot();
  const sha = commit("a.txt", "v1\n", "v1");
  await o.creerEtiquette(repo, "v1", sha);
  assert.deepEqual((await lireDepot(repo)).historique[0]!.etiquettes, ["v1"]);
  await o.envoyerEtiquette(repo, "v1");
  assert.equal(g(bare, "rev-parse", "v1"), sha);
  assert.notEqual(g(bare, "rev-parse", "main"), sha, "la branche, elle, n'est pas partie");
  await o.retirerEtiquette(repo, "v1");
  await o.creerEtiquette(repo, "v1", commit("a.txt", "v2\n", "v2"));
  await assert.rejects(o.envoyerEtiquette(repo, "v1"), /pas partie/);
  assert.equal(g(bare, "rev-parse", "v1"), sha);
});

test("un serveur se relie sans identifiant dans l'adresse, et se délie", async () => {
  const { repo, bare } = depot();
  for (const a of ["ext::sh -c x", "--upload-pack=x", "pas une adresse", ""]) await assert.rejects(o.ajouterServeur(repo, "autre", a), /pas celle d'un dépôt/, a);
  await assert.rejects(o.ajouterServeur(repo, "autre", "https://moi:jeton@example.invalid/x.git"), /identifiant ou un jeton/);
  await assert.rejects(o.ajouterServeur(repo, "-x", bare), /nom de serveur/);
  await assert.rejects(o.ajouterServeur(repo, "origin", bare), /déjà relié/);
  await o.ajouterServeur(repo, "autre", bare);
  assert.deepEqual((await lireDepot(repo)).distants!.map((d) => d.nom).sort(), ["autre", "origin"]);
  await o.retirerServeur(repo, "autre");
  await assert.rejects(o.retirerServeur(repo, "autre"), /plus relié/);
});

test("le graphe : ce qui est à récupérer, la branche seule ou toutes, et la suite", async () => {
  const { repo, bare, commit } = depot();
  const ami = join(repo, "..", "ami");
  g(join(repo, ".."), "clone", "-q", bare, "ami");
  g(ami, "-c", "user.name=Ami", "-c", "user.email=ami@example.invalid", "commit", "-q", "--allow-empty", "-m", "de l'ami");
  g(ami, "push", "-q");
  await o.creerBranche(repo, "cote", null, true);
  commit("c.txt", "c\n", "à côté");
  await o.basculer(repo, "main", false);
  commit("a.txt", "x\n", "à moi");
  await verifierServeur(repo);
  const de = async (vue: "branche" | "toutes", combien = 60) => lireDepot(repo, false, { vue, combien });
  const d = await de("branche");
  assert.deepEqual(d.historique.filter((c) => c.entrant).map((c) => c.sujet), ["de l'ami"]);
  assert.ok(!d.historique.some((c) => c.sujet === "à côté"));
  assert.ok((await de("toutes")).historique.some((c) => c.sujet === "à côté"));
  const court = await de("toutes", 2);
  assert.deepEqual([court.historique.length, court.suite, d.suite], [2, true, false]);
});

test("ce qui change dans un fichier, neuf, renommé ou non ; un commit comparé au serveur et à une branche", async () => {
  const { repo, commit } = depot();
  ecrire(repo, "a.txt", "changé\n");
  ecrire(repo, "é neuf.txt", "x\n");
  assert.match((await o.diffFichier(repo, "a.txt")).diff, /-un\n\+changé/);
  assert.match((await o.diffFichier(repo, "é neuf.txt")).diff, /\+x/);
  await assert.rejects(o.diffFichier(repo, "../x"), /plus de modification/);
  g(repo, "checkout", "--", "a.txt");
  await o.creerBranche(repo, "cote", null, true);
  const c = commit("c.txt", "c\n", "c");
  await assert.rejects(o.comparer(repo, c, "serveur"), /pas sur le serveur/);
  g(repo, "push", "-q", "origin", "main:refs/heads/cote");
  for (const avec of ["ici", "serveur", "main"]) assert.deepEqual((await o.comparer(repo, c, avec)).fichiers.map((f) => f.path), avec === "ici" ? [] : ["c.txt"], avec);
  await assert.rejects(o.comparer(repo, c, "--output=x"), /plus là/);
  assert.ok(!existsSync(join(repo, "x")));
});
