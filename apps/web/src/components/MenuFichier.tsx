// Le clic droit sur un fichier, comme dans la visionneuse de Claude : le joindre comme
// contexte, copier son chemin, l'ouvrir dans VS Code, le montrer dans l'Explorateur ou dans
// l'arborescence. Le même menu sur un onglet de la visionneuse et dans l'arborescence.
import { useEffect, useState, type ReactNode } from "react";
import { joindreFichier } from "../lib/brouillons.ts";
import { useStore } from "../lib/store.ts";
import { cheminAbsolu } from "../lib/visionneuse.ts";

/** Copie dans le presse-papiers, et dit en clair quand ce n'est pas possible. */
export async function copier(texte: string): Promise<void> {
  const { set } = useStore.getState();
  if (!navigator.clipboard) {
    set({ notice: "Copie impossible ici : le presse-papiers demande une connexion sécurisée." });
    return;
  }
  try {
    await navigator.clipboard.writeText(texte);
  } catch {
    set({ notice: "Le presse-papiers a refusé la copie." });
  }
}

const ligne = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-ink hover:bg-hover focus:bg-hover focus:outline-none";

function Fleche() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="ml-auto shrink-0 text-muted">
      <path d="M3.5 2 6.5 5l-3 3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Une entrée qui ouvre un sous-menu à droite (au survol, ou d'un clic au doigt). */
function SousMenu({ label, ouvert, ouvrir, children }: { label: string; ouvert: boolean; ouvrir: (o: boolean) => void; children: ReactNode }) {
  return (
    <div className="relative" onMouseEnter={() => ouvrir(true)} onMouseLeave={() => ouvrir(false)}>
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={ouvert}
        onClick={(e) => {
          e.stopPropagation();
          ouvrir(!ouvert);
        }}
        className={ligne}
      >
        {label}
        <Fleche />
      </button>
      {ouvert && (
        <div role="menu" aria-label={label} className="absolute left-full top-0 z-50 ml-1 min-w-[11rem] rounded-xl border border-line bg-raised p-1 shadow-xl">
          {children}
        </div>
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
  const { sessions, set, revealFile, openInEditor } = useStore();
  const [sous, setSous] = useState<"copier" | "ouvrir" | null>(null);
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
      role="menu"
      aria-label={`Actions sur ${nom}`}
      onClick={(e) => e.stopPropagation()}
      style={{ left: Math.min(x, window.innerWidth - 400), top: Math.min(y, window.innerHeight - 260) }}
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
        Joindre comme contexte
      </button>
      <SousMenu label="Copier" ouvert={sous === "copier"} ouvrir={ouvrir("copier")}>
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
      <SousMenu label="Ouvrir dans" ouvert={sous === "ouvrir"} ouvrir={ouvrir("ouvrir")}>
        <button type="button" role="menuitem" onClick={faire(() => void openInEditor(sessionId, path))} className={ligne}>
          VS Code
        </button>
      </SousMenu>
      <div className="my-1 border-t border-line/70" />
      <button type="button" role="menuitem" onClick={faire(() => void revealFile(sessionId, path))} className={ligne}>
        Afficher dans l'Explorateur
      </button>
      {dansArborescence && (
        <button type="button" role="menuitem" onClick={faire(dansArborescence)} className={ligne}>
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
