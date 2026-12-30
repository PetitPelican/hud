// Le menu de rangement de la liste, comme celui de l'app Claude : grouper par,
// trier par, afficher ; chaque entrée ouvre son sous-menu à côté (ou à sa
// place, sur un écran étroit). Le choix est gardé sur l'appareil.
import { Nom } from "./Menu.tsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { isDefault, type Rangement } from "../lib/groups.ts";
import { usePick } from "../lib/store.ts";

type Sub = "group" | "sort" | "show";
const GROUP: [Rangement["group"], string][] = [
  ["dossier", "Dossier"],
  ["date", "Date"],
  ["statut", "Statut"],
  ["aucun", "Aucun"],
];
const SORT: [Rangement["sort"], string][] = [
  ["manuel", "Ordre personnalisé"],
  ["maj", "Dernière mise à jour"],
  ["creation", "Créées récemment"],
  ["nom", "Nom"],
];
const DIR: [Rangement["dir"], string][] = [
  ["desc", "Décroissant"],
  ["asc", "Croissant"],
];

const ROW = "flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:text-muted disabled:hover:bg-transparent pointer-coarse:min-h-11";
const PANEL = "z-50 rounded-xl border border-line bg-raised p-1.5 shadow-xl";
const Line = () => <div className="my-1 h-px bg-line" role="separator" />;

const Check = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="ml-auto shrink-0 text-live">
    <path d="M2.5 7.4 5.6 10.3 11.5 3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Chevron = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="shrink-0 text-muted">
    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

function Radio({ on, onPick, children }: { on: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={on} data-item onClick={onPick} className={ROW}>
      <Nom>{children}</Nom>
      {on && <Check />}
    </button>
  );
}

function Box({ on, onPick, children }: { on: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitemcheckbox" aria-checked={on} data-item onClick={onPick} className={ROW}>
      <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${on ? "border-live bg-live text-white" : "border-muted"}`} aria-hidden>
        {on && (
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M2 5.2 4.2 7.3 8 2.9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

/** Le bouton du rangement (trois traits qui raccourcissent) et son menu. */
export function RangementMenu({ className = "" }: { className?: string }) {
  const { rangement: r, setRangement, sections, tab, set } = usePick("rangement", "setRangement", "sections", "tab", "set");
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const [sub, setSub] = useState<{ which: Sub; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const flyout = useRef<HTMLDivElement>(null);
  const chat = tab === "chat";
  const close = (back = false) => {
    setAt(null);
    setSub(null);
    if (back) btn.current?.focus();
  };
  // Assez de place à droite du menu : le sous-menu s'ouvre à côté ; sinon il prend sa place.
  const PANEL_W = 300;
  const SUB_W = 260;
  const beside = at ? at.left + PANEL_W + SUB_W + 8 <= window.innerWidth : true;

  useEffect(() => {
    if (!at) return;
    (panel.current?.querySelector<HTMLElement>("[data-item]") ?? null)?.focus();
    const inside = (t: Node) => panel.current?.contains(t) || flyout.current?.contains(t) || btn.current?.contains(t);
    const onDown = (e: MouseEvent) => !inside(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => {
      const inSub = flyout.current?.contains(document.activeElement);
      const box = inSub ? flyout.current : panel.current;
      const rows = [...(box?.querySelectorAll<HTMLElement>("[data-item]:not([disabled])") ?? [])];
      const i = rows.indexOf(document.activeElement as HTMLElement);
      const go = (j: number) => {
        e.preventDefault();
        rows[(j + rows.length) % rows.length]?.focus();
      };
      if (e.key === "Escape") {
        e.preventDefault();
        if (sub) {
          const which = sub.which;
          setSub(null);
          requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>(`[data-sub="${which}"]`)?.focus());
        } else close(true);
      } else if (e.key === "ArrowLeft" && inSub) {
        e.preventDefault();
        const which = sub?.which;
        setSub(null);
        requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>(`[data-sub="${which}"]`)?.focus());
      } else if (e.key === "ArrowRight" && !inSub) {
        const el = document.activeElement as HTMLElement | null;
        if (el?.dataset.sub) {
          e.preventDefault();
          el.click();
        }
      } else if (e.key === "Tab") close();
      else if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(-1);
    };
    const onScroll = (e: Event) => !inside(e.target as Node) && close();
    const onResize = () => close();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [at, sub]);
  // Un sous-menu ouvert au clavier : la main va à sa ligne cochée, sinon à la première.
  useEffect(() => {
    if (!sub) return;
    const box = flyout.current ?? panel.current;
    requestAnimationFrame(() => (box?.querySelector<HTMLElement>("[data-item][aria-checked=true]") ?? box?.querySelector<HTMLElement>("[data-item]"))?.focus());
  }, [sub?.which]);

  const open = () => {
    const b = btn.current!.getBoundingClientRect();
    setAt({ top: b.bottom + 4, left: Math.max(8, Math.min(b.left, window.innerWidth - PANEL_W - 8)) });
  };
  const openSub = (which: Sub, el: HTMLElement) => setSub({ which, top: el.getBoundingClientRect().top - 6 });

  const toggleHidden = (key: string) => setRangement({ hidden: r.hidden.includes(key) ? r.hidden.filter((k) => k !== key) : [...r.hidden, key] });
  const entry = (which: Sub, label: string, value?: string) => (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={sub?.which === which}
      data-item
      data-sub={which}
      onClick={(e) => (sub?.which === which ? setSub(null) : openSub(which, e.currentTarget))}
      onMouseEnter={(e) => beside && openSub(which, e.currentTarget)}
      className={`${ROW} ${sub?.which === which ? "bg-hover" : ""}`}
    >
      <span className="flex-1">{label}</span>
      {value && <span className="truncate text-meta text-muted">{value}</span>}
      <Chevron />
    </button>
  );
  const content = (which: Sub) => (
    <>
      {!beside && (
        <button type="button" data-item onClick={() => setSub(null)} className={`${ROW} text-muted`}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="shrink-0 rotate-180">
            <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Retour
        </button>
      )}
      {which === "group" &&
        GROUP.map(([k, label]) => (
          <Radio key={k} on={r.group === k} onPick={() => setRangement({ group: k })}>
            {label}
          </Radio>
        ))}
      {which === "sort" && (
        <>
          {SORT.map(([k, label]) => (
            // Une autre clé prend son sens naturel : le plus récent d'abord, le nom de A à Z.
            <Radio key={k} on={r.sort === k} onPick={() => setRangement(r.sort === k ? {} : { sort: k, dir: k === "nom" ? "asc" : "desc" })}>
              {label}
            </Radio>
          ))}
          <Line />
          {DIR.map(([k, label]) => (
            <Radio key={k} on={r.dir === k} onPick={() => setRangement({ dir: k })}>
              {label}
            </Radio>
          ))}
        </>
      )}
      {which === "show" && (
        <>
          <Box on={r.meta} onPick={() => setRangement({ meta: !r.meta })}>
            Métadonnées
          </Box>
          <Box on={r.launched} onPick={() => setRangement({ launched: !r.launched })}>
            Sessions lancées par une autre
          </Box>
          {!chat && (
            <>
              <Line />
              <div className="px-3 pt-1 pb-0.5 text-meta text-muted">Sections</div>
              {sections.map((s) => (
                <Box key={s.id} on={!r.hidden.includes(s.id)} onPick={() => toggleHidden(s.id)}>
                  {s.name}
                </Box>
              ))}
              <Box on={!r.hidden.includes("recents")} onPick={() => toggleHidden("recents")}>
                Récents
              </Box>
            </>
          )}
          <Box on={!r.hidden.includes("archives")} onPick={() => toggleHidden("archives")}>
            Archives
          </Box>
        </>
      )}
    </>
  );

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => (at ? close() : open())}
        aria-label="Ranger la liste : grouper, trier, afficher"
        title="Grouper, trier, afficher"
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        className={`relative grid place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink ${at ? "bg-hover text-ink" : ""} ${className}`}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
          <path d="M2.5 4h11M4.5 8h7M6.5 12h3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        {!isDefault(r) && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-live" aria-hidden />}
      </button>
      {at && (
        <div ref={panel} role="menu" aria-label="Ranger la liste" style={{ position: "fixed", top: at.top, left: at.left, width: PANEL_W, maxHeight: window.innerHeight - at.top - 8 }} className={`${PANEL} overflow-x-hidden overflow-y-auto`}>
          {sub && !beside ? (
            content(sub.which)
          ) : (
            <>
              {!chat && entry("group", "Grouper par", GROUP.find(([k]) => k === r.group)?.[1])}
              {entry("sort", "Trier par", SORT.find(([k]) => k === r.sort)?.[1])}
              {entry("show", "Afficher")}
              {!chat && (
                <>
                  <Line />
                  <button type="button" role="menuitem" data-item onClick={() => (close(), set({ sheet: "settings_liste" }))} className={ROW}>
                    Nouvelle section
                  </button>
                </>
              )}
              <Line />
              <button type="button" role="menuitem" data-item disabled={isDefault(r)} onClick={() => setRangement(null)} className={ROW}>
                Réinitialiser les paramètres par défaut
              </button>
              <button type="button" role="menuitem" data-item onClick={() => setRangement({ hidden: [], launched: true, meta: true })} className={ROW}>
                Tout afficher
              </button>
            </>
          )}
        </div>
      )}
      {at && sub && beside && (
        <div ref={flyout} role="menu" aria-label={sub.which === "group" ? "Grouper par" : sub.which === "sort" ? "Trier par" : "Afficher"} style={{ position: "fixed", top: Math.max(8, Math.min(sub.top, window.innerHeight - 360)), left: at.left + PANEL_W + 4, width: SUB_W }} className={PANEL}>
          {content(sub.which)}
        </div>
      )}
    </>
  );
}
