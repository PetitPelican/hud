// La page Sauvegarde en un seul bloc (forme de Designer, 29/12) : l'en-tête dit où on en est avec un seul bouton, et
// la liste des agents dit ce qui part. « Envoyer » recopie les agents dans le dépôt local, puis ouvre la fenêtre
// d'envoi sur le poste : c'est elle qui demande un code et qui envoie, jamais le service ni cette page (avis
// d'Archi, garde d.1).
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import type { SauvegardeEtat } from "../../../../packages/protocol/src/index.ts";
import { alerteAcces, PAGE_AUTORISATIONS } from "../lib/github.ts";
import { avecListe } from "../lib/mentions-dit.ts";
import { entete, envoiPossible, type LigneSauvegarde, partageChoix, resteDit, totalDit } from "../lib/sauvegarde.ts";
import { usePick } from "../lib/store.ts";
import { Bascule, Chevron, DISCRET, PLEIN } from "./AtelierBase.tsx";
import { Marque } from "./Marque.tsx";
import { MentionsSauvegarde, useMentions } from "./MentionsSauvegarde.tsx";

const TON = { neutre: "text-muted", attention: "text-accent-text", mauvais: "text-bad" } as const;
/** Au téléphone, le bouton prend toute la largeur. */
const LARGE = " max-md:h-[42px] max-md:w-full";
const BORD = "border-t border-line px-4 max-md:px-3.5";

export function SauvegardePanneau({
  etat,
  lignes,
  lu,
  lecture,
  onBascule,
  onGarde,
}: {
  etat: SauvegardeEtat | null;
  lignes: LigneSauvegarde[];
  /** L'inventaire a été lu : sans lui, aucun agent coché n'est jugé absent. */
  lu: boolean;
  /** Une lecture des agents en cours, à dire. */
  lecture: string | null;
  onBascule: (cle: string) => void;
  onGarde: (choix: string[]) => void;
}) {
  const { preparerSauvegarde, loadSauvegardeEtat, ouvrirEnvoi } = usePick("preparerSauvegarde", "loadSauvegardeEtat", "ouvrirEnvoi");
  const [occupe, setOccupe] = useState<null | "prepare" | "ouvre">(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const choix = etat?.choix ?? [];
  const { presents, absents } = partageChoix(choix, lu ? lignes.flatMap((l) => (l.cle ? [l.cle] : [])) : null);
  const mentions = useMentions();
  const t = avecListe(entete(etat, presents.length), mentions.etat);
  const alerte = alerteAcces(etat);

  const agir = async (geste: "ouvrir" | "envoyer") => {
    setErreur(null);
    if (geste === "envoyer") {
      setOccupe("prepare");
      const r = await preparerSauvegarde(true);
      const e = await loadSauvegardeEtat();
      const possible = envoiPossible(r, etat?.fenetre ?? "impossible");
      if (!possible.ok) {
        // Le service garde la raison, et l'en-tête la dit ; si on ne peut pas le relire, elle se dit ici.
        if ("error" in e || e.preparation?.quand !== r.quand || r.ok) setErreur(possible.pourquoi);
        return setOccupe(null);
      }
    }
    setOccupe("ouvre");
    setErreur(await ouvrirEnvoi());
    setOccupe(null);
  };

  const envoye = etat?.envoi && (etat.envoi.etat === "ok" || etat.envoi.etat === "rien");
  // Le trait dit où en est la copie : plein et vert une fois envoyée, ambre quand GitHub est relié, pointillé avant.
  const trait = !etat?.relie ? { couleur: "var(--muted)", tirets: "2 7" } : envoye && t.ton === "neutre" ? { couleur: "var(--ok)", tirets: undefined } : { couleur: "var(--accent)", tirets: "10 10" };
  const coches = lignes.filter((l) => l.cle !== null && !l.exclu && choix.includes(l.cle)).map((l) => l.key);
  const { colonne, hauteur, milieux } = useMilieux(lignes.map((l) => l.key).join("\n"));

  return (
    <section aria-label="Sauvegarde" className="atv-flux">
      <div className="min-w-0">
        <div className="flex items-baseline gap-2 px-1 pb-2 text-[13px]">
          <h3 className="font-medium text-muted">{t.aCorriger ? "Choisis" : "Ce qui part"}</h3>
          {lu && <span className="tabular-nums">{totalDit(lignes, choix)}</span>}
          {lecture && (
            <span role="status" className="ml-auto text-muted">
              {lecture}
            </span>
          )}
        </div>
        <div ref={colonne} className="relative flex flex-col gap-2.5">
          {lignes.map((l) => (
            <LigneAgent key={l.key} l={l} coche={l.cle !== null && choix.includes(l.cle)} pret={etat !== null} onBascule={onBascule} />
          ))}
          {absents.map((cle) => (
            <div key={cle} className="atv-ca flex min-h-16 items-center gap-3 px-3.5 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <span className="block font-medium [overflow-wrap:anywhere]">{cle}</span>
                <span className="block text-[13px] text-muted">Introuvable : déplacé ou retiré.</span>
              </div>
              <button type="button" onClick={() => onGarde(choix.filter((c) => c !== cle))} className={DISCRET}>
                Décocher
              </button>
            </div>
          ))}
        </div>
        {/* Entre ce qui part et GitHub : à lire avant d'envoyer. */}
        <div className="atv-ca mt-2.5 overflow-hidden empty:hidden [&>[data-mentions]]:border-t-0">
          <MentionsSauvegarde mentions={mentions} />
        </div>
      </div>
      <svg className="traits" viewBox={`0 0 150 ${Math.max(hauteur, 1)}`} preserveAspectRatio="none" aria-hidden style={{ height: hauteur }}>
        {coches.map((k) => {
          const y = milieux[k];
          return y === undefined ? null : <path key={k} data-trait={k} d={`M4 ${y}C80 ${y} 70 ${hauteur / 2} 146 ${hauteur / 2}`} stroke={trait.couleur} strokeDasharray={trait.tirets} strokeLinecap="round" />;
        })}
      </svg>
      <div className="atv-ca depot">
        <header className="flex flex-col items-center gap-3 px-4 py-5 text-center">
        <Marque service="github" size={22} />
        <div className="min-w-0 self-stretch" role="status">
          <h2 className={`text-[15px] leading-[22px] font-semibold text-balance [overflow-wrap:anywhere] ${t.ton === "mauvais" ? "text-bad" : ""}`}>
            {etat?.relie?.depot && t.ton !== "mauvais" ? (
              <a href={`https://github.com/${etat.relie.depot.full_name}`} target="_blank" rel="noreferrer noopener" className="hover:underline hover:underline-offset-2">
                {t.titre}
              </a>
            ) : (
              t.titre
            )}
          </h2>
          <p className={`text-[13px] [overflow-wrap:anywhere] ${t.ton === "mauvais" ? "text-ink" : TON[t.ton]}`}>{occupe === "prepare" ? "HUD rassemble ce qui part…" : t.detail}</p>
        </div>
        {t.bouton && (
          <button type="button" data-sauvegarde={t.bouton.geste} disabled={t.bouton.eteint || occupe !== null} onClick={() => void agir(t.bouton!.geste)} className={(t.bouton.plein ? PLEIN : DISCRET) + LARGE}>
            {occupe === "prepare" ? "Préparation…" : occupe === "ouvre" ? "Ouverture…" : t.bouton.texte}
          </button>
        )}
        </header>
      {t.aCorriger && (
        <ul className={`${BORD} max-h-40 overflow-y-auto py-2.5 text-[13px] text-muted`}>
          {t.aCorriger.map((b) => (
            <li key={b.nom ?? b.chemins[0]} className="[overflow-wrap:anywhere]">
              {b.nom === null ? "À corriger" : `À corriger dans ${b.nom}`} :{" "}
              {b.chemins.map((c, i) => (
                <Fragment key={c}>
                  {i > 0 && ", "}
                  <span className="font-mono text-[12px] text-ink">{c}</span>
                </Fragment>
              ))}
            </li>
          ))}
        </ul>
      )}
      {(alerte || erreur) && (
        <p role="alert" className={`${BORD} py-2.5 text-[13px] text-bad [overflow-wrap:anywhere]`}>
          {erreur ?? alerte}{" "}
          {!erreur && (
            <a href={PAGE_AUTORISATIONS} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
              Le retirer sur GitHub
            </a>
          )}
        </p>
      )}
      </div>
    </section>
  );
}

/** Où tombe le milieu de chaque ligne, pour y accrocher son trait : relu quand une ligne se déplie. */
function useMilieux(cles: string) {
  const colonne = useRef<HTMLDivElement>(null);
  const [mesure, setMesure] = useState<{ hauteur: number; milieux: Record<string, number> }>({ hauteur: 0, milieux: {} });
  useLayoutEffect(() => {
    const el = colonne.current;
    if (!el) return;
    const lire = () => {
      const milieux: Record<string, number> = {};
      for (const c of el.querySelectorAll<HTMLElement>("[data-ligne]")) milieux[c.dataset["ligne"]!] = c.offsetTop + Math.min(c.offsetHeight, 64) / 2;
      setMesure({ hauteur: el.offsetHeight, milieux });
    };
    lire();
    const o = new ResizeObserver(lire);
    o.observe(el);
    return () => o.disconnect();
  }, [cles]);
  return { colonne, ...mesure };
}

function LigneAgent({ l, coche, pret, onBascule }: { l: LigneSauvegarde; coche: boolean; pret: boolean; onBascule: (cle: string) => void }) {
  const [ouvert, setOuvert] = useState(false);
  const nom = l.sorte === "équipe" ? `Équipe ${l.nom}` : l.nom;
  const depliable = !l.exclu && (l.chemins.length > 0 || l.restent.length > 0);
  const texte = (
    <>
      <span className="block font-medium [overflow-wrap:anywhere] max-md:text-[15px]">{nom}</span>
      <span className="block text-[13px] text-muted">
        {l.exclu ? "Reste toujours sur ce poste." : `${l.fichiers} fichier${l.fichiers > 1 ? "s" : ""}, ${l.taille}. ${resteDit(l)}`}
      </span>
    </>
  );
  return (
    <div data-agent={l.cle ?? l.nom} data-ligne={l.key} className="atv-ca overflow-hidden">
      <div className="relative flex min-h-16 items-center gap-3 px-3.5 py-2.5 text-sm">
        <Chevron className={`text-muted transition-transform motion-reduce:transition-none ${ouvert ? "rotate-90" : ""} ${depliable ? "" : "invisible"}`} />
        {depliable ? (
          <button type="button" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)} className="min-w-0 flex-1 text-left after:absolute after:inset-0">
            {texte}
          </button>
        ) : (
          <div className="min-w-0 flex-1">{texte}</div>
        )}
        {!l.exclu && l.cle && (
          <div className="relative flex shrink-0">
            <Bascule nom={`Sauvegarder ${l.nom}`} on={coche} disabled={!pret} onChange={() => onBascule(l.cle!)} />
          </div>
        )}
      </div>
      {ouvert && (
        <div className="max-h-64 overflow-y-auto pr-4 pb-3 pl-[42px] text-[12px] text-muted max-md:pr-3.5">
          <ul className="font-mono leading-[1.7]">
            {l.chemins.map((c) => (
              <li key={c} className="[overflow-wrap:anywhere]">
                {c}
              </li>
            ))}
          </ul>
          {l.restent.map((g) => (
            <div key={g.raison} className="mt-2">
              <div className="text-ink">
                Reste sur ce poste, {g.raison} ({g.n})
              </div>
              <ul className="font-mono leading-[1.7]">
                {g.chemins.map((c) => (
                  <li key={c} className="[overflow-wrap:anywhere]">
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
