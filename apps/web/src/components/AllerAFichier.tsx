// « Accéder à un fichier » (Ctrl+P) : taper un bout de nom, choisir au clavier ou à la souris,
// le fichier s'ouvre dans la visionneuse. Sans rien tapé : les onglets déjà ouverts.
import { useEffect, useRef, useState } from "react";
import { usePick } from "../lib/store.ts";
import { splitPath } from "../lib/compose.ts";

type Trouve = { name: string; path: string };

export function AllerAFichier({ sessionId, fermer }: { sessionId: string; fermer: () => void }) {
  const { tree, openFile, openFiles } = usePick("tree", "openFile", "openFiles");
  const [q, setQ] = useState("");
  const [trouves, setTrouves] = useState<Trouve[] | null>(null);
  const [i, setI] = useState(0);
  const champ = useRef<HTMLInputElement>(null);

  useEffect(() => champ.current?.focus(), []);

  useEffect(() => {
    const cherche = q.trim();
    if (!cherche) {
      setTrouves(null);
      return;
    }
    let vivant = true;
    const t = setTimeout(() => {
      void tree(sessionId, { q: cherche }).then((r) => {
        if (vivant) setTrouves(r.filter((e) => e.kind === "file").slice(0, 50));
      });
    }, 120);
    return () => {
      vivant = false;
      clearTimeout(t);
    };
  }, [q, sessionId, tree]);

  const liste: Trouve[] = trouves ?? openFiles.map((p) => ({ name: splitPath(p).name, path: p }));
  const choisi = Math.min(i, Math.max(0, liste.length - 1));

  const ouvrir = (p: string) => {
    openFile(p);
    fermer();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black/20 pt-[12vh]" onMouseDown={fermer}>
      <div
        role="dialog"
        aria-label="Accéder à un fichier"
        onMouseDown={(e) => e.stopPropagation()}
        className="h-fit w-[min(36rem,92vw)] overflow-hidden rounded-xl border border-line bg-raised text-xs shadow-2xl"
      >
        <input
          ref={champ}
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setI(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              fermer();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setI((n) => Math.min(n + 1, liste.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setI((n) => Math.max(n - 1, 0));
            } else if (e.key === "Enter" && liste[choisi]) {
              e.preventDefault();
              ouvrir(liste[choisi].path);
            }
          }}
          placeholder="Nom du fichier à ouvrir…"
          aria-label="Nom du fichier à ouvrir"
          className="w-full border-b border-line bg-transparent px-3.5 py-2.5 text-sm placeholder:text-muted focus:outline-none"
        />
        <div role="listbox" aria-label="Fichiers" className="max-h-[50vh] overflow-x-hidden overflow-y-auto p-1">
          {liste.length === 0 && <p className="px-2.5 py-2 text-muted">{trouves ? "Aucun fichier trouvé." : "Tapez un bout de nom."}</p>}
          {!trouves && liste.length > 0 && <p className="px-2.5 pb-1 pt-1.5 text-2xs uppercase tracking-wide text-muted">Ouverts</p>}
          {liste.map((f, n) => {
            const { dir } = splitPath(f.path);
            return (
              <button
                key={f.path}
                type="button"
                role="option"
                aria-selected={n === choisi}
                onMouseEnter={() => setI(n)}
                onClick={() => ouvrir(f.path)}
                title={f.path}
                className={`flex w-full items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left ${n === choisi ? "bg-sel text-ink" : "text-ink/90"}`}
              >
                <span className="min-w-0 truncate font-medium">{f.name}</span>
                <span className="min-w-0 shrink-[999] truncate font-mono text-[10px] text-muted">{dir}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
