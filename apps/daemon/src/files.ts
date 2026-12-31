// Les fichiers d'une session, pour les montrer à l'écran : lecture seule,
// jamais hors du dossier de la session, jamais un fichier de secrets.
//
// Deux portes. L'écran, connecté, demande la fiche d'un fichier (son genre, son
// texte). Une page écrite par l'agent, elle, tourne dans un cadre isolé qui n'a
// pas le témoin de connexion : elle reçoit ses fichiers par une adresse à
// jeton, tirée au sort, qui ne vaut que pour ce dossier et pour un temps.
import { randomBytes } from "node:crypto";
import { closeSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";

export type FileKind = "html" | "markdown" | "image" | "pdf" | "text" | "binary";

export type FileView = {
  /** Le chemin dans le dossier de la session, barres droites. */
  path: string;
  name: string;
  size: number;
  kind: FileKind;
  /** Le texte, pour ce qui se lit (page, texte mis en forme, code) ; coupé s'il est trop long. */
  text?: string;
  truncated?: boolean;
  /** L'adresse d'où le fichier se charge tel quel (image, page dans son cadre). */
  raw: string;
};

export const MAX_TEXT = 512 * 1024;
export const MAX_RAW = 32 * 1024 * 1024;

const IMAGES = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".bmp", ".ico"]);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

export const mimeOf = (path: string): string => MIME[extname(path).toLowerCase()] ?? "application/octet-stream";

/** Un fichier qui peut porter un secret : le cockpit ne le montre ni ne le sert, à personne. */
export function secret(rel: string): boolean {
  return rel.split("/").some((seg) => {
    const s = seg.toLowerCase();
    return (
      s.startsWith(".env") ||
      /\.(pem|key|p12|pfx|jks|keystore)$/.test(s) ||
      /^id_(rsa|dsa|ecdsa|ed25519)/.test(s) ||
      /\.(token|kdbx)$/.test(s) ||
      /^client_secrets?.*\.json$/.test(s) ||
      /^token\.(pickle|json)$/.test(s) ||
      // `.mcp.json`, `hosts.json` et `auth.json` portent souvent des jetons (serveurs d'outils, postes distants, comptes).
      [".npmrc", ".netrc", ".pgpass", "credentials", "credentials.json", ".credentials.json", "secrets.json", ".git-credentials", ".mcp.json", ".claude.json", "hosts.json", "hosts.yml", "auth.json", "token"].includes(s) ||
      s === ".ssh" ||
      s === ".aws" ||
      s === ".gnupg"
    );
  });
}

/** Un dossier ou fichier caché : l'écran connecté peut le lire ; une page dans son cadre, non, sauf `Previews.sert`. */
export const hidden = (rel: string): boolean => rel.split("/").some((seg) => seg.startsWith("."));

/** Ce dont une page se compose : jamais des données ni du texte, qui peuvent être privés. */
const PIECES = /^(?:image|font|audio|video)\/|^text\/(?:html|css|javascript)/;

function inside(child: string, parent: string): boolean {
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const c = norm(child);
  const p = norm(parent).replace(/[\\/]+$/, "");
  return c.startsWith(p + sep);
}

/** « /C:/a/b » (certains agents sous Windows) redevient « C:/a/b ». */
const sansBarreDevantLecteur = (p: string): string => (/^\/[A-Za-z]:[\\/]/.test(p) ? p.slice(1) : p);

/**
 * Les fichiers qu'une session a écrits elle-même, dans l'ordre : ses gestes
 * « modifier » finis. L'agent les dit pas à pas (début, puis mises à jour par
 * `toolCallId`) : le genre au début, le chemin au début ou dans le diff, le statut à la fin.
 */
export function writtenPaths(events: readonly { type: string; payload: unknown }[]): string[] {
  const calls = new Map<string, { kind?: string; status?: string; path?: string }>();
  for (const e of events) {
    if (e.type !== "tool_use_start" && e.type !== "tool_use_update") continue;
    const p = e.payload as { toolCallId?: unknown; kind?: unknown; status?: unknown; paths?: unknown; diff?: { path?: unknown } } | null;
    if (!p || typeof p.toolCallId !== "string") continue;
    const c = calls.get(p.toolCallId) ?? {};
    if (typeof p.kind === "string") c.kind = p.kind;
    if (typeof p.status === "string") c.status = p.status;
    if (typeof p.diff?.path === "string") c.path = p.diff.path;
    else if (!c.path && Array.isArray(p.paths) && typeof p.paths[0] === "string") c.path = p.paths[0];
    calls.set(p.toolCallId, c);
  }
  const out: string[] = [];
  for (const c of calls.values()) if (c.kind === "edit" && c.status === "completed" && c.path) out.push(sansBarreDevantLecteur(c.path));
  return out;
}

/**
 * Le fichier qu'un chemin désigne dans le dossier d'une session. Le chemin vient
 * de l'agent ou de l'écran : relatif, absolu, ou écrit « /C:/a/b » à la façon de
 * certains agents. Lève, en clair, s'il sort du dossier (même par un lien), s'il
 * n'existe pas, si ce n'est pas un fichier, ou s'il peut porter un secret.
 *
 * Une seule exception au dossier : un fichier que la session a écrit elle-même
 * (`written`, ses chemins tels que l'agent les a dits), là où il l'a posé. Il se
 * désigne alors par son chemin entier ; ses voisins restent fermés.
 */
export function locate(cwd: string, path: string, written: readonly string[] = []): { abs: string; rel: string; size: number } {
  let p = path.trim();
  if (!p || p.includes("\0")) throw new Error("chemin vide ou illisible");
  p = sansBarreDevantLecteur(p);
  const refus = "ce fichier peut porter un secret : HUD ne le montre pas";
  // Refusé sur son nom seul, avant même de regarder s'il existe.
  if (secret(p.split(/[\\/]+/).join("/"))) throw new Error(refus);
  let root: string;
  let real: string;
  try {
    root = realpathSync.native(cwd);
    real = realpathSync.native(resolve(root, p));
  } catch {
    throw new Error("ce fichier n'existe pas, ou plus");
  }
  const dedans = inside(real, root);
  if (!dedans && !ecritPar(real, written)) throw new Error("ce fichier est hors du dossier de la session");
  const st = statSync(real);
  if (!st.isFile()) throw new Error("ce n'est pas un fichier");
  const rel = dedans ? real.slice(root.replace(/[\\/]+$/, "").length + 1).split(sep).join("/") : real.split(sep).join("/");
  // Et sur son vrai nom : un raccourci au nom anodin ne fait pas lire un fichier de secrets.
  if (secret(rel)) throw new Error(refus);
  return { abs: real, rel, size: st.size };
}

/** Le vrai fichier `real` est-il l'un de ceux que la session a écrits ? Comparé sur les vrais chemins : un raccourci n'y fait pas entrer un autre. */
function ecritPar(real: string, written: readonly string[]): boolean {
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const cible = norm(real);
  for (const w of written) {
    try {
      if (norm(realpathSync.native(resolve(sansBarreDevantLecteur(w)))) === cible) return true;
    } catch {
      /* écrit puis effacé : il ne compte plus */
    }
  }
  return false;
}

function head(abs: string, max: number): Buffer {
  const fd = openSync(abs, "r");
  try {
    const buf = Buffer.alloc(max);
    return buf.subarray(0, readSync(fd, buf, 0, max, 0));
  } finally {
    closeSync(fd);
  }
}

/** Le genre d'un fichier : par son nom d'abord ; sinon c'est du texte tant qu'on n'y trouve pas d'octet nul. */
export function kindOf(abs: string): FileKind {
  const ext = extname(abs).toLowerCase();
  if (ext === ".html" || ext === ".htm") return "html";
  if (ext === ".md" || ext === ".markdown") return "markdown";
  if (IMAGES.has(ext)) return "image";
  if (ext === ".pdf") return "pdf";
  return head(abs, 8192).includes(0) ? "binary" : "text";
}

/** La fiche d'un fichier, pour l'écran. `raw` est l'adresse d'où il se charge tel quel. */
export function describe(cwd: string, path: string, rawBase: string, written: readonly string[] = []): FileView {
  const { abs, rel, size } = locate(cwd, path, written);
  const kind = kindOf(abs);
  // Dit ici : servi à son cadre, le refus n'y serait qu'une page blanche.
  if (size > MAX_RAW && (kind === "html" || kind === "image")) throw new Error(`ce fichier est trop gros pour un aperçu (plus de ${MAX_RAW / 1024 / 1024} Mo) : ouvre-le sur le poste`);
  const name = rel.split("/").pop()!;
  const view: FileView = { path: rel, name, size, kind, raw: rawBase + rel.split("/").map(encodeURIComponent).join("/") };
  if (kind === "html" || kind === "markdown" || kind === "text") {
    const buf = head(abs, MAX_TEXT + 1);
    view.text = buf.subarray(0, MAX_TEXT).toString("utf8");
    if (buf.length > MAX_TEXT) view.truncated = true;
  }
  return view;
}

// ── les adresses à jeton ────────────────────────────────────────────────

const TTL = 2 * 60 * 60 * 1000;

/**
 * Les jetons d'aperçu : un par session, gardé en mémoire seulement, prolongé à
 * chaque usage, oublié au bout de deux heures sans usage et à l'arrêt du service.
 */
export class Previews {
  private bySession = new Map<string, string>();
  private byToken = new Map<string, { sessionId: string; cwd: string; seen: number }>();
  private ouverts = new Map<string, Set<string>>();
  private now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private sweep(): void {
    const t = this.now();
    for (const [token, g] of this.byToken) {
      if (t - g.seen <= TTL) continue;
      this.byToken.delete(token);
      if (this.bySession.get(g.sessionId) === token) this.bySession.delete(g.sessionId);
    }
  }

  /** L'adresse de base des fichiers d'une session : « /preview/<jeton>/ ». */
  grant(sessionId: string, cwd: string): string {
    this.sweep();
    let token = this.bySession.get(sessionId);
    if (!token) {
      token = randomBytes(24).toString("base64url");
      this.bySession.set(sessionId, token);
    }
    this.byToken.set(token, { sessionId, cwd, seen: this.now() });
    return `/preview/${token}/`;
  }

  /** L'écran ouvre ce fichier. Rangé dans un dossier caché, il ne s'affichait pas : un cadre blanc, sans un mot (31/12). */
  ouvre(sessionId: string, rel: string): void {
    if (!hidden(rel)) return;
    const l = this.ouverts.get(sessionId) ?? new Set();
    this.ouverts.set(sessionId, l.add(rel));
  }

  /**
   * Un cadre peut-il recevoir ce fichier (`rel` : son vrai nom) ? Un fichier caché, seulement si l'écran l'a ouvert, ou
   * s'il compose une page que l'écran a ouverte : à côté ou au-dessous d'elle, sans autre dossier caché.
   */
  sert(sessionId: string, rel: string): boolean {
    if (!hidden(rel)) return true;
    for (const page of this.ouverts.get(sessionId) ?? []) {
      if (rel === page) return true;
      const dossier = page.slice(0, page.lastIndexOf("/") + 1);
      if (dossier && /\.html?$/i.test(page) && rel.startsWith(dossier) && !hidden(rel.slice(dossier.length)) && PIECES.test(mimeOf(rel))) return true;
    }
    return false;
  }

  /** La session et le dossier qu'un jeton ouvre, ou `null` s'il est inconnu ou périmé. */
  resolve(token: string): { sessionId: string; cwd: string } | null {
    this.sweep();
    const g = this.byToken.get(token);
    if (!g) return null;
    g.seen = this.now();
    return { sessionId: g.sessionId, cwd: g.cwd };
  }

  /** La session est supprimée : son adresse ne vaut plus rien. */
  revoke(sessionId: string): void {
    this.ouverts.delete(sessionId);
    const token = this.bySession.get(sessionId);
    if (!token) return;
    this.bySession.delete(sessionId);
    this.byToken.delete(token);
  }
}

const CDN = "https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com";

/**
 * Ce qu'une page servie par une adresse à jeton a le droit de faire. Elle est
 * toujours isolée (« sandbox ») : même ouverte dans son propre onglet, elle n'a
 * ni le témoin de connexion ni l'origine du cockpit, donc aucune prise sur lui.
 * Elle ne parle qu'à ses propres fichiers et à quelques dépôts publics de
 * bibliothèques : elle ne peut rien envoyer ailleurs.
 */
export function previewPolicy(origin: string): string {
  return [
    "sandbox allow-scripts allow-forms allow-modals",
    "default-src 'none'",
    `script-src ${origin} 'unsafe-inline' 'unsafe-eval' blob: ${CDN} https://cdn.tailwindcss.com https://code.jquery.com`,
    `style-src ${origin} 'unsafe-inline' ${CDN} https://fonts.googleapis.com`,
    `img-src ${origin} data: blob:`,
    `font-src ${origin} data: ${CDN} https://fonts.gstatic.com`,
    `media-src ${origin} data: blob:`,
    `connect-src ${origin}`,
    "worker-src blob:",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
}

/**
 * Ce que l'écran lui-même a le droit de charger : ce que ce poste sert, rien d'autre. Une image distante dans la
 * réponse d'un agent partirait sinon toute seule, avec ce que son adresse porte ; et une page en aperçu pourrait se
 * diriger ailleurs avec les fichiers du dossier (audit d'Archi, 28/12, H2 et H3). `hote` : l'hôte déjà vérifié de la
 * requête, écrit pour le fil en direct, que « self » ne couvre pas dans tous les navigateurs.
 */
export function ecranPolicy(hote: string): string {
  return [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    `connect-src 'self' ws://${hote} wss://${hote}`,
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "object-src 'none'",
    "base-uri 'none'",
  ].join("; ");
}

/**
 * Un aperçu ouvert dans sa propre fenêtre : la page reste dans un cadre de HUD, qui ne peut mener qu'à ce poste. Seule
 * dans la fenêtre, elle pourrait se diriger ailleurs avec ce qu'elle a lu. `null` : pas une adresse d'aperçu.
 */
export function fenetreApercu(chemin: string): { html: string; policy: string } | null {
  if (!/^(preview\/[\w-]+|host-preview\/[^/?#\s]+\/[\w-]+)\/[^?#\s\\]+$/.test(chemin) || /(^|\/)\.{1,2}(\/|$)/.test(chemin)) return null;
  const propre = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  let nom = chemin.slice(chemin.lastIndexOf("/") + 1);
  try {
    nom = decodeURIComponent(nom);
  } catch {
    /* un nom mal écrit se montre tel quel */
  }
  return {
    html: `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${propre(nom)}</title><style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;width:100%;height:100%;border:0}</style><iframe title="${propre(nom)}" src="/${propre(chemin)}" sandbox="allow-scripts allow-forms allow-modals" referrerpolicy="no-referrer"></iframe></html>`,
    policy: "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  };
}

/**
 * Le fichier ou dossier que l'écran demande d'ouvrir sur le poste (VS Code, Explorateur) : un fichier que `locate`
 * admet, sinon un dossier ou fichier sous celui de la session ou sous `extraRoots` (le cerveau d'Antigravity), jamais un nom
 * de secret, jamais un voisin au nom proche (« proj-autre » n'est pas sous « proj ») ; `null` sinon.
 * Audit du CTO, 22/12 : le repli acceptait tout chemin commençant comme le dossier, et rouvrait un `.env` refusé.
 */
export function cibleOuvrable(cwd: string, raw: string, written: readonly string[] = [], extraRoots: readonly string[] = []): string | null {
  try {
    return locate(cwd, raw, written).abs;
  } catch {
    /* pas un fichier admis : peut-être un dossier */
  }
  const p = sansBarreDevantLecteur(raw.trim().replace(/^file:\/{2,3}/i, ""));
  if (!p || p.includes("\0")) return null;
  let real: string;
  try {
    real = realpathSync.native(resolve(cwd, p));
  } catch {
    return null;
  }
  for (const r of [cwd, ...extraRoots]) {
    let root: string;
    try {
      root = realpathSync.native(r);
    } catch {
      continue;
    }
    if (real !== root && !inside(real, root)) continue;
    const rel = real.slice(root.replace(/[\/]+$/, "").length).split(sep).filter(Boolean).join("/");
    return secret(rel) ? null : real;
  }
  return null;
}
