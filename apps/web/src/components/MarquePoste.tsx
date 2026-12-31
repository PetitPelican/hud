// La marque d'un poste (icône d'ordinateur et nom), et le choix « Poste » d'une fenêtre de création sous « Tous ».
import { ICI } from "../lib/postes.ts";
import { useVueTous } from "../lib/postes-magasin.ts";
import { useStore } from "../lib/store.ts";
import { Select } from "./Select.tsx";

/** Un écran pour celui-ci, un portable pour un poste distant (forme de Designer, 30/12/2026). */
export function IconePoste({ distant, taille = 12, className = "" }: { distant: boolean; taille?: number; className?: string }) {
  return (
    <svg width={taille} height={taille} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" aria-hidden className={`shrink-0 ${className}`}>
      {distant ? (
        <>
          <rect x="3" y="3" width="10" height="7" rx="1.2" />
          <path d="M1.5 12.7h13" />
        </>
      ) : (
        <>
          <rect x="2" y="2.5" width="12" height="8.5" rx="1.2" />
          <path d="M8 11v2.5M5.5 13.5h5" />
        </>
      )}
    </svg>
  );
}

/** Deux écrans l'un sur l'autre : tous les postes. */
export function IconePostes({ taille = 12, className = "" }: { taille?: number; className?: string }) {
  return (
    <svg width={taille} height={taille} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" aria-hidden className={`shrink-0 ${className}`}>
      <rect x="1.8" y="2.5" width="9.6" height="7.4" rx="1.2" />
      <path d="M13 6h.2a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1H6.4a1 1 0 0 1-1-1v-.2" />
    </svg>
  );
}

export function Marque({ nom, distant = true, className = "" }: { nom: string; distant?: boolean; className?: string }) {
  return (
    <span title={`Sur ${nom}`} className={`inline-flex min-w-0 items-center gap-1 text-xs text-muted ${className}`}>
      <IconePoste distant={distant} />
      <span className="truncate">{nom}</span>
    </span>
  );
}

/** Sous « Tous », à côté du nom de la conversation : sur quel poste distant elle vit. */
export function MarquePosteOuvert() {
  const tous = useVueTous();
  const nom = useStore((s) => s.remoteHosts.find((h) => h.id === s.activeHostId)?.name);
  return tous && nom ? <Marque nom={nom} className="max-w-[35%] shrink-0" /> : null;
}

/** Créer sous « Tous » : sur ce poste par défaut, et l'on en choisit un autre ici. */
export function ChoixPoste({ className = "" }: { className?: string }) {
  const tous = useVueTous();
  const hotes = useStore((s) => s.remoteHosts);
  const actif = useStore((s) => s.activeHostId);
  const nomIci = useStore((s) => s.nomIci);
  if (!tous) return null;
  return (
    <div className={`flex items-center gap-2 text-xs text-muted ${className}`}>
      <span>Poste</span>
      <Select aria-label="Poste" value={actif ?? ICI} options={[{ value: ICI, label: nomIci }, ...hotes.map((h) => ({ value: h.id, label: h.name }))]} onChange={(v) => void useStore.getState().switchHost(v || null)} />
    </div>
  );
}
