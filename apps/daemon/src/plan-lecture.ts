// Le plan, du texte brut à l'écran. Aucune IA : des règles, toujours le même résultat. Une ligne non comprise ne
// disparaît jamais : elle est rendue telle quelle, pour que l'écran la signale.
import type { Plan, PlanEtat, PlanPoint, PlanVague } from "../../../packages/protocol/src/plan.ts";

const MARQUES: Record<string, PlanEtat> = { " ": "a-faire", ">": "en-cours", "!": "bloque", "~": "livre", x: "verifie", "-": "abandonne" };
const POINT = /^- \[([ >!~x-])\]\s+([\w.-]+)\s+\(([^)]+)\)\s+(\S.*)$/;
const CHAMP = /^\s+([^\s→:]+)\s*→\s*(.*)$/;

/** « qui : pourquoi » ; sans deux-points, tout est le pourquoi. */
function partage(v: string): { qui: string; pourquoi: string } {
  const i = v.indexOf(":");
  return i < 0 ? { qui: "", pourquoi: v.trim() } : { qui: v.slice(0, i).trim(), pourquoi: v.slice(i + 1).trim() };
}

export function lirePlan(texte: string): Plan {
  const plan: Plan = { titre: "", vagues: [], incomprises: [] };
  const numeros = new Set<string>();
  const attentes: [PlanPoint, string][] = [];
  let vague: PlanVague | null = null;
  let point: PlanPoint | null = null;
  for (const brute of texte.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const ligne = brute.trimEnd();
    if (!ligne) continue;
    const incomprise = () => (vague?.incomprises ?? plan.incomprises).push(ligne);
    if (ligne.startsWith("## ")) {
      vague = { titre: ligne.slice(3).trim(), points: [], incomprises: [] };
      plan.vagues.push(vague);
      point = null;
      continue;
    }
    if (!vague && !plan.titre && ligne.startsWith("# ")) {
      plan.titre = ligne.slice(2).replace(/^Plan\s*[—–:-]\s*/i, "").trim();
      continue;
    }
    const meta = !vague && /^>\s*(maj|responsable|depot|branche)\s*:\s*(.+)$/.exec(ligne);
    if (meta) {
      const [, cle, v] = meta;
      // Le dépôt sert à construire un lien : seulement la forme `nom/nom`, jamais une adresse libre.
      if (cle !== "depot" || /^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(v!.trim())) plan[cle as "maj" | "responsable" | "depot" | "branche"] = v!.trim();
      else incomprise();
      continue;
    }
    const p = vague && POINT.exec(ligne);
    if (vague && p && !numeros.has(p[2]!)) {
      point = { etat: MARQUES[p[1]!]!, numero: p[2]!, agents: p[3]!.split(",").map((a) => a.trim()).filter(Boolean), titre: p[4]!.trim(), demandes: [] };
      numeros.add(point.numero);
      vague.points.push(point);
      continue;
    }
    const c = point && CHAMP.exec(ligne);
    if (point && c) {
      const [, nom, v] = c;
      if (nom === "demande") point.demandes.push(...[...v!.matchAll(/\d+/g)].map((n) => Number(n[0])));
      else if (nom === "bloqué") point.bloque = partage(v!);
      else if (nom === "attend") attentes.push([point, v!]);
      else if (nom === "preuve" || nom === "note") point[nom] = v!.trim();
      continue;
    }
    point = null;
    incomprise();
  }
  // « attend → » vise l'humain, sauf s'il nomme un agent du plan : celui-là n'attend rien de lui.
  const agents = new Set(plan.vagues.flatMap((v) => v.points.flatMap((p) => p.agents.map((a) => a.toLowerCase()))));
  for (const [p, v] of attentes) {
    const { qui, pourquoi } = partage(v);
    if (!agents.has(qui.toLowerCase())) p.attend = pourquoi;
  }
  return plan;
}

/** Le fichier coupé à chaque titre `# ` : ce qui précède le premier, puis un morceau par plan, au caractère près. */
function morceler(texte: string): { tete: string; plans: string[] } {
  const debuts = [...texte.matchAll(/^\uFEFF?# /gm)].map((m) => m.index + (m[0].startsWith("\uFEFF") ? 1 : 0));
  if (!debuts.length) return { tete: "", plans: [texte] };
  return { tete: texte.slice(0, debuts[0]), plans: debuts.map((d, i) => texte.slice(d, debuts[i + 1])) };
}

/** Les plans du fichier, dans l'ordre à suivre. Ce qui précède le premier titre se lit avec lui. */
export function lirePlans(texte: string): Plan[] {
  const { tete, plans } = morceler(texte);
  return plans.map((p, i) => lirePlan(i ? p : tete + p));
}

/** Ce qu'un plan confie à un agent ; `null` s'il ne lui confie rien. */
export function partDe(plan: Plan, agent: string): Plan | null {
  const vagues = plan.vagues.map((v) => ({ ...v, incomprises: [], points: v.points.filter((p) => p.agents.some((a) => a.toLowerCase() === agent.toLowerCase())) })).filter((v) => v.points.length);
  return vagues.length ? { ...plan, incomprises: [], vagues } : null;
}

/** Retire un plan, sans toucher à un mot des autres ; `reste` vide de tout plan : c'était le seul. `null` si la place n'existe pas. */
export function retirerPlan(texte: string, place: number): { retire: string; reste: string | null } | null {
  const { tete, plans } = morceler(texte);
  if (!plans[place]) return null;
  const autres = plans.filter((_, i) => i !== place);
  if (!autres.length) return { retire: texte, reste: null };
  // Le dernier parti, le précédent devient la fin du fichier : il garde la fin qu'avait le fichier.
  const reste = tete + autres.join("");
  return { retire: plans[place], reste: place === plans.length - 1 ? reste.trimEnd() + /\s*$/.exec(texte)![0] : reste };
}

/** Fait passer un plan d'une place à une autre, sans toucher à un mot ; `null` si une place n'existe pas. */
export function deplacerPlan(texte: string, de: number, vers: number): string | null {
  const { tete, plans } = morceler(texte);
  if (!plans[de] || !plans[vers]) return null;
  if (de === vers) return texte;
  const eol = texte.includes("\r\n") ? "\r\n" : "\n";
  // Le dernier plan n'a souvent ni ligne vide ni fin de ligne : ailleurs, il lui en faut.
  const fin = /\s*$/.exec(texte)![0];
  const corps = plans.map((p) => p.trimEnd());
  corps.splice(vers, 0, ...corps.splice(de, 1));
  return tete + corps.join(eol + eol) + fin;
}
