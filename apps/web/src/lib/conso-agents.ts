// La page Consommation de l'Atelier : le classement de tous les agents, d'un poste ou de tous. Sans React.
import type { ConsoAgents, LigneConso, NatureConso, PeriodeConso } from "../../../../packages/protocol/src/index.ts";
import { ICI, urlPoste } from "./postes.ts";

export const PERIODES: readonly { id: PeriodeConso; mot: string }[] = [
  { id: "5h", mot: "5 h" },
  { id: "jour", mot: "Aujourd'hui" },
  { id: "semaine", mot: "7 jours" },
];

/** `vieux` : lu avant que le poste cesse de répondre. */
export type Rang = LigneConso & { poste: string; neufs: number; relus: number; vieux: number | null };
/** `echec` : ce poste n'a pas répondu ; « ancien » : son HUD ne connaît pas encore cette page. */
export type Releve = { lu: ConsoAgents | null; echec: "ancien" | "muet" | null };

/** Le dernier relevé de chaque poste et de chaque période, gardé tant que l'écran est ouvert. */
const derniers = new Map<string, ConsoAgents>();
export const dernier = (cle: string, periode: PeriodeConso): Releve => ({ lu: derniers.get(`${cle}|${periode}`) ?? null, echec: null });

export async function relever(cle: string, periode: PeriodeConso): Promise<Releve> {
  let echec: Releve["echec"] = "muet";
  try {
    const r = await fetch(urlPoste(cle, `/api/consommation/agents?periode=${periode}`), { credentials: "same-origin", signal: AbortSignal.timeout(60_000) });
    if (r.ok) {
      const lu = (await r.json()) as ConsoAgents;
      derniers.set(`${cle}|${periode}`, lu);
      return { lu, echec: null };
    }
    if (r.status === 404 && cle !== ICI) echec = "ancien";
  } catch {
    /* dit par `echec` */
  }
  return { ...dernier(cle, periode), echec };
}

/** Tous les postes dans une seule liste, le plus gros d'abord. */
export function classer(releves: Readonly<Record<string, Releve>>): Rang[] {
  return Object.entries(releves)
    .flatMap(([poste, r]) => (r.lu?.lignes ?? []).map((l): Rang => ({ ...l, poste, neufs: l.agent.neufs + l.sousAgents.neufs, relus: l.agent.relus + l.sousAgents.relus, vieux: r.echec ? r.lu!.calcule : null })))
    .sort((a, b) => b.neufs - a.neufs || a.titre.localeCompare(b.titre, "fr"));
}

/** À quoi vont les jetons neufs, en mots de tous les jours ; `note` : ce que le nom ne dit pas. */
export const NATURES: Record<NatureConso, { nom: string; note?: string }> = {
  recharge: { nom: "Conversation rechargée", note: "Renvoyée en entier après une pause, un résumé ou un changement de modèle" },
  messages: { nom: "Messages et réponses", note: "Tes messages, les consignes et ce qu'il te répond" },
  lire: { nom: "Lire et chercher" },
  ecrire: { nom: "Écrire des fichiers" },
  essais: { nom: "Essais et constructions" },
  git: { nom: "Git" },
  web: { nom: "Web" },
  branches: { nom: "Outils branchés" },
  sousAgents: { nom: "Confier à des sous-agents" },
  autres: { nom: "Autres commandes et outils" },
};

/** Les natures de ces lignes réunies, la plus grosse d'abord ; `null` : aucune ne les dit. `part` : en pour cent. */
export function detailler(lignes: readonly Rang[]): { nature: NatureConso; neufs: number; part: number }[] | null {
  const total = new Map<NatureConso, number>();
  // Une nature qu'un service plus récent connaîtrait et pas cet écran va avec les autres.
  for (const l of lignes) for (const [k, v] of Object.entries(l.natures ?? {}) as [NatureConso, number][]) total.set(k in NATURES ? k : "autres", (total.get(k in NATURES ? k : "autres") ?? 0) + v);
  const somme = [...total.values()].reduce((a, b) => a + b, 0);
  if (!somme) return null;
  return [...total].map(([nature, neufs]) => ({ nature, neufs, part: (neufs / somme) * 100 })).filter((x) => x.neufs > 0).sort((a, b) => b.neufs - a.neufs);
}

/** La part des sous-agents, en pour cent ; `null` : il n'en a pas lancé. */
export function partSousAgents(r: Rang): number | null {
  if (!r.sousAgents.neufs) return null;
  return Math.min(99, Math.max(1, Math.round((r.sousAgents.neufs / r.neufs) * 100)));
}

/** « A », « A et B », « A, B et 3 autres ». */
export function nommer(noms: string[]): string {
  if (noms.length <= 1) return noms.join("");
  if (noms.length <= 3) return `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}`;
  return `${noms.slice(0, 2).join(", ")} et ${noms.length - 2} autres`;
}
