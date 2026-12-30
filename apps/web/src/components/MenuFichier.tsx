// Le clic droit sur un fichier, comme dans la visionneuse de Claude : le joindre comme
// contexte, copier son chemin, l'ouvrir dans VS Code, le montrer dans l'Explorateur ou dans
// l'arborescence. Le même menu sur un onglet de la visionneuse et dans l'arborescence.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useClicDehors } from "../lib/clic-dehors.ts";
import { joindreFichier } from "../lib/brouillons.ts";
import { usePick, useStore } from "../lib/store.ts";
import { cheminAbsolu } from "../lib/visionneuse.ts";
import { Icone, LIGNE, SousListe, useAuPoint } from "./Menu.tsx";
import type { M } from "./Pictos.tsx";

/** Copie dans le presse-papiers, et dit en clair quand ce n'est pas possible ; `true` si c'est fait. */
export async function copier(texte: string): Promise<boolean> {
  const { set } = useStore.getState();
  if (!navigator.clipboard) {
    set({ notice: "Copie impossible ici : le presse-papiers demande une connexion sécurisée." });
    return false;
  }
  try {
    await navigator.clipboard.writeText(texte);
    return true;
  } catch {
    set({ notice: "Le presse-papiers a refusé la copie." });
    return false;
  }
}

const ligne = `${LIGNE} rounded-lg py-1.5 pr-2.5 text-ink pointer-coarse:min-h-11`;

function Fleche() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="ml-auto shrink-0 text-muted">
      <path d="M3.5 2 6.5 5l-3 3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Une entrée qui ouvre un sous-menu à droite, au survol, au clic ou au doigt. Le clic ouvre et ne referme jamais : le
 * survol vient d'ouvrir juste avant, et un clic qui bascule le refermait aussitôt (demandé le 28/12).
 */
function SousMenu({ label, icone, ouvert, ouvrir, children }: { label: string; icone: keyof typeof M; ouvert: boolean; ouvrir: (o: boolean) => void; children: ReactNode }) {
  const bouton = useRef<HTMLButtonElement>(null);
  return (
    <div onMouseEnter={() => ouvrir(true)} onMouseLeave={() => ouvrir(false)}>
      <button
        ref={bouton}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={ouvert}
        onClick={(e) => {
          e.stopPropagation();
          ouvrir(true);
        }}
        className={ligne}
      >
        <Icone nom={icone} />
        {label}
        <Fleche />
      </button>
      {ouvert && (
        <SousListe ligne={bouton} label={label} className="min-w-[11rem]">
          {children}
        </SousListe>
      )}
    </div>
  );
}

export function MenuFichier({
  sessionId,
  path,
  dossier = false,
  x,
  y,
  fermer,
  dansArborescence,
  children,
}: {
  sessionId: string;
  /** Le chemin tel que le service le rend (relatif au dossier, ou complet hors du dossier). */
  path: string;
  dossier?: boolean;
  x: number;
  y: number;
  fermer: () => void;
  /** Montrer le fichier dans l'arborescence ; absent quand on y est déjà. */
  dansArborescence?: () => void;
  /** Des entrées propres à l'endroit (fermer l'onglet…), en bas du menu. */
  children?: ReactNode;
}) {
  const { sessions, set, revealFile, openInEditor } = usePick("sessions", "set", "revealFile", "openInEditor");
  const [sous, setSous] = useState<"copier" | "ouvrir" | null>(null);
  const cadre = useRef<HTMLDivElement>(null);
  useAuPoint(cadre, x, y);
  useClicDehors(true, () => [cadre.current], fermer);
  const cwd = sessions[sessionId]?.cwd ?? "";
  const nom = path.split(/[\\/]/).pop() ?? path;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") fermer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fermer]);

  const faire = (f: () => void) => () => {
    f();
    fermer();
  };
  const ouvrir = (quoi: "copier" | "ouvrir") => (o: boolean) => setSous(o ? quoi : (cur) => (cur === quoi ? null : cur));

  return (
    <div
      ref={cadre}
      role="menu"
      aria-label={`Actions sur ${nom}`}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-50 min-w-[14rem] rounded-xl border border-line bg-raised p-1 text-xs shadow-xl"
    >
      <button
        type="button"
        role="menuitem"
        onClick={faire(() => {
          joindreFichier(sessionId, path);
          set({ joindre: { sessionId, path, n: Date.now() } });
        })}
        className={ligne}
      >
        <Icone nom="joindre" />
        Joindre comme contexte
      </button>
      <SousMenu label="Copier" icone="copier" ouvert={sous === "copier"} ouvrir={ouvrir("copier")}>
        <button type="button" role="menuitem" disabled={!cwd} onClick={faire(() => void copier(cheminAbsolu(cwd, path)))} className={ligne}>
          Chemin absolu
        </button>
        <button type="button" role="menuitem" onClick={faire(() => void copier(path))} className={ligne}>
          Chemin relatif
        </button>
        <button type="button" role="menuitem" onClick={faire(() => void copier(nom))} className={ligne}>
          {dossier ? "Nom du dossier" : "Nom du fichier"}
        </button>
      </SousMenu>
      <SousMenu label="Ouvrir dans" icone="ouvrir" ouvert={sous === "ouvrir"} ouvrir={ouvrir("ouvrir")}>
        <button type="button" role="menuitem" onClick={faire(() => void openInEditor(sessionId, path))} className={ligne}>
          VS Code
        </button>
      </SousMenu>
      <div className="my-1 border-t border-line/70" />
      <button type="button" role="menuitem" onClick={faire(() => void revealFile(sessionId, path))} className={ligne}>
        <Icone nom="section" />
        Afficher dans l'Explorateur
      </button>
      {dansArborescence && (
        <button type="button" role="menuitem" onClick={faire(dansArborescence)} className={ligne}>
          <Icone nom="arborescence" />
          Afficher dans l'arborescence des fichiers
        </button>
      )}
      {children && (
        <>
          <div className="my-1 border-t border-line/70" />
          {children}
        </>
      )}
    </div>
  );
}
