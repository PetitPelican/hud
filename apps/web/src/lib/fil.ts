// La forme du fil (Designer, `fil-pro`) : une seule sorte de carte pour ce que l'agent livre, tout le reste tient en
// une même ligne discrète. Fonctions pures.
import { baseName, bundle, memeLigne, type Item, type Shown, type Tool } from "./timeline.ts";

export type Livrable = {
  cle: string;
  /** Le fichier à ouvrir ; absent pour un plan que l'agent n'a pas écrit dans un fichier. */
  path?: string;
  titre?: string;
  plan?: string;
  /** Montré exprès par l'agent : la ligne du fil qui l'a montré. L'humain peut alors donner son avis. */
  montre?: string;
};

type Reflexion = Extract<Item, { kind: "thinking" }>;
export type Rangee =
  | Exclude<Shown, { kind: "tools" | "bundle" | "artifact" }>
  /** Des gestes qui se suivent ; la réflexion finie glissée entre eux se lit au dépli, sans ligne à elle. */
  | { kind: "gestes"; key: string; groupes: Tool[][]; reflexions: Reflexion[] }
  | { kind: "livrables"; key: string; liste: Livrable[] }
  | { kind: "fin"; key: string; texte: string; durationMs: number | null };

const barres = (p: string) => p.replace(/\\/g, "/").replace(/^\/(?=[A-Za-z]:)/, "");

/** Un même fichier, écrit en entier ou depuis le dossier de la session, a une seule clé. */
export function cleFichier(path: string, cwd?: string): string {
  let p = barres(path);
  const artefact = /(?:^@artifact\/|\/\.gemini\/antigravity-cli\/brain\/[^/]+\/)(.+)$/.exec(p);
  if (artefact) return "@artifact/" + artefact[1]!.toLowerCase();
  if (cwd && !/^([A-Za-z]:|\/)/.test(p)) p = barres(cwd).replace(/\/$/, "") + "/" + p.replace(/^\.\//, "");
  return p.toLowerCase();
}

function artefactAntigravity(path: string, input: unknown): boolean {
  const meta = input && typeof input === "object" ? (input as Record<string, unknown>).ArtifactMetadata : null;
  if (meta && typeof meta === "object") return (meta as { UserFacing?: unknown }).UserFacing !== false;
  const rel = /\/\.gemini\/antigravity-cli\/brain\/[^/]+\/(.+)$/.exec(barres(path))?.[1];
  return Boolean(rel && !/(^|\/)(\.system_generated|scratch)\//.test(rel) && /\.(md|markdown)$/i.test(rel));
}

/** Les pages qu'un groupe de gestes a écrites : des pages web, ou les documents d'Antigravity faits pour être lus. */
export function pagesEcrites(tools: Tool[]): string[] {
  const out = new Map<string, string>();
  for (const t of tools) {
    if (t.kind !== "edit" || t.status !== "completed") continue;
    const inp = t.input && typeof t.input === "object" ? (t.input as Record<string, unknown>) : null;
    const p = t.diff?.path ?? t.paths[0] ?? (typeof inp?.Path === "string" ? inp.Path : typeof inp?.path === "string" ? inp.path : undefined);
    if (p && (/\.html?$/i.test(p) || artefactAntigravity(p, t.input))) out.set(cleFichier(p), p);
  }
  return [...out.values()];
}

/** Ce qui ouvre une nouvelle réponse : un message, de l'humain ou d'une autre session. */
const ouvreReponse = (it: Shown) => it.kind === "user";

/**
 * Où poser la carte de chaque fichier d'une réponse : une seule par fichier. Montré, c'est là qu'il l'a été (au titre
 * donné par l'agent) ; écrit, ni montré ici ni plus loin dans le fil, là où il a été écrit. Un plan approuvé l'emporte.
 */
function placer(reponse: Exclude<Shown, { kind: "bundle" }>[], montres: Set<string>, cwd?: string): Map<number, Livrable[]> {
  const vus = new Map<string, { at: number; rang: number; l: Livrable }>();
  reponse.forEach((it, at) => {
    if (it.kind === "tools") {
      for (const path of pagesEcrites(it.tools)) {
        const cle = cleFichier(path, cwd);
        if (!vus.has(cle) && !montres.has(cle)) vus.set(cle, { at, rang: 0, l: { cle, path } });
      }
    } else if (it.kind === "artifact") {
      const cle = cleFichier(it.path, cwd);
      const avant = vus.get(cle);
      if (avant?.rang === 2) return;
      const titre = it.title ?? avant?.l.titre;
      vus.set(cle, { at, rang: 1, l: { cle, path: it.path, montre: it.key, ...(titre ? { titre } : {}) } });
    } else if (it.kind === "plan" && it.plan.state === "approved") {
      const cle = it.plan.path ? cleFichier(it.plan.path, cwd) : "plan:" + it.plan.requestId;
      vus.set(cle, { at, rang: 2, l: { cle, titre: it.plan.title.replace(/^plan\s*:\s*/i, ""), plan: it.plan.content, ...(it.plan.path ? { path: it.plan.path } : {}) } });
    }
  });
  const out = new Map<number, Livrable[]>();
  for (const { at, l } of vus.values()) out.set(at, [...(out.get(at) ?? []), l]);
  return out;
}

export type OptionsFil = {
  cwd?: string;
  /** La réflexion garde sa ligne à elle (réglages « réflexion » et « détaillé »). */
  reflexionSeule?: boolean;
  /** Le tour court encore : sa réponse n'a pas de fin. */
  running?: boolean;
};

/** Le fil tel qu'il se montre. */
export function rangees(items: Item[], o: OptionsFil = {}): Rangee[] {
  const plat: Exclude<Shown, { kind: "bundle" }>[] = bundle(items).flatMap((x) => (x.kind === "bundle" ? x.items : [x]));
  const reponses: (typeof plat)[] = [];
  for (const it of plat) {
    if (!reponses.length || ouvreReponse(it)) reponses.push([]);
    reponses.at(-1)!.push(it);
  }
  // Les fichiers montrés dans chaque réponse ou après elle : écrits, ils n'y ont pas une seconde carte.
  const montres: Set<string>[] = [];
  const suite = new Set<string>();
  for (let i = reponses.length - 1; i >= 0; i--) {
    for (const it of reponses[i]!) {
      if (it.kind === "artifact") suite.add(cleFichier(it.path, o.cwd));
      else if (it.kind === "plan" && it.plan.state === "approved" && it.plan.path) suite.add(cleFichier(it.plan.path, o.cwd));
    }
    montres[i] = new Set(suite);
  }
  const out: Rangee[] = [];
  reponses.forEach((reponse, i) => {
    const cartes = placer(reponse, montres[i]!, o.cwd);
    let attente: Livrable[] = [];
    const poser = () => {
      if (attente.length) out.push({ kind: "livrables", key: "lv:" + attente[0]!.cle + ":" + reponse[0]!.key, liste: attente });
      attente = [];
    };
    const debut = out.length;
    let finTour: Extract<Item, { kind: "turn_end" }> | undefined;
    reponse.forEach((it, at) => {
      const ici = cartes.get(at);
      if (it.kind === "tools" || (it.kind === "thinking" && it.endedAt !== null && !o.reflexionSeule)) {
        const dernier = out.at(-1);
        if (it.kind === "tools") {
          if (dernier?.kind === "gestes") dernier.groupes.push(it.tools);
          // La réflexion qui précède les premiers gestes rejoint leur dépli.
          else if (dernier?.kind === "thinking" && dernier.endedAt !== null && !o.reflexionSeule && out.length > debut) out[out.length - 1] = { kind: "gestes", key: it.key, groupes: [it.tools], reflexions: [dernier] };
          else out.push({ kind: "gestes", key: it.key, groupes: [it.tools], reflexions: [] });
        } else if (dernier?.kind === "gestes") dernier.reflexions.push(it);
        else out.push(it);
      } else if (it.kind !== "artifact" && !(it.kind === "plan" && it.plan.state === "approved")) {
        if (it.kind === "turn_end") finTour = it;
        poser();
        out.push(it);
      }
      if (ici) attente.push(...ici);
    });
    poser();
    // La fin de la réponse se pose sous sa dernière parole.
    if (o.running && i === reponses.length - 1) return;
    let dernier = -1;
    const paroles: string[] = [];
    for (let k = debut; k < out.length; k++) {
      const x = out[k]!;
      if (x.kind === "assistant" || x.kind === "said_in_thought") {
        paroles.push(x.text);
        dernier = k;
      }
    }
    if (dernier < 0 || !paroles.join("").trim()) return;
    const durationMs = finTour && finTour.durationMs > 0 ? finTour.durationMs : null;
    out.splice(dernier + 1, 0, { kind: "fin", key: "fin:" + out[dernier]!.key, texte: paroles.join("\n\n"), durationMs });
  });
  return out;
}

const memes = <T>(a: T[], b: T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Deux rangées identiques : elles sont refaites à chaque lecture du fil, leurs éléments non. */
export function memeRangee(a: Rangee, b: Rangee): boolean {
  if (a === b) return true;
  if (a.kind === "gestes" && b.kind === "gestes") return a.key === b.key && memes(a.groupes, b.groupes) && memes(a.reflexions, b.reflexions);
  if (a.kind === "livrables" && b.kind === "livrables") return a.key === b.key && a.liste.length === b.liste.length && a.liste.every((x, i) => x.path === b.liste[i]!.path && x.titre === b.liste[i]!.titre && x.plan === b.liste[i]!.plan && x.montre === b.liste[i]!.montre);
  if (a.kind === "fin" && b.kind === "fin") return a.key === b.key && a.texte === b.texte && a.durationMs === b.durationMs;
  if (a.kind === "gestes" || a.kind === "livrables" || a.kind === "fin" || b.kind === "gestes" || b.kind === "livrables" || b.kind === "fin") return false;
  return memeLigne(a, b);
}

export type Sorte = "page" | "image" | "document" | "pdf" | "plan" | "fichier";
export const NOM_SORTE: Record<Sorte, string> = { page: "Page web", image: "Image", document: "Document", pdf: "PDF", plan: "Plan approuvé", fichier: "Fichier" };

/** La sorte d'après le nom : ce qu'on sait avant d'avoir lu la fiche. */
export function sorteDeNom(path: string): Sorte {
  const e = /\.([a-z0-9]+)$/i.exec(baseName(path))?.[1]?.toLowerCase() ?? "";
  if (e === "html" || e === "htm") return "page";
  if (/^(svg|png|jpe?g|gif|webp|avif|bmp|ico)$/.test(e)) return "image";
  if (e === "pdf") return "pdf";
  return /^(md|markdown|txt|csv)$/.test(e) ? "document" : "fichier";
}

/** Le titre qu'une page ou un document se donne. */
export function titreDuTexte(texte: string, sorte: Sorte): string | undefined {
  const t = sorte === "page" ? /<title[^>]*>([^<]*)<\/title>/i.exec(texte)?.[1] : /^#\s+(.+)$/m.exec(texte)?.[1]?.replace(/[*_`~]/g, "");
  return t?.replace(/&amp;/g, "&").replace(/\s+/g, " ").trim() || undefined;
}

export type LigneApercu = { genre: "titre" | "section" | "texte"; texte: string };

/** Les premières lignes d'un texte ou d'un plan, pour sa miniature. */
export function premieresLignes(texte: string, max = 8): LigneApercu[] {
  const out: LigneApercu[] = [];
  for (const brute of texte.replace(/^---\r?\n[\s\S]*?\r?\n---/, "").split("\n")) {
    const h = /^\s*(#{1,6})\s+(.*)$/.exec(brute);
    const t = (h ? h[2]! : brute).replace(/[*_`~|]/g, "").trim();
    if (!t || /^[-=:\s]+$/.test(t)) continue;
    out.push({ genre: h ? (h[1]!.length === 1 ? "titre" : "section") : "texte", texte: t.slice(0, 120) });
    if (out.length === max) break;
  }
  return out;
}

const LANGAGES: Record<string, string> = {
  js: "JavaScript", javascript: "JavaScript", jsx: "JSX", ts: "TypeScript", typescript: "TypeScript", tsx: "TSX",
  py: "Python", python: "Python", sh: "Shell", shell: "Shell", bash: "Bash", zsh: "Zsh", powershell: "PowerShell", ps1: "PowerShell",
  json: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML", ini: "INI", sql: "SQL", html: "HTML", xml: "XML", css: "CSS", scss: "SCSS",
  md: "Markdown", markdown: "Markdown", go: "Go", rust: "Rust", rs: "Rust", java: "Java", c: "C", cpp: "C++", csharp: "C#", cs: "C#",
  php: "PHP", ruby: "Ruby", rb: "Ruby", swift: "Swift", kotlin: "Kotlin", diff: "Diff", dockerfile: "Dockerfile", console: "Console", terminal: "Terminal",
};
/** Le nom du langage d'un bloc de code, d'après ses classes ; inconnu : rien, « Copier » seul. */
export function nomLangage(classes: string): string | undefined {
  const l = /(?:^|\s)language-([\w+#-]+)/.exec(classes)?.[1]?.toLowerCase();
  return l && Object.hasOwn(LANGAGES, l) ? LANGAGES[l] : undefined;
}

/** Une erreur dit ce qui s'est passé, puis ce que ça change : sa première phrase, et la suite. */
export function decoupeErreur(message: string, enCours = false): { titre: string; suite: string } {
  const t = message.trim();
  const m = /^([^\n]*?[.!?])(?:\s+)([\s\S]+)$/.exec(t) ?? /^([^\n]+)\n+([\s\S]+)$/.exec(t);
  return m ? { titre: m[1]!.replace(/\.$/, ""), suite: m[2]!.trim() } : { titre: t.replace(/\.$/, ""), suite: enCours ? "" : "Le tour s'est arrêté." };
}

/**
 * Le fil suit-il encore le bas, à un défilement ? Près du bas, oui ; sinon seul un geste vers le haut l'arrête. Un bloc
 * arrivé entre un défilement et son annonce éloigne aussi le bas : ce n'est pas l'humain qui remonte (vu le 30/12).
 */
export function suitLeBas(suivait: boolean, hautAvant: number, el: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) return true;
  return suivait && el.scrollTop >= hautAvant;
}
