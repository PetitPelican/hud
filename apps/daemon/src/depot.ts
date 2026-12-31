// Le dépôt d'une session pour l'humain : où il en est, commit des seuls fichiers choisis, envoi sans forcer,
// récupération en avance rapide. Les crochets du dépôt s'exécutent toujours ; rien ici ne les saute.
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { secret } from "./files.ts";
import { envGit, gitDuPoste } from "./programmes.ts";
import { diffNeuf, lireNumstat, parseGitRemoteUrl } from "./git.ts";
import { discreet, remoteWeb } from "./worktree.ts";
import type { BrancheDepot, CommitDetail, Depot, FichierDepot, LigneCommit, Remise, VueHistorique } from "../../../packages/protocol/src/depot.ts";

type Sortie = { ok: boolean; out: string; err: string; code: number };

/** Un refus dit à l'humain ; `perime` : ce qu'il a vu n'est plus vrai. */
export class Refus extends Error {
  readonly perime: boolean;
  constructor(message: string, perime = false) {
    super(message);
    this.perime = perime;
  }
}

/** Sans les variables qui détourneraient git vers un autre dépôt, et sans jamais attendre une saisie. */
function environnement(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...envGit(), GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_NAMESPACE"]) delete env[k];
  return env;
}

export function git(cwd: string, args: string[], opts: { entree?: string; delai?: number } = {}): Promise<Sortie> {
  return new Promise((ok) => {
    const p = execFile(gitDuPoste(), args, { cwd, timeout: opts.delai ?? 30000, maxBuffer: 32 * 1024 * 1024, windowsHide: true, env: environnement() }, (err, stdout, stderr) => {
      const coupe = (err as { killed?: boolean } | null)?.killed ? "git n'a pas répondu à temps" : "";
      const code = (err as { code?: unknown } | null)?.code;
      ok({ ok: !err, code: err ? (typeof code === "number" ? code : -1) : 0, out: String(stdout), err: coupe || String(stderr) || (err ? err.message : "") });
    });
    // git peut finir avant d'avoir tout lu : son refus est déjà dans la réponse.
    p.stdin?.on("error", () => {});
    p.stdin?.end(opts.entree ?? "");
  });
}

/** Une adresse sans rien de secret : ni identifiants, ni paramètres. */
export const sansSecret = (texte: string): string =>
  discreet(texte)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s'"?#]+)[?#][^\s'"]*/gi, "$1")
    .replace(/(^|[\s'"])[^\s'"/@:]+:[^\s'"/@]+@/g, "$1");

/** Ce que git (ou un crochet du dépôt) a répondu, en quelques lignes et sans secret. */
export function raison(o: Omit<Sortie, "code">, defaut: string): string {
  if (/index\.lock'/.test(o.err)) return "un autre programme utilise ce dépôt en ce moment, réessaie dans un instant";
  const lignes = sansSecret(o.err + "\n" + o.out)
    .split(/\r?\n/)
    .map((l) => l.replace(/^(fatal|error|remote|hint):\s*/i, "").replace(/\b([0-9a-f]{7})[0-9a-f]{33,}\b/g, "$1").trim())
    .filter((l) => l && !/^(To |Everything|hint|Total |Enumerating|Counting|Writing|Compressing|Delta |failed to push some refs)/.test(l));
  return lignes.slice(0, 4).join(" · ").slice(0, 400) || defaut;
}

export const lignes = (s: string): string[] => s.split(/\r?\n/).filter(Boolean);
export const lu = (o: Sortie): string | null => (o.ok && o.out.trim() ? o.out.trim() : null);

// Une écriture à la fois par dépôt : deux clics, ou deux écrans, ne se croisent pas.
const files = new Map<string, Promise<unknown>>();
export function chacunSonTour<T>(cle: string, faire: () => Promise<T>): Promise<T> {
  const suite = (files.get(cle) ?? Promise.resolve()).then(faire, faire);
  files.set(cle, suite.catch(() => {}));
  return suite;
}

export async function racineDe(cwd: string): Promise<string | null> {
  if (!existsSync(cwd)) return null;
  const o = await git(cwd, ["rev-parse", "--show-toplevel"]);
  return o.ok && o.out.trim() ? realpathSync.native(o.out.trim()) : null;
}

export async function branche(racine: string): Promise<string | null> {
  return lu(await git(racine, ["symbolic-ref", "--quiet", "--short", "HEAD"]));
}

export const tete = async (racine: string): Promise<string | null> => lu(await git(racine, ["rev-parse", "--verify", "--quiet", "HEAD"]));

const MARQUES = ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD", "REVERT_HEAD"];

/** Le dossier git commun et l'opération laissée en cours, en un seul appel. */
export async function lieux(racine: string): Promise<{ commun: string; enCours: Depot["enCours"] }> {
  const o = await git(racine, ["rev-parse", "--git-common-dir", ...MARQUES.flatMap((m) => ["--git-path", m])]);
  if (!o.ok) throw new Refus(raison(o, "le dépôt ne se lit pas"));
  const [commun, ...marques] = lignes(o.out).map((p) => resolve(racine, p));
  const [fusion, r1, r2, reprise, annul] = marques.map((p) => existsSync(p));
  return { commun: commun!, enCours: fusion ? "fusion" : r1 || r2 ? "rebase" : reprise ? "reprise de commit" : annul ? "annulation" : null };
}

/** git, sans jamais deviner un nom d'après le poste : sans identité déclarée, il refuse. */
export async function identiteConnue(racine: string): Promise<boolean> {
  const [a, c] = await Promise.all(["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"].map((v) => git(racine, ["-c", "user.useConfigOnly=true", "var", v])));
  return a!.ok && c!.ok;
}

type Distant = { nom: string; adresse: string };

/** Où cette branche s'envoie : ce que git y règle, sinon « origin », sinon le premier. */
export async function distantDe(racine: string, b: string | null): Promise<Distant | null> {
  const [liste, conf] = await Promise.all([git(racine, ["remote"]), git(racine, ["config", "--null", "--get-regexp", "^(branch\\..*\\.(pushremote|remote)|remote\\.pushdefault)$"])]);
  const noms = lignes(liste.out);
  if (!noms.length) return null;
  // « clé⏎valeur␀ » ; la dernière valeur dite l'emporte, comme pour git.
  const regles = new Map(conf.out.split("\0").map((e) => e.split("\n") as [string, string]));
  const voulu = (b && regles.get(`branch.${b}.pushremote`)) || regles.get("remote.pushdefault") || (b && regles.get(`branch.${b}.remote`));
  const nom = voulu && noms.includes(voulu) ? voulu : noms.includes("origin") ? "origin" : noms[0]!;
  const url = lu(await git(racine, ["remote", "get-url", "--push", "--", nom])) ?? "";
  return { nom, adresse: sansSecret(url) };
}

/** La branche principale que le serveur annonce, quand il en annonce une. */
const principaleDe = (racine: string, distant: string): Promise<string | null> =>
  git(racine, ["symbolic-ref", "--quiet", `refs/remotes/${distant}/HEAD`]).then((o) => lu(o)?.replace(`refs/remotes/${distant}/`, "") ?? null);

function hote(d: Distant): { hote: string; web: string | null } {
  const { forge, host } = parseGitRemoteUrl(d.adresse);
  const noms = { github: "GitHub", gitlab: "GitLab", bitbucket: "Bitbucket", azure: "Azure DevOps", gerrit: "Gerrit" } as const;
  // Un chemin du poste (« C:/… ») n'a pas d'hôte : on dit le nom du dépôt distant.
  if (/^([a-z]:[\\/]|[\\/.~]|file:)/i.test(d.adresse)) return { hote: d.nom, web: null };
  const web = remoteWeb(d.adresse);
  return {
    hote: forge in noms ? noms[forge as keyof typeof noms] : (host ?? d.nom),
    web: web && (forge === "github" || forge === "gitlab" || forge === "bitbucket") ? `https://${web.host}/${web.path}` : null,
  };
}

export const suivi = (racine: string, distant: string, b: string): Promise<string | null> =>
  git(racine, ["rev-parse", "--verify", "--quiet", `refs/remotes/${distant}/${b}`]).then(lu);

/** Les commits qui partiraient : ceux que le serveur n'a pas. */
function aEnvoyer(head: string, base: string | null, distant: string): string[] {
  return base ? [`${base}..${head}`] : [head, "--not", `--remotes=${distant}`];
}

type Brut = { path: string; orig?: string; code: string };

/** Ce que git dit changé, chemins tels quels (« -z »). */
export async function statut(racine: string): Promise<Brut[]> {
  const o = await git(racine, ["status", "--porcelain=v1", "-uall", "-z"]);
  if (!o.ok) throw new Refus(raison(o, "l'état du dépôt ne se lit pas"));
  const champs = o.out.split("\0");
  const out: Brut[] = [];
  for (let i = 0; i < champs.length; i++) {
    const l = champs[i]!;
    if (l.length < 4) continue;
    const code = l.slice(0, 2);
    const b: Brut = { code, path: l.slice(3) };
    if (/[RC]/.test(code)) {
      const ancien = champs[++i]!;
      if (code.includes("R")) b.orig = ancien;
    }
    if (!b.path.endsWith("/")) out.push(b); // un dépôt imbriqué n'est pas un fichier à prendre
  }
  return out;
}

export const etatDe = (code: string): FichierDepot["etat"] =>
  /U|AA|DD/.test(code) ? "conflit" : code === "??" || code[0] === "A" || code[1] === "A" ? "neuf" : code.includes("D") ? "supprimé" : code.includes("R") ? "renommé" : "modifié";

/**
 * Un nom qui fait penser à un secret : ceux que HUD refuse déjà de montrer (`secret`), et tout ce qui commence
 * par « credentials » ou « secrets ». Plus large à dessein : ici, se tromper ne coûte qu'une case à cocher.
 */
export const aLairSecret = (path: string): boolean => secret(path) || path.split("/").some((seg) => /^(credentials|secrets|secret[._-])/i.test(seg));

/** Au-delà, les lignes d'un fichier neuf ne sont plus comptées : lire le dossier entier coûterait trop. */
const NEUFS_COMPTES = 100;

async function fichiers(racine: string, head: string | null): Promise<FichierDepot[]> {
  const [bruts, nombres] = await Promise.all([statut(racine), git(racine, ["-c", "core.quotepath=false", "diff", "--no-ext-diff", "--no-textconv", ...(head ? ["HEAD"] : ["--cached"]), "--numstat", "-z", "-M"])]);
  const comptes = lireNumstat(nombres.ok ? nombres.out : "");
  const binaires = new Set<string>();
  const champs = nombres.out.split("\0");
  for (let i = 0; i < champs.length; i++) {
    const m = /^-\t-\t([\s\S]*)$/.exec(champs[i]!);
    if (m) binaires.add(m[1] || champs[i + 2]!);
  }
  let neufs = 0;
  const out: FichierDepot[] = [];
  for (const b of bruts) {
    let c = binaires.has(b.path) ? undefined : comptes.get(b.path);
    if (b.code === "??" && ++neufs <= NEUFS_COMPTES) {
      const d = await diffNeuf(racine, b.path);
      if (d && !/\nBinary files /.test(d.diff)) c = { added: d.added, removed: 0 };
    }
    out.push({ path: b.path, ...(b.orig ? { orig: b.orig } : {}), etat: etatDe(b.code), plus: c?.added ?? null, moins: c?.removed ?? null, agent: false, secret: aLairSecret(b.path) || (b.orig !== undefined && aLairSecret(b.orig)) });
  }
  return out;
}

export const HISTORIQUE = 60;
export const HISTORIQUE_MAX = 1000;

type Reperes = { branches: BrancheDepot[]; etiquettes: string[]; surCommit: Map<string, { distantes: string[]; etiquettes: string[] }> };

/** Les branches (d'ici, puis celles que seul le serveur a) et les étiquettes, les plus récentes d'abord. */
async function reperes(racine: string, ici: string | null): Promise<Reperes> {
  const o = await git(racine, ["for-each-ref", "--sort=-creatordate", "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(worktreepath)%00%(symref)", "refs/heads", "refs/remotes", "refs/tags"]);
  if (!o.ok) throw new Refus(raison(o, "les branches ne se lisent pas"));
  const r: Reperes = { branches: [], etiquettes: [], surCommit: new Map() };
  const sur = (sha: string) => r.surCommit.get(sha) ?? r.surCommit.set(sha, { distantes: [], etiquettes: [] }).get(sha)!;
  const distantes: BrancheDepot[] = [];
  for (const l of lignes(o.out)) {
    const [ref, objet, pointe, copie, alias] = l.split("\0") as [string, string, string, string, string];
    const sha = pointe || objet; // une étiquette annotée désigne un objet à part : le commit est derrière
    const nom = ref.replace(/^refs\/(heads|remotes|tags)\//, "");
    if (ref.startsWith("refs/heads/")) r.branches.push({ nom, sha, ...(copie && nom !== ici ? { ailleurs: true } : {}) });
    else if (ref.startsWith("refs/tags/")) (r.etiquettes.push(nom), sur(sha).etiquettes.push(nom));
    else if (!alias) (distantes.push({ nom, sha, distante: true }), sur(sha).distantes.push(nom)); // « origin/HEAD » n'est qu'un renvoi
  }
  const locales = new Set(r.branches.map((x) => x.nom));
  r.branches.push(...distantes.filter((x) => !locales.has(x.nom.slice(x.nom.indexOf("/") + 1))));
  return r;
}

async function remises(racine: string): Promise<Remise[]> {
  const o = await git(racine, ["stash", "list", "--format=%H%x00%ct%x00%gs"]);
  return lignes(o.out).map((l) => {
    const [sha, quand, texte] = l.split("\0") as [string, string, string];
    return { sha, quand: Number(quand) * 1000, texte: texte.replace(/^(WIP on|On) [^:]*: /, "") };
  });
}

async function historique(racine: string, b: string | null, head: string | null, distant: string | null, base: string | null, defaut: string | null, { vue, combien }: VueHistorique, { surCommit }: Reperes): Promise<LigneCommit[]> {
  if (!head) return [];
  const attente = distant ? git(racine, ["rev-list", `--max-count=${combien * 4}`, ...aEnvoyer(head, base, distant)]).then((o) => new Set(lignes(o.out))) : Promise.resolve(null);
  const locales = await git(racine, ["for-each-ref", "--format=%(objectname) %(refname:short)", "refs/heads"]);
  const branches = new Map<string, string[]>();
  const tetes = new Map<string, string>();
  for (const l of lignes(locales.out)) {
    const i = l.indexOf(" ");
    const [sha, nom] = [l.slice(0, i), l.slice(i + 1)];
    branches.set(sha, [...(branches.get(sha) ?? []), nom]);
    tetes.set(nom, sha);
  }
  const principale = defaut ?? (tetes.has("main") ? "main" : "master");
  const autre = b && b !== principale ? (tetes.get(principale) ?? null) : null;
  const departs = vue === "branche" ? (base ? [base] : []) : ["--branches", ...(distant ? [`--remotes=${distant}`] : [])];
  const entrants = base && base !== head ? git(racine, ["rev-list", `--max-count=${combien}`, `${head}..${base}`]).then((o) => new Set(lignes(o.out))) : null;
  const [log, arrivent, dedans, propres, envoyes] = await Promise.all([
    git(racine, ["log", "--topo-order", `--max-count=${combien}`, "--format=%H%x00%P%x00%an%x00%ct%x00%s%x01", head, ...departs, "--"]),
    entrants,
    git(racine, ["rev-list", `--max-count=${combien * 4}`, head]).then((o) => new Set(lignes(o.out))),
    autre ? git(racine, ["rev-list", `--max-count=${combien}`, `${autre}..${head}`]).then((o) => new Set(lignes(o.out))) : Promise.resolve(null),
    attente,
  ]);
  return log.out
    .split("\x01")
    .map((e) => e.replace(/^\r?\n/, "").split("\0"))
    .filter((c) => c.length >= 5)
    .map(([sha, parents, par, quand, sujet]) => ({
      sha: sha!,
      parents: parents!.split(" ").filter(Boolean),
      par: par!,
      quand: Number(quand) * 1000,
      sujet: sujet!,
      branches: (branches.get(sha!) ?? []).sort((x, y) => Number(y === b) - Number(x === b)),
      nuage: sha === base,
      attente: envoyes?.has(sha!) ?? false,
      propre: propres ? propres.has(sha!) : (envoyes?.has(sha!) ?? false),
      ...surCommit.get(sha!),
      ...(dedans.has(sha!) ? { ici: true } : {}),
      ...(arrivent?.has(sha!) ? { entrant: true } : {}),
    }));
}

const VIDE: Depot = { repo: false, nom: "", branche: null, principale: false, head: null, enCours: null, identite: false, distant: null, envoi: null, retard: 0, fichiers: [], historique: [] };

/**
 * Où en est le dépôt du dossier. Lecture seule, sans verrou qui gênerait un agent.
 * `court` : la branche et ce qui attend d'être envoyé, sans les fichiers ni l'historique, rendus vides.
 */
export async function lireDepot(cwd: string, court = false, vue: VueHistorique = { vue: "toutes", combien: HISTORIQUE }): Promise<Depot> {
  const racine = await racineDe(cwd);
  if (!racine) return VIDE;
  const [b, head, ou, identite] = await Promise.all([branche(racine), tete(racine), lieux(racine), identiteConnue(racine)]);
  const d = await distantDe(racine, b);
  const [base, defaut] = d ? await Promise.all([b ? suivi(racine, d.nom, b) : null, principaleDe(racine, d.nom)]) : [null, null];
  let envoi: Depot["envoi"] = null;
  if (d && b && head) {
    const plage = aEnvoyer(head, base, d.nom);
    const [total, liste] = await Promise.all([git(racine, ["rev-list", "--count", ...plage]), git(racine, ["log", "--max-count=50", "--format=%H%x00%s", ...plage, "--"])]);
    if (!total.ok || !liste.ok) throw new Refus(raison(total.ok ? liste : total, "ce qui attend d'être envoyé ne se lit pas"));
    envoi = { base, total: Number(total.out), commits: lignes(liste.out).map((l) => ({ sha: l.split("\0")[0]!, sujet: l.split("\0")[1] ?? "" })) };
  }
  const retard = base && head && base !== head ? Number(lu(await git(racine, ["rev-list", "--count", `${head}..${base}`])) ?? 0) : 0;
  const plus = async () => {
    const r = await reperes(racine, b);
    const [f, h, cote, noms] = await Promise.all([fichiers(racine, head), historique(racine, b, head, d?.nom ?? null, base, defaut, { ...vue, combien: vue.combien + 1 }, r), remises(racine), git(racine, ["remote", "-v"])]);
    // « nom⇥adresse (push) » : l'adresse d'envoi, sans rien de secret.
    const distants = lignes(noms.out).flatMap((l) => (l.endsWith(" (push)") ? [{ nom: l.split("\t")[0]!, adresse: sansSecret(l.slice(l.indexOf("\t") + 1, -7)) }] : []));
    return { fichiers: f, historique: h.slice(0, vue.combien), suite: h.length > vue.combien, branches: r.branches, etiquettes: r.etiquettes, remises: cote, distants };
  };
  // Une copie isolée porte le nom de son dépôt, pas celui de son dossier.
  const gitCommun = ou.commun;
  return {
    repo: true,
    racine: racine.replace(/\\/g, "/"),
    nom: basename(basename(gitCommun) === ".git" ? dirname(gitCommun) : racine),
    branche: b,
    principale: b !== null && (defaut ? b === defaut : b === "main" || b === "master"),
    head,
    enCours: ou.enCours,
    identite,
    distant: d ? { nom: d.nom, adresse: d.adresse, ...hote(d) } : null,
    envoi,
    retard,
    ...(court ? { fichiers: [], historique: [] } : await plus()),
  };
}

/** Le chemin d'un fichier depuis la racine, liens du dossier résolus ; `null` s'il est ailleurs. */
function depuisRacine(racine: string, cwd: string, chemin: string): string | null {
  let dossier = resolve(cwd, chemin);
  const reste: string[] = [];
  while (!existsSync(dossier) && dirname(dossier) !== dossier) {
    reste.unshift(basename(dossier));
    dossier = dirname(dossier);
  }
  const rel = relative(racine, join(existsSync(dossier) ? realpathSync.native(dossier) : dossier, ...reste)).replace(/\\/g, "/");
  return !rel || rel === ".." || rel.startsWith("../") || /^([a-z]:|\/)/i.test(rel) ? null : rel;
}

const cle = (p: string): string => (process.platform === "win32" ? p.toLowerCase() : p);

/** Marque les fichiers que l'agent de la session a écrits : ceux-là sont cochés d'office. */
export async function marquerAgent(depot: Depot, cwd: string, ecrits: readonly string[]): Promise<Depot> {
  const racine = depot.repo && ecrits.length ? await racineDe(cwd) : null;
  if (!racine) return depot;
  const siens = new Set(ecrits.map((p) => depuisRacine(racine, cwd, p)).filter((p): p is string => p !== null).map(cle));
  return { ...depot, fichiers: depot.fichiers.map((f) => ({ ...f, agent: siens.has(cle(f.path)) })) };
}

const liste = (chemins: string[]): string => chemins.map((p) => `:(literal)${p}`).join("\0");
const DE_LA_LISTE = ["--pathspec-from-file=-", "--pathspec-file-nul"];

/** Le dernier commit peut encore changer : il est bien celui qu'on a vu, et il n'est sur aucun serveur. */
export async function encoreIci(racine: string, vu: string): Promise<void> {
  if ((await tete(racine)) !== vu) throw new Refus("un autre commit est arrivé depuis : relis l'historique", true);
  const o = await git(racine, ["branch", "--remotes", "--contains", vu]);
  if (!o.ok) throw new Refus(raison(o, "les branches du serveur ne se lisent pas"));
  if (o.out.trim()) throw new Refus("ce commit est déjà sur le serveur : le changer obligerait à forcer l'envoi. Fais plutôt un commit de plus, ou un commit inverse.");
}

/**
 * Un commit des seuls fichiers choisis. `amende` : ils rejoignent le dernier commit, celui-là ; sans fichier, seul
 * son message change ; sans message, il garde le sien. `git commit --only` prend leur contenu du disque et laisse dans l'index
 * ce que d'autres y ont mis. Chaque chemin doit être de ceux que git dit changés : rien d'autre ne passe.
 */
export async function commitDe(cwd: string, message: string, choisis: readonly string[], amende?: string): Promise<{ commit: string }> {
  const racine = await racineDe(cwd);
  if (!racine) throw new Refus("ce dossier n'est pas un dépôt git");
  return chacunSonTour(racine, async () => {
    const texte = message.trim();
    if (!texte && !(amende && choisis.length)) throw new Refus("il faut un message pour le commit");
    if (!choisis.length && !amende) throw new Refus("choisis au moins un fichier");
    if (!(await branche(racine))) throw new Refus("aucune branche : un commit ne serait rattaché à rien. Demande à l'agent de se remettre sur une branche.");
    const op = (await lieux(racine)).enCours;
    if (op) throw new Refus(`une opération (${op}) est en cours dans ce dépôt : un commit de quelques fichiers est impossible`);
    if (!(await identiteConnue(racine))) throw new Refus("ce dépôt ne dit pas qui signe : règle user.name et user.email avant de faire un commit");
    if (amende) await encoreIci(racine, amende);
    const changes = new Map((await statut(racine)).map((b) => [b.path, b]));
    const chemins: string[] = [];
    const neufs: string[] = [];
    for (const p of new Set(choisis)) {
      const b = changes.get(p);
      if (!b) throw new Refus(`« ${p.slice(0, 200)} » n'a plus de modification : relis la liste`, true);
      if (etatDe(b.code) === "conflit") throw new Refus(`« ${p} » est en conflit : à régler avant le commit`);
      chemins.push(b.path);
      if (b.orig) chemins.push(b.orig);
      if (b.code === "??") neufs.push(b.path);
    }
    // git ne prend « seulement » que des fichiers qu'il connaît : les neufs lui sont annoncés, sans leur contenu.
    if (neufs.length) {
      const a = await git(racine, ["add", "--intent-to-add", ...DE_LA_LISTE], { entree: liste(neufs), delai: 120000 });
      if (!a.ok) throw new Refus("commit impossible : " + raison(a, "git a refusé"));
    }
    const c = await git(racine, ["commit", "--only", ...(amende ? ["--amend"] : []), ...(texte ? ["-m", texte] : ["--no-edit"]), ...(chemins.length ? DE_LA_LISTE : [])], { entree: liste(chemins), delai: 600000 });
    if (!c.ok) {
      let motif = "commit refusé : " + raison(c, "git a refusé");
      if (neufs.length) {
        const r = await git(racine, ["rm", "--cached", "--quiet", "--force", ...DE_LA_LISTE], { entree: liste(neufs) });
        if (!r.ok) motif += " · les fichiers neufs restent annoncés dans l'index : " + raison(r, "git a refusé");
      }
      throw new Refus(motif);
    }
    return { commit: (await git(racine, ["rev-parse", "--short", "HEAD"])).out.trim() };
  });
}

export type Montre = { distant: string; adresse: string; branche: string; head: string; base: string | null };

/** Lit les références du serveur, sans rien changer aux fichiers. Rend la raison d'un échec. */
export async function verifierServeur(cwd: string): Promise<string | null> {
  const racine = await racineDe(cwd);
  if (!racine) return null;
  return chacunSonTour(racine, async () => {
    const d = await distantDe(racine, await branche(racine));
    if (!d) return null;
    const o = await git(racine, ["fetch", "--no-recurse-submodules", "--quiet", "--", d.nom], { delai: 60000 });
    return o.ok ? null : raison(o, "le serveur ne répond pas");
  });
}

/**
 * Envoie exactement ce qui a été montré : même serveur, même branche, mêmes commits ; sinon rien ne part.
 * Jamais forcé : le commit est nommé sans « + », et git refuse tout ce qui n'est pas une avance.
 */
export async function pousser(cwd: string, vu: Montre): Promise<{ distant: string; branche: string }> {
  const racine = await racineDe(cwd);
  if (!racine) throw new Refus("ce dossier n'est pas un dépôt git");
  return chacunSonTour(racine, async () => {
    const b = await branche(racine);
    if (!b) throw new Refus("aucune branche : rien à envoyer");
    const d = await distantDe(racine, b);
    if (!d) throw new Refus("ce dépôt n'a pas de dépôt distant : rien où pousser");
    const [head, base] = await Promise.all([tete(racine), suivi(racine, d.nom, b)]);
    if (b !== vu.branche || d.nom !== vu.distant || d.adresse !== vu.adresse || head !== vu.head || base !== vu.base)
      throw new Refus("le dépôt a changé depuis : voici ce qui partirait maintenant", true);
    const o = await git(racine, ["push", "--no-force", "--no-follow-tags", "--no-recurse-submodules", "--", d.nom, `${head}:refs/heads/${b}`], { delai: 600000 });
    if (!o.ok) {
      const motif = raison(o, "git a refusé");
      throw new Refus(/non-fast-forward|fetch first/.test(o.err) ? "le serveur a des commits que tu n'as pas : récupère-les d'abord · " + motif : motif);
    }
    if (!lu(await git(racine, ["config", "--get", `branch.${b}.merge`]))) {
      const u = await git(racine, ["branch", `--set-upstream-to=${d.nom}/${b}`, b]);
      if (!u.ok) throw new Refus("envoyé, mais la branche n'a pas été reliée au serveur : " + raison(u, "git a refusé"));
    }
    return { distant: d.nom, branche: b };
  });
}

/** « Récupérer » : lit le serveur puis avance la branche, en avance rapide seulement. */
export async function recuperer(cwd: string): Promise<{ recus: number }> {
  const racine = await racineDe(cwd);
  if (!racine) throw new Refus("ce dossier n'est pas un dépôt git");
  const echec = await verifierServeur(cwd);
  if (echec) throw new Refus("le serveur ne se lit pas : " + echec);
  return chacunSonTour(racine, async () => {
    const b = await branche(racine);
    if (!b) throw new Refus("aucune branche : rien à faire avancer");
    const d = await distantDe(racine, b);
    const base = d ? await suivi(racine, d.nom, b) : null;
    if (!base) throw new Refus("le serveur n'a pas cette branche : rien à récupérer");
    const compte = async (plage: string) => Number((await git(racine, ["rev-list", "--count", plage])).out.trim());
    const [recus, devant] = await Promise.all([compte(`HEAD..${base}`), compte(`${base}..HEAD`)]);
    if (!recus) return { recus: 0 };
    if (devant) throw new Refus(`ta branche et le serveur ont chacun des commits (${devant} ici, ${recus} là-bas) : il faut les réunir, HUD ne fusionne pas tout seul`);
    const m = await git(racine, ["merge", "--ff-only", "--no-autostash", base], { delai: 120000 });
    if (!m.ok) throw new Refus("récupération impossible : " + raison(m, "git a refusé"));
    return { recus };
  });
}

const DIFF_MAX = 200_000;

/** Les fichiers d'un commit de l'historique, et ce qu'ils changent. */
export async function detailCommit(cwd: string, sha: string): Promise<CommitDetail> {
  if (!SHA.test(sha)) throw new Refus("commit inconnu");
  return changements(cwd, sha, ["show", "--diff-merges=first-parent", "--format="], [sha]);
}

export const SHA = /^[0-9a-f]{7,64}$/;

/** Les fichiers et le diff d'une commande qui en rend un. */
export async function changements(cwd: string, sha: string, commande: string[], de: string[]): Promise<CommitDetail> {
  const racine = await racineDe(cwd);
  if (!racine) throw new Refus("ce dossier n'est pas un dépôt git");
  const voir = ["-c", "core.quotepath=false", ...commande, "--no-ext-diff", "--no-textconv", "-M"];
  const fin = de.includes("--") ? de : [...de, "--"];
  const [n, p] = await Promise.all([git(racine, [...voir, "--numstat", "-z", ...fin]), git(racine, [...voir, "--patch", ...fin])]);
  if (!n.ok) throw new Refus(raison(n, "commit inconnu"));
  const champs = n.out.split("\0");
  const out: CommitDetail["fichiers"] = [];
  for (let i = 0; i < champs.length; i++) {
    const m = /^\n?(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(champs[i]!);
    if (!m) continue;
    const path = m[3] || (champs[(i += 2)] ?? "");
    out.push({ path, plus: m[1] === "-" ? null : Number(m[1]), moins: m[2] === "-" ? null : Number(m[2]) });
  }
  return { sha, fichiers: out, diff: p.out.length > DIFF_MAX ? p.out.slice(0, DIFF_MAX) + "\n… (diff coupé)\n" : p.out };
}
