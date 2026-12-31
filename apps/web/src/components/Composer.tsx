// La barre de saisie flottante, et au-dessus d'elle la carte d'approbation.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useClicDehors } from "../lib/clic-dehors.ts";
import { completeCommand, matchCommands, shortDescription, slashQuery } from "../lib/commands.ts";
import { envoiClavier, modeKey } from "../lib/comfort.ts";
import { enRoute } from "../lib/prevision.ts";
import { applyMention, attachmentUrl, MAX_IMAGES, mentionQuery, splitPath, stillMatching } from "../lib/compose.ts";
import { demandePosee } from "../lib/cto.ts";
import { imageFiles, prepareImage, type Draft } from "../lib/images.ts";
import { deballer, emballer, enClair, enUneLigne, estLong } from "../lib/collages.ts";
import { Brique } from "./Collage.tsx";
import { collage, formatBytes, MAX_TEXT_BYTES, MAX_TEXT_FILES, packTextFiles, prepareTextFile, type TextDraft } from "../lib/textfiles.ts";
import { remoteUrl, usePick, useStore } from "../lib/store.ts";
import { DIT_MAJ, useEnMaj } from "../lib/maj.ts";
import { PiedGit } from "./PiedGit.tsx";
import { ecrireTexte, lireTexte, piecesDe, rangerPieces, type Pieces } from "../lib/brouillons.ts";
import { ecart, placeAuLacher } from "../lib/reordonner.ts";
import { annonceCourte, annonceGroupe, estCommande, estCompaction, hauteurMinFile, partagerFile } from "../lib/file.ts";
import { PlusMenu } from "./PlusMenu.tsx";
import { ImageLightbox } from "./ImageLightbox.tsx";
import { useQuestionMontree } from "../lib/reponse.ts";
import { QuestionCard } from "./Question.tsx";
import { SessionSettings } from "./Reglages.tsx";
import { Marque, NOM } from "./Marque.tsx";
import { MoreMenu } from "./Menu.tsx";
import { cibleConnexion, compteDe, libelleService, profilsDe } from "../lib/comptes.ts";
import { useServices } from "../lib/services.ts";
import { Select } from "./Select.tsx";
import { planProgress, type Ask, type Permission, type Queued, type Timeline } from "../lib/timeline.ts";
import { DemandeCarte } from "./Demande.tsx";
import { LigneSaisie } from "./Parallele.tsx";
import type { Jauge } from "../lib/contexte.ts";
import { surPlusieursRangs } from "../lib/largeur.ts";
import { useArret } from "../lib/arret.ts";
import { EtiquetteAuteur, titreInformation } from "./Auteur.tsx";
import type { PlanEntry, ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";

export const PROVIDER: Record<ProviderId, { name: string }> = {
  claude: { name: NOM.claude },
  antigravity: { name: NOM.antigravity },
  opencode: { name: NOM.opencode },
};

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

/** Des briques dans un même message ; au-delà, le texte se colle dans la saisie. */
const MAX_COLLAGES = 10;

/**
 * File d'attente façon Antigravity : repliable, modifiable, réordonnable, envoi immédiat, pause/reprise et vidage.
 * Les messages de l'humain y ont chacun leur ligne ; ceux des agents tiennent en un bloc qu'on déplie, toujours en
 * dernier, qui part avec le premier message de l'humain (demandé le 22/12 ; forme de Designer).
 */
function Waiting({ queued, paused, running }: { queued: Queued[]; paused: boolean; running: boolean }) {
  const { unqueue, editQueued, moveQueued, sendQueuedNow, pauseQueue, setQueuedTogether, clearQueue, activeId, set } = usePick("unqueue", "editQueued", "moveQueued", "sendQueuedNow", "pauseQueue", "setQueuedTogether", "clearQueue", "activeId", "set");
  const [open, setOpen] = useState(true);
  const [blocOuvert, setBlocOuvert] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  /** Pendant une modification : les images déjà jointes qu'on garde, et celles qu'on ajoute. */
  const [garde, setGarde] = useState<string[]>([]);
  const [ajouts, setAjouts] = useState<Draft[]>([]);
  /** Ses longs collages : des briques là aussi, pas leurs marques dans le texte à corriger. */
  const [colles, setColles] = useState<string[]>([]);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const choixImages = useRef<HTMLInputElement>(null);
  const { humains, agents, auteurs, avec, quand, nom } = partagerFile(queued, paused);
  const ensemble = annonceGroupe(queued);
  const reordonnable = humains.length > 1;
  // Les lignes montrées : celles de l'humain, le bloc des agents, et ses messages une fois déplié.
  // Aucune case à montrer (un seul message) : la colonne du numéro se resserre, partout pareil (Designer, 29/12).
  const avecCases = reordonnable || humains.some(({ q }) => q.seul);
  const visibles = humains.length + (agents.length ? 1 + (blocOuvert ? agents.length : 0) : 0);

  useEffect(() => {
    const el = editRef.current;
    if (!editing || !el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 224) + "px";
  }, [editing, draft]);

  const lacherAjouts = () =>
    setAjouts((now) => {
      for (const d of now) URL.revokeObjectURL(d.url);
      return [];
    });
  const startEdit = (q: Queued) => {
    lacherAjouts();
    setEditing(q.queueId);
    const { colles: siens, reste } = deballer(q.text);
    setColles(siens);
    setDraft(reste);
    setGarde((q.attachments ?? []).map((a) => a.id));
    requestAnimationFrame(() => {
      const el = editRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };
  const saveEdit = (q: Queued) => {
    const next = emballer(colles.filter((t) => t.trim()), draft.trim());
    // Non partie (service muet) : la correction reste ouverte, rien n'est perdu.
    if (
      (next || garde.length > 0 || ajouts.length > 0) &&
      !editQueued(
        q.queueId,
        next,
        garde,
        ajouts.map((d) => ({ mimeType: d.mimeType, data: d.data, ...(d.name ? { name: d.name } : {}) })),
      )
    )
      return;
    lacherAjouts();
    setEditing(null);
  };
  const annulerEdit = () => {
    lacherAjouts();
    setEditing(null);
  };
  /** Ajoute des images au message modifié : réduites au besoin, refusées en clair au-delà de la limite. */
  const ajouterImages = async (files: File[]) => {
    let n = garde.length + ajouts.length;
    for (const f of files) {
      try {
        const d = await prepareImage(f, n);
        n++;
        setAjouts((now) => [...now, d]);
      } catch (e) {
        set({ notice: (e as Error).message });
        break;
      }
    }
    editRef.current?.focus();
  };
  /** Déplace le message de l'humain n° `j` à la place du n° `k` (rangs pris dans toute la file). */
  const deplacer = (j: number, k: number) => {
    const q = humains[j];
    const cible = humains[k];
    if (q && cible && j !== k) moveQueued(q.q.queueId, cible.rang);
  };

  // Glisser une ligne de l'humain par sa poignée : elle suit le pointeur, les autres lui font place, elle tombe au
  // lâcher. Ses lignes sont les premières de la liste ; le bloc des agents ne bouge pas.
  const liste = useRef<HTMLUListElement>(null);
  const [geste, setGeste] = useState<{ id: string; depart: number; arrivee: number; y0: number; dy: number; h: number; milieux: number[] } | null>(null);
  const saisir = (e: React.PointerEvent<HTMLButtonElement>, q: Queued, i: number) => {
    if (e.button !== 0 || !liste.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rects = [...liste.current.children].slice(0, humains.length).map((li) => li.getBoundingClientRect());
    setGeste({ id: q.queueId, depart: i, arrivee: i, y0: e.clientY, dy: 0, h: rects[i]?.height ?? 0, milieux: rects.map((r) => r.top + r.height / 2) });
  };
  const glisser = (e: React.PointerEvent) => {
    if (!geste) return;
    const dy = e.clientY - geste.y0;
    setGeste({ ...geste, dy, arrivee: placeAuLacher(geste.milieux, geste.depart, geste.milieux[geste.depart]! + dy) });
  };
  const lacher = () => {
    if (geste) deplacer(geste.depart, geste.arrivee);
    setGeste(null);
  };

  const vide = <span aria-hidden className="-ml-1.5 w-4 shrink-0" />;

  /** Une ligne de la file : celle d'un message de l'humain (n° `i`), ou d'un message d'agent sous le bloc (`i` nul). */
  const ligne = (q: Queued, i: number | null) => {
    const n = q.attachments?.length ?? 0;
    const isEdit = editing === q.queueId;
    const isExp = expanded === q.queueId;
    const sous = i === null;
    const porte = geste?.id === q.queueId;
    const decale = geste && !porte && i !== null ? ecart(i, geste.depart, geste.arrivee) * geste.h : 0;
    return (
      <li
        key={q.queueId}
        style={porte ? { transform: `translateY(${geste!.dy}px)` } : decale ? { transform: `translateY(${decale}px)` } : undefined}
        className={`group relative flex gap-2 px-3 py-1.5 text-sm ${isEdit || isExp ? "" : "max-md:py-0"} ${sous ? "min-h-9 border-b-transparent! bg-sel/60" : "min-h-10"} ${isEdit || isExp ? "items-start" : "items-center"} ${porte ? "z-10 bg-surface shadow-lg" : geste ? "transition-transform duration-150" : ""}`}
      >
        {i !== null && reordonnable && !isEdit && !enRoute(q) ? (
          <button
            type="button"
            onPointerDown={(e) => saisir(e, q, i)}
            onPointerMove={glisser}
            onPointerUp={lacher}
            onPointerCancel={() => setGeste(null)}
            onKeyDown={(e) => {
              // Au clavier, la poignée monte et descend la ligne d'un cran.
              if (e.key === "ArrowUp" && i > 0) (e.preventDefault(), deplacer(i, i - 1));
              else if (e.key === "ArrowDown" && i < humains.length - 1) (e.preventDefault(), deplacer(i, i + 1));
            }}
            aria-label="Déplacer ce message dans la file (glisser, ou flèches haut et bas)"
            title="Glisser pour changer l'ordre"
            className={`-ml-1.5 grid h-7 w-4 shrink-0 touch-none place-items-center rounded text-muted hover:bg-hover hover:text-ink ${porte ? "cursor-grabbing text-ink" : "cursor-grab"} ${isExp ? "mt-0.5" : ""}`}
          >
            <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden>
              {[2, 7, 12].flatMap((y) => [2, 6].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill="currentColor" />))}
            </svg>
          </button>
        ) : (
          // En modification, la poignée cède sa place à un vide de même largeur : le numéro et le texte ne sautent pas.
          (sous || agents.length > 0 || (isEdit && i !== null && reordonnable)) && vide
        )}
        <span className={`flex shrink-0 items-center gap-1 text-2xs ${avecCases ? "w-14 max-md:w-12" : "w-4"} text-muted tabular-nums ${isEdit || isExp ? "h-7" : ""}`}>
          {/* La case (l'humain, 28/12) : les messages cochés partent ensemble. Une commande part toujours seule. */}
          {i !== null && (reordonnable || q.seul) && (
            <label
              className={`-ml-1 grid h-7 w-7 shrink-0 place-items-center rounded-md ${estCommande(q) ? "opacity-40" : "cursor-pointer hover:bg-hover"}`}
              title={estCommande(q) ? "Une commande part toujours seule" : q.seul ? "Part seul, à son tour. Cocher : partir avec les autres messages cochés" : "Part avec les autres messages cochés. Décocher : partir seul, à son tour"}
            >
              <input
                type="checkbox"
                checked={!q.seul && !estCommande(q)}
                disabled={estCommande(q) || enRoute(q)}
                onChange={(e) => setQueuedTogether(q.queueId, e.target.checked)}
                aria-label={`Envoyer le message ${i + 1} avec les autres messages cochés`}
                className="h-3.5 w-3.5 cursor-[inherit] accent-accent"
              />
            </label>
          )}
          {i !== null ? `#${i + 1}` : ""}
        </span>
        {isEdit ? (
          <form
            className="flex min-w-0 flex-1 flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              saveEdit(q);
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault(); // une image lâchée ici rejoint ce message, jamais la page
              const files = imageFiles(e.dataTransfer);
              if (files.length) void ajouterImages(files);
            }}
          >
            <textarea
              ref={editRef}
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onPaste={(e) => {
                const files = imageFiles(e.clipboardData);
                if (!files.length) return;
                e.preventDefault();
                void ajouterImages(files);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  annulerEdit();
                } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  saveEdit(q);
                }
              }}
              aria-label="Modifier le message en attente"
              // Décalé de son bord et de sa marge (1 + 10 px) : le texte reste où il était en lecture (Designer, 28/12).
              className="-ml-[11px] max-h-56 min-h-[3.25rem] w-[calc(100%+11px)] resize-y rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm leading-relaxed text-ink focus:outline-none"
            />
            {colles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {colles.map((t, k) => (
                  <Brique key={k} texte={t} changer={(neuf) => setColles((now) => now.map((x, j) => (j === k ? neuf : x)))} retirer={() => setColles((now) => now.filter((_, j) => j !== k))} />
                ))}
              </div>
            )}
            <ul aria-label="Images de ce message" className="flex flex-wrap items-center gap-2 pt-1">
              {garde.map((gid) => {
                const a = q.attachments?.find((x) => x.id === gid);
                return (
                  <li key={gid} className="relative">
                    <img src={activeId ? remoteUrl(attachmentUrl(activeId, gid)) : ""} alt={a?.name ?? "image jointe"} className="block h-14 w-14 rounded-lg border border-line object-cover" />
                    <button type="button" onClick={() => setGarde((now) => now.filter((x) => x !== gid))} aria-label="Retirer l'image" title="Retirer l'image" className="group/x absolute -top-2.5 -right-2.5 grid h-6 w-6 place-items-center rounded-full">
                      <span className="grid h-5 w-5 place-items-center rounded-full border border-line bg-raised text-muted group-hover/x:text-ink">
                        <Cross />
                      </span>
                    </button>
                  </li>
                );
              })}
              {ajouts.map((d) => (
                <li key={d.key} className="relative">
                  <img src={d.url} alt={d.name ?? "image ajoutée"} className="block h-14 w-14 rounded-lg border border-line object-cover" />
                  <button
                    type="button"
                    onClick={() =>
                      setAjouts((now) => {
                        URL.revokeObjectURL(d.url);
                        return now.filter((x) => x.key !== d.key);
                      })
                    }
                    aria-label="Retirer l'image"
                    title="Retirer l'image"
                    className="group/x absolute -top-2.5 -right-2.5 grid h-6 w-6 place-items-center rounded-full"
                  >
                    <span className="grid h-5 w-5 place-items-center rounded-full border border-line bg-raised text-muted group-hover/x:text-ink">
                      <Cross />
                    </span>
                  </button>
                </li>
              ))}
              {garde.length + ajouts.length < MAX_IMAGES && (
                <li>
                  <button
                    type="button"
                    onClick={() => choixImages.current?.click()}
                    aria-label="Ajouter une image"
                    title="Ajouter une image (ou coller, ou glisser ici)"
                    className="grid h-14 w-14 place-items-center rounded-lg border border-dashed border-line text-muted hover:border-muted/50 hover:text-ink"
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                      <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                  </button>
                  <input
                    ref={choixImages}
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    multiple
                    hidden
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      e.target.value = "";
                      if (files.length) void ajouterImages(files);
                    }}
                  />
                </li>
              )}
            </ul>
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs text-muted">Entrée pour enregistrer · Maj+Entrée pour aller à la ligne · Échap pour annuler</span>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={annulerEdit} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-hover hover:text-ink">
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
              <span className={`${sous ? "ml-6" : ""} ${isExp ? "pt-1" : ""}`}>
                <EtiquetteAuteur from={q.from} info={Boolean(q.info)} />
              </span>
            )}
            <button
              type="button"
              onClick={() => setExpanded(isExp ? null : q.queueId)}
              onDoubleClick={() => !enRoute(q) && startEdit(q)}
              title={q.info && q.from ? titreInformation(q.from.title) : isExp ? "Replier" : "Cliquer pour déplier tout le message (double-clic pour modifier)"}
              className={`min-w-0 flex-1 text-left ${q.info ? "text-muted" : ""} ${isExp ? "py-1 whitespace-pre-wrap break-words leading-relaxed" : "truncate"}`}
            >
              {isExp ? enClair(q.text) : enUneLigne(q.text)}
              {n > 0 && (
                <span className="text-muted">
                  {q.text ? " · " : ""}
                  {n} image{n > 1 ? "s" : ""}
                </span>
              )}
            </button>
            {enRoute(q) && <span className="shrink-0 text-2xs text-muted">envoi…</span>}
            {!enRoute(q) && i === 0 && running && !paused && estCompaction(q) && <span className="shrink-0 text-2xs text-muted">dès la fin du tour</span>}
            <div hidden={enRoute(q)} className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100 max-md:-mr-2 max-md:gap-0 max-md:opacity-100">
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
                className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-accent-text max-md:h-11 max-md:w-9"
              >
                <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                  <path d="M8.5 2 3.5 9h4l-.5 5 5.5-7.5h-4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              {/* Au téléphone, deux gestes par ligne : envoyer, et le reste sous « … » (forme de Designer, 28/12). */}
              <MoreMenu
                label="Autres gestes sur ce message"
                className="grid h-9 w-9 md:hidden"
                items={[
                  { label: "Modifier", icone: "renommer", run: () => startEdit(q) },
                  ...(i !== null && i > 0 ? [{ label: "Monter", icone: "monter" as const, run: () => deplacer(i, i - 1) }] : []),
                  ...(i !== null && i < humains.length - 1 ? [{ label: "Descendre", icone: "descendre" as const, run: () => deplacer(i, i + 1) }] : []),
                  { label: "Retirer", icone: "supprimer", danger: true, run: () => unqueue(q.queueId) },
                ]}
              />
              {i !== null && reordonnable && (
                <>
                  <button
                    type="button"
                    disabled={i === 0}
                    onClick={() => deplacer(i, i - 1)}
                    aria-label="Monter dans la file"
                    title="Monter"
                    className="max-md:hidden grid h-7 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink disabled:opacity-25"
                  >
                    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
                      <path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    disabled={i === humains.length - 1}
                    onClick={() => deplacer(i, i + 1)}
                    aria-label="Descendre dans la file"
                    title="Descendre"
                    className="max-md:hidden grid h-7 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink disabled:opacity-25"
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
                className="max-md:hidden grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink"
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
                className="max-md:hidden grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-bad"
              >
                <Cross />
              </button>
            </div>
          </>
        )}
      </li>
    );
  };

  return (
    <div data-aide="file" aria-label="File d'attente des messages" className={`flex shrink-[3]! flex-col overflow-hidden rounded-2xl border border-line bg-raised ${hauteurMinFile(open ? visibles : 0)}`}>
      <div className="flex shrink-0 items-center gap-2 px-3 py-1.5 text-xs max-md:gap-1">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1.5 text-left max-md:gap-1 text-muted hover:text-ink">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}>
            <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span className="font-medium whitespace-nowrap text-ink">File d'attente</span>
          <span className="rounded-full bg-surface px-1.5 py-0.5 text-2xs text-muted tabular-nums">{queued.length}</span>
          {ensemble && <span className="truncate text-2xs text-muted max-md:hidden">{ensemble}</span>}
          {ensemble && !paused && <span className="truncate text-xs text-muted md:hidden">{annonceCourte(queued)}</span>}
          {paused && <span className="rounded-full bg-accent/15 px-1.5 py-0.5 text-2xs font-medium whitespace-nowrap text-accent-text">En pause</span>}
        </button>
        <button
          type="button"
          onClick={() => pauseQueue(!paused)}
          title={paused ? "Reprendre l'envoi automatique de la file" : "Mettre la file en pause (les messages s'empilent sans partir)"}
          // Au téléphone, « Reprendre » n'est là qu'en pause ; mettre en pause est dans le menu de la session, en haut.
          className={`rounded-md px-2 py-0.5 text-xs text-muted hover:bg-hover hover:text-ink max-md:min-h-8 max-md:text-ink ${paused ? "" : "max-md:hidden"}`}
        >
          {paused ? "Reprendre" : "Pause"}
        </button>
        {queued.length > 0 && (
          <button type="button" onClick={clearQueue} title="Vider tous les messages en attente" className={`rounded-md px-2 py-0.5 text-xs text-muted hover:bg-hover hover:text-bad max-md:min-h-8 ${paused ? "max-md:hidden" : ""}`}>
            Tout vider
          </button>
        )}
        {paused && queued.length > 0 && <MoreMenu label="Autres gestes sur la file" className="-my-1.5 -mr-2 grid h-9 w-9 md:hidden" items={[{ label: "Tout vider", icone: "supprimer", danger: true, run: clearQueue }]} />}
      </div>
      {open && queued.length > 0 && (
        // Bornée à la moitié de l'écran : un long message déplié, ou une longue file, se fait défiler au lieu de sortir de l'écran.
        <ul ref={liste} className="relative max-h-[50vh] min-h-0 divide-y divide-line overflow-y-auto overscroll-contain border-t border-line">
          {humains.map(({ q }, i) => ligne(q, i))}
          {agents.length > 0 && (
            <li key="agents" className={`flex min-h-10 items-center gap-2 px-3 py-1.5 text-sm ${blocOuvert ? "bg-sel/60" : ""}`}>
              {vide}
              <span className="w-14 shrink-0 text-2xs text-muted tabular-nums">{avec}</span>
              <button
                type="button"
                onClick={() => setBlocOuvert((v) => !v)}
                aria-expanded={blocOuvert}
                title={blocOuvert ? "Replier les messages d'agents" : "Déplier les messages d'agents"}
                className="-ml-0.5 flex min-w-0 items-center gap-2 rounded-lg py-0.5 pl-0.5 pr-1.5 text-left hover:bg-hover"
              >
                <span className="grid h-4 w-4 shrink-0 place-items-center text-muted">
                  <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden className={`transition-transform ${blocOuvert ? "rotate-90" : ""}`}>
                    <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className="shrink-0 text-ink">{nom}</span>
                <span className="flex min-w-0 gap-1 overflow-hidden">
                  {auteurs.map((a) => (
                    <span key={a.id} className="inline-flex max-w-40 shrink-0 items-center rounded-md bg-surface px-1.5 py-0.5 text-2xs font-medium text-muted ring-1 ring-line">
                      <span className="truncate">{a.title}</span>
                    </span>
                  ))}
                </span>
              </button>
              <span className="flex-1" />
              <span className={`shrink-0 whitespace-nowrap pr-1.5 text-xs text-muted ${agents.every((q) => q.info) ? "max-md:hidden" : ""}`}>{quand}</span>
              {/* Que des informations : elles n'appellent pas de tour. Le geste pour ne pas attendre est écrit, pas caché. */}
              {!running && queued.every((q) => q.info) && (
                <button type="button" onClick={() => sendQueuedNow(agents[0]!.queueId)} title="Lancer un tour maintenant avec ces messages" className="shrink-0 rounded-md border border-line px-2 py-0.5 text-xs whitespace-nowrap text-ink hover:bg-hover">
                  Faire lire maintenant
                </button>
              )}
            </li>
          )}
          {agents.length > 0 && blocOuvert && agents.map((q) => ligne(q, null))}
        </ul>
      )}
    </div>
  );
}

/** Le carré d'arrêt : il répond au clic, puis propose de fermer un agent qui n'obéit pas. */
function BoutonArret({ id, dehors, onClick }: { id: string | undefined; dehors: boolean; onClick: () => void }) {
  const arret = useArret(id);
  if (arret === "lent" && !dehors)
    return (
      <button data-aide="interrompre" onClick={onClick} title="L'agent ne s'arrête pas. HUD le ferme, avec ses commandes en arrière-plan ; la conversation reprend à ton prochain message." className="hud-btn-stop h-9 shrink-0 rounded-full px-3 text-xs">
        Forcer l'arrêt
      </button>
    );
  const demande = arret === "demande";
  return (
    <button data-aide="interrompre" data-arret={demande || undefined} aria-busy={demande} onClick={onClick} aria-label={demande ? "Interruption en cours" : "Interrompre"} title={demande ? "Interruption en cours…" : "Interrompre"} className="hud-btn-stop grid h-9 w-9 shrink-0 place-items-center rounded-full">
      <span className="h-2.5 w-2.5 rounded-[2.5px] bg-[#f87171]" />
    </button>
  );
}

export function Composer({ session, running, pending, asks, agents, commandes, suggestion, queued, queuePaused = false, liveUsage = null }: { session: SessionSummary | null; running: boolean; pending: Permission[]; asks: Ask[]; agents: Timeline["agents"]; commandes: Timeline["commandes"]; suggestion: string | null; queued: Queued[]; queuePaused?: boolean; liveUsage?: Jauge | null }) {
  const { modes, forgetMode } = usePick("modes", "forgetMode");
  const shownAsk = useQuestionMontree(asks);
  const pied = useRef<HTMLDivElement>(null);
  // Mesurée ici plutôt que par une règle de conteneur : celle-ci déplacerait les menus flottants ouverts depuis la rangée.
  // Étroite : les réglages ne tiennent plus sur un rang avec leurs noms (quels que soient la largeur ou le nom du modèle).
  const mesurerPied = () => {
    const el = pied.current;
    if (!el) return;
    el.removeAttribute("data-etroit");
    const rang = el.querySelector("[data-reglages]");
    if (rang && surPlusieursRangs(rang.querySelectorAll("button"))) el.setAttribute("data-etroit", "");
  };
  useLayoutEffect(() => {
    const el = pied.current;
    if (!el) return;
    mesurerPied();
    // La largeur, mais aussi le contenu : un nom de modèle ou un pourcentage qui change déplace la coupe.
    const taille = new ResizeObserver(mesurerPied);
    const contenu = new MutationObserver(mesurerPied);
    taille.observe(el);
    contenu.observe(el, { childList: true, characterData: true, subtree: true });
    return () => (taille.disconnect(), contenu.disconnect());
  }, []);
  const { providers, projects, draftProvider, draftCwd, draftIsolate, draftChat, ctrlEnter, agentPrefs, send, cancel, set, connected, files } = usePick("providers", "projects", "draftProvider", "draftCwd", "draftIsolate", "draftChat", "ctrlEnter", "agentPrefs", "send", "cancel", "set", "connected", "files");
  const suiviOuvert = useStore((s) => s.panel === "rail");
  const maj = useEnMaj(useStore((s) => s.activeHostId));
  const draftKey = session?.id ?? "__new__";
  // Choisir un service qui n'est pas connecté le connecte : ses gestes s'ouvrent dans Comptes, et il est choisi dès que c'est fait.
  const { etat } = useServices();
  const [vise, setVise] = useState<ProviderId | null>(null);
  useEffect(() => {
    if (!vise || etat(vise) !== "pret") return;
    set({ draftProvider: vise });
    setVise(null);
  }, [vise, vise && etat(vise), set]);
  const seConnecter = async (p: ProviderId) => {
    setVise(p);
    set({ sheet: "settings_comptes" });
    const st = useStore.getState();
    const profils = profilsDe(p, st.accountProfiles?.profiles ?? []);
    // Un autre compte de ce service est déjà connecté : la page propose de l'utiliser, on n'en ouvre pas un de plus.
    if (profils.some((x) => st.profileAccounts[x.id]?.connected === true)) return;
    const e = await st.profileAccount(cibleConnexion(profils, st.profileAccounts) ?? compteDe(p, null), "login");
    if (e) set({ notice: e });
  };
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
  const auBout = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  /** Joint des images ou des fichiers texte/code : filtrés, réduits au besoin, refusés en clair sinon. */
  const attach = async (list: File[]) => {
    let imgCount = drafts.length;
    let txtCount = textDrafts.filter((x) => !x.colle).length;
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
          setTextDrafts((now) => (now.filter((x) => !x.colle).length < MAX_TEXT_FILES ? [...now, td] : now));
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
  // Un envoi refusé rend son texte : la saisie le montre, sans attendre un changement de session.
  const rendue = useStore((s) => s.saisieRendue);
  useEffect(() => {
    if (rendue && rendue.id === draftKey) setSaisie({ cle: draftKey, texte: lireTexte(draftKey) });
  }, [rendue, draftKey]);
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
  const bas = useRef<HTMLDivElement>(null);
  useClicDehors(menu, () => [bas.current], () => setShut(true));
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

  const submit = async (maintenant = false) => {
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
      parti = await send(packed, images, maintenant);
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
    // Le bas de l'écran ne dépasse jamais 85 % de la hauteur : une question et huit messages en file, chacun borné de
    // son côté, faisaient sortir le haut de la question de l'écran, sans défilement possible (demandé le 28/12). La
    // question, les autorisations et la file se partagent la place et défilent chacune ; la saisie, elle, ne cède rien.
    <div className="flex max-h-[85%] shrink-0 flex-col px-3 court:max-h-full pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
      <div ref={bas} className="mx-auto flex min-h-0 w-full max-w-3xl flex-col gap-2 [&>*]:shrink-0">
        {pending.length > 0 && (
          <div data-aide="demande" className="flex min-h-32 shrink! flex-col overflow-y-auto rounded-2xl">
            {/* Une à la fois : la suivante prend sa place. */}
            <DemandeCarte key={pending[0]!.requestId} p={pending[0]!} nom={session?.title || "L'agent"} ecrit={ready} suivantes={pending.length - 1} />
          </div>
        )}
        {/* Une autorisation en attente passe devant : la question vient après elle. */}
        {pending.length === 0 && shownAsk && <QuestionCard key={shownAsk.requestId} a={shownAsk} more={open.length - 1} />}
        {(queued.length > 0 || queuePaused) && <Waiting queued={queued} paused={queuePaused} running={running} />}
        {/* Barre fermée : ce qui travaille à côté du fil, même après la fin du tour. */}
        {session && !suiviOuvert && <LigneSaisie agents={agents} commandes={commandes} cwd={session.cwd} />}
        {citing && (
          <ul role="listbox" aria-label="Fichiers du dossier" className="max-h-64 overflow-x-hidden overflow-y-auto rounded-2xl flottant border p-1.5">
            {shown.map((p, i) => {
              const { name, dir } = splitPath(p);
              return (
                <li key={p} role="option" aria-selected={i === pick}>
                  <button
                    ref={i === pick ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => take(i)}
                    onMouseMove={() => setPick(i)}
                    title={p}
                    className={`flex min-h-10 w-full items-baseline gap-3 rounded-xl px-3 py-1.5 text-left text-sm ${i === pick ? "bg-surface" : ""}`}
                  >
                    <span className="min-w-0 truncate font-mono text-meta">{name}</span>
                    <span className="min-w-0 shrink-[999] truncate font-mono text-xs text-muted">{dir}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {menu && !citing && (
          <ul role="listbox" aria-label="Commandes de l'agent" className="max-h-64 overflow-x-hidden overflow-y-auto rounded-2xl flottant border p-1.5">
            {found.map((c, i) => (
              <li key={c.name} role="option" aria-selected={i === pick}>
                <button
                  ref={i === pick ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => take(i)}
                  onMouseMove={() => setPick(i)}
                  className={`flex min-h-10 w-full items-baseline gap-3 rounded-xl px-3 py-1.5 text-left text-sm ${i === pick ? "bg-surface" : ""}`}
                >
                  <span className="min-w-0 truncate font-mono text-meta" title={`/${c.name}`}>/{c.name}</span>
                  {c.hint && <span className="min-w-0 shrink-[99] truncate font-mono text-xs text-muted">{c.hint}</span>}
                  <span className="min-w-0 shrink-[999] truncate text-meta text-muted">{shortDescription(c)}</span>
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
              <span className="shrink-0 text-signe" aria-hidden>✦</span>
              <span className="min-w-0 truncate">{offer}</span>
              <span className="hidden shrink-0 rounded border border-line px-1 py-0.2 font-mono text-2xs text-muted sm:inline">Tab</span>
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
              {textDrafts.filter((f) => f.colle).map((f) => (
                <li key={f.key} className="max-w-full">
                  <Brique
                    texte={f.text}
                    changer={(t) => setTextDrafts((now) => now.map((x) => (x.key === f.key ? { ...x, text: t, size: t.length } : x)))}
                    retirer={() => (detachText(f.key), ta.current?.focus())}
                    deplier={() => {
                      detachText(f.key);
                      setText((avant) => [avant, f.text].filter(Boolean).join("\n\n"));
                      ta.current?.focus();
                    }}
                  />
                </li>
              ))}
              {textDrafts.filter((f) => !f.colle).map((f) => (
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
            data-aide="saisie"
            ref={ta}
            rows={1}
            value={text}
            onChange={(e) => (setText(e.target.value), setCaret(e.target.selectionStart ?? e.target.value.length))}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onPointerDown={(e) => (auBout.current = Boolean(session?.cto) && document.activeElement !== e.currentTarget && demandePosee(text))}
            onClick={(e) => {
              if (auBout.current) e.currentTarget.setSelectionRange(text.length, text.length);
              auBout.current = false;
            }}
            onPaste={(e) => {
              const list = imageFiles(e.clipboardData);
              if (list.length) {
                e.preventDefault();
                return void attach(list);
              }
              // Un long texte devient une brique ; le reste, ou trop lourd pour elle, se colle comme toujours.
              const colle = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
              if (!estLong(colle) || colle.length > MAX_TEXT_BYTES || textDrafts.filter((x) => x.colle).length >= MAX_COLLAGES) return;
              e.preventDefault();
              setTextDrafts((now) => [...now, collage(colle)]);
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
              // Entrée envoie, Ctrl+Entrée envoie tout de suite (`envoiClavier`) ; sur téléphone le bouton envoie.
              const envoi = envoiClavier(e, { ctrlEnterSend: ctrlEnter, ready, attendAccord: pending.length > 0 });
              if (envoi && !e.nativeEvent.isComposing && !touch) {
                e.preventDefault();
                void submit(envoi === "maintenant");
              }
            }}
            placeholder={offer && !touch ? `${offer}   ⇥ Tab` : queuePaused ? "File en pause — écris pour empiler, ou reprends la file…" : running ? "Écrire la suite : s'ajoute à la file d'attente…" : session ? (session.commands.length ? "Répondre, ou / pour les commandes" : "Répondre…") : draftChat ? "Pose ta question…" : "Que veux-tu faire ?"}
            aria-label="Message à l'agent"
            className="block min-w-0 flex-1 resize-none self-center bg-transparent px-1.5 py-1.5 text-base leading-relaxed sans-contour placeholder:text-muted"
          />
            {running && (
              <BoutonArret id={session?.id} dehors={Boolean(session?.outside)} onClick={cancel} />
            )}
            {/* L'éclair : comme Ctrl+Entrée, pour la souris et le doigt. */}
            {session && ready && (
              <button
                onClick={() => void submit(true)}
                disabled={busy}
                aria-label="Envoyer tout de suite"
                title={running ? "Envoyer tout de suite : interrompt le tour en cours" : "Envoyer tout de suite, devant la file"}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-hover hover:text-accent-text"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                  <path d="M8.5 2 3.5 9h4l-.5 5 5.5-7.5h-4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {/* Quand l'agent travaille et que la saisie est vide, seul Stop s'affiche (calé tout à droite).
                Au repos, la flèche garde sa place cachée pour éviter tout saut à la première lettre. */}
            {(!running || ready) && (
              <button
                onClick={() => void submit()}
                disabled={!ready || busy || (!connected && !session)}
                aria-label={running || queuePaused ? "Ajouter à la file d'attente" : "Envoyer"}
                title={!connected ? (maj ? `${DIT_MAJ} : partira à son retour` : "Service injoignable : partira au retour du réseau") : queuePaused ? "Empiler dans la file en pause" : running ? `Ajouter à la file d'attente : partira dès la fin du tour (${ctrlEnter ? "Ctrl+Maj+Entrée" : "Ctrl+Entrée"} : interrompre et envoyer tout de suite)` : "Envoyer"}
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
        {/* Colonne étroite : les deux anneaux restent, leurs chiffres (dits au survol) laissent la place. */}
        <div ref={pied} className="group/pied flex min-h-8 flex-wrap items-center justify-end gap-x-1 gap-y-1 px-1">
          {session && session.kind !== "chat" && <PiedGit key={session.id} session={session} />}
          {session ? (
            <SessionSettings session={session} running={running} liveUsage={liveUsage} compactEnFile={queued.some(estCompaction)} />
          ) : (
            <>
              <span className="flex items-center gap-1" data-aide="service">
                <Marque service={provider} />
                <Select
                  aria-label="Agent"
                  title="Agent"
                  variant="ghost"
                  size="xs"
                  align="right"
                  menuMinWidth={210}
                  className="text-ink"
                  value={draftProvider}
                  onChange={(v) => {
                    const e = etat(v as ProviderId);
                    if (e === "a-connecter") void seConnecter(v as ProviderId);
                    // Pas installé : Comptes dit comment l'installer.
                    else if (e === "absent") set({ sheet: "settings_comptes" });
                    else set({ draftProvider: v as ProviderId });
                  }}
                  options={providers.map((p) => ({
                    value: p.id,
                    label: libelleService(p.name, etat(p.id)),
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
