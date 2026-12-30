// La feuille courte « Vérifier et créer » : nom, métier, objectif, dossier, service. Rien n'est créé sans le
// clic final ; « Tous les réglages » ouvre la création en trois étapes, préremplie.
import { useEffect, useRef, useState } from "react";
import { useAide } from "../../lib/aide.ts";
import { cleanFolderName, demandeCreation, membresEquipe, prefixeEquipe } from "../../lib/creation.ts";
import { useServices } from "../../lib/services.ts";
import { useCrees } from "../../lib/cto.ts";
import { useMoteurNouveaux } from "../../lib/reglages-service.ts";
import { usePick, useStore } from "../../lib/store.ts";
import type { ProviderId } from "../../../../../packages/protocol/src/index.ts";
import { Select } from "../Select.tsx";
import { PrerequisPoste } from "./PrerequisPoste.tsx";
import { D, METIERS, Trait } from "./icones.tsx";
import "./aide.css";

export function FeuilleCreation() {
  const feuille = useAide((a) => a.feuille)!;
  const { harnais, loadHarnais, createAgent, openAgentSession, openTeamSessions, providers, draftProvider, set } = usePick("harnais", "loadHarnais", "createAgent", "openAgentSession", "openTeamSessions", "providers", "draftProvider", "set");
  const { etat } = useServices();
  const utilisables = providers.filter((p) => p.available && etat(p.id) !== "a-connecter" && etat(p.id) !== "absent");
  const [nom, setNom] = useState(feuille.nom);
  const [profil, setProfil] = useState(feuille.profil);
  const [objectif, setObjectif] = useState(feuille.objectif);
  const [choisi, setChoisi] = useState<ProviderId | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [existe, setExiste] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const equipe = feuille.forme === "equipe";
  const prefere = useMoteurNouveaux() ?? draftProvider;
  const provider = choisi ?? utilisables.find((p) => p.id === prefere)?.id ?? utilisables[0]?.id ?? draftProvider;
  const fiches = harnais?.profiles ?? [];
  // Une bibliothèque de fiches peut ne pas avoir le métier demandé : la première alors, et le choix le montre.
  const fiche = equipe ? null : (fiches.find((f) => f.id === profil) ?? fiches[0] ?? null);
  const racine = harnais?.atelierRoot ?? "";
  const dossier = racine ? `${racine.replace(/[\\/]+$/, "")}${racine.includes("\\") ? "\\" : "/"}${cleanFolderName(nom) || "…"}` : "…";
  const p = { ...feuille, nom: cleanFolderName(nom), profil: fiche?.id ?? "", objectif };
  const pret = Boolean(p.nom && racine && !occupe);

  useEffect(() => {
    if (!harnais) void loadHarnais();
  }, [harnais, loadHarnais]);
  useEffect(() => {
    if (!feuille.nom || window.innerWidth >= 768) champ.current?.focus();
    const touche = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector('[role="listbox"]')) return;
      e.stopPropagation();
      useAide.setState({ feuille: null });
    };
    window.addEventListener("keydown", touche, true);
    return () => window.removeEventListener("keydown", touche, true);
  }, []);
  // À blanc : un dossier qui existe déjà se dit avant le clic.
  useEffect(() => {
    setExiste(false);
    if (!p.nom || !racine) return;
    let la = true;
    const t = setTimeout(() => void createAgent(demandeCreation({ p, fiche, parentDir: racine, provider, dryRun: true })).then((r) => la && setExiste(r.ok && r.alreadyExists)), 400);
    return () => {
      la = false;
      clearTimeout(t);
    };
  }, [p.nom, racine, equipe]);

  const fermer = () => useAide.setState({ feuille: null });
  const tousLesReglages = () => {
    useAide.setState({ feuille: null, prerempli: { ...p, nom } });
    set({ sheet: "create_agent" });
  };
  const creer = async () => {
    if (!pret) return;
    setOccupe(true);
    setErreur(null);
    const r = await createAgent(demandeCreation({ p, fiche, parentDir: racine, provider, dryRun: false }));
    if (!r.ok) {
      setErreur(r.error ?? "La création a échoué.");
      return setOccupe(false);
    }
    const premier = r.createdAgents[0];
    const rate = equipe
      ? await openTeamSessions(membresEquipe(r.createdAgents, prefixeEquipe(p.nom)), provider, feuille.premier_message)
      : await openAgentSession(premier?.cwd ?? r.cwd, provider, premier?.name ?? p.nom, feuille.premier_message);
    setOccupe(false);
    if (rate) return setErreur(`Créé dans ${r.cwd}, mais ouverture impossible : ${rate}`);
    const ouverte = useStore.getState().activeId;
    if (feuille.origine && ouverte) useCrees.getState().noter(feuille.origine, ouverte);
    useAide.setState({ feuille: null });
    useAide.getState().finir();
  };

  return (
    <div className="ad ad-voi" onMouseDown={(e) => e.target === e.currentTarget && fermer()}>
      <form
        className="ad-cre"
        role="dialog"
        aria-modal="true"
        aria-label="Vérifier avant de créer"
        onSubmit={(e) => {
          e.preventDefault();
          void creer();
        }}
      >
        <div className="h">
          <div>
            <h2>{equipe ? "Ton équipe" : "Ton agent"}</h2>
            <p className="ad-gris">Vérifie, change ce que tu veux, puis crée.</p>
          </div>
          <button type="button" className="ad-ic" onClick={fermer} aria-label="Fermer">
            <Trait d={D.non} />
          </button>
        </div>
        <PrerequisPoste />
        <div className="ad-du">
          <label className="ad-ch">
            <span>Nom</span>
            <input ref={champ} value={nom} maxLength={64} onChange={(e) => setNom(e.target.value)} placeholder="Ex. Site, Veille" />
          </label>
          <div className="ad-ch">
            <span>{equipe ? "Forme" : "Métier"}</span>
            {equipe ? (
              <div className="v">PO, QA et OPS</div>
            ) : (
              <Select aria-label="Métier" size="md" className="ad-select" value={fiche?.id ?? ""} onChange={setProfil} options={fiches.map((f) => ({ value: f.id, label: METIERS.find((m) => m.id === f.id)?.nom ?? f.name }))} />
            )}
          </div>
        </div>
        <label className="ad-ch">
          <span>Objectif</span>
          <textarea rows={2} value={objectif} maxLength={600} onChange={(e) => setObjectif(e.target.value)} placeholder="En une phrase, si tu veux." />
        </label>
        <div className="ad-du">
          <div className="ad-ch">
            <span>Dossier</span>
            <div className="v">
              <span className="ad-mu" data-dossier title={dossier}>
                {dossier}
              </span>
            </div>
          </div>
          <div className="ad-ch">
            <span>Service</span>
            <Select aria-label="Service" size="md" className="ad-select" value={provider} onChange={(v) => setChoisi(v as ProviderId)} options={(utilisables.length ? utilisables : providers).map((s) => ({ value: s.id, label: s.name }))} />
          </div>
        </div>
        {existe && <p className="ad-note">Ce dossier existe déjà : HUD le complète, ce qui y est reste.</p>}
        {erreur && (
          <p role="alert" className="ad-note ad-rate">
            {erreur}
          </p>
        )}
        <div className="ad-ac">
          <button type="button" className="ad-tx" data-reglages onClick={tousLesReglages}>
            Tous les réglages
          </button>
          <button className="ad-pl" data-valider disabled={!pret}>
            {occupe ? "Création…" : equipe ? "Créer l'équipe et ouvrir" : "Créer l'agent et ouvrir"}
          </button>
        </div>
      </form>
    </div>
  );
}
