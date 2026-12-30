// Onglet « Monitoring » d'Outils & Atelier : les vérifications du CTO, leur état, la fraîcheur de leur dernier
// résultat ; un bouton les lance à la main, un écart ne part vers un agent que sur le clic (forme de Designer, 22/12).
import { useEffect, useRef, useState } from "react";
import { texteEcart, type EnvoiEcart, type MonitoringReport, type ResultatVerification, type Verification } from "../../../../packages/protocol/src/index.ts";
import { dateCourte, depuis, dureeS, etatVerif, fraicheur, frequenceTexte, heureCourte, ilYA, instant, resumeMonitoring, type EtatVerif } from "../lib/monitoring.ts";
import { usePick } from "../lib/store.ts";

const Svg = ({ children, size = 16, className = "" }: { children: React.ReactNode; size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);
const PicBon = () => (
  <Svg className="text-ok">
    <circle cx="8" cy="8" r="6" />
    <path d="M5.4 8.2 7.2 10l3.4-3.8" />
  </Svg>
);
const PicMauvais = () => (
  <Svg className="text-bad">
    <circle cx="8" cy="8" r="6" />
    <path d="M8 4.8v3.8" />
    <circle cx="8" cy="11" r=".6" fill="currentColor" />
  </Svg>
);
const PicJamais = () => (
  <Svg className="text-muted">
    <circle cx="8" cy="8" r="6" strokeDasharray="2.2 2.2" />
  </Svg>
);
const PicPasMesure = () => (
  <Svg className="text-muted">
    <circle cx="8" cy="8" r="6" />
    <path d="M4 12 12 4" />
  </Svg>
);
const PicAlarme = () => (
  <Svg className="text-bad">
    <path d="M8 2.2 14.2 13H1.8z" />
    <path d="M8 6.4v3" />
    <circle cx="8" cy="11.1" r=".6" fill="currentColor" />
  </Svg>
);
const Lecture = () => (
  <Svg size={12}>
    <path d="M5 3.5v9l7-4.5z" />
  </Svg>
);

const PIC: Record<Exclude<EtatVerif, "pas_livree">, () => React.ReactElement> = { bon: PicBon, mauvais: PicMauvais, jamais: PicJamais, pas_mesure: PicPasMesure, vieux: PicAlarme };
const ETAT_TEXTE: Record<Exclude<EtatVerif, "pas_livree">, string> = { bon: "Vérifié bon", mauvais: "Vérifié mauvais", jamais: "Jamais lancée", pas_mesure: "Pas mesuré", vieux: "Sans résultat récent" };
const ETAT_TON: Record<Exclude<EtatVerif, "pas_livree">, string> = { bon: "text-ok", mauvais: "text-bad", jamais: "text-muted", pas_mesure: "text-muted", vieux: "font-semibold text-bad" };
const ancienEtat = (r: ResultatVerification) => (r.etat === "bon" ? "vérifié bon" : r.etat === "mauvais" ? "vérifié mauvais" : "pas mesuré");
/** Le nom court d'un agent d'écart : le dernier segment d'un chemin. */
const agentCourt = (a: string) => a.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || a;

function Bouton({ plein, onClick, disabled, title, children }: { plein?: boolean; onClick?: () => void; disabled?: boolean; title?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border pr-[11px] pl-[9px] text-xs font-medium transition-colors disabled:cursor-default ${
        plein ? "border-ink bg-ink text-bg hover:opacity-90" : "border-line bg-raised text-ink hover:bg-hover disabled:text-muted disabled:hover:bg-raised"
      }`}
    >
      {children}
    </button>
  );
}

export function MonitoringTab({ rep, recharger, maintenant }: { rep: MonitoringReport | null; recharger: () => Promise<void>; maintenant: number }) {
  const { lancerVerification, envoyerEcart } = usePick("lancerVerification", "envoyerEcart");
  // Ce que l'écran a lancé lui-même, avec l'heure du clic ; s'y ajoute ce que le service dit en cours.
  const [lances, setLances] = useState<Record<string, number>>({});
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [ouverts, setOuverts] = useState<Set<string>>(new Set());
  const [envois, setEnvois] = useState<Record<string, EnvoiEcart>>({});
  const [envoiEnCours, setEnvoiEnCours] = useState<string | null>(null);
  const vus = useRef(new Set<string>());

  // Un résultat mauvais s'ouvre seul la première fois qu'il s'affiche.
  useEffect(() => {
    if (!rep) return;
    const neufs: string[] = [];
    for (const [nom, r] of Object.entries(rep.resultats)) {
      const cle = `${nom}|${r.quand}`;
      if (vus.current.has(cle)) continue;
      vus.current.add(cle);
      if (r.etat === "mauvais" && r.ecarts.length) neufs.push(nom);
    }
    if (neufs.length) setOuverts((o) => new Set([...o, ...neufs]));
  }, [rep]);

  if (!rep) return <p className="py-6 text-center text-sm text-muted">Lecture des vérifications…</p>;

  const enCours = (nom: string): number | null => lances[nom] ?? rep.enCours[nom] ?? null;
  const lancer = async (nom: string) => {
    if (enCours(nom) !== null) return;
    setLances((l) => ({ ...l, [nom]: Date.now() }));
    setErreurs(({ [nom]: _, ...e }) => e);
    const res = await lancerVerification(nom);
    if (!res.ok) setErreurs((e) => ({ ...e, [nom]: res.error }));
    await recharger();
    setLances(({ [nom]: _, ...l }) => l);
  };
  const envoyer = async (nom: string, i: number, r: ResultatVerification) => {
    const cle = `${nom}|${r.quand}|${i}`;
    setEnvoiEnCours(cle);
    const res = await envoyerEcart(nom, i, r.quand);
    setEnvoiEnCours(null);
    if (res.ok) setEnvois((e) => ({ ...e, [cle]: res.envoi }));
    else setErreurs((e) => ({ ...e, [nom]: res.error }));
  };

  const livrees = rep.liste.filter((v) => v.livree);
  const pasLivrees = rep.liste.filter((v) => !v.livree);
  const { dernier, comptes } = resumeMonitoring(rep, maintenant);
  const enAlarme = livrees.filter((v) => etatVerif(v, rep.resultats[v.nom], maintenant) === "vieux");

  const pastille = (n: number, label: string, pic: React.ReactNode, alarme = false) => (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full py-1 pr-2.5 pl-[7px] text-xs ${n === 0 ? "bg-surface text-muted opacity-55" : alarme ? "bg-bad/15 text-bad" : "bg-surface text-muted"}`}
    >
      {pic}
      <b className={`font-semibold tabular-nums ${n > 0 && alarme ? "text-bad" : "text-ink"}`}>{n}</b> {label}
    </span>
  );

  const ligne = (v: Verification) => {
    const r = rep.resultats[v.nom];
    const e = etatVerif(v, r, maintenant) as Exclude<EtatVerif, "pas_livree">;
    const Pic = PIC[e];
    const t = r ? instant(r.quand) : null;
    const f = fraicheur(v, r, maintenant);
    const depliable = Boolean(r && (r.ecarts.length > 0 || r.pas_mesure.length > 0));
    const ouvert = depliable && ouverts.has(v.nom);
    const cours = enCours(v.nom);
    const basculer = () =>
      depliable &&
      setOuverts((o) => {
        const n = new Set(o);
        if (n.has(v.nom)) n.delete(v.nom);
        else n.add(v.nom);
        return n;
      });
    const frequenceTitre = v.frequence_h > 0 ? `Attendu ${frequenceTexte(v.frequence_h)} ; alarme au-delà de ${2 * v.frequence_h} h sans résultat` : undefined;
    return (
      <div key={v.nom} className="border-line [&+&]:border-t">
        <div className={`flex items-start gap-2.5 py-3 pr-3.5 pl-2 ${ouvert ? "bg-sel" : ""}`}>
          <button
            type="button"
            onClick={basculer}
            disabled={!depliable}
            aria-expanded={depliable ? ouvert : undefined}
            aria-label={depliable ? (ouvert ? "Replier les écarts" : "Déplier les écarts") : undefined}
            className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center text-muted disabled:invisible"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className={ouvert ? "" : "-rotate-90"}>
              <path d="M4.5 6.5 8 10l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <span className="mt-0.5">
            <Pic />
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[12.5px] text-ink">{v.nom}</div>
            <div className="mt-px text-[13px] text-ink/82">{v.libelle}</div>
            <div className="mt-[3px] flex flex-wrap items-center gap-3 text-xs text-muted">
              <span>
                {frequenceTexte(v.frequence_h)} ·{" "}
                {r && t !== null ? (
                  <>
                    dernier passage{" "}
                    <span className={e === "vieux" ? "text-bad" : "text-ink"} title={dateCourte(t)}>
                      {ilYA(maintenant - t)}
                    </span>
                    {e === "vieux" ? ` · dernier résultat : ${ancienEtat(r)}` : r.duree_s !== null ? ` · ${dureeS(r.duree_s)}` : ""}
                  </>
                ) : (
                  "aucun passage"
                )}
              </span>
              {f && (
                <span title={frequenceTitre} className="relative h-1 w-[72px] shrink-0 rounded-sm bg-ink/14">
                  <i className={`absolute inset-y-0 left-0 rounded-sm ${f.ton === "gris" ? "bg-muted" : f.ton === "ambre" ? "bg-accent" : "bg-bad"}`} style={{ width: `${(f.part * 100).toFixed(1)}%` }} />
                  <b className="absolute -top-[3px] left-1/2 h-2.5 w-px bg-muted opacity-60" />
                </span>
              )}
            </div>
            {erreurs[v.nom] && <div className="mt-1 text-xs text-bad">{erreurs[v.nom]}</div>}
          </div>
          <span className={`mt-1.5 shrink-0 whitespace-nowrap text-right text-xs ${ETAT_TON[e]}`}>
            {ETAT_TEXTE[e]}
            {e === "mauvais" && r && r.ecarts.length > 0 && ` · ${r.ecarts.length} écart${r.ecarts.length > 1 ? "s" : ""}`}
          </span>
          {cours !== null ? (
            <Bouton disabled>
              <span className="h-3 w-3 animate-spin rounded-full border-[1.6px] border-line border-t-accent" />
              <span className="text-muted">En cours · {Math.max(0, Math.round((maintenant - cours) / 1000))} s</span>
            </Bouton>
          ) : (
            <Bouton plein={e === "jamais" || e === "vieux"} onClick={() => void lancer(v.nom)} title={`harnais verifie ${v.nom}`}>
              <Lecture />
              Lancer
            </Bouton>
          )}
        </div>
        {ouvert && r && (
          <div className="flex flex-col gap-1.5 bg-sel pt-1.5 pr-3.5 pb-3 pl-11">
            {r.ecarts.map((ec, i) => {
              const cible = rep.cibles[v.nom]?.[i];
              const fait = envois[`${v.nom}|${r.quand}|${i}`] ?? rep.envois[v.nom]?.[String(i)];
              const nomCible = cible?.nom ?? ec.destinataire;
              return (
                <div key={i} className="flex items-center gap-3 rounded-[10px] bg-surface px-3 py-2.5">
                  <span className="shrink-0 rounded-md bg-raised px-[7px] py-0.5 text-2xs font-medium text-muted ring-1 ring-line">{agentCourt(ec.agent)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-ink">{ec.constat}</p>
                    <p className="text-xs text-muted">Geste proposé : {ec.geste}</p>
                  </div>
                  {fait ? (
                    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted">
                      <Svg size={13} className="text-ok">
                        <path d="M3.5 8.4 6.4 11.2 12.5 4.8" />
                      </Svg>
                      Envoyé à {fait.a} à {heureCourte(fait.at)}
                    </span>
                  ) : (
                    <Bouton
                      onClick={() => void envoyer(v.nom, i, r)}
                      disabled={!cible?.sessionId || envoiEnCours !== null}
                      title={cible?.sessionId ? texteEcart(r, ec) : `Aucune session de ${nomCible} dans HUD : ouvre-la pour lui envoyer cet écart.`}
                    >
                      <Svg size={12}>
                        <path d="M2.5 8h9M8 4.5 11.5 8 8 11.5" />
                      </Svg>
                      Envoyer à {nomCible}
                    </Bouton>
                  )}
                </div>
              );
            })}
            <p className="px-0.5 pt-1 text-[11.5px] text-muted">
              Paquet {r.paquet ?? "—"}
              {r.claude_code ? ` · Claude Code ${r.claude_code}` : ""}
              {t !== null && ` · mesuré ${dateCourte(t)}`}
              {r.duree_s !== null && ` en ${dureeS(r.duree_s)}`}
              {r.pas_mesure.length > 0 && <span className="block">Pas mesuré : {r.pas_mesure.join(" · ")}</span>}
            </p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <p className="text-sm font-medium text-ink">Monitoring du harnais</p>
        <p className="mt-0.5 text-xs text-muted">
          Les {rep.liste.length || 14} vérifications du CTO. Tu les lances ici, à la main. Un écart ne part vers un agent que sur ton clic.
        </p>
      </div>

      {rep.etat !== "ok" && <div className="rounded-xl border border-bad/40 bg-raised p-3.5 text-xs text-bad">{rep.error}</div>}

      {rep.etat === "ok" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-line bg-raised px-4 py-3.5">
            <div className="flex flex-col">
              <span className="text-xs text-muted">Dernier passage</span>
              <span className="text-[22px] leading-tight font-semibold tracking-[-0.01em] tabular-nums text-ink">{dernier ? ilYA(maintenant - dernier.quand) : "jamais"}</span>
              <span className="whitespace-nowrap text-xs text-muted">{dernier ? `${dateCourte(dernier.quand)}, ${dernier.noms.join(" et ")}` : "rien n'a encore été lancé sur ce poste"}</span>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              {pastille(comptes.bon, "bon", <PicBon />)}
              {pastille(comptes.mauvais, "mauvais", <PicMauvais />)}
              {pastille(comptes.jamais, comptes.jamais > 1 ? "jamais lancées" : "jamais lancée", <PicJamais />)}
              {pastille(comptes.vieux, "sans résultat récent", <PicAlarme />, true)}
            </div>
          </div>

          {enAlarme.map((v) => {
            const r = rep.resultats[v.nom]!;
            const t = instant(r.quand) ?? maintenant;
            return (
              <div key={v.nom} className="flex items-center gap-3 rounded-[14px] border border-bad/40 bg-[color-mix(in_srgb,var(--bad)_8%,var(--raised))] px-3.5 py-3">
                <PicAlarme />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-bad">
                    {v.nom} n'a plus de résultat depuis {depuis(maintenant - t)}.
                  </p>
                  <p className="text-xs text-muted">
                    Attendue {frequenceTexte(v.frequence_h)} : au-delà de {2 * v.frequence_h} h, son constat n'est plus à jour.
                  </p>
                </div>
                {enCours(v.nom) === null && (
                  <Bouton plein onClick={() => void lancer(v.nom)}>
                    <Lecture />
                    Lancer {v.nom}
                  </Bouton>
                )}
              </div>
            );
          })}

          <h3 className="mt-1.5 text-[13px] font-medium text-muted">
            Livrées <span className="ml-1 tabular-nums">{livrees.length}</span>
          </h3>
          {livrees.length > 0 && <div className="overflow-hidden rounded-[14px] border border-line bg-bg">{livrees.map(ligne)}</div>}

          {pasLivrees.length > 0 && (
            <>
              <h3 className="mt-1.5 text-[13px] font-medium text-muted">
                Pas encore livrées <span className="ml-1 tabular-nums">{pasLivrees.length}</span>
              </h3>
              <div className="overflow-hidden rounded-[14px] border border-line bg-bg">
                {pasLivrees.map((v) => (
                  <div key={v.nom} className="flex h-[31px] items-center gap-2.5 border-line px-3.5 text-[12.5px] text-muted [&+&]:border-t">
                    <span className="w-[18px] text-right text-[11.5px] tabular-nums opacity-80">{v.numero}</span>
                    <span className="w-[92px] shrink-0 truncate font-mono text-xs">{v.nom}</span>
                    <span className="min-w-0 flex-1 truncate">{v.libelle}</span>
                    <span className="w-[110px] shrink-0 text-xs">{frequenceTexte(v.frequence_h)}</span>
                    <span className="shrink-0 rounded-full border border-dashed border-line px-2 py-px text-[11.5px]">pas encore livrée</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {Object.keys(rep.illisibles).length > 0 && (
            <p className="text-2xs text-bad">Résultat illisible : {Object.entries(rep.illisibles).map(([n, why]) => `${n} (${why})`).join(" · ")}</p>
          )}
        </>
      )}
    </div>
  );
}
