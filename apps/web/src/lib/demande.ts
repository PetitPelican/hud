// La demande d'autorisation, dite clairement : ce que l'agent veut faire, ce qui va se passer, et ce que « toujours »
// couvre vraiment (forme de Designer, 29/12/2026).
import type { PermissionOption } from "../../../../packages/protocol/src/index.ts";
import { baseName, toolLabel, type Permission } from "./timeline.ts";

export type Sorte = "commande" | "fichier" | "web" | "garde" | "autre";

/**
 * Une commande par ligne, pour l'œil seulement : coupe après `;`, `&&` et `||`, hors des guillemets et des parenthèses.
 * Déjà sur plusieurs lignes, ou un guillemet jamais refermé : rendue telle quelle.
 */
export function lignesCommande(c: string): string[] {
  if (c.includes("\n")) return c.split("\n");
  const out: string[] = [];
  let guillemet = "";
  let dedans = 0;
  let debut = 0;
  for (let i = 0; i < c.length; i++) {
    const x = c[i]!;
    if (x === "\\" && guillemet !== "'") {
      i++;
      continue;
    }
    if (guillemet) {
      if (x === guillemet) guillemet = "";
      continue;
    }
    if (x === '"' || x === "'" || x === "`") {
      guillemet = x;
      continue;
    }
    if (x === "(" || x === "{") dedans++;
    else if (x === ")" || x === "}") dedans--;
    const pas = dedans ? 0 : x === ";" ? 1 : c.startsWith("&&", i) || c.startsWith("||", i) ? 2 : 0;
    if (!pas) continue;
    out.push(c.slice(debut, i + pas).trim());
    debut = i + pas;
    i = debut - 1;
  }
  if (c.slice(debut).trim()) out.push(c.slice(debut).trim());
  return guillemet ? [c] : out;
}

/** Le programme lancé, en tête de ligne (« npm run build », « git push »), et le reste. */
export function programme(ligne: string): [string, string] {
  const tete = /^(?:npm run |(?:git|npm|pnpm|cargo|docker) )?[^\s;]+/.exec(ligne)?.[0] ?? "";
  return [tete, ligne.slice(tete.length)];
}

export function sorteDe(p: Permission): Sorte {
  if (p.guard) return "garde";
  if (p.kind === "execute") return "commande";
  if (p.kind === "edit") return "fichier";
  return p.kind === "fetch" ? "web" : "autre";
}

const hote = (url: string | undefined): string | null => {
  try {
    return new URL(url ?? "").hostname || null;
  } catch {
    return null;
  }
};

/** « mcp__suivi__creer_tache » : l'outil, et le service qui le porte. */
export function outilMcp(nom: string): { outil: string; service: string } | null {
  const m = /^mcp__(.+?)__(.+)$/.exec(nom);
  return m ? { service: m[1]!, outil: m[2]! } : null;
}

/** Le titre : ce que l'agent dit vouloir faire, sinon le geste. Il aide à comprendre, il ne prouve rien. */
export function titreDemande(p: Permission): string {
  if (p.description) return p.description;
  if (p.kind === "execute") return "Lancer une commande";
  const chemin = p.diffs?.[0]?.path ?? p.detail;
  if (p.kind === "edit" && chemin && !/\n/.test(chemin)) return `Modifier ${baseName(chemin)}`;
  const h = p.kind === "fetch" ? hote(p.detail) : null;
  if (h) return `Lire une page sur ${h}`;
  const mcp = outilMcp(p.title);
  if (mcp) return `Utiliser ${mcp.outil}`;
  return toolLabel(p.kind, p.title, p.detail && /[\\/]/.test(p.detail) && !/\s/.test(p.detail) ? [p.detail] : []);
}

/** Une carte à la fois : ce qui attend derrière elle. */
export function annonceSuivantes(n: number): string | null {
  return n > 0 ? `puis ${n} ${n === 1 ? "autre" : "autres"}` : null;
}

/** Qui demande. `nom` : le nom de l'agent dans la liste. */
export function quiDemande(p: Permission, nom: string): string {
  if (p.guard) return "Une garde de l'atelier demande ton accord";
  const lui = p.subagent ? `Le sous-agent « ${p.subagent} »` : nom;
  return p.description && p.kind === "execute" ? `${lui} veut lancer cette commande` : `${lui} attend ton accord`;
}

/** Le genre de gestes qu'une demande représente, au pluriel. */
const GENRES: Partial<Record<NonNullable<Permission["kind"]>, string>> = { execute: "les commandes", edit: "les modifications", fetch: "les pages web", read: "les lectures" };

/**
 * Ce que « toujours » couvre vraiment, lu dans le nom que l'agent donne à son choix (relevé dans le connecteur de Claude
 * 0.120.1 le 29/12/2026). La portée n'est dite que si elle est connue : une commande, un site ou un outil reste autorisé
 * dans le projet après la session (mesuré : la règle s'écrit dans ses réglages). Un nom inconnu rend `null` : l'écran montre alors les mots de l'agent.
 */
export function porteeToujours(o: PermissionOption, kind: Permission["kind"]): string | null {
  if (o.optionId === "cockpit:always") {
    const outil = /l'outil (.+) dans cette session$/.exec(o.name)?.[1];
    const genre = kind && GENRES[kind];
    return genre ? `${genre} dans cette session` : outil ? `${outil} dans cette session` : "ce genre d'action dans cette session";
  }
  const n = o.name.replace(/^Yes,? (?:and )?/i, "");
  const lire = (r: RegExp, dire: (...x: string[]) => string): string | null => {
    const m = r.exec(n);
    return m ? dire(...m.slice(1)) : null;
  };
  return (
    lire(/^during this session$/, () => "les lectures dans cette session") ??
    lire(/^allow all edits during this session$/, () => "les modifications dans cette session") ??
    lire(/^allow all edits in (.+) during this session$/, (d) => `les modifications dans ${d} pour cette session`) ??
    lire(/^allow reading from (.+) during this session$/, (d) => `la lecture de ${d} dans cette session`) ??
    lire(/^allow Claude to edit its own settings for this session$/, () => "la modification de ses réglages dans cette session") ??
    lire(/^allow reading from (.+) from this project$/, (d) => `la lecture de ${d} dans ce projet`) ??
    lire(/^always allow access to (.+) from this project$/, (d) => `l'accès à ${d} dans ce projet`) ??
    lire(/^allow (?:access to )?(.+?)(?: access)? and (.+) commands$/, (d, c) => `les commandes ${c} et l'accès à ${d} dans ce projet`) ??
    lire(/^don't ask again for (.+) commands$/, (c) => (kind === "execute" ? `les commandes ${c} dans ce projet` : `${outilMcp(c)?.outil ?? c} dans ce projet`)) ??
    lire(/^don't ask again for (.+)$/, (c) => `${c} dans ce projet`)
  );
}

/** Les choix d'une demande, rangés comme la carte les montre : oui, non, et le reste en texte discret. */
export function rangerChoix(p: Permission): { oui?: PermissionOption; non?: PermissionOption; autres: { o: PermissionOption; debut: string; portee: string | null }[] } {
  const oui = p.options.find((o) => o.kind === "allow_once") ?? p.options.find((o) => o.kind === "allow_always");
  const non = p.options.find((o) => o.kind === "reject_once") ?? p.options.find((o) => o.kind === "reject_always");
  const ecran = p.requestId.startsWith("tty_");
  const autres = p.options
    .filter((o) => o !== oui && o !== non)
    .map((o) => {
      const portee = o.kind === "allow_always" && !ecran ? porteeToujours(o, p.kind) : null;
      return { o, debut: portee ? "Toujours autoriser" : o.kind === "reject_always" && !ecran ? "Toujours refuser" : o.name, portee };
    });
  return { ...(oui ? { oui } : {}), ...(non ? { non } : {}), autres };
}

export type LigneDiff = { sign: " " | "-" | "+"; text: string };
/** Un avant/après ligne à ligne : ce qui est retiré puis ajouté, avec `ctx` lignes communes autour. */
export function lignesDiff(oldText: string | null, newText: string, ctx: number): LigneDiff[] {
  const a = oldText ? oldText.split("\n") : [];
  const b = newText ? newText.split("\n") : [];
  let tete = 0;
  while (tete < a.length && tete < b.length && a[tete] === b[tete]) tete++;
  let queue = 0;
  while (queue < a.length - tete && queue < b.length - tete && a[a.length - 1 - queue] === b[b.length - 1 - queue]) queue++;
  const de = (sign: LigneDiff["sign"], l: string[]) => l.map((text) => ({ sign, text }));
  return [
    ...de(" ", a.slice(Math.max(0, tete - ctx), tete)),
    ...de("-", a.slice(tete, a.length - queue)),
    ...de("+", b.slice(tete, b.length - queue)),
    ...de(" ", queue ? b.slice(b.length - queue, b.length - queue + ctx) : []),
  ];
}
