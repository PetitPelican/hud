// Les fichiers d'un projet, pour les citer dans un message (« @ ») : une liste
// courte, triée par pertinence, sans les dossiers qu'on ne cite jamais.
import { execFile } from "node:child_process";
import { readdirSync, realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { secret } from "./files.ts";
import { gitDuPoste } from "./programmes.ts";

const SKIP = new Set(["node_modules", "dist", "build", "target", "__pycache__", "vendor", "coverage"]);
const DIMMED = new Set(["node_modules", "dist", "build", "target", "__pycache__", "vendor", "coverage", ".git", ".next", ".turbo", ".venv", "venv", ".cache"]);
const MAX_WALK = 20000;

/** Les fichiers suivis ou neufs d'un dépôt git, tels que git les voit (ses règles d'exclusion comprises). */
function gitFiles(cwd: string): Promise<string[] | null> {
  return new Promise((resolve) => {
    execFile(gitDuPoste(), ["ls-files", "-co", "--exclude-standard", "-z"], { cwd, timeout: 8000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      resolve(err ? null : String(stdout).split("\0").filter(Boolean));
    });
  });
}

/** Sans git : on parcourt le dossier, sans entrer dans les dossiers cachés ni les dossiers de dépendances. */
export function walk(cwd: string, max = MAX_WALK): string[] {
  const out: string[] = [];
  const todo: string[] = [""];
  while (todo.length && out.length < max) {
    const rel = todo.shift()!;
    let entries;
    try {
      entries = readdirSync(join(cwd, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const p = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) todo.push(p);
      else if (e.isFile() && out.length < max) out.push(p);
    }
  }
  return out;
}

/**
 * Le rang d'un fichier pour une recherche : son nom commence par le texte, puis
 * son nom le contient, puis son chemin le contient. `null` : il n'y répond pas.
 * À rang égal, le chemin le plus court d'abord — le fichier le plus proche de la racine.
 */
export function rank(path: string, query: string): number | null {
  const q = query.toLowerCase();
  const p = path.toLowerCase();
  if (!q) return 2;
  const name = p.slice(p.lastIndexOf("/") + 1);
  if (name.startsWith(q)) return 0;
  if (name.includes(q)) return 1;
  // Un chemin tapé (« src/app ») se cherche dans le chemin entier.
  return p.includes(q) ? 2 : null;
}

export function pick(files: string[], query: string, limit = 30): string[] {
  const scored: [number, string][] = [];
  for (const f of files) {
    if (secret(f)) continue; // on ne propose pas de citer un fichier de secrets
    const r = rank(f, query);
    if (r !== null) scored.push([r, f]);
  }
  return scored
    .sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1]))
    .slice(0, limit)
    .map(([, f]) => f);
}

/** Les fichiers du projet qui répondent à la recherche, les plus pertinents d'abord. */
export async function listFiles(cwd: string, query: string, limit = 30): Promise<string[]> {
  const files = (await gitFiles(cwd)) ?? walk(cwd);
  return pick(files.map((f) => f.split("\\").join("/")), query.trim().slice(0, 200), limit);
}

/** Les dossiers non cachés d'un projet (pour « Ajouter un dossier » dans le menu `+`). */
export function walkDirs(cwd: string, max = 2000): string[] {
  const out: string[] = [];
  const todo: string[] = [""];
  while (todo.length && out.length < max) {
    const rel = todo.shift()!;
    let entries;
    try {
      entries = readdirSync(join(cwd, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory() || e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const p = rel ? rel + "/" + e.name : e.name;
      out.push(p);
      if (out.length < max) todo.push(p);
    }
  }
  return out;
}

/** Les dossiers du projet qui répondent à la recherche, les plus courts et pertinents d'abord. */
export function listDirs(cwd: string, query: string, limit = 30): string[] {
  const q = query.trim().slice(0, 200);
  const dirs = walkDirs(cwd);
  const scored: [number, string][] = [];
  for (const d of dirs) {
    const r = rank(d, q);
    if (r !== null) scored.push([r, d]);
  }
  return scored
    .sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1]))
    .slice(0, limit)
    .map(([, d]) => d);
}

export type TreeEntry = {
  name: string;
  path: string;
  kind: "dir" | "file";
  dimmed?: boolean;
};

/** Liste les enfants directs d'un dossier de la session (strictement confiné dans `cwd`, sans secrets). */
export function listTree(cwd: string, subPath = ""): TreeEntry[] {
  const root = resolve(cwd);
  const cleanSub = subPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const target = cleanSub ? resolve(root, cleanSub) : root;
  const relCheck = relative(root, target);
  if (relCheck.startsWith("..") || relCheck.startsWith("/") || /^[a-zA-Z]:/.test(relCheck)) {
    throw new Error("chemin hors du dossier de la session");
  }
  // Le chemin réel aussi : une jonction ou un lien posé dans le dossier ne mène pas ailleurs (audit du CTO, 22/12).
  if (cleanSub) {
    let reel: string;
    try {
      reel = relative(realpathSync.native(root), realpathSync.native(target));
    } catch {
      return [];
    }
    if (reel.startsWith("..") || /^[a-zA-Z]:/.test(reel) || reel.startsWith("/")) throw new Error("chemin hors du dossier de la session");
  }
  let entries;
  try {
    entries = readdirSync(target, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: TreeEntry[] = [];
  for (const e of entries) {
    if (e.name === ".git") continue;
    const relPath = cleanSub ? `${cleanSub}/${e.name}` : e.name;
    if (e.isFile() && secret(relPath)) continue;
    if (!e.isDirectory() && !e.isFile()) continue;
    out.push({
      name: e.name,
      path: relPath,
      kind: e.isDirectory() ? "dir" : "file",
      ...(DIMMED.has(e.name) ? { dimmed: true } : {}),
    });
  }
  return out.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name, "fr", { sensitivity: "base", numeric: true });
  });
}
