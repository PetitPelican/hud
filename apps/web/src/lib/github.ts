// La connexion GitHub de la sauvegarde, vue de l'écran. Elle se fait dans la fenêtre d'envoi, sur le poste de
// HUD ; l'écran ne sait que l'ouvrir, et dire où on en est. Aucun jeton ni code ne passe par ici. Logique pure.
import type { SauvegardeEtat } from "../../../../packages/protocol/src/index.ts";

/** Un accès d'envoi ne vit jamais plus d'une heure chez GitHub. */
const VIE_MS = 3_600_000;

export type CarteGit = { etat: "" | "non" | "cours" | "ok"; mot: string; detail: string; bouton: string | null };

/** Ce que dit la carte GitHub. `mot` est vide quand on ne peut pas savoir. */
export function carteGithub(e: SauvegardeEtat | null): CarteGit {
  if (!e) return { etat: "", mot: "", detail: "Lecture de l'état…", bouton: null };
  if (e.fenetre === "impossible") return { etat: "", mot: "", detail: "La connexion n'est pas encore possible depuis ce poste. Les agents que tu choisis dans Sauvegarde sont gardés en attendant.", bouton: null };
  if (e.fenetre === "ouverte") return { etat: "cours", mot: "En cours", detail: "Continue dans la petite fenêtre de HUD, ouverte sur le poste.", bouton: "Montrer la fenêtre" };
  if (!e.relie) return { etat: "non", mot: "Non relié", detail: "Garde une copie de tes agents et de leur mémoire dans un dépôt privé. À relier une seule fois, HUD te guide.", bouton: "Se connecter à GitHub" };
  if (!e.relie.depot) return { etat: "non", mot: "À finir", detail: "Il reste à choisir le dépôt privé où partira la sauvegarde.", bouton: "Choisir le dépôt" };
  return { etat: "ok", mot: "Relié", detail: "HUD n'écrit que dans ce dépôt, et seulement quand tu envoies. Sa clé reste sur ce poste, protégée par Windows.", bouton: null };
}

/**
 * L'accès ouvert par le dernier envoi est-il bien éteint ? GitHub ne l'a pas confirmé, ou la fenêtre a été coupée
 * avant la fin : l'humain doit le savoir, jusqu'à ce que GitHub l'éteigne de lui-même.
 */
export function alerteAcces(e: SauvegardeEtat | null, maintenant = Date.now()): string | null {
  const g = e?.geste;
  if (!g?.jeton || g.revoque === true || (g.revoque === null && e!.fenetre === "ouverte")) return null;
  if (maintenant - Date.parse(g.quand) > VIE_MS) return null;
  return `${g.revoque === false ? "GitHub n'a pas confirmé la fin de l'accès du dernier envoi" : "Le dernier envoi a été coupé, son accès à GitHub est peut-être encore ouvert"}. Il s'éteint seul dans l'heure.`;
}

/** Pour « À faire » : GitHub est-il relié, à relier, ou hors de portée de ce poste ? */
export const copieGithub = (e: SauvegardeEtat): "relie" | "a-relier" | "ailleurs" => (e.relie?.depot ? "relie" : e.fenetre === "impossible" ? "ailleurs" : "a-relier");
