// Le panneau de droite, onglet Suivi : en haut ce qui vit (une question, « À faire », ce qui travaille à côté, les
// fichiers écrits), qui défile ; en bas un pied fixe, le contexte et la session. Une rubrique sans
// contenu n'existe pas (forme de Designer, accord de l'humain le 29/12/2026).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AFaire, DitTodo, PageAFaire, useTodo } from "./AFaire.tsx";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";
import { ContextDetails, useContextePct } from "./ContextPop.tsx";
import { couleurContexte } from "../lib/contexte.ts";
import { useRelecture } from "../lib/relecture.ts";
import { Carte, DetailParallele, EnParallele, LigneBarre, Rubrique, VoirPlus, vuParallele } from "./Parallele.tsx";
import { D, Trait } from "./Pictos.tsx";
import { Select } from "./Select.tsx";
import { looksLike } from "../lib/files.ts";
import { lieuDe } from "../lib/gestes.ts";
import { place } from "../lib/groups.ts";
import { enAttente, parUrgence } from "../lib/questions.ts";
import { useQuestionMontree } from "../lib/reponse.ts";
import { common, mothersFor } from "../lib/selection.ts";
import { usePick, useStore } from "../lib/store.ts";
import { estCompaction } from "../lib/file.ts";
import { baseName, results, type Timeline } from "../lib/timeline.ts";
import type { GitState, SessionSummary } from "../../../../packages/protocol/src/index.ts";

/** Au-delà, les fichiers écrits se replient. */
const FICHIERS_MONTRES = 5;

/**
 * Plusieurs sessions choisies dans la liste (Ctrl, Maj) : un réglage, une action, pour
 * toutes à la fois. Ce qui ne se défait pas (supprimer) reste à faire une par une.
 */
function Selection({ ids }: { ids: string[] }) {
  const { sections, sessions, place, pin, archive, clearPick } = usePick("sections", "sessions", "place", "pin", "archive", "clearPick");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = ids.map((id) => sessions[id]).filter((s): s is SessionSummary => Boolean(s));
  const code = chosen.filter((s) => s.kind !== "chat");
  const section = common(code.map((s) => s.sectionId ?? ""));
  const mother = common(code.map((s) => s.parentId ?? ""));
  const allPinned = chosen.length > 0 && chosen.every((s) => s.pinned);
  const allArchived = chosen.length > 0 && chosen.every((s) => s.archived);
  const mothers = mothersFor(
    Object.values(sessions).filter((s) => s.kind !== "chat" && !s.archived),
    code.map((s) => s.id),
  ).sort((a, b) => a.title.localeCompare(b.title, "fr", { sensitivity: "base", numeric: true }));
  const each = async (list: SessionSummary[], run: (s: SessionSummary) => Promise<string | null | void>) => {
    setBusy(true);
    setError(null);
    const failed: string[] = [];
    for (const s of list) {
      const e = await run(s);
      if (e) failed.push(`${s.title} : ${e}`);
    }
    setBusy(false);
    if (failed.length) setError(failed.join(" · "));
  };
  const MIXED = "__plusieurs";
  return (
    <Rubrique titre={`Sélection · ${chosen.length} sessions`} cote={<button type="button" onClick={clearPick} className="rounded-md text-xs text-muted hover:text-ink" title="Échap">Tout désélectionner</button>}>
      <div className="rounded-xl border border-line bg-raised px-3 py-2.5">
      <p className="pb-2 text-meta text-muted">{chosen.map((s) => s.title).join(", ")}</p>
      {code.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 py-1 text-sm">
            <span className="text-muted">Section</span>
            <Select
              aria-label="Section des sessions choisies"
              disabled={busy}
              value={section === "mixed" ? MIXED : (section ?? "")}
              onChange={(v) => {
                if (v !== MIXED) void each(code, (s) => place(s.id, { sectionId: v || null }));
              }}
              size="sm"
              align="right"
              className="max-w-[11rem] flex-1"
              options={[
                ...(section === "mixed" ? [{ value: MIXED, label: "Plusieurs" }] : []),
                { value: "", label: "Récents" },
                ...sections.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>
          <div className="flex items-center justify-between gap-3 py-1 text-sm">
            <span className="text-muted">Gérées par</span>
            <Select
              aria-label="Session qui gère les sessions choisies"
              disabled={busy}
              value={mother === "mixed" ? MIXED : (mother ?? "")}
              onChange={(v) => {
                if (v !== MIXED) void each(code, (s) => place(s.id, { parentId: v || null }));
              }}
              size="sm"
              align="right"
              className="max-w-[11rem] flex-1"
              options={[
                ...(mother === "mixed" ? [{ value: MIXED, label: "Plusieurs" }] : []),
                { value: "", label: "Personne" },
                ...mothers.map((s) => ({ value: s.id, label: s.title })),
              ]}
            />
          </div>
          <p className="pt-1 text-meta text-muted">{mother && mother !== "mixed" ? `Leurs fins de tour remontent à ${sessions[mother]?.title ?? "leur session mère"}.` : mother === "" ? "Aucune ne remonte ses fins de tour." : "Certaines remontent leurs fins de tour à une session mère."}</p>
        </>
      )}
      <div className="flex flex-wrap gap-2 pt-3">
        <button disabled={busy} onClick={() => void each(chosen, (s) => pin(s.id, !allPinned))} className="rounded-full border border-line px-3 py-1 text-sm hover:bg-hover disabled:opacity-50">
          {allPinned ? "Désépingler" : "Épingler"}
        </button>
        <button disabled={busy} onClick={() => void each(chosen, (s) => archive(s.id, !allArchived)).then(() => !allArchived && clearPick())} className="rounded-full border border-line px-3 py-1 text-sm hover:bg-hover disabled:opacity-50">
          {allArchived ? "Ressortir des archives" : "Archiver"}
        </button>
      </div>
      {error && <p className="pt-2 text-meta text-bad">{error}</p>}
      </div>
    </Rubrique>
  );
}

/** Ce qui attend l'humain : ses questions, et un plan à approuver. Un clic montre la question sur sa carte. */
function AttendReponse({ tl }: { tl: Timeline }) {
  const { set, openFile } = usePick("set", "openFile");
  const rows = useMemo(() => enAttente(parUrgence(tl.asks)), [tl.asks]);
  const montree = useQuestionMontree(tl.asks)?.requestId;
  const plan = tl.planDoc && tl.pending.some((p) => p.requestId === tl.planDoc!.requestId) ? tl.planDoc : null;
  if (!rows.length && !plan) return null;
  const point = (creux: boolean) => <span className={`h-2 w-2 rounded-full ${creux ? "border border-muted" : "bg-accent"}`} aria-hidden />;
  return (
    <section aria-label="Attend ta réponse">
      <Carte>
        {plan && <LigneBarre repere={point(false)} nom={plan.title} dessous="Plan à approuver" ton="accent" title={plan.title} onClick={plan.path ? () => openFile(plan.path!) : undefined} />}
        {rows.map((r) => (
          <LigneBarre
            key={r.requestId}
            repere={point(r.misDeCote)}
            nom={r.titre}
            dessous={`Attend ta réponse${r.autres > 0 ? `, et ${r.autres} autre${r.autres > 1 ? "s" : ""}` : ""}${r.misDeCote ? ", mise de côté" : ""}`}
            ton="accent"
            title={r.titre}
            actif={rows.length > 1 && r.requestId === montree}
            onClick={() => set({ askFocus: r.requestId })}
          />
        ))}
      </Carte>
    </section>
  );
}

function FichiersEcrits({ tl, cwd, git }: { tl: Timeline; cwd: string; git: GitState | null }) {
  const { openFile, set } = usePick("openFile", "set");
  const faits = useMemo(() => results(tl), [tl.items, tl.agents]);
  const [ouvert, setOuvert] = useState(false);
  const [tout, setTout] = useState(false);
  const change = git?.repo && git.files.length > 0 ? git : null;
  if (!faits.length && !change) return null;
  const voir = () => set({ panel: "diff" });
  const chiffres = change && (
    <>
      <span className="text-ok">+{change.added}</span>
      <span className="ml-1.5 text-bad">−{change.removed}</span>
    </>
  );
  // Rien d'écrit par l'agent, mais le dépôt a bougé : ce sont des modifications, pas ses fichiers.
  if (!faits.length)
    return (
      <Rubrique titre="Fichiers modifiés">
        <Carte>
          <LigneBarre repere={<Trait d={D.edit} />} nom={`${change!.files.length} fichier${change!.files.length > 1 ? "s" : ""} modifié${change!.files.length > 1 ? "s" : ""}`} mesure={chiffres} onClick={voir} />
        </Carte>
      </Rubrique>
    );
  const montres = tout ? faits : faits.slice(0, FICHIERS_MONTRES);
  const reste = faits.length - FICHIERS_MONTRES;
  return (
    <section>
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)} className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-left text-meta text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-sm:h-11">
          <Trait d={D.droite} taille={12} className={`motion-safe:transition-transform ${ouvert ? "rotate-90" : ""}`} />
          <span>Fichiers modifiés</span>
          <span className="ml-auto text-xs tabular-nums">{faits.length}</span>
        </button>
        {chiffres && (
          <button type="button" onClick={voir} title="Voir les fichiers modifiés (Ctrl+J)" aria-label={`Voir les fichiers modifiés : ${change!.added} lignes ajoutées, ${change!.removed} retirées`} className="min-h-6 shrink-0 rounded-md pr-1.5 text-xs tabular-nums hover:underline max-sm:min-h-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            {chiffres}
          </button>
        )}
      </div>
      {ouvert && (
        <Carte>
          {montres.map((r) => {
            const sorte = looksLike(r.name);
            return (
              <LigneBarre
                key={r.path}
                repere={<Trait d={D[sorte]} />}
                nom={
                  <>
                    {r.name} <span className="text-muted">{lieuDe(r.path, cwd)}</span>
                  </>
                }
                title={r.path}
                mesure={sorte === "page" ? "Aperçu" : undefined}
                onClick={() => openFile(r.path)}
              />
            );
          })}
          {reste > 0 && <VoirPlus onClick={() => setTout(!tout)}>{tout ? "Afficher moins" : reste > 1 ? `Afficher les ${reste} autres` : "Afficher l'autre"}</VoirPlus>}
        </Carte>
      )}
    </section>
  );
}

/** Une ligne du pied, qui se déplie. */
function Pli({ ouvert, onClick, titre, children }: { ouvert: boolean; onClick: () => void; titre: string; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={ouvert} onClick={onClick} className="flex h-[38px] w-full items-center gap-2.5 rounded-lg px-1.5 text-left text-meta text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-sm:h-11">
      <Trait d={D.droite} taille={12} className={`transition-transform ${ouvert ? "rotate-90" : ""}`} />
      <span className="shrink-0">{titre}</span>
      {children}
    </button>
  );
}

const Reglage = ({ nom, children, title }: { nom: string; children: ReactNode; title?: string }) => (
  <div className="flex min-h-[34px] items-center gap-3 max-sm:min-h-[46px]" title={title}>
    <span className="w-[84px] shrink-0 text-muted">{nom}</span>
    <span className="min-w-0 flex-1 truncate">{children}</span>
  </div>
);

/** Où la session est rangée, qui la gère, où elle tourne ; et ses réglages d'agent. */
function Reglages({ session, git }: { session: SessionSummary; git: GitState | null }) {
  const { sections, sessions, place: ranger, machine, projects, set } = usePick("sections", "sessions", "place", "machine", "projects", "set");
  const [error, setError] = useState<string | null>(null);
  const chat = session.kind === "chat";
  const meres = useMemo(
    () => mothersFor(Object.values(sessions), [session.id])
      .filter((s) => s.kind !== "chat" && !s.archived)
      .sort((a, b) => a.title.localeCompare(b.title, "fr", { sensitivity: "base", numeric: true })),
    [sessions, session.id],
  );
  const ou = useMemo(() => place(session.worktree?.origin ?? session.cwd, projects), [session.worktree, session.cwd, projects]);
  const go = async (patch: { sectionId?: string | null; parentId?: string | null }) => setError(await ranger(session.id, patch));
  const geste = "text-meta text-ink underline decoration-line underline-offset-4 hover:decoration-muted disabled:opacity-40 max-sm:min-h-11";
  return (
    <div className="px-1.5 pt-0.5 pb-2.5 pl-[26px] text-meta">
      {!chat && (
        <>
          <Reglage nom="Section">
            <Select aria-label="Section de la session" value={session.sectionId ?? ""} onChange={(v) => void go({ sectionId: v || null })} size="sm" align="right" className="w-full" options={[{ value: "", label: "Récents" }, ...sections.map((s) => ({ value: s.id, label: s.name }))]} />
          </Reglage>
          <Reglage nom="Gérée par" title={session.parentId ? `Ses fins de tour remontent à ${sessions[session.parentId]?.title ?? "sa session mère"}.` : undefined}>
            <Select aria-label="Session qui gère celle-ci" value={session.parentId ?? ""} onChange={(v) => void go({ parentId: v || null })} size="sm" align="right" className="w-full" options={[{ value: "", label: "Personne" }, ...meres.map((s) => ({ value: s.id, label: s.title }))]} />
          </Reglage>
          {error && <p className="py-1 text-bad">{error}</p>}
        </>
      )}
      <Reglage nom="Dossier" title={session.cwd}>
        {chat ? "Conversation, sans projet" : `${ou.group} / ${ou.label}`}
      </Reglage>
      {git?.repo && git.branch && (
        <Reglage nom="Branche" title={git.branch}>
          {git.branch}
        </Reglage>
      )}
      {session.worktree && (
        <Reglage nom="Copie isolée" title={session.worktree.dir}>
          {session.worktree.base ? `partie de ${session.worktree.base}` : "oui"}
        </Reglage>
      )}
      <Reglage nom="Machine">{machine ?? "machine du service"}</Reglage>
      {!chat && (
        <div className="flex flex-wrap gap-x-[18px] pt-1.5">
          <button type="button" className={geste} onClick={() => set({ sheet: "agent", reglagesAgent: { cwd: session.cwd, partie: null } })}>
            Réglages de l'agent
          </button>
        </div>
      )}
    </div>
  );
}

export function Rail({ session, tl, tick }: { session: SessionSummary; tl: Timeline; tick: number }) {
  const picked = useStore((s) => s.picked.sel);
  const { git, machine, projects, sections, set, paralleleVu } = usePick("git", "machine", "projects", "sections", "set", "paralleleVu");
  const [state, setState] = useState<GitState | null>(null);
  const chat = session.kind === "chat";
  // `tick` change à chaque outil fini et à chaque fin de tour.
  useRelecture(session.id, `${tick}`, () => git(session.id), setState);
  const [pageTodo, setPageTodo] = useState(false);
  const todo = useTodo(chat ? null : session.id, `${tick} ${pageTodo}`, tl.plan);
  const retour = useCallback(() => setPageTodo(false), []);
  const pct = useContextePct(session, tl.usage);
  const running = tl.running || session.status === "running" || session.status === "waiting_permission";
  const vu = vuParallele(tl, paralleleVu, session.id);
  // Rien en cours, rien à montrer : le pied monte en haut, sans filet, la session dépliée.
  const vide =
    picked.length < 2 &&
    !tl.asks.length &&
    !tl.pending.some((p) => p.plan) &&
    !tl.agents.some((a) => !a.efface) &&
    !tl.commandes.some((c) => !c.efface) &&
    !tl.plan &&
    !todo.presente &&
    !(state?.repo && state.files.length) &&
    !results(tl).length;
  const [ctxOuvert, setCtxOuvert] = useState(false);
  const [sessionChoix, setSessionChoix] = useState<boolean | null>(null);
  const sessionOuverte = sessionChoix ?? vide;
  const section = sections.find((s) => s.id === session.sectionId)?.name;
  const resume = [section, chat ? "Conversation" : place(session.worktree?.origin ?? session.cwd, projects).label || baseName(session.cwd), state?.repo ? state.branch : null, machine].filter(Boolean).join(" · ");
  return (
    <aside aria-label="Détails de la session" className={`relative flex h-full w-full flex-col border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 lg:border-l ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="rail" onClose={() => set({ panel: null })} />
      {(vu || !vide) && (
        <div key={vu ? (paralleleVu?.id ?? "") : pageTodo ? "todo" : "suivi"} className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-3.5 pt-[18px] pb-6 [scrollbar-width:thin] [&>*]:shrink-0">
          {vu ? (
            <DetailParallele vu={vu} session={session} arret={Boolean(paralleleVu?.arret)} />
          ) : pageTodo ? (
            <PageAFaire todo={todo} travaille={running} retour={retour} />
          ) : (
            <>
              {picked.length >= 2 && <Selection ids={picked} />}
              <AttendReponse tl={tl} />
              <AFaire todo={todo} asks={tl.asks} travaille={running} voirTout={() => setPageTodo(true)} />
              <EnParallele tl={tl} cwd={session.cwd} />
              <FichiersEcrits tl={tl} cwd={session.cwd} git={state} />
            </>
          )}
        </div>
      )}
      {!vu && <DitTodo todo={todo} />}
      {!vu && !pageTodo && (
        <div className={`px-3.5 pb-[max(6px,env(safe-area-inset-bottom))] ${vide ? "min-h-0 overflow-y-auto pt-3" : "max-h-1/2 shrink-0 overflow-y-auto border-t border-line pt-1.5"}`}>
          <Pli ouvert={ctxOuvert} onClick={() => setCtxOuvert(!ctxOuvert)} titre="Contexte">
            {pct === null ? (
              <span className="min-w-0 flex-1 truncate text-right text-xs">pas encore mesuré</span>
            ) : (
              <>
                <span role="progressbar" aria-label="Contexte utilisé" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-[5px] flex-1 overflow-hidden rounded-full bg-hover">
                  <span className="block h-full rounded-full" style={{ width: `${Math.max(pct, 2)}%`, background: couleurContexte(pct) }} />
                </span>
                <span className="shrink-0 text-xs tabular-nums">{pct} %</span>
              </>
            )}
          </Pli>
          {ctxOuvert && (
            <div className="px-1.5 pt-1 pb-3 pl-[26px]">
              <ContextDetails session={session} liveUsage={tl.usage} running={running} compactEnFile={tl.queued.some(estCompaction)} titre={false} />
            </div>
          )}
          <Pli ouvert={sessionOuverte} onClick={() => setSessionChoix(!sessionOuverte)} titre="Session">
            <span className="min-w-0 flex-1 truncate text-right text-xs">{sessionOuverte ? "" : resume}</span>
          </Pli>
          {sessionOuverte && <Reglages session={session} git={state} />}
        </div>
      )}
    </aside>
  );
}
