// Le contexte d'une session, un seul calcul pour l'anneau, le panneau et la barre de droite : le volume dit
// en direct par l'agent, sur la fenêtre dans laquelle il résume vraiment. Sans React.
import { ContextBreakdown, type ContextCategory } from "../../../../packages/protocol/src/index.ts";

/** `limit` : la fenêtre du réglage de la machine, quand elle est plus petite que celle du modèle. */
export type Jauge = { used: number; size: number; limit?: number };

/** Le relevé tel que le service l'a rendu, vérifié avant d'arriver à l'écran : mal formé, il se dit ; les champs en cause vont à la console. */
export function lireReleve(brut: unknown): ContextBreakdown {
  const lu = ContextBreakdown.safeParse(brut);
  if (lu.success) return lu.data;
  const champs = [...new Set(lu.error.issues.map((i) => i.path.join(".") || "réponse"))].slice(0, 4).join(", ");
  console.warn("relevé du contexte mal formé :", champs);
  throw new Error("Une partie du relevé n'a pas pu être lue.");
}

/** La fenêtre qui compte : celle où l'agent résume, ou le plafond choisi dans HUD s'il est plus bas. */
export function fenetre(j: Jauge | null, plafond: number | null): number {
  if (!j) return 0;
  const t = Math.min(j.size, j.limit ?? j.size);
  return plafond !== null && plafond > 0 ? Math.min(t, plafond) : t;
}

/** La part utilisée, en pour cent entiers ; `null` : pas encore mesurée. */
export function partContexte(j: Jauge | null, plafond: number | null): number | null {
  const t = fenetre(j, plafond);
  return j && t > 0 ? Math.min(100, Math.max(0, Math.round((j.used / t) * 100))) : null;
}

export type VueContexte = {
  used: number;
  size: number;
  pct: number | null;
  categories: ContextCategory[];
  /** Où l'agent résumera : la fenêtre moins la marge qu'il se garde. `null` : inconnu. */
  resumeA: number | null;
  avantResume: number | null;
};

const pour = (n: number, t: number) => Math.round((n / t) * 1000) / 10;

/**
 * Le relevé détaillé, remis à l'heure. Il ne se relit pas pendant un tour, et seuls les messages grandissent entre deux
 * relevés : ils prennent la différence avec le volume en direct. Un volume plus petit que le reste (la conversation vient
 * d'être résumée) rend le détail faux : il se tait jusqu'au prochain relevé.
 */
export function vueContexte(data: ContextBreakdown | null, direct: Jauge | null, plafond: number | null): VueContexte {
  const releve: Jauge | null = data && data.size > 0 ? { used: data.used, size: data.size } : null;
  // Une jauge d'avant ne dit pas la fenêtre du réglage ; le relevé détaillé, lui, la porte.
  const j: Jauge | null = direct ? (data?.detailed && releve ? { ...direct, limit: Math.min(direct.limit ?? direct.size, releve.size) } : direct) : releve;
  const size = fenetre(j, plafond);
  if (!j || size <= 0) return { used: 0, size: 0, pct: null, categories: [], resumeA: null, avantResume: null };
  const { used } = j;
  const pct = partContexte(j, plafond);
  if (!data?.detailed) return { used, size, pct, categories: [], resumeA: null, avantResume: Math.max(0, size - used) };
  const marge = data.categories.find((c) => c.role === "buffer")?.tokens ?? 0;
  const resumeA = plafond !== null && plafond > 0 ? Math.min(data.size - marge, plafond) : data.size - marge;
  const avantResume = Math.max(0, resumeA - used);
  const fixe = data.categories.filter((c) => c.role === "used" && c.id !== "messages").reduce((n, c) => n + c.tokens, 0);
  const messages = used - fixe;
  const categories =
    messages < 0
      ? []
      : data.categories.map((c) => {
          const tokens = c.id === "messages" ? messages : c.role === "free" ? avantResume : c.tokens;
          return { ...c, tokens, percent: c.role === "deferred" ? null : pour(tokens, size) };
        });
  return { used, size, pct, categories, resumeA, avantResume };
}

/**
 * La couleur du contexte : du jaune de HUD au rouge, en passant par l'orange, sans marche. Jaune jusqu'à 35 %,
 * orange à 65 %, rouge à 90 % : là où l'agent va résumer.
 */
export function couleurContexte(pct: number): string {
  const [a, b, de, vers] = pct < 65 ? (["--ctx-jaune", "--ctx-orange", 35, 65] as const) : (["--ctx-orange", "--ctx-rouge", 65, 90] as const);
  const part = Math.round(Math.min(1, Math.max(0, (pct - de) / (vers - de))) * 100);
  return `color-mix(in oklab, var(${b}) ${part}%, var(${a}))`;
}
