// Les autres gestes git de l'humain, ceux du menu « … » et du graphe : branches, travail mis de côté, étiquettes,
// serveurs, fichiers à jeter. Une règle pour tous : un geste passe en entier ou ne change rien, et ce qu'il enlève se
// retrouve. HUD n'offre donc ni envoi forcé, ni réécriture de ce qui est envoyé, ni effacement sur le serveur.
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { diffNeuf } from "./git.ts";
import type { Corbeille } from "./corbeille.ts";
import { branche, chacunSonTour, changements, distantDe, encoreIci, etatDe, git, identiteConnue, lieux, lignes, lu, racineDe, raison, Refus, sansSecret, SHA, statut, suivi } from "./depot.ts";
import type { CommitDetail } from "../../../packages/protocol/src/depot.ts";

const liste = (chemins: string[]): string => chemins.map((p) => `:(literal)${p}`).join("\0");
const DE_LA_LISTE = ["--pathspec-from-file=-", "--pathspec-file-nul"];

/** Un geste dans le dépôt, à son tour. */
async function dans<T>(cwd: string, faire: (racine: string) => Promise<T>): Promise<T> {
  const racine = await racineDe(cwd);
  if (!racine) throw new Refus("ce dossier n'est pas un dépôt git");
  return chacunSonTour(racine, () => faire(racine));
}

async function reussir(racine: string, args: string[], quoi: string, entree?: string): Promise<string> {
  const o = await git(racine, args, { delai: 120_000, ...(entree === undefined ? {} : { entree }) });
  if (o.ok) return o.out;
  const ecrase = /would be overwritten|untracked working tree files/i.test(o.err);
  throw new Refus(`${quoi} : ${ecrase ? "des fichiers modifiés seraient écrasés, fais d'abord un commit ou mets-les de côté · " : ""}${raison(o, "git a refusé")}`);
}

const existe = async (racine: string, ref: string): Promise<string | null> => lu(await git(racine, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]));

async function commitConnu(racine: string, sha: string): Promise<string> {
  const c = SHA.test(sha) ? await existe(racine, sha) : null;
  if (!c) throw new Refus("ce commit n'est plus là : relis l'historique", true);
  return c;
}

async function libre(racine: string): Promise<void> {
  const { enCours } = await lieux(racine);
  if (enCours) throw new Refus(`une opération (${enCours}) est en cours dans ce dépôt : termine-la ou abandonne-la d'abord`);
}

async function signe(racine: string): Promise<void> {
  if (!(await identiteConnue(racine))) throw new Refus("ce dépôt ne dit pas qui signe : règle user.name et user.email d'abord");
}

/** Un nom neuf, tel que git l'accepte : jamais une option, jamais un raccourci qu'il développerait. */
async function nomNeuf(racine: string, nom: string, sorte: "heads" | "tags"): Promise<string> {
  const n = nom.trim();
  const o = await git(racine, sorte === "heads" ? ["check-ref-format", "--branch", n] : ["check-ref-format", `refs/tags/${n}`]);
  if (!n || n.startsWith("-") || !o.ok || (sorte === "heads" && o.out.trim() !== n)) throw new Refus(`« ${n.slice(0, 80)} » n'est pas un nom possible : ni espace, ni « .. », ni ~ ^ : ? * [ \\`);
  if (lu(await git(racine, ["rev-parse", "--verify", "--quiet", `refs/${sorte}/${n}`]))) throw new Refus(`« ${n} » existe déjà`);
  return n;
}

async function brancheConnue(racine: string, nom: string): Promise<string> {
  const sha = await existe(racine, `refs/heads/${nom}`);
  if (!sha) throw new Refus(`la branche « ${nom.slice(0, 80)} » n'est plus là`, true);
  return sha;
}

/** Une branche ouverte dans une autre copie du dépôt y sert à quelqu'un. */
async function pasAilleurs(racine: string, nom: string): Promise<void> {
  const copie = lu(await git(racine, ["for-each-ref", "--format=%(worktreepath)", `refs/heads/${nom}`]));
  if (copie && nom !== (await branche(racine))) throw new Refus(`« ${nom} » est ouverte dans une autre copie de ce dépôt`);
}

// ── les branches ────────────────────────────────────────────────────────

/** Crée une branche, ici ou sur un commit de l'historique ; `aller` : et s'y met. */
export const creerBranche = (cwd: string, nom: string, depuis: string | null, aller: boolean): Promise<{ branche: string }> =>
  dans(cwd, async (racine) => {
    const n = await nomNeuf(racine, nom, "heads");
    const sha = depuis ? [await commitConnu(racine, depuis)] : [];
    if (aller) await libre(racine);
    await reussir(racine, aller ? ["switch", "--no-track", "-c", n, ...sha] : ["branch", "--no-track", n, ...sha], "la branche n'a pas été créée");
    return { branche: n };
  });

/** Change de branche ; une branche que seul le serveur a se crée ici et lui reste reliée. */
export const basculer = (cwd: string, nom: string, distante: boolean): Promise<{ branche: string }> =>
  dans(cwd, async (racine) => {
    await libre(racine);
    if (!distante) {
      await brancheConnue(racine, nom);
      await reussir(racine, ["switch", "--no-guess", nom], "changement de branche impossible");
      return { branche: nom };
    }
    if (!(await existe(racine, `refs/remotes/${nom}`))) throw new Refus(`« ${nom.slice(0, 80)} » n'est plus sur le serveur`, true);
    const n = await nomNeuf(racine, nom.slice(nom.indexOf("/") + 1), "heads");
    await reussir(racine, ["switch", "-c", n, "--track", nom], "changement de branche impossible");
    return { branche: n };
  });

export const renommerBranche = (cwd: string, ancien: string, nom: string): Promise<{ branche: string }> =>
  dans(cwd, async (racine) => {
    await brancheConnue(racine, ancien);
    await pasAilleurs(racine, ancien);
    const n = await nomNeuf(racine, nom, "heads");
    await reussir(racine, ["branch", "-m", ancien, n], "la branche n'a pas été renommée");
    return { branche: n };
  });

/** Supprime une branche dont tous les commits sont ailleurs : dans une autre branche, ou sur le serveur. */
export const supprimerBranche = (cwd: string, nom: string): Promise<{ sha: string }> =>
  dans(cwd, async (racine) => {
    const sha = await brancheConnue(racine, nom);
    if (nom === (await branche(racine))) throw new Refus("c'est la branche en cours : va d'abord sur une autre");
    await pasAilleurs(racine, nom);
    const seuls = Number((await reussir(racine, ["rev-list", "--count", sha, "--not", `--exclude=${nom}`, "--branches", "--remotes", "--tags", "HEAD"], "la branche ne se lit pas")).trim());
    if (seuls) throw new Refus(`${seuls} commit${seuls > 1 ? "s" : ""} de « ${nom} » n'existe${seuls > 1 ? "nt" : ""} nulle part ailleurs : fusionne-la ou pousse-la d'abord`);
    // Vérifié juste au-dessus : git, lui, ne compare qu'à la branche en cours. Le commit vu est exigé, au cas où elle aurait avancé.
    await reussir(racine, ["update-ref", "-d", `refs/heads/${nom}`, sha], "la branche n'a pas été supprimée");
    // Ses réglages (à quel serveur elle était reliée) partent avec elle, quand elle en a.
    if ((await git(racine, ["config", "--local", "--get-regexp", `^branch\\.${nom.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.`])).ok) await reussir(racine, ["config", "--local", "--remove-section", `branch.${nom}`], "branche supprimée, mais ses réglages restent");
    return { sha };
  });

type Reunion = { quoi: string; args: string[]; abandon: string[] };

/** Une réunion de commits : elle aboutit, ou tout revient comme avant. */
async function reunir(racine: string, { quoi, args, abandon }: Reunion): Promise<void> {
  await libre(racine);
  await signe(racine);
  const o = await git(racine, args, { delai: 600_000 });
  if (o.ok) return;
  const motif = raison(o, "git a refusé");
  const conflits = (await statut(racine)).filter((b) => etatDe(b.code) === "conflit").map((b) => b.path);
  if ((await lieux(racine)).enCours) {
    const a = await git(racine, abandon, { delai: 120_000 });
    if (!a.ok) throw new Refus(`${quoi} arrêtée en route, et git n'a pas su revenir en arrière : ${raison(a, "git a refusé")}`);
  }
  if (!conflits.length && /would be overwritten/i.test(o.err)) throw new Refus(`${quoi} impossible : des fichiers modifiés seraient écrasés, fais d'abord un commit ou mets-les de côté · ${motif}`);
  const noms = conflits.slice(0, 5).join(", ") + (conflits.length > 5 ? ` et ${conflits.length - 5} autres` : "");
  throw new Refus(conflits.length ? `${quoi} impossible sans choisir : les deux côtés ont changé ${noms}. Rien n'a bougé ; l'agent peut s'en charger.` : `${quoi} impossible : ${motif}. Rien n'a bougé.`);
}

/** Fait entrer une autre branche (d'ici ou du serveur) dans celle-ci. */
export const fusionner = (cwd: string, nom: string, distante: boolean): Promise<{ fusionnes: number }> =>
  dans(cwd, async (racine) => {
    const ref = `refs/${distante ? "remotes" : "heads"}/${nom}`;
    const sha = await existe(racine, ref);
    if (!sha) throw new Refus(`« ${nom.slice(0, 80)} » n'est plus là`, true);
    if (!(await branche(racine))) throw new Refus("aucune branche en cours : rien où fusionner");
    const fusionnes = Number((await reussir(racine, ["rev-list", "--count", `HEAD..${sha}`], "la branche ne se lit pas")).trim());
    if (fusionnes) await reunir(racine, { quoi: "fusion", args: ["merge", "--no-edit", "--no-autostash", ref], abandon: ["merge", "--abort"] });
    return { fusionnes };
  });

/** Refait ici un commit d'une autre branche, ou défait un commit par un commit inverse. */
export const reprendreCommit = (cwd: string, sha: string, inverse: boolean): Promise<{ ok: true }> =>
  dans(cwd, async (racine) => {
    const c = await commitConnu(racine, sha);
    if (!(await branche(racine))) throw new Refus("aucune branche en cours : ce commit ne serait rattaché à rien");
    const parents = (await reussir(racine, ["rev-list", "--parents", "--max-count=1", c], "ce commit ne se lit pas")).trim().split(" ").length - 1;
    if (parents > 1) throw new Refus("c'est un commit de fusion : il ne se reprend pas seul");
    const dedans = (await git(racine, ["merge-base", "--is-ancestor", c, "HEAD"])).ok;
    if (inverse && !dedans) throw new Refus("ce commit n'est pas dans cette branche : il n'y a rien à défaire ici");
    if (!inverse && dedans) throw new Refus("ce commit est déjà dans cette branche");
    const mot = inverse ? "revert" : "cherry-pick";
    await reunir(racine, { quoi: inverse ? "annulation" : "reprise", args: [mot, ...(inverse ? ["--no-edit"] : []), c], abandon: [mot, "--abort"] });
    return { ok: true };
  });

/** Laisse tomber une fusion, un rebase ou une reprise resté en cours : le dossier revient à avant. */
export const abandonner = (cwd: string): Promise<{ ok: true }> =>
  dans(cwd, async (racine) => {
    const { enCours } = await lieux(racine);
    const mot = enCours && { fusion: "merge", rebase: "rebase", "reprise de commit": "cherry-pick", annulation: "revert" }[enCours];
    if (!mot) throw new Refus("aucune opération n'est en cours", true);
    await reussir(racine, [mot, "--abort"], "git n'a pas su revenir en arrière");
    return { ok: true };
  });

/** Défait le dernier commit, pas encore envoyé : ses fichiers redeviennent des changements, rien ne se perd. */
export const defaireCommit = (cwd: string, vu: string): Promise<{ message: string }> =>
  dans(cwd, async (racine) => {
    await libre(racine);
    await encoreIci(racine, vu);
    const parents = (await reussir(racine, ["rev-list", "--parents", "--max-count=1", vu], "ce commit ne se lit pas")).trim().split(" ").slice(1);
    if (!parents.length) throw new Refus("c'est le premier commit du dépôt : il n'y a rien avant lui");
    if (parents.length > 1) throw new Refus("c'est un commit de fusion : il ne se défait pas d'ici");
    const message = (await reussir(racine, ["log", "-1", "--format=%B", vu], "son message ne se lit pas")).trim();
    await reussir(racine, ["reset", "--soft", parents[0]!], "le commit n'a pas été défait");
    return { message };
  });

// ── les fichiers ────────────────────────────────────────────────────────

/** Les fichiers choisis, tels que git les dit changés maintenant. */
async function choisis(racine: string, chemins: readonly string[]) {
  if (!chemins.length) throw new Refus("choisis au moins un fichier");
  const changes = new Map((await statut(racine)).map((b) => [b.path, b]));
  return [...new Set(chemins)].map((p) => {
    const b = changes.get(p);
    if (!b) throw new Refus(`« ${p.slice(0, 200)} » n'a plus de modification : relis la liste`, true);
    if (etatDe(b.code) === "conflit") throw new Refus(`« ${p} » est en conflit : à régler d'abord`);
    return b;
  });
}

/**
 * Jette des changements : la version d'aujourd'hui part à la Corbeille, dans un dossier daté posé à la racine du
 * dépôt (la restaurer l'y ramène), puis le fichier reprend sa version du dernier commit. Un fichier neuf y part seul.
 */
export const jeterChangements = (cwd: string, chemins: readonly string[], corbeille: Corbeille, quand = new Date()): Promise<{ jetes: number }> =>
  dans(cwd, async (racine) => {
    await libre(racine);
    const pris = await choisis(racine, chemins);
    const head = lu(await git(racine, ["rev-parse", "--verify", "--quiet", "HEAD"]));
    const presents = pris.map((b) => b.path).filter((p) => lstatSync(join(racine, p), { throwIfNoEntry: false }));
    const deux = (n: number) => String(n).padStart(2, "0");
    const dossier = join(racine, `Changements jetés le ${deux(quand.getDate())}-${deux(quand.getMonth() + 1)} à ${deux(quand.getHours())}h${deux(quand.getMinutes())}m${deux(quand.getSeconds())}`);
    if (existsSync(dossier)) throw new Refus("un autre geste est en cours : recommence dans un instant");
    if (presents.length) {
      const partis: string[] = [];
      const rendre = () => {
        for (const p of partis) renameSync(join(dossier, p), join(racine, p));
        // Vidé de ses fichiers, il ne reste que ses dossiers : le plus profond d'abord. `rmdir` refuse ce qui ne l'est pas.
        const dossiers = new Set([dossier]);
        for (const p of partis) for (let d = dirname(join(dossier, p)); d !== dossier; d = dirname(d)) dossiers.add(d);
        for (const d of [...dossiers].sort((a, b) => b.length - a.length)) if (existsSync(d)) rmdirSync(d);
      };
      try {
        let octets = 0;
        mkdirSync(dossier);
        for (const p of presents) {
          octets += lstatSync(join(racine, p)).size;
          mkdirSync(dirname(join(dossier, p)), { recursive: true });
          renameSync(join(racine, p), join(dossier, p));
          partis.push(p);
        }
        await corbeille.jeter(dossier, octets);
      } catch (e) {
        rendre();
        throw new Refus("rien n'a été jeté : " + (e as Error).message);
      }
    }
    // Ce que le dernier commit connaît reprend sa version ; le reste sort de l'index, où un agent a pu l'annoncer.
    const connus = pris.flatMap((b) => (b.orig ? [b.orig] : etatDe(b.code) === "neuf" ? [] : [b.path]));
    const inconnus = pris.filter((b) => b.code !== "??" && (b.orig || etatDe(b.code) === "neuf")).map((b) => b.path);
    if (inconnus.length) await reussir(racine, ["rm", "--cached", "--quiet", "--force", "--ignore-unmatch", ...DE_LA_LISTE], "à la Corbeille, mais encore annoncés à git", liste(inconnus));
    if (connus.length && head) await reussir(racine, ["restore", "--source=HEAD", "--staged", "--worktree", ...DE_LA_LISTE], "à la Corbeille, mais la version d'avant n'est pas revenue", liste(connus));
    return { jetes: pris.length };
  });

/** Un fichier neuf que git ne doit plus proposer. */
export const ignorer = (cwd: string, chemin: string): Promise<{ ok: true }> =>
  dans(cwd, async (racine) => {
    const [b] = await choisis(racine, [chemin]);
    if (b!.code !== "??") throw new Refus("git suit déjà ce fichier : l'ignorer ne changerait rien");
    const f = join(racine, ".gitignore");
    const avant = existsSync(f) ? readFileSync(f, "utf8") : "";
    const fin = avant.includes("\r\n") ? "\r\n" : "\n";
    appendFileSync(f, `${avant && !avant.endsWith("\n") ? fin : ""}/${b!.path.replace(/[\\*?[]/g, "\\$&").replace(/ $/, "\\ ")}${fin}`);
    return { ok: true };
  });

/** Ce qui change dans un fichier, depuis le dernier commit. */
export async function diffFichier(cwd: string, chemin: string): Promise<CommitDetail> {
  const racine = await racineDe(cwd);
  if (!racine) throw new Refus("ce dossier n'est pas un dépôt git");
  const b = (await statut(racine)).find((x) => x.path === chemin);
  if (!b) throw new Refus("ce fichier n'a plus de modification", true);
  if (b.code === "??") {
    const d = await diffNeuf(racine, b.path);
    return { sha: "", fichiers: [{ path: b.path, plus: d?.added ?? null, moins: 0 }], diff: d?.diff ?? "" };
  }
  const head = lu(await git(racine, ["rev-parse", "--verify", "--quiet", "HEAD"]));
  return changements(racine, "", ["diff"], [head ? "HEAD" : "--cached", "--", `:(literal)${b.path}`, ...(b.orig ? [`:(literal)${b.orig}`] : [])]);
}

// ── le travail mis de côté ──────────────────────────────────────────────

/** Met de côté les fichiers choisis, neufs compris : ils quittent le dossier, et se reprennent plus tard. */
export const mettreDeCote = (cwd: string, chemins: readonly string[], texte: string): Promise<{ ok: true }> =>
  dans(cwd, async (racine) => {
    await libre(racine);
    await signe(racine);
    const pris = await choisis(racine, chemins);
    await reussir(racine, ["stash", "push", "--include-untracked", "-m", texte.trim() || `${pris.length} fichier${pris.length > 1 ? "s" : ""}`, ...DE_LA_LISTE], "rien n'a été mis de côté", liste(pris.flatMap((b) => (b.orig ? [b.path, b.orig] : [b.path]))));
    return { ok: true };
  });

/** Le rang de ce travail dans la pile, retrouvé par son commit : la pile a pu bouger depuis. */
async function rang(racine: string, sha: string): Promise<string> {
  const i = lignes((await git(racine, ["stash", "list", "--format=%H"])).out).indexOf(sha);
  if (i < 0) throw new Refus("ce travail n'est plus de côté", true);
  return `stash@{${i}}`;
}

/** Reprend un travail mis de côté. `garder` : il y reste aussi. Vérifié avant : jamais un dossier laissé à moitié. */
export const reprendreCote = (cwd: string, sha: string, garder: boolean): Promise<{ ok: true }> =>
  dans(cwd, async (racine) => {
    await libre(racine);
    const r = await rang(racine, sha);
    const essai = await git(racine, ["merge-tree", "--write-tree", "--name-only", "--no-messages", `--merge-base=${sha}^1`, "HEAD", sha]);
    if (essai.code === 1) throw new Refus(`impossible sans choisir : ces fichiers ont changé depuis (${lignes(essai.out).slice(1, 6).join(", ")}). Rien n'a bougé, le travail reste de côté.`);
    if (!essai.ok) throw new Refus("ce travail ne se compare pas au dossier : " + raison(essai, "git a refusé"));
    const neufs = (await existe(racine, `${sha}^3`)) ? (await reussir(racine, ["ls-tree", "-r", "-z", "--name-only", `${sha}^3`], "ce travail ne se lit pas")).split("\0").filter(Boolean) : [];
    const deja = neufs.filter((p) => existsSync(join(racine, p)));
    if (deja.length) throw new Refus(`impossible : ${deja.slice(0, 5).join(", ")} existe déjà dans le dossier. Rien n'a bougé, le travail reste de côté.`);
    await reussir(racine, ["stash", garder ? "apply" : "pop", "--quiet", r], "le travail reste de côté");
    return { ok: true };
  });

export const oublierCote = (cwd: string, sha: string): Promise<{ ok: true }> =>
  dans(cwd, async (racine) => {
    await reussir(racine, ["stash", "drop", "--quiet", await rang(racine, sha)], "ce travail n'a pas été supprimé");
    return { ok: true };
  });

/** Ce que contient un travail mis de côté, fichiers neufs compris. */
export async function voirCote(cwd: string, sha: string): Promise<CommitDetail> {
  const racine = await racineDe(cwd);
  if (!racine) throw new Refus("ce dossier n'est pas un dépôt git");
  await rang(racine, sha);
  return changements(racine, sha, ["stash", "show", "--include-untracked"], [sha]);
}

// ── étiquettes, serveurs, comparaisons ──────────────────────────────────

export const creerEtiquette = (cwd: string, nom: string, sha: string): Promise<{ etiquette: string }> =>
  dans(cwd, async (racine) => {
    const n = await nomNeuf(racine, nom, "tags");
    await reussir(racine, ["tag", "--no-sign", n, await commitConnu(racine, sha)], "l'étiquette n'a pas été posée");
    return { etiquette: n };
  });

async function etiquetteConnue(racine: string, nom: string): Promise<string> {
  const sha = lu(await git(racine, ["rev-parse", "--verify", "--quiet", `refs/tags/${nom}`]));
  if (!sha) throw new Refus(`l'étiquette « ${nom.slice(0, 80)} » n'est plus là`, true);
  return sha;
}

/** Retire une étiquette d'ici ; sur le serveur, elle reste. */
export const retirerEtiquette = (cwd: string, nom: string): Promise<{ sha: string }> =>
  dans(cwd, async (racine) => {
    const sha = await etiquetteConnue(racine, nom);
    await reussir(racine, ["update-ref", "-d", `refs/tags/${nom}`, sha], "l'étiquette n'a pas été retirée");
    return { sha };
  });

/** Envoie une étiquette, une seule, sans jamais remplacer celle du serveur. */
export const envoyerEtiquette = (cwd: string, nom: string): Promise<{ distant: string }> =>
  dans(cwd, async (racine) => {
    await etiquetteConnue(racine, nom);
    const d = await distantDe(racine, await branche(racine));
    if (!d) throw new Refus("ce dépôt n'a pas de serveur : rien où envoyer");
    await reussir(racine, ["push", "--no-force", "--no-follow-tags", "--no-recurse-submodules", "--", d.nom, `refs/tags/${nom}:refs/tags/${nom}`], "l'étiquette n'est pas partie");
    return { distant: d.nom };
  });

/** Relie le dépôt à un serveur. Rien ne part : le premier envoi reste un geste à part. */
export const ajouterServeur = (cwd: string, nom: string, adresse: string): Promise<{ ok: true }> =>
  dans(cwd, async (racine) => {
    const [n, a] = [nom.trim(), adresse.trim()];
    if (!/^[A-Za-z0-9][\w.-]{0,60}$/.test(n)) throw new Refus("ce nom de serveur n'est pas possible : lettres, chiffres, points et tirets");
    if (!/^(https?:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:|\/|[a-z]:[\\/])\S+$/i.test(a)) throw new Refus("cette adresse n'est pas celle d'un dépôt : colle celle que ton hébergeur affiche, en https:// ou git@");
    if (sansSecret(a) !== a) throw new Refus("cette adresse contient un identifiant ou un jeton : retire-le, git te le demandera");
    if (lignes((await git(racine, ["remote"])).out).includes(n)) throw new Refus(`un serveur « ${n} » est déjà relié`);
    await reussir(racine, ["remote", "add", "--", n, a], "le serveur n'a pas été relié");
    return { ok: true };
  });

/** Délie un serveur : ce qui est là-bas y reste. */
export const retirerServeur = (cwd: string, nom: string): Promise<{ ok: true }> =>
  dans(cwd, async (racine) => {
    if (!lignes((await git(racine, ["remote"])).out).includes(nom)) throw new Refus("ce serveur n'est plus relié", true);
    await reussir(racine, ["remote", "remove", nom], "le serveur n'a pas été délié");
    return { ok: true };
  });

/** Un commit comparé au serveur, au dernier commit d'ici, ou au départ commun avec une autre branche. */
export async function comparer(cwd: string, sha: string, avec: string): Promise<CommitDetail> {
  const racine = await racineDe(cwd);
  if (!racine) throw new Refus("ce dossier n'est pas un dépôt git");
  const c = await commitConnu(racine, sha);
  if (avec === "ici") return changements(racine, c, ["diff"], [c, "HEAD"]);
  if (avec === "serveur") {
    const b = await branche(racine);
    const d = await distantDe(racine, b);
    const base = b && d ? await suivi(racine, d.nom, b) : null;
    if (!base) throw new Refus("cette branche n'est pas sur le serveur : rien à comparer");
    return changements(racine, c, ["diff"], [base, c]);
  }
  await brancheConnue(racine, avec);
  return changements(racine, c, ["diff", "--merge-base"], [`refs/heads/${avec}`, c]);
}
