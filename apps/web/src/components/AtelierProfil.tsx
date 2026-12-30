// « Changer de profil », sous « Rôle » dans la fiche d'un agent : choisir la fiche, lire ce que ça change, confirmer. Le service
// arrête l'agent, pose la fiche, le relance et relit son état. Un paquet trop ancien se dit.
import { useEffect, useRef, useState } from "react";
import type { ApercuProfil, CaseFiche, EtatProfil, ResultatProfil } from "../../../../packages/protocol/src/profil.ts";
import type { HarnaisAgentStatus, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import type { AgentRegle, ReglagesEtat } from "../../../../packages/protocol/src/reglages.ts";
import { nomCourt, normPath } from "../lib/atelier.ts";
import { ecrireTexte, lireTexte } from "../lib/brouillons.ts";
import { groupesApercu, nomProfil, ouRelire, phraseCopie, phraseRefus, reglagesFiche } from "../lib/profil.ts";
import { ditEffort, ditJetons, ditModele } from "../lib/reglage-defaut.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { api, useStore } from "../lib/store.ts";
import { DISCRET, PLEIN, useGeste } from "./AtelierBase.tsx";
import { useEntretien } from "./AtelierTaches.tsx";
import { Picto } from "./AtelierVisuel.tsx";
import { Select } from "./Select.tsx";

/** `vers` : changer de fiche ; `annuler` : revenir en arrière. */
type Geste = { vers: string } | { annuler: true };
type Ecrire = (a: { name: string; cwd: string }, ecrire: (id: string) => void) => Promise<void>;

const TOUCHE = " max-md:min-h-11";
const occupee = (s: SessionSummary) => s.status !== "idle" && s.status !== "closed" && s.status !== "error";

export function ProfilAgent({ agent, ecrire, reglages, regle }: { agent: HarnaisAgentStatus; ecrire: Ecrire; reglages: ReglagesEtat | null; regle: AgentRegle | null }) {
  const cwd = agent.cwd;
  const [etat, setEtat] = useState<EtatProfil | null>(null);
  const [panneau, setPanneau] = useState<"choisir" | "annuler" | null>(null);
  const [vers, setVers] = useState("");
  const [apercu, setApercu] = useState<ApercuProfil | null>(null);
  const [resultat, setResultat] = useState<ResultatProfil | null>(null);
  const [occupe, setOccupe] = useState<"apercu" | "application" | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [perime, setPerime] = useState(false);
  const demande = useRef(0);
  const titre = useRef<HTMLHeadingElement>(null);
  const ouvreur = useRef<HTMLButtonElement | null>(null);
  const types = useStore((s) => s.harnais?.toolTypes) ?? [];
  const travaille = useStore((s) => Object.values(s.sessions).some((x) => x.kind !== "chat" && normPath(x.cwd) === normPath(cwd) && occupee(x)));

  const lireEtat = () =>
    api<EtatProfil>(`/api/harnais/profil?cwd=${encodeURIComponent(cwd)}`).then(
      (e) => (setEtat(e), e),
      (e: Error) => (setErreur(e.message), null),
    );
  // Le composant est neuf pour chaque agent (`key` au point d'accroche) : rien à remettre à zéro.
  useEffect(() => {
    void lireEtat();
  }, []);
  useEffect(() => {
    if (panneau) titre.current?.focus();
  }, [panneau]);

  const fermer = () => {
    demande.current++;
    setPanneau(null);
    setApercu(null);
    setOccupe(null);
    ouvreur.current?.focus();
  };

  const corps = (g: Geste, empreinte?: string | null, vues?: CaseFiche[]) => JSON.stringify({ cwd, ...g, ...(empreinte ? { empreinte } : {}), ...(vues?.length ? { vues } : {}) });
  const voir = async (g: Geste) => {
    const n = ++demande.current;
    setApercu(null);
    setErreur(null);
    setOccupe("apercu");
    const r = await api<ApercuProfil>("/api/harnais/profil/apercu", { method: "POST", body: corps(g) }).catch((e: Error) => {
      if (n === demande.current) setErreur(e.message);
      return null;
    });
    if (n !== demande.current) return; // une autre fiche a été choisie entre-temps
    setApercu(r);
    setOccupe(null);
  };

  const ouvrir = (quoi: "choisir" | "annuler", bouton: HTMLButtonElement) => {
    ouvreur.current = bouton;
    setPanneau(quoi);
    setResultat(null);
    setApercu(null);
    setErreur(null);
    setPerime(false);
    setVers("");
    if (quoi === "annuler") void voir({ annuler: true });
  };

  const geste: Geste | null = panneau === "annuler" ? { annuler: true } : vers ? { vers } : null;

  const appliquer = async () => {
    const r = apercu?.rapport;
    if (!geste || !r?.ok) return;
    setOccupe("application");
    setErreur(null);
    setPerime(false);
    const fait = await api<ResultatProfil>("/api/harnais/profil/appliquer", { method: "POST", body: corps(geste, r.empreinte, apercu?.ecrase) }).catch((e: Error) => {
      setErreur(`Pas de réponse : ${e.message}. Son état est relu ci-dessus.`);
      return null;
    });
    setOccupe(null);
    if (fait?.code === "apercu_perime") {
      setPerime(true);
      return void voir(geste);
    }
    await lireEtat();
    if (!fait) return;
    setResultat(fait);
    setPanneau(null);
    ouvreur.current?.focus();
    // La fiche a réglé à part son modèle, son effort, son plafond, et peut changer son rôle : l'écran se relit.
    void useReglages.getState().lire();
    void useStore.getState().loadHarnais();
  };

  if (!etat && erreur) return <div role="alert" className="text-sm text-bad">{erreur}</div>;
  if (etat && !etat.disponible && etat.ancien) return <Ancien />;
  if (!etat?.disponible) return null;
  const actuel = etat.etat;
  const refusEtat = actuel && !actuel.ok ? phraseRefus(actuel.code, actuel.message) : null;
  const lisible = actuel?.ok ? actuel : null;
  const rapport = apercu?.rapport?.ok ? apercu.rapport : null;
  const refus = apercu && !rapport ? phraseRefus(apercu.code, apercu.message, apercu.detail) : null;
  const propre = regle ? reglages?.reglages.agents[regle.cle] : undefined;
  const moteur = regle?.service ?? null;
  const modelePropre = moteur ? propre?.modeles?.[moteur] : undefined;
  // Les cases que l'humain a réglées à part et que la fiche remplacerait, dites avec leur valeur.
  const ecrasees = (apercu?.ecrase ?? []).map((c) => {
    if (c === "modele") return reglages && moteur && modelePropre ? `Modèle (${ditModele(reglages, { service: moteur, id: modelePropre })})` : "Modèle";
    if (c === "effort") return reglages && propre?.effort ? `Effort (${ditEffort(reglages, moteur, propre.effort)})` : "Effort";
    return propre?.plafond !== undefined ? `Plafond de contexte (${ditJetons(propre.plafond)})` : "Plafond de contexte";
  });

  return (
    <>
      <div data-reglage="Profil" className={lisible?.annulable ? "flex-wrap" : ""}>
        <Picto nom="livre" />
        <span className="x">
          <b>Profil</b>
          <span className="mu">
            {etat.erreur || refusEtat ? <span className="text-bad" title={etat.detail ?? refusEtat?.detail ?? undefined}>{etat.erreur ?? refusEtat!.phrase}</span> : [lisible && nomProfil(lisible.avant, etat.fiches), phraseCopie(lisible?.copie ?? null)].filter(Boolean).join(". ")}
          </span>
        </span>
        {lisible && (
          <span className={`flex flex-wrap justify-end gap-2 max-md:w-full max-md:justify-start max-md:pl-[30px] ${lisible.annulable ? "w-full" : ""}`}>
            {lisible.annulable && (
              <button type="button" disabled={occupe === "application"} onClick={(e) => ouvrir("annuler", e.currentTarget)} className={DISCRET + TOUCHE}>
                Annuler le changement
              </button>
            )}
            {etat.fiches.length > 0 && (
              <button type="button" disabled={occupe === "application"} onClick={(e) => ouvrir("choisir", e.currentTarget)} className={DISCRET + TOUCHE}>
                Changer de profil
              </button>
            )}
          </span>
        )}
      </div>
      {panneau && (
        <div className="atv-nu">
          <div className="space-y-3 px-4 py-3.5 text-sm max-md:px-3.5" data-profil="panneau" onKeyDown={(e) => e.key === "Escape" && occupe !== "application" && (e.stopPropagation(), fermer())}>
            <h3 ref={titre} tabIndex={-1} className="font-medium outline-none">
              {panneau === "annuler" ? "Revenir au profil d'avant" : "Changer de profil"}
            </h3>
            {panneau === "choisir" && (
              <Select
                aria-label={`Fiche de ${agent.name}`}
                size="md"
                className="w-full md:max-w-sm"
                menuMinWidth={260}
                placeholder="Choisir une fiche…"
                disabled={occupe === "application"}
                value={vers}
                onChange={(v) => {
                  setVers(v);
                  setPerime(false);
                  void voir({ vers: v });
                }}
                options={etat.fiches.map((f) => ({ value: f.id, label: f.id === lisible?.avant ? `${f.nom} (actuel, reposer)` : f.nom, hint: f.resume || undefined }))}
              />
            )}
            {perime && <p role="status" className="text-accent-text">L'agent ou la fiche a changé depuis l'aperçu : en voici un nouveau.</p>}
            {occupe === "apercu" && <p role="status" className="text-muted">Lecture de ce qui changerait…</p>}
            {refus && (
              <p role="alert" title={refus.detail ?? undefined} className="text-bad [overflow-wrap:anywhere]">
                {refus.phrase}
              </p>
            )}
            {rapport && (
              <>
                <p className="text-muted">
                  {nomProfil(rapport.avant, etat.fiches)} → <span className="font-medium text-ink">{nomProfil(rapport.apres, etat.fiches)}</span>
                </p>
                {reglagesFiche(rapport.fiche).length > 0 && <p className="text-[13px] text-muted">{reglagesFiche(rapport.fiche).join(" · ")}</p>}
                {ecrasees.length > 0 && (
                  <p role="status" className="text-accent-text [overflow-wrap:anywhere]">
                    Tu avais réglé à part : {ecrasees.join(", ")}. La fiche le remplace ; « Annuler le changement » le rend.
                  </p>
                )}
                <div className="grid gap-3 md:grid-cols-2">
                  {groupesApercu(rapport, types).map((g) => (
                    <section key={g.titre} aria-label={g.titre} className="min-w-0 rounded-lg border border-line bg-surface px-3 py-2.5">
                      <h4 className={`text-[13px] font-medium ${g.titre === "Gagné" ? "text-ok" : g.titre === "Perdu" ? "text-bad" : "text-muted"}`}>{g.titre}</h4>
                      {g.lignes.map((l) => (
                        <p key={l.nom} className="mt-1 text-[13px] [overflow-wrap:anywhere]">
                          <span className="text-muted">{l.nom} : </span>
                          {l.valeurs.join(", ")}
                        </p>
                      ))}
                    </section>
                  ))}
                </div>
                {rapport.a_relire.length > 0 && (
                  <section aria-label="À relire" className="rounded-lg border border-line bg-surface px-3 py-2.5">
                    <h4 className="text-[13px] font-medium text-accent-text">À relire : écrit à la main, rien n'est réécrit</h4>
                    {rapport.a_relire.map((x) => (
                      <p key={x.fichier + x.ligne} className="mt-1 text-[13px] [overflow-wrap:anywhere]">
                        <span className="text-muted">{ouRelire(x.fichier, x.ligne)} : </span>
                        {x.texte}
                      </p>
                    ))}
                  </section>
                )}
                <p className="text-[13px] text-muted">Sa mémoire, son travail en cours et son code ne sont pas touchés. S'il est ouvert, il est arrêté puis relancé sur sa conversation.</p>
              </>
              )}
              {erreur && <p role="alert" className="text-bad">{erreur}</p>}
              {travaille && <p role="status" className="text-accent-text">Il travaille : attends la fin de son tour.</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" disabled={occupe === "application"} onClick={fermer} className={DISCRET + TOUCHE}>
                  Fermer
                </button>
                {rapport && (
                  <button type="button" disabled={travaille || occupe !== null} onClick={() => void appliquer()} className={PLEIN + TOUCHE}>
                    {occupe === "application" ? "Changement en cours…" : panneau === "annuler" ? "Confirmer le retour" : "Confirmer le changement"}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        {resultat && <Bilan resultat={resultat} nom={nomProfil(resultat.etat?.avant ?? null, etat.fiches)} demander={resultat.ok ? () => void ecrire(agent, (id) => ecrireTexte(id, [lireTexte(id), "Cite le titre de ta fiche de profil."].filter(Boolean).join("\n"))) : null} qui={nomCourt(agent)} />}
    </>
  );
}

/** Le paquet ne connaît pas encore les profils : la ligne reste et le dit, avec la mise à jour si une attend. */
function Ancien() {
  const geste = useEntretien(0, true).maj.find((p) => p.geste?.fait.quoi === "maj")?.geste ?? null;
  const { dit, bouton } = useGeste({ geste });
  return (
    <div data-reglage="Profil">
      <Picto nom="livre" />
      <span className="x">
        <b>Profil</b>
        <span className="mu">Indisponible : outils partagés trop anciens</span>
        {dit && <span className="block text-bad">{dit}</span>}
      </span>
      {bouton}
    </div>
  );
}

function Bilan({ resultat: r, nom, qui, demander }: { resultat: ResultatProfil; nom: string; qui: string; demander: (() => void) | null }) {
  const refus = r.ok ? null : phraseRefus(r.code, r.message, r.detail);
  return (
    <div className="atv-nu">
      <div role={r.ok ? "status" : "alert"} className="space-y-1.5 px-4 py-3.5 text-sm max-md:px-3.5 [overflow-wrap:anywhere]">
        {refus ? (
          <p className="text-bad" title={refus.detail ?? undefined}>
            {refus.phrase}
          </p>
        ) : (
          <p>
            <span className="font-medium text-ok">Fait.</span> Relu : {nom}.{" "}
            {r.relance === "fait" ? `${qui} a redémarré.` : r.relance === "plus_tard" ? `${qui} le prendra à son prochain démarrage.` : ""}
          </p>
        )}
        {!r.ok && r.etat?.ok && <p className="text-muted">Son profil relu : {nom}.</p>}
        {r.manques.map((m) => (
          <p key={m} className={r.ok && r.relance !== "echec" ? "text-accent-text" : "text-bad"}>
            {m}
          </p>
        ))}
        {demander && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[13px] text-muted">Pour le vérifier auprès de lui (la question est préparée, rien ne part) :</span>
            <button type="button" onClick={demander} className={DISCRET + TOUCHE}>
              Lui demander sa fiche
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
