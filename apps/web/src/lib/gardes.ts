// Ce que l'écran peut dire des gardes d'un agent qu'on crée : cela dépend du service, et HUD n'en compte aucune.
import type { ProviderId } from "../../../../packages/protocol/src/index.ts";

/** `entieres` : les gardes se posent avec le dossier ; sinon la feuille de création le dit dès son en-tête. */
export function gardesDe(service: ProviderId, paquet: boolean): { titre: string; phrase: string; entieres?: boolean } {
  if (service === "opencode") return { titre: "Sans garde du harnais", phrase: "Aucune garde du harnais n'est branchée sur OpenCode." };
  if (!paquet) return { titre: "Sans garde du harnais", phrase: "Le paquet harnais est introuvable sur ce poste : aucune garde ne sera posée." };
  if (service === "antigravity") return { titre: "Gardes par le pont Antigravity", phrase: "Les gardes du harnais ne valent sur Antigravity que si son pont est installé sur ce poste." };
  return { titre: "Gardes du harnais", entieres: true, phrase: "Les gardes du harnais se posent avec le dossier : secrets protégés, commits vérifiés." };
}
