// Les réglages moteur par moteur et le changement de plusieurs agents, côté écran (forme de Designer du 30/12) :
// ce que chaque case dit, la liste groupée d'un rôle, et ce qu'un changement fera vraiment. Sans React, testé tel quel.
import type { ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import type { AgentRegle, LigneRole, ReglagesEtat } from "../../../../packages/protocol/src/reglages.ts";
import { compteSuivant } from "./comptes.ts";
import { agentsDits, choixModeles, effortMoteur, lotPret, modeleMoteur, modelesDe, MOTEURS, NOMS_SERVICE, nomModele, SUIT, type ChoixLot, type Option } from "./reglage-defaut.ts";
import { modeLabel } from "./reglages.ts";

/** OpenCode n'a que deux autorisations, traduites en règles par HUD ; les autres gardent les noms de leurs modes. */
export function nomAutorisation(s: ProviderId, mode: string): string {
  if (s === "opencode" && mode === "default") return "Ask";
  if (s === "opencode" && mode === "bypassPermissions") return "Allow all";
  return modeLabel({ id: mode, name: mode }).name;
}

/** Ce qui s'applique à une nouvelle session de ce moteur quand l'agent n'a rien choisi. */
export function ditAutorisation(etat: ReglagesEtat, s: ProviderId): string {
  const mode = etat.reglages.moteurs[s].autorisations ?? etat.enService[s]?.autorisations;
  return mode ? nomAutorisation(s, mode) : `Celles de ${NOMS_SERVICE[s]}`;
}

/** Ce que suit un agent de ce rôle sur ce moteur : le rôle s'il le dit, sinon le moteur. */
export function suivi(etat: ReglagesEtat, classe: AgentRegle["classe"], s: ProviderId): { modele: string | null; effort: string | null } {
  const role = etat.reglages.roles[classe];
  return { modele: role.modeles[s] ?? modeleMoteur(etat, s), effort: role.effort !== SUIT ? role.effort : effortMoteur(etat, s) };
}

// ── La liste groupée d'un rôle ────────────────────────────────────────────────

/** La case d'un rôle : « Par défaut », un modèle avec sa marque, ou les marques et « 2 modèles ». */
export function apercuRole(etat: ReglagesEtat, role: LigneRole): { marques: ProviderId[]; texte: string } {
  const marques = MOTEURS.filter((s) => role.modeles[s]);
  if (!marques.length) return { marques, texte: "Par défaut" };
  return { marques, texte: marques.length === 1 ? nomModele(etat, { service: marques[0]!, id: role.modeles[marques[0]!]! }) : `${marques.length} modèles` };
}

/** Une coche par groupe ; « Par défaut » en tête quand aucun moteur n'est réglé. */
export function listeRole(etat: ReglagesEtat, role: LigneRole): { options: Option[]; coches: string[] } {
  const options: Option[] = [{ value: SUIT, label: "Par défaut", hint: "Celui de chaque moteur" }];
  const coches: string[] = MOTEURS.some((s) => role.modeles[s]) ? [] : [SUIT];
  for (const s of MOTEURS) {
    const choisi = role.modeles[s];
    const modeles = modelesDe(etat, s);
    if (!modeles.length && !choisi) continue;
    const groupe = `Sur ${NOMS_SERVICE[s]}`;
    const vaut = modeleMoteur(etat, s);
    options.push({ value: `${s}|${SUIT}`, label: "Par défaut", groupe, ...(vaut ? { hint: nomModele(etat, { service: s, id: vaut }) } : {}) });
    for (const o of choixModeles(etat, s)) options.push({ ...o, value: `${s}|${o.value}`, groupe });
    if (choisi && !modeles.some((m) => m.id === choisi)) options.push({ value: `${s}|${choisi}`, label: choisi, groupe });
    coches.push(`${s}|${choisi ?? SUIT}`);
  }
  return { options, coches };
}

/** Le choix fait dans la liste : « Par défaut » en tête rend les trois moteurs, sinon un seul change. */
export function patchModeles(value: string): Partial<Record<ProviderId, string>> {
  if (value === SUIT) return { claude: SUIT, antigravity: SUIT, opencode: SUIT };
  const i = value.indexOf("|");
  return { [value.slice(0, i)]: value.slice(i + 1) };
}

// ── Changer plusieurs agents ──────────────────────────────────────────────────

/** Un agent coché : sa clé de réglages et sa conversation la plus récente, s'il en a une. */
export type Coche = { cle: string; nom: string; regle: AgentRegle; session: SessionSummary | null };

/** `cible` : le moteur enfoncé ; `compte` : le compte Claude choisi ; `null` : « Ne pas changer ». */
export type Demande = { coches: Coche[]; cible: ProviderId | null; compte: string | null; choix: ChoixLot };

export type Plan = Demande & {
  /** Ceux dont la conversation change vraiment de moteur. */
  passent: Coche[];
  /** Au travail : le service refuse de changer leur moteur, et rien ne le reporte. */
  occupes: Coche[];
  /** Ceux qui changent vraiment de compte Claude. */
  changentCompte: Coche[];
  /** Sans conversation : leur moteur se choisit à leur première. */
  sansSession: number;
  bouton: string;
  possible: boolean;
};

/** Un tour en cours, une demande en attente, des sous-agents, ou un terminal qui attend une réponse. */
const auTravail = (s: SessionSummary): boolean =>
  s.status === "running" || s.status === "waiting_permission" || Boolean(s.sousAgents) || (s.status === "waiting_question" && Boolean(s.outside));

export function ditAuTravail(l: Pick<Coche, "nom">[]): string {
  if (!l.length) return "";
  const noms = l.map((c) => c.nom).join(", ");
  return l.length > 1
    ? `${noms} sont au travail : leur moteur ne change pas, ils restent cochés. À refaire après la fin de leur tour.`
    : `${noms} est au travail : son moteur ne change pas, il reste coché. À refaire après la fin de son tour.`;
}

export function planChangement(d: Demande): Plan {
  const autres = d.cible ? d.coches.filter((c) => c.session && c.session.provider !== d.cible) : [];
  const occupes = autres.filter((c) => auTravail(c.session!));
  const passent = autres.filter((c) => !occupes.includes(c));
  const surClaude = (c: Coche) => c.session && (d.cible ?? c.session.provider) === "claude";
  const changentCompte = d.compte ? d.coches.filter((c) => !occupes.includes(c) && surClaude(c) && compteSuivant(c.session!) !== d.compte) : [];
  const bouton = passent.length ? `Passer ${agentsDits(passent.length)} sur ${NOMS_SERVICE[d.cible!]}` : changentCompte.length ? `Passer ${agentsDits(changentCompte.length)} sur ce compte` : "Appliquer";
  return {
    ...d,
    passent,
    occupes,
    changentCompte,
    sansSession: d.cible ? d.coches.filter((c) => !c.session).length : 0,
    bouton,
    possible: passent.length > 0 || changentCompte.length > 0 || (d.coches.length > occupes.length && lotPret(d.choix)),
  };
}

/** « 1 agent sur 3 est passé ». */
export const ditAvance = (fait: number, total: number): string => `${fait} agent${fait > 1 ? "s" : ""} sur ${total} ${fait > 1 ? "sont passés" : "est passé"}`;

/** Le filtre de la liste : un moteur, ou un compte Claude. Chaîne vide : tous. */
export function passeMoteur(filtre: string, service: ProviderId | null, compte: string | undefined): boolean {
  if (!filtre) return true;
  const [sorte, valeur] = [filtre.slice(0, filtre.indexOf(":")), filtre.slice(filtre.indexOf(":") + 1)];
  return sorte === "moteur" ? service === valeur : service === "claude" && compte === valeur;
}

// ── Un agent ──────────────────────────────────────────────────────────────────

/**
 * Le moteur d'un agent : celui de sa conversation ; sans conversation, celui d'un modèle réglé pour lui ou son rôle,
 * sinon celui des nouveaux agents. C'est aussi celui avec lequel « Démarrer » le lance.
 */
export function moteurAgent(etat: ReglagesEtat | null, regle: AgentRegle | null, session: Pick<SessionSummary, "provider"> | null, prefere: ProviderId): ProviderId {
  if (session) return session.provider;
  if (regle && (regle.modele.origine === "agent" || regle.modele.origine === "role")) return regle.service;
  return etat?.reglages.nouveaux ?? prefere;
}

/** Le modèle et l'effort qui s'appliquent à cet agent sur ce moteur ; `aPart` : réglés pour lui seul. */
export function valeursAgent(etat: ReglagesEtat, regle: AgentRegle, s: ProviderId): { modele: string | null; effort: string | null; modeleAPart: boolean; effortAPart: boolean } {
  const vu = suivi(etat, regle.classe, s);
  const propre = etat.reglages.agents[regle.cle];
  const modele = propre?.modeles?.[s] ?? vu.modele;
  const voulu = propre?.effort ?? vu.effort;
  // `applique` est dit par le service pour son moteur à lui : le niveau le plus proche quand le modèle n'a pas celui demandé.
  const effort = s === regle.service && regle.effort.applique !== undefined ? regle.effort.applique : voulu;
  return { modele, effort, modeleAPart: propre?.modeles?.[s] !== undefined, effortAPart: propre?.effort !== undefined };
}
