// La copie de travail isolée d'une session : une branche à elle, dans un dossier
// à elle (git worktree), pour que deux agents ne s'écrivent pas dessus dans le
// même dépôt. Et ce qu'on en fait ensuite : valider, pousser, proposer la fusion.
//
// Une règle tient tout le fichier : rien ne se perd. Une copie qui porte des
// modifications non validées n'est jamais retirée, une branche qui porte des
// commits non fusionnés n'est jamais effacée.
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { envGit, gitDuPoste } from "./programmes.ts";

/** Ce qu'une session garde de sa copie isolée. */
export type Worktree = {
  /** La racine du dépôt d'origine. */
  repo: string;
  /** Le dossier que l'humain avait choisi (le dépôt, ou un de ses sous-dossiers). */
  origin: string;
  /** Le dossier de la copie. */
  dir: string;
  branch: string;
  /** La branche d'où la copie est partie ; `null` si le dépôt n'était sur aucune. */
  base: string | null;
};

type Out = { ok: boolean; out: string; err: string };

/** git, sans jamais attendre une saisie : une demande de mot de passe échoue au lieu de bloquer le service. */
function git(cwd: string, args: string[], timeout = 30000): Promise<Out> {
  return new Promise((resolve) => {
    execFile(gitDuPoste(), args, { cwd, timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true, env: { ...envGit(), GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" } }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout), err: String(stderr) });
    });
  });
}

/** Une adresse de dépôt sans ce qu'elle pourrait porter de secret (`https://nom:jeton@hôte/…`). */
export const discreet = (text: string): string => text.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, "$1");

/** La première ligne utile de ce que git a répondu, sans secret : de quoi dire à l'humain ce qui cloche. */
export function reason(o: Out, fallback: string): string {
  const lines = discreet(o.err || o.out).split(/\r?\n/).map((l) => l.replace(/^(fatal|error|remote|hint):\s*/i, "").trim()).filter(Boolean);
  return (lines.find((l) => !/^(To |Everything|hint)/.test(l)) ?? fallback).slice(0, 300);
}

/** Un nom de branche tiré d'un texte libre : minuscules, chiffres et tirets. */
export function slug(text: string, max = 32): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/** La branche d'une session : un préfixe, le nom du dossier, et de quoi ne jamais tomber deux fois sur la même. */
export function branchName(prefix: string, folder: string, id: string): string {
  const p = prefix.replace(/[^A-Za-z0-9/_-]/g, "").replace(/^\/+/, "").replace(/\/{2,}/g, "/");
  return `${p}${slug(folder) || "session"}-${id.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toLowerCase()}`;
}

/**
 * Crée la copie isolée d'une session, partie du dernier commit du dépôt.
 * Rend la copie, et le dossier où l'agent travaillera (le même sous-dossier que
 * celui choisi, mais dans la copie). Lève, en clair, si ce n'est pas possible.
 */
export async function addWorktree(cwd: string, dir: string, branch: string): Promise<{ worktree: Worktree; cwd: string }> {
  const top = await git(cwd, ["rev-parse", "--show-toplevel"]);
  if (!top.ok) throw new Error("ce dossier n'est pas un dépôt git : pas de copie isolée possible");
  const repo = realpathSync.native(top.out.trim());
  if (!(await git(repo, ["rev-parse", "--verify", "-q", "HEAD"])).ok) throw new Error("ce dépôt n'a pas encore de commit : une copie isolée part d'un commit");
  if (existsSync(dir)) throw new Error("le dossier de la copie existe déjà");
  const base = (await git(repo, ["branch", "--show-current"])).out.trim() || null;
  const add = await git(repo, ["worktree", "add", "-b", branch, dir, "HEAD"], 120000);
  if (!add.ok) throw new Error("copie isolée impossible : " + reason(add, "git a refusé"));
  const real = realpathSync.native(dir);
  const sub = relative(repo, realpathSync.native(cwd));
  const inside = sub && !sub.startsWith("..") ? join(real, sub) : real;
  return { worktree: { repo, origin: realpathSync.native(cwd), dir: real, branch, base }, cwd: existsSync(inside) ? inside : real };
}

/** Où en est la copie : ce qui n'est pas validé, ce qui n'est pas dans la base, ce qui n'est pas poussé. */
export type Standing = {
  /** Fichiers modifiés ou neufs, non validés. */
  dirty: number;
  /** Commits de la branche absents de sa base ; `null` si la base n'existe plus. */
  ahead: number | null;
  /** Le dépôt a un dépôt distant où pousser. */
  remote: string | null;
  /** Commits de la branche absents du dépôt distant ; `null` si elle n'y a jamais été poussée. */
  unpushed: number | null;
};

const count = (o: Out): number | null => (o.ok && /^\d+\s*$/.test(o.out) ? Number(o.out) : null);

/** Le dépôt distant où pousser : « origin » s'il existe, sinon le premier. */
async function remoteName(dir: string): Promise<string | null> {
  const names = (await git(dir, ["remote"])).out.split(/\r?\n/).filter(Boolean);
  return names.includes("origin") ? "origin" : (names[0] ?? null);
}

export async function standing(w: Worktree): Promise<Standing> {
  // Trois lectures indépendantes, menées de front : sous Windows chaque appel à git coûte.
  const [status, ahead, pushed] = await Promise.all([
    git(w.dir, ["status", "--porcelain=v1", "-uall"]),
    w.base ? git(w.dir, ["rev-list", "--count", `refs/heads/${w.base}..HEAD`]).then(count) : null,
    remoteName(w.dir).then(async (remote) => ({ remote, unpushed: remote ? count(await git(w.dir, ["rev-list", "--count", `refs/remotes/${remote}/${w.branch}..HEAD`])) : null })),
  ]);
  const dirty = status.ok ? status.out.split(/\r?\n/).filter(Boolean).length : 0;
  return { dirty, ahead, remote: pushed.remote, unpushed: pushed.unpushed };
}

/** Valide tout ce qui est modifié dans la copie, sous un message. Rend le commit, en court. */
export async function commitAll(w: Worktree, message: string): Promise<string> {
  const text = message.trim();
  if (!text) throw new Error("il faut un message pour valider");
  if (!(await git(w.dir, ["status", "--porcelain=v1"])).out.trim()) throw new Error("rien à valider : aucune modification en attente");
  const add = await git(w.dir, ["add", "-A"]);
  if (!add.ok) throw new Error("validation impossible : " + reason(add, "git a refusé"));
  const commit = await git(w.dir, ["commit", "-m", text], 120000);
  if (!commit.ok) throw new Error("validation refusée : " + reason(commit, "git a refusé"));
  return (await git(w.dir, ["rev-parse", "--short", "HEAD"])).out.trim();
}

/** L'adresse web d'un dépôt distant, d'après son adresse git ; `null` si elle ne se devine pas. */
export function remoteWeb(url: string): { host: string; path: string } | null {
  const u = url.trim();
  const clean = (path: string) => path.replace(/^\/+/, "").replace(/\.git\/?$/, "").replace(/\/+$/, "");
  // git@hôte:chemin
  const scp = /^[^@\s/]+@([^:\s/]+):(?!\/\/)(.+)$/.exec(u);
  if (scp) return /^[\w.-]+\/[\w./-]+$/.test(clean(scp[2]!)) ? { host: scp[1]!.toLowerCase(), path: clean(scp[2]!) } : null;
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    return null;
  }
  if (!["https:", "http:", "ssh:", "git:"].includes(parsed.protocol)) return null;
  const path = clean(parsed.pathname);
  return /^[\w.-]+\/[\w./-]+$/.test(path) ? { host: parsed.hostname.toLowerCase(), path } : null;
}

/** La page où ouvrir la demande de fusion, chez les hébergeurs dont on connaît la forme ; `null` ailleurs. */
export function mergeRequestUrl(remoteUrl: string, base: string | null, branch: string): string | null {
  const web = remoteWeb(remoteUrl);
  if (!web) return null;
  const e = encodeURIComponent;
  if (web.host === "github.com") return `https://github.com/${web.path}/compare/${base ? e(base) + "..." : ""}${e(branch)}?expand=1`;
  if (web.host === "gitlab.com" || web.host.startsWith("gitlab.")) {
    return `https://${web.host}/${web.path}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${e(branch)}${base ? "&merge_request%5Btarget_branch%5D=" + e(base) : ""}`;
  }
  return null;
}

/**
 * Pousse la branche de la copie vers le dépôt distant, et rend la page où
 * ouvrir la demande de fusion quand l'hébergeur est connu. Rien n'est créé chez
 * l'hébergeur : c'est l'humain qui ouvre la demande, sur sa page.
 */
export async function publish(w: Worktree): Promise<{ remote: string; url: string | null }> {
  const remote = await remoteName(w.dir);
  if (!remote) throw new Error("ce dépôt n'a pas de dépôt distant : rien où pousser");
  if ((await git(w.dir, ["status", "--porcelain=v1"])).out.trim()) throw new Error("des modifications ne sont pas validées : valide-les avant de pousser");
  if (w.base && count(await git(w.dir, ["rev-list", "--count", `refs/heads/${w.base}..HEAD`])) === 0) throw new Error("rien à proposer : la branche n'a aucun commit de plus que " + w.base);
  const push = await git(w.dir, ["push", "-u", remote, `refs/heads/${w.branch}:refs/heads/${w.branch}`], 120000);
  if (!push.ok) throw new Error("envoi refusé : " + reason(push, "git a refusé"));
  const url = (await git(w.dir, ["remote", "get-url", remote])).out.trim();
  return { remote, url: mergeRequestUrl(url, w.base, w.branch) };
}

/**
 * La session est supprimée : sa copie part si rien ne s'y perd. Des
 * modifications non validées, et elle reste, telle quelle. La branche ne part
 * que si elle n'a rien de plus que sa base.
 */
export async function removeWorktree(w: Worktree): Promise<"removed" | "kept"> {
  if (!existsSync(w.dir)) {
    await git(w.repo, ["worktree", "prune"]);
    return "removed";
  }
  const status = await git(w.dir, ["status", "--porcelain=v1", "-uall"]);
  if (!status.ok || status.out.trim()) return "kept";
  // Sans « --force » : git refuse lui aussi de retirer une copie qui porte des modifications.
  if (!(await git(w.repo, ["worktree", "remove", w.dir], 60000)).ok) return "kept";
  // La branche ne part que si elle n'a aucun commit de plus que sa base. On compte nous-mêmes : pour
  // git, une branche déjà poussée est « fusionnée » dans son dépôt distant, et « -d » l'effacerait ici.
  const ahead = w.base ? count(await git(w.repo, ["rev-list", "--count", `refs/heads/${w.base}..refs/heads/${w.branch}`])) : null;
  if (ahead === 0) await git(w.repo, ["branch", "-d", w.branch]);
  return "removed";
}
