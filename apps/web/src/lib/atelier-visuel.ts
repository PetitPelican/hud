// Les calculs des dessins de l'Atelier : arcs du cadran, teinte d'un agent, poids de ses outils, chiffres des
// modèles. Sans React, testés tels quels.
import type { HarnaisParcours } from "../../../../packages/protocol/src/index.ts";

/** Le tracé du segment `k` de `n`, dans un carré de 100 : départ en haut, sens horaire, un écart entre deux. */
export function arc(k: number, n: number, rayon: number, trou = 11): string {
  const g = n > 1 ? trou / rayon : 0;
  const pas = (2 * Math.PI) / n;
  const a = k * pas - Math.PI / 2 + g / 2;
  const b = (k + 1) * pas - Math.PI / 2 - g / 2;
  const p = (t: number) => `${(50 + rayon * Math.cos(t)).toFixed(2)} ${(50 + rayon * Math.sin(t)).toFixed(2)}`;
  return `M${p(a)}A${rayon} ${rayon} 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b)}`;
}

/** Les étapes à dessiner : `null` sans parcours. Au-delà de douze, les segments ne se distinguent plus : en proportion. */
export function etapesVues(p: HarnaisParcours | null | undefined): { faites: number; total: number } | null {
  if (!p || p.total <= 0) return null;
  const faites = Math.max(0, Math.min(p.done, p.total));
  if (p.total <= 12) return { faites, total: p.total };
  return { faites: Math.floor((faites / p.total) * 12), total: 12 };
}

/** Une teinte par nom, toujours la même. */
export function teinte(nom: string): number {
  let h = 0;
  for (const c of nom) h = (h * 31 + c.codePointAt(0)!) % 360;
  return h;
}

/** Le poids des outils actifs sur le total : Léger sous 25 %, Moyen sous 60 %, sinon Lourd (seuils de Designer). */
export function poidsOutils(types: readonly { id: string; estimatedTokens: number }[], actifs: readonly string[]): { part: number; mot: "Léger" | "Moyen" | "Lourd" } | null {
  const total = types.reduce((s, t) => s + t.estimatedTokens, 0);
  if (!total) return null;
  const part = types.filter((t) => actifs.includes(t.id)).reduce((s, t) => s + t.estimatedTokens, 0) / total;
  return { part, mot: part < 0.25 ? "Léger" : part < 0.6 ? "Moyen" : "Lourd" };
}
