// Les plans à portée d'une session. Le chemin vient de la session, jamais de l'écran : celui-ci ne choisit qu'une clé
// parmi les plans trouvés ici.
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { OrdrePlans, PlanVue } from "../../../packages/protocol/src/plan.ts";
import { isInsideRoots } from "./harnais.ts";
import { deplacerPlan, lirePlans } from "./plan-lecture.ts";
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
export function fichiersPlan(cwd: string): { cle: string; chemin: string }[] {
  const todo = cheminTodo(cwd);
  const siens = [todo ? dirname(todo) : null, cwd].filter((d): d is string => d !== null);
  const equipe = basename(dirname(cwd)).toLowerCase() === "agents";
  const projet = dirname(dirname(cwd));
  const autres = equipe ? [...sousDossiers(dirname(cwd)), ...sousDossiers(join(projet, "brain", "mind"))] : [];
  const vus = new Map<string, string>();
  for (const dossier of [...siens, ...autres]) {
    const chemin = join(dossier, "plan.md");
    if (!estFichier(chemin)) continue;
    // La clé dit de qui est le plan : le dossier de l'agent, pas celui de sa mémoire.
    const nom = basename(dossier) === "mind" || basename(dossier) === ".mind" ? basename(cwd) : basename(dossier);
    if (!vus.has(nom)) vus.set(nom, chemin);
  }
  return [...vus].map(([cle, chemin]) => ({ cle, chemin }));
}

const empreinte = (texte: string): string => createHash("sha256").update(texte).digest("hex").slice(0, 32);

export function vuePlan(s: SessionTodo, roots: string[], cle?: string): PlanVue {
  if (s.kind === "chat") return { plans: [], cle: null, plan: null };
  if (!isInsideRoots(s.worktree?.origin ?? s.cwd, roots)) throw new Refus("Ce dossier est hors des dossiers autorisés de HUD.");
  const trouves = fichiersPlan(s.cwd);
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

/** L'humain change l'ordre des plans. Le fichier a bougé depuis ce qu'il voyait : rien n'est écrit. */
export function ordonnerPlans(s: SessionTodo, roots: string[], notes: NotesTodo, o: OrdrePlans): PlanVue {
  const vue = vuePlan(s, roots, o.cle);
  if (!vue.plan) throw new Refus(vue.erreur ?? "Il n'y a plus de plan ici.");
  const trouves = fichiersPlan(s.cwd);
  const { chemin } = trouves.find((t) => t.cle === o.cle)!;
  reecrire(chemin, (texte) => {
    if (empreinte(texte) !== o.empreinte) throw new Refus("L'agent vient de changer son plan : rien n'a été modifié.");
    const neuf = deplacerPlan(texte, o.de, o.vers);
    if (neuf === null) throw new Refus("Ce plan n'est plus là : rien n'a été modifié.");
    return { texte: neuf, rendu: null };
  });
  // Son propre plan : l'agent l'apprend avec son prochain message, sans être réveillé.
  if (trouves[0]!.cle === o.cle && o.de !== o.vers) notes.ajouter(s.id, randomUUID(), `dans plan.md, le plan « ${vue.suite![o.de]!.titre || "sans titre"} » passe en ${o.vers + 1}ᵉ place`);
  return vuePlan(s, roots, o.cle);
}
