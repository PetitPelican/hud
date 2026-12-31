// Les gestes sur les dossiers des agents : mettre de côté, rattacher, supprimer. Le service décide et vérifie ;
// ici, quelle fenêtre est ouverte, l'avis qui suit un geste et son « Annuler ».
import { create } from "zustand";
import type { GesteDossierRequest, HarnaisAgentStatus, LectureSuppression } from "../../../../packages/protocol/src/index.ts";
import { nomCourt, normPath } from "./atelier.ts";
import { useReglages } from "./reglages-service.ts";
import { api, useStore } from "./store.ts";

export type Avis = { texte: string; detail: string; annuler?: GesteDossierRequest[] };
export type FenetreDossier = { sorte: "rattacher" | "ajouter" | "supprimer"; cwd: string } | null;

type Etat = {
  fenetre: FenetreDossier;
  avis: Avis | null;
  erreur: string | null;
  occupe: boolean;
};

export const useDossiers = create<Etat>(() => ({ fenetre: null, avis: null, erreur: null, occupe: false }));

export const ouvrirFenetre = (fenetre: FenetreDossier) => useDossiers.setState({ fenetre, erreur: null });

/** Envoie les gestes dans l'ordre, puis relit les agents. Rend vrai quand tout est passé. */
async function envoyer(demandes: GesteDossierRequest[], avis: Avis | null): Promise<boolean> {
  useDossiers.setState({ occupe: true, erreur: null });
  // Un seul avis à la fois : celui d'un réglage changé avant s'efface.
  useReglages.getState().oublier();
  try {
    for (const d of demandes) await api("/api/harnais/dossiers", { method: "POST", body: JSON.stringify(d) });
    await useStore.getState().loadHarnais();
    useDossiers.setState({ occupe: false, fenetre: null, avis });
    return true;
  } catch (e) {
    useDossiers.setState({ occupe: false, erreur: (e as Error).message });
    return false;
  }
}

export const ecarter = (a: HarnaisAgentStatus) =>
  envoyer([{ geste: "ecarter", cwd: a.cwd }], { texte: `« ${nomCourt(a)} » n'est plus dans tes agents.`, detail: "Rien n'est effacé.", annuler: [{ geste: "remettre", cwd: a.cwd }] });

export const remettre = (cwd: string) => envoyer([{ geste: "remettre", cwd }], null);
export const detacher = (cwd: string) => envoyer([{ geste: "detacher", cwd }], null);

/** `dossier` rejoint `agent`. « Annuler » le détache, et lui rend les dossiers qui l'avaient suivi. */
export function rattacher(dossier: HarnaisAgentStatus, agent: HarnaisAgentStatus): Promise<boolean> {
  const suivis = dossier.dossiers ?? [];
  return envoyer([{ geste: "rattacher", cwd: dossier.cwd, agent: agent.cwd }], {
    texte: `« ${dossier.name} » est rattaché à « ${agent.name} ».`,
    detail: "Rien n'est déplacé.",
    annuler: [{ geste: "detacher", cwd: dossier.cwd }, ...suivis.map((cwd): GesteDossierRequest => ({ geste: "rattacher", cwd, agent: dossier.cwd }))],
  });
}

export const annuler = () => envoyer(useDossiers.getState().avis?.annuler ?? [], null);

export const lireSuppression = (cwd: string) => api<LectureSuppression>(`/api/corbeille/dossier?cwd=${encodeURIComponent(cwd)}`);

export async function supprimer(cwd: string, nom: string, affiche: string): Promise<boolean> {
  useDossiers.setState({ occupe: true, erreur: null });
  try {
    await api("/api/corbeille/dossier", { method: "POST", body: JSON.stringify({ cwd, nom }) });
    await useStore.getState().loadHarnais();
    useDossiers.setState({ occupe: false, fenetre: null, avis: { texte: `« ${affiche} » est à la Corbeille.`, detail: "Ses conversations sont dans les archives." } });
    return true;
  } catch (e) {
    useDossiers.setState({ occupe: false, erreur: (e as Error).message });
    return false;
  }
}

/** Un chemin tel qu'on le lit : le dossier personnel en « ~ ». */
export const cheminDit = (p: string): string => p.replace(/\\/g, "/").replace(/^(?:[a-z]:)?\/(?:users|home)\/[^/]+/i, "~");

/** « 8 Mo » : ce que pèse un dossier. */
export function poidsDit(octets: number): string {
  const unites = ["o", "Ko", "Mo", "Go", "To"];
  let n = octets;
  let i = 0;
  while (n >= 1024 && i < unites.length - 1) (n /= 1024), i++;
  return `${n < 10 && i > 0 ? (Math.round(n * 10) / 10).toString().replace(".", ",") : Math.round(n)} ${unites[i]}`;
}

/** Ce qui part avec le dossier, une ligne par chose ; `alerte` : ce qui ne se retrouverait pas ailleurs. */
export function cePart(l: LectureSuppression): { texte: string; alerte?: true }[] {
  const n = (x: number, un: string, plusieurs: string) => `${x} ${x > 1 ? plusieurs : un}`;
  const g = l.git;
  return [
    { texte: `${cheminDit(l.chemin)} · ${n(l.fichiers, "fichier", "fichiers")}, ${poidsDit(l.octets)}` },
    ...(!g ? [{ texte: "Aucun historique de ses changements", alerte: true as const }] : []),
    ...(g?.nonEnregistres ? [{ texte: n(g.nonEnregistres, "changement non enregistré", "changements non enregistrés"), alerte: true as const }] : []),
    ...(g?.nonEnvoyes ? [{ texte: n(g.nonEnvoyes, "enregistrement jamais envoyé", "enregistrements jamais envoyés"), alerte: true as const }] : []),
    l.sauvegarde === "envoyee" ? { texte: "Dans ta sauvegarde" } : { texte: l.sauvegarde === "choisie" ? "Choisi pour la sauvegarde, jamais envoyée" : "Pas dans ta sauvegarde", alerte: true as const },
    ...(g && g.ailleurs !== "nulle-part" ? [{ texte: g.ailleurs === "github" ? "Ce qui est déjà sur GitHub y reste" : "Ce qui est déjà envoyé reste là-bas" }] : []),
    ...(l.rattaches ? [{ texte: l.rattaches > 1 ? `Ses ${l.rattaches} dossiers rattachés restent sur le poste` : "Son dossier rattaché reste sur le poste" }] : []),
  ];
}

/** Les agents à qui rattacher ce dossier. */
export const agentsPossibles = (agents: HarnaisAgentStatus[], cwd: string): HarnaisAgentStatus[] =>
  agents.filter((a) => a.estAgent && normPath(a.cwd) !== normPath(cwd)).sort((x, y) => x.name.localeCompare(y.name, "fr"));

/** Les dossiers connus du poste qu'on peut ajouter à cet agent. */
export function dossiersAjoutables(agents: HarnaisAgentStatus[], agent: HarnaisAgentStatus): HarnaisAgentStatus[] {
  const pris = new Set([agent.cwd, ...(agent.dossiers ?? [])].map(normPath));
  return agents.filter((a) => !pris.has(normPath(a.cwd))).sort((x, y) => x.name.localeCompare(y.name, "fr"));
}
