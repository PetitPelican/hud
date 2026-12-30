// La todo d'une session, vue et changée par l'humain. Le service trouve le fichier à partir de la session : aucun chemin
// ne vient de l'écran. Il n'en garde pas de copie, seulement de quoi annuler les derniers gestes.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { TodoArchive, TodoGeste, TodoReponse, TodoVue } from "../../../packages/protocol/src/todo.ts";
import { findTodoPath, isInsideRoots, runHarnaisTool } from "./harnais.ts";
import { lireTexte, reecrire } from "./todo-fichier.ts";
import { appliquer, CHANGE, defaire, morceaux, Refus, texteDe, type Morceau } from "./todo-gestes.ts";
import { decoupe, ligne, lireTodo, type Ligne } from "./todo-lecture.ts";
import type { NotesTodo } from "./todo-notes.ts";

export type SessionTodo = { id: string; cwd: string; kind?: string; worktree?: { origin: string } | null };
export type DepsTodo = {
  roots: string[];
  notes: NotesTodo;
  /** Envoie un message tout de suite (« Faire maintenant »). */
  maintenant: (session: string, texte: string) => Promise<void>;
};

type Fichier = { chemin: string; avant: string; apres: string; ms: Morceau[] };
type Annulable = { session: string; fichiers: Fichier[]; note: string };
const GARDES = 30;

/** Le chemin de la todo : la sienne, sinon là où elle naîtrait quand l'agent a une mémoire de travail. */
export function cheminTodo(cwd: string): string | null {
  const trouvee = findTodoPath(cwd);
  if (trouvee) return trouvee;
  const equipe = basename(dirname(cwd)).toLowerCase() === "agents" ? join(dirname(dirname(cwd)), "brain", "mind", basename(cwd)) : null;
  const mind = [equipe, join(cwd, "brain", "mind"), join(cwd, ".mind")].find((d) => d !== null && existsSync(d));
  return mind ? join(mind, "todo.md") : null;
}

/** Fichier d'archives à côté de la todo, celui du paquet. */
const archiveDe = (todo: string) => join(dirname(todo), "todo-fait.md");

/** Les morceaux entre deux textes dont l'un est l'autre moins ou plus des lignes (archivage du paquet). */
function ecartsDeTexte(avant: string, apres: string): Morceau[] | null {
  const a = decoupe(avant).lignes;
  const b = decoupe(apres).lignes;
  const ajout = b.length > a.length;
  const [long, court] = ajout ? [b, a] : [a, b];
  let j = 0;
  const appariee = long.map((l) => (j < court.length && court[j]!.t === l.t ? court[j++]! : l));
  if (j < court.length) return null;
  return ajout ? morceaux(a, appariee.map((l, i) => (l === long[i] ? b[i]! : l))) : morceaux(appariee, court);
}

export class Todos {
  private annulables = new Map<string, Annulable>();
  private deps: DepsTodo;
  constructor(deps: DepsTodo) {
    this.deps = deps;
  }

  private chemin(s: SessionTodo): string | null {
    if (s.kind === "chat") return null;
    if (!isInsideRoots(s.worktree?.origin ?? s.cwd, this.deps.roots)) throw new Refus("Ce dossier est hors des dossiers autorisés de HUD.");
    return cheminTodo(s.cwd);
  }

  private exige(s: SessionTodo): string {
    const p = this.chemin(s);
    if (!p) throw new Refus("Cet agent n'a pas de todo.");
    return p;
  }

  vue(s: SessionTodo): TodoVue {
    const p = this.chemin(s);
    if (!p) return { presente: false };
    return { presente: true, lignes: lireTodo(lireTexte(p) ?? "").rangs.map((r) => r.vue) };
  }

  private garder(a: Annulable): string {
    const id = randomUUID();
    this.annulables.set(id, a);
    for (const k of this.annulables.keys()) {
      if (this.annulables.size <= GARDES) break;
      this.annulables.delete(k);
    }
    return id;
  }

  async geste(s: SessionTodo, geste: TodoGeste): Promise<TodoReponse> {
    const chemin = this.exige(s);
    const fichiers: Fichier[] = [];
    // Retirer : d'abord aux archives, puis hors de la liste. Une coupure entre les deux double, ne perd rien.
    let archive: Fichier | null = null;
    let parti = "";
    if (geste.type === "retirer") {
      const lu = lireTodo(lireTexte(chemin) ?? "");
      const lignes = appliquer(lu, geste).retire!;
      parti = lignes.map((l) => l.t).join("\n");
      archive = this.archiver(archiveDe(chemin), lignes, lu.eol);
      fichiers.push(archive);
    }
    let fait: ReturnType<typeof appliquer>;
    let r: ReturnType<typeof reecrire<{ fait: ReturnType<typeof appliquer>; ms: Morceau[] }>>;
    try {
      r = reecrire(chemin, (texte) => {
        const todo = lireTodo(texte);
        const f = appliquer(todo, geste);
        // Ce qui part de la liste doit être exactement ce qui vient d'être mis aux archives.
        if (archive && f.retire!.map((l) => l.t).join("\n") !== parti) throw new Refus(CHANGE);
        return { texte: texteDe(todo, f.lignes), rendu: { fait: f, ms: morceaux(todo.lignes, f.lignes) } };
      });
    } catch (e) {
      if (archive) this.defaireFichier(archive);
      throw e;
    }
    fait = r.rendu.fait;
    fichiers.unshift({ chemin, avant: r.avant, apres: r.apres, ms: r.rendu.ms });
    const annule = this.garder({ session: s.id, fichiers, note: fait.note });
    if (geste.type === "maintenant") {
      const titre = fait.note.slice(fait.note.indexOf("« "));
      try {
        await this.deps.maintenant(s.id, `Fais maintenant cette tâche de ta todo : ${titre}. Elle y est marquée en cours ; la précédente repasse en tête de la suite.`);
      } catch (e) {
        this.annulables.delete(annule);
        this.defaireFichier(fichiers[0]!);
        throw new Refus(`Le message n'a pas pu partir (${(e as Error).message}) : la liste est remise comme avant.`);
      }
    } else this.deps.notes.ajouter(s.id, annule, fait.note);
    return { vue: this.vue(s), dit: fait.dit, annule, ...(fait.cle ? { cle: fait.cle } : {}) };
  }

  private archiver(chemin: string, parti: Ligne[], eol: string): Fichier {
    const jour = new Date().toLocaleDateString("sv-SE");
    const r = reecrire(chemin, (texte) => {
      const base = texte || `# Fait — sorti de la todo${eol}`;
      const fin = base.includes("\r\n") ? "\r\n" : eol;
      const corps = ["", `## Retiré le ${jour}`, "", ...parti.map((l) => l.t)].join(fin);
      const texteNeuf = base + (base.endsWith("\n") ? "" : fin) + corps + fin;
      const avant = decoupe(texte).lignes;
      const neuves = decoupe(texteNeuf).lignes;
      const ms = morceaux(avant, [...avant, ...neuves.slice(avant.length).map((l) => ligne(l.t, l.fin))]);
      return { texte: texteNeuf, rendu: ms };
    });
    return { chemin, avant: r.avant, apres: r.apres, ms: r.rendu };
  }

  /** Tel qu'on l'a laissé : il revient à l'octet près. L'agent a écrit depuis : seul le geste se défait. */
  private defaireFichier(f: Fichier): void {
    reecrire(f.chemin, (texte) => {
      if (texte === f.apres) return { texte: f.avant, rendu: null };
      const lu = decoupe(texte);
      return { texte: texteDe(lu, defaire(lu.lignes, f.ms, lu.eol)), rendu: null };
    });
  }

  annuler(s: SessionTodo, id: string): TodoVue {
    const a = this.annulables.get(id);
    if (!a || a.session !== s.id) throw new Refus("Ce geste ne s'annule plus.");
    // La liste d'abord : si elle refuse, les archives ne bougent pas.
    for (const f of a.fichiers) this.defaireFichier(f);
    this.annulables.delete(id);
    if (!this.deps.notes.retirer(s.id, id)) this.deps.notes.ajouter(s.id, id + "-annule", `geste annulé (${a.note})`);
    return this.vue(s);
  }

  /** L'archivage du paquet, à blanc ou pour de bon : la même commande que « harnais parcours range ». */
  private async ranger(s: SessionTodo, apply: boolean): Promise<TodoArchive> {
    this.exige(s);
    const r = await runHarnaisTool(this.deps.roots, { tool: "parcours_range", cwd: s.cwd, apply });
    if (!r.ok) throw new Refus(r.error ?? "Impossible de ranger la todo.");
    if (!/morceau\(x\)/.test(r.output)) throw new Refus("La réponse du paquet ne se lit pas : " + r.output.slice(0, 200));
    const morceau = r.output.split("\n").filter((l) => l.startsWith("  ↦ "));
    return { taches: morceau.filter((l) => /^ {2}↦ \s*[-*]\s*\[/.test(l)).length, chantiers: morceau.filter((l) => /^ {2}↦ #/.test(l)).length };
  }

  apercuArchive(s: SessionTodo): Promise<TodoArchive> {
    return this.ranger(s, false);
  }

  async archive(s: SessionTodo): Promise<TodoReponse> {
    const chemin = this.exige(s);
    const lire = () => [chemin, archiveDe(chemin)].map((p) => ({ chemin: p, texte: lireTexte(p) ?? "" }));
    const avant = lire();
    const n = await this.ranger(s, true);
    const fichiers: Fichier[] = [];
    for (const [i, apres] of lire().entries()) {
      const ms = ecartsDeTexte(avant[i]!.texte, apres.texte);
      // L'agent a écrit pendant l'archivage : on ne saurait pas défaire sans toucher à son travail.
      if (!ms) break;
      fichiers.push({ chemin: apres.chemin, avant: avant[i]!.texte, apres: apres.texte, ms });
    }
    const dit = `${n.taches} tâche${n.taches > 1 ? "s archivées" : " archivée"}`;
    const annule = fichiers.length === 2 ? this.garder({ session: s.id, fichiers, note: "tâches finies archivées" }) : "";
    if (n.taches || n.chantiers) this.deps.notes.ajouter(s.id, annule || randomUUID(), "tâches finies archivées");
    return { vue: this.vue(s), dit, annule };
  }
}
