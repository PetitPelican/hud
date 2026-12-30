// L'aide et le premier lancement, ce qui se décide sans écran : quand l'aide ne peut pas répondre, ce qu'elle
// dit alors, et quand la page du premier lancement se montre.
import type { ProviderId, SessionSummary, Usage } from "../../../../packages/protocol/src/index.ts";
import { epuise, type EtatService } from "./comptes.ts";

export type Blocage = "compte" | "modele" | "epuise" | "absent" | null;

const NOMS: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" };

/** L'aide ne marche qu'avec Claude pour l'instant (table des modèles du service). Un état inconnu ne barre rien. */
export function blocageAide(services: { id: ProviderId; etat: EtatService }[], usageClaude: Usage | null | undefined, maintenant: number): Blocage {
  const claude = services.find((s) => s.id === "claude")?.etat ?? "absent";
  if (claude === "a-connecter" || claude === "absent") {
    if (services.some((s) => s.id !== "claude" && s.etat === "pret")) return "modele";
    return claude === "absent" ? "absent" : "compte";
  }
  return epuise(usageClaude, maintenant) ? "epuise" : null;
}

/** L'heure où le forfait revient, si le relevé la dit ; `null` sinon (rien ne s'invente). */
export function retourForfait(usage: Usage | null | undefined, maintenant: number): string | null {
  const pleines = (usage?.limits ?? []).filter((l) => l.used >= 100 && l.resetsAt !== null && l.resetsAt > maintenant).map((l) => l.resetsAt!);
  if (!pleines.length) return null;
  const d = new Date(Math.max(...pleines));
  const heure = `${d.getHours()} h ${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date(maintenant).toDateString() ? `à ${heure}` : `${d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric" })} à ${heure}`;
}

/** Le nom de cette fonction à l'écran, choisi par l'humain le 30/12. */
export const MOT_AIDE = "Guide";

export function phrasesBlocage(b: Exclude<Blocage, null>, autre: ProviderId | null, retour: string | null): { titre: string; texte: string; geste: string } {
  if (b === "compte") return { titre: "Connecte un compte pour poser tes questions", texte: "Avec Claude, le guide te répond avec tes mots. Ses pages, elles, se lisent sans compte.", geste: "Connecter un compte" };
  if (b === "absent") return { titre: "Claude n'est pas installé sur ce poste", texte: "Le guide a besoin de Claude pour répondre. Ses pages, elles, se lisent sans lui.", geste: "Voir mes comptes" };
  if (b === "epuise") return { titre: "Ton forfait Claude est épuisé", texte: `${retour ? `Il se recharge ${retour}. ` : ""}Le guide répondra de nouveau en même temps que tes agents. Ses pages restent ouvertes.`, geste: "Voir mes comptes" };
  return { titre: "Le guide répond avec Claude pour l'instant", texte: `Tes agents travaillent très bien avec ${autre ? NOMS[autre] : "ton service"}. Pour poser des questions ici, connecte aussi Claude. Sinon, tout est dans ses pages.`, geste: "Connecter Claude" };
}

/** Un agent existe dès qu'une session hors conversation existe, archivée ou non. Le CTO, présent d'office, n'en est pas un. */
export const aUnAgent = (sessions: Record<string, Pick<SessionSummary, "kind" | "cto">>): boolean => Object.values(sessions).some((s) => s.kind !== "chat" && !s.cto);

/** La page du premier lancement : tant qu'aucun agent n'existe et qu'elle n'a pas été passée. */
export const montrerPremierLancement = (o: { fait: boolean; poste: string | null; sessions: Record<string, Pick<SessionSummary, "kind" | "cto">> }): boolean => !o.fait && !o.poste && !aUnAgent(o.sessions);
