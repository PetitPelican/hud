// Un geste d'agent dit pour être lu : ce qu'il a fait, sur quoi, et de quoi l'ouvrir (table de Designer, 28/12/2026).
// La source ne dit pas toujours l'intention : sans description de l'agent, une commande dit son outil, jamais plus.
import type { ToolKind } from "../../../../packages/protocol/src/index.ts";
import { baseName, type Tool } from "./timeline.ts";

export { compteDiff } from "../../../../packages/protocol/src/diff.ts";

export type Picto = "read" | "edit" | "execute" | "search" | "message" | "montre" | "other";
export type GesteLu = {
  ic: Picto;
  titre: string;
  detail?: string;
  /** Le détail est un lieu : le téléphone s'en passe. */
  lieu?: boolean;
  /** Le fichier qu'il ouvre. */
  ouvre?: string;
};
type Contexte = { cwd?: string; /** Le nom d'une session, pour un message envoyé à une autre. */ nom?: (id: string) => string | undefined };

const champ = (t: Tool, k: string): string | undefined => {
  const v = t.input && typeof t.input === "object" ? (t.input as Record<string, unknown>)[k] : undefined;
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};
/** La commande d'un geste : Claude et OpenCode l'appellent « command », Antigravity « CommandLine ». */
export function commandeDe(input: unknown): string | undefined {
  const i = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const c = typeof i.command === "string" && i.command.trim() ? i.command : i.CommandLine;
  return typeof c === "string" && c.trim() ? c.trim() : undefined;
}
const barres = (p: string): string => p.replace(/\\/g, "/").replace(/^\/(?=[A-Za-z]:)/, "");

/** Le dossier d'un fichier, dit depuis celui de la session ; ses deux derniers étages quand il est ailleurs. */
export function lieuDe(path: string, cwd?: string): string {
  const dossier = barres(path).split("/").slice(0, -1).filter(Boolean);
  const base = cwd ? barres(cwd).split("/").filter(Boolean) : [];
  const dedans = base.length > 0 && base.every((x, i) => x.toLowerCase() === dossier[i]?.toLowerCase());
  return (dedans ? dossier.slice(base.length) : dossier.slice(-2)).join("/");
}

/** La commande sans ce qui la prépare : le changement de dossier et les variables de tête. */
export function commandeUtile(c: string): string {
  return c
    .replace(/^\s*cd\s+("[^"]+"|'[^']+'|\S+)\s*(&&|;)\s*/, "")
    .replace(/^(\w+=\S+\s+)+/, "")
    .trim();
}
const PROGRAMMES: [RegExp, string | ((m: RegExpMatchArray) => string), Picto?][] = [
  [/^(python3?|py|uvx?|uv run)\b.*(<<|\s-c\s)/s, "Script Python"],
  [/^node\b.*(<<|\s-e\s)/s, "Script Node"],
  [/^(grep|rg)\b/, "Recherche dans les fichiers", "search"],
  [/^(ls|find|tree)\b/, "Liste de fichiers"],
  [/^(cat|head|tail|sed -n)\b/, "Lecture de fichiers"],
  [/^git (\w+)/, (m) => `Git ${m[1]}`],
];

/** Le nom d'un outil branché, sans son serveur ni ses tirets bas : « cockpit: list_sessions » se lit « List sessions ». */
function nomOutil(titre: string): string {
  const n = titre.replace(/^mcp__.+?__/, "").replace(/^[\w.-]+:\s*(?=\w+$)/, "").replace(/_/g, " ").trim() || titre;
  return n.charAt(0).toUpperCase() + n.slice(1);
}
const outil = (t: Tool, nom: string): boolean => new RegExp(`(^|[^a-z])${nom}$`).test(t.title);
const chemin = (t: Tool): string | undefined => t.diff?.path ?? t.paths[0];

export function lireGeste(t: Tool, o: Contexte = {}): GesteLu {
  const p = chemin(t);
  if ((t.kind === "read" || t.kind === "edit") && p) return { ic: t.kind, titre: baseName(p), detail: lieuDe(p, o.cwd) || undefined, lieu: true, ...(t.status === "completed" ? { ouvre: p } : {}) };
  if (outil(t, "send_message")) {
    const vers = champ(t, "to");
    const nom = vers ? o.nom?.(vers) : undefined;
    return { ic: "message", titre: nom ? `Message envoyé à ${nom}` : "Message envoyé", detail: champ(t, "message") };
  }
  if (outil(t, "show_artifact")) {
    const f = champ(t, "path");
    return { ic: "montre", titre: "Page montrée", detail: champ(t, "title") ?? (f ? baseName(f) : undefined), ...(f && t.status === "completed" ? { ouvre: f } : {}) };
  }
  if (outil(t, "start_session")) return { ic: "message", titre: "Session lancée", detail: champ(t, "title") };
  if (outil(t, "list_sessions")) return { ic: "other", titre: "Sessions consultées" };
  if (t.kind === "execute") {
    const dit = champ(t, "description");
    if (dit) return { ic: "execute", titre: dit };
    const c = commandeUtile(commandeDe(t.input) ?? t.title);
    for (const [re, l, ic] of PROGRAMMES) {
      const m = c.match(re);
      if (!m) continue;
      // Le motif cherché, seulement s'il est écrit entre guillemets : sinon rien.
      const motif = ic === "search" ? c.match(/["']([^"']{1,60})["']/)?.[1] : undefined;
      return { ic: ic ?? "execute", titre: typeof l === "string" ? l : l(m), ...(motif ? { detail: `« ${motif} »` } : {}) };
    }
    return { ic: "execute", titre: c.split("\n")[0] || "Commande" };
  }
  if (t.kind === "search") {
    const motif = champ(t, "pattern") ?? champ(t, "query");
    return { ic: "search", titre: champ(t, "query") ? "Recherche sur le web" : "Recherche dans les fichiers", ...(motif ? { detail: `« ${motif} »` } : {}) };
  }
  if (t.kind === "fetch") {
    const u = champ(t, "url");
    if (u) return { ic: "search", titre: "Page consultée", detail: u.replace(/^https?:\/\//, "") };
    const q = champ(t, "query");
    if (q) return { ic: "search", titre: "Recherche sur le web", detail: `« ${q} »` };
  }
  return { ic: "other", titre: nomOutil(t.title), ...(p ? { detail: baseName(p) } : {}) };
}

/** Le geste du moment, en une phrase : « Lit offres-agenda.html ». */
export function gesteEnClair(t: Tool, o: Contexte = {}): string {
  const g = lireGeste(t, o);
  if (t.kind === "read" && chemin(t)) return `Lit ${g.titre}`;
  if (t.kind === "edit" && chemin(t)) return `Écrit ${g.titre}`;
  return g.detail && !g.lieu && g.ic === "search" ? `${g.titre} : ${g.detail}` : g.titre;
}

const enCours = (t: Tool): boolean => t.status === "pending" || t.status === "in_progress";
const n = (k: number, un: string, des: string): string => `${k} ${k > 1 ? des : un}`;
const GROUPES: [string, string, string][] = [
  ["read", "fichier lu", "fichiers lus"],
  ["edit", "fichier modifié", "fichiers modifiés"],
  ["execute", "commande", "commandes"],
  ["search", "recherche", "recherches"],
  ["message", "message envoyé", "messages envoyés"],
  ["montre", "page montrée", "pages montrées"],
  ["other", "action", "actions"],
];
/** « 12 fichiers lus · 3 commandes », et les échecs à part. */
export function resumeGestes(l: Tool[]): { parts: string[]; echecs: number; enCours: boolean } {
  const c = new Map<string, number>();
  for (const t of l) {
    // Un grep lancé au terminal est une commande ; l'outil de recherche, une recherche.
    const k = t.kind === "execute" ? "execute" : lireGeste(t).ic;
    c.set(k, (c.get(k) ?? 0) + 1);
  }
  return { parts: GROUPES.filter(([k]) => c.has(k)).map(([k, un, des]) => n(c.get(k)!, un, des)), echecs: l.filter((t) => t.status === "failed").length, enCours: l.some(enCours) };
}

/** Plus de neuf gestes : les huit derniers, le reste derrière « Voir les 12 gestes précédents ». */
export const GESTES_MONTRES = 8;
export const gestesCaches = (total: number, tout: boolean): number => (!tout && total > GESTES_MONTRES + 1 ? total - GESTES_MONTRES : 0);

/** Ce qu'une ligne montre une fois dépliée ; rien : elle ne se déplie pas. */
export function sorteDetail(t: Tool, kind: ToolKind = t.kind): "commande" | "diff" | "texte" | "sortie" | null {
  if (outil(t, "send_message")) return "texte";
  if (kind === "execute") return "commande";
  if (t.diff || t.coupe?.diff) return "diff";
  if (kind === "read") return null;
  return t.output || t.coupe?.output ? "sortie" : null;
}
