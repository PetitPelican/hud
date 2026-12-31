// « À faire » : la todo de l'agent, en court dans Suivi, en entier dans sa page (forme de Designer, 29/12/2026).
// Le fichier de l'agent reste la seule source : chaque geste part au service, qui rend la liste relue.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TodoArchive, TodoDormante, TodoGeste, TodoLigne, TodoReponse, TodoVue } from "../../../../packages/protocol/src/todo.ts";
import type { PlanEntry, Question } from "../../../../packages/protocol/src/index.ts";
import { ecrireTexte, lireTexte } from "../lib/brouillons.ts";
import { ecart, placeAuLacher } from "../lib/reordonner.ts";
import { useRelecture } from "../lib/relecture.ts";
import { memeQuestion, sansPosees } from "../lib/questions.ts";
import { api, useStore } from "../lib/store.ts";
import { avantDe, avecListe, DE_SESSION, parEtat } from "../lib/todo.ts";
import { Carte, Rubrique, VoirPlus } from "./Parallele.tsx";
import { Arc, D, Trait } from "./Pictos.tsx";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
/** `doigt:` (styles.css) : au doigt comme au téléphone, les cibles font 44 px. */
const BOUTON = `h-[30px] whitespace-nowrap rounded-lg border px-[11px] text-meta hover:bg-hover disabled:opacity-50 doigt:h-11 doigt:px-3.5 ${FOCUS}`;
const PLEIN = `${BOUTON} border-line bg-raised text-ink`;
const NU = `${BOUTON} border-transparent text-muted hover:text-ink`;
const ENSUITE = 8;
const AUCUNE: TodoDormante[] = [];

type Vue = TodoVue | { erreur: string };
type Dit = { texte: string; annule?: string; erreur?: boolean };

export type Todo = ReturnType<typeof useTodo>;

/** La todo de la session, relue au fil du travail, et les gestes dessus. `null` : une conversation, qui n'en a pas. */
export function useTodo(sessionId: string | null, tick: unknown, plan: PlanEntry[] | null) {
  const [vue, setVue] = useState<Vue | null>(null);
  const [dit, setDit] = useState<Dit | null>(null);
  const [occupe, setOccupe] = useState(false);
  const fil = useRef<Promise<unknown>>(Promise.resolve());
  const base = `/api/sessions/${sessionId}/todo`;
  const lire = useCallback(() => api<TodoVue>(base).catch((e: Error): Vue => ({ erreur: e.message })), [base]);
  useRelecture(sessionId, tick, lire, setVue);

  const lignes = useMemo(() => avecListe(vue && "lignes" in vue ? vue.lignes : [], plan), [vue, plan]);
  const presente = lignes.length > 0 || Boolean(vue && ("erreur" in vue || vue.presente));
  const ecrivable = Boolean(vue && "presente" in vue && vue.presente);

  /** Un geste après l'autre : aucun n'est perdu parce que le précédent est en route. Un refus se dit, et la liste se relit. */
  const envoyer = useCallback(
    <T,>(f: () => Promise<T>): Promise<T | null> => {
      const geste = fil.current.then(async () => {
        setOccupe(true);
        try {
          return await f();
        } catch (e) {
          setDit({ texte: (e as Error).message, erreur: true });
          setVue(await lire());
          return null;
        } finally {
          setOccupe(false);
        }
      });
      fil.current = geste;
      return geste;
    },
    [lire],
  );
  const recu = useCallback((r: TodoReponse) => {
    setVue(r.vue);
    setDit({ texte: r.dit, ...(r.annule ? { annule: r.annule } : {}) });
  }, []);
  const faire = useCallback(
    async (geste: TodoGeste) => {
      const r = await envoyer(() => api<TodoReponse>(`${base}/gestes`, { method: "POST", body: JSON.stringify(geste) }));
      if (r) recu(r);
      return r;
    },
    [base, envoyer, recu],
  );
  const annuler = useCallback(async () => {
    if (!dit?.annule) return;
    const geste = dit.annule;
    const r = await envoyer(() => api<{ vue: TodoVue }>(`${base}/annuler`, { method: "POST", body: JSON.stringify({ geste }) }));
    if (!r) return;
    setVue(r.vue);
    setDit(null);
  }, [base, dit, envoyer]);
  const apercu = useCallback(() => envoyer(() => api<TodoArchive>(`${base}/archive`)), [base, envoyer]);
  const archiver = useCallback(async () => {
    const r = await envoyer(() => api<TodoReponse>(`${base}/archive`, { method: "POST" }));
    if (r) recu(r);
  }, [base, envoyer, recu]);

  const sommeil = (vue && "lignes" in vue && vue.sommeil) || AUCUNE;
  const sommeilErreur = (vue && "lignes" in vue && vue.sommeilErreur) || null;

  return { sessionId, lignes, sommeil, sommeilErreur, presente, ecrivable, erreur: vue && "erreur" in vue ? vue.erreur : null, dit, occupe, faire, annuler, apercu, archiver };
}

const Repere = ({ l, court }: { l: TodoLigne; court: boolean }) => {
  if (l.s === "cours" && court) return <Arc />;
  if (l.s === "fini") return <Trait d={D.ok} />;
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="block shrink-0">
      <circle cx="8" cy="8" r="6" />
      {l.s === "cours" || l.s === "comm" ? <path d="M8 4.6a3.4 3.4 0 0 1 0 6.8z" fill="currentColor" stroke="none" /> : <path d="M5.4 8.2l1.8 1.8 3.4-3.8" className="opacity-0 group-hover/case:opacity-100 group-focus-visible/case:opacity-100" />}
    </svg>
  );
};

const Poignee = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    {[4.5, 8, 11.5].map((y) => (
      <g key={y}>
        <circle cx="6" cy={y} r="1.1" />
        <circle cx="10" cy={y} r="1.1" />
      </g>
    ))}
  </svg>
);

const Segments = ({ l }: { l: TodoLigne }) => (
  <span role="img" aria-label={`Étape ${l.n} sur ${l.etapes!.length}`} className="mt-[9px] mb-[3px] flex max-w-[220px] gap-[3px]">
    {l.etapes!.map((e, i) => (
      <i key={i} className={`h-1 flex-1 rounded ${e.etat === "fait" ? "bg-live" : e.etat === "ici" ? "bg-accent" : "bg-accent/40"}`} />
    ))}
  </span>
);

type Actions = {
  ouvrir: (id: string, l: TodoLigne) => void;
  faire: (g: TodoGeste) => void;
  repondre: (l: TodoLigne) => void;
  saisir: (e: React.PointerEvent<HTMLButtonElement>) => void;
  fleche: (e: React.KeyboardEvent<HTMLButtonElement>, l: TodoLigne) => void;
};

const Ligne = memo(function Ligne({ l, id, ouvert, prise, page, travaille, premiere, a }: { l: TodoLigne; id: string; ouvert: boolean; prise: boolean; page: boolean; travaille: boolean; premiere: boolean; a: Actions }) {
  const attend = l.s === "attend";
  const cours = l.s === "cours";
  const fixe = l.cle === DE_SESSION;
  // Un chantier se coche étape par étape : sa case vaut pour celle où il en est.
  const aCocher = l.etape ?? l.cle;
  const geste = l.s === "fini" ? "Remettre à faire" : l.etape ? "Marquer l'étape comme faite" : "Marquer comme fait";
  const ici = l.etapes?.[(l.n ?? 1) - 1];
  return (
    <div data-rang={id} className={`rounded-lg motion-safe:transition-transform ${ouvert ? "my-0.5 bg-sel" : ""}`}>
      <div className={`group/ligne relative flex items-start rounded-lg ${ouvert ? "" : "focus-within:bg-hover hover:bg-hover"}`}>
        {attend || fixe ? (
          <span className={`grid h-9 w-9 shrink-0 place-items-center text-muted doigt:h-11 doigt:w-10`}>{attend ? <i className="h-2 w-2 rounded-full bg-accent" /> : <Repere l={l} court={travaille} />}</span>
        ) : (
          <button type="button" title={geste} aria-label={`${geste} : ${l.t}`} onClick={() => a.faire({ type: "cocher", cle: aCocher, fait: l.s !== "fini" })} className={`group/case grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:text-ink doigt:h-11 doigt:w-10 ${FOCUS}`}>
            <Repere l={l} court={travaille} />
          </button>
        )}
        <button type="button" aria-expanded={ouvert} onClick={() => a.ouvrir(id, l)} className={`min-h-9 min-w-0 flex-1 rounded-md py-2 pr-1.5 text-left text-sm [overflow-wrap:anywhere] ${l.s === "fini" ? "text-muted" : ""} doigt:min-h-11 doigt:py-3 ${FOCUS}`}>
          <span className="block">{l.t}</span>
          {attend && !page && <small className={`mt-px block text-xs leading-[17px] text-accent-text doigt:text-meta`}>Attend ta réponse</small>}
          {cours && l.etapes && (
            <>
              <Segments l={l} />
              {!ouvert && ici && (
                <small className={`mt-px block text-xs leading-[17px] text-muted doigt:text-meta`}>
                  Étape {l.n} sur {l.etapes.length} : {ici.titre}
                </small>
              )}
            </>
          )}
        </button>
        {prise && (
          <button
            type="button"
            data-prise={l.cle}
            title="Glisser pour changer l'ordre"
            aria-label={`Déplacer : ${l.t}. Flèches haut et bas.`}
            onPointerDown={a.saisir}
            onKeyDown={(e) => a.fleche(e, l)}
            className={`grid h-9 w-[30px] shrink-0 cursor-grab touch-none place-items-center rounded-lg text-muted opacity-0 group-hover/ligne:opacity-100 hover:text-ink focus-visible:opacity-100 doigt:h-11 doigt:w-11 doigt:opacity-100 ${FOCUS}`}
          >
            <Poignee />
          </button>
        )}
      </div>
      {ouvert && (
        <div className={`pr-3 pb-3 pl-9 text-meta leading-[19px] text-muted [overflow-wrap:anywhere] doigt:pl-10`}>
          {l.etapes && (
            <ul className="mb-2.5">
              {l.etapes.map((e, i) => (
                <li key={i} className={`flex gap-2 py-[3px] ${e.etat === "ici" ? "text-ink" : ""}`}>
                  <span className={`grid h-[19px] w-3.5 shrink-0 place-items-center ${e.etat === "fait" ? "text-live" : "text-accent"}`}>{e.etat === "ici" ? <i className="h-[7px] w-[7px] rounded-full bg-accent" /> : e.etat === "fait" ? <Trait d={D.ok} taille={14} /> : <i className="h-[11px] w-[11px] rounded-full border border-current" />}</span>
                  <span className="min-w-0">{e.titre}</span>
                </li>
              ))}
            </ul>
          )}
          {l.d && <p className="mb-2">{l.d}</p>}
          {l.fin && <p className="mb-2">Fini quand : {l.fin}</p>}
          {!fixe && l.s !== "fini" && (
            <div className="flex flex-wrap gap-1.5">
              {attend ? (
                <button type="button" className={PLEIN} onClick={() => a.repondre(l)}>
                  Répondre
                </button>
              ) : (
                <>
                  {!cours && (
                    <button type="button" className={PLEIN} onClick={() => a.faire({ type: "maintenant", cle: l.cle })}>
                      Faire maintenant
                    </button>
                  )}
                  {l.s === "suite" && !premiere && (
                    <button type="button" className={PLEIN} onClick={() => a.faire({ type: "premier", cle: l.cle })}>
                      Mettre en premier
                    </button>
                  )}
                  <button type="button" className={NU} onClick={() => a.faire({ type: "retirer", cle: l.cle })}>
                    Retirer
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

/** La zone qui défile autour d'un élément. */
function defilant(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
}

/**
 * Glisser une ligne par sa poignée, à la souris comme au doigt : elle suit le pointeur, les autres s'écartent, la liste
 * défile près de ses bords. Les lignes sont bougées sans redessiner la liste ; au lâcher, un seul geste part.
 */
function glisser(e: React.PointerEvent<HTMLButtonElement>, poser: (depart: number, arrivee: number) => void): () => void {
  const prise = e.currentTarget;
  const item = prise.closest<HTMLElement>("[data-rang]")!;
  const zone = item.parentElement!;
  const rangs = [...zone.querySelectorAll<HTMLElement>(":scope > [data-rang]")];
  const depart = rangs.indexOf(item);
  const boite = defilant(zone);
  const defile0 = boite?.scrollTop ?? 0;
  const milieux = rangs.map((r) => r.offsetTop + r.offsetHeight / 2);
  const hauteur = item.offsetHeight;
  const y0 = e.clientY;
  let y = y0;
  let arrivee = depart;
  let image = 0;
  prise.setPointerCapture(e.pointerId);
  item.classList.add("relative", "z-10", "bg-sel", "shadow-lg", "ring-1", "ring-line");
  item.style.transition = "none";
  const bouger = () => {
    const dy = y - y0 + (boite?.scrollTop ?? 0) - defile0;
    item.style.transform = `translateY(${dy}px)`;
    arrivee = placeAuLacher(milieux, depart, milieux[depart]! + dy);
    rangs.forEach((r, i) => {
      if (i !== depart) r.style.transform = `translateY(${ecart(i, depart, arrivee) * hauteur}px)`;
    });
  };
  const defiler = () => {
    if (boite) {
      const r = boite.getBoundingClientRect();
      const bord = 56;
      const pas = y < r.top + bord ? -Math.ceil((r.top + bord - y) / 6) : y > r.bottom - bord ? Math.ceil((y - r.bottom + bord) / 6) : 0;
      if (pas) {
        const avant = boite.scrollTop;
        boite.scrollTop += pas;
        if (boite.scrollTop !== avant) bouger();
      }
    }
    image = requestAnimationFrame(defiler);
  };
  image = requestAnimationFrame(defiler);
  const fini = (pose: boolean) => {
    cancelAnimationFrame(image);
    prise.removeEventListener("pointermove", suivre);
    prise.removeEventListener("pointerup", lacher);
    prise.removeEventListener("pointercancel", abandonner);
    removeEventListener("keydown", echap, true);
    item.classList.remove("relative", "z-10", "bg-sel", "shadow-lg", "ring-1", "ring-line");
    for (const r of rangs) r.style.transform = r.style.transition = "";
    if (pose && arrivee !== depart) poser(depart, arrivee);
  };
  const suivre = (ev: PointerEvent) => {
    y = ev.clientY;
    bouger();
  };
  const lacher = () => fini(true);
  const abandonner = () => fini(false);
  const echap = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    fini(false);
  };
  prise.addEventListener("pointermove", suivre);
  prise.addEventListener("pointerup", lacher);
  prise.addEventListener("pointercancel", abandonner);
  addEventListener("keydown", echap, true);
  return abandonner;
}

/** Des lignes, leur dépli et leur glisser. `suite` : les clés de tout « Ensuite », pour situer un déplacement. */
function useLignes(todo: Todo, page: boolean, travaille: boolean) {
  const [ouvert, setOuvert] = useState<string | null>(null);
  const viser = useRef<string | null>(null);
  const racine = useRef<HTMLDivElement>(null);
  const suite = useMemo(() => todo.lignes.filter((l) => l.s === "suite").map((l) => l.cle), [todo.lignes]);
  const courant = useRef({ todo, suite });
  courant.current = { todo, suite };
  const abandon = useRef<(() => void) | null>(null);
  useEffect(() => () => abandon.current?.(), []);
  // Après les flèches, la poignée garde la main sur la tâche déplacée.
  useLayoutEffect(() => {
    if (!viser.current) return;
    const el = racine.current?.querySelector<HTMLElement>(`[data-prise="${viser.current}"]`);
    if (el) {
      el.focus();
      viser.current = null;
    }
  }, [todo.lignes]);

  const actions = useMemo<Actions>(() => {
    const deplacer = async (depart: number, arrivee: number, garderMain: boolean) => {
      const { todo: t, suite: s } = courant.current;
      const avant = avantDe(s, depart, arrivee);
      if (avant === undefined) return;
      const r = await t.faire({ type: "deplacer", cle: s[depart]!, avant });
      if (garderMain && r?.cle) viser.current = r.cle;
    };
    return {
      ouvrir: (id, l) => {
        // La même question attend dans le Backlog : la ligne l'y ouvre, pour n'avoir qu'un endroit où répondre.
        const { timelines, sentAsks, set } = useStore.getState();
        const { sessionId } = courant.current.todo;
        const q = l.s === "attend" && sessionId ? memeQuestion(l.t, (timelines[sessionId]?.asks ?? []).filter((x) => !sentAsks.includes(x.requestId))) : undefined;
        if (q) return set({ panel: "rail", backlogVise: q.requestId });
        setOuvert((o) => (o === id ? null : id));
      },
      faire: (g) => {
        setOuvert(null);
        void courant.current.todo.faire(g);
      },
      repondre: (l) => {
        const { sessionId } = courant.current.todo;
        if (!sessionId) return;
        const deja = lireTexte(sessionId);
        ecrireTexte(sessionId, `${deja}${deja && !deja.endsWith("\n") ? "\n" : ""}À propos de « ${l.t} » : `);
        useStore.getState().set({ joindre: { sessionId, n: Date.now() }, ...(window.innerWidth < 1024 ? { panel: null } : {}) });
      },
      saisir: (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        // Les lignes montrées sont les premières d'« Ensuite » : leur rang à l'écran est leur rang dans la suite.
        abandon.current = glisser(e, (depart, arrivee) => void deplacer(depart, arrivee, false));
      },
      fleche: (e, l) => {
        const sens = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
        if (!sens) return;
        e.preventDefault();
        const k = courant.current.suite.indexOf(l.cle);
        void deplacer(k, k + sens, true);
      },
    };
  }, []);

  const lignes = (ls: TodoLigne[], prise = false) => {
    const vus = new Map<string, number>();
    return ls.map((l) => {
      // Deux blocs identiques portent la même clé : leur rang les distingue à l'écran (le service, lui, refusera).
      const n = vus.get(l.cle) ?? 0;
      vus.set(l.cle, n + 1);
      const id = `${l.cle}#${n}`;
      return <Ligne key={id} id={id} l={l} a={actions} ouvert={ouvert === id} prise={prise} page={page} travaille={travaille} premiere={suite[0] === l.cle} />;
    });
  };
  return { racine, lignes, fermer: () => setOuvert(null) };
}

function Ajouter({ todo }: { todo: Todo }) {
  const [texte, setTexte] = useState("");
  return (
    <form
      className="flex items-center rounded-lg focus-within:bg-hover"
      onSubmit={(e) => {
        e.preventDefault();
        if (texte.trim()) void todo.faire({ type: "ajouter", texte: texte.trim() }).then((r) => r && setTexte(""));
      }}
    >
      <span className={`grid h-9 w-9 shrink-0 place-items-center text-muted doigt:h-11 doigt:w-10`}>
        <Trait d="M8 3.5v9M3.5 8h9" />
      </span>
      <input value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={500} placeholder="Ajouter une tâche" aria-label="Ajouter une tâche" enterKeyHint="done" className={`h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted doigt:h-11 doigt:text-base`} />
    </form>
  );
}

const Erreur = ({ todo }: { todo: Todo }) => (todo.erreur ? <p className="px-2.5 py-1.5 text-meta text-bad">La todo ne se lit pas : {todo.erreur}</p> : null);

/** Dans Suivi : ce qui attend, la tâche en cours, les trois suivantes. `asks` : les questions déjà montrées au-dessus. */
export function AFaire({ todo, asks, travaille, voirTout }: { todo: Todo; asks: readonly { questions: Question[] }[]; travaille: boolean; voirTout: () => void }) {
  const L = useLignes(todo, false, travaille);
  if (!todo.presente) return null;
  const e = parEtat(todo.lignes);
  const attend = sansPosees(e.attend, asks);
  const reste = Math.max(0, e.suite.length - 3) + e.comm.length;
  return (
    <Rubrique
      titre="À faire"
      cote={
        (todo.lignes.length > 0 || todo.sommeil.length > 0) && (
          <button type="button" onClick={voirTout} className={`rounded-md text-xs text-muted hover:text-ink max-sm:min-h-10 ${FOCUS}`}>
            Tout voir
          </button>
        )
      }
    >
      <div ref={L.racine}>
        <Carte>
          <Erreur todo={todo} />
          {L.lignes(attend)}
          {L.lignes(e.cours)}
          {e.suite.length > 0 && <div className="relative flex flex-col">{L.lignes(e.suite.slice(0, 3), true)}</div>}
          {reste > 0 && <VoirPlus onClick={voirTout}>{reste > 1 ? `Et ${reste} autres` : "Et une autre"}</VoirPlus>}
          {todo.ecrivable && !attend.length && !e.cours.length && !e.suite.length && <Ajouter todo={todo} />}
        </Carte>
      </div>
    </Rubrique>
  );
}

function Pli({ ouvert, basculer, titre, n }: { ouvert: boolean; basculer: () => void; titre: string; n: number }) {
  return (
    <button type="button" aria-expanded={ouvert} onClick={basculer} className={`flex h-9 w-full items-center gap-2 rounded-lg px-1.5 text-left text-meta text-muted hover:bg-hover hover:text-ink doigt:h-11 ${FOCUS}`}>
      <Trait d={D.droite} taille={12} className={`motion-safe:transition-transform ${ouvert ? "rotate-90" : ""}`} />
      <span>{titre}</span>
      <span className={`ml-auto text-xs tabular-nums doigt:text-meta`}>{n}</span>
    </button>
  );
}

/** « Archiver les finies » : le nombre vient de l'essai à blanc du paquet, puis deux boutons. */
function Archiver({ todo, total }: { todo: Todo; total: number }) {
  const [apercu, setApercu] = useState<TodoArchive | null>(null);
  if (!apercu)
    return (
      <button type="button" disabled={todo.occupe} onClick={() => void todo.apercu().then(setApercu)} className={`${PLEIN} mt-1.5 ml-1.5 self-start`}>
        {todo.occupe ? "Lecture…" : "Archiver les finies"}
      </button>
    );
  const { taches, chantiers } = apercu;
  const rien = !taches && !chantiers;
  const restent = Math.max(0, total - taches - chantiers);
  const partent = [taches ? `${taches} tâche${taches > 1 ? "s finies" : " finie"}` : "", chantiers ? `${chantiers} chantier${chantiers > 1 ? "s finis" : " fini"}` : ""].filter(Boolean).join(" et ");
  return (
    <div className="mt-1.5 rounded-xl border border-line bg-raised p-3 text-meta leading-[19px]">
      <p className="mb-2.5">
        {rien
          ? "Rien à archiver : l'outil garde celles-ci (étapes d'un chantier ouvert, constats à rejouer)."
          : `${partent} ${taches + chantiers > 1 ? "partent" : "part"} aux archives. ${restent > 1 ? `Les ${restent} autres ne bougent pas.` : "Le reste ne bouge pas."}`}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {!rien && (
          <button type="button" className={PLEIN} disabled={todo.occupe} onClick={() => void todo.archiver().then(() => setApercu(null))}>
            Archiver
          </button>
        )}
        <button type="button" className={NU} onClick={() => setApercu(null)}>
          {rien ? "Fermer" : "Annuler"}
        </button>
      </div>
    </div>
  );
}

/** Une liste repliée qui s'allonge à la demande. */
function Repliee({ titre, ls, rendre }: { titre: string; ls: TodoLigne[]; rendre: (ls: TodoLigne[]) => React.ReactNode }) {
  const [ouvert, setOuvert] = useState(false);
  const [tout, setTout] = useState(false);
  const vues = tout ? ls : ls.slice(0, ENSUITE);
  return (
    <>
      <Pli ouvert={ouvert} basculer={() => setOuvert(!ouvert)} titre={titre} n={ls.length} />
      {ouvert && (
        <Carte>
          {rendre(vues)}
          {ls.length > vues.length && <VoirPlus onClick={() => setTout(true)}>Voir les {ls.length - vues.length} suivantes</VoirPlus>}
        </Carte>
      )}
    </>
  );
}

/** « 2026-12-30 » : « 30/12 ». */
const jourCourt = (le: string) => `${le.slice(8, 10)}/${le.slice(5, 7)}`;

/** Ce que le paquet a rangé faute de mouvement : replié, un « Reprendre » par bloc. */
function EnSommeil({ todo }: { todo: Todo }) {
  const [ouvert, setOuvert] = useState(false);
  const [tout, setTout] = useState(false);
  const liste = useRef<HTMLDivElement>(null);
  const viser = useRef<{ i: number; ls: TodoDormante[] } | null>(null);
  const ls = todo.sommeil;
  const vues = tout ? ls : ls.slice(0, ENSUITE);
  // La ligne reprise s'en va : la main passe à celle qui prend sa place.
  useLayoutEffect(() => {
    const v = viser.current;
    if (!v || todo.occupe || v.ls === ls) return;
    const boutons = liste.current?.querySelectorAll<HTMLButtonElement>("[data-reprendre]");
    boutons?.[Math.min(v.i, boutons.length - 1)]?.focus();
    viser.current = null;
  }, [ls, todo.occupe]);
  return (
    <div ref={liste}>
      <Pli ouvert={ouvert} basculer={() => setOuvert(!ouvert)} titre="En sommeil" n={ls.length} />
      {ouvert && (
        <Carte>
          <ul>
            {vues.map((d, i) => (
              <li key={`${d.cle}#${i}`} className="flex items-start gap-2 rounded-lg py-1 pr-1 pl-2.5 hover:bg-hover">
                <span className="min-w-0 flex-1 py-1 text-sm [overflow-wrap:anywhere]">
                  {d.t}
                  <small className="mt-px block text-xs leading-[17px] text-muted doigt:text-meta">
                    {d.etapes === undefined ? "" : `Chantier de ${d.etapes} étape${d.etapes > 1 ? "s" : ""} · `}en sommeil depuis le {jourCourt(d.le)}
                  </small>
                </span>
                <button
                  type="button"
                  data-reprendre
                  disabled={todo.occupe}
                  aria-label={`Reprendre : ${d.t}`}
                  onClick={() => {
                    viser.current = { i, ls };
                    void todo.faire({ type: "reprendre", cle: d.cle });
                  }}
                  className={`${PLEIN} shrink-0`}
                >
                  Reprendre
                </button>
              </li>
            ))}
          </ul>
          {ls.length > vues.length && <VoirPlus onClick={() => setTout(true)}>Voir les {ls.length - vues.length} suivantes</VoirPlus>}
        </Carte>
      )}
    </div>
  );
}

/** La page « À faire », dans la barre comme le détail d'un sous-agent. */
export function PageAFaire({ todo, travaille, retour }: { todo: Todo; travaille: boolean; retour: () => void }) {
  const L = useLignes(todo, true, travaille);
  const [tout, setTout] = useState(false);
  const e = parEtat(todo.lignes);
  const vues = tout ? e.suite : e.suite.slice(0, ENSUITE);
  // La dernière reprise emporte la section et son bouton : la main revient en tête de la page.
  const tete = useRef<HTMLButtonElement>(null);
  const dormait = useRef(todo.sommeil.length);
  useEffect(() => {
    if (dormait.current && !todo.sommeil.length && !todo.occupe && document.activeElement === document.body) tete.current?.focus();
    if (!todo.occupe) dormait.current = todo.sommeil.length;
  }, [todo.sommeil, todo.occupe]);
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement | null;
      if (ev.key !== "Escape" || ev.defaultPrevented || useStore.getState().sheet || el?.closest("input, textarea, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]")) return;
      ev.preventDefault();
      retour();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [retour]);
  return (
    <div ref={L.racine} className="flex flex-col gap-6">
      <div className="flex flex-col items-start gap-2">
        <button ref={tete} type="button" onClick={retour} className={`-mt-1.5 -ml-0.5 inline-flex h-[30px] items-center gap-1.5 rounded-lg pr-2 pl-1 text-meta text-muted hover:bg-hover hover:text-ink max-sm:h-10 ${FOCUS}`}>
          <Trait d={D.gauche} />
          Suivi
        </button>
        <h1 className="px-1.5 text-base leading-[22px] font-semibold">À faire</h1>
      </div>
      <Erreur todo={todo} />
      {e.attend.length > 0 && (
        <Rubrique titre="Attend ta réponse">
          <Carte>{L.lignes(e.attend)}</Carte>
        </Rubrique>
      )}
      {e.cours.length > 0 && (
        <Rubrique titre="Maintenant">
          <Carte>{L.lignes(e.cours)}</Carte>
        </Rubrique>
      )}
      <Rubrique titre="Ensuite" cote={e.suite.length > 0 && <span className="text-xs tabular-nums">{e.suite.length}</span>}>
        <Carte>
          <div className="relative flex flex-col">{L.lignes(vues, true)}</div>
          {e.suite.length > vues.length && <VoirPlus onClick={() => setTout(true)}>Voir les {e.suite.length - vues.length} suivantes</VoirPlus>}
          {todo.ecrivable && <Ajouter todo={todo} />}
        </Carte>
      </Rubrique>
      {todo.sommeilErreur && <p className="px-2.5 text-meta text-bad">Le sommeil ne se lit pas : {todo.sommeilErreur}</p>}
      {(e.comm.length > 0 || e.fini.length > 0 || todo.sommeil.length > 0) && (
        <section className="flex flex-col gap-0.5">
          {e.comm.length > 0 && <Repliee titre="Commencées, laissées de côté" ls={e.comm} rendre={(ls) => L.lignes(ls)} />}
          {e.fini.length > 0 && (
            <>
              <Repliee titre="Finies" ls={e.fini} rendre={(ls) => L.lignes(ls)} />
              <Archiver todo={todo} total={todo.lignes.length} />
            </>
          )}
          {todo.sommeil.length > 0 && <EnSommeil todo={todo} />}
        </section>
      )}
    </div>
  );
}

/** Ce que le dernier geste a fait, avec « Annuler » ; un refus s'y dit aussi. */
export function DitTodo({ todo }: { todo: Todo }) {
  return (
    <div role="status" className="shrink-0 px-3.5">
      {todo.dit && (
        <div className="mb-2.5 flex items-center gap-3 rounded-[10px] border border-line bg-raised px-3 py-[9px] text-meta">
          <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${todo.dit.erreur ? "text-bad" : ""}`}>{todo.dit.texte}</span>
          {todo.dit.annule && (
            <button type="button" disabled={todo.occupe} onClick={() => void todo.annuler()} className={`min-h-6 rounded-md font-medium disabled:opacity-50 doigt:min-h-11 ${FOCUS}`}>
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  );
}
