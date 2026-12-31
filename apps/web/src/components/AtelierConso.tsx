// Atelier › Consommation (forme de Designer, 31/12/2026) : ce que chaque agent dépense, d'un poste ou de tous ; et la
// ligne « Qui consomme » de la fenêtre des forfaits, qui y mène.
import { useCallback, useEffect, useRef, useState } from "react";
import type { PeriodeConso, ProviderId } from "../../../../packages/protocol/src/index.ts";
import { PAGES } from "../lib/atelier.ts";
import { classer, dernier, nommer, partSousAgents, PERIODES, relever, type Rang, type Releve } from "../lib/conso-agents.ts";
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

function Ligne({ r, max, nomPoste, compte }: { r: Rang; max: number; nomPoste: string | null; compte: string | null }) {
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
    </>
  );
  const classe = `cn-l${r.vieux === null ? "" : " vieux"}`;
  if (!r.sessionId) return <div className={classe}>{dedans}</div>;
  return (
    <button type="button" className={classe} onClick={() => void ouvrir(r.poste, r.sessionId!)}>
      {dedans}
    </button>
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

  const nomDe = (cle: string) => (cle === ICI ? nomIci : (hotes.find((h) => h.id === cle)?.name ?? "Poste distant"));
  const compteDe = (r: Rang): string | null => {
    if (r.comptes.length > 1) return `${r.comptes.length} comptes`;
    const p = (r.poste === (actif ?? ICI) ? profils : comptes[r.poste])?.find((x) => x.id === r.comptes[0]);
    return p ? nomCompte(p) : null;
  };
  const vus = cles.map((cle) => ({ cle, r: releves[cle] }));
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
            <Ligne key={`${r.poste}|${r.sessionId}|${r.provider}`} r={r} max={max} nomPoste={tous ? nomDe(r.poste) : null} compte={compteDe(r)} />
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
