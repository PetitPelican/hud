// Ce qui entoure la conversation : barre latérale, panneau des modifications,
// palette de commandes, écran de connexion.
import { Component, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, Fragment } from "react";
import { PROVIDER } from "./Composer.tsx";
import { Marque, NOM } from "./Marque.tsx";
import { HudWord } from "./Logo.tsx";
import { MoreMenu } from "./Menu.tsx";
import { D, Garde, Trait } from "./Pictos.tsx";
import { when } from "../lib/comfort.ts";
import { ICONES_V } from "../lib/logo.ts";
import { how } from "../lib/selection.ts";
import { archivedRows, chatRows, compare, computeTree, foldRows, groupSessions, groupState, isDefault, pinnedRows, reorderIds, rowLabel, rowsState, sectionRows, sessionDot, SIDE_DEFAULT, SIDE_MAX, SIDE_MIN, sideWidth, type Row, type TreeMeta } from "../lib/groups.ts";
import { attendHumain, avancer, avecVides, DOUBLE_CLIC_MS, etatsTenus, finTenue, MOTS, ordreSuivi, origine, repliSuivi, SUIVI_CLE, type Etat, type Suivi } from "../lib/a-suivre.ts";
import { groupPages } from "../lib/pages.ts";
import { RangementMenu } from "./Rangement.tsx";
import { entreeRedemarrer } from "./Redemarrer.tsx";
import { AtelierSommaire } from "./ALaDemande.tsx";
import { DRAG_SECTION, DRAG_SESSION, dropPatch, swap, type Target } from "../lib/glisser.ts";
import { railByDefault, usePick, useStore, type Tab } from "../lib/store.ts";
import { ONGLETS_TRAVAIL } from "../lib/conversations.ts";
import { EnTeteConversations, LigneConversations } from "./Conversations.tsx";
import { useServices } from "../lib/services.ts";
import { unread } from "../lib/seen.ts";
import { useRelecture } from "../lib/relecture.ts";
import { ActivityGlyph } from "./ActivityGlyph.tsx";
import { UsageGauge } from "./Jauge.tsx";
import { BoutonAide } from "./aide/BoutonAide.tsx";
import { aide } from "../lib/aide-cibles.ts";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";
import { useDepot } from "../lib/depot.ts";
import type { GitState, SearchHit, SessionSummary } from "../../../../packages/protocol/src/index.ts";

const STATUS: Record<string, string> = { running: "en cours", waiting_permission: "attend ton autorisation", waiting_question: "te pose une question", error: "erreur", closed: "fermée", idle: "" };

const ACTION = "flex min-w-0 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap hover:bg-hover";

/** La largeur de la liste des sessions, sur grand écran : tirée par l'humain, gardée sur l'appareil. */
const SIDE_KEY = "cockpit.sideWidth";
function readSideWidth(): number {
  try {
    return sideWidth(Number(localStorage.getItem(SIDE_KEY) ?? SIDE_DEFAULT));
  } catch {
    return SIDE_DEFAULT;
  }
}
function saveSideWidth(w: number): void {
  try {
    localStorage.setItem(SIDE_KEY, String(w));
  } catch {
    /* navigation privée : la largeur vaut pour la visite */
  }
}

/**
 * Qui est « à suivre », et dans quel ordre on le montre. Rien ne bouge pendant un geste de la souris ou du doigt sur la
 * liste : l'ordre est gardé, seuls les états de ses lignes changent. Il se remet à jour dès que la main s'en va, ou
 * se calme : retenu dix secondes, un agent au travail restait dans sa section sous les yeux de l'humain (29/12).
 * Une conversation lue puis quittée, elle, part sans attendre la souris.
 */
function useASuivre(list: SessionSummary[], nom: (s: SessionSummary) => string): { ids: string[]; etats: Record<string, Etat>; main: React.HTMLAttributes<HTMLDivElement> } {
  const { seen, activeId, splitId, sidebar } = usePick("seen", "activeId", "splitId", "sidebar");
  // Au téléphone, revenir à la liste, c'est quitter la conversation.
  const quittee = sidebar && window.innerWidth < 768;
  const [suivi, setSuivi] = useState<Suivi | null>(null);
  const [heure, setHeure] = useState(0);
  useLayoutEffect(() => {
    const { suivi: suite, prochain } = avancer(suivi, list, seen, quittee ? [] : [activeId, splitId], Date.now());
    if (suite !== suivi) setSuivi(suite);
    if (prochain === null) return;
    const t = setTimeout(() => setHeure((n) => n + 1), Math.max(0, prochain - Date.now()));
    return () => clearTimeout(t);
  }, [suivi, list, seen, activeId, splitId, quittee, heure]);
  const etats = suivi?.etats ?? {};
  const ids = ordreSuivi(etats, list, nom);
  const [tenue, setTenue] = useState<{ ids: string[]; etats: Record<string, Etat> } | null>(null);
  const repos = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(repos.current), []);
  const debut = useRef<number | null>(null);
  const lacher = () => (clearTimeout(repos.current), (debut.current = null), setTenue(null));
  const tenir = () => {
    clearTimeout(repos.current);
    const now = Date.now();
    debut.current ??= now;
    repos.current = setTimeout(lacher, Math.max(0, finTenue(debut.current, now) - now));
    setTenue((t) => t ?? { ids, etats });
  };
  const main = {
    onPointerMove: (e: React.PointerEvent) => e.pointerType === "mouse" && tenir(),
    onPointerDown: tenir,
    onPointerUp: (e: React.PointerEvent) => e.pointerType !== "mouse" && lacher(),
    onPointerCancel: lacher,
    onPointerLeave: lacher,
  };
  const parties = tenue ? tenue.ids.filter((id) => !etats[id]).join() : "";
  useEffect(() => {
    if (!parties) return;
    const t = setTimeout(() => setTenue((x) => x && { ...x, ids: x.ids.filter((id) => !parties.split(",").includes(id)) }), DOUBLE_CLIC_MS);
    return () => clearTimeout(t);
  }, [parties]);
  if (!tenue) return { ids, etats, main };
  const la = new Set(list.map((s) => s.id)); // supprimée ou archivée entre-temps : sa ligne part quand même
  return { ids: tenue.ids.filter((id) => la.has(id)), etats: etatsTenus(tenue.etats, etats), main };
}

/** Quand `cle` change, chaque ligne glisse de son ancienne place à la nouvelle, en 150 ms ; rien si Windows coupe les animations. */
class Glissement extends Component<{ cle: string; className: string; children: ReactNode; main: React.HTMLAttributes<HTMLDivElement> }> {
  private boite: HTMLDivElement | null = null;
  private places(): Map<string, number> {
    const haut = this.boite!.getBoundingClientRect().top - this.boite!.scrollTop;
    return new Map(Array.from(this.boite!.querySelectorAll<HTMLElement>("[data-sid]"), (x) => [x.dataset.sid!, x.getBoundingClientRect().top - haut]));
  }
  override getSnapshotBeforeUpdate(avant: { cle: string }): Map<string, number> | null {
    return avant.cle !== this.props.cle && this.boite && !matchMedia("(prefers-reduced-motion: reduce)").matches ? this.places() : null;
  }
  override componentDidUpdate(_p: unknown, _s: unknown, avant: Map<string, number> | null): void {
    if (!avant) return;
    const apres = this.places();
    for (const x of this.boite!.querySelectorAll<HTMLElement>("[data-sid]")) {
      const de = avant.get(x.dataset.sid!);
      const ecart = de === undefined ? 0 : de - apres.get(x.dataset.sid!)!;
      if (ecart) x.animate([{ transform: `translateY(${ecart}px)` }, { transform: "none" }], { duration: 150, easing: "ease-out" });
    }
  }
  override render() {
    return (
      <div ref={(el) => void (this.boite = el)} className={this.props.className} {...this.props.main}>
        {this.props.children}
      </div>
    );
  }
}

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const { sessions, projects, activeId, splitId, beside, unsplit, select, remove, set, connected, collapsed, toggleGroup, push, togglePush, tab, start, sections, toggleSection, seen, rangement, logo, picked, pickRow, clearPick, remoteHosts, activeHostId, switchHost, poste } = usePick("sessions", "projects", "activeId", "splitId", "beside", "unsplit", "select", "remove", "set", "connected", "collapsed", "toggleGroup", "push", "togglePush", "tab", "start", "sections", "toggleSection", "seen", "rangement", "logo", "picked", "pickRow", "clearPick", "remoteHosts", "activeHostId", "switchHost", "poste");
  // Échap vide la sélection de plusieurs sessions.
  useEffect(() => {
    if (!picked.sel.length) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && clearPick();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [picked.sel.length, clearPick]);
  /** Les lignes dans l'ordre où la liste les montre : Maj prend tout ce qui est entre deux. */
  const order = () => Array.from(document.querySelectorAll<HTMLElement>("[data-sid]")).map((x) => x.dataset.sid!);
  const pushTitle = push === "on" ? "Notifications activées sur cet appareil — toucher pour les couper" : push === "blocked" ? "Notifications refusées dans le navigateur" : "Être prévenu quand un agent a besoin de toi, écran fermé";
  const chat = tab === "chat";
  // Chaque onglet a ses sessions : le code, ou les conversations.
  const list = useMemo(() => Object.values(sessions).filter((s) => (s.kind === "chat") === chat), [sessions, chat]);
  // « À suivre » : les agents qui ne sont pas au repos, sortis de leur section tant qu'ils ont quelque chose à dire (demandé le 29/12).
  const suivables = useMemo(() => (chat ? [] : list.filter((s) => !s.archived)), [list, chat]);
  const { ids: suivis, etats: suiviEtats, main: mainListe } = useASuivre(suivables, (s) => rowLabel(s, projects));
  const suivisCle = suivis.join();
  const reste = useMemo(() => {
    const partis = new Set(suivisCle.split(","));
    return list.filter((s) => !partis.has(s.id));
  }, [list, suivisCle]);
  const groups = useMemo(() => {
    if (chat || rangement.hidden.includes("recents")) return [];
    const tous = groupSessions(list, projects, rangement);
    const ici = groupSessions(reste, projects, rangement);
    return (rangement.group === "dossier" ? avecVides(ici, tous) : ici).map((g) => ({ ...g, etat: groupState(tous.find((t) => t.name === g.name) ?? g) }));
  }, [list, reste, projects, chat, rangement]);
  // Les conversations : la plus récente d'abord, tant que l'humain n'a pas choisi un autre tri.
  const chats = useMemo(() => (chat ? (isDefault(rangement) ? chatRows(list) : chatRows(list).filter((r) => rangement.launched || !r.s.parentId).sort(compare(rangement))) : []), [list, chat, rangement]);
  const pinned = useMemo(() => pinnedRows(reste, projects), [reste, projects]);
  const shelved = useMemo(() => (rangement.hidden.includes("archives") ? [] : archivedRows(list, projects)), [list, projects, rangement]);
  // Les sections de l'humain, dans leur ordre, chacune avec ses sessions en arbre (onglet Code seulement).
  const ranged = useMemo(() => (chat ? [] : sections.filter((sec) => !rangement.hidden.includes(sec.id)).map((sec) => ({ sec, rows: sectionRows(reste, sec.id, rangement), tous: sectionRows(list, sec.id, rangement) }))), [list, reste, sections, chat, rangement]);
  const [shelf, setShelf] = useState(false);
  // La session qu'on rattache sous une autre : le dialogue de choix est ouvert pour elle.
  const [attaching, setAttaching] = useState<SessionSummary | null>(null);
  // Le glisser-déposer : ce qu'on tient, et la cible survolée (mise en avant).
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const has = (e: React.DragEvent, type: string) => Array.from(e.dataTransfer.types).includes(type);
  /** Une zone où lâcher : elle s'allume au survol si elle accepte ce qu'on tient. */
  const zone = (key: string, type: string, onDrop: (data: string) => void) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!has(e, type)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      if (over !== key) setOver(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === key ? null : o));
    },
    onDrop: (e: React.DragEvent) => {
      if (!has(e, type)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      setDragging(null);
      onDrop(e.dataTransfer.getData(type));
    },
  });
  /** Une session lâchée sur une cible : le rangement que ça veut dire, appliqué par le service. */
  const dropSession = (target: Target) => (id: string) => {
    const patch = dropPatch(id, target, Object.values(sessions));
    if (!patch) return;
    const st = useStore.getState();
    void st.place(id, patch).then((e) => e && st.set({ notice: e }));
  };
  /** Une section lâchée sur une autre : elles échangent leur place. */
  const dropSection = (onto: string) => (id: string) => {
    const pair = swap(id, onto, sections);
    if (!pair) return;
    const st = useStore.getState();
    void (async () => {
      for (const x of pair) {
        const e = await st.section("update", x.id, { position: x.position });
        if (e) return st.set({ notice: e });
      }
    })();
  };
  const LIT = "rounded-lg bg-live/10 ring-1 ring-live/60";
  // Les dossiers dépliés en entier (« Afficher plus ») ; les autres montrent trois lignes.
  const [more, setMore] = useState<string[]>([]);
  const [hoverFamily, setHoverFamily] = useState<string | null>(null);
  const fresh = (s: SessionSummary) => unread(s, seen, s.id === activeId || s.id === splitId);
  const needsEye = (r: Row) => r.s.id === activeId || r.s.id === splitId || r.s.status !== "idle" || fresh(r.s);
  const folded = (key: string, rows: Row[]) => {
    const all = more.includes(key);
    const f = all ? { shown: rows, hidden: 0 } : foldRows(rows, needsEye);
    const tree = computeTree(f.shown);
    const activeIdx = f.shown.findIndex((r) => r.s.id === activeId);
    const activeFamily = activeIdx >= 0 ? (tree[activeIdx]?.familyId ?? null) : null;
    return (
      <>
        {f.shown.map((r, i) => row(r, { tree: tree[i], activeFamily }))}
        {f.hidden > 0 && (
          <button onClick={() => setMore([...more, key])} className="ml-3 rounded-md px-2 py-0.5 text-2xs text-muted hover:bg-hover hover:text-ink">
            Afficher plus ({f.hidden})
          </button>
        )}
        {all && rows.length > 3 && (
          <button onClick={() => setMore(more.filter((k) => k !== key))} className="ml-3 rounded-md px-2 py-0.5 text-2xs text-muted hover:bg-hover hover:text-ink">
            Afficher moins
          </button>
        )}
      </>
    );
  };
  /** Une session lâchée au-dessus ou au-dessous d'une autre : tri personnalisé immédiat (+ changement de section/niveau si besoin). */
  const reorderSession = (draggedId: string, targetId: string, pos: "before" | "after") => {
    if (!draggedId || !targetId || draggedId === targetId) return;
    const dragged = sessions[draggedId];
    const target = sessions[targetId];
    if (!dragged || !target) return;
    const nextOrder = reorderIds(order(), draggedId, targetId, pos, rangement.customOrder);
    useStore.getState().setRangement({ ...rangement, sort: "manuel", customOrder: nextOrder });
    const patch: { sectionId?: string | null; parentId?: string | null } = {};
    if ((dragged.sectionId ?? null) !== (target.sectionId ?? null)) patch.sectionId = target.sectionId ?? null;
    if ((dragged.parentId ?? null) !== (target.parentId ?? null)) patch.parentId = target.parentId ?? null;
    if (patch.sectionId !== undefined || patch.parentId !== undefined) {
      const st = useStore.getState();
      void st.place(draggedId, patch).then((e) => e && st.set({ notice: e }));
    }
  };
  const rowDropMode = (e: React.DragEvent<HTMLDivElement>): "before" | "inside" | "after" => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (ratio < 0.3) return "before";
    if (ratio > 0.7) return "after";
    return "inside";
  };
  const row = (r: Row, opts: { beside?: boolean; tree?: TreeMeta; activeFamily?: string | null; suivi?: { etat: Etat; section: string }; section?: string } = {}) => {
    const dropPos: "before" | "inside" | "after" | null =
      dragging && dragging !== r.s.id
        ? over === `s:${r.s.id}:before`
          ? "before"
          : over === `s:${r.s.id}:after`
            ? "after"
            : over === `s:${r.s.id}:inside`
              ? "inside"
              : null
        : null;
    return (
      <SessionRow
        key={r.s.id}
        s={r.s}
        label={r.label}
        depth={r.depth ?? 0}
        tree={opts.tree}
        familyLit={Boolean(opts.tree?.familyId && (hoverFamily === opts.tree.familyId || opts.activeFamily === opts.tree.familyId))}
        onFamilyHover={opts.tree?.familyId ? setHoverFamily : undefined}
        active={r.s.id === activeId}
        side={r.s.id === splitId}
        fresh={fresh(r.s)}
        meta={rangement.meta}
        suivi={opts.suivi}
        section={opts.section}
        // Glisser une session : haut/bas de la cible = réordonner ; milieu = ranger dessous.
        drag={
          r.s.kind === "chat"
            ? undefined
            : {
                draggable: true,
                onDragStart: (e: React.DragEvent) => {
                  e.dataTransfer.setData(DRAG_SESSION, r.s.id);
                  e.dataTransfer.effectAllowed = "move";
                  setDragging(r.s.id);
                },
                onDragEnd: () => (setDragging(null), setOver(null)),
                // « À suivre » a son ordre à elle : on y prend une session pour la ranger ailleurs, on n'y range rien.
                ...(opts.suivi ? {} : {
                onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
                  if (!has(e, DRAG_SESSION)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = "move";
                  const key = `s:${r.s.id}:${rowDropMode(e)}`;
                  if (over !== key) setOver(key);
                },
                onDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setOver((o) => (o?.startsWith(`s:${r.s.id}:`) ? null : o));
                  }
                },
                onDrop: (e: React.DragEvent<HTMLDivElement>) => {
                  if (!has(e, DRAG_SESSION)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const mode = rowDropMode(e);
                  const id = e.dataTransfer.getData(DRAG_SESSION);
                  setOver(null);
                  setDragging(null);
                  if (mode === "inside") dropSession({ kind: "session", id: r.s.id })(id);
                  else reorderSession(id, r.s.id, mode);
                },
                }),
              }
        }
        dropPos={dropPos}
        held={dragging === r.s.id}
        onAttach={() => setAttaching(r.s)}
        picked={picked.sel.includes(r.s.id)}
        onOpen={(e) => {
          const h = e ? how(e) : "one";
          if (h === "one") {
            if (picked.sel.length) clearPick();
            select(r.s.id);
          } else pickRow(r.s.id, h, order());
        }}
        onBeside={opts.beside !== false && activeId && r.s.id !== activeId ? () => (r.s.id === splitId ? unsplit() : beside(r.s.id)) : null}
        onRemove={() => void remove(r.s.id)}
      />
    );
  };
  const [width, setWidth] = useState(readSideWidth);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const resize = (w: number, save = false) => {
    const v = sideWidth(w);
    setWidth(v);
    if (save) saveSideWidth(v);
  };
  return (
    <nav aria-label="Sessions" style={{ "--side-w": `${width}px` } as React.CSSProperties} className="relative flex h-full w-full shrink-0 flex-col bg-surface pt-[env(safe-area-inset-top)] md:w-[var(--side-w)] md:border-r md:border-line">
      {/* La largeur se tire au bord, comme dans l'app Claude ; un double clic la remet ; les flèches la règlent au clavier. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Largeur de la liste des sessions"
        aria-valuemin={SIDE_MIN}
        aria-valuemax={SIDE_MAX}
        aria-valuenow={width}
        tabIndex={0}
        title="Tirer pour élargir ; double clic pour revenir"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: width };
        }}
        onPointerMove={(e) => drag.current && resize(drag.current.w + e.clientX - drag.current.x)}
        onPointerUp={(e) => {
          if (drag.current) resize(drag.current.w + e.clientX - drag.current.x, true);
          drag.current = null;
        }}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => resize(SIDE_DEFAULT, true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            resize(width + (e.key === "ArrowRight" ? 16 : -16), true);
          }
        }}
        className="absolute inset-y-0 -right-1 z-20 hidden w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-accent after:opacity-0 after:transition-opacity hover:after:opacity-60 focus-visible:outline-none focus-visible:after:opacity-100 md:block"
      />
      {/* Au téléphone : la liste est l'accueil, comme l'app Claude — un grand titre, deux boutons ronds. */}
      <div className="bar flex items-center justify-between px-3 pt-3 md:hidden">
        <span title={connected ? "Relié au service" : "Service injoignable"} className={`ml-2 h-2.5 w-2.5 rounded-full ${connected ? "bg-ok" : "dot-live bg-bad"}`} />
        <div className="flex items-center rounded-full border border-line bg-raised shadow-sm">
          {/* La consommation, dès l'accueil : pas besoin d'ouvrir une session pour la voir. */}
          <UsageGauge />
          {tab !== "pages" && tab !== "atelier" && <RangementMenu className="h-11 w-11 rounded-full text-ink" />}
          <button onClick={onSearch} {...aide("rechercher")} aria-label="Rechercher" className="grid h-11 w-11 place-items-center rounded-full text-ink">
            <Glyph d="M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3" size={20} />
          </button>
          <BoutonAide className="h-11 px-2.5 rounded-full text-ink" />
          <button onClick={() => set({ sheet: "settings" })} {...aide("reglages")} aria-label="Réglages" className="grid h-11 w-11 place-items-center rounded-full text-ink">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
              <circle cx="4.5" cy="10" r="1.5" fill="currentColor" />
              <circle cx="10" cy="10" r="1.5" fill="currentColor" />
              <circle cx="15.5" cy="10" r="1.5" fill="currentColor" />
            </svg>
          </button>
        </div>
      </div>
      {/* L'Atelier porte son titre dans sa page, qui défile avec elle : un second au-dessus le répétait. */}
      {(tab !== "atelier" || poste) && <h1 className="px-5 pt-4 pb-1 text-3xl font-medium tracking-tight md:hidden">{TAB_NAME[tab]}</h1>}

      {/* Sur grand écran, comme l'app Claude : le nom, puis les onglets en petite pilule d'icônes (leur nom au survol). Au téléphone, en bas de l'écran. */}
      <div className="hidden min-w-0 items-center gap-2 overflow-hidden px-3.5 pt-4 pb-2 md:flex">
        <span className="shrink-0">
          <HudWord logo={logo} height={22} />
        </span>
        <div role="tablist" aria-label="Onglets" className="ml-auto flex shrink-0 rounded-lg border border-line/60 bg-bg/70 p-0.5">
          {ONGLETS_TRAVAIL.map((t) => (
            <button
              key={t}
              {...cibleOnglet(t)}
              role="tab"
              aria-selected={tab === t}
              aria-label={TAB_NAME[t]}
              title={TAB_NAME[t]}
              onClick={() => set({ tab: t })}
              className={`grid h-6 w-8 place-items-center rounded-md transition-all ${
                tab === t
                  ? "border border-transparent bg-accent/22 text-accent-text"
                  : "border border-transparent text-muted hover:text-ink"
              }`}
            >
              <TabIcon t={t} size={15} />
            </button>
          ))}
        </div>
        {!poste && <UsageGauge className="-mr-1 shrink-0 hover:bg-hover" />}
      </div>
      {chat && <EnTeteConversations />}
      <div className="hidden min-w-0 overflow-hidden px-2 pb-2 md:block">
        {/* Bascule Local (ce PC) ↔ Remote Control (poste HUD distant) ; les conversations disent leur poste en tête. */}
        {!chat && (() => {
          const activeHost = remoteHosts.find((h) => h.id === activeHostId) ?? null;
          const primaryRemote = activeHost ?? remoteHosts[0] ?? null;
          return (
            <div className="mb-2 flex items-center gap-1 rounded-xl border border-line/70 bg-bg/70 p-0.5">
              <button
                type="button"
                onClick={() => activeHostId && void switchHost(null)}
                aria-pressed={!activeHostId}
                className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-medium transition-all ${
                  !activeHostId
                    ? "border border-transparent bg-sel text-accent-text"
                    : "border border-transparent text-muted hover:text-ink"
                }`}
              >
                <span className="truncate">Local</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (primaryRemote) void switchHost(primaryRemote.id);
                  else set({ sheet: "settings_remote" });
                }}
                aria-pressed={Boolean(activeHostId)}
                title={primaryRemote ? `Piloter ${primaryRemote.name} (${primaryRemote.url})` : "Configurer un poste HUD distant"}
                className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-medium transition-all ${
                  activeHostId
                    ? "border border-transparent bg-sel text-accent-text"
                    : "border border-transparent text-muted hover:text-ink"
                }`}
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${poste ? (poste.etat === "connexion" ? "bg-muted" : "bg-bad") : activeHostId ? "bg-accent" : primaryRemote ? "bg-muted/50" : "bg-muted/40"}`} />
                <span className="truncate">{primaryRemote ? primaryRemote.name : "Remote"}</span>
              </button>
              <button
                type="button"
                onClick={() => set({ sheet: "settings_remote" })}
                title="Gérer les postes distants"
                aria-label="Gérer les postes distants"
                className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"
              >
                <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
                  <path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          );
        })()}
        {tab === "atelier" ? null : tab !== "pages" ? (
          <div className="flex min-w-0 items-center gap-0.5">
            <button data-aide="nouvelle-session" onClick={() => start(chat)} disabled={Boolean(poste)} className={`${ACTION} disabled:pointer-events-none disabled:opacity-50`}>
              {/* Le crayon dans un carré de l'app Claude. */}
              <Glyph d="M13.5 8.5v3.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V4A1.5 1.5 0 0 1 4 2.5h3.5M11.8 2.2l2 2L8.6 9.4l-2.6.6.6-2.6z" plain />
              <span className="min-w-0 truncate">{chat ? "Nouvelle conversation" : "Nouvelle session"}</span>
            </button>
            <button
              type="button"
              onClick={onSearch}
              {...aide("rechercher")}
              title="Rechercher (Ctrl+K)"
              aria-label="Rechercher (Ctrl+K)"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
                <path d="M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {/* Ranger la liste, comme le bouton à trois traits de l'app Claude. */}
            <RangementMenu className="h-9 w-9 shrink-0" />
          </div>
        ) : (
          <button onClick={onSearch} className={ACTION} {...aide("rechercher")}>
            <Glyph d="M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3" />
            <span className="min-w-0 truncate">Rechercher</span>
            <kbd className="ml-auto shrink-0 font-mono text-2xs text-muted">Ctrl K</kbd>
          </button>
        )}
        {/* Toujours ici, sous « Nouvelle session » : l'humain y tient (28/12), même si l'Atelier sait aussi en créer un. */}
        {tab === "code" && (
          <button onClick={() => set({ sheet: "create_agent" })} data-aide="creer-agent" disabled={Boolean(poste)} className={`${ACTION} disabled:pointer-events-none disabled:opacity-50`}>
            <Glyph d="M8 3.5v9M3.5 8h9" />
            <span className="min-w-0 truncate">Créer agent / équipe</span>
          </button>
        )}
      </div>
      {poste ? (
        <div className="min-h-0 flex-1 max-md:hidden" />
      ) : tab === "pages" ? (
        <Pages />
      ) : tab === "atelier" ? (
        <AtelierSommaire />
      ) : (
      <Glissement cle={suivisCle} main={mainListe} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-md:pb-48">
        <QuotaResumeBanner />
        {suivis.length > 0 && (() => {
          const ferme = collapsed.includes(SUIVI_CLE);
          const { montres, caches } = more.includes(SUIVI_CLE) ? { montres: suivis, caches: 0 } : repliSuivi(suivis, suiviEtats, [activeId, splitId]);
          const attendent = suivis.filter((id) => attendHumain(suiviEtats[id]!)).length;
          return (
            // Sans bloc : ce sont ses cartes, ceux qui attendent l'humain, qui la détachent des sections (Designer, 29/12, variante D).
            <section data-section="À suivre" className="mb-[18px]">
              <button onClick={() => toggleGroup(SUIVI_CLE)} {...aide("a-suivre")} aria-expanded={!ferme} className="flex min-h-8 w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[15px] leading-5 font-semibold text-ink max-md:text-[17px] transition-colors hover:bg-hover">
                <span className="truncate">À suivre</span>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${ferme ? "-rotate-90" : ""}`}>
                  <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {attendent > 0 ? (
                  <span className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--accent)_16%,var(--raised))] px-1.5 text-2xs font-semibold text-accent-text tabular-nums" role="img" aria-label={attendent > 1 ? `${attendent} agents t'attendent` : "un agent t'attend"}>
                    {attendent}
                  </span>
                ) : (
                  <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{suivis.length}</span>
                )}
              </button>
              {!ferme && (
                <div className="mt-1.5 flex flex-col items-stretch gap-1.5">
                  {montres.map((id) => row({ s: sessions[id]!, label: rowLabel(sessions[id]!, projects) }, { suivi: { etat: suiviEtats[id]!, section: origine(sessions[id]!, sections, projects) } }))}
                  {(caches > 0 || more.includes(SUIVI_CLE)) && (
                    <button onClick={() => setMore(caches > 0 ? [...more, SUIVI_CLE] : more.filter((k) => k !== SUIVI_CLE))} className="ml-[27px] self-start rounded-md px-2 py-0.5 text-2xs text-muted hover:bg-hover hover:text-ink max-md:min-h-11">
                      {caches > 0 ? `Afficher plus (${caches})` : "Afficher moins"}
                    </button>
                  )}
                </div>
              )}
            </section>
          );
        })()}
        {suivis.length === 0 && groups.length === 0 && chats.length === 0 && pinned.length === 0 && shelved.length === 0 && ranged.every((x) => x.rows.length === 0) && (
          <p className="px-3 py-6 text-sm text-muted">{chat ? "Aucune conversation pour l'instant. Une conversation ne touche à aucun projet : l'agent répond, et n'écrit que ses propres pages." : "Aucune session pour l'instant."}</p>
        )}
        {pinned.length > 0 && (
          // Pas de titre : le double chevron le dit, et chacun porte à droite sa vraie section.
          <section className="mb-3" aria-label="Gardés en haut">
            {pinned.map((r) => row(r, { section: r.s.kind === "chat" ? undefined : origine(r.s, sections, projects) }))}
          </section>
        )}
        {chats.length > 0 && (
          <section className="mb-3">
            {pinned.length > 0 && <h2 className={SECTION}>Récentes</h2>}
            {chats.map((r) => row(r))}
          </section>
        )}
        {/* Les sections, en blocs étagés subtils quand elles sont ouvertes, compactes quand repliées. */}
        {ranged.map(({ sec, rows, tous }) => {
          if (tous.length === 0) return null; // une section vide ne prend pas de place (elle se gère dans les réglages)
          // Tous ses agents sont « à suivre » : elle garde son en-tête, avec 0. Repliée, elle dit encore que l'un d'eux attend.
          const state = rowsState(tous);
          return (
            <section
              key={sec.id}
              className={`${sec.collapsed ? "mb-1" : "mb-2.5 rounded-xl border border-line/70 bg-raised/55 p-1"} ${over === "sec:" + sec.id ? LIT : ""}`}
              data-section={sec.name}
              {...zone("sec:" + sec.id, DRAG_SESSION, dropSession({ kind: "section", id: sec.id }))}
            >
              {/* L'en-tête se glisse sur une autre section pour échanger leur place. */}
              <button
                onClick={() => toggleSection(sec.id)}
                aria-expanded={!sec.collapsed}
                draggable
                onDragStart={(e) => (e.dataTransfer.setData(DRAG_SECTION, sec.id), (e.dataTransfer.effectAllowed = "move"))}
                onDragEnd={() => setOver(null)}
                {...zone("head:" + sec.id, DRAG_SECTION, dropSection(sec.id))}
                title="Glisser pour changer l'ordre des sections ; y lâcher une session pour l'y ranger"
                className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-hover hover:text-ink ${sec.collapsed ? "text-muted" : "text-ink/80"} ${over === "head:" + sec.id ? "ring-1 ring-live/60" : ""}`}
              >
                <span className="truncate">{sec.name}</span>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${sec.collapsed ? "-rotate-90" : ""}`}>
                  <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {sec.collapsed && state !== "idle" ? (
                  <span className={`ml-auto h-2 w-2 shrink-0 rounded-full ${state === "waiting" ? "bg-accent" : "dot-live bg-muted"}`} aria-label={state === "waiting" ? "une session t'attend" : "une session travaille"} />
                ) : (
                  <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{rows.length}</span>
                )}
              </button>
              {!sec.collapsed && rows.length > 0 && <div className="mt-0.5">{folded("s:" + sec.id, rows)}</div>}
            </section>
          );
        })}
        <div className={over === "recents" ? LIT : ""} {...zone("recents", DRAG_SESSION, dropSession({ kind: "recents" }))}>
        {ranged.some((x) => x.rows.length > 0) && (groups.length > 0 || dragging) && <h2 className={SECTION}>Récents{dragging && groups.length === 0 ? " — lâcher ici pour sortir de la section" : ""}</h2>}
        {groups.map((g) => {
          // Sans groupes : une seule liste, sans en-tête.
          if (!g.name) return <section key="tout" className="mb-3">{folded("g:", g.rows)}</section>;
          const closed = collapsed.includes(g.name);
          const state = g.etat;
          return (
            <section key={g.name} className={closed ? "mb-1" : "mb-2.5 rounded-xl border border-line/70 bg-raised/55 p-1"}>
              <button onClick={() => toggleGroup(g.name)} aria-expanded={!closed} className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-hover hover:text-ink ${closed ? "text-muted" : "text-ink/80"}`}>
                <span className="truncate">{g.name}</span>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${closed ? "-rotate-90" : ""}`}>
                  <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {/* Replié, le groupe dit quand même que quelqu'un y attend ou y travaille. */}
                {closed && state !== "idle" ? (
                  <span className={`ml-auto h-2 w-2 shrink-0 rounded-full ${state === "waiting" ? "bg-accent" : "dot-live bg-muted"}`} aria-label={state === "waiting" ? "une session t'attend" : "une session travaille"} />
                ) : (
                  <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{g.rows.length}</span>
                )}
              </button>
              {!closed && g.rows.length > 0 && <div className="mt-0.5">{folded("g:" + g.name, g.rows)}</div>}
            </section>
          );
        })}
        </div>
        {/* Les sessions rangées : hors de vue tant qu'on ne les demande pas. */}
        {shelved.length > 0 && (
          <section className={shelf ? "mb-2.5 rounded-xl border border-line/60 bg-raised/40 p-1" : "mb-1"}>
            <button onClick={() => setShelf(!shelf)} aria-expanded={shelf} className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-hover hover:text-ink ${shelf ? "text-ink/75" : "text-muted"}`}>
              <span className="truncate">Archives</span>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${shelf ? "" : "-rotate-90"}`}>
                <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{shelved.length}</span>
            </button>
            {shelf && <div className="mt-0.5">{shelved.map((r) => row(r, { beside: false }))}</div>}
          </section>
        )}
      </Glissement>
      )}
      <LigneConversations icone={<TabIcon t="chat" size={16} />} />
      <div className="hidden items-center gap-1 border-t border-line px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-meta text-muted md:flex">
        {/* La ligne du compte, comme au pied de l'app Claude : le service, son état, et les réglages. */}
        <button data-aide="reglages" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-hover hover:text-ink" onClick={() => set({ sheet: "settings" })} title="Paramètres de HUD (Ctrl+,)" aria-label={`Paramètres de HUD — service ${poste ? "non relié" : connected ? "relié" : "injoignable"}`}>
          {/* La marque quand le service répond ; une pastille rouge qui bat quand il ne répond plus. */}
          {connected || poste ? <img src={`/logo/hud-${logo}-icone-petite.svg?v=${ICONES_V}`} alt="" width={24} height={24} className="h-6 w-6 shrink-0" /> : <span className="dot-live h-6 w-6 shrink-0 rounded-full bg-bad" aria-hidden />}
          <span className="min-w-0 truncate text-ink">HUD</span>
          <span className="shrink-0">· {poste ? (poste.etat === "connexion" ? "connexion" : "non relié") : connected ? "relié" : "injoignable"}</span>
          <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden className="ml-auto shrink-0 text-muted">
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.9" />
          </svg>
        </button>
        {push !== null && (
          <button className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-hover hover:text-ink ${push === "on" ? "text-ink" : ""}`} onClick={() => void togglePush()} aria-pressed={push === "on"} aria-label={pushTitle} title={pushTitle}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 11.5h8l-1-1.6V7a3 3 0 0 0-6 0v2.9zM6.8 13.3a1.3 1.3 0 0 0 2.4 0" fill={push === "on" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
              {push !== "on" && <path d="M3 3l10 10" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />}
            </svg>
          </button>
        )}
      </div>
      {tab !== "pages" && tab !== "atelier" && <StartBar chat={chat} />}
      <TabBar />
      {attaching && <AttachDialog s={attaching} onClose={() => setAttaching(null)} />}
    </nav>
  );
}

/** L'identifiant sous lequel l'aide éclaire un onglet. */
const cibleOnglet = (t: Tab) => (t === "chat" ? aide("conversations") : t === "atelier" ? aide("atelier") : {});
const TAB_NAME: Record<Tab, string> = { code: "Code", chat: "Conversations", pages: "Pages", atelier: "Atelier" };
/**
 * Les icônes des onglets, pleines comme celles de l'app Claude (grille de 24) :
 * le code dans un carré, une bulle, deux pages l'une sur l'autre. Les creux sont
 * de vrais trous (masques) : l'icône se pose sur n'importe quel fond.
 */
function TabIcon({ t, size = 24 }: { t: Tab; size?: number }) {
  const m = "onglet-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      {t === "code" && (
        <>
          <mask id={m}>
            <rect width="24" height="24" fill="white" />
            <path d="M10.2 9.2 7.4 12l2.8 2.8M13.8 9.2l2.8 2.8-2.8 2.8" fill="none" stroke="black" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </mask>
          <rect x="2.5" y="4" width="19" height="16" rx="4.5" fill="currentColor" mask={`url(#${m})`} />
        </>
      )}
      {t === "chat" && (
        <>
          <mask id={m}>
            <rect width="24" height="24" fill="white" />
            <path d="M9.6 3.4c3.9 0 7 2.6 7 5.9 0 3.2-3.1 5.8-7 5.8-.8 0-1.6-.1-2.3-.33L3.6 16.3l1-2.8C3.6 12.4 2.6 11 2.6 9.3c0-3.3 3.1-5.9 7-5.9z" fill="black" stroke="black" strokeWidth="3.2" strokeLinejoin="round" />
          </mask>
          {/* Deux bulles : la seconde, derrière, échancrée par la première. */}
          <path d="M15.6 8.6c3.3 0 5.9 2.2 5.9 4.9 0 1.4-.7 2.6-1.7 3.5l.8 2.5-3.2-1.2c-.6.17-1.2.25-1.8.25-3.3 0-5.9-2.2-5.9-5 0-2.7 2.6-4.9 5.9-4.9z" fill="currentColor" mask={`url(#${m})`} />
          <path d="M9.6 3.4c3.9 0 7 2.6 7 5.9 0 3.2-3.1 5.8-7 5.8-.8 0-1.6-.1-2.3-.33L3.6 16.3l1-2.8C3.6 12.4 2.6 11 2.6 9.3c0-3.3 3.1-5.9 7-5.9z" fill="currentColor" />
        </>
      )}
      {t === "pages" && (
        <>
          <mask id={m}>
            <rect width="24" height="24" fill="white" />
            <rect x="3.5" y="6.5" width="12" height="15" rx="2.6" fill="black" stroke="black" strokeWidth="3" transform="rotate(-8 9.5 14)" />
          </mask>
          {/* Deux pages : celle de derrière, inclinée, échancrée par celle de devant. */}
          <rect x="8.5" y="2.5" width="12" height="15" rx="2.6" fill="currentColor" transform="rotate(8 14.5 10)" mask={`url(#${m})`} />
          <rect x="3.5" y="6.5" width="12" height="15" rx="2.6" fill="currentColor" transform="rotate(-8 9.5 14)" />
        </>
      )}
      {/* La clé de l'atelier (Designer, 28/12), du même poids que les trois autres. */}
      {t === "atelier" && (
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/**
 * Au téléphone, en bas de l'écran : les trois onglets de travail, un trait, puis
 * les conversations ; l'icône et son nom dessous, l'onglet ouvert en ambre (Designer, 28/12).
 */
function TabBar() {
  const { tab, set } = usePick("tab", "set");
  return (
    <div role="tablist" aria-label="Onglets" className="absolute inset-x-0 bottom-0 z-10 grid grid-cols-[1fr_1fr_1fr_14px_1.25fr] border-t border-line bg-surface px-1.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
      {[...ONGLETS_TRAVAIL, "chat" as const].map((t) => (
        <Fragment key={t}>
          {t === "chat" && <span aria-hidden className="h-[30px] w-px self-center justify-self-center bg-line" />}
          <button
            {...cibleOnglet(t)}
            role="tab"
            aria-selected={tab === t}
            aria-label={TAB_NAME[t]}
            title={TAB_NAME[t]}
            onClick={() => set({ tab: t })}
            className={`flex min-w-0 flex-col items-center gap-[3px] text-[11px] font-medium transition-colors ${tab === t ? "text-accent-text" : "text-muted active:text-ink"}`}
          >
            <TabIcon t={t} size={22} />
            <span className="max-w-full truncate">{TAB_NAME[t]}</span>
          </button>
        </Fragment>
      ))}
    </div>
  );
}

/** L'onglet « Pages » : les pages écrites par les agents, regroupées par projet / sous-projet, les plus récentes d'abord. */
function Pages() {
  const { pages, pagesPartielles, loadPages, sessions, openPage, activeId, viewing, projects } = usePick("pages", "pagesPartielles", "loadPages", "sessions", "openPage", "activeId", "viewing", "projects");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  // La liste se relit à l'ouverture de l'onglet et à chaque fin de tour d'un agent.
  const beat = useMemo(() => Object.values(sessions).map((s) => s.status).join(), [sessions]);
  useEffect(() => void loadPages(), [loadPages, beat]);
  // Le service range encore les anciennes sessions : on relit jusqu'à ce que la liste soit complète.
  useEffect(() => {
    if (!pagesPartielles) return;
    const t = setInterval(() => void loadPages(), 3000);
    return () => clearInterval(t);
  }, [pagesPartielles, loadPages]);
  const groups = useMemo(() => (pages ? groupPages(pages, sessions, projects) : []), [pages, sessions, projects]);
  if (pages === null) return <p className="px-5 py-6 text-sm text-muted">Lecture…</p>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-md:pb-24">
      {pagesPartielles && <p className="px-3 py-2 text-xs text-muted">HUD range encore les anciennes sessions : la liste se complète.</p>}
      {pages.length === 0 && !pagesPartielles && <p className="px-3 py-6 text-sm text-muted">Aucune page pour l'instant. Quand un agent écrit une page HTML ou un artefact, elle apparaît ici, et s'ouvre sans quitter HUD.</p>}
      {groups.map((g) => {
        const isClosed = Boolean(closed[g.id]);
        return (
          <section key={g.id} className={isClosed ? "mb-1" : "mb-2.5 rounded-xl border border-line/70 bg-raised/55 p-1"}>
            <button
              type="button"
              onClick={() => setClosed((c) => ({ ...c, [g.id]: !c[g.id] }))}
              aria-expanded={!isClosed}
              className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-hover hover:text-ink ${isClosed ? "text-muted" : "text-ink/80"}`}
            >
              <span className="truncate">{g.label}</span>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${isClosed ? "-rotate-90" : ""}`}>
                <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{g.pages.length}</span>
            </button>
            {!isClosed && (
              <div className="space-y-0.5">
                {g.pages.map((p) => {
                  const open = activeId === p.sessionId && viewing === p.path;
                  return (
                    <button
                      key={p.sessionId + p.path}
                      onClick={() => openPage(p.sessionId, p.path)}
                      aria-current={open ? "true" : undefined}
                      className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left active:bg-sel ${open ? "md:bg-sel" : "md:hover:bg-hover"}`}
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line bg-raised text-muted">
                        <TabIcon t="pages" size={14} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm max-md:text-base">{p.title ?? p.name}</span>
                        <span className="block truncate text-2xs text-muted max-md:text-xs" title={p.path}>
                          {[p.title ? p.name : null, when(p.updatedAt)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

const SECTION = "px-3 py-1.5 text-meta text-muted max-md:px-3 max-md:pt-4 max-md:pb-1";

/**
 * Au téléphone, au-dessus des onglets : écrire ici démarre tout de suite une
 * session (avec l'agent et le dossier de la dernière fois) ou une conversation ;
 * « + » ouvre l'écran où choisir.
 */
function StartBar({ chat }: { chat: boolean }) {
  const { start, send, projects, draftCwd, providers, draftProvider } = usePick("start", "send", "projects", "draftCwd", "providers", "draftProvider");
  const [text, setText] = useState("");
  const where = chat ? null : (projects.find((p) => p.path === draftCwd)?.name ?? null);
  const who = providers.find((p) => p.id === draftProvider)?.name ?? null;
  const label = chat ? "Nouvelle conversation" : "Démarrer une session";
  const { aucun } = useServices();
  const go = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    start(chat);
    void send(t);
  };
  return (
    // Le bouton plein repose sur un fond opaque, jusque sous la barre du bas : la liste ne se lit pas au travers.
    <div className={`pointer-events-none absolute inset-x-0 px-3 md:hidden ${aucun ? "bottom-0 bg-surface pt-3 pb-[calc(4rem+max(0.5rem,env(safe-area-inset-bottom)))]" : "bottom-[calc(3.25rem+max(0.5rem,env(safe-area-inset-bottom)))] bg-gradient-to-t from-surface from-60% to-transparent pt-8 pb-3"}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        className={`pointer-events-auto flex items-center gap-1.5 rounded-full border border-line bg-raised p-1.5 shadow-lg ${aucun ? "hidden" : ""}`}
      >
        <button type="button" {...aide("nouvelle-session")} onClick={() => start(chat)} aria-label={chat ? "Nouvelle conversation : choisir l'agent" : "Nouvelle session : choisir l'agent et le dossier"} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface text-ink">
          <Glyph d="M8 3.5v9M3.5 8h9" size={20} />
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          enterKeyHint="send"
          aria-label={label}
          placeholder={where ? `${label} · ${where}` : label}
          title={who ? (where ? `${who}, dans ${where}` : who) : undefined}
          className="sans-contour min-w-0 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted"
        />
        <button type="submit" disabled={!text.trim()} aria-label="Démarrer" className="hud-btn-neon-round grid h-11 w-11 shrink-0 place-items-center rounded-full">
          <Glyph d="M8 12.5v-9M4.5 7 8 3.5 11.5 7" size={20} plain />
        </button>
      </form>
      {/* Personne pour prendre la demande : la barre mène aux cartes de connexion. */}
      {aucun && (
        <button type="button" onClick={() => start(chat)} className="pointer-events-auto min-h-12 w-full rounded-full bg-ink px-5 text-base font-medium text-bg shadow-lg">
          Connecter un service
        </button>
      )}
    </div>
  );
}

function Glyph({ d, size = 16, plain = false }: { d: string; size?: number; plain?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className={`shrink-0 ${plain ? "" : "text-muted"}`}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Pastille devant le nom d'un agent (façon Claude) :
 * rien au repos déjà lu, gris animé en cours de travail, bleu terminé (non lu), orange en attente de question/autorisation, rouge en erreur.
 */
function StatusDot({ s, fresh = false }: { s: SessionSummary; fresh?: boolean }) {
  const kind = sessionDot(s, fresh);
  const bgKind = s.tasks?.some((t) => t.kind !== "serve") ? "task" : s.tasks?.length ? "serve" : null;
  if (bgKind && kind !== "waiting")
    return (
      <span className="flex shrink-0 items-center gap-1">
        <ActivityGlyph kind={bgKind} />
        {kind === "running" && <ActivityGlyph kind={s.doing ?? "think"} />}
        {kind === "done" && <span className="h-2 w-2 rounded-full bg-live" role="img" aria-label="terminé, non lu" title="Terminé · pas encore lu" />}
      </span>
    );
  if (!kind) return null;
  if (kind === "waiting") {
    return <span className="h-2 w-2 shrink-0 rounded-full bg-accent" role="img" aria-label={STATUS[s.status] || "attend une réponse"} title={STATUS[s.status] || "Attend une réponse"} />;
  }
  if (kind === "running") return <ActivityGlyph kind={s.doing ?? "think"} />;
  if (kind === "done") {
    return <span className="h-2 w-2 shrink-0 rounded-full bg-live" role="img" aria-label="terminé, non lu" title="Terminé · pas encore lu" />;
  }
  return <span className="h-2 w-2 shrink-0 rounded-full bg-bad" role="img" aria-label="erreur" title="Erreur" />;
}

/** Micro-glyphe du moteur IA à droite de chaque agent. */
function StateIcon({ s }: { s: SessionSummary }) {
  return (
    <span title={NOM[s.provider]} className="hidden shrink-0 items-center opacity-80 md:inline-flex">
      <Marque service={s.provider} />
    </span>
  );
}

/** Rattache une session sous une autre, ou l'en détache ; un refus du service se dit en clair. */
async function attach(id: string, parentId: string | null): Promise<void> {
  const st = useStore.getState();
  const e = await st.place(id, { parentId });
  if (e) st.set({ notice: e });
}

/**
 * Choisir la session mère : toutes les sessions de code, de n'importe quel agent,
 * sauf elle-même et ses descendantes (le service le refuserait). Une fois
 * rattachées, elles se voient par leurs outils « cockpit » et s'écrivent.
 */
function AttachDialog({ s, onClose }: { s: SessionSummary; onClose: () => void }) {
  const { sessions, projects } = usePick("sessions", "projects");
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const options = useMemo(() => {
    const all = Object.values(sessions);
    const below = new Set<string>([s.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const x of all) if (x.parentId && below.has(x.parentId) && !below.has(x.id)) (below.add(x.id), (grew = true));
    }
    const n = q.trim().toLowerCase();
    return all
      .filter((x) => x.kind !== "chat" && !x.archived && !below.has(x.id) && x.id !== s.parentId)
      .map((x) => ({ x, label: rowLabel(x, projects) }))
      .filter(({ x, label }) => !n || (label + " " + x.title + " " + PROVIDER[x.provider].name).toLowerCase().includes(n))
      .sort((a, b) => b.x.updatedAt - a.x.updatedAt);
  }, [sessions, projects, s, q]);
  useEffect(() => setI(0), [q]);
  const pick = (k: number) => {
    const o = options[k];
    if (!o) return;
    onClose();
    void attach(s.id, o.x.id);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-label="Rattacher à une session" className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-raised shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <p className="border-b border-line px-4 pt-3 pb-2 text-meta text-muted">
          Rattacher <span className="text-ink">{s.title}</span> ({PROVIDER[s.provider].name}) sous une autre session. Elles deviennent mère et fille, et peuvent s'écrire, même d'un agent à l'autre.
        </p>
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") (e.preventDefault(), setI((x) => Math.min(options.length - 1, x + 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setI((x) => Math.max(0, x - 1)));
            else if (e.key === "Enter") pick(i);
          }}
          placeholder="Chercher la session mère…"
          aria-label="Chercher la session mère"
          className="w-full border-b border-line bg-transparent px-4 py-3 outline-none placeholder:text-muted"
        />
        <ul className="max-h-80 overflow-x-hidden overflow-y-auto p-1.5">
          {options.length === 0 && <li className="px-3 py-3 text-sm text-muted">Aucune session à qui la rattacher.</li>}
          {options.map(({ x, label }, k) => (
            <li key={x.id}>
              <button onClick={() => pick(k)} onMouseEnter={() => setI(k)} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm ${k === i ? "bg-surface" : ""}`}>
                <Marque service={x.provider} />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                <span className="max-w-[45%] shrink-0 truncate text-xs text-muted">{label === x.title ? PROVIDER[x.provider].name : `${x.title} · ${PROVIDER[x.provider].name}`}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Range une session dans une section, ou l'en sort ; un refus du service se dit en clair. */
async function move(id: string, sectionId: string | null): Promise<void> {
  const st = useStore.getState();
  const e = await st.place(id, { sectionId });
  if (e) st.set({ notice: e });
}

const TREE_STEP = 16;
const TREE_GUTTER = 18;

/** Graphe Git néon : nœud anneau sur le parent + courbes nettes en gouttière dédiée, illuminé en ambre au survol ou à l'ouverture. */
function TreeBranches({ tree, lit }: { tree: TreeMeta; lit: boolean }) {
  if (tree.depth === 0 && !tree.hasChildren) return null;
  const xOf = (col: number) => col * TREE_STEP + 12;
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-y-0 left-0 transition-[color,filter] duration-150 ${
        lit ? "text-accent" : "text-muted/40"
      }`}
    >
      {/* Rails verticaux des colonnes ancêtres qui continuent sous cette ligne */}
      {tree.rails.map((keep, col) =>
        keep ? <span key={col} style={{ left: xOf(col) - 0.65 }} className="absolute inset-y-0 w-[1.3px] bg-current" /> : null,
      )}
      {/* Branche propre de cette ligne (courbe nette + point plein) */}
      {tree.depth > 0 && (
        <>
          {!tree.isLast && <span style={{ left: xOf(tree.depth - 1) - 0.65 }} className="absolute inset-y-0 w-[1.3px] bg-current" />}
          <svg
            width="24"
            height="28"
            viewBox="0 0 24 28"
            style={{ left: xOf(tree.depth - 1) - 0.65 }}
            className="absolute top-0 hidden overflow-visible md:block"
          >
            <path d="M 0.65 0 L 0.65 8 Q 0.65 14 7 14 L 17.5 14" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="19.5" cy="14" r="2.2" fill="currentColor" />
          </svg>
          <svg
            width="24"
            height="36"
            viewBox="0 0 24 36"
            style={{ left: xOf(tree.depth - 1) - 0.65 }}
            className="absolute top-0 overflow-visible md:hidden"
          >
            <path d="M 0.65 0 L 0.65 14 Q 0.65 21 7 21 L 17.5 21" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="19.5" cy="21" r="2.3" fill="currentColor" />
          </svg>
        </>
      )}
      {/* Nœud anneau du parent + tronc descendant dans la gouttière dédiée (zéro chevauchement avec le sous-titre) */}
      {tree.hasChildren && (
        <>
          <span
            style={{ left: xOf(tree.depth) - 4 }}
            className="absolute top-[16px] z-10 h-2 w-2 rounded-full border-[1.6px] border-current bg-raised md:top-[10px]"
          />
          <span
            style={{ left: xOf(tree.depth) - 0.65 }}
            className="absolute top-[24px] bottom-0 w-[1.3px] bg-current md:top-[18px]"
          />
        </>
      )}
    </span>
  );
}

function SessionRow({ s, label, depth = 0, tree, familyLit = false, onFamilyHover, active, side, fresh = false, meta = true, suivi, section, drag, dropPos = null, held = false, picked = false, onOpen, onAttach, onBeside, onRemove }: { s: SessionSummary; label: string; depth?: number; tree?: TreeMeta; familyLit?: boolean; onFamilyHover?: (id: string | null) => void; active: boolean; side: boolean; fresh?: boolean; meta?: boolean; suivi?: { etat: Etat; section: string }; section?: string; drag?: React.HTMLAttributes<HTMLDivElement> & { draggable?: boolean }; dropPos?: "before" | "inside" | "after" | null; held?: boolean; picked?: boolean; onOpen: (e?: React.MouseEvent) => void; onAttach?: () => void; onBeside: (() => void) | null; onRemove: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(s.title);
  const statusBadges = useStore((st) => st.agentPrefs.statusBadges);
  const waiting = s.status === "waiting_permission" || s.status === "waiting_question";
  const hasDot = sessionDot(s, fresh) !== null;
  const said = statusBadges ? STATUS[s.status] : "";
  // Nommée par son titre (conversation, session rangée) : dessous, le dernier message plutôt que le titre redit.
  const named = s.kind === "chat" || label === s.title;
  const sub = said || (named ? s.preview : s.title);
  const d = tree ? tree.depth : Math.min(depth, 4);
  const inFamily = Boolean(tree && (tree.depth > 0 || tree.hasChildren));
  const indentPx = inFamily ? d * TREE_STEP + TREE_GUTTER : d ? d * TREE_STEP + 9 : 0;
  const startRename = () => {
    setDraftTitle(s.title);
    setRenaming(true);
  };
  const commitRename = () => {
    const next = draftTitle.trim();
    setRenaming(false);
    if (next && next !== s.title) void useStore.getState().rename(s.id, next);
  };
  // « À suivre » : qui attend l'humain est une carte, qui travaille une ligne nue ; même contour, rien ne bouge de l'une à l'autre.
  const carte = suivi && attendHumain(suivi.etat);
  const CARTE = "bg-[color-mix(in_srgb,var(--accent)_4%,var(--raised))]";
  const fond = dropPos === "inside" ? "bg-accent/12" : picked ? "bg-sel" : active ? `${carte ? CARTE : ""} md:bg-sel` : side ? "bg-sel/70" : carte ? `${CARTE} md:hover:bg-[color-mix(in_srgb,var(--accent)_8%,var(--raised))]` : "md:hover:bg-hover";
  return (
    <div
      {...(renaming ? {} : drag)}
      onMouseEnter={onFamilyHover && tree?.familyId ? () => onFamilyHover(tree.familyId) : undefined}
      onMouseLeave={onFamilyHover && tree?.familyId ? () => onFamilyHover(null) : undefined}
      // Lâcher une session dessus : elle s'allume, et deviendra sa fille. Celle qu'on tient pâlit.
      title={drag && !renaming ? "Glisser haut/bas pour réordonner, au centre pour rattacher dessous" : undefined}
      className={`group relative ${suivi ? `rounded-xl border ${carte ? "border-line" : "border-transparent"}` : "rounded-md"} ${fond} ${held ? "opacity-50" : ""}`}
      style={indentPx ? { paddingLeft: `${indentPx}px` } : undefined}
      data-depth={depth || undefined}
      data-sid={s.id}
    >
      {dropPos === "before" && (
        <span aria-hidden className="pointer-events-none absolute inset-x-1.5 -top-px z-20 flex items-center">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="h-[2px] flex-1 rounded-full bg-accent" />
        </span>
      )}
      {dropPos === "after" && (
        <span aria-hidden className="pointer-events-none absolute inset-x-1.5 -bottom-px z-20 flex items-center">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="h-[2px] flex-1 rounded-full bg-accent" />
        </span>
      )}
      {tree && <TreeBranches tree={tree} lit={familyLit} />}
      {renaming ? (
        <div className="px-2 py-1">
          <input
            autoFocus
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setRenaming(false);
              }
            }}
            aria-label="Nouveau nom de la session"
            className="w-full rounded-md border border-muted/50 bg-bg px-2 py-0.5 text-[13px] text-ink outline-none"
          />
        </div>
      ) : (
        <>
          {/* Ctrl ou Cmd ajoute la ligne à la sélection, Maj prend toutes celles d'entre deux. */}
          <button
            onClick={(e) => onOpen(e)}
            onDoubleClick={(e) => {
              e.preventDefault();
              startRename();
            }}
            onMouseDown={(e) => e.shiftKey && e.preventDefault()}
            aria-current={active ? "true" : undefined}
            aria-pressed={picked || undefined}
            className={`block w-full rounded-[inherit] px-2.5 text-left active:bg-sel max-md:min-h-11 max-md:px-3 max-md:py-2.5 md:min-h-[28px] md:py-[5px] ${suivi ? "" : "max-md:pr-12 md:pr-14"}`}
          >
            {suivi && (
              <span className="flex items-center gap-2.5">
                <span className="grid w-3.5 shrink-0 place-items-center">
                  {suivi.etat === "lu" ? <Trait d={D.ok} taille={12} className="text-muted" /> : <StatusDot s={s} fresh={suivi.etat === "fini"} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate text-[13px] leading-snug max-md:text-base">{label}</span>
                    {s.pinned && <Garde />}
                  </span>
                  <span className="flex items-baseline gap-2 text-[11px] leading-tight max-md:text-sm">
                    <span className={`shrink-0 ${MOTS[suivi.etat].ton}`}>{MOTS[suivi.etat].texte}</span>
                    {/* La section d'origine se coupe la première, et laisse la place au « … » de la ligne survolée. */}
                    <span className={`ml-auto min-w-0 truncate text-muted md:group-focus-within:invisible md:group-hover:invisible ${active ? "md:invisible" : ""}`}>{suivi.section}</span>
                  </span>
                </span>
              </span>
            )}
            {!suivi && (
              <span className="flex items-center gap-2">
                <StatusDot s={s} fresh={fresh} />
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="min-w-0 truncate text-[13px] leading-snug max-md:text-base">{label}</span>
                  {s.pinned && <Garde />}
                  {section && <span className={`ml-auto max-w-[50%] shrink-0 truncate pl-2 text-[11px] text-muted max-md:text-sm md:group-focus-within:invisible md:group-hover:invisible ${active ? "md:invisible" : ""}`}>{section}</span>}
                </span>
              </span>
            )}
            {/* Sous le nom : ce que la session attend ; sinon son aperçu si présent et non vide. */}
            {!suivi && (meta || waiting) && sub && (
              <>
                <span className={`hidden truncate text-[11px] leading-tight md:block ${hasDot ? "pl-4" : ""} ${waiting ? "font-medium text-accent-text" : "text-muted/80"}`}>{sub}</span>
                <span className={`block truncate text-sm md:hidden ${hasDot ? "pl-4" : ""} ${waiting ? "font-medium text-accent-text" : "text-muted"}`}>{said || s.preview || (named ? "" : s.title)}</span>
              </>
            )}
          </button>
          <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 max-md:right-4">
            {!suivi && <StateIcon s={s} />}
          </span>
          {/* Le « … » de l'app Claude, sur la ligne survolée ou ouverte : renommer, à côté, garder en haut, archiver, supprimer. */}
          <span className={`absolute inset-y-0 ${suivi ? "right-1.5" : "right-7"} hidden items-center md:group-focus-within:flex md:group-hover:flex md:has-[[aria-expanded=true]]:flex ${active ? "md:flex" : ""}`}>
            <MoreMenu
              label={`Actions sur ${label} — ${s.title}`}
              className="grid h-6 w-6"
              items={[
                { label: "Renommer", icone: "renommer", run: startRename },
                ...(s.kind === "chat" ? [] : [{ label: "Réglages de l'agent…", icone: "reglages" as const, run: () => useStore.getState().set({ sheet: "agent", reglagesAgent: { cwd: s.cwd, partie: null } }) }]),
                ...(s.kind === "chat" ? [] : [entreeRedemarrer(s, label)]),
                ...(onBeside ? [{ label: side ? "Fermer la vue à côté" : "Ouvrir à côté", icone: side ? ("fermer" as const) : ("acote" as const), run: onBeside }] : []),
                { label: s.pinned ? "Ne plus garder en haut" : "Garder en haut", icone: "garder", run: () => void useStore.getState().pin(s.id, !s.pinned) },
                // Une seule entrée « Déplacer vers › » avec sous-menu des sections + création inline.
                ...(s.kind === "chat"
                  ? []
                  : [
                      {
                        label: "Déplacer vers",
                        icone: "deplacer" as const,
                        submenu: [
                          ...useStore
                            .getState()
                            .sections.filter((x) => x.id !== s.sectionId)
                            .map((x) => ({ label: x.name, run: () => void move(s.id, x.id) })),
                          ...(s.sectionId ? [{ label: "Sortir de la section", icone: "sortir" as const, run: () => void move(s.id, null) }] : []),
                        ],
                        createAction: {
                          label: "Nouvelle section",
                          placeholder: "Nom de la section…",
                          onCreate: async (secName: string) => {
                            const st = useStore.getState();
                            const err = await st.section("create", undefined, { name: secName });
                            if (err) {
                              st.set({ notice: err });
                              return;
                            }
                            const created = useStore.getState().sections.find((x) => x.name.toLowerCase() === secName.toLowerCase());
                            if (created) await move(s.id, created.id);
                          },
                        },
                      },
                    ]),
                // Rattacher sous une autre session (de n'importe quel agent) : elles deviennent mère et fille, et peuvent se parler.
                ...(s.kind === "chat" || !onAttach ? [] : [{ label: s.parentId ? "Rattacher à une autre session…" : "Rattacher à une session…", icone: "rattacher" as const, run: onAttach }]),
                ...(s.parentId ? [{ label: "Détacher de sa session mère", icone: "detacher" as const, run: () => void attach(s.id, null) }] : []),
                { label: s.archived ? "Ressortir des archives" : "Archiver", icone: s.archived ? "ressortir" : "archiver", run: () => void useStore.getState().archive(s.id, !s.archived) },
                { label: "Supprimer", icone: "supprimer", danger: true, confirm: "Supprimer pour de bon ?", run: onRemove },
              ]}
            />
          </span>
        </>
      )}
    </div>
  );
}

// ── le panneau des modifications ────────────────────────────────────────

function splitDiff(diff: string): { path: string; lines: string[] }[] {
  const files: { path: string; lines: string[] }[] = [];
  for (const l of diff.split("\n")) {
    if (l.startsWith("diff --git ")) {
      const m = l.match(/ b\/(.+)$/);
      files.push({ path: m ? m[1]! : l.slice(11), lines: [] });
    } else if (files.length && !/^(index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode)/.test(l)) {
      files[files.length - 1]!.lines.push(l);
    }
  }
  return files;
}

export function GitPanel({ sessionId, tick }: { sessionId: string; tick: number }) {
  const git = useStore((s) => s.git);
  const close = () => useStore.getState().set({ panel: railByDefault() });
  const [state, setState] = useState<GitState | null | "loading">("loading");
  useRelecture(sessionId, tick, () => git(sessionId), setState);
  const files = useMemo(() => (state && state !== "loading" ? splitDiff(state.diff) : []), [state]);
  // Un fichier cliqué dans l'onglet Git : on l'amène à l'écran.
  const vise = useDepot((s) => s.vise);
  const liste = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!vise || state === "loading") return;
    const el = [...(liste.current?.querySelectorAll<HTMLDetailsElement>("details[data-fichier]") ?? [])].find((d) => d.dataset.fichier === vise);
    if (el) {
      el.open = true;
      el.scrollIntoView({ block: "start" });
    }
    // Lu une fois : un fichier absent (diff coupé) ne fera pas sauter la liste plus tard.
    useDepot.setState({ vise: null });
  }, [vise, files, state]);
  return (
    <aside aria-label="Modifications" className={`relative flex h-full w-full flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="diff" onClose={() => useStore.getState().set({ panel: null })} />
      {state && state !== "loading" && state.repo && (
        <div className="flex items-center gap-3 border-b border-line/70 px-4 py-2 font-mono text-meta">
          <span className="text-ok">+{state.added}</span>
          <span className="text-bad">−{state.removed}</span>
          {state.branch && <span className="ml-auto truncate text-muted">{state.branch}</span>}
        </div>
      )}
      <div ref={liste} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {state === "loading" && <p className="text-sm text-muted">Lecture…</p>}
        {state === null && <p className="text-sm text-bad">Impossible de lire l'état du dossier.</p>}
        {state && state !== "loading" && !state.repo && <p className="text-sm text-muted">Ce dossier n'est pas un dépôt git : rien à comparer.</p>}
        {state && state !== "loading" && state.repo && state.files.length === 0 && <p className="text-sm text-muted">Aucune modification en attente.</p>}
        {files.map((f) => (
          <details key={f.path} data-fichier={f.path} open className="rounded-xl border border-line">
            <summary className="cursor-pointer px-3 py-2 font-mono text-xs select-none">{f.path}</summary>
            <pre className="overflow-x-auto border-t border-line py-2 font-mono text-xs leading-[1.55]">
              {f.lines.map((l, i) => (
                <div key={i} className={`px-3 ${l.startsWith("+") ? "diff-add" : l.startsWith("-") ? "diff-del" : l.startsWith("@@") ? "text-muted" : ""}`}>
                  {l || " "}
                </div>
              ))}
            </pre>
          </details>
        ))}
      </div>
    </aside>
  );
}

// ── la palette ──────────────────────────────────────────────────────────

export function Palette({ onClose }: { onClose: () => void }) {
  const { sessions, projects, providers, select, set, search, start } = usePick("sessions", "projects", "providers", "select", "set", "search", "start");
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  // Au-delà des titres : ce qui s'est dit dans les conversations, cherché par le service après une courte pause.
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [partiel, setPartiel] = useState(false);
  useEffect(() => {
    const n = q.trim();
    if (n.length < 3) return setHits([]), setPartiel(false);
    let stale = false;
    const t = setTimeout(() => void search(n).then((r) => !stale && (setHits(r.hits), setPartiel(r.partiel))), 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q, search]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const items = useMemo(() => {
    const all: { label: string; hint: string; run: () => void }[] = [
      { label: "Nouvelle session", hint: "code", run: () => start(false) },
      { label: "Nouvelle conversation", hint: "sans projet", run: () => start(true) },
    ];
    for (const s of Object.values(sessions).sort((a, b) => b.updatedAt - a.updatedAt)) all.push({ label: s.title, hint: (s.kind === "chat" ? "conversation · " : "") + PROVIDER[s.provider].name, run: () => select(s.id) });
    for (const p of providers.filter((x) => x.available)) all.push({ label: `Nouvelle session avec ${p.name}`, hint: "fournisseur", run: () => (set({ draftProvider: p.id }), start(false)) });
    for (const p of projects) all.push({ label: `Ouvrir dans ${p.name}`, hint: "dossier", run: () => (set({ draftCwd: p.path }), start(false)) });
    const n = q.trim().toLowerCase();
    const named = n ? all.filter((x) => (x.label + " " + x.hint).toLowerCase().includes(n)) : all;
    const said = hits.filter((h) => sessions[h.sessionId]).map((h) => ({ label: h.excerpt, hint: `${h.role === "user" ? "toi" : "l'agent"} · ${sessions[h.sessionId]!.title}`, run: () => select(h.sessionId) }));
    return [...named, ...said];
  }, [q, hits, sessions, projects, providers, select, set, start]);
  useEffect(() => setI(0), [q]);
  const run = (k: number) => {
    items[k]?.run();
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-label="Palette de commandes" className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-raised shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") (e.preventDefault(), setI((x) => Math.min(items.length - 1, x + 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setI((x) => Math.max(0, x - 1)));
            else if (e.key === "Enter") run(i);
          }}
          placeholder="Session, dossier, fournisseur, ou un mot d'une conversation…"
          aria-label="Chercher"
          className="w-full border-b border-line bg-transparent px-4 py-3 outline-none placeholder:text-muted"
        />
        <ul className="max-h-80 overflow-x-hidden overflow-y-auto p-1.5">
          {items.length === 0 && !partiel && <li className="px-3 py-3 text-sm text-muted">Rien ne correspond.</li>}
          {partiel && <li className="px-3 py-2 text-xs text-muted">HUD range encore les anciennes sessions : la recherche sera complète dans un instant.</li>}
          {items.map((x, k) => (
            <li key={k}>
              <button onClick={() => run(k)} onMouseEnter={() => setI(k)} className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm ${k === i ? "bg-surface" : ""}`}>
                <span className="truncate">{x.label}</span>
                <span className="max-w-[45%] shrink-0 truncate text-xs text-muted">{x.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ── la connexion ────────────────────────────────────────────────────────

export function Login() {
  const login = useStore((s) => s.login);
  const logo = useStore((s) => s.logo);
  const [token, setToken] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <main className="grid h-full place-items-center p-6">
      <form
        className="w-full max-w-sm space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setBad(!(await login(token.trim())));
          setBusy(false);
        }}
      >
        <h1>
          <HudWord logo={logo} height={40} />
        </h1>
        <p className="text-sm leading-relaxed text-muted">Colle le jeton d'accès du service. Il se trouve sur la machine qui héberge les agents, dans le dossier de données de HUD.</p>
        <input
          type="password"
          autoComplete="current-password"
          value={token}
          onChange={(e) => (setToken(e.target.value), setBad(false))}
          placeholder="Jeton d'accès"
          aria-label="Jeton d'accès"
          aria-invalid={bad}
          className="w-full rounded-xl border border-line bg-raised px-4 py-3 outline-none focus:border-muted/50"
        />
        {bad && (
          <p role="alert" className="text-sm text-bad">
            Ce jeton n'est pas le bon.
          </p>
        )}
        <button disabled={!token.trim() || busy} className="hud-btn-neon w-full rounded-xl px-4 py-3 font-medium">
          Entrer
        </button>
      </form>
    </main>
  );
}

function QuotaResumeBanner() {
  const sessions = useStore((s) => s.sessions);
  const resumeQuotaStopped = useStore((s) => s.resumeQuotaStopped);
  const [busy, setBusy] = useState(false);
  const stopped = Object.values(sessions).filter((s) => !s.archived && s.halted === "limit");
  if (stopped.length === 0) return null;
  const count = stopped.length;
  const title = count > 1 ? `${count} agents arrêtés par quota` : "1 agent arrêté par quota";
  return (
    <div className="mb-2.5 rounded-xl border border-accent/25 bg-accent/10 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold text-accent-text">{title}</div>
          <div className="truncate text-[11px] text-muted">{busy ? "Relance en cours…" : "Relancer sur leurs sujets"}</div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await resumeQuotaStopped();
            setBusy(false);
          }}
          className="shrink-0 rounded-full bg-ink px-3 py-1 text-xs font-semibold text-bg transition hover:opacity-85 disabled:opacity-40"
        >
          {busy ? "…" : "Relancer"}
        </button>
      </div>
    </div>
  );
}
