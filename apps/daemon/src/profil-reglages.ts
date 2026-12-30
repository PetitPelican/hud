// Le modèle, l'effort et le plafond d'une fiche sont des cases « réglées à part » de l'agent, dans les réglages de
// l'Atelier : une seule source. De chaque changement on garde de quoi le rendre.
import { basename } from "node:path";
import type { Project } from "../../../packages/protocol/src/index.ts";
import type { CaseFiche, SortieProfil } from "../../../packages/protocol/src/profil.ts";
import { EffortChoisi, PlafondChoisi, type ModeleChoisi, type PatchAgent, type ReglageAgent, type ReglagesPatch, type RetourConversation } from "../../../packages/protocol/src/reglages.ts";
import { listProjects } from "./git.ts";
import { matchChoice } from "./normalize.ts";
import { agentKey } from "./profiles.ts";
import { catalogue } from "./reglages-catalogue.ts";
import { changerReglages } from "./reglages-etat.ts";
import { chargerReglages } from "./reglages-store.ts";
import type { SessionManager } from "./sessions.ts";

const CASES: CaseFiche[] = ["modele", "effort", "plafond"];
const NOMS: Record<CaseFiche, string> = { modele: "Modèle", effort: "Effort", plafond: "Plafond de contexte" };
type Valeurs = Partial<Record<CaseFiche, ModeleChoisi | string | number | null>>;

/**
 * `pose` : ce que la fiche a mis ; `origine` : ce que l'humain avait avant qu'une fiche y touche ; `ecrit` et `avant` :
 * le dernier geste et son contraire ; `precedent` : la trace d'avant, qui revient avec l'annulation.
 */
type Trace = { vers: string | null; pose: Valeurs; origine: Valeurs; ecrit: Valeurs; avant: Valeurs; conversations: RetourConversation[]; precedent: Omit<Trace, "precedent"> | null };
const cleTrace = (dossier: string) => `profil_reglages:${agentKey(dossier)}`;

const pareil = (a: unknown, b: unknown) => JSON.stringify(a ?? "suit") === JSON.stringify(b ?? "suit");
/** La fiche ne parle que de Claude : son modèle est celui de ce moteur, écrit avec son service comme dans les traces déjà gardées. */
const caseDe = (r: ReglageAgent | undefined, c: CaseFiche) => (c !== "modele" ? r?.[c] : r?.modeles?.claude ? ({ service: "claude", id: r.modeles.claude } satisfies ModeleChoisi) : undefined);
function enPatch({ modele, ...cases }: Valeurs): PatchAgent {
  const m = modele as ModeleChoisi | "suit" | undefined;
  return { ...(cases as PatchAgent), ...(m ? { modeles: m === "suit" ? { claude: m } : { [m.service]: m.id } } : {}) };
}

/** Ce que la fiche veut dans chaque case, et ce qui ne peut pas s'écrire. */
function voulues(manager: SessionManager, fiche: SortieProfil["fiche"]): { valeurs: Valeurs; manques: string[] } {
  const valeurs: Valeurs = {};
  const manques: string[] = [];
  if (!fiche) return { valeurs, manques };
  const store = manager.base();
  const claude = catalogue(store, store.listSessions()).claude;
  if (fiche.modele) valeurs.modele = { service: "claude", id: matchChoice(fiche.modele, claude?.modeles ?? []) ?? fiche.modele };
  if (fiche.effort) {
    const modele = (valeurs.modele as ModeleChoisi | undefined)?.id;
    const niveaux = modele ? claude?.efforts[modele] : undefined;
    if (!EffortChoisi.safeParse(fiche.effort).success || (niveaux && !niveaux.some((n) => n.id === fiche.effort)))
      manques.push(`Effort de la fiche (${fiche.effort}) non proposé par son modèle : non réglé.`);
    else valeurs.effort = fiche.effort;
  }
  if (fiche.fenetre !== null) {
    if (PlafondChoisi.safeParse(fiche.fenetre).success) valeurs.plafond = fiche.fenetre;
    else manques.push(`Contexte de la fiche hors limites (${fiche.fenetre}) : non réglé.`);
  }
  return { valeurs, manques };
}

/** Les cases à écrire pour passer à cette fiche, et celles que l'humain avait réglées lui-même et qu'elle remplace. */
function prevoir(manager: SessionManager, dossier: string, fiche: SortieProfil["fiche"]) {
  const { valeurs, manques } = voulues(manager, fiche);
  const actuel = chargerReglages(manager.base()).agents[agentKey(dossier)];
  const trace = manager.lireReglage<Trace>(cleTrace(dossier));
  const pose: Valeurs = {};
  const origine: Valeurs = {};
  const ecrit: Valeurs = {};
  const avant: Valeurs = {};
  const ecrase: CaseFiche[] = [];
  for (const c of CASES) {
    const ici = caseDe(actuel, c);
    const parLaFiche = trace?.pose[c] !== undefined && pareil(ici, trace.pose[c]);
    const v = valeurs[c];
    if (v !== undefined) {
      pose[c] = v;
      origine[c] = parLaFiche ? trace!.origine[c] : (ici ?? "suit");
      ecrit[c] = v;
      if (ici !== undefined && !parLaFiche && !pareil(ici, v)) ecrase.push(c);
    } else if (parLaFiche) {
      // La nouvelle fiche ne dit rien ici : ce que l'ancienne avait remplacé revient.
      ecrit[c] = trace!.origine[c] ?? "suit";
    } else continue;
    avant[c] = ici ?? "suit";
  }
  return { pose, origine, ecrit, avant, ecrase, manques, trace };
}

/** Les cases réglées à part par l'humain que cette fiche remplacerait : dites avant d'écrire. */
export const casesEcrasees = (manager: SessionManager, dossier: string, fiche: SortieProfil["fiche"]): CaseFiche[] => prevoir(manager, dossier, fiche).ecrase;

function ecrire(manager: SessionManager, roots: string[], dossier: string, cases: Valeurs, conversations?: RetourConversation[]): RetourConversation[] {
  const projets: Project[] = listProjects(roots);
  if (!projets.some((p) => agentKey(p.path) === agentKey(dossier))) projets.push({ name: basename(dossier), path: dossier, git: false });
  const patch: ReglagesPatch = { agents: { [dossier]: enPatch(cases) }, ...(conversations ? { conversations } : {}) };
  return changerReglages(manager.base(), projets, patch, (id) => manager.get(id)?.outside === true).annulation?.conversations ?? [];
}

/**
 * Règle à part ce que la fiche demande. `vues` : les cases de l'humain dont l'écran a dit qu'elles seraient remplacées.
 * Une autre case qu'il a réglée reste la sienne (posée depuis l'aperçu, ou à la création) : rien ne s'écrase sans être dit.
 */
export function poserFiche(manager: SessionManager, roots: string[], dossier: string, { apres, fiche }: Pick<SortieProfil, "apres" | "fiche">, vues: CaseFiche[] = []): { manques: string[] } {
  const p = prevoir(manager, dossier, fiche);
  for (const c of p.ecrase.filter((c) => !vues.includes(c))) {
    delete p.pose[c];
    delete p.ecrit[c];
    delete p.avant[c];
    p.manques.push(`${NOMS[c]} déjà réglé à part : gardé.`);
  }
  const conversations = Object.keys(p.ecrit).length ? ecrire(manager, roots, dossier, p.ecrit) : [];
  const { precedent: _plus, ...precedent } = p.trace ?? { precedent: null };
  const trace: Trace = { vers: apres, pose: p.pose, origine: p.origine, ecrit: p.ecrit, avant: p.avant, conversations, precedent: p.trace ? (precedent as Omit<Trace, "precedent">) : null };
  manager.garderReglage(cleTrace(dossier), trace);
  return { manques: p.manques };
}

/**
 * Rend les cases et les choix de conversation d'avant, si le changement qu'on annule (vers `quitte`) est celui fait
 * d'ici. Une case que l'humain a changée depuis reste la sienne, et cela se dit. `null` : rien n'a été gardé.
 */
export function remettreFiche(manager: SessionManager, roots: string[], dossier: string, quitte: string | null): { manques: string[] } | null {
  const t = manager.lireReglage<Trace>(cleTrace(dossier));
  if (!t || t.vers !== quitte) return null;
  const actuel = chargerReglages(manager.base()).agents[agentKey(dossier)];
  const rendre: Valeurs = {};
  const manques: string[] = [];
  for (const c of CASES) {
    if (t.ecrit[c] === undefined) continue;
    if (pareil(caseDe(actuel, c), t.ecrit[c])) rendre[c] = t.avant[c];
    else manques.push(`${NOMS[c]} changé depuis : gardé tel quel.`);
  }
  if (Object.keys(rendre).length || t.conversations.length) ecrire(manager, roots, dossier, rendre, t.conversations);
  manager.garderReglage(cleTrace(dossier), t.precedent && { ...t.precedent, precedent: null });
  return { manques };
}
