// Ce que l'écran peut dire des gardes d'un agent qu'on crée : cela dépend du service, et HUD n'en compte aucune.
import type { HarnaisOpenCode, ProviderId } from "../../../../packages/protocol/src/index.ts";
import type { Ton } from "./atelier.ts";

/** `entieres` : les gardes se posent avec le dossier ; sinon la feuille de création le dit dès son en-tête. */
export function gardesDe(service: ProviderId, paquet: boolean, opencode: HarnaisOpenCode | "en_lecture" | null = null): { titre: string; phrase: string; entieres?: boolean } {
  if (service === "opencode") {
    if (opencode === "en_lecture") return { titre: "Gardes du harnais", phrase: "HUD lit encore l'état des gardes chez OpenCode." };
    if (opencode?.chargee) return { titre: "Gardes du harnais pour OpenCode", entieres: true, phrase: "Les gardes du harnais sont posées chez OpenCode et valent pour cet agent : secrets protégés, commits vérifiés." };
    if (opencode?.posee) return { titre: "Gardes posées, pas encore vues chargées", phrase: "Les gardes du harnais sont posées chez OpenCode, mais HUD n'a pas vu leur chargement : la page de l'agent le dira." };
    return { titre: "Sans garde du harnais", phrase: "Aucune garde du harnais n'est posée chez OpenCode. Elles se posent depuis la page de l'agent, une fois créé." };
  }
  if (!paquet) return { titre: "Sans garde du harnais", phrase: "Le paquet harnais est introuvable sur ce poste : aucune garde ne sera posée." };
  if (service === "antigravity") return { titre: "Gardes par le pont Antigravity", phrase: "Les gardes du harnais ne valent sur Antigravity que si son pont est installé sur ce poste." };
  return { titre: "Gardes du harnais", entieres: true, phrase: "Les gardes du harnais se posent avec le dossier : secrets protégés, commits vérifiés." };
}

export type LigneOpencode = { cle: string; titre: string; ton: Ton; phrase: string; technique?: string; geste: "poser" | "retirer" };

const quand = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `le ${d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })} à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
};

/** La ligne « Gardes » d'un agent OpenCode ; `null` : le service ne lit pas la configuration d'OpenCode. */
export function gardesOpencode(e: HarnaisOpenCode | undefined): LigneOpencode | null {
  if (!e) return null;
  const ligne = { cle: "gardes-opencode", titre: "Gardes" };
  if (!e.posee) return { ...ligne, ton: "accent", geste: "poser", phrase: "Pas posées chez OpenCode : le harnais n'y retient aucun geste. Les poser vaut pour tous les agents OpenCode de cet ordinateur." };
  const posees = `Posées (version ${e.posee}) pour tous les agents OpenCode de cet ordinateur.`;
  const t = e.temoin;
  const dernier = t ? `Dernier chargement : ${quand(t.quand)}, version ${t.version}, dans ${t.dossier.split(/[\\/]/).filter(Boolean).pop() ?? t.dossier}.` : "";
  const base = { ...ligne, geste: "retirer" as const, ...(t ? { technique: t.dossier } : {}) };
  if (e.chargee) return { ...base, ton: "fait", phrase: `${posees} ${dernier}` };
  if (e.temoinIllisible) return { ...base, ton: "accent", phrase: `${posees} Leur témoin de chargement ne se lit pas : rien ne prouve qu'elles retiennent un geste.` };
  if (t) return { ...base, ton: "accent", phrase: `${posees} ${dernier} Aucun chargement de cette version depuis la pose : ouvre une session OpenCode, puis reviens voir.` };
  return { ...base, ton: "accent", phrase: `${posees} HUD ne les a jamais vues chargées : tant qu'aucune session OpenCode ne les a chargées, rien ne prouve qu'elles retiennent un geste.` };
}
