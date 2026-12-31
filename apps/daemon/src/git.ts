// Ce qu'un agent a changé dans son dossier, lu par git — pour le panneau des modifications.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { envGit, gitDuPoste } from "./programmes.ts";
import type { GitFile, GitState, Project, ProviderId, SessionSummary } from "../../../packages/protocol/src/index.ts";

const MAX_DIFF = 400_000;

function git(cwd: string, args: string[], okCodes: number[] = [0]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(gitDuPoste(), args, { cwd, timeout: 15000, maxBuffer: 8 * 1024 * 1024, windowsHide: true, env: envGit() }, (err, stdout) => {
      const code = err ? ((err as any).code ?? 1) : 0;
      resolve(typeof code === "number" && okCodes.includes(code) ? String(stdout) : err ? null : String(stdout));
    });
  });
}

/** « ajouts⇥retraits⇥chemin␀ » ; pour un fichier renommé, le chemin est vide et l'ancien puis le nouveau suivent. */
export function lireNumstat(sortie: string): Map<string, { added: number; removed: number }> {
  const out = new Map<string, { added: number; removed: number }>();
  const champs = sortie.split("\0");
  for (let i = 0; i < champs.length; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(champs[i]!);
    if (!m) continue;
    const path = m[3] || (champs[(i += 2)] ?? "");
    out.set(path, { added: m[1] === "-" ? 0 : Number(m[1]), removed: m[2] === "-" ? 0 : Number(m[2]) });
  }
  return out;
}

/** Au-delà, un fichier neuf se nomme sans se montrer. */
const MAX_NEUF = 8 * 1024 * 1024;

/**
 * Un fichier neuf n'est pas dans `git diff` : on l'écrit comme un ajout entier, à la façon de git. Lu ici, sans lancer
 * un programme par fichier (audit d'Archi, 28/12, M15 : un dossier de mille fichiers neufs en lançait mille, l'un après
 * l'autre). `null` : ni un fichier ordinaire, ni de taille à se montrer.
 */
export async function diffNeuf(racine: string, path: string): Promise<{ diff: string; added: number } | null> {
  const abs = join(racine, path);
  let buf: Buffer;
  let executable = false;
  try {
    const st = await lstat(abs);
    if (!st.isFile() || st.size > MAX_NEUF) return null;
    executable = process.platform !== "win32" && (st.mode & 0o111) !== 0;
    buf = await readFile(abs);
  } catch {
    return null; // parti ou tenu entre-temps
  }
  const nom = (cote: string) => {
    const p = `${cote}/${path}`;
    return /["\\\x00-\x1f\x7f]/.test(p) ? JSON.stringify(p) : p;
  };
  const tete = `diff --git ${nom("a")} ${nom("b")}\nnew file mode ${executable ? "100755" : "100644"}\n`;
  if (!buf.length) return { diff: tete, added: 0 };
  if (buf.subarray(0, 8000).includes(0)) return { diff: `${tete}Binary files /dev/null and ${nom("b")} differ\n`, added: 0 };
  const texte = buf.toString("utf8");
  const finie = texte.endsWith("\n");
  const lignes = (finie ? texte.slice(0, -1) : texte).split("\n");
  return {
    diff: `${tete}--- /dev/null\n+++ ${nom("b")}${/ /.test(path) ? "\t" : ""}\n@@ -0,0 +1${lignes.length > 1 ? "," + lignes.length : ""} @@\n${lignes.map((l) => "+" + l).join("\n")}\n${finie ? "" : "\\ No newline at end of file\n"}`,
    added: lignes.length,
  };
}

/** `faire` sur chaque élément, au plus `n` à la fois ; les résultats dans l'ordre. */
async function parPetitsGroupes<T, R>(liste: T[], n: number, faire: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(liste.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, liste.length) }, async () => {
    while (i < liste.length) {
      const k = i++;
      out[k] = await faire(liste[k]!);
    }
  }));
  return out;
}

export async function gitState(cwd: string): Promise<GitState> {
  const empty: GitState = { repo: false, branch: null, files: [], added: 0, removed: 0, diff: "", worktree: null };
  // Deux temps au lieu de sept lancements à la file : lancer git coûte plus cher que ce qu'il lit.
  const [ou, tete, nom] = await Promise.all([git(cwd, ["rev-parse", "--is-inside-work-tree", "--show-toplevel"]), git(cwd, ["rev-parse", "--verify", "-q", "HEAD"]), git(cwd, ["branch", "--show-current"])]);
  const [inside, racineLue] = (ou ?? "").split(/\r?\n/);
  if (inside !== "true") return empty;
  const branch = nom?.trim() || null;
  const hasHead = tete !== null;
  const base = hasHead ? ["HEAD"] : ["--cached"];
  // Les chemins séparés par un octet nul (« -z ») : git les donne tels quels, accents compris, au lieu de « \303\251 »
  // (audit d'Archi, 28/12, M8). Ni outil de comparaison ni convertisseur du dépôt : rien d'autre que git ne tourne.
  const comparer = ["-c", "core.quotepath=false", "diff", "--no-ext-diff", "--no-textconv"];
  const racine = racineLue || cwd;
  const [etat, nombres, texte] = await Promise.all([git(cwd, ["status", "--porcelain=v1", "-uall", "-z"]), git(cwd, [...comparer, ...base, "--numstat", "-z"]), git(cwd, [...comparer, ...base])]);
  const status = (etat ?? "").split("\0");
  const counts = lireNumstat(nombres ?? "");
  const files: GitFile[] = [];
  let diff = texte ?? "";
  for (let i = 0; i < status.length; i++) {
    const l = status[i]!;
    if (l.length < 4) continue;
    const code = l.slice(0, 2);
    const path = l.slice(3);
    if (/[RC]/.test(code)) i++; // un fichier renommé : son ancien nom suit, à part
    let c = counts.get(path) ?? { added: 0, removed: 0 };
    if (code === "??" && diff.length < MAX_DIFF) {
      const d = await diffNeuf(racine, path); // son chemin part de la racine du dépôt
      if (d) {
        diff += d.diff;
        c = { added: d.added, removed: 0 };
      }
    }
    files.push({ path, status: code.trim() || "M", added: c.added, removed: c.removed });
  }
  if (diff.length > MAX_DIFF) diff = diff.slice(0, MAX_DIFF) + "\n… (diff coupé)\n";
  return {
    worktree: null, // la route l'ajoute pour une session en copie isolée
    repo: true,
    branch,
    files,
    added: files.reduce((n, f) => n + f.added, 0),
    removed: files.reduce((n, f) => n + f.removed, 0),
    diff,
  };
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Les dossiers où ouvrir une session : chaque dossier d'une racine, et chaque agent d'une équipe. */
export function listProjects(roots: string[]): Project[] {
  const out: Project[] = [];
  const skip = (n: string) => n.startsWith(".") || n === "node_modules";
  for (const root of roots) {
    let names: string[] = [];
    try {
      names = readdirSync(root);
    } catch {
      continue;
    }
    for (const name of names.sort((a, b) => a.localeCompare(b))) {
      const p = join(root, name);
      if (skip(name) || !isDir(p)) continue;
      out.push({ name, path: p, git: isDir(join(p, ".git")) });
      const agents = join(p, "agents");
      if (!isDir(agents)) continue;
      for (const a of readdirSync(agents).sort()) {
        const ap = join(agents, a);
        if (!skip(a) && isDir(ap)) out.push({ name: `${name} · ${a}`, path: ap, git: isDir(join(ap, ".git")) || isDir(join(p, ".git")) });
      }
    }
  }
  return out;
}

export type GitForge = "github" | "gitlab" | "gerrit" | "bitbucket" | "azure" | "other" | "local";

export type GitRemoteInfo = {
  name: string;
  url: string;
  host: string | null;
  forge: GitForge;
};

export type GitRepoAgentRef = {
  id: string;
  title: string;
  provider: ProviderId;
  status: SessionSummary["status"];
  archived: boolean;
};

export type GitRepoEntry = {
  name: string;
  path: string;
  branch: string | null;
  dirty: number;
  forge: GitForge;
  remotes: GitRemoteInfo[];
  agents: GitRepoAgentRef[];
};

/** Nettoie toute info d'authentification dans une URL Git et identifie la forge (GitHub, GitLab, Gerrit, Bitbucket, Azure…). */
export function parseGitRemoteUrl(rawUrl: string): { url: string; host: string | null; forge: GitForge } {
  let clean = rawUrl.trim();
  let host: string | null = null;
  // Format SCP : git@github.com:org/repo.git
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(.+)$/.exec(clean);
  if (/^https?:\/\//i.test(clean) || /^ssh:\/\//i.test(clean)) {
    try {
      const u = new URL(clean);
      u.username = "";
      u.password = "";
      clean = u.toString().replace(/\/$/, "");
      host = u.hostname.toLowerCase();
    } catch {
      /* garde clean */
    }
  } else if (scp) {
    host = scp[1]!.toLowerCase();
    clean = clean.replace(/^[^@/\s]+:[^@/\s]+@/, "");
  }
  const probe = `${host ?? ""} ${clean}`.toLowerCase();
  let forge: GitForge = "other";
  if (probe.includes("github")) forge = "github";
  else if (probe.includes("gitlab")) forge = "gitlab";
  else if (probe.includes("gerrit") || /:\d+\/a\//.test(clean) || /\/gerrit\//.test(probe)) forge = "gerrit";
  else if (probe.includes("bitbucket")) forge = "bitbucket";
  else if (probe.includes("dev.azure.com") || probe.includes("visualstudio.com")) forge = "azure";
  return { url: clean, host, forge };
}

const SKIP_REPO_SCAN = new Set(["node_modules", ".git", "dist", "build", ".next", ".turbo", ".venv", "venv", "target", "__pycache__", ".cache"]);

function normPath(p: string): string {
  return resolve(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

/** Inventorie tous les dépôts Git sous les racines autorisées, leurs remotes (GitHub/GitLab/Gerrit…) et les agents qui les utilisent. */
export async function listGitRepos(roots: string[], sessions: SessionSummary[]): Promise<GitRepoEntry[]> {
  const repoDirs = new Map<string, string>();
  const addRepo = (dir: string) => {
    const abs = resolve(dir);
    const key = normPath(abs);
    if (!repoDirs.has(key)) repoDirs.set(key, abs);
  };

  const scan = (dir: string, depth: number) => {
    if (depth > 3 || repoDirs.size >= 80) return;
    if (existsSync(join(dir, ".git"))) addRepo(dir);
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith(".") || SKIP_REPO_SCAN.has(ent.name)) continue;
      scan(join(dir, ent.name), depth + 1);
    }
  };

  for (const r of roots) {
    if (existsSync(r)) scan(resolve(r), 0);
  }

  const dirs = Array.from(repoDirs.values());
  // Deux programmes par dépôt, quatre dépôts à la fois : jusqu'à 240 partaient ensemble (audit d'Archi, 28/12, M15).
  const entries = await parPetitsGroupes(
    dirs,
    4,
    async (dir): Promise<GitRepoEntry> => {
      const [remoteRaw, statusRaw] = await Promise.all([git(dir, ["remote", "-v"]), git(dir, ["status", "--porcelain=v2", "--branch"])]);
      const lignes = (statusRaw ?? "").split(/\r?\n/).filter((l) => l.trim());
      const tete = lignes.find((l) => l.startsWith("# branch.head "))?.slice(14) ?? "";
      const branch = tete && tete !== "(detached)" ? tete : null;
      const dirty = lignes.filter((l) => !l.startsWith("# ")).length;
      const remoteSeen = new Set<string>();
      const remotes: GitRemoteInfo[] = [];
      for (const line of (remoteRaw ?? "").split(/\r?\n/)) {
        const m = /^(\S+)\s+(\S+)\s+\(fetch\)$/.exec(line.trim());
        if (!m) continue;
        const rName = m[1]!;
        if (remoteSeen.has(rName)) continue;
        remoteSeen.add(rName);
        const parsed = parseGitRemoteUrl(m[2]!);
        remotes.push({ name: rName, ...parsed });
      }
      const primary = remotes.find((r) => r.name === "origin") ?? remotes[0];
      const forge: GitForge = primary ? primary.forge : "local";
      return {
        name: basename(dir),
        path: dir,
        branch,
        dirty,
        forge,
        remotes,
        agents: [],
      };
    },
  );

  // Associe chaque session HUD au dépôt Git le plus spécifique (dépôt imbriqué prioritaire).
  const bySpecificity = [...entries].sort((a, b) => normPath(b.path).length - normPath(a.path).length);
  for (const s of sessions) {
    if (s.kind === "chat" || !s.cwd) continue;
    const sc = normPath(s.cwd);
    const hit = bySpecificity.find((r) => {
      const rp = normPath(r.path);
      return sc === rp || sc.startsWith(rp + "/");
    });
    if (hit) {
      hit.agents.push({
        id: s.id,
        title: s.title,
        provider: s.provider,
        status: s.status,
        archived: s.archived,
      });
    }
  }

  return entries.sort((a, b) => b.agents.length - a.agents.length || a.name.localeCompare(b.name, "fr"));
}
