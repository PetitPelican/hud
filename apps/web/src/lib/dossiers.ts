// Les gestes sur les dossiers des agents : mettre de côté, rattacher, supprimer. Le service décide et vérifie ;
// ici, quelle fenêtre est ouverte, l'avis qui suit un geste et son « Annuler ».
import { create } from "zustand";
import type { GesteDossierRequest, HarnaisAgentStatus, LectureSuppression } from "../../../../packages/protocol/src/index.ts";
import { nomCourt, normPath } from "./atelier.ts";
import { useReglages } from "./reglages-service.ts";
import { api, useStore } from "./store.ts";

export type Avis = { texte: string; detail: string; annuler?: GesteDossierRequest[] };
export type FenetreDossier = { sorte: "rattacher" | "ajouter" | "supprimer"; cwd: string } | { sorte: "rattacher-lot" | "supprimer-lot"; cwds: string[] } | null;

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
  let faits = 0;
  try {
    for (const d of demandes) await api("/api/harnais/dossiers", { method: "POST", body: JSON.stringify(d) }).then(() => faits++);
    await useStore.getState().loadHarnais();
    useDossiers.setState({ occupe: false, fenetre: null, avis });
    return true;
  } catch (e) {
    // Arrêté en chemin : ce qui est passé se montre, et l'erreur dit combien.
    if (faits) await useStore.getState().loadHarnais();
    useDossiers.setState({ occupe: false, erreur: `${faits ? `${faits} sur ${demandes.length} fait${faits > 1 ? "s" : ""}, puis arrêté : ` : ""}${(e as Error).message}` });
    return false;
  }
}

export const ecarter = (a: HarnaisAgentStatus) =>
  envoyer([{ geste: "ecarter", cwd: a.cwd }], { texte: `« ${nomCourt(a)} » n'est plus dans tes agents.`, detail: "Rien n'est effacé.", annuler: [{ geste: "remettre", cwd: a.cwd }] });

export const ecarterTous = (l: HarnaisAgentStatus[]) =>
  l.length === 1
    ? ecarter(l[0]!)
    : envoyer(l.map((a) => ({ geste: "ecarter", cwd: a.cwd })), { texte: `${l.length} dossiers ne sont plus dans tes agents.`, detail: "Rien n'est effacé.", annuler: l.map((a) => ({ geste: "remettre", cwd: a.cwd })) });

export const remettre = (cwd: string) => envoyer([{ geste: "remettre", cwd }], null);
export const detacher = (cwd: string) => envoyer([{ geste: "detacher", cwd }], null);

/** Ces dossiers rejoignent `agent`. « Annuler » les détache, et rend à chacun les dossiers qui l'avaient suivi. */
export const rattacherTous = (l: HarnaisAgentStatus[], agent: HarnaisAgentStatus): Promise<boolean> =>
  envoyer(l.map((d) => ({ geste: "rattacher", cwd: d.cwd, agent: agent.cwd })), {
    texte: l.length === 1 ? `« ${l[0]!.name} » est rattaché à « ${agent.name} ».` : `${l.length} dossiers sont rattachés à « ${agent.name} ».`,
    detail: "Rien n'est déplacé.",
    annuler: l.flatMap((d): GesteDossierRequest[] => [{ geste: "detacher", cwd: d.cwd }, ...(d.dossiers ?? []).map((cwd): GesteDossierRequest => ({ geste: "rattacher", cwd, agent: d.cwd }))]),
  });
export const rattacher = (dossier: HarnaisAgentStatus, agent: HarnaisAgentStatus) => rattacherTous([dossier], agent);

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

/** L'un après l'autre ; un refus n'arrête pas les autres. Rend ceux qui sont restés, avec la raison. */
export async function supprimerTous(l: { cwd: string; nom: string; affiche: string }[]): Promise<{ cwd: string; raison: string }[]> {
  useDossiers.setState({ occupe: true, erreur: null });
  const restes: { cwd: string; raison: string }[] = [];
  for (const { cwd, nom } of l)
    await api("/api/corbeille/dossier", { method: "POST", body: JSON.stringify({ cwd, nom }) }).catch((e: Error) => restes.push({ cwd, raison: e.message }));
  await useStore.getState().loadHarnais();
  const n = l.length - restes.length;
  const avis = n ? { texte: n > 1 ? `${n} dossiers sont à la Corbeille.` : `« ${l.find((x) => !restes.some((r) => r.cwd === x.cwd))!.affiche} » est à la Corbeille.`, detail: "Leurs conversations sont dans les archives." } : null;
  useDossiers.setState({ occupe: false, avis, ...(restes.length ? {} : { fenetre: null }) });
  return restes;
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
export const agentsPossibles = (agents: HarnaisAgentStatus[], ...cwds: string[]): HarnaisAgentStatus[] =>
  agents.filter((a) => a.estAgent && !cwds.some((c) => normPath(a.cwd) === normPath(c))).sort((x, y) => x.name.localeCompare(y.name, "fr"));

/** Les dossiers connus du poste qu'on peut ajouter à cet agent. */
export function dossiersAjoutables(agents: HarnaisAgentStatus[], agent: HarnaisAgentStatus): HarnaisAgentStatus[] {
  const pris = new Set([agent.cwd, ...(agent.dossiers ?? [])].map(normPath));
  return agents.filter((a) => !pris.has(normPath(a.cwd))).sort((x, y) => x.name.localeCompare(y.name, "fr"));
}
