// « Changer de profil » : ce que l'écran dit d'un aperçu, d'un refus et d'un état.
import type { HarnaisToolType } from "../../../../packages/protocol/src/index.ts";
import type { SortieProfil } from "../../../../packages/protocol/src/profil.ts";

const REFUS: Record<string, string> = {
  profil_inconnu: "Cette fiche n'existe pas.",
  dossier_invalide: "Ce dossier n'est pas celui d'un agent : il lui manque ses consignes.",
  agent_au_travail: "Il travaille, ou vient de travailler : attends deux minutes après la fin de son tour.",
  apercu_perime: "L'agent ou la fiche a changé depuis l'aperçu.",
  memoire_expert: "Un de ces deux profils range sa mémoire en « expert », l'autre non : il faut d'abord convertir sa mémoire.",
  reglages_illisibles: "Ses réglages ne se lisent pas : rien n'est touché.",
  modifie_depuis: "Quelque chose a été modifié à la main depuis : continuer l'écraserait.",
  rien_a_annuler: "Il n'y a aucun changement de profil à annuler.",
  echec_pose: "La pose a échoué.",
};

/** La phrase d'un refus. `message` : ce qu'en dit celui qui a refusé ; `detail` : le technique, en infobulle. */
export function phraseRefus(code: string | null, message: string | null, detail: string | null = null): { phrase: string; detail: string | null } {
  const phrase = code ? REFUS[code] : undefined;
  if (!phrase) return { phrase: message ?? "Le changement a été refusé, sans raison donnée.", detail };
  // HUD dit lui-même pourquoi il juge l'agent au travail ; les autres précisions nomment des fichiers.
  if (code === "agent_au_travail" && message && /^(Il|Son|Une|HUD)\b/.test(message)) return { phrase: message, detail: null };
  return { phrase, detail: message };
}

const COPIE: Record<string, string> = {
  perimee: "Sa fiche a changé depuis : la copie se met à jour à son prochain démarrage.",
  modifiee: "La copie de sa fiche a été corrigée à la main : elle ne suit plus la fiche.",
  sans_source: "La fiche d'origine a disparu : il garde sa copie.",
};
export const phraseCopie = (copie: SortieProfil["copie"]): string | null => (copie ? (COPIE[copie] ?? null) : null);

/** Le nom des fiches d'un état : « po+bi » en donne deux. */
export function nomProfil(profil: string | null, fiches: { id: string; nom: string }[]): string {
  if (!profil) return "Sans fiche";
  return profil.split("+").map((id) => fiches.find((f) => f.id === id)?.nom ?? id).join(" et ");
}

export type Groupe = { titre: string; lignes: { nom: string; valeurs: string[] }[] };

/** Les outils sous leur nom de la grille, une fois chacun ; un outil qu'elle ne montre pas garde le sien. */
export const nomsOutils = (outils: string[], types: Pick<HarnaisToolType, "label" | "tools">[]): string[] => [...new Set(outils.map((o) => types.find((t) => t.tools.includes(o))?.label ?? o))];

/** Où relire, dit sans nom de fichier quand ce sont ses consignes. */
export const ouRelire = (fichier: string, ligne: number): string => `${/^(CLAUDE|AGENTS|GEMINI)(\.local)?\.md$/i.test(fichier) ? "Ses consignes" : fichier}, ligne ${ligne}`;

/** Gagné, perdu, gardé : ce que le geste change, sans les rubriques vides. */
export function groupesApercu(r: SortieProfil, types: Pick<HarnaisToolType, "label" | "tools">[]): Groupe[] {
  const groupe = (titre: string, lignes: [string, string[]][]): Groupe => ({ titre, lignes: lignes.filter(([, v]) => v.length).map(([nom, valeurs]) => ({ nom, valeurs })) });
  return [
    groupe("Gagné", [["Savoir-faire", r.savoirs.ajoutes], ["Outils", nomsOutils(r.outils.ouverts, types)], ["Sous-agents", r.sous_agents.ajoutes], ["Variables", r.variables.ajoutees]]),
    groupe("Perdu", [["Savoir-faire", r.savoirs.retires], ["Outils", nomsOutils(r.outils.refuses, types)], ["Sous-agents", r.sous_agents.retires], ["Variables", r.variables.retirees]]),
    groupe("Gardé", [["Savoir-faire", r.savoirs.gardes], ["Outils utilisés récemment", nomsOutils(r.outils.gardes_recents, types)]]),
    groupe("Introuvable, ne sera pas posé", [["Savoir-faire", r.savoirs.absents]]),
  ].filter((g) => g.lignes.length);
}

/** Ses réglages de départ d'après la fiche ; une valeur que la fiche ne dit pas ne s'affiche pas. */
export function reglagesFiche(f: SortieProfil["fiche"]): string[] {
  if (!f) return [];
  return [f.modele && `Modèle ${f.modele}`, f.effort && `Effort ${f.effort}`, f.fenetre && `Contexte résumé vers ${Math.round(f.fenetre / 1000)}\u00a0k`].filter((x): x is string => Boolean(x));
}
