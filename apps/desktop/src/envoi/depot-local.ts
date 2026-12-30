// Le dépôt local de la sauvegarde, vu de l'envoi : sa configuration réécrite en entier, l'empreinte de ce
// qui part, et le dernier commit réellement envoyé. Le paquet du harnais fait le commit et la poussée.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ecrireReglages } from "../../../daemon/src/atomique.ts";

/** Une empreinte git (sha-1). */
export const EMPREINTE = /^[0-9a-f]{40}$/;

/** `cle` : la clé que l'humain coche ; `null` pour un dossier que le manifeste ne connaît pas, montré par son chemin. */
export type Agent = { cle: string | null; nom: string; fichiers: number };
export type Contenu = { commit: string; arbre: string; fichiers: string[]; agents: Agent[] };

/**
 * L'environnement de git ici : ni la configuration du système ni celle de l'utilisateur (un `insteadOf` global
 * détourne même une adresse donnée en clair), ni aucune variable `GIT_*` héritée. Sans les objets de remplacement :
 * une référence `refs/replace` ferait lire un autre commit que celui qui part.
 */
export function envGit(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const e = Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_/i.test(k)));
  return { ...e, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_NO_REPLACE_OBJECTS: "1" };
}

function git(depot: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn("git", ["-C", depot, ...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: envGit() });
    const out: Buffer[] = [];
    let err = "";
    p.stdout.on("data", (d: Buffer) => out.push(d));
    p.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out).toString("utf8")) : reject(new Error(`git ${args[0]} : ${err.trim().split(/\r?\n/)[0] || code}`))));
  });
}

/** Entre guillemets pour un fichier de configuration git. */
const valeur = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/**
 * La configuration locale, en entier : ce que `git init` écrit, plus, le temps de l'envoi, l'adresse du dépôt et
 * notre assistant d'identification seul (la valeur vide efface tout assistant hérité). Un réglage déposé là par un
 * autre (détour d'adresse, proxy, crochets) ne survit pas.
 */
export function configLocale(envoi: { url: string; assistant: string } | null, platform: NodeJS.Platform = process.platform): string {
  const win = platform === "win32";
  const lignes = ["[core]", "\trepositoryformatversion = 0", `\tfilemode = ${!win}`, "\tbare = false", "\tlogallrefupdates = true"];
  if (win) lignes.push("\tsymlinks = false", "\tignorecase = true");
  if (envoi) lignes.push('[remote "origin"]', `\turl = ${valeur(envoi.url)}`, "\tfetch = +refs/heads/*:refs/remotes/origin/*", "[credential]", "\thelper = ", `\thelper = ${valeur(envoi.assistant)}`);
  return lignes.join("\n") + "\n";
}

export function ecrireConfig(depot: string, envoi: { url: string; assistant: string } | null): void {
  const f = join(depot, ".git", "config");
  writeFileSync(f + ".hud", configLocale(envoi));
  renameSync(f + ".hud", f);
}

/** Ce qui partirait maintenant ; `null` si rien n'est préparé. */
export async function lireContenu(depot: string): Promise<Contenu | null> {
  const d = join(depot, ".git");
  if (!existsSync(d) || !statSync(d).isDirectory()) return null;
  ecrireConfig(depot, null);
  let commit: string;
  try {
    commit = (await git(depot, ["rev-parse", "--verify", "-q", "refs/heads/main^{commit}"])).trim();
  } catch {
    return null; // un dépôt neuf, sans commit
  }
  const arbre = (await git(depot, ["rev-parse", "--verify", "-q", `${commit}^{tree}`])).trim();
  if (!EMPREINTE.test(commit) || !EMPREINTE.test(arbre)) throw new Error("l'empreinte de la sauvegarde est illisible");
  const fichiers = (await git(depot, ["ls-tree", "-r", "-z", "--name-only", commit])).split("\0").filter(Boolean);
  return { commit, arbre, fichiers, agents: agentsDe(fichiers, fichiers.includes(MANIFESTE) ? await git(depot, ["show", `${commit}:${MANIFESTE}`]) : "") };
}

const MANIFESTE = "sauvegarde.json";

/**
 * Qui part, compté sur les chemins du commit ; le manifeste ne sert qu'à les nommer. Un dossier qu'il ne connaît pas
 * se montre par son chemin : rien ne part sans être nommé.
 */
export function agentsDe(fichiers: string[], manifeste: string): Agent[] {
  let unites: Record<string, { nom?: unknown } | null> = {};
  try {
    const u = (JSON.parse(manifeste) as { unites?: unknown } | null)?.unites;
    if (u && typeof u === "object") unites = u as typeof unites;
  } catch {
    // Illisible : chaque dossier se montre par son chemin.
  }
  // La place la plus précise d'abord : une équipe et ses agents partagent le début de leur chemin.
  const places = Object.keys(unites)
    .map((cle) => ({ cle, debut: (cle === "compte" ? cle : `atelier/${cle}`) + "/" }))
    .sort((a, b) => b.debut.length - a.debut.length);
  const vus = new Map<string, Agent>();
  for (const f of fichiers) {
    if (f === MANIFESTE) continue;
    const place = places.find((x) => f.startsWith(x.debut));
    const bouts = f.split("/");
    const id = place?.debut ?? (bouts.length > 2 ? bouts.slice(0, 2).join("/") : f);
    const nom = place && unites[place.cle]?.nom;
    const a = vus.get(id) ?? { cle: place?.cle ?? null, nom: typeof nom === "string" && nom.trim() ? nom.trim() : (place?.cle ?? id), fichiers: 0 };
    a.fichiers++;
    vus.set(id, a);
  }
  return [...vus.values()].sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

/** Les agents qui partiraient sans être cochés, ou sans être connus. Vide : tout ce qui part a été choisi. */
export const horsChoix = (agents: Agent[], choix: string[]): string[] => agents.filter((a) => a.cle === null || !choix.includes(a.cle)).map((a) => a.nom);

/**
 * Les commits dont la poussée a commencé, notés AVANT elle. Si la réponse se perd ou si ce processus meurt, l'envoi
 * suivant reconnaît le sien sur GitHub au lieu d'y voir quelqu'un d'autre.
 */
export function lireTentes(fichier: string, url: string): string[] {
  if (!existsSync(fichier)) return [];
  let o: { url?: unknown; commits?: unknown } | null;
  try {
    o = JSON.parse(readFileSync(fichier, "utf8")) as typeof o;
  } catch {
    return []; // abîmé : le journal du paquet reste, et au pire l'envoi s'arrête sans rien écraser
  }
  return o?.url === url && Array.isArray(o.commits) ? o.commits.filter((c): c is string => typeof c === "string" && EMPREINTE.test(c)) : [];
}

export function noterTente(fichier: string, url: string, commit: string): void {
  const commits = [...lireTentes(fichier, url).filter((c) => c !== commit), commit].slice(-20);
  ecrireReglages(fichier, JSON.stringify({ url, commits }) + "\n");
}

/** Le dernier envoi abouti, lu dans le journal du paquet. */
export function dernierEnvoye(depot: string): { commit: string; url: string } | null {
  const f = join(depot, ".git", "harnais-envois.jsonl");
  if (!existsSync(f)) return null;
  const lignes = readFileSync(f, "utf8").split("\n").filter((l) => l.trim());
  for (const l of lignes.reverse()) {
    let e: { etat?: unknown; commit?: unknown; url?: unknown };
    try {
      e = JSON.parse(l) as typeof e;
    } catch {
      continue; // une ligne coupée par une écriture interrompue
    }
    if ((e.etat === "ok" || e.etat === "rien") && typeof e.commit === "string" && EMPREINTE.test(e.commit)) return { commit: e.commit, url: typeof e.url === "string" ? e.url : "" };
  }
  return null;
}

/**
 * Le dépôt distant est-il dans l'état où ce poste l'a laissé ? `null` : oui. Sinon la raison de s'arrêter.
 * Rien n'est jamais écrasé. `tentes` : nos poussées restées sans réponse, qui ont pu arriver.
 */
export function distantInattendu(tete: string | null, dernier: { commit: string; url: string } | null, url: string, tentes: string[] = []): string | null {
  if (tete === null) return dernier && dernier.url === url ? "Le dépôt est vide alors qu'une sauvegarde y était : quelqu'un l'a vidé." : null;
  if (dernier?.commit === tete || tentes.includes(tete)) return null;
  return dernier ? "Quelqu'un d'autre a écrit dans ce dépôt depuis le dernier envoi." : "Ce dépôt contient déjà quelque chose qui ne vient pas de ce poste : il doit être vide.";
}
