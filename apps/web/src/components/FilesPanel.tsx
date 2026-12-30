// Explorateur de fichiers de la session (panneau de droite) :
// arborescence dépliable, filtre instantané, marqueurs Git (modifié / nouveau),
// et ouverture directe du fichier dans la zone centrale (façon VS Code).
import { useCallback, useEffect, useMemo, useState } from "react";
import { MenuFichier } from "./MenuFichier.tsx";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";
import { usePick } from "../lib/store.ts";
import { useRelecture } from "../lib/relecture.ts";
import { ancetres } from "../lib/visionneuse.ts";

type Entry = { name: string; path: string; kind: "dir" | "file"; dimmed?: boolean };

function fileGlyph(name: string): string {
  if (/\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|css|html|json|yaml|yml|toml|sql|sh|ps1)$/i.test(name)) {
    return "M5.5 5 2.5 8l3 3M10.5 5 13.5 8l-3 3";
  }
  if (/\.(png|jpg|jpeg|webp|gif|svg|ico)$/i.test(name)) {
    return "M2.5 3.5h11v9h-11zM5.5 7a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM2.5 11l3-3 2.5 2.5 2-2 3.5 3.5";
  }
  return "M4 2.5h5.5L12.5 5.5V13.5H4V2.5zM9.5 2.5v3h3";
}

export function FilesPanel({ sessionId, tick }: { sessionId: string; tick: number }) {
  const { tree, git, openFile, activeFile, set, arbo } = usePick("tree", "git", "openFile", "activeFile", "set", "arbo");
  const [query, setQuery] = useState("");
  const [dirs, setDirs] = useState<Record<string, Entry[]>>({});
  const [openDirs, setOpenDirs] = useState<Record<string, boolean>>({});
  const [searchHits, setSearchHits] = useState<Entry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [gitMap, setGitMap] = useState<Record<string, string>>({});
  const [ctxMenu, setCtxMenu] = useState<{ path: string; dossier: boolean; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
    };
  }, [ctxMenu]);

  const loadDir = useCallback(
    async (subPath: string) => {
      const entries = await tree(sessionId, subPath ? { path: subPath } : {});
      setDirs((cur) => ({ ...cur, [subPath]: entries }));
    },
    [sessionId, tree],
  );

  // La racine, puis l'état git (pour les marqueurs M / +), chacun à son rythme : git est le plus lent des deux.
  useEffect(() => setLoading(true), [sessionId]);
  useRelecture(sessionId, tick, () => loadDir(""), () => setLoading(false), 0);
  useRelecture(sessionId, tick, () => git(sessionId), (g) => setGitMap(Object.fromEntries((g?.files ?? []).map((f) => [f.path.replace(/\\/g, "/"), f.status]))));

  // Recherche filtrée côté service quand on tape dans le champ.
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchHits(null);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      void tree(sessionId, { q }).then((entries) => {
        if (alive) setSearchHits(entries);
      });
    }, 140);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query, sessionId, tree]);

  // Dossiers contenant au moins un fichier modifié Git (pastille discrète ambre).
  const dirtyDirs = useMemo(() => {
    const setDirsDirty = new Set<string>();
    for (const p of Object.keys(gitMap)) {
      const parts = p.split("/");
      for (let i = 1; i < parts.length; i++) {
        setDirsDirty.add(parts.slice(0, i).join("/"));
      }
    }
    return setDirsDirty;
  }, [gitMap]);

  const toggleDir = (path: string) => {
    const next = !openDirs[path];
    setOpenDirs((cur) => ({ ...cur, [path]: next }));
    if (next && !dirs[path]) void loadDir(path);
  };

  const collapseAll = () => setOpenDirs({});

  // La visionneuse demande de montrer un fichier (ses dossiers dépliés, la ligne amenée à l'écran) ou de tout replier.
  useEffect(() => {
    if (!arbo) return;
    set({ arbo: null });
    if (arbo.replier) {
      setOpenDirs({});
      return;
    }
    const cible = arbo.path;
    if (!cible) return;
    setQuery("");
    const chaine = ancetres(cible);
    setOpenDirs((cur) => ({ ...cur, ...Object.fromEntries(chaine.map((d) => [d, true])) }));
    void Promise.all(["", ...chaine].map((d) => loadDir(d))).then(() =>
      requestAnimationFrame(() => document.querySelector(`[data-arbo="${CSS.escape(cible)}"]`)?.scrollIntoView({ block: "center" })),
    );
  }, [arbo, set, loadDir]);

  const renderTree = (parentPath: string, depth: number) => {
    const items = dirs[parentPath] ?? [];
    return items.map((e) => {
      if (e.kind === "dir") {
        const isOpen = Boolean(openDirs[e.path]);
        const dirty = dirtyDirs.has(e.path);
        return (
          <div key={e.path}>
            <button
              type="button"
              onClick={() => toggleDir(e.path)}
              onContextMenu={(ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                setCtxMenu({ path: e.path, dossier: true, x: ev.clientX, y: ev.clientY });
              }}
              style={{ paddingLeft: `${depth * 14 + 8}px` }}
              className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs transition-colors hover:bg-hover ${
                e.dimmed ? "text-muted/55" : "text-ink/90"
              }`}
            >
              <svg
                width="10"
                height="10"
                viewBox="0 0 10 10"
                aria-hidden
                className={`shrink-0 text-muted transition-transform ${isOpen ? "rotate-90" : ""}`}
              >
                <path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
              {dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" title="Contient des fichiers modifiés" />}
            </button>
            {isOpen && (dirs[e.path] ? renderTree(e.path, depth + 1) : <div style={{ paddingLeft: `${(depth + 1) * 14 + 14}px` }} className="py-1 text-2xs text-muted">…</div>)}
          </div>
        );
      }
      const st = gitMap[e.path];
      const active = activeFile === e.path;
      const badge = st === "added" || st === "untracked" ? { txt: "A", cls: "text-ok" } : st ? { txt: "M", cls: "text-accent-text" } : null;
      return (
        <button
          key={e.path}
          type="button"
          data-arbo={e.path}
          onClick={() => openFile(e.path)}
          onContextMenu={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            setCtxMenu({ path: e.path, dossier: false, x: ev.clientX, y: ev.clientY });
          }}
          style={{ paddingLeft: `${depth * 14 + 18}px` }}
          title={e.path}
          className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs transition-colors ${
            active
              ? "bg-sel font-medium text-accent-text"
              : e.dimmed
                ? "text-muted/55 hover:bg-hover hover:text-muted"
                : badge
                  ? "text-ink hover:bg-hover"
                  : "text-ink/85 hover:bg-hover hover:text-ink"
          }`}
        >
          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
            <path d={fileGlyph(e.name)} fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="min-w-0 flex-1 truncate">{e.name}</span>
          {badge && <span className={`shrink-0 font-mono text-[10px] font-medium ${badge.cls}`}>{badge.txt}</span>}
        </button>
      );
    });
  };

  return (
    <aside aria-label="Explorateur de fichiers" className={`relative flex h-full w-full flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="files" onClose={() => set({ panel: null })} />

      <div className="flex items-center gap-1.5 border-b border-line/70 px-2.5 py-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filtrer un fichier…"
          className="min-w-0 flex-1 rounded-lg border border-line bg-raised px-2.5 py-1 text-xs placeholder:text-muted focus:border-muted/50 focus:outline-none"
        />
        <button
          type="button"
          onClick={collapseAll}
          title="Tout replier"
          aria-label="Tout replier"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink"
        >
          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
            <path d="M4 5.5 8 2.5l4 3M4 10.5 8 13.5l4-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => void loadDir("")}
          title="Actualiser"
          aria-label="Actualiser"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink"
        >
          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
            <path d="M3 7.5A5 5 0 0 1 12 4.8M12 2.5v2.5H9.5M13 8.5A5 5 0 0 1 4 11.2M4 13.5V11h2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
        {loading && !dirs[""] && <p className="px-2 py-3 text-xs text-muted">Lecture du dossier…</p>}
        {searchHits ? (
          searchHits.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted">Aucun fichier trouvé.</p>
          ) : (
            <div className="space-y-0.5">
              {searchHits.map((e) => {
                const active = activeFile === e.path;
                const st = gitMap[e.path];
                const badge = st === "added" || st === "untracked" ? { txt: "A", cls: "text-ok" } : st ? { txt: "M", cls: "text-accent-text" } : null;
                return (
                  <button
                    key={e.path}
                    type="button"
                    onClick={() => openFile(e.path)}
                    onContextMenu={(ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      setCtxMenu({ path: e.path, dossier: e.kind === "dir", x: ev.clientX, y: ev.clientY });
                    }}
                    className={`flex w-full flex-col rounded-md px-2.5 py-1.5 text-left transition-colors ${
                      active ? "bg-sel text-accent-text" : "hover:bg-hover"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2 text-xs font-medium">
                      <span className="truncate">{e.name}</span>
                      {badge && <span className={`font-mono text-[10px] ${badge.cls}`}>{badge.txt}</span>}
                    </span>
                    <span className="truncate font-mono text-[10px] text-muted">{e.path}</span>
                  </button>
                );
              })}
            </div>
          )
        ) : (
          renderTree("", 0)
        )}
      </div>

      {ctxMenu && <MenuFichier sessionId={sessionId} path={ctxMenu.path} dossier={ctxMenu.dossier} x={ctxMenu.x} y={ctxMenu.y} fermer={() => setCtxMenu(null)} />}
    </aside>
  );
}
