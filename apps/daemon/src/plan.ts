// Les plans à portée d'une session. Le chemin vient de la session, jamais de l'écran : celui-ci ne choisit qu'une clé
// parmi les plans trouvés ici.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { OrdrePlans, Plan, PlanVue, RetraitPlan } from "../../../packages/protocol/src/plan.ts";
import type { Corbeille } from "./corbeille.ts";
import { isInsideRoots } from "./harnais.ts";
import { deplacerPlan, lirePlans, partDe, retirerPlan } from "./plan-lecture.ts";
import { reecrire } from "./todo-fichier.ts";
import type { NotesTodo } from "./todo-notes.ts";
import { cheminTodo, type SessionTodo } from "./todo.ts";
import { Refus } from "./todo-gestes.ts";

const PLUS_GROS = 1_000_000;

const sousDossiers = (d: string): string[] => {
  try {
    return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(d, e.name)).sort();
  } catch {
    return [];
  }
};

const estFichier = (f: string): boolean => statSync(f, { throwIfNoEntry: false })?.isFile() === true;

/** Les fichiers, le plan de la session d'abord. En équipe (`agents/<nom>`), ceux de tous les agents du projet. */
export function fichiersPlan(cwd: string): { cle: string; chemin: string; sien: boolean }[] {
  const todo = cheminTodo(cwd);
  const siens = [todo ? dirname(todo) : null, cwd].filter((d): d is string => d !== null);
  const equipe = basename(dirname(cwd)).toLowerCase() === "agents";
  const projet = dirname(dirname(cwd));
  const autres = equipe ? [...sousDossiers(dirname(cwd)), ...sousDossiers(join(projet, "brain", "mind"))] : [];
  const vus = new Map<string, { chemin: string; sien: boolean }>();
  for (const dossier of [...siens, ...autres]) {
    const chemin = join(dossier, "plan.md");
    if (!estFichier(chemin)) continue;
    // La clé dit de qui est le plan : le dossier de l'agent, pas celui de sa mémoire.
    const nom = basename(dossier) === "mind" || basename(dossier) === ".mind" ? basename(cwd) : basename(dossier);
    if (!vus.has(nom)) vus.set(nom, { chemin, sien: siens.includes(dossier) });
  }
  return [...vus].map(([cle, v]) => ({ cle, ...v }));
}

const empreinte = (texte: string): string => createHash("sha256").update(texte).digest("hex").slice(0, 32);

/** Un plan de l'équipe, réduit à ce qu'il confie à cet agent. Illisible : son agent le voit chez lui, avec la raison. */
function partDansFichier(chemin: string, agent: string, permis: string[]): { suite: Plan[]; ecrit: number } | null {
  try {
    const { size, mtimeMs } = statSync(chemin);
    if (size > PLUS_GROS || !isInsideRoots(chemin, permis)) return null;
    const suite = lirePlans(readFileSync(chemin, "utf8")).flatMap((p) => partDe(p, agent) ?? []);
    return suite.length ? { suite, ecrit: mtimeMs } : null;
  } catch {
    return null;
  }
}

/** Comme les autres onglets, celui-ci ne parle que de l'agent ouvert (l'humain, 31/12) : son plan ; sans plan à lui, ses points dans ceux de l'équipe. */
export function vuePlan(s: SessionTodo, roots: string[], cle?: string): PlanVue {
  if (s.kind === "chat") return { plans: [], cle: null, plan: null };
  if (!isInsideRoots(s.worktree?.origin ?? s.cwd, roots)) throw new Refus("Ce dossier est hors des dossiers autorisés de HUD.");
  const tous = fichiersPlan(s.cwd);
  const siens = tous.filter((t) => t.sien);
  if (!siens.length) {
    const parts = tous.flatMap((t) => {
      const part = partDansFichier(t.chemin, basename(s.cwd), [...roots, s.cwd]);
      return part ? [{ cle: t.cle, ...part }] : [];
    });
    const plans = parts.map((t) => ({ cle: t.cle, nom: t.cle }));
    const vu = cle ? parts.find((t) => t.cle === cle) : parts[0];
    if (!vu) return { plans, cle: cle ?? null, plan: null, ...(cle ? { erreur: "Ce plan n'existe plus." } : {}) };
    return { plans, cle: vu.cle, plan: vu.suite[0]!, suite: vu.suite, ecrit: vu.ecrit };
  }
  const trouves = siens.slice(0, 1);
  const plans = trouves.map((t) => ({ cle: t.cle, nom: t.cle }));
  const choisi = cle ? trouves.find((t) => t.cle === cle) : trouves[0];
  if (!choisi) return { plans, cle: cle ?? null, plan: null, ...(cle ? { erreur: "Ce plan n'existe plus." } : {}) };
  try {
    // Un lien symbolique ne fait pas sortir des dossiers autorisés.
    if (!isInsideRoots(choisi.chemin, [...roots, s.cwd])) throw new Error("il est hors des dossiers autorisés");
    const { size, mtimeMs } = statSync(choisi.chemin);
    if (size > PLUS_GROS) throw new Error("il est trop gros");
    const texte = readFileSync(choisi.chemin, "utf8");
    const suite = lirePlans(texte);
    return { plans, cle: choisi.cle, plan: suite[0]!, suite, empreinte: empreinte(texte), ecrit: mtimeMs };
  } catch (e) {
    return { plans, cle: choisi.cle, plan: null, erreur: `Le plan ne se lit pas : ${(e as Error).message}` };
  }
}

const CHANGE = "L'agent vient de changer son plan : rien n'a été modifié.";

/** Le plan que tient l'agent de cette session, le seul qui se change d'ici. */
function lesien(s: SessionTodo, roots: string[], cle: string): { vue: PlanVue; chemin: string } {
  const vue = vuePlan(s, roots, cle);
  if (!vue.plan) throw new Refus(vue.erreur ?? "Il n'y a plus de plan ici.");
  const f = fichiersPlan(s.cwd).find((t) => t.cle === cle && t.sien);
  if (!f) throw new Refus("Ce plan est tenu par un autre agent : change-le depuis sa conversation.");
  return { vue, chemin: f.chemin };
}

/** L'humain change l'ordre des plans. Le fichier a bougé depuis ce qu'il voyait : rien n'est écrit. */
export function ordonnerPlans(s: SessionTodo, roots: string[], notes: NotesTodo, o: OrdrePlans): PlanVue {
  const { vue, chemin } = lesien(s, roots, o.cle);
  reecrire(chemin, (texte) => {
    if (empreinte(texte) !== o.empreinte) throw new Refus(CHANGE);
    const neuf = deplacerPlan(texte, o.de, o.vers);
    if (neuf === null) throw new Refus("Ce plan n'est plus là : rien n'a été modifié.");
    return { texte: neuf, rendu: null };
  });
  // Son propre plan : l'agent l'apprend avec son prochain message, sans être réveillé.
  if (o.de !== o.vers) notes.ajouter(s.id, randomUUID(), `dans plan.md, le plan « ${vue.suite![o.de]!.titre || "sans titre"} » passe en ${o.vers + 1}ᵉ place`);
  return vuePlan(s, roots, o.cle);
}

/**
 * L'humain supprime un plan : il part d'abord à la Corbeille, puis il quitte le fichier. Dans cet ordre, un refus de l'une
 * ou de l'autre ne perd rien. Le seul plan du fichier part avec son fichier.
 */
export async function supprimerPlan(s: SessionTodo, roots: string[], notes: NotesTodo, corbeille: Corbeille, o: RetraitPlan, quand = new Date()): Promise<PlanVue> {
  const { vue, chemin } = lesien(s, roots, o.cle);
  const brut = readFileSync(chemin, "utf8");
  if (empreinte(brut) !== o.empreinte) throw new Refus(CHANGE);
  const coupe = retirerPlan(brut, o.place);
  if (!coupe) throw new Refus("Ce plan n'est plus là : rien n'a été modifié.");
  const jeter = (f: string, octets: number) => corbeille.jeter(f, octets).catch((e: Error) => Promise.reject(new Refus("Le plan n'a pas été supprimé. " + e.message)));
  if (coupe.reste === null) await jeter(chemin, Buffer.byteLength(brut));
  else {
    const deux = (n: number) => String(n).padStart(2, "0");
    const copie = join(dirname(chemin), `Plan supprimé le ${deux(quand.getDate())}-${deux(quand.getMonth() + 1)} à ${deux(quand.getHours())}h${deux(quand.getMinutes())}m${deux(quand.getSeconds())}.md`);
    if (existsSync(copie)) throw new Refus("Une autre suppression est en cours : recommence dans un instant.");
    writeFileSync(copie, coupe.retire, { flag: "wx" });
    try {
      await jeter(copie, Buffer.byteLength(coupe.retire));
    } catch (e) {
      if (existsSync(copie)) unlinkSync(copie);
      throw e;
    }
    reecrire(chemin, (texte) => {
      if (empreinte(texte) !== o.empreinte) throw new Refus(CHANGE);
      return { texte: retirerPlan(texte, o.place)!.reste!, rendu: null };
    });
  }
  notes.ajouter(s.id, randomUUID(), `l'humain a supprimé de plan.md le plan « ${vue.suite![o.place]!.titre || "sans titre"} » : il est à la Corbeille, ne le remets pas`);
  return vuePlan(s, roots);
}
