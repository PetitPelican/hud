// L'onglet Plan : où en est-on, qui fait quoi, ce qui bloque, ce qui attend l'humain. Tout vient du fichier, montré comme
// du texte. Plusieurs plans s'enchaînent : chacun se plie, et l'humain change leur ordre dans le fichier.
import { useState } from "react";
import type { Plan, PlanEtat, PlanPoint, PlanVague, PlanVue } from "../../../../packages/protocol/src/plan.ts";
import { decompte, ETAT_DIT, ilYA, incomprises, planEnCours, planFini, points, quandMaj, usePlan, vagueEnCours, vieux } from "../lib/plan-projet.ts";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { api, keep, pref, usePick } from "../lib/store.ts";
import { MoreMenu } from "./Menu.tsx";
import { D, Trait } from "./Pictos.tsx";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";

// Bleu : fait. Orange : ce qui reste. Plein ou en contour : vérifié ou pas encore, en cours ou pas commencé.
const ROND: Record<PlanEtat, string> = { "a-faire": "border border-accent", "en-cours": "bg-accent", bloque: "bg-bad", livre: "border-2 border-live", verifie: "bg-live", abandonne: "bg-muted/40" };
const TITRE_BLOC = "px-1 pt-4 pb-1.5 text-xs font-medium text-muted";

/** Vérifié, livré à vérifier, le reste. */
function Barre({ de }: { de: readonly PlanPoint[] }) {
  const d = decompte(de);
  const part = (n: number) => ({ width: `${d.total ? (n / d.total) * 100 : 0}%` });
  return (
    <span className="flex h-1.5 w-full overflow-hidden rounded-full bg-accent/40" aria-hidden>
      <span className="bg-live" style={part(d.verifie)} />
      <span className="bg-bg" style={part(d.livre)}>
        <span className="block h-full bg-live/50" />
      </span>
    </span>
  );
}

function Point({ p, depot }: { p: PlanPoint; depot?: string }) {
  const [ouvert, setOuvert] = useState(false);
  const champs = p.demandes.length || p.bloque || p.attend || p.preuve || p.note;
  return (
    <li data-point={p.numero} className="rounded-lg [content-visibility:auto] [contain-intrinsic-size:auto_52px]">
      <button type="button" aria-expanded={champs ? ouvert : undefined} onClick={() => setOuvert(!ouvert)} className="flex w-full items-start gap-2.5 rounded-lg p-2 text-left hover:bg-hover pointer-coarse:min-h-11">
        <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${ROND[p.etat]}`} />
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-2 text-sm leading-snug [overflow-wrap:anywhere] ${p.etat === "abandonne" ? "text-muted line-through" : "text-ink"}`}>{p.titre}</span>
          <span className="block text-2xs text-muted">
            {p.numero} · {p.agents.join(", ")} · {ETAT_DIT[p.etat]}
          </span>
        </span>
      </button>
      {ouvert && champs ? (
        <dl className="space-y-1 pr-2 pb-2 pl-[26px] text-xs text-muted [overflow-wrap:anywhere]">
          {p.demandes.length > 0 && (
            <div>
              Demande{p.demandes.length > 1 ? "s" : ""} :{" "}
              {p.demandes.map((n, i) => (
                <span key={n}>
                  {i > 0 && ", "}
                  {depot ? (
                    <a href={`https://github.com/${depot}/pull/${n}`} target="_blank" rel="noreferrer" className="text-accent-text underline">
                      {n}
                    </a>
                  ) : (
                    n
                  )}
                </span>
              ))}
            </div>
          )}
          {p.bloque && <div>Bloqué par {[p.bloque.qui, p.bloque.pourquoi].filter(Boolean).join(" : ")}</div>}
          {p.attend && <div>T'attend : {p.attend}</div>}
          {p.preuve && <div>Preuve : {p.preuve}</div>}
          {p.note && <div>Note : {p.note}</div>}
        </dl>
      ) : null}
    </li>
  );
}

function Incomprises({ lignes }: { lignes: string[] }) {
  return lignes.map((l, i) => (
    <li key={i} data-incomprise className="p-2 text-xs [overflow-wrap:anywhere]">
      <span className="text-bad">Ligne non comprise : </span>
      <span className="font-mono text-muted">{l}</span>
    </li>
  ));
}

function Vague({ v, ouverte, basculer, depot }: { v: PlanVague; ouverte: boolean; basculer: () => void; depot?: string }) {
  const d = decompte(v.points);
  return (
    <section data-vague={v.titre} className="border-t border-line/70">
      <button type="button" aria-expanded={ouverte} onClick={basculer} className="block w-full space-y-1.5 px-1 py-2.5 text-left hover:bg-hover pointer-coarse:min-h-11">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 text-sm font-medium text-ink [overflow-wrap:anywhere]">{v.titre}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted">
            {d.verifie} / {d.total}
          </span>
        </span>
        <Barre de={v.points} />
      </button>
      {ouverte && (
        <ul className="pb-1.5">
          {v.points.map((p) => (
            <Point key={p.numero} p={p} depot={depot} />
          ))}
          <Incomprises lignes={v.incomprises} />
        </ul>
      )}
    </section>
  );
}

const MONTE = "M8 12.5v-9M4.2 7.2 8 3.4l3.8 3.8";
const DESCEND = "M8 3.5v9M4.2 8.8 8 12.6l3.8-3.8";
const FLECHE = "grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-25 disabled:hover:bg-transparent pointer-coarse:h-11 pointer-coarse:w-11";

type Rang = { place: "fini" | "en-cours" | "ensuite"; ouvert: boolean; basculer: () => void; deplacer: { monter?: () => void; descendre?: () => void } | null; supprimer?: () => Promise<void> };

function Contenu({ plan, ecrit, cle, rang }: { plan: Plan; ecrit?: number; cle: string; rang: Rang }) {
  const tous = points(plan);
  const d = decompte(tous);
  const maj = quandMaj(plan.maj, ecrit);
  const [retrait, setRetrait] = useState<"non" | "demande" | "part">("non");
  const memoire = `plan:${cle}:${plan.titre}`;
  const [vagues, setVagues] = useState<Record<string, boolean>>(() => pref(memoire, {}));
  const basculer = (titre: string, ouverte: boolean) => {
    // Relu sur place : deux clics de suite ne s'effacent pas l'un l'autre.
    const suite = { ...pref<Record<string, boolean>>(memoire, {}), [titre]: !ouverte };
    setVagues(suite);
    keep(memoire, suite);
  };
  const attendent = tous.filter((p) => p.attend && p.etat !== "verifie" && p.etat !== "abandonne");
  const bloques = tous.filter((p) => p.etat === "bloque");
  const illisibles = incomprises(plan);
  const appelle = attendent.length;
  return (
    <section data-plan={plan.titre} aria-label={plan.titre || "Plan"} className={`rounded-xl border bg-raised p-2 ${rang.place === "en-cours" ? "border-accent/40" : "border-line"}`}>
      <div className="flex items-start">
        <button type="button" aria-expanded={rang.ouvert} onClick={rang.basculer} className="min-w-0 flex-1 space-y-1.5 rounded-lg p-1 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent">
          <span className="flex items-start gap-2">
            <Trait d={D.droite} taille={12} className={`mt-[5px] shrink-0 text-muted transition-transform ${rang.ouvert ? "rotate-90" : ""}`} />
            <h2 className={`min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere] ${rang.place === "fini" ? "text-muted" : "text-ink"}`}>{plan.titre || "Plan"}</h2>
          </span>
          <span className="block pl-5 text-xs text-muted">
            <span className={rang.place === "en-cours" ? "text-accent-text" : ""}>{rang.place === "en-cours" ? "En cours" : rang.place === "fini" ? "Terminé" : "Ensuite"}</span>
            {` · ${d.verifie} vérifié${d.verifie > 1 ? "s" : ""} sur ${d.total}`}
            {d.livre > 0 && ` · ${d.livre} à vérifier`}
            {appelle > 0 && !rang.ouvert && <span className="text-accent-text">{` · ${appelle} t'attend${appelle > 1 ? "ent" : ""}`}</span>}
          </span>
        </button>
        {rang.deplacer && (
          <span className="flex shrink-0">
            <button type="button" className={FLECHE} disabled={!rang.deplacer.monter} onClick={rang.deplacer.monter} aria-label={`Passer « ${plan.titre} » avant`} title="Passer avant">
              <Trait d={MONTE} />
            </button>
            <button type="button" className={FLECHE} disabled={!rang.deplacer.descendre} onClick={rang.deplacer.descendre} aria-label={`Passer « ${plan.titre} » après`} title="Passer après">
              <Trait d={DESCEND} />
            </button>
          </span>
        )}
        {rang.supprimer && <MoreMenu items={[{ label: "Supprimer ce plan…", danger: true, run: () => setRetrait("demande") }]} label={`Gestes sur « ${plan.titre || "Plan"} »`} className={FLECHE} />}
      </div>
      {retrait !== "non" && rang.supprimer && (
        <div role="alertdialog" aria-label={`Supprimer « ${plan.titre || "Plan"} » ?`} className="flex flex-wrap items-center justify-end gap-2 px-1 pt-2 text-sm">
          <p className="basis-full">Supprimer ce plan ? Il part à la Corbeille.</p>
          <button type="button" autoFocus disabled={retrait === "part"} onClick={() => setRetrait("non")} className="rounded-full border border-line px-3 py-1 hover:bg-hover pointer-coarse:min-h-11">
            Annuler
          </button>
          <button type="button" disabled={retrait === "part"} onClick={() => (setRetrait("part"), void rang.supprimer!().finally(() => setRetrait("non")))} className="rounded-full bg-bad px-3 py-1 font-medium text-bg disabled:opacity-50 pointer-coarse:min-h-11">
            Supprimer
          </button>
        </div>
      )}
      <div className="px-1 pt-2">
        <Barre de={tous} />
      </div>
      {rang.ouvert && (
      <>
      <div className="space-y-1.5 px-1 pt-2">
        {maj !== null && (
          <p data-plan-maj className={`text-xs ${vieux(maj, Date.now()) ? "text-accent-text" : "text-muted"}`} title={new Date(maj).toLocaleString("fr-FR")}>
            Mis à jour {ilYA(maj, Date.now())}
            {plan.responsable && ` · tenu par ${plan.responsable}`}
          </p>
        )}
        {illisibles > 0 && (
          <p role="status" className="text-xs text-bad">
            {illisibles} ligne{illisibles > 1 ? "s" : ""} non comprise{illisibles > 1 ? "s" : ""} dans le fichier.
          </p>
        )}
      </div>
      {attendent.length > 0 && (
        <section data-plan-attend>
          <h3 className={TITRE_BLOC}>Ce qui t'attend</h3>
          <ul>
            {attendent.map((p) => (
              <li key={p.numero} className="px-2 py-1.5 text-sm [overflow-wrap:anywhere]">
                <span className="block text-accent-text">{p.attend}</span>
                <span className="block text-2xs text-muted">
                  {p.numero} · {p.titre}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {bloques.length > 0 && (
        <section data-plan-bloque>
          <h3 className={TITRE_BLOC}>Bloqué</h3>
          <ul>
            {bloques.map((p) => (
              <li key={p.numero} className="px-2 py-1.5 text-sm [overflow-wrap:anywhere]">
                <span className="block text-ink">{p.titre}</span>
                <span className="block text-2xs text-muted">
                  {p.numero} · {p.bloque ? [p.bloque.qui, p.bloque.pourquoi].filter(Boolean).join(" : ") : "raison non écrite"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul>
        <Incomprises lignes={plan.incomprises} />
      </ul>
      <div className="pt-3">
        {plan.vagues.map((v, i) => {
          const ouverte = vagues[v.titre] ?? i === vagueEnCours(plan);
          return <Vague key={i + v.titre} v={v} ouverte={ouverte} basculer={() => basculer(v.titre, ouverte)} depot={plan.depot} />;
        })}
      </div>
      </>
      )}
    </section>
  );
}

/** Les plans du fichier, dans l'ordre à suivre. Celui en cours est ouvert, les autres pliés, sauf choix de l'humain. */
function Suite({ session, vue, relire }: { session: string; vue: PlanVue; relire: () => void }) {
  const { set } = usePick("set");
  const suite = vue.suite ?? (vue.plan ? [vue.plan] : []);
  const cle = `${session}:${vue.cle}`;
  const memoire = `plans:${cle}`;
  const [choix, setChoix] = useState<Record<string, boolean>>(() => pref(memoire, {}));
  const [occupe, setOccupe] = useState(false);
  const courant = planEnCours(suite);
  // Deux plans du même nom se distinguent par leur rang.
  const noms = suite.map((p, i) => (suite.findIndex((q) => q.titre === p.titre) === i ? p.titre : `${p.titre}#${i}`));
  const ouverts = suite.map((_, i) => choix[noms[i]!] ?? (suite.length === 1 || i === courant));
  const garder = (n: Record<string, boolean>) => {
    setChoix(n);
    keep(memoire, n);
  };
  const geste = async (nom: "ordre" | "supprimer", corps: object) => {
    setOccupe(true);
    try {
      await api(`/api/sessions/${encodeURIComponent(session)}/plan/${nom}`, { method: "POST", body: JSON.stringify({ cle: vue.cle, empreinte: vue.empreinte, ...corps }) });
    } catch (e) {
      set({ notice: (e as Error).message });
    }
    relire();
    setOccupe(false);
  };
  const deplacer = (de: number, vers: number) => geste("ordre", { de, vers });
  // Le plan d'un autre agent, ou d'un poste pas à jour, vient sans la version de son fichier : il se lit seulement.
  const mobile = suite.length > 1 && Boolean(vue.empreinte);
  const tout = ouverts.some(Boolean);
  return (
    <>
      {suite.length > 1 && (
        <div className="flex items-baseline gap-2 px-1 pb-2 text-xs text-muted">
          <span className="mr-auto">{suite.length} plans, dans l'ordre à suivre</span>
          <button type="button" onClick={() => garder(Object.fromEntries(noms.map((n) => [n, !tout])))} className="rounded-md hover:text-ink pointer-coarse:min-h-11">
            {tout ? "Tout plier" : "Tout déplier"}
          </button>
        </div>
      )}
      <div className="space-y-2">
        {suite.map((p, i) => (
          <Contenu
            key={noms[i]}
            plan={p}
            ecrit={vue.ecrit}
            cle={cle}
            rang={{
              place: planFini(p) ? "fini" : i === courant ? "en-cours" : "ensuite",
              ouvert: ouverts[i]!,
              basculer: () => garder({ ...choix, [noms[i]!]: !ouverts[i] }),
              deplacer: mobile ? { monter: !occupe && i > 0 ? () => void deplacer(i, i - 1) : undefined, descendre: !occupe && i < suite.length - 1 ? () => void deplacer(i, i + 1) : undefined } : null,
              supprimer: vue.empreinte ? () => geste("supprimer", { place: i }) : undefined,
            }}
          />
        ))}
      </div>
    </>
  );
}

export function PlanPanneau({ session }: { session: SessionSummary }) {
  const { set } = usePick("set");
  const [cle, setCle] = useState<string | null>(null);
  const [relu, setRelu] = useState(0);
  const vue = usePlan(session.id, cle, 3000, relu);
  return (
    <aside aria-label="Plan" className={`relative flex h-full w-full min-w-0 flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="plan" onClose={() => set({ panel: null })} />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2.5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {vue && vue.plans.length > 1 && (
          <select aria-label="Plan affiché" value={vue.cle ?? ""} onChange={(e) => setCle(e.target.value)} className="mb-3 w-full rounded-lg border border-line bg-raised px-2 py-1.5 text-sm text-ink">
            {vue.plans.map((p) => (
              <option key={p.cle} value={p.cle}>
                Plan de {p.nom}
              </option>
            ))}
          </select>
        )}
        {vue?.erreur && (
          <p role="status" className="px-1 pb-3 text-sm text-bad">
            {vue.erreur}
          </p>
        )}
        {vue?.plan ? <Suite key={`${session.id}:${vue.cle}`} session={session.id} vue={vue} relire={() => setRelu((n) => n + 1)} /> : vue && !vue.erreur ? <p className="px-1 text-sm text-muted">Il n'y a plus de plan ici.</p> : null}
      </div>
    </aside>
  );
}
