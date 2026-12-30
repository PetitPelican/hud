// La sorte d'outils montrée par la page « Outils » : un raccourci d'ailleurs (le menu « + ») mène droit à la sienne.
import { create } from "zustand";

export type Sorte = "competences" | "services" | "extensions";

export const useSorteOutils = create<{ sorte: Sorte; montrer: (sorte: Sorte) => void }>((set) => ({ sorte: "competences", montrer: (sorte) => set({ sorte }) }));
