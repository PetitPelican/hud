// Atelier › Consommation (forme de Designer, 31/12/2026) : ce que chaque agent dépense, d'un poste ou de tous ; et la
// ligne « Qui consomme » de la fenêtre des forfaits, qui y mène.
import { useCallback, useEffect, useRef, useState } from "react";
import type { PeriodeConso, ProviderId } from "../../../../packages/protocol/src/index.ts";
import { PAGES } from "../lib/atelier.ts";
import { classer, dernier, detailler, NATURES, nommer, partSousAgents, PERIODES, relever, type Rang, type Releve } from "../lib/conso-agents.ts";
import { nomCompte } from "../lib/comptes.ts";
import { jetons } from "../lib/conso.ts";
import { ICI } from "../lib/postes.ts";
import { ouvrir, usePostes, useVueTous } from "../lib/postes-magasin.ts";
import { keep, pref, useStore } from "../lib/store.ts";
import { ouvrirPage, Tete } from "./AtelierBase.tsx";
import { Avatar } from "./AtelierVisuel.tsx";
import { LignePostes } from "./LignePostes.tsx";
import { NOM } from "./Marque.tsx";
import { D, Trait } from "./Pictos.tsx";
import "./atelier-conso.css";

const hm = (at: number) => new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const RELIRE_MS = 60_000;

/** Les relevés des postes montrés ; relus au changement de période ou de poste, puis chaque minute sous les yeux. */
function useReleves(cles: string[], periode: PeriodeConso) {
  const liste = cles.join("|");
  const [releves, setReleves] = useState<Record<string, Releve>>({});
  const tour = useRef(0);
  const lire = useCallback(() => {
    const t = ++tour.current;
    for (const cle of liste.split("|")) void relever(cle, periode).then((r) => t === tour.current && setReleves((x) => ({ ...x, [cle]: r })));
  }, [liste, periode]);
  useEffect(() => {
    // Ce qu'on savait déjà tient la place pendant la lecture.
    setReleves(Object.fromEntries(liste.split("|").map((c) => [c, dernier(c, periode)])));
    lire();
    const i = setInterval(() => document.visibilityState === "visible" && lire(), RELIRE_MS);
    return () => {
      tour.current++;
      clearInterval(i);
    };
  }, [liste, periode, lire]);
  return { releves, lire };
}

/** À quoi sont allés les jetons neufs de ces agents. */
function Natures({ rangs }: { rangs: Rang[] }) {
  const l = detailler(rangs);
  const muets = rangs.filter((r) => !r.natures);
  const tus = [...new Set(muets.filter((r) => r.provider !== "claude").map((r) => NOM[r.provider]))];
  const ancien = muets.some((r) => r.provider === "claude");
  return (
    <>
      {l && (
        <ul className="cn-nat">
          {l.map(({ nature, neufs, part }) => (
            <li key={nature} data-nature={nature}>
              <span>
                {NATURES[nature].nom}
                {NATURES[nature].note && <small>{NATURES[nature].note}</small>}
              </span>
              <i aria-hidden>
                <u style={{ width: `${(part / l[0]!.part) * 100}%` }} />
              </i>
              <b>{part < 1 ? "< 1" : Math.round(part)} %</b>
              <em>{jetons(neufs)}</em>
            </li>
          ))}
        </ul>
      )}
      {tus.length > 0 && <p className="cn-mot">{nommer(tus)} ne {tus.length > 1 ? "disent" : "dit"} pas à quoi vont les jetons.</p>}
      {ancien && <p className="cn-mot">{rangs.length > 1 ? "Un des postes a" : "Ce poste a"} un HUD trop ancien pour ce détail : mets-le à jour là-bas.</p>}
    </>
  );
}

const Fleche = ({ ouvert }: { ouvert: boolean }) => <Trait d={D.droite} taille={12} className={`cn-f shrink-0 text-muted transition-transform ${ouvert ? "rotate-90" : ""}`} />;

function Ligne({ r, max, nomPoste, compte }: { r: Rang; max: number; nomPoste: string | null; compte: string | null }) {
  const [ouvert, setOuvert] = useState(false);
  const part = partSousAgents(r);
  const qui = [nomPoste, NOM[r.provider], compte, r.vieux === null ? null : `relevé à ${hm(r.vieux)}`].filter(Boolean).join(" · ");
  const dedans = (
    <>
      <Avatar nom={r.sessionId ? r.titre : "·"} ton="muted" parcours={null} taille={26} />
      <span className="cn-n">
        <b title={r.titre}>{r.titre}</b>
        <small>{qui}</small>
      </span>
      <span className="cn-b">
        <span className="cn-j" style={{ width: `${(r.neufs / max) * 100}%` }} aria-hidden>
          <u style={{ flex: r.agent.neufs }} />
          {part !== null && <u className="s" style={{ flex: r.sousAgents.neufs }} />}
        </span>
        <small>
          {part === null ? "sans sous-agent" : `dont ${part} % par ses sous-agents`}
          <span className="md:hidden"> · {jetons(r.relus)} relus</span>
        </small>
      </span>
      <span className="cn-v">{jetons(r.neufs)}</span>
      <span className="cn-r">{jetons(r.relus)}</span>
      <Fleche ouvert={ouvert} />
    </>
  );
  return (
    <div className="cn-a">
      <button type="button" aria-expanded={ouvert} className={`cn-l${r.vieux === null ? "" : " vieux"}`} onClick={() => setOuvert(!ouvert)}>
        {dedans}
      </button>
      {ouvert && (
        <div className="cn-d">
          <Natures rangs={[r]} />
          {r.sessionId && (
            <button type="button" className="cn-o" onClick={() => void ouvrir(r.poste, r.sessionId!)}>
              Ouvrir la conversation
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Tous les agents affichés, réunis : à quoi va le forfait, sans ouvrir chacun. */
function Ensemble({ rangs }: { rangs: Rang[] }) {
  const [ouvert, setOuvert] = useState(() => pref<unknown>("conso-ensemble", true) !== false);
  const l = detailler(rangs);
  if (!l) return null;
  return (
    <div className="atv-liste mb-3" data-ensemble>
      <button type="button" aria-expanded={ouvert} className="cn-e" onClick={() => (keep("conso-ensemble", !ouvert), setOuvert(!ouvert))}>
        <b>À quoi vont les jetons neufs</b>
        {!ouvert && <span>{l.slice(0, 2).map((x) => `${NATURES[x.nature].nom} ${Math.round(x.part)} %`).join(" · ")}</span>}
        <Fleche ouvert={ouvert} />
      </button>
      {ouvert && (
        <div className="cn-d">
          <Natures rangs={rangs} />
        </div>
      )}
    </div>
  );
}

export function PageConsommation() {
  const tous = useVueTous();
  const hotes = useStore((s) => s.remoteHosts);
  const actif = useStore((s) => s.activeHostId);
  const nomIci = useStore((s) => s.nomIci);
  const profils = useStore((s) => s.accountProfiles?.profiles);
  const comptes = usePostes((s) => s.comptes);
  const [periode, setPeriode] = useState<PeriodeConso>(() => PERIODES.find((p) => p.id === pref<unknown>("conso-periode", "5h"))?.id ?? "5h");
  const choisir = (p: PeriodeConso) => (keep("conso-periode", p), setPeriode(p));
  const cles = tous ? [ICI, ...hotes.map((h) => h.id)] : [actif ?? ICI];
  const { releves, lire } = useReleves(cles, periode);
  const [poste, setPoste] = useState<string | null>(null);
  // Un poste retiré entre-temps ne laisse pas la page vide.
  const seul = poste !== null && cles.length > 1 && cles.includes(poste) ? poste : null;

  const nomDe = (cle: string) => (cle === ICI ? nomIci : (hotes.find((h) => h.id === cle)?.name ?? "Poste distant"));
  const compteDe = (r: Rang): string | null => {
    if (r.comptes.length > 1) return `${r.comptes.length} comptes`;
    const p = (r.poste === (actif ?? ICI) ? profils : comptes[r.poste])?.find((x) => x.id === r.comptes[0]);
    return p ? nomCompte(p) : null;
  };
  const vus = cles.filter((c) => !seul || c === seul).map((cle) => ({ cle, r: releves[cle] }));
  const enLecture = vus.some(({ r }) => !r?.lu && !r?.echec);
  const echecs = vus.filter(({ r }) => r?.echec);
  const rangs = classer(Object.fromEntries(vus.flatMap(({ cle, r }) => (r ? [[cle, r]] : []))));
  const max = Math.max(1, ...rangs.map((r) => r.neufs));
  const total = (f: (r: Rang) => number) => rangs.reduce((n, r) => n + f(r), 0);
  const muets = vus.flatMap(({ r }) => r?.lu?.sansJetons ?? []);
  const lus = vus.flatMap(({ r }) => (r?.lu ? [r.lu] : []));

  return (
    <div data-page-conso>
      <Tete titre={PAGES.consommation.titre} phrase={PAGES.consommation.phrase} />
      {/* Au téléphone, la barre qui porte le choix du poste est cachée derrière la page. */}
      <LignePostes tous className="-mx-2.5 mt-1 md:hidden" />
      <div className="cn-barre">
        <div className="cn-per" role="radiogroup" aria-label="Période">
          {PERIODES.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={periode === p.id} onClick={() => choisir(p.id)}>
              {p.mot}
            </button>
          ))}
        </div>
        {/* Au téléphone, la ligne des postes au-dessus fait déjà ce choix. */}
        {cles.length > 1 && (
          <div className={`cn-per cn-postes ${seul ? "" : "max-md:hidden"}`} role="radiogroup" aria-label="Poste">
            {[null, ...cles].map((c) => (
              <button key={c ?? "tous"} type="button" role="radio" aria-checked={seul === c} onClick={() => setPoste(c)}>
                {c === null ? "Tous" : nomDe(c)}
              </button>
            ))}
          </div>
        )}
        {rangs.length > 0 && (
          <p className="cn-tot">
            <span>
              <b>{jetons(total((r) => r.neufs))}</b>jetons neufs
            </span>
            <span>
              <b>{jetons(total((r) => r.relus))}</b>relus depuis le cache
            </span>
          </p>
        )}
      </div>
      {echecs.map(({ cle, r }) => (
        <div key={cle} className="cn-av" role="status">
          <i className="p" aria-hidden />
          <b className="font-medium">{r!.echec === "ancien" ? `Le HUD de ${nomDe(cle)} est trop ancien pour cette page.` : `${nomDe(cle)} ne répond pas.`}</b>
          <span>{r!.echec === "ancien" ? "Mets-le à jour là-bas." : r!.lu ? `Ses chiffres datent de ${hm(r!.lu.calcule)}.` : ""}</span>
          <button type="button" onClick={lire}>
            Réessayer
          </button>
        </div>
      ))}
      {rangs.length > 1 && <Ensemble rangs={rangs} />}
      {rangs.length > 0 && (
        <div className="atv-liste">
          <p className="cn-t">
            <span style={{ gridColumn: "1 / 3" }}>
              <i />
              L'agent
              <i className="s" />
              Ses sous-agents
            </span>
            <span className="max-md:hidden" />
            <span className="text-right max-md:hidden">Neufs</span>
            <span className="text-right max-md:hidden">Relus</span>
          </p>
          {rangs.map((r) => (
            <Ligne key={`${r.poste}|${r.sessionId}|${r.provider}`} r={r} max={max} nomPoste={tous && !seul ? nomDe(r.poste) : null} compte={compteDe(r)} />
          ))}
        </div>
      )}
      {enLecture && (
        <div className={`atv-liste ${rangs.length ? "mt-3" : ""}`} aria-busy="true">
          <p className="cn-t">
            <span style={{ gridColumn: "1 / -1" }}>Lecture des conversations…</span>
          </p>
          {(rangs.length ? [] : [70, 52, 38, 26]).map((w) => (
            <div key={w} className="cn-l" aria-hidden>
              <span className="cn-os" style={{ width: 26, height: 26, borderRadius: 99 }} />
              <span className="cn-os" style={{ width: "60%" }} />
              <span className="cn-b">
                <span className="cn-os" style={{ width: `${w}%` }} />
              </span>
            </div>
          ))}
        </div>
      )}
      {!enLecture && !rangs.length && lus.length > 0 && (
        <div className="cn-vide">
          <b className="font-medium">Rien de mesuré depuis {periode === "semaine" ? "7 jours" : hm(Math.min(...lus.map((l) => l.depuis)))}.</b>
          <span>Aucun agent n'a travaillé sur cette période.</span>
          {periode !== "semaine" && (
            <button type="button" onClick={() => choisir("semaine")}>
              Voir les 7 jours
            </button>
          )}
        </div>
      )}
      {(["claude", "antigravity", "opencode"] as ProviderId[]).map((p) => {
        const l = muets.filter((m) => m.provider === p);
        if (!l.length) return null;
        return (
          <div key={p} className="cn-sans">
            <span className="g">
              {l.slice(0, 3).map((m) => (
                <Avatar key={m.sessionId} nom={m.titre} ton="muted" parcours={null} taille={26} />
              ))}
            </span>
            <b className="font-medium">{nommer(l.map((m) => m.titre))}</b>
            <span className="q">{NOM[p]} ne donne pas ses jetons.</span>
            <button type="button" onClick={() => useStore.getState().set({ sheet: "usage" })}>
              Voir son forfait
            </button>
          </div>
        );
      })}
      {rangs.length > 0 && (
        <p className="cn-pied">
          Neufs : ce que l'agent envoie et écrit de nouveau. Relus : la conversation reprise depuis le cache, qui pèse beaucoup moins sur ton forfait.
          {periode === "5h" && " « 5 h » suit la période en cours de chaque compte Claude."}
        </p>
      )}
    </div>
  );
}

/** Dans la fenêtre des forfaits : les trois plus gros des cinq heures, et le chemin vers la page. */
export function QuiConsomme() {
  const cle = useStore((s) => s.activeHostId) ?? ICI;
  const { releves } = useReleves([cle], "5h");
  const r = releves[cle];
  const noms = r ? classer({ [cle]: r }).slice(0, 3).map((x) => x.titre) : [];
  const voir = () => {
    useStore.getState().set({ sheet: null, tab: "atelier" });
    ouvrirPage("consommation");
  };
  return (
    <button type="button" data-qui onClick={voir} className="flex w-full min-w-0 items-center gap-2.5 border-t border-line py-2 text-left text-sm hover:text-ink max-md:min-h-11">
      <span className="shrink-0 font-medium">Qui consomme</span>
      <span className="min-w-0 flex-1 truncate text-muted">{noms.length ? noms.join(", ") : r?.lu ? "Rien depuis 5 h" : r?.echec ? "Non lu" : "Lecture…"}</span>
      <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] text-muted">
        Tout voir
        <Trait d={D.droite} taille={12} />
      </span>
    </button>
  );
}
