// L'avis avant un modèle plus cher sur une longue conversation : continuer, ou garder le modèle.
import { useAvisModele } from "../lib/avis-modele.ts";
import { Sheet } from "./Sheets.tsx";

export function AvisModele() {
  const avis = useAvisModele((s) => s.avis);
  if (!avis) return null;
  const fermer = () => useAvisModele.setState({ avis: null });
  return (
    <Sheet title="Modèle plus cher" onClose={fermer}>
      <p data-avis-modele className="text-sm leading-relaxed">
        Cette conversation fait {avis.jetons.toLocaleString("fr-FR")} jetons : chaque étape les relit, et {avis.apres} coûte plus cher.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" autoFocus onClick={fermer} className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm hover:bg-hover max-md:min-h-11">
          Garder {avis.avant}
        </button>
        <button type="button" onClick={() => (avis.continuer(), fermer())} className="rounded-full bg-ink px-3.5 py-1.5 text-sm font-medium text-bg hover:opacity-90 max-md:min-h-11">
          Continuer avec {avis.apres}
        </button>
      </div>
    </Sheet>
  );
}
