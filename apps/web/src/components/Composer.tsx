// La barre de saisie flottante, et au-dessus d'elle la carte d'approbation.
import { useEffect, useMemo, useRef, useState } from "react";
import { completeCommand, matchCommands, shortDescription, slashQuery } from "../lib/commands.ts";
import { modeKey, resolvePermissionShortcut } from "../lib/comfort.ts";
import { applyMention, attachmentUrl, MAX_IMAGES, mentionQuery, splitPath, stillMatching } from "../lib/compose.ts";
import { imageFiles, prepareImage, type Draft } from "../lib/images.ts";
import { formatBytes, MAX_TEXT_FILES, packTextFiles, prepareTextFile, type TextDraft } from "../lib/textfiles.ts";
import { remoteUrl, useStore } from "../lib/store.ts";
import { ecrireTexte, lireTexte, piecesDe, rangerPieces, type Pieces } from "../lib/brouillons.ts";
import { ecart, placeAuLacher } from "../lib/reordonner.ts";
import { PlusMenu } from "./PlusMenu.tsx";
import { ImageLightbox } from "./ImageLightbox.tsx";
import { QuestionCard } from "./Question.tsx";
import { SessionSettings } from "./Reglages.tsx";
import { Select } from "./Select.tsx";
import { planProgress, toolLabel, type Ask, type Permission, type Queued } from "../lib/timeline.ts";
import { planOptions } from "../lib/plan.ts";
import { EtiquetteAuteur, titreInformation } from "./Auteur.tsx";
import type { PlanEntry, ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";

export const PROVIDER: Record<ProviderId, { name: string; dot: string }> = {
  claude: { name: "Claude", dot: "var(--accent)" },
  antigravity: { name: "Antigravity", dot: "#4a8fd6" },
};

const KEYS: Record<string, string> = { allow_once: "Y", allow_always: "A", reject_once: "N", reject_always: "N" };
const LABEL: Record<string, string> = { allow_once: "Autoriser", allow_always: "Toujours autoriser pour cette session", reject_once: "Refuser", reject_always: "Toujours refuser" };

/** Les plans déjà ouverts d'eux-mêmes : un plan s'ouvre une fois, pas à chaque rendu ni après qu'on l'a fermé. */
const plansOuverts = new Set<string>();

/**
 * La sortie du mode plan, comme dans l'app Claude : le plan s'ouvre de lui-même à côté
 * du fil, et la carte dit ce que chaque « oui » fait ensuite.
 */
function PlanCard({ p, active }: { p: Permission & { plan: NonNullable<Permission["plan"]> }; active: boolean }) {
  const answer = useStore((s) => s.answer);
  const openFile = useStore((s) => s.openFile);
  const allowBypass = useStore((s) => s.agentPrefs.allowBypassMode);
  const [texte, setTexte] = useState(false);
  const options = planOptions(p.options, allowBypass);
  const path = p.plan.path;
  useEffect(() => {
    if (!active || !path || plansOuverts.has(p.requestId)) return;
    plansOuverts.add(p.requestId);
    openFile(path);
  }, [active, path, p.requestId, openFile]);
  useEffect(() => {
    if (!active) return;
    // Au clavier : Y le premier « oui », N « continuer à planifier » ; jamais le choix dangereux.
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable))) return;
      const k = e.key.toLowerCase();
      const o = k === "y" ? options.find((x) => x.kind === "allow_once") : k === "n" ? options.find((x) => x.kind.startsWith("reject")) : undefined;
      if (!o) return;
      e.preventDefault();
      answer(p.requestId, o.optionId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, options, p.requestId, answer]);
  return (
    <div role="alertdialog" aria-label="Plan à approuver" className="rounded-2xl border border-line bg-raised p-4 shadow-lg">
      <div className="text-sm font-medium">Plan prêt : l'agent attend ton accord pour s'y mettre</div>
      <div className="mt-2 flex items-center gap-2">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
          <path d="M4 1.8h5.2L12 4.6v9.6H4z M9 1.8v3h3 M6 8h4 M6 10.5h4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
        <span className="min-w-0 flex-1 truncate text-sm">{p.plan.title}</span>
        {path ? (
          <button type="button" onClick={() => openFile(path)} className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-meta hover:bg-surface">
            Ouvrir le plan
          </button>
        ) : (
          <button type="button" onClick={() => setTexte(!texte)} aria-expanded={texte} className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-meta hover:bg-surface">
            {texte ? "Masquer le plan" : "Lire le plan"}
          </button>
        )}
      </div>
      {texte && !path && <pre className="mt-2 max-h-64 overflow-auto rounded-lg border border-line bg-surface px-3 py-2 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{p.plan.content}</pre>}
      <div className="mt-3 flex flex-wrap gap-2">
        {options.map((o, i) => {
          const allow = o.kind.startsWith("allow");
          const first = i === 0 && allow;
          return (
            <button
              key={o.optionId}
              onClick={() => answer(p.requestId, o.optionId)}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium ${first ? "hud-btn-neon" : o.danger ? "border border-bad/50 text-bad hover:bg-surface" : "border border-line hover:bg-surface"}`}
            >
              {o.label}
              {active && (first || o.kind.startsWith("reject")) && (
                <kbd className={`hidden rounded px-1.5 py-0.5 font-mono text-2xs sm:inline ${first ? "border border-transparent bg-sel text-accent-text" : "bg-surface text-muted"}`}>{first ? "Y" : "N"}</kbd>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** La demande d'autorisation en attente : boutons au clic, au clavier (Ctrl+Entrée pour autoriser, ou Y / A / N). */
export function PermissionCard({ p, active = true }: { p: Permission; active?: boolean }) {
  if (p.plan) return <PlanCard p={p as Permission & { plan: NonNullable<Permission["plan"]> }} active={active} />;
  return <AskCard p={p} active={active} />;
}

function AskCard({ p, active }: { p: Permission; active: boolean }) {
  const answer = useStore((s) => s.answer);
  const ctrlEnter = useStore((s) => s.ctrlEnter);
  const modalOpen = useStore((s) => s.sheet !== null);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const el = e.target as HTMLElement | null;
      const inEditable = Boolean(el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.isContentEditable));
      const editableHasText = Boolean(
        inEditable &&
          el &&
          ("value" in el ? String((el as HTMLInputElement | HTMLTextAreaElement).value).trim().length > 0 : (el.textContent ?? "").trim().length > 0),
      );
      const optionId = resolvePermissionShortcut(p.options, {
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        inEditable,
        editableHasText,
        ctrlEnterSend: ctrlEnter,
        modalOpen,
      });
      if (optionId) {
        e.preventDefault();
        e.stopPropagation();
        answer(p.requestId, optionId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p, active, answer, ctrlEnter, modalOpen]);
  const primaryAllowId = (p.options.find((x) => x.kind === "allow_once") ?? p.options.find((x) => x.kind === "allow_always"))?.optionId;
  return (
    <div role="alertdialog" aria-label="Autorisation demandée" className="rounded-2xl border border-line bg-raised p-4 shadow-lg">
      <div className="text-sm font-medium">{p.guard ? "Une garde demande ton accord" : "L'agent demande ton autorisation"}</div>
      {p.guard && <p className="mt-1 text-sm leading-relaxed [overflow-wrap:anywhere]">{p.guard}</p>}
      <div className="mt-1 text-sm text-muted">{toolLabel(p.kind, p.title, p.detail && /[\\/]/.test(p.detail) && !/\s/.test(p.detail) ? [p.detail] : [])}</div>
      {p.detail && p.detail !== p.title && (
        <pre className="mt-2 max-h-32 overflow-auto rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{p.detail}</pre>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {p.options.map((o) => {
          const allow = o.kind === "allow_once";
          const deny = o.kind.startsWith("reject");
          const isPrimaryAllow = active && o.optionId === primaryAllowId;
          // Lue à l'écran d'un terminal, chaque choix « toujours » fait autre chose : son vrai nom, et la touche au premier seul.
          const onScreen = p.requestId.startsWith("tty_");
          const label = onScreen ? o.name : (LABEL[o.kind] ?? o.name);
          const badge = isPrimaryAllow ? "Ctrl+↵" : onScreen && p.options.find((x) => x.kind === o.kind) !== o ? undefined : KEYS[o.kind];
          const hintTitle = isPrimaryAllow ? `${label} (Ctrl+Entrée ou ${KEYS[o.kind] ?? "Y"})` : undefined;
          return (
            <button
              key={o.optionId}
              onClick={() => answer(p.requestId, o.optionId)}
              title={hintTitle}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium ${
                allow ? "hud-btn-neon" : deny ? "border border-line hover:bg-surface" : "border border-line hover:bg-surface"
              }`}
            >
              {label}
              {badge && (
                <kbd className={`hidden rounded px-1.5 py-0.5 font-mono text-2xs sm:inline ${allow ? "border border-transparent bg-sel text-accent-text" : "bg-surface text-muted"}`}>{badge}</kbd>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** La marque d'une tâche : faite, en cours, à faire. */
export function StepMark({ status }: { status: PlanEntry["status"] }) {
  if (status === "completed")
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-label="faite" className="shrink-0 text-ok">
        <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M5.3 8.2 7.2 10l3.5-3.9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (status === "in_progress")
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-label="en cours" className="shrink-0 text-live">
        <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="8" cy="8" r="2.6" fill="currentColor" />
      </svg>
    );
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-label="à faire" className="shrink-0 text-muted">
      <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2.4 2.2" />
    </svg>
  );
}

export function StepList({ plan }: { plan: PlanEntry[] }) {
  return (
    <ol className="space-y-1.5">
      {plan.map((e, i) => (
        <li key={i} className="flex items-start gap-2.5 text-sm leading-snug">
          <span className="mt-0.5">
            <StepMark status={e.status} />
          </span>
          <span className={e.status === "completed" ? "text-muted line-through decoration-line" : e.status === "in_progress" ? "font-medium" : ""}>{e.title}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * La liste de tâches de l'agent, sous son dernier message comme dans l'app
 * Claude : dépliée tant qu'il reste à faire, repliée sur « Tâches 5/5 » une fois finie.
 */
export function Tasks({ plan }: { plan: PlanEntry[] }) {
  const p = planProgress(plan);
  const finished = Boolean(p && p.done === p.total);
  const [open, setOpen] = useState(!finished);
  // Finie, elle se replie d'elle-même ; une nouvelle tâche la rouvre.
  useEffect(() => setOpen(!finished), [finished]);
  if (!p) return null;
  return (
    <div className="rounded-xl border border-line">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-11 w-full items-center gap-2.5 px-4 py-2 text-left text-sm">
        <StepMark status={p.done === p.total ? "completed" : "in_progress"} />
        <span className="shrink-0 font-medium">
          Tâches{" "}
          <span className="tabular-nums">
            {p.done}/{p.total}
          </span>
        </span>
        {!open && p.current && <span className="min-w-0 truncate text-muted">{p.current}</span>}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`ml-auto shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="max-h-72 overflow-y-auto border-t border-line px-4 py-3">
          <StepList plan={plan} />
        </div>
      )}
    </div>
  );
}

const Cross = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
    <path d="M2 2 8 8M8 2 2 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

/** File d'attente façon Antigravity : repliable, modifiable, réordonnable, envoi immédiat, pause/reprise et vidage. */
function Waiting({ queued, paused, running }: { queued: Queued[]; paused: boolean; running: boolean }) {
  const { unqueue, editQueued, moveQueued, sendQueuedNow, pauseQueue, clearQueue } = useStore();
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const editRef = useRef<HTMLTextAreaElement>(null);
  // La correction en cours : les images qu'on ajoute, et celles qu'on retire.
  const [added, setAdded] = useState<Draft[]>([]);
  const [dropped, setDropped] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ images: { src: string; name: string }[]; at: number } | null>(null);
  const ajout = useRef<HTMLInputElement>(null);
  const sessionId = useStore((s) => s.activeId);
  const vues = (q: Queued) => (q.attachments ?? []).map((a) => ({ id: a.id, src: remoteUrl(attachmentUrl(sessionId ?? "", a.id)), name: a.name ?? "image.png" }));
  const joindre = async (files: File[], already: number) => {
    for (const [n, f] of files.entries()) {
      try {
        const d = await prepareImage(f, already + n);
        setAdded((now) => [...now, d]);
      } catch (e) {
        useStore.getState().set({ notice: (e as Error).message });
        break;
      }
    }
  };

  useEffect(() => {
    const el = editRef.current;
    if (!editing || !el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 224) + "px";
  }, [editing, draft]);

  const startEdit = (q: Queued) => {
    setEditing(q.queueId);
    setDraft(q.text);
    setAdded([]);
    setDropped([]);
    requestAnimationFrame(() => {
      const el = editRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };
  const saveEdit = (q: Queued) => {
    const next = draft.trim();
    const kept = (q.attachments ?? []).filter((a) => !dropped.includes(a.id)).length;
    // Non parti (service muet) : la correction reste ouverte, rien n'est perdu.
    if ((next || kept + added.length > 0) && !editQueued(q.queueId, next, added.map((d) => ({ mimeType: d.mimeType, data: d.data, ...(d.name ? { name: d.name } : {}) })), dropped)) return;
    setEditing(null);
  };

  // Glisser une ligne par sa poignée : elle suit le pointeur, les autres lui font place, elle tombe au lâcher.
  const liste = useRef<HTMLUListElement>(null);
  const [geste, setGeste] = useState<{ id: string; depart: number; arrivee: number; y0: number; dy: number; h: number; milieux: number[] } | null>(null);
  const saisir = (e: React.PointerEvent<HTMLButtonElement>, q: Queued, i: number) => {
    if (e.button !== 0 || !liste.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rects = [...liste.current.children].map((li) => li.getBoundingClientRect());
    setGeste({ id: q.queueId, depart: i, arrivee: i, y0: e.clientY, dy: 0, h: rects[i]?.height ?? 0, milieux: rects.map((r) => r.top + r.height / 2) });
  };
  const glisser = (e: React.PointerEvent) => {
    if (!geste) return;
    const dy = e.clientY - geste.y0;
    setGeste({ ...geste, dy, arrivee: placeAuLacher(geste.milieux, geste.depart, geste.milieux[geste.depart]! + dy) });
  };
  const lacher = () => {
    if (geste && geste.arrivee !== geste.depart) moveQueued(geste.id, geste.arrivee);
    setGeste(null);
  };

  const vignette = (src: string, name: string, open: () => void, remove?: () => void, key: string = src) => (
    <span key={key} className="relative shrink-0">
      <button type="button" onClick={open} title="Cliquer pour agrandir" className="block cursor-zoom-in overflow-hidden rounded-lg border border-line hover:border-muted/50">
        <img src={src} alt={name} className="block h-12 w-12 object-cover" />
      </button>
      {remove && (
        <button type="button" onClick={remove} aria-label="Retirer l'image" title="Retirer l'image" className="absolute -top-1.5 -right-1.5 grid h-5 w-5 place-items-center rounded-full border border-line bg-raised text-muted hover:text-ink">
          <Cross />
        </button>
      )}
    </span>
  );

  return (
    <div aria-label="File d'attente des messages" className="overflow-hidden rounded-2xl border border-line bg-raised">
      <div className="flex items-center gap-2 px-3 py-1.5 text-xs">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-muted hover:text-ink">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}>
            <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span className="font-medium text-ink">File d'attente</span>
          <span className="rounded-full bg-surface px-1.5 py-0.5 text-2xs text-muted tabular-nums">{queued.length}</span>
          {paused && <span className="rounded-full bg-accent/15 px-1.5 py-0.5 text-2xs font-medium text-accent-text">En pause</span>}
        </button>
        <button
          type="button"
          onClick={() => pauseQueue(!paused)}
          title={paused ? "Reprendre l'envoi automatique de la file" : "Mettre la file en pause (les messages s'empilent sans partir)"}
          className="rounded-md px-2 py-0.5 text-xs text-muted hover:bg-hover hover:text-ink"
        >
          {paused ? "Reprendre" : "Pause"}
        </button>
        {queued.length > 0 && (
          <button type="button" onClick={clearQueue} title="Vider tous les messages en attente" className="rounded-md px-2 py-0.5 text-xs text-muted hover:bg-hover hover:text-bad">
            Tout vider
          </button>
        )}
      </div>
      {open && queued.length > 0 && (
        // Bornée à la moitié de l'écran : un long message déplié, ou une longue file, se fait défiler au lieu de sortir de l'écran.
        <ul ref={liste} className="relative max-h-[50vh] divide-y divide-line overflow-y-auto overscroll-contain border-t border-line">
          {queued.map((q, i) => {
            const n = q.attachments?.length ?? 0;
            const isEdit = editing === q.queueId;
            const isExp = expanded === q.queueId;
            const porte = geste?.id === q.queueId;
            const decale = geste && !porte ? ecart(i, geste.depart, geste.arrivee) * geste.h : 0;
            return (
              <li
                key={q.queueId}
                style={porte ? { transform: `translateY(${geste!.dy}px)` } : decale ? { transform: `translateY(${decale}px)` } : undefined}
                className={`group relative flex min-h-10 gap-2 px-3 py-1.5 text-sm ${isEdit || isExp ? "items-start" : "items-center"} ${porte ? "z-10 bg-surface shadow-lg" : geste ? "transition-transform duration-150" : ""}`}
              >
                {queued.length > 1 && !isEdit && (
                  <button
                    type="button"
                    onPointerDown={(e) => saisir(e, q, i)}
                    onPointerMove={glisser}
                    onPointerUp={lacher}
                    onPointerCancel={() => setGeste(null)}
                    onKeyDown={(e) => {
                      // Au clavier, la poignée monte et descend la ligne d'un cran.
                      if (e.key === "ArrowUp" && i > 0) (e.preventDefault(), moveQueued(q.queueId, i - 1));
                      else if (e.key === "ArrowDown" && i < queued.length - 1) (e.preventDefault(), moveQueued(q.queueId, i + 1));
                    }}
                    aria-label="Déplacer ce message dans la file (glisser, ou flèches haut et bas)"
                    title="Glisser pour changer l'ordre"
                    className={`-ml-1.5 grid h-7 w-4 shrink-0 touch-none place-items-center rounded text-muted hover:bg-hover hover:text-ink ${porte ? "cursor-grabbing text-ink" : "cursor-grab"} ${isExp ? "mt-0.5" : ""}`}
                  >
                    <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden>
                      {[2, 7, 12].flatMap((y) => [2, 6].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill="currentColor" />))}
                    </svg>
                  </button>
                )}
                <span className={`w-14 shrink-0 text-2xs text-muted tabular-nums ${isEdit || isExp ? "pt-1.5" : ""}`}>{paused ? `#${i + 1}` : i === 0 ? "Suivant" : `#${i + 1}`}</span>
                {isEdit ? (
                  <form
                    className="flex min-w-0 flex-1 flex-col gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveEdit(q);
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-2 pt-1.5">
                      {vues(q)
                        .filter((v) => !dropped.includes(v.id))
                        .map((v, k, all) => vignette(v.src, v.name, () => setPreview({ images: all, at: k }), () => setDropped((now) => [...now, v.id])))}
                      {added.map((d, k) => vignette(d.url, d.name ?? "image.png", () => setPreview({ images: added.map((x) => ({ src: x.url, name: x.name ?? "image.png" })), at: k }), () => setAdded((now) => now.filter((x) => x.key !== d.key)), d.key))}
                      <button
                        type="button"
                        onClick={() => ajout.current?.click()}
                        aria-label="Ajouter une image"
                        title="Ajouter une image (ou la coller dans le texte)"
                        className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-dashed border-line text-lg text-muted hover:bg-hover hover:text-ink"
                      >
                        +
                      </button>
                      <input
                        ref={ajout}
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        multiple
                        hidden
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.target.value = "";
                          void joindre(files, vues(q).length - dropped.length + added.length);
                        }}
                      />
                    </div>
                    <textarea
                      ref={editRef}
                      onPaste={(e) => {
                        const files = imageFiles(e.clipboardData);
                        if (!files.length) return;
                        e.preventDefault();
                        void joindre(files, vues(q).length - dropped.length + added.length);
                      }}
                      rows={2}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.preventDefault();
                          setEditing(null);
                        } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          saveEdit(q);
                        }
                      }}
                      aria-label="Modifier le message en attente"
                      className="max-h-56 min-h-[3.25rem] w-full resize-y rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm leading-relaxed text-ink focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xs text-muted">Entrée pour valider · Maj+Entrée pour aller à la ligne · Échap pour annuler</span>
                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => setEditing(null)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-hover hover:text-ink">
                          Annuler
                        </button>
                        <button type="submit" className="hud-btn-neon rounded-md px-2.5 py-1 text-xs font-medium">
                          Enregistrer
                        </button>
                      </div>
                    </div>
                  </form>
                ) : (
                  <>
                    {q.from && (
                      <span className={isExp ? "pt-1" : ""}>
                        <EtiquetteAuteur from={q.from} info={Boolean(q.info)} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setExpanded(isExp ? null : q.queueId)}
                        onDoubleClick={() => startEdit(q)}
                        title={q.info && q.from ? titreInformation(q.from.title) : isExp ? "Replier" : "Cliquer pour déplier tout le message (double-clic pour modifier)"}
                        className={`block w-full text-left ${q.info ? "text-muted" : ""} ${isExp ? "py-1 whitespace-pre-wrap break-words leading-relaxed" : "truncate"}`}
                      >
                        {q.text || (
                          <span className="text-muted">
                            {n} image{n > 1 ? "s" : ""}
                          </span>
                        )}
                      </button>
                      {n > 0 && <div className="flex flex-wrap gap-1.5 py-1">{vues(q).map((v, k, all) => vignette(v.src, v.name, () => setPreview({ images: all, at: k })))}</div>}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => sendQueuedNow(q.queueId)}
                        aria-label="Envoyer maintenant"
                        title={
                          q.info
                            ? running
                              ? "Interrompre le tour en cours et envoyer cette information maintenant, comme un message ordinaire"
                              : "Envoyer cette information maintenant, comme un message ordinaire"
                            : running
                              ? "Interrompre le tour en cours et envoyer ce message maintenant"
                              : "Envoyer ce message maintenant"
                        }
                        className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-accent"
                      >
                        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                          <path d="M8.5 2 3.5 9h4l-.5 5 5.5-7.5h-4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                      {queued.length > 1 && (
                        <>
                          <button
                            type="button"
                            disabled={i === 0}
                            onClick={() => moveQueued(q.queueId, i - 1)}
                            aria-label="Monter dans la file"
                            title="Monter"
                            className="grid h-7 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink disabled:opacity-25"
                          >
                            <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
                              <path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            disabled={i === queued.length - 1}
                            onClick={() => moveQueued(q.queueId, i + 1)}
                            aria-label="Descendre dans la file"
                            title="Descendre"
                            className="grid h-7 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink disabled:opacity-25"
                          >
                            <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
                              <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(q)}
                        aria-label="Modifier ce message"
                        title="Modifier"
                        className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"
                      >
                        <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
                          <path d="M11.5 2.5 13.5 4.5 5.5 12.5 3 13l.5-2.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        onClick={() => unqueue(q.queueId)}
                        aria-label="Retirer ce message"
                        title="Retirer"
                        className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-bad"
                      >
                        <Cross />
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {preview && <ImageLightbox images={preview.images} startIndex={preview.at} onClose={() => setPreview(null)} />}
    </div>
  );
}

export function Composer({ session, running, pending, asks, agents = 0, suggestion, queued, queuePaused = false, liveUsage = null }: { session: SessionSummary | null; running: boolean; pending: Permission[]; asks: Ask[]; agents?: number; suggestion: string | null; queued: Queued[]; queuePaused?: boolean; liveUsage?: { used: number; size: number } | null }) {
  const { modes, forgetMode } = useStore();
  // La question choisie dans le panneau de droite passe devant ; sinon, la première posée.
  const askFocus = useStore((s) => s.askFocus);
  const sentAsks = useStore((s) => s.sentAsks);
  const open = asks.filter((a) => !sentAsks.includes(a.requestId));
  const shownAsk = open.find((a) => a.requestId === askFocus) ?? open[0];
  const { providers, projects, draftProvider, draftCwd, draftIsolate, draftChat, ctrlEnter, agentPrefs, send, cancel, set, connected, files } = useStore();
  const draftKey = session?.id ?? "__new__";
  // Le message en cours appartient à SA session : l'état porte la session à laquelle il est
  // écrit, et l'écran ne montre jamais celui d'une autre, même le temps d'un rendu.
  const [saisie, setSaisie] = useState(() => ({ cle: draftKey, texte: lireTexte(draftKey) }));
  const text = saisie.cle === draftKey ? saisie.texte : lireTexte(draftKey);
  const setText = (next: string | ((prev: string) => string)) => {
    setSaisie((prev) => {
      const base = prev.cle === draftKey ? prev.texte : lireTexte(draftKey);
      const value = typeof next === "function" ? next(base) : next;
      ecrireTexte(draftKey, value);
      return { cle: draftKey, texte: value };
    });
  };
  const [caret, setCaret] = useState(0);
  const [busy, setBusy] = useState(false);
  // Les pièces jointes aussi : rangées par session, elles ne suivent pas l'humain d'un agent à l'autre.
  const [pj, setPj] = useState(() => ({ cle: draftKey, ...piecesDe<Draft, TextDraft>(draftKey) }));
  const pieces = pj.cle === draftKey ? pj : { cle: draftKey, ...piecesDe<Draft, TextDraft>(draftKey) };
  const drafts = pieces.images;
  const textDrafts = pieces.textes;
  const changerPieces = (f: (p: Pieces<Draft, TextDraft>) => Pieces<Draft, TextDraft>, cle = draftKey) =>
    setPj((prev) => {
      const base = prev.cle === cle ? prev : { cle, ...piecesDe<Draft, TextDraft>(cle) };
      const next = f({ images: base.images, textes: base.textes });
      rangerPieces(cle, next);
      return { cle, ...next };
    });
  const setDrafts = (f: Draft[] | ((now: Draft[]) => Draft[])) => changerPieces((p) => ({ ...p, images: typeof f === "function" ? f(p.images) : f }));
  const setTextDrafts = (f: TextDraft[] | ((now: TextDraft[]) => TextDraft[])) => changerPieces((p) => ({ ...p, textes: typeof f === "function" ? f(p.textes) : f }));
  const [previewDraftIdx, setPreviewDraftIdx] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** Joint des images ou des fichiers texte/code : filtrés, réduits au besoin, refusés en clair sinon. */
  const attach = async (list: File[]) => {
    let imgCount = drafts.length;
    let txtCount = textDrafts.length;
    for (const f of list) {
      const isImg = f.type.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(f.name);
      try {
        if (isImg) {
          const d = await prepareImage(f, imgCount);
          imgCount++;
          setDrafts((now) => (now.length < MAX_IMAGES ? [...now, d] : now));
        } else {
          const td = await prepareTextFile(f, txtCount);
          txtCount++;
          setTextDrafts((now) => (now.length < MAX_TEXT_FILES ? [...now, td] : now));
        }
      } catch (e) {
        set({ notice: (e as Error).message });
        break;
      }
    }
    ta.current?.focus();
  };
  const detach = (key: string) =>
    setDrafts((now) => {
      const d = now.find((x) => x.key === key);
      if (d) URL.revokeObjectURL(d.url);
      return now.filter((x) => x.key !== key);
    });
  const detachText = (key: string) => setTextDrafts((now) => now.filter((x) => x.key !== key));
  /** Insère un extrait (dossier, commande, @ mention…) au curseur dans la saisie. */
  const insertSnippet = (snippet: string, replaceAll = false) => {
    if (replaceAll) {
      setText(snippet);
      setCaret(snippet.length);
      requestAnimationFrame(() => (ta.current?.focus(), ta.current?.setSelectionRange(snippet.length, snippet.length)));
      return;
    }
    const pos = Math.max(0, Math.min(text.length, caret));
    const before = text.slice(0, pos);
    const sep = before.length > 0 && !/\s$/.test(before) ? " " : "";
    const nextText = before + sep + snippet + text.slice(pos);
    const nextCaret = before.length + sep.length + snippet.length;
    setText(nextText);
    setCaret(nextCaret);
    requestAnimationFrame(() => (ta.current?.focus(), ta.current?.setSelectionRange(nextCaret, nextCaret)));
  };
  // Un fichier joint comme contexte depuis la visionneuse : déjà écrit dans le message de SA session ;
  // la saisie de cette session le relit et place le curseur à la fin.
  const joindre = useStore((s) => s.joindre);
  useEffect(() => {
    if (!joindre || joindre.sessionId !== draftKey) return;
    const texte = lireTexte(draftKey);
    setSaisie({ cle: draftKey, texte });
    setCaret(texte.length);
    set({ joindre: null });
    requestAnimationFrame(() => (ta.current?.focus(), ta.current?.setSelectionRange(texte.length, texte.length)));
  }, [joindre, draftKey, set]);
  // Raccourci Ctrl+U (comme dans l'app Claude) pour joindre des fichiers ou des photos.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        picker.current?.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Les commandes « / » : la liste s'ouvre tant que le message n'est qu'un début de commande.
  const query = session ? slashQuery(text) : null;
  const found = useMemo(() => (query === null || !session ? [] : matchCommands(session.commands, query)), [query, session]);
  const [pick, setPick] = useState(0);
  const [shut, setShut] = useState(false);
  useEffect(() => {
    setPick(0);
    setShut(false);
  }, [query]);
  // Citer un fichier : « @ » ouvre la liste des fichiers du dossier, filtrée par ce qui suit.
  const cwd = session?.cwd ?? (draftChat ? null : draftCwd);
  const mention = useMemo(() => (cwd && query === null ? mentionQuery(text, caret) : null), [cwd, query, text, caret]);
  const asked = mention ? mention.query : null;
  const [paths, setPaths] = useState<string[]>([]);
  useEffect(() => {
    setPick(0);
    setShut(false);
    if (asked === null || !cwd) return setPaths([]);
    let stale = false;
    // Un court délai : on n'interroge pas le service à chaque lettre.
    const t = setTimeout(() => void files(cwd, asked).then((r) => !stale && setPaths(r)), 120);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [asked, cwd, files]);
  // En attendant la réponse du service, la liste d'avant est resserrée sur place : Entrée ne choisit jamais un fichier qui ne répond plus à ce qui est tapé.
  const shown = useMemo(() => (asked === null ? [] : stillMatching(paths, asked)), [paths, asked]);
  const citing = mention !== null && shown.length > 0 && !shut;
  const menu = (found.length > 0 && !shut) || citing;
  const count = citing ? shown.length : found.length;
  const take = (i: number) => {
    if (citing) {
      const path = shown[i];
      if (!path || !mention) return;
      const next = applyMention(text, caret, mention, path);
      setText(next.text);
      setCaret(next.caret);
      setPaths([]);
      // Le curseur se place après le chemin une fois le texte rendu.
      requestAnimationFrame(() => (ta.current?.focus(), ta.current?.setSelectionRange(next.caret, next.caret)));
      return;
    }
    const c = found[i];
    if (!c) return;
    setText(completeCommand(c));
    ta.current?.focus();
  };
  const offer = agentPrefs.promptSuggestions && !text && suggestion ? suggestion : null;
  const fit = () => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 240) + "px";
  };
  useEffect(fit, [text]);
  // La hauteur suit aussi la largeur : mesurée avant que la ligne ait sa place, elle comptait une lettre par ligne.
  useEffect(() => {
    const el = ta.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) ta.current?.focus();
  }, [session?.id]);

  const submit = async (now = false) => {
    const t = text.trim();
    // Pendant un tour, le message part quand même : le service le garde en attente.
    if ((!t && !drafts.length && !textDrafts.length) || busy) return;
    const images = drafts.map((d) => ({ mimeType: d.mimeType, data: d.data, ...(d.name ? { name: d.name } : {}) }));
    const packed = packTextFiles(textDrafts, t);
    // Ce qui part est retiré de la saisie tout de suite ; si l'envoi échoue, tout revient à sa place.
    const envoi = { cle: draftKey, texte: text, images: drafts, textes: textDrafts };
    setBusy(true);
    setText("");
    setDrafts([]);
    setTextDrafts([]);
    let parti = false;
    try {
      parti = await send(packed, images, now);
    } finally {
      setBusy(false);
    }
    if (parti) {
      for (const d of envoi.images) URL.revokeObjectURL(d.url);
      return;
    }
    // Rendu à sa session, sans écraser ce que l'humain aurait recommencé d'écrire entre-temps.
    if (!lireTexte(envoi.cle)) ecrireTexte(envoi.cle, envoi.texte);
    const avant = piecesDe<Draft, TextDraft>(envoi.cle);
    rangerPieces(envoi.cle, { images: [...envoi.images, ...avant.images], textes: [...envoi.textes, ...avant.textes] });
    setSaisie((prev) => (prev.cle === envoi.cle ? { cle: envoi.cle, texte: lireTexte(envoi.cle) } : prev));
    setPj((prev) => (prev.cle === envoi.cle ? { cle: envoi.cle, ...piecesDe<Draft, TextDraft>(envoi.cle) } : prev));
  };
  const ready = Boolean(text.trim() || drafts.length || textDrafts.length);
  const provider = session?.provider ?? draftProvider;
  const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

  return (
    <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
      <div className="mx-auto max-w-3xl space-y-2">
        {pending.map((p, idx) => (
          <PermissionCard key={p.requestId} p={p} active={idx === 0} />
        ))}
        {/* Une autorisation en attente passe devant : la question vient après elle. */}
        {pending.length === 0 && shownAsk && <QuestionCard key={shownAsk.requestId} a={shownAsk} more={open.length - 1} />}
        {(queued.length > 0 || queuePaused) && <Waiting queued={queued} paused={queuePaused} running={running} />}
        {/* Les sous-agents lancés par l'agent, en gris au-dessus de la saisie, comme dans l'app Claude. */}
        {running && agents > 0 && (
          <div role="status" className="flex items-center gap-2 px-2 text-meta text-muted">
            <span className="dot-live h-1.5 w-1.5 rounded-full bg-live" aria-hidden />
            {agents} sous-agent{agents > 1 ? "s" : ""} au travail
          </div>
        )}
        {citing && (
          <ul role="listbox" aria-label="Fichiers du dossier" className="max-h-64 overflow-y-auto rounded-2xl border border-line bg-raised p-1.5 shadow-lg">
            {shown.map((p, i) => {
              const { name, dir } = splitPath(p);
              return (
                <li key={p} role="option" aria-selected={i === pick}>
                  <button
                    ref={i === pick ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => take(i)}
                    onMouseMove={() => setPick(i)}
                    className={`flex min-h-10 w-full items-baseline gap-3 rounded-xl px-3 py-1.5 text-left text-sm ${i === pick ? "bg-surface" : ""}`}
                  >
                    <span className="shrink-0 font-mono text-meta">{name}</span>
                    <span className="min-w-0 truncate font-mono text-xs text-muted">{dir}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {menu && !citing && (
          <ul role="listbox" aria-label="Commandes de l'agent" className="max-h-64 overflow-y-auto rounded-2xl border border-line bg-raised p-1.5 shadow-lg">
            {found.map((c, i) => (
              <li key={c.name} role="option" aria-selected={i === pick}>
                <button
                  ref={i === pick ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => take(i)}
                  onMouseMove={() => setPick(i)}
                  className={`flex min-h-10 w-full items-baseline gap-3 rounded-xl px-3 py-1.5 text-left text-sm ${i === pick ? "bg-surface" : ""}`}
                >
                  <span className="shrink-0 font-mono text-meta">/{c.name}</span>
                  {c.hint && <span className="shrink-0 font-mono text-xs text-muted">{c.hint}</span>}
                  <span className="min-w-0 truncate text-meta text-muted">{shortDescription(c)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {offer && !running && !menu && (
          <div className="flex items-center gap-1.5 px-1">
            <button
              type="button"
              onClick={() => {
                setText(offer);
                ta.current?.focus();
              }}
              title="Cliquer pour reprendre la suggestion (ou Tab)"
              className="group/sug flex min-w-0 max-w-full items-center gap-2 rounded-full border border-line/80 bg-surface/90 px-3 py-1 text-left text-xs text-muted transition-colors hover:border-muted/50 hover:bg-raised hover:text-ink"
            >
              <span className="shrink-0 text-accent/80" aria-hidden>✦</span>
              <span className="min-w-0 truncate">{offer}</span>
              <span className="hidden shrink-0 rounded border border-line px-1 py-0.2 font-mono text-[10px] text-muted/80 sm:inline">Tab</span>
            </button>
            <button
              type="button"
              disabled={busy || !connected}
              onClick={() => void send(offer, [])}
              title="Envoyer cette suggestion directement"
              aria-label="Envoyer la suggestion"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line/80 bg-surface text-muted hover:border-muted/50 hover:bg-accent hover:text-accent-ink disabled:opacity-40"
            >
              <svg width="11" height="11" viewBox="0 0 16 16" aria-hidden>
                <path d="M8 13V3.5M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        )}
        <div
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes("Files")) return;
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            setOver(false);
            if (!Array.from(e.dataTransfer.types).includes("Files")) return;
            e.preventDefault(); // un fichier lâché ici ne doit jamais remplacer la page
            const all = Array.from(e.dataTransfer.files ?? []);
            if (all.length) void attach(all);
          }}
          className={`rounded-3xl border bg-raised shadow-[0_2px_12px_rgba(0,0,0,0.06)] focus-within:border-muted/50 ${over ? "border-accent" : "border-line"}`}
        >
          {(drafts.length > 0 || textDrafts.length > 0) && (
            <ul aria-label="Pièces jointes" className="flex flex-wrap items-center gap-2 px-3 pt-3">
              {drafts.map((d, idx) => (
                <li key={d.key} className="relative">
                  <button
                    type="button"
                    onClick={() => setPreviewDraftIdx(idx)}
                    title={d.name ? `${d.name} — cliquer pour agrandir` : "Cliquer pour agrandir"}
                    className="block cursor-zoom-in overflow-hidden rounded-xl border border-line transition-colors hover:border-muted/50"
                  >
                    <img src={d.url} alt={d.name ?? "image jointe"} className="block h-16 w-16 object-cover" />
                  </button>
                  <button onClick={() => detach(d.key)} aria-label="Retirer l'image" title="Retirer l'image" className="absolute -top-1.5 -right-1.5 grid h-6 w-6 place-items-center rounded-full border border-line bg-raised text-muted hover:text-ink">
                    <Cross />
                  </button>
                </li>
              ))}
              {textDrafts.map((f) => (
                <li key={f.key} className="flex max-w-[16rem] items-center gap-1.5 rounded-xl border border-line bg-surface py-1 pr-1.5 pl-2.5 text-xs">
                  <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
                    <path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="min-w-0 truncate font-mono text-ink" title={f.name}>
                    {f.name}
                  </span>
                  <span className="shrink-0 text-2xs text-muted tabular-nums">{formatBytes(f.size)}</span>
                  <button onClick={() => detachText(f.key)} aria-label={`Retirer ${f.name}`} title="Retirer le fichier" className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-muted hover:bg-hover hover:text-ink">
                    <Cross />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {/* Au doigt, pas de touche Tab : la proposition se reprend d'un toucher. Au clavier, elle est en gris dans la saisie. */}
          {offer && touch && (
            <div className="px-3 pt-3">
              <button onClick={() => (setText(offer), ta.current?.focus())} title="Reprendre la proposition de l'agent" className="flex max-w-full items-center gap-2 rounded-full border border-line px-3 py-1 text-left text-meta text-muted hover:bg-surface hover:text-ink">
                <span className="min-w-0 truncate">{offer}</span>
                <kbd className="hidden shrink-0 rounded bg-surface px-1.5 py-0.5 font-mono text-2xs sm:inline">Tab</kbd>
              </button>
            </div>
          )}
          {/* Comme dans l'app Claude : « + » à gauche, le texte, l'envoi à droite, sur une seule ligne tant que le message tient. */}
          <div className="flex items-end gap-1 p-2">
            <input
              ref={picker}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,.txt,.md,.markdown,.json,.csv,.tsv,.ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.sql,.yml,.yaml,.toml,.xml,.html,.css,.scss,.sh,.ps1,.bat,.log,.ini,.cfg,.conf,.gitignore,.dockerfile"
              multiple
              hidden
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                e.target.value = ""; // le même fichier doit pouvoir se rechoisir
                if (list.length) void attach(list);
              }}
            />
            <PlusMenu
              session={session}
              provider={provider}
              cwd={cwd}
              running={running}
              onPickFiles={() => picker.current?.click()}
              onInsertText={insertSnippet}
              onStartMention={() => insertSnippet("@")}
            />
          <textarea
            ref={ta}
            rows={1}
            value={text}
            onChange={(e) => (setText(e.target.value), setCaret(e.target.selectionStart ?? e.target.value.length))}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onPaste={(e) => {
              const list = imageFiles(e.clipboardData);
              if (!list.length) return; // du texte : le navigateur le colle comme toujours
              e.preventDefault();
              void attach(list);
            }}
            onKeyDown={(e) => {
              if (menu && !e.nativeEvent.isComposing) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  return setPick((pick + (e.key === "ArrowDown" ? 1 : count - 1)) % count);
                }
                if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                  e.preventDefault();
                  return take(pick);
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  return setShut(true);
                }
              }
              // Tab reprend le message que l'agent propose, quand rien n'est encore écrit.
              if (e.key === "Tab" && !e.shiftKey && offer) {
                e.preventDefault();
                return setText(offer);
              }
              // Envoi clavier : Entrée par défaut (sans Ctrl/Cmd, qui sert à autoriser une demande en attente) ou Ctrl/Cmd+Entrée si activé dans Réglages ; sur téléphone le bouton envoie.
              const wantsSend = ctrlEnter
                ? e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (ready || pending.length === 0)
                : e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
              if (wantsSend && !e.nativeEvent.isComposing && !touch) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={offer && !touch ? `${offer}   ⇥ Tab` : queuePaused ? "File en pause — écris pour empiler, ou reprends la file…" : running ? "Écrire la suite : s'ajoute à la file d'attente…" : session ? (session.commands.length ? "Répondre, ou / pour les commandes" : "Répondre…") : draftChat ? "Pose ta question…" : "Que veux-tu faire ?"}
            aria-label="Message à l'agent"
            className="block min-w-0 flex-1 resize-none self-center bg-transparent px-1.5 py-1.5 text-base leading-relaxed sans-contour placeholder:text-muted"
          />
            {running && (
              <button onClick={cancel} aria-label="Interrompre" title="Interrompre" className="hud-btn-stop grid h-9 w-9 shrink-0 place-items-center rounded-full">
                <span className="h-2.5 w-2.5 rounded-[2.5px] bg-[#f87171]" />
              </button>
            )}
            {/* Quand l'agent travaille et que la saisie est vide, seul Stop s'affiche (calé tout à droite).
                Au repos, la flèche garde sa place cachée pour éviter tout saut à la première lettre. */}
            {session && ready && (
              <button
                onClick={() => void submit(true)}
                disabled={busy}
                aria-label="Envoyer tout de suite"
                title={running ? "Envoyer tout de suite : interrompt le tour en cours" : "Envoyer tout de suite, devant la file"}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-hover hover:text-accent"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                  <path d="M8.5 2 3.5 9h4l-.5 5 5.5-7.5h-4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {(!running || ready) && (
              <button
                onClick={() => void submit()}
                disabled={!ready || busy || (!connected && !session)}
                aria-label={running || queuePaused ? "Ajouter à la file d'attente" : "Envoyer"}
                title={!connected ? "Service injoignable : partira au retour du réseau" : queuePaused ? "Empiler dans la file en pause" : running ? "Ajouter à la file d'attente : partira dès la fin du tour" : "Envoyer"}
                className={`hud-btn-neon-round grid h-9 w-9 shrink-0 place-items-center rounded-full ${ready ? "" : "invisible"}`}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                  <path d="M8 13V3.5M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </div>
        </div>
        {/* Sous la saisie, hors du cadre : à droite les réglages de la session, chacun son menu ; avant le départ, l'agent et le dossier. */}
        <div className="flex min-h-8 flex-wrap items-center justify-end gap-x-1 gap-y-1 px-1">
          {session ? (
            <SessionSettings session={session} running={running} liveUsage={liveUsage} />
          ) : (
            <>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PROVIDER[provider].dot }} />
                <Select
                  aria-label="Agent"
                  title="Agent"
                  variant="ghost"
                  size="xs"
                  align="right"
                  menuMinWidth={160}
                  className="text-ink"
                  value={draftProvider}
                  onChange={(v) => set({ draftProvider: v as ProviderId })}
                  options={providers.map((p) => ({
                    value: p.id,
                    label: `${p.name}${p.available ? "" : " (indisponible)"}`,
                    disabled: !p.available,
                  }))}
                />
              </span>
              {draftChat ? (
                <span className="px-1.5 py-1 text-meta text-muted" title="Une conversation ne touche à aucun projet : l'agent n'exécute rien et n'écrit que dans le dossier de la conversation">
                  Conversation, sans projet
                </span>
              ) : (
                <>
                  <Select
                    aria-label="Dossier"
                    title="Dossier"
                    variant="ghost"
                    size="xs"
                    align="right"
                    menuMinWidth={220}
                    className="max-w-[13rem]"
                    value={draftCwd ?? ""}
                    onChange={(v) => set({ draftCwd: v })}
                    options={projects.length === 0 ? [{ value: "", label: "Aucun dossier" }] : projects.map((p) => ({ value: p.path, label: p.name, hint: p.path }))}
                  />
                  {/* Le mode choisi la dernière fois ici sera repris ; la croix l'oublie. */}
                  {draftCwd && modes[modeKey(draftProvider, draftCwd)] && (
                    <span className="flex items-center gap-1 rounded-full border border-line py-0.5 pr-1 pl-2.5 text-meta text-muted" title="Le mode choisi la dernière fois dans ce dossier sera repris">
                      Mode : {modes[modeKey(draftProvider, draftCwd)]}
                      <button onClick={() => forgetMode(draftProvider, draftCwd)} aria-label="Oublier ce mode" title="Oublier : reprendre le mode par défaut de l'agent" className="grid h-5 w-5 place-items-center rounded-full hover:bg-surface hover:text-ink">
                        <Cross />
                      </button>
                    </span>
                  )}
                  {/* Dans un dépôt git : l'agent peut travailler dans une copie à lui, sur sa branche. */}
                  {projects.find((p) => p.path === draftCwd)?.git && (
                    <button
                      onClick={() => set({ draftIsolate: !draftIsolate })}
                      aria-pressed={draftIsolate}
                      title="L'agent travaille dans une copie du dépôt, sur une branche à lui : rien ne bouge dans ton dossier tant que tu n'as pas fusionné"
                      className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-meta hover:bg-hover ${draftIsolate ? "text-ink" : "text-muted hover:text-ink"}`}
                    >
                      <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
                        <path d="M5 3v10M5 6.5c0 2 6 1 6 3.5M11 10v3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                      Copie isolée{draftIsolate ? " ✓" : ""}
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      {previewDraftIdx !== null && drafts.length > 0 && (
        <ImageLightbox
          images={drafts.map((d) => ({ src: d.url, name: d.name ?? "image.png" }))}
          startIndex={previewDraftIdx}
          onClose={() => setPreviewDraftIdx(null)}
        />
      )}
    </div>
  );
}
