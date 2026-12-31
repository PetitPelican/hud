// La liste d'un poste dans la barre de gauche : celle de la vue à un poste, et chaque bloc de la vue « Tous ».
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AttachDialog, Glissement, RelancerQuota, SECTION, SessionRow, useASuivre } from "./Chrome.tsx";
import { Point } from "./LignePostes.tsx";
import { IconePoste } from "./MarquePoste.tsx";
import { NomPoste } from "./NomPoste.tsx";
import { how } from "../lib/selection.ts";
import { archivedRows, chatRows, compare, computeTree, foldRows, groupSessions, groupState, isDefault, nomsPartages, pinnedRows, reorderIds, rowLabel, rowsState, sectionRows, type Row, type TreeMeta } from "../lib/groups.ts";
import { attendHumain, avecVides, origine, EPINGLES_CLE, repliSuivi, SUIVI_CLE, type Etat } from "../lib/a-suivre.ts";
import { DRAG_SECTION, DRAG_SESSION, dropPatch, swap, type Target } from "../lib/glisser.ts";
import { usePick, useStore } from "../lib/store.ts";
import { useEnMaj } from "../lib/maj.ts";
import { aide } from "../lib/aide-cibles.ts";
import { M, Trait } from "./Pictos.tsx";
import { unread } from "../lib/seen.ts";
import { duree, estMasquee, figer, ICI, masqueesVues, titrePanne, type Poste } from "../lib/postes.ts";
import { gestes, ouvrir, reessayer, useLiens, usePostes } from "../lib/postes-magasin.ts";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";

type Bloc = { cle: string; nom: string };
const AUCUNE: Poste["sessions"] = {};

/** L'heure, relue toutes les trente secondes tant qu'on dit « depuis N min ». */
function useHorloge(tourne: boolean): number {
  const [, redire] = useState(0);
  useEffect(() => {
    if (!tourne) return;
    const t = setInterval(() => redire((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [tourne]);
  return Date.now();
}

/** Sous « Tous », ce qu'un poste muet garde à l'écran pâlit. La vue à un poste n'a pas de boîte de plus. */
function Pale({ bloc, pale, children }: { bloc: boolean; pale: boolean; children: ReactNode }) {
  return bloc ? <div className={pale ? "opacity-45" : ""}>{children}</div> : <>{children}</>;
}

function CartePanne({ bloc, panne, maintenant }: { bloc: Bloc; panne: NonNullable<Poste["panne"]>; maintenant: number }) {
  const maj = useEnMaj(bloc.cle);
  return (
    <div role="status" className="mb-1.5 flex items-center gap-2.5 rounded-xl bg-raised px-[11px] py-[9px] text-xs leading-[1.35] text-muted ring-1 ring-line ring-inset">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <b className="block text-[13px] font-medium text-ink">{titrePanne(panne.cause, bloc.nom, panne.detail, maj)}</b>
        {panne.depuis !== null && `Depuis ${duree(panne.depuis, maintenant)}`}
      </span>
      <button type="button" onClick={() => reessayer(bloc.cle)} className="ml-auto shrink-0 rounded-full px-2.5 py-1 text-ink ring-1 ring-line ring-inset hover:bg-hover">
        Réessayer
      </button>
    </div>
  );
}

/** Sur l'en-tête d'une section, sous « Tous les postes » : la masquer. À la souris, au survol ; au doigt, quand elle est ouverte. */
function BoutonMasquer({ nom, ouverte, onClick }: { nom: string; ouverte: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Masquer ${nom}`}
      title="Masquer : elle se retrouve tout en bas, dans « Masquées »"
      className={`absolute top-1/2 right-1.5 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md bg-sel text-muted hover:text-ink pointer-fine:opacity-0 pointer-fine:group-hover/tete:opacity-100 pointer-fine:focus-visible:opacity-100 pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:bg-transparent ${ouverte ? "" : "pointer-coarse:hidden"}`}
    >
      <Trait d={M.masquer} taille={14} />
    </button>
  );
}

/** Tout en bas de « Tous les postes » : les sections masquées, chacune se remontre d'un clic. */
function Masquees({ hotes }: { hotes: { id: string; name: string }[] }) {
  const { masquees, demasquer, postes } = usePostes();
  const [ouvert, setOuvert] = useState(false);
  const vues = masqueesVues(masquees, hotes, postes);
  if (!vues.length) return null;
  return (
    <section data-section="Masquées" className={`border-t border-line/70 pt-2 ${ouvert ? "mb-2.5" : "mb-1"}`}>
      <button type="button" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert} className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink max-md:min-h-11">
        <span className="truncate">Masquées</span>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 transition-transform ${ouvert ? "" : "-rotate-90"}`}>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="ml-auto text-2xs font-normal tabular-nums">{vues.length}</span>
      </button>
      {ouvert &&
        vues.map((m) => (
          <button key={m.cle + m.id} type="button" onClick={() => demasquer(m.cle, m.id)} aria-label={`Afficher de nouveau ${m.nom}, sur ${m.poste}`} title="Afficher de nouveau" className="group/masquee flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-muted hover:bg-hover hover:text-ink max-md:min-h-11 max-md:text-base">
            <span className="min-w-0 truncate">{m.nom}</span>
            <span className="ml-auto max-w-[45%] shrink-0 truncate text-[11px] max-md:text-sm">{m.poste}</span>
            <Trait d={M.montrer} taille={14} className="opacity-60 group-hover/masquee:opacity-100" />
          </button>
        ))}
    </section>
  );
}

/** Sous « Tous » : celui-ci d'abord, puis chaque poste distant ; tout en bas, ce qu'on a masqué. */
export function BlocsPostes() {
  const distants = useStore((s) => s.remoteHosts);
  const nomIci = useStore((s) => s.nomIci);
  const hotes = useMemo(() => [{ id: ICI, name: nomIci }, ...distants], [distants, nomIci]);
  return (
    <div className="mt-1 min-h-0 flex-1 scroll-pt-10 overflow-y-auto px-2 pb-2 max-md:scroll-pt-[50px] max-md:pb-48">
      {hotes.map((h) => (
        <ListePoste key={h.id} visible bloc={{ cle: h.id, nom: h.name }} />
      ))}
      <Masquees hotes={hotes} />
    </div>
  );
}

/**
 * `visible` faux (Pages, Atelier, poste pas ouvert) : rien n'est dessiné, mais ce qui est déplié le reste.
 * `bloc` : sous « Tous », la liste d'un poste avec son en-tête, lue dans le magasin des postes.
 */
export function ListePoste({ visible, bloc }: { visible: boolean; bloc?: Bloc }) {
  const ici = usePick("sessions", "projects", "sections", "activeId", "splitId", "beside", "unsplit", "select", "remove", "collapsed", "toggleGroup", "tab", "toggleSection", "seen", "rangement", "picked", "pickRow", "clearPick", "activeHostId", "sessionsLues");
  const { activeId, splitId, beside, unsplit, select, remove, collapsed, toggleGroup, tab, toggleSection, seen, rangement, picked, pickRow, clearPick, activeHostId, sessionsLues } = ici;
  const posteFerme = useStore((s) => s.poste !== null);
  const distantLu = usePostes((s) => (bloc ? s.postes[bloc.cle] : undefined));
  const liens = useLiens();
  const masquees = usePostes((s) => s.masquees);
  const masquer = usePostes((s) => s.masquer);
  const muet = distantLu?.panne ?? null;
  const lues = bloc ? Boolean(distantLu?.lues) : sessionsLues;
  const brutes = bloc ? (distantLu?.sessions ?? AUCUNE) : ici.sessions;
  const sessions = useMemo(() => (muet ? Object.fromEntries(figer(Object.values(brutes)).map((s) => [s.id, s])) : brutes), [brutes, muet]);
  const projects = bloc ? (distantLu?.projects ?? []) : ici.projects;
  const sections = bloc ? (distantLu?.sections ?? []) : ici.sections;
  /** Les lignes dans l'ordre où la liste les montre : Maj prend tout ce qui est entre deux, dans un même poste. */
  const order = () => Array.from(document.querySelectorAll<HTMLElement>(bloc ? `[data-poste="${bloc.cle || "local"}"] [data-sid]` : "[data-sid]")).map((x) => x.dataset.sid!);
  // Une conversation ne se range pas par poste : sous « Tous », seul l'onglet Code a ses blocs.
  const chat = !bloc && tab === "chat";
  /** La ligne agit par le magasin principal : la vue à un poste, ou le bloc du poste affiché. Ailleurs, le geste vise son poste. */
  const actif = !bloc || (bloc.cle === (activeHostId ?? ICI) && sessionsLues && !posteFerme);
  const distant = useMemo(() => (bloc && !actif ? gestes(bloc.cle) : null), [bloc?.cle, actif]);
  const maintenant = useHorloge(Boolean(muet));
  const vuIlYA = muet && muet.depuis !== null ? `Vu il y a ${duree(muet.depuis, maintenant)}` : undefined;
  /** Sous « Tous », deux postes peuvent avoir un dossier du même nom : chacun replie le sien. */
  const pli = (nom: string) => (bloc && bloc.cle !== ICI ? `${bloc.cle}/${nom}` : nom);
  // Chaque onglet a ses sessions : le code, ou les conversations.
  const list = useMemo(() => Object.values(sessions).filter((s) => (s.kind === "chat") === chat), [sessions, chat]);
  const partages = useMemo(() => nomsPartages(list.filter((s) => !s.archived), projects), [list, projects]);
  // « À suivre » : les agents qui ne sont pas au repos, sortis de leur section tant qu'ils ont quelque chose à dire (demandé le 29/12).
  const suivables = useMemo(() => (chat || muet ? [] : list.filter((s) => !s.archived)), [list, chat, muet]);
  const { ids: suivis, etats: suiviEtats, main: mainListe } = useASuivre(suivables, (s) => rowLabel(s, projects), bloc ? lues && !muet : undefined);
  const suivisCle = suivis.join();
  const reste = useMemo(() => {
    const partis = new Set(suivisCle.split(","));
    return list.filter((s) => !partis.has(s.id));
  }, [list, suivisCle]);
  const groups = useMemo(() => {
    if (chat || rangement.hidden.includes("recents")) return [];
    const tous = groupSessions(list, projects, rangement);
    const ici = groupSessions(reste, projects, rangement);
    // Sous « Tous », un dossier dont tous les agents sont montrés plus haut ne prend pas de place : elle est au poste suivant.
    return (rangement.group === "dossier" && !bloc ? avecVides(ici, tous) : ici.filter((g) => !bloc || g.rows.length > 0)).map((g) => ({ ...g, etat: groupState(tous.find((t) => t.name === g.name) ?? g) }));
  }, [list, reste, projects, chat, rangement, Boolean(bloc)]);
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
  const fresh = (s: SessionSummary) => !muet && unread(s, seen, s.id === activeId || s.id === splitId);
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
        ailleurs={distant ?? undefined}
        poste={bloc?.cle}
        sections={sections}
        muet={muet ? (vuIlYA ?? "") : undefined}
        partage={r.s.archived || partages.has(r.label)}
        // Glisser une session : haut/bas de la cible = réordonner ; milieu = ranger dessous.
        drag={
          r.s.kind === "chat" || !actif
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
        onAttach={actif ? () => setAttaching(r.s) : undefined}
        picked={actif && picked.sel.includes(r.s.id)}
        onOpen={(e) => {
          // D'un autre poste : on y passe, puis on l'ouvre. La sélection multiple reste au poste affiché.
          if (bloc && !actif) return void ouvrir(bloc.cle, r.s.id);
          const h = e ? how(e) : "one";
          if (h === "one") {
            if (picked.sel.length) clearPick();
            select(r.s.id);
          } else pickRow(r.s.id, h, order());
        }}
        onBeside={actif && opts.beside !== false && activeId && r.s.id !== activeId ? () => (r.s.id === splitId ? unsplit() : beside(r.s.id)) : null}
        onRemove={() => void (distant ? distant.supprimer(r.s.id) : remove(r.s.id))}
      />
    );
  };
  // Masquée, une section garde ses agents « à suivre » plus haut : personne n'attend l'humain sans qu'il le voie.
  const montree = (id: string) => !bloc || !estMasquee(masquees, bloc.cle, id);
  const masquerSection = (id: string, nom: string, ouverte: boolean) => bloc && <BoutonMasquer nom={nom} ouverte={ouverte} onClick={() => masquer({ cle: bloc.cle, id, nom })} />;
  const groupesVus = rangement.group === "dossier" ? groups.filter((g) => montree("g:" + g.name)) : groups;
  if (!visible) return null;
  const attendent = suivis.filter((id) => attendHumain(suiviEtats[id]!)).length;
  /** Les lignes « à suivre » : les mêmes cartes dans les deux affichages. */
  const arretes = suivis.filter((id) => suiviEtats[id] === "quota");
  const lignesSuivies = () => {
    const cle = pli(SUIVI_CLE);
    const { montres, caches } = more.includes(cle) ? { montres: suivis, caches: 0 } : repliSuivi(suivis, suiviEtats, [activeId, splitId]);
    return (
      <>
        {actif && arretes.length > 1 && (
          <RelancerQuota ids={arretes} className="self-end rounded-md px-2.5 py-0.5 text-2xs font-medium max-md:min-h-11">
            Relancer les {arretes.length} agents au quota atteint
          </RelancerQuota>
        )}
        {montres.map((id) => row({ s: sessions[id]!, label: rowLabel(sessions[id]!, projects) }, { suivi: { etat: suiviEtats[id]!, section: origine(sessions[id]!, sections, projects) } }))}
        {(caches > 0 || more.includes(cle)) && (
          <button onClick={() => setMore(caches > 0 ? [...more, cle] : more.filter((k) => k !== cle))} className="ml-[27px] self-start rounded-md px-2 py-0.5 text-2xs text-muted hover:bg-hover hover:text-ink max-md:min-h-11">
            {caches > 0 ? `Afficher plus (${caches})` : "Afficher moins"}
          </button>
        )}
      </>
    );
  };
  const epinglesPlies = collapsed.includes(pli(EPINGLES_CLE));
  const liste = (
    <>
      <Glissement cle={suivisCle} main={mainListe} className={bloc ? "" : "min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-md:pb-48"}>
        {bloc && !lues && !muet && <p className="px-2.5 py-2 text-xs text-muted">Lecture des agents…</p>}
        {bloc && muet && <CartePanne bloc={bloc} panne={muet} maintenant={maintenant} />}
        {bloc && suivis.length > 0 && (
          <div data-section="À suivre" className="mb-2 flex flex-col items-stretch gap-1.5">
            {lignesSuivies()}
          </div>
        )}
        {!bloc && suivis.length > 0 && (() => {
          const ferme = collapsed.includes(SUIVI_CLE);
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
                <div className="mt-1.5 flex flex-col items-stretch gap-1.5">{lignesSuivies()}</div>
              )}
            </section>
          );
        })()}
        {(!bloc || (lues && !muet)) && suivis.length === 0 && groups.length === 0 && chats.length === 0 && pinned.length === 0 && shelved.length === 0 && ranged.every((x) => x.rows.length === 0) && (
          <p className={bloc ? "px-2.5 py-2 text-xs text-muted" : "px-3 py-6 text-sm text-muted"}>{chat ? "Aucune conversation pour l'instant. Une conversation ne touche à aucun projet : l'agent répond, et n'écrit que ses propres pages." : "Aucune session pour l'instant."}</p>
        )}
        <Pale bloc={Boolean(bloc)} pale={Boolean(muet)}>
        {pinned.length > 0 && (
          // Chacun porte à droite sa vraie section.
          <section className={epinglesPlies ? "mb-1" : "mb-3"} aria-label="Épinglés">
            <button onClick={() => toggleGroup(pli(EPINGLES_CLE))} aria-expanded={!epinglesPlies} className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-hover hover:text-ink max-md:min-h-11 ${bloc ? "text-muted" : "font-medium text-ink/80"}`}>
              <span className="truncate">Épinglés</span>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${epinglesPlies ? "-rotate-90" : ""}`}>
                <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {epinglesPlies && <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{pinned.length}</span>}
            </button>
            {!epinglesPlies && pinned.map((r) => row(r, { section: r.s.kind === "chat" ? undefined : origine(r.s, sections, projects) }))}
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
          if (!montree("s:" + sec.id)) return null;
          if (bloc && rows.length === 0 && !dragging) return null; // ses agents sont montrés plus haut, dans le même bloc
          // Tous ses agents sont « à suivre » : elle garde son en-tête, avec 0. Repliée, elle dit encore que l'un d'eux attend.
          const state = rowsState(tous);
          return (
            <section
              key={sec.id}
              className={`${sec.collapsed ? "mb-1" : "mb-2.5 rounded-xl border border-line/70 bg-raised/55 p-1"} ${over === "sec:" + sec.id ? LIT : ""}`}
              data-section={sec.name}
              {...(actif ? zone("sec:" + sec.id, DRAG_SESSION, dropSession({ kind: "section", id: sec.id })) : {})}
            >
              {/* L'en-tête se glisse sur une autre section pour échanger leur place. */}
              <div className="group/tete relative">
              <button
                onClick={() => (distant ? void distant.plier(sec) : toggleSection(sec.id))}
                aria-expanded={!sec.collapsed}
                draggable={actif}
                onDragStart={(e) => (e.dataTransfer.setData(DRAG_SECTION, sec.id), (e.dataTransfer.effectAllowed = "move"))}
                onDragEnd={() => setOver(null)}
                {...(actif ? zone("head:" + sec.id, DRAG_SECTION, dropSection(sec.id)) : {})}
                title={actif ? "Glisser pour changer l'ordre des sections ; y lâcher une session pour l'y ranger" : undefined}
                className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-hover hover:text-ink ${sec.collapsed ? "text-muted" : "text-ink/80"} ${over === "head:" + sec.id ? "ring-1 ring-live/60" : ""}`}
              >
                <span className="truncate">{sec.name}</span>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${sec.collapsed ? "-rotate-90" : ""}`}>
                  <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {sec.collapsed && state !== "idle" ? (
                  <span className={`ml-auto h-2 w-2 shrink-0 rounded-full ${state === "waiting" ? "bg-accent" : "bg-muted"}`} aria-label={state === "waiting" ? "une session t'attend" : "une session travaille"} />
                ) : (
                  <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{rows.length}</span>
                )}
              </button>
              {masquerSection("s:" + sec.id, sec.name, !sec.collapsed)}
              </div>
              {!sec.collapsed && rows.length > 0 && <div className="mt-0.5">{folded("s:" + sec.id, rows)}</div>}
            </section>
          );
        })}
        <div className={over === "recents" ? LIT : ""} {...(actif ? zone("recents", DRAG_SESSION, dropSession({ kind: "recents" })) : {})}>
        {/* Un dossier porte déjà son nom : pas de titre au-dessus. Il n'en faut un qu'à la liste sans groupes, pour ne pas la prendre pour la suite de la section. */}
        {ranged.some((x) => x.rows.length > 0 && montree("s:" + x.sec.id)) && (groupesVus.length ? groupesVus.some((g) => !g.name) : Boolean(dragging)) && <h2 className={SECTION}>{groupesVus.length ? "Sans section" : "Lâcher ici pour sortir de la section"}</h2>}
        {groupesVus.map((g) => {
          // Sans groupes : une seule liste, sans en-tête.
          if (!g.name) return <section key="tout" className="mb-3">{folded("g:", g.rows)}</section>;
          const closed = collapsed.includes(pli(g.name));
          const state = g.etat;
          return (
            <section key={g.name} className={closed ? "mb-1" : "mb-2.5 rounded-xl border border-line/70 bg-raised/55 p-1"}>
              <div className="group/tete relative">
              <button onClick={() => toggleGroup(pli(g.name))} aria-expanded={!closed} className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-hover hover:text-ink ${closed ? "text-muted" : "text-ink/80"}`}>
                <span className="truncate">{g.name}</span>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${closed ? "-rotate-90" : ""}`}>
                  <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {/* Replié, le groupe dit quand même que quelqu'un y attend ou y travaille. */}
                {closed && state !== "idle" ? (
                  <span className={`ml-auto h-2 w-2 shrink-0 rounded-full ${state === "waiting" ? "bg-accent" : "bg-muted"}`} aria-label={state === "waiting" ? "une session t'attend" : "une session travaille"} />
                ) : (
                  <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{g.rows.length}</span>
                )}
              </button>
              {rangement.group === "dossier" && masquerSection("g:" + g.name, g.name, !closed)}
              </div>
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
        </Pale>
      </Glissement>
      {attaching && <AttachDialog s={attaching} onClose={() => setAttaching(null)} />}
    </>
  );
  if (!bloc) return liste;
  return (
    <section data-poste={bloc.cle || "local"} aria-label={bloc.nom} className="mb-[18px]">
      {/* Le bandeau du poste (Designer, choisi par l'humain le 30/12) reste en haut de la liste, le suivant le pousse. Le fond de la
          barre, opaque, est derrière lui et sous lui : rien ne dépasse à ses coins. Au-dessus des lignes, sous la saisie du téléphone. */}
      <div data-bandeau className="sticky top-0 z-[3] bg-surface pb-1.5">
      <h2 className="flex h-[34px] items-center gap-[7px] rounded-[9px] bg-[color-mix(in_srgb,var(--ink)_13%,var(--surface))] px-2.5 text-[15px] leading-5 font-semibold text-ink max-md:h-11">
        <IconePoste distant={bloc.cle !== ICI} taille={14} className="text-muted" />
        <NomPoste cle={bloc.cle} nom={bloc.nom} />
        {bloc.cle !== ICI && <Point lien={muet ? "muet" : (liens[bloc.cle] ?? "inconnu")} />}
        {attendent > 0 && !muet && (
          <span className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--accent)_16%,var(--raised))] px-1.5 text-2xs font-semibold text-accent-text tabular-nums" role="img" aria-label={attendent > 1 ? `${attendent} agents t'attendent` : "un agent t'attend"}>
            {attendent}
          </span>
        )}
      </h2>
      </div>
      {liste}
    </section>
  );
}
