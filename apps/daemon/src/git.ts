// Ce qu'un agent a changé dans son dossier, lu par git — pour le panneau des modifications.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { GitFile, GitState, Project, ProviderId, SessionSummary } from "../../../packages/protocol/src/index.ts";

const MAX_DIFF = 400_000;

function git(cwd: string, args: string[], okCodes: number[] = [0]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("git", args, { cwd, timeout: 15000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      const code = err ? ((err as any).code ?? 1) : 0;
      resolve(typeof code === "number" && okCodes.includes(code) ? String(stdout) : err ? null : String(stdout));
    });
  });
}

export async function gitState(cwd: string): Promise<GitState> {
  const empty: GitState = { repo: false, branch: null, files: [], added: 0, removed: 0, diff: "", worktree: null };
  const inside = await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
  if (inside?.trim() !== "true") return empty;
  const branch = (await git(cwd, ["branch", "--show-current"]))?.trim() || null;
  const hasHead = (await git(cwd, ["rev-parse", "--verify", "-q", "HEAD"])) !== null;
  const base = hasHead ? ["HEAD"] : ["--cached"];
  const status = (await git(cwd, ["status", "--porcelain=v1", "-uall"])) ?? "";
  const numstat = (await git(cwd, ["diff", ...base, "--numstat"])) ?? "";
  const counts = new Map<string, { added: number; removed: number }>();
  for (const l of numstat.split("\n")) {
    const m = l.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (m) counts.set(m[3]!, { added: m[1] === "-" ? 0 : Number(m[1]), removed: m[2] === "-" ? 0 : Number(m[2]) });
  }
  const files: GitFile[] = [];
  let diff = (await git(cwd, ["diff", ...base])) ?? "";
  for (const l of status.split("\n")) {
    if (l.length < 4) continue;
    const code = l.slice(0, 2);
    let path = l.slice(3);
    if (path.includes(" -> ")) path = path.split(" -> ")[1]!;
    path = path.replace(/^"|"$/g, "");
    let c = counts.get(path) ?? { added: 0, removed: 0 };
    if (code === "??" && diff.length < MAX_DIFF) {
      // Un fichier neuf n'est pas dans `git diff` : on le montre comme un ajout entier.
      const d = await git(cwd, ["diff", "--no-index", "--", process.platform === "win32" ? "NUL" : "/dev/null", path], [0, 1]);
      if (d) {
        diff += d;
        c = { added: d.split("\n").filter((x) => x.startsWith("+") && !x.startsWith("+++")).length, removed: 0 };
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
  const entries = await Promise.all(
    dirs.map(async (dir): Promise<GitRepoEntry> => {
      const [branchRaw, remoteRaw, statusRaw] = await Promise.all([
        git(dir, ["branch", "--show-current"]),
        git(dir, ["remote", "-v"]),
        git(dir, ["status", "--porcelain=v1"]),
      ]);
      const branch = branchRaw?.trim() || null;
      const dirty = statusRaw ? statusRaw.split(/\r?\n/).filter((l) => l.trim().length > 0).length : 0;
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
    }),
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
