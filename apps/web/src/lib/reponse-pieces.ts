// Ce qu'une réponse en cours garde en mémoire de la page : ses cases et son texte (rangés aussi dans le navigateur),
// ses images (trop lourdes pour lui) et le motif d'un envoi refusé. Tout ne s'oublie que quand le service dit la
// question résolue : un envoi raté ne perd rien. Sans dépendance à l'état de l'écran, qui s'en sert aussi.
import { create } from "zustand";
import { oublierReponse } from "./brouillons.ts";
import type { Draft as Image } from "./images.ts";
import type { Draft } from "./questions.ts";

export const useBrouillons = create<Record<string, Draft[]>>(() => ({}));
/** Les images de chaque réponse en cours : une liste par question. */
export const useImages = create<Record<string, Image[][]>>(() => ({}));
export const useMotifs = create<Record<string, string>>(() => ({}));

export function motiver(requestId: string, motif: string | null): void {
  useMotifs.setState((s) => {
    const { [requestId]: _, ...reste } = s;
    return motif === null ? reste : { ...reste, [requestId]: motif };
  }, true);
}

/** La question est résolue : ce qu'on avait commencé n'a plus d'objet. */
export function oublier(requestId: string): void {
  oublierReponse(requestId);
  motiver(requestId, null);
  for (const i of useImages.getState()[requestId]?.flat() ?? []) URL.revokeObjectURL(i.url);
  useImages.setState((s) => {
    const { [requestId]: _, ...reste } = s;
    return reste;
  }, true);
  useBrouillons.setState((s) => {
    const { [requestId]: _, ...reste } = s;
    return reste;
  }, true);
}
