// Le panneau de droite, rangé comme celui de l'app Claude : où tourne la
// session, où en est son contexte, ce qu'elle a produit, ce qu'elle a modifié.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PROVIDER, StepList } from "./Composer.tsx";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";
import { etatParcours } from "../lib/parcours.ts";
import { ContextDetails } from "./ContextPop.tsx";
import { Select } from "./Select.tsx";
import { looksLike } from "../lib/files.ts";
import { place } from "../lib/groups.ts";
import { enAttente } from "../lib/questions.ts";
import { common, mothersFor } from "../lib/selection.ts";
import { useStore } from "../lib/store.ts";
import { planProgress, results, usagePercent, type Timeline } from "../lib/timeline.ts";
import type { GitState, HarnaisAgentStatus, SessionSummary } from "../../../../packages/protocol/src/index.ts";

const ICON = {
  machine: "M2.5 3.5h11v7h-11zM6 13.5h4M8 10.5v3",
  folder: "M2 4.5h4l1.5 1.5H14v6.5H2z",
  branch: "M5 3v10M5 6.5c0 2 6 1 6 3.5M11 3.5v0M5 3v0M5 13v0M11 10v3",
  file: "M4 2.5h5l3 3v8H4zM9 2.5v3h3",
  page: "M2.5 3.5h11v9h-11zM2.5 6.2h11M4.3 4.9h.1M6 4.9h.1",
  image: "M2.5 3.5h11v9h-11zM4.5 10.5l2.4-3 2 2.1 1.4-1.4 1.6 2.3",
} as const;

function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-4 last:border-b-0">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h2 className="text-meta font-medium">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const Line = ({ d, children, title }: { d: string; children: ReactNode; title?: string }) => (
  <div className="flex items-center gap-2.5 py-1 text-sm" title={title}>
    <Icon d={d} />
    <span className="min-w-0 truncate">{children}</span>
  </div>
);

const PICK = "min-w-0 max-w-[11rem] flex-1 rounded-full border border-line bg-surface px-3 py-1 text-sm";

// `tick` change à chaque outil fini et à chaque fin de tour : la carte se relit au fil du travail de l'agent.
function HarnaisCard({ cwd, tick }: { cwd: string; tick: number }) {
  const { loadHarnaisAgent, runHarnaisTool, set } = useStore();
  const [info, setInfo] = useState<HarnaisAgentStatus | null>(null);
  const [rangePreview, setRangePreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    void loadHarnaisAgent(cwd).then((d) => setInfo(d));
  };

  useEffect(() => {
    let live = true;
    // Une rafale de « tick » (fil rechargé) ne fait qu'une lecture, une fois le calme revenu.
    const wait = setTimeout(() => void loadHarnaisAgent(cwd).then((d) => live && setInfo(d)), 400);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [cwd, tick, loadHarnaisAgent]);
  // Un aperçu de rangement vaut pour son dossier : on l'oublie en changeant de session, pas à chaque relecture.
  useEffect(() => setRangePreview(null), [cwd]);

  const doRange = async (apply: boolean) => {
    setBusy(true);
    const res = await runHarnaisTool({ tool: "parcours_range", cwd, apply });
    setBusy(false);
    if (!res.ok) {
      setRangePreview(res.error ?? "Impossible de ranger la todo.");
      return;
    }
    setRangePreview(res.output || (apply ? "Todo rangée." : "Rien à ranger."));
    if (apply) refresh();
  };

  if (!info || (!info.hasMemory && !info.harnaisDeclared && !info.parcours)) return null;
  return (
    <Card
      title="Harnais & Parcours"
      aside={
        info.harnaisVersion ? (
          <span className={`rounded-full px-2 py-0.5 tabular-nums text-2xs ${info.upToDate === false ? "bg-accent/15 text-accent-text" : " text-ok"}`}>
            {info.harnaisVersion}
          </span>
        ) : null
      }
    >
      <div className="space-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {info.profileName && <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-2xs text-ink">{info.profileName}</span>}
          <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-2xs text-muted">
            {info.harnaisProfil === "expert" ? "Expert" : info.profileClass === "conseiller" ? "Conseiller" : info.profileClass === "executant" ? "Exécutant" : "Standard"}
          </span>
          {info.deniedTools.length > 0 && (
            <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-2xs text-muted">
              {info.deniedTools.length} outil(s) filtré(s)
            </span>
          )}
        </div>
        {info.parcours && (
          <div className="rounded-lg border border-line/70 bg-surface p-2.5">
            <div className="flex items-center justify-between gap-2 text-2xs">
              <span className="truncate font-medium text-accent-text">{info.parcours.title}</span>
              <span className={`shrink-0 tabular-nums ${etatParcours(info.parcours).fini ? "text-ok" : "text-muted"}`}>
                {etatParcours(info.parcours).fini ? "fini " : ""}
                {info.parcours.done}/{info.parcours.total}
              </span>
            </div>
            {info.parcours.current ? (
              <p className="mt-1 text-xs leading-snug text-ink">{info.parcours.current}</p>
            ) : (
              etatParcours(info.parcours).fini && <p className="mt-1 text-xs leading-snug text-muted">Plus rien en cours : à fermer, ou ouvrir le chantier suivant.</p>
            )}
          </div>
        )}
        {rangePreview && (
          <div className="space-y-1.5 rounded-lg border border-line/70 bg-surface p-2">
            <pre className="max-h-32 overflow-auto whitespace-pre-wrap font-mono text-2xs text-muted">{rangePreview}</pre>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void doRange(true)}
                className="rounded-md bg-accent/15 px-2 py-0.5 text-2xs font-medium text-accent-text hover:bg-accent/25 disabled:opacity-40"
              >
                Appliquer le rangement
              </button>
              <button type="button" onClick={() => setRangePreview(null)} className="text-2xs text-muted hover:text-ink">
                Fermer
              </button>
            </div>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button type="button" onClick={() => set({ sheet: "atelier" })} className="text-2xs text-muted hover:text-accent-text">
            Outils & Atelier →
          </button>
          {info.parcours && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void doRange(false)}
              className="text-2xs text-muted hover:text-ink disabled:opacity-40"
            >
              {busy ? "…" : "Ranger la todo"}
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}

/**
 * Où la session est rangée : sa section, et la session qui la gère (sa mère).
 * La mère reçoit ses fins de tour : c'est la remontée.
 */
function Placement({ session }: { session: SessionSummary }) {
  const { sections, sessions, place } = useStore();
  const [error, setError] = useState<string | null>(null);
  // Une mère possible : une session de code, ni elle-même ni l'une de ses filles.
  const below = useMemo(() => {
    const out = new Set<string>([session.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const s of Object.values(sessions)) if (s.parentId && out.has(s.parentId) && !out.has(s.id)) (out.add(s.id), (grew = true));
    }
    return out;
  }, [sessions, session.id]);
  const mothers = Object.values(sessions)
    .filter((s) => s.kind !== "chat" && !s.archived && !below.has(s.id))
    .sort((a, b) => a.title.localeCompare(b.title, "fr", { sensitivity: "base", numeric: true }));
  const go = async (patch: { sectionId?: string | null; parentId?: string | null }) => setError(await place(session.id, patch));
  return (
    <Card title="Rangement">
      <div className="flex items-center justify-between gap-3 py-1 text-sm">
        <span className="text-muted">Section</span>
        <Select
          aria-label="Section de la session"
          value={session.sectionId ?? ""}
          onChange={(v) => void go({ sectionId: v || null })}
          size="sm"
          align="right"
          className="max-w-[11rem] flex-1"
          options={[{ value: "", label: "Récents" }, ...sections.map((s) => ({ value: s.id, label: s.name }))]}
        />
      </div>
      <div className="flex items-center justify-between gap-3 py-1 text-sm">
        <span className="text-muted">Gérée par</span>
        <Select
          aria-label="Session qui gère celle-ci"
          value={session.parentId ?? ""}
          onChange={(v) => void go({ parentId: v || null })}
          size="sm"
          align="right"
          className="max-w-[11rem] flex-1"
          options={[{ value: "", label: "Personne" }, ...mothers.map((s) => ({ value: s.id, label: s.title }))]}
        />
      </div>
      {session.parentId && <p className="pt-1 text-meta text-muted">Ses fins de tour remontent à {sessions[session.parentId]?.title ?? "sa session mère"}.</p>}
      {error && <p className="pt-1 text-meta text-bad">{error}</p>}
    </Card>
  );
}

/**
 * Plusieurs sessions choisies dans la liste (Ctrl, Maj) : un réglage, une action, pour
 * toutes à la fois. Ce qui ne se défait pas (supprimer) reste à faire une par une.
 */
function Selection({ ids }: { ids: string[] }) {
  const { sections, sessions, place, pin, archive, clearPick } = useStore();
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
    <Card title={`Sélection · ${chosen.length} sessions`} aside={<button onClick={clearPick} className="rounded-md px-2 py-0.5 text-meta text-muted hover:bg-hover hover:text-ink" title="Échap">Tout désélectionner</button>}>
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
    </Card>
  );
}

/**
 * Les questions de l'agent qui attendent l'humain : celles qu'il vient de poser, et
 * celles mises de côté faute de réponse à temps. Un clic montre la question sur la carte.
 */
function EnAttente({ tl }: { tl: Timeline }) {
  const { askFocus, set } = useStore();
  const rows = useMemo(() => enAttente(tl.asks), [tl.asks]);
  const shown = rows.find((r) => r.requestId === askFocus)?.requestId ?? rows[0]?.requestId;
  return (
    <Card title="Questions en attente" aside={rows.length > 0 && <span className="text-meta text-muted tabular-nums">{rows.length}</span>}>
      {rows.length === 0 ? (
        <p className="text-meta text-muted">Aucune question en attente.</p>
      ) : (
        rows.map((r) => (
          <button
            key={r.requestId}
            type="button"
            onClick={() => set({ askFocus: r.requestId })}
            aria-current={r.requestId === shown}
            title={r.titre}
            className={`-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-lg px-2 py-1 text-left text-sm hover:bg-surface ${r.requestId === shown ? "bg-surface" : ""}`}
          >
            <span className="grid h-4 w-4 shrink-0 place-items-center" aria-hidden>
              <span className={`h-2 w-2 rounded-full ${r.misDeCote ? "border border-muted" : "bg-accent"}`} />
            </span>
            <span className="min-w-0 flex-1 truncate">{r.titre}</span>
            {r.autres > 0 && <span className="shrink-0 text-xs text-muted">+{r.autres}</span>}
            {r.misDeCote && <span className="shrink-0 text-xs text-muted">mise de côté</span>}
          </button>
        ))
      )}
    </Card>
  );
}

export function Rail({ session, tl, tick }: { session: SessionSummary; tl: Timeline; tick: number }) {
  const picked = useStore((s) => s.picked.sel);
  const { git, machine, projects, set, openFile } = useStore();
  const [state, setState] = useState<GitState | null>(null);
  useEffect(() => {
    // Un fil qui se recharge fait bouger « tick » en rafale : on ne lit git qu'une fois le calme revenu.
    let alive = true;
    const wait = setTimeout(() => void git(session.id).then((g) => alive && setState(g)), 250);
    return () => {
      alive = false;
      clearTimeout(wait);
    };
  }, [session.id, tick, git]);
  const home = session.worktree?.origin ?? session.cwd;
  const where = useMemo(() => place(home, projects), [home, projects]);
  const made = useMemo(() => results(tl), [tl]);
  const [all, setAll] = useState(false);
  const [ctxOpen, setCtxOpen] = useState(false);
  const pct = usagePercent(tl.usage);
  const running = tl.running || session.status === "running" || session.status === "waiting_permission";
  const model = session.models.find((m) => m.id === session.model)?.name ?? session.model;
  const mode = session.modes.find((m) => m.id === session.mode)?.name ?? session.mode;
  const shown = all ? made : made.slice(0, 5);
  // Le mode et les réglages de la session, sur une ligne : « Default · Effort High ».
  const settings = [mode, ...session.options.map((o) => `${o.name} ${o.choices.find((c) => c.id === o.value)?.name ?? o.value}`)].filter(Boolean).join(" · ");
  return (
    <aside aria-label="Détails de la session" className={`relative flex h-full w-full flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="rail" onClose={() => set({ panel: null })} />
      <div className="min-h-0 flex-1 overflow-y-auto">

      <Card title="Environnement">
        <Line d={ICON.machine} title="La machine où tourne l'agent">
          {machine ?? "machine du service"}
        </Line>
        <Line d={ICON.folder} title={session.cwd}>
          {session.kind === "chat" ? "Conversation, sans projet" : `${where.group} / ${where.label}`}
        </Line>
        {state?.repo && state.branch && <Line d={ICON.branch}>{state.branch}</Line>}
        {session.worktree && (
          <div className="truncate py-0.5 pl-[1.625rem] text-meta text-muted" title={session.worktree.dir}>
            Copie isolée{session.worktree.base ? `, partie de ${session.worktree.base}` : ""}
          </div>
        )}
        <div className="flex items-center gap-2.5 py-1 text-sm">
          <span className="grid h-4 w-4 shrink-0 place-items-center">
            <span className="h-2 w-2 rounded-full" style={{ background: PROVIDER[session.provider].dot }} />
          </span>
          <span className="min-w-0 truncate">
            {PROVIDER[session.provider].name}
            {model ? ` · ${model}` : ""}
          </span>
        </div>
        {settings && <div className="truncate py-0.5 pl-[1.625rem] text-meta text-muted">{settings}</div>}
      </Card>

      {picked.length >= 2 ? <Selection ids={picked} /> : session.kind !== "chat" && <Placement session={session} />}
      {session.kind !== "chat" && <HarnaisCard cwd={session.cwd} tick={tick} />}

      <EnAttente tl={tl} />

      <Card
        title="Contexte"
        aside={
          <div className="flex items-center gap-2">
            {pct !== null && <span className="text-meta text-muted tabular-nums">{pct} %</span>}
            <button
              type="button"
              onClick={() => setCtxOpen((v) => !v)}
              className="rounded-md px-1.5 py-0.5 text-2xs text-muted hover:bg-hover hover:text-ink"
            >
              {ctxOpen ? "Masquer" : "Analyser"}
            </button>
          </div>
        }
      >
        {ctxOpen ? (
          <ContextDetails session={session} liveUsage={tl.usage} running={running} />
        ) : pct === null ? (
          <p className="text-meta text-muted">L'agent ne l'a pas encore dit. Clique sur « Analyser » pour interroger le contexte.</p>
        ) : (
          <div role="progressbar" aria-label="Contexte utilisé" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 overflow-hidden rounded-full bg-surface">
            <div className={`h-full rounded-full ${pct >= 85 ? "bg-bad" : pct >= 65 ? "bg-accent" : "bg-ok"}`} style={{ width: `${Math.max(pct, 2)}%` }} />
          </div>
        )}
      </Card>

      {tl.planDoc && (
        <Card
          title="Plan"
          aside={<span className={`text-meta ${tl.planDoc.state === "proposed" ? "text-accent-text" : "text-muted"}`}>{tl.planDoc.state === "proposed" ? "à approuver" : tl.planDoc.state === "approved" ? "approuvé" : "renvoyé"}</span>}
        >
          {tl.planDoc.path ? (
            <button onClick={() => openFile(tl.planDoc!.path!)} title={tl.planDoc.path} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-lg px-2 py-1 text-left text-sm hover:bg-surface">
              <Icon d={ICON[looksLike(tl.planDoc.path)]} />
              <span className="min-w-0 truncate">{tl.planDoc.title}</span>
            </button>
          ) : (
            <p className="text-sm">{tl.planDoc.title}</p>
          )}
        </Card>
      )}

      {tl.plan && (
        <Card title="Tâches" aside={<span className="text-meta text-muted tabular-nums">{planProgress(tl.plan)!.done}/{tl.plan.length}</span>}>
          <StepList plan={tl.plan} />
        </Card>
      )}

      <Card title="Résultats">
        {made.length === 0 ? (
          <p className="text-meta text-muted">Aucun fichier écrit par l'agent dans cette session.</p>
        ) : (
          <>
            {shown.map((r) => {
              const sort = looksLike(r.name);
              return (
                <button key={r.path} onClick={() => openFile(r.path)} title={r.path} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-lg px-2 py-1 text-left text-sm hover:bg-surface">
                  <Icon d={ICON[sort]} />
                  <span className="min-w-0 truncate">{r.name}</span>
                  {sort === "page" && <span className="ml-auto shrink-0 text-xs text-muted">Aperçu</span>}
                </button>
              );
            })}
            {made.length > 5 && (
              <button onClick={() => setAll(!all)} className="mt-1 text-meta text-muted hover:text-ink">
                {all ? "Afficher moins" : `Afficher les ${made.length - 5} autres`}
              </button>
            )}
          </>
        )}
      </Card>

      <Card title="Modifications">
        {state === null ? (
          <p className="text-meta text-muted">Lecture…</p>
        ) : !state.repo ? (
          <p className="text-meta text-muted">Ce dossier n'est pas un dépôt git.</p>
        ) : (
          <div className="flex items-center gap-3">
            <span className="font-mono text-meta">
              <span className="text-ok">+{state.added}</span> <span className="text-bad">−{state.removed}</span>
            </span>
            <span className="text-meta text-muted">
              {state.files.length} fichier{state.files.length > 1 ? "s" : ""}
            </span>
            <button onClick={() => set({ panel: "diff" })} disabled={state.files.length === 0 && !state.worktree} className="ml-auto min-h-9 rounded-lg border border-line px-3 text-meta hover:bg-surface disabled:opacity-40">
              Voir <kbd className="ml-1 hidden font-mono text-2xs text-muted sm:inline">Ctrl J</kbd>
            </button>
          </div>
        )}
      </Card>
      </div>
    </aside>
  );
}
