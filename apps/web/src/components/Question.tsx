// La carte des questions de l'agent, comme celle de l'app Claude : une pastille
// lettre par option, une flèche, et une ligne « Autre chose » pour répondre librement. Une question seule à choix unique se répond d'un seul geste ;
// dès qu'il y en a plusieurs, ou qu'on peut en cocher plusieurs, on coche puis on envoie.
import { useEffect, useRef, useState } from "react";
import { IMAGE_TYPES } from "../lib/compose.ts";
import { imageFiles, type Draft as Image } from "../lib/images.ts";
import { ImageLightbox } from "./ImageLightbox.tsx";
import { useReponse } from "../lib/reponse.ts";
import type { Ask } from "../lib/timeline.ts";
import { delaiLu, optionKey, optionLetter, toggle } from "../lib/questions.ts";
import { Decompte } from "./Decompte.tsx";

export function QuestionCard({ a, more = 0 }: { a: Ask; more?: number }) {
  const [collapsed, setCollapsed] = useState(false);
  const reponse = useReponse(a);
  const { drafts, setDrafts, joindre, answers, reply, direct, pick } = reponse;
  const send = () => answers && reply(answers);

  // Coller n'importe où joint à la question, tant qu'aucun champ n'a le curseur (le champ du bas garde ses images) :
  // à la question où l'on est, sinon à la première.
  const carte = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (collapsed) return;
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.defaultPrevented || el?.closest("input, textarea, select, [contenteditable=true]")) return;
      const files = imageFiles(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      void joindre(carte.current?.contains(el) ? questionDe(el) : 0, files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  // Au clavier, hors d'un champ : la lettre (ou le rang) coche une option de la question quand elle est seule, Entrée envoie.
  useEffect(() => {
    if (collapsed || a.questions.length !== 1) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.isContentEditable)) return;
      // Sur le trombone ou une vignette, Entrée fait leur geste, pas l'envoi.
      if (e.key === "Enter" && el?.closest("[data-image]")) return;
      const o = a.questions[0]!.options[optionKey(e.key, a.questions[0]!.options.length)];
      // La touche coche sans envoyer : une frappe égarée (un mot tapé hors du champ) ne répond pas à la place de l'humain.
      if (o) {
        e.preventDefault();
        setDrafts((ds) => ds.map((d, j) => (j === 0 ? toggle(a.questions[0]!, d, o.label) : d)));
      } else if (e.key === "Enter" && answers) {
        e.preventDefault();
        send();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const heading = a.questions.length > 1 ? `L'agent te pose ${a.questions.length} questions` : "L'agent te pose une question";

  if (collapsed) {
    return (
      <div role="region" aria-label="Question repliée" className="rounded-2xl border border-line bg-raised px-3.5 py-2.5 shadow-lg">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-expanded={false}
          className="flex w-full items-center gap-2.5 text-left"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden />
          <span className="text-sm font-medium text-ink">{heading}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{a.questions[0]?.question}</span>
          <span className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-hover">
            Déplier
          </span>
        </button>
      </div>
    );
  }

  return (
    <div ref={carte} {...depot(joindre)} role="alertdialog" aria-label="Question de l'agent" className="flex max-h-[70dvh] min-h-52 shrink! flex-col rounded-2xl border border-line bg-raised p-4 shadow-lg court:max-h-none court:min-h-40 court:p-3 bas:pt-2 bas:pb-0">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <div className="text-sm font-medium">{heading}</div>
          {more > 0 && <div className="shrink-0 text-xs text-muted">puis {more} autre{more > 1 ? "s" : ""}</div>}
        </div>
        <div className="ml-auto shrink-0">
          <Decompte a={a} avant="mise de côté dans" />
        </div>
        {/* Fenêtre très basse : sa rangée du bas cachait les réponses suivantes (Designer, 31/12). */}
        <button type="button" onClick={() => reply(null)} className="hidden shrink-0 rounded-lg px-2.5 py-1 text-xs text-muted hover:bg-hover hover:text-ink bas:block">
          Écarter
        </button>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-expanded={true}
          title="Replier pour lire la conversation au-dessus"
          className="flex shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:bg-hover hover:text-ink"
        >
          <span>Replier</span>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {a.deferred !== undefined && (
        <p className="mt-1.5 text-meta leading-snug text-muted">
          Mise de côté après {delaiLu(a.deferred)} sans réponse : l'agent a continué ce qui n'en dépendait pas. Ta réponse lui partira en message.
        </p>
      )}
      {/* Les questions défilent ; les boutons d'envoi restent toujours sous le pouce. */}
      <div data-defile className="-mr-2 mt-3 min-h-0 flex-1 space-y-5 overflow-y-auto pr-2 court:mt-2 bas:mt-0.5">
        <Champs a={a} reponse={reponse} envoyer={send} />
      </div>
      <div className={`mt-4 flex shrink-0 flex-wrap justify-end gap-2 court:mt-1 ${direct && !answers ? "bas:hidden" : ""}`}>
        {/* D'un seul geste, l'envoi ne sert qu'à la réponse libre, ou au choix coché au clavier. */}
        {(!direct || answers) && (
        <button
          type="button"
          onClick={send}
          disabled={!answers}
          className="hud-btn-neon min-h-11 rounded-xl px-4 py-2 text-sm font-medium"
        >
          Envoyer
        </button>
        )}
        <button type="button" onClick={() => reply(null)} className="order-first mr-auto min-h-11 rounded-xl bas:hidden px-3 py-2 text-sm text-muted hover:bg-hover hover:text-ink">
          Écarter
        </button>
      </div>
    </div>
  );
}

/** La question que porte cet élément ; la première quand il n'est dans aucune. */
const questionDe = (el: EventTarget | null): number => Number((el as Element | null)?.closest?.("[data-question]")?.getAttribute("data-question") ?? 0);

/** Déposer une image sur la carte ou dans le Backlog la joint à la question visée. */
export function depot(joindre: (i: number, files: File[]) => unknown) {
  const porte = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  return {
    onDragOver: (e: React.DragEvent) => {
      if (porte(e)) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      if (!porte(e)) return;
      e.preventDefault(); // un fichier lâché ici ne doit jamais remplacer la page
      const files = Array.from(e.dataTransfer.files ?? []);
      if (files.length) void joindre(questionDe(e.target), files);
    },
  };
}

/** Les questions et leurs réponses possibles : la même chose sur la carte et dans le Backlog. `sansTitre` : la question seule est déjà écrite au-dessus. */
export function Champs({ a, reponse, envoyer, sansTitre = false }: { a: Ask; reponse: ReturnType<typeof useReponse>; envoyer: () => void; sansTitre?: boolean }) {
  const { drafts, setDrafts, images, joindre, retirer, motif, answers, pick } = reponse;
  return (
    <>
      {a.questions.map((q, i) => {
        const d = drafts[i]!;
        return (
          <fieldset key={i} data-question={i} className="min-w-0">
            <legend className="mb-2 w-full bas:mb-0">
              {q.header && <span className="mr-2 inline-block rounded-full border border-line px-2 py-0.5 align-middle text-meta font-medium text-muted">{q.header}</span>}
              {!(sansTitre && a.questions.length === 1) && <span className="align-middle leading-relaxed [overflow-wrap:anywhere]">{q.question}</span>}
              {q.multiSelect && <span className="ml-2 align-middle text-xs text-muted max-md:mt-1 max-md:ml-0 max-md:block">plusieurs choix possibles</span>}
            </legend>
            <div className="space-y-1.5 bas:space-y-0">
              {q.options.map((o, j) => {
                const on = d.selected.includes(o.label);
                return (
                  <button
                    key={o.label}
                    type="button"
                    role={q.multiSelect ? "checkbox" : "radio"}
                    aria-checked={on}
                    onClick={() => pick(i, o.label)}
                    className={`group/opt flex min-h-11 w-full items-start gap-3 rounded-xl border px-3 py-2 text-left ${on ? "border-ink/40 bg-hover" : "border-transparent hover:bg-hover"}`}
                  >
                    <span
                      aria-hidden
                      className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border text-2xs font-medium ${on ? "border-ink bg-ink text-raised" : "border-line bg-surface text-muted"}`}
                    >
                      {on ? "✓" : optionLetter(j)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium [overflow-wrap:anywhere]">{o.label}</span>
                      {o.description && <span className="block text-meta leading-snug text-muted [overflow-wrap:anywhere]">{o.description}</span>}
                    </span>
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className="mt-1 shrink-0 text-muted opacity-50 group-hover/opt:opacity-100">
                      <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                );
              })}
              <Libre
                q={q}
                texte={d.other}
                images={images?.[i] ?? []}
                ecrire={(other) => setDrafts((ds) => ds.map((x, j) => (j === i ? { ...x, other } : x)))}
                joindre={(files) => void joindre(i, files)}
                retirer={(image) => retirer(i, image)}
                envoyer={() => answers && envoyer()}
              />
            </div>
          </fieldset>
        );
      })}
      {motif && (
        <p role="alert" className="text-meta leading-snug text-bad [overflow-wrap:anywhere]">
          {motif}
        </p>
      )}
    </>
  );
}

/** « Autre chose » : la réponse libre, une ligne comme les autres, au crayon ; le trombone au bout, les images dessous. */
function Libre({ q, texte, images, ecrire, joindre, retirer, envoyer }: { q: Ask["questions"][number]; texte: string; images: Image[]; ecrire: (t: string) => void; joindre: (files: File[]) => void; retirer: (image: Image) => void; envoyer: () => void }) {
  const choix = useRef<HTMLInputElement>(null);
  const [ouverte, setOuverte] = useState<number | null>(null);
  const titre = q.options.length ? `Joindre une image à : ${q.question}` : "Joindre une image";
  return (
    <div className="rounded-xl focus-within:bg-hover hover:bg-hover">
      <div className="flex min-h-11 items-center gap-1 pr-1">
        <label className="flex min-w-0 flex-1 items-center gap-3 py-1 pl-3">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="shrink-0 text-muted">
            <path d="M12.5 4.5l3 3-8 8H4.5v-3zM11 6l3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <input
            type="text"
            value={texte}
            onChange={(e) => ecrire(e.target.value)}
            onPaste={(e) => {
              const files = imageFiles(e.clipboardData);
              if (!files.length) return; // du texte : le navigateur le colle comme toujours
              e.preventDefault();
              joindre(files);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                envoyer();
              }
            }}
            placeholder={q.options.length ? "Autre chose…" : "Ta réponse…"}
            aria-label={q.options.length ? `Autre réponse à : ${q.question}` : q.question}
            className="sans-contour block min-h-9 w-full bg-transparent py-1 text-sm placeholder:text-muted"
          />
        </label>
        <input
          ref={choix}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = ""; // la même image doit pouvoir se rechoisir
            if (files.length) joindre(files);
          }}
        />
        <button type="button" data-image onClick={() => choix.current?.click()} aria-label={titre} title="Joindre une image" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:text-ink doigt:h-11 doigt:w-11">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
            <path d="M12.2 6.8 6.9 12.1a3 3 0 0 1-4.2-4.2l5.7-5.7a2 2 0 0 1 2.8 2.8L5.9 10.3a1 1 0 0 1-1.4-1.4l4.8-4.8" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {images.length > 0 && (
        <ul aria-label="Images de la réponse" className="flex flex-wrap gap-3 px-3 pt-1 pb-2 pl-11">
          {images.map((image, k) => (
            <li key={image.key} className="relative">
              <button type="button" data-image onClick={() => setOuverte(k)} title="Cliquer pour agrandir" className="block cursor-zoom-in overflow-hidden rounded-lg border border-line bg-surface hover:border-muted/50">
                <img src={image.url} alt={image.name ?? "image jointe"} className="block h-[52px] w-[72px] object-cover" />
              </button>
              <button type="button" data-image onClick={() => retirer(image)} aria-label="Retirer l'image" title="Retirer l'image" className="group/x absolute -top-2.5 -right-2.5 grid h-6 w-6 place-items-center rounded-full doigt:-top-3 doigt:-right-3 doigt:h-8 doigt:w-8">
                <span className="grid h-5 w-5 place-items-center rounded-full border border-line bg-raised text-muted group-hover/x:text-ink">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                    <path d="M2 2l6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {ouverte !== null && <ImageLightbox images={images.map((image) => ({ src: image.url, name: image.name ?? "image.png" }))} startIndex={ouverte} onClose={() => setOuverte(null)} />}
    </div>
  );
}
