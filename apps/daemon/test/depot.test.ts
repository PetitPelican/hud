// Commit, envoi et récupération de l'humain, sur de vrais dépôts temporaires. Le « serveur » est un dépôt nu
// local : rien ne sort de la machine. La configuration git du poste est écartée.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { aLairSecret, commitDe, detailCommit, lireDepot, marquerAgent, pousser, raison, recuperer, sansSecret, verifierServeur, type Montre } from "../src/depot.ts";

let dir: string;
let n = 0;
const g = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
const ecrire = (repo: string, f: string, t: string) => writeFileSync(join(repo, f), t);

before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-depot-"));
  writeFileSync(join(dir, "gitconfig"), "");
  process.env.GIT_CONFIG_GLOBAL = join(dir, "gitconfig");
  process.env.GIT_CONFIG_NOSYSTEM = "1";
});
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

function reglages(repo: string): void {
  g(repo, "config", "user.name", "Essai");
  g(repo, "config", "user.email", "essai@example.invalid");
  g(repo, "config", "commit.gpgsign", "false");
  g(repo, "config", "core.autocrlf", "false");
}

/** Un dépôt avec un commit et son serveur (un dépôt nu à côté). */
function depot(distant = true): { repo: string; bare: string; base: string } {
  const base = realpathSync.native(mkdirSync(join(dir, "d" + ++n), { recursive: true })!);
  const repo = join(base, "depot");
  const bare = join(base, "distant.git");
  mkdirSync(repo);
  g(repo, "init", "-q", "-b", "main");
  reglages(repo);
  for (const [f, t] of [["a.txt", "un\n"], ["b.txt", "deux\n"], ["à supprimer é.txt", "trois\n"], ["ancien nom.txt", "quatre\nlignes\nassez\nlongues\n"], ["d'autrui.txt", "cinq\n"]] as const) ecrire(repo, f, t);
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "départ");
  if (distant) {
    g(base, "init", "-q", "--bare", "-b", "main", "distant.git");
    g(repo, "remote", "add", "origin", bare);
    g(repo, "push", "-q", "-u", "origin", "main");
  }
  return { repo, bare, base };
}

const index = (repo: string) => g(repo, "-c", "core.quotepath=false", "diff", "--cached");
const dansLeCommit = (repo: string) => g(repo, "-c", "core.quotepath=false", "show", "--name-status", "--format=", "-M", "HEAD").split("\n").filter(Boolean).sort();
const montre = async (repo: string): Promise<Montre> => {
  const d = await lireDepot(repo);
  return { distant: d.distant!.nom, adresse: d.distant!.adresse, branche: d.branche!, head: d.head!, base: d.envoi!.base };
};
const tete = (repo: string, ref = "HEAD") => g(repo, "rev-parse", ref);

test("un commit ne prend que les fichiers choisis ; ce qu'un autre a indexé ressort intact", async () => {
  const { repo } = depot();
  // Le travail d'un autre agent : un fichier neuf indexé, et un fichier indexé puis encore modifié.
  ecrire(repo, "autre neuf.txt", "à lui\n");
  ecrire(repo, "d'autrui.txt", "version indexée\n");
  g(repo, "add", "autre neuf.txt", "d'autrui.txt");
  ecrire(repo, "d'autrui.txt", "version pas encore indexée\n");
  const avant = index(repo);
  // Le mien : modifié, neuf avec espaces et accents, supprimé, renommé par git, et un non choisi.
  ecrire(repo, "a.txt", "un bis\n");
  ecrire(repo, "neuf été.txt", "ligne 1\nligne 2\n");
  unlinkSync(join(repo, "à supprimer é.txt"));
  g(repo, "mv", "ancien nom.txt", "nouveau nom.txt");
  ecrire(repo, "b.txt", "pas choisi\n");

  const lu = await lireDepot(repo);
  const parNom = Object.fromEntries(lu.fichiers.map((f) => [f.path, f]));
  assert.equal(parNom["neuf été.txt"]!.etat, "neuf");
  assert.equal(parNom["neuf été.txt"]!.plus, 2);
  assert.equal(parNom["à supprimer é.txt"]!.etat, "supprimé");
  assert.equal(parNom["nouveau nom.txt"]!.etat, "renommé");
  assert.equal(parNom["nouveau nom.txt"]!.orig, "ancien nom.txt");

  await commitDe(repo, "mon travail", ["a.txt", "neuf été.txt", "à supprimer é.txt", "nouveau nom.txt"]);
  assert.deepEqual(dansLeCommit(repo), ["A\tneuf été.txt", "D\tà supprimer é.txt", "M\ta.txt", "R100\tancien nom.txt\tnouveau nom.txt"].sort());
  assert.equal(index(repo), avant, "l'index de l'autre n'a pas bougé");
  assert.equal(g(repo, "show", ":d'autrui.txt"), "version indexée");
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "pas choisi\n");
  assert.deepEqual((await lireDepot(repo)).fichiers.map((f) => f.path).sort(), ["autre neuf.txt", "b.txt", "d'autrui.txt"]);
});

test("un renommage fait hors de git, et des noms qui ressemblent à des options ou à des motifs", async () => {
  const { repo } = depot();
  renameSync(join(repo, "ancien nom.txt"), join(repo, "rangé.txt"));
  ecrire(repo, "-n.txt", "x\n");
  ecrire(repo, "[ab].txt", "y\n"); // en motif, « [ab].txt » prendrait aussi a.txt
  ecrire(repo, "a.txt", "modifié, pas choisi\n");
  await commitDe(repo, "-m piégé", ["ancien nom.txt", "rangé.txt", "-n.txt", "[ab].txt"]);
  assert.deepEqual(dansLeCommit(repo), ["A\t-n.txt", "A\t[ab].txt", "R100\tancien nom.txt\trangé.txt"].sort());
  assert.equal(g(repo, "log", "-1", "--format=%s"), "-m piégé");
  assert.deepEqual((await lireDepot(repo)).fichiers.map((f) => f.path), ["a.txt"]);
});

test("un chemin qui ne vient pas de la liste de git est refusé, et rien n'est enregistré", async () => {
  const { repo, base } = depot();
  writeFileSync(join(base, "dehors.txt"), "hors du dépôt\n");
  ecrire(repo, "a.txt", "changé\n");
  const avant = tete(repo);
  for (const p of ["../dehors.txt", join(base, "dehors.txt"), "--all", "-a", ".", ":(glob)**", "*", "b.txt", "inconnu"]) {
    await assert.rejects(commitDe(repo, "m", ["a.txt", p]), /n'a plus de modification/, p);
  }
  await assert.rejects(commitDe(repo, "   ", ["a.txt"]), /message/);
  await assert.rejects(commitDe(repo, "m", []), /au moins un fichier/);
  assert.equal(tete(repo), avant);
});

test("400 fichiers : la liste passe par l'entrée de git, pas par la ligne de commande", async () => {
  const { repo } = depot(false);
  mkdirSync(join(repo, "un dossier au nom plutôt long pour peser"));
  const noms = Array.from({ length: 400 }, (_, i) => `un dossier au nom plutôt long pour peser/fichier numéro ${i} avec un nom long.txt`);
  for (const f of noms) ecrire(repo, f, "x\n");
  const lu = await lireDepot(repo);
  assert.equal(lu.fichiers.length, 400);
  assert.equal(lu.fichiers.filter((f) => f.plus === null).length, 300, "au-delà de cent, les lignes ne sont pas comptées");
  await commitDe(repo, "tout", noms);
  assert.equal(dansLeCommit(repo).length, 400);
});

test("d'office cochés : les fichiers écrits par l'agent de la session, pas les autres", async () => {
  const { repo } = depot(false);
  mkdirSync(join(repo, "src"));
  ecrire(repo, "src/x.ts", "x\n");
  ecrire(repo, "a.txt", "changé\n");
  ecrire(repo, "b.txt", "changé\n");
  unlinkSync(join(repo, "d'autrui.txt"));
  const sous = join(repo, "src");
  const d = await marquerAgent(await lireDepot(sous), sous, ["x.ts", join(repo, "a.txt"), "../d'autrui.txt", join(dir, "ailleurs.txt")]);
  assert.deepEqual(d.fichiers.filter((f) => f.agent).map((f) => f.path).sort(), ["a.txt", "d'autrui.txt", "src/x.ts"]);
});

test("pousser envoie exactement ce qui a été montré, et refuse dès que quelque chose a changé", async () => {
  const { repo, bare } = depot();
  ecrire(repo, "a.txt", "2\n");
  await commitDe(repo, "deuxième", ["a.txt"]);
  const vu = await montre(repo);
  const lu = await lireDepot(repo);
  assert.equal(lu.principale, true);
  assert.equal(lu.distant!.hote, "origin", "un chemin du poste n'est pas un nom d'hôte");
  assert.equal(lu.envoi!.total, 1);
  assert.deepEqual(lu.envoi!.commits.map((c) => c.sujet), ["deuxième"]);
  assert.equal(lu.historique[0]!.attente, true);
  assert.equal(lu.historique[1]!.nuage, true);

  // Un autre agent ajoute un commit après l'affichage.
  ecrire(repo, "b.txt", "3\n");
  g(repo, "commit", "-q", "-m", "arrivé entre-temps", "b.txt");
  await assert.rejects(pousser(repo, vu), /a changé depuis/);
  await assert.rejects(pousser(repo, { ...(await montre(repo)), adresse: "ailleurs" }), /a changé depuis/);
  await assert.rejects(pousser(repo, { ...(await montre(repo)), branche: "autre" }), /a changé depuis/);
  assert.equal(tete(bare, "main"), vu.base, "rien n'est parti");

});

test("ce qui a été montré part, et se voit arrivé", async () => {
  const { repo, bare } = depot();
  ecrire(repo, "a.txt", "2\n");
  await commitDe(repo, "deuxième", ["a.txt"]);
  await pousser(repo, await montre(repo));
  assert.equal(tete(bare, "main"), tete(repo));
  const lu = await lireDepot(repo);
  assert.equal(lu.envoi!.total, 0);
  assert.equal(lu.historique[0]!.nuage, true);
});

/** Un collègue a envoyé un commit, et moi j'en ai un de mon côté. */
async function chacunLeSien(): Promise<{ repo: string; bare: string }> {
  const { repo, bare, base } = depot();
  g(base, "clone", "-q", bare, "collegue");
  const c = join(base, "collegue");
  reglages(c);
  ecrire(c, "b.txt", "du collègue\n");
  g(c, "commit", "-q", "-am", "collègue");
  g(c, "push", "-q");
  ecrire(repo, "a.txt", "à moi\n");
  await commitDe(repo, "moi", ["a.txt"]);
  return { repo, bare };
}

test("jamais d'envoi forcé : le serveur en avance refuse, et rien ne s'y écrase", async () => {
  const { repo, bare } = await chacunLeSien();
  const chezEux = tete(bare, "main");
  // Un dépôt réglé pour forcer n'y change rien.
  g(repo, "config", "remote.origin.push", "+refs/heads/*:refs/heads/*");
  await assert.rejects(pousser(repo, await montre(repo)), /récupère-les d'abord/);
  assert.equal(tete(bare, "main"), chezEux);
});

test("le retard se voit après lecture du serveur ; chacun ses commits : pas d'avance rapide", async () => {
  const { repo } = await chacunLeSien();
  assert.equal(await verifierServeur(repo), null);
  assert.equal((await lireDepot(repo)).retard, 1);
  // Chacun a ses commits : pas d'avance rapide, et rien ne bouge.
  const ici = tete(repo);
  await assert.rejects(recuperer(repo), /chacun des commits/);
  assert.equal(tete(repo), ici);
});

test("« Récupérer » avance la branche, et dit pourquoi quand un fichier en cours l'en empêche", async () => {
  const { repo, bare, base } = depot();
  g(base, "clone", "-q", bare, "collegue");
  const c = join(base, "collegue");
  reglages(c);
  ecrire(c, "b.txt", "du collègue\n");
  g(c, "commit", "-q", "-am", "collègue");
  g(c, "push", "-q");
  ecrire(repo, "b.txt", "en cours ici\n");
  const avant = tete(repo);
  await assert.rejects(recuperer(repo), /récupération impossible : .*b\.txt/);
  assert.equal(tete(repo), avant);
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "en cours ici\n");
  g(repo, "checkout", "-q", "--", "b.txt");
  assert.deepEqual(await recuperer(repo), { recus: 1 });
  assert.equal(tete(repo), tete(c));
  assert.deepEqual(await recuperer(repo), { recus: 0 });
});

test("une branche neuve se crée sur le serveur ; sans serveur, rien à pousser", async () => {
  const { repo, bare } = depot();
  g(repo, "checkout", "-q", "-b", "travail/essai");
  ecrire(repo, "a.txt", "branche\n");
  await commitDe(repo, "sur la branche", ["a.txt"]);
  const lu = await lireDepot(repo);
  assert.equal(lu.principale, false);
  assert.equal(lu.envoi!.base, null);
  assert.equal(lu.envoi!.total, 1);
  assert.equal(lu.historique[0]!.propre, true);
  assert.equal(lu.historique[1]!.propre, false);
  await pousser(repo, await montre(repo));
  assert.equal(tete(bare, "travail/essai"), tete(repo));
  assert.equal(g(repo, "rev-parse", "--abbrev-ref", "@{upstream}"), "origin/travail/essai");

  const seul = depot(false);
  const s = await lireDepot(seul.repo);
  assert.equal(s.distant, null);
  assert.equal(s.envoi, null);
  await assert.rejects(pousser(seul.repo, { distant: "origin", adresse: "", branche: "main", head: s.head!, base: null }), /pas de dépôt distant/);
});

/** Un crochet du dépôt, lancé par git comme n'importe lequel. */
function crochet(repo: string, nom: string, corps: string): void {
  const f = join(repo, ".git", "hooks", nom);
  writeFileSync(f, `#!/bin/sh\n${corps}\n`);
  chmodSync(f, 0o755);
}

test("les crochets du dépôt s'exécutent : leur refus se dit, et l'index reste comme avant", async () => {
  const { repo, bare } = depot();
  ecrire(repo, "d'autrui.txt", "indexé par un autre\n");
  g(repo, "add", "d'autrui.txt");
  const avant = index(repo);
  crochet(repo, "pre-commit", 'echo "mot de passe en clair dans a.txt" >&2\nexit 1');
  ecrire(repo, "a.txt", "changé\n");
  ecrire(repo, "neuf.txt", "neuf\n");
  const head = tete(repo);
  await assert.rejects(commitDe(repo, "m", ["a.txt", "neuf.txt"]), /commit refusé : mot de passe en clair/);
  assert.equal(tete(repo), head);
  assert.equal(index(repo), avant);
  assert.match(g(repo, "status", "--porcelain"), /^\?\? neuf\.txt$/m, "le fichier neuf est redevenu non suivi");

  unlinkSync(join(repo, ".git", "hooks", "pre-commit"));
  await commitDe(repo, "m", ["a.txt"]);
  crochet(repo, "pre-push", 'echo "envoi interdit le vendredi" >&2\nexit 1');
  await assert.rejects(pousser(repo, await montre(repo)), /envoi interdit le vendredi/);
  assert.equal(tete(bare, "main"), head);
});

test("sans identité déclarée, pas de commit : HUD n'en invente pas", async () => {
  const { repo } = depot(false);
  g(repo, "config", "--unset", "user.email");
  g(repo, "config", "--unset", "user.name");
  ecrire(repo, "a.txt", "x\n");
  assert.equal((await lireDepot(repo)).identite, false);
  await assert.rejects(commitDe(repo, "m", ["a.txt"]), /qui signe/);
});

test("tête détachée et fusion en cours : pas de commit, et la raison", async () => {
  const { repo } = depot(false);
  g(repo, "checkout", "-q", "--detach");
  ecrire(repo, "a.txt", "x\n");
  const d = await lireDepot(repo);
  assert.equal(d.branche, null);
  assert.equal(d.envoi, null);
  await assert.rejects(commitDe(repo, "m", ["a.txt"]), /aucune branche/);
  g(repo, "checkout", "-q", "--", "a.txt");
  g(repo, "checkout", "-q", "-b", "x");
  ecrire(repo, "a.txt", "côté x\n");
  g(repo, "commit", "-q", "-am", "x");
  g(repo, "checkout", "-q", "main");
  ecrire(repo, "a.txt", "côté main\n");
  g(repo, "commit", "-q", "-am", "main");
  assert.throws(() => g(repo, "merge", "x"));
  const f = await lireDepot(repo);
  assert.equal(f.enCours, "fusion");
  assert.equal(f.fichiers[0]!.etat, "conflit");
  await assert.rejects(commitDe(repo, "m", ["a.txt"]), /fusion/);
});

test("le premier commit d'un dépôt neuf, l'historique à plusieurs branches et le détail d'un commit", async () => {
  const repo = join(mkdirSync(join(dir, "neuf"), { recursive: true })!);
  g(repo, "init", "-q", "-b", "main");
  reglages(repo);
  ecrire(repo, "é un.txt", "a\n");
  ecrire(repo, "laissé.txt", "b\n");
  assert.equal((await lireDepot(repo)).head, null);
  await commitDe(repo, "premier", ["é un.txt"]);
  assert.deepEqual(dansLeCommit(repo), ["A\té un.txt"]);
  for (const b of ["un", "deux", "trois"]) {
    g(repo, "checkout", "-q", "-b", b, "main");
    ecrire(repo, b + ".txt", b + "\n");
    g(repo, "add", b + ".txt");
    g(repo, "commit", "-q", "-m", "travail " + b);
  }
  const d = await lireDepot(repo);
  assert.equal(d.historique.length, 4);
  assert.deepEqual(d.historique.filter((c) => c.propre).map((c) => c.sujet), ["travail trois"]);
  const c = await detailCommit(repo, d.head!);
  assert.deepEqual(c.fichiers, [{ path: "trois.txt", plus: 1, moins: 0 }]);
  assert.match(c.diff, /\+trois/);
  await assert.rejects(detailCommit(repo, "--output=x"), /inconnu/);
});

test("un refus ne porte aucun secret", () => {
  assert.equal(sansSecret("https://moi:jeton@exemple.org/a.git?access_token=abc"), "https://exemple.org/a.git");
  assert.equal(sansSecret("fatal: moi:jeton@exemple.org:a/b"), "fatal: exemple.org:a/b");
  const m = raison({ ok: false, out: "", err: "remote: refusé\nfatal: unable to access 'https://u:s3cret@h.org/r.git/?token=zz': 403\n" }, "?");
  assert.doesNotMatch(m, /s3cret|zz/);
  assert.match(m, /refusé · unable to access 'https:\/\/h\.org\/r\.git\/': 403/);
});

test("un dossier sans dépôt, ou disparu : rien", async () => {
  const vide = mkdtempSync(join(dir, "sans-"));
  assert.equal((await lireDepot(vide)).repo, false);
  assert.equal((await lireDepot(join(dir, "parti"))).repo, false);
  assert.equal(existsSync(join(vide, ".git")), false);
});

test("un nom qui fait penser à un secret, sous chacune de ses formes", () => {
  const oui = [".env", ".env.local", "conf/.env.production", "cle.pem", "serveur.KEY", "a.p12", "b.pfx", "id_rsa", "id_rsa.pub", "id_ed25519", "id_ecdsa", "id_dsa", "credentials", "credentials.json", "credentials-prod.yml", "Credentials.txt", "secrets", "secrets.yaml", "secrets.env", "conf/secrets/api.txt", "secret.json", "client_secret_1.json", ".npmrc", ".netrc", ".git-credentials", "token.json", "coffre.kdbx"];
  for (const p of oui) assert.equal(aLairSecret(p), true, p);
  for (const p of ["a.ts", "environnement.md", "monkey.txt", "secretaire.md", "doc/cles.md", "keys.ts"]) assert.equal(aLairSecret(p), false, p);
});

test("un fichier qui a l'air d'un secret est marqué, renommé ou non ; la lecture courte ne lit ni fichiers ni historique", async () => {
  const { repo } = depot();
  ecrire(repo, "secrets.yaml", "x: 1\n");
  g(repo, "mv", "b.txt", "cle.pem");
  const d = await lireDepot(repo);
  assert.deepEqual(d.fichiers.filter((f) => f.secret).map((f) => f.path).sort(), ["cle.pem", "secrets.yaml"]);
  const court = await lireDepot(repo, true);
  assert.deepEqual([court.fichiers, court.historique], [[], []]);
  assert.deepEqual([court.branche, court.head, court.envoi], [d.branche, d.head, d.envoi]);
});
