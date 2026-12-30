// La todo d'un agent, du texte brut aux lignes de « À faire ». Aucune IA : des règles, toujours le même résultat
// (traducteur.js de Designer). Le découpage en blocs suit celui du paquet (`harnais parcours`) : une tâche et ses
// lignes de suite, un chantier « ## Parcours — … » jusqu'au titre de même niveau ou plus haut.
import { createHash } from "node:crypto";
import type { TodoEtat, TodoLigne } from "../../../packages/protocol/src/todo.ts";

export type Ligne = { id: number; t: string; fin: string };
export type Tache = { i: number; propre: number; j: number; marque: string; brut: string; cle: string };
export type Chantier = { i: number; j: number; niveau: number; nom: string; cle: string; etapes: Tache[] };
export type Rang = { vue: TodoLigne; tache?: Tache; chantier?: Chantier };
export type Todo = { lignes: Ligne[]; bom: string; eol: string; taches: Tache[]; chantiers: Chantier[]; rangs: Rang[] };

const TITRE = /^\s*(#{1,6})\s+(.*)$/;
const PARCOURS = /^Parcours(?:\s*[—–:-]\s*(.*))?$/i;
export const CASE = /^(\s*)[-*]\s*\[([ xX>~])\]\s+(.*)$/;
const retrait = (s: string) => /^\s*/.exec(s)![0].length;
export const titreDe = (s: string): { niveau: number; texte: string } | null => {
  const m = TITRE.exec(s);
  return m ? { niveau: m[1]!.length, texte: m[2]!.trim() } : null;
};

let suivant = 1;
export const ligne = (t: string, fin: string): Ligne => ({ id: suivant++, t, fin });

const empreinte = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

/** Les lignes avec leur fin de ligne, la marque de début de fichier à part : réécrites telles quelles. */
export function decoupe(texte: string): { lignes: Ligne[]; bom: string; eol: string } {
  const bom = texte.startsWith("\uFEFF") ? "\uFEFF" : "";
  const lignes: Ligne[] = [];
  for (const morceau of texte.slice(bom.length).split(/(?<=\n)/)) {
    if (!morceau) continue;
    const fin = morceau.endsWith("\r\n") ? "\r\n" : morceau.endsWith("\n") ? "\n" : "";
    lignes.push(ligne(morceau.slice(0, morceau.length - fin.length), fin));
  }
  const crlf = lignes.filter((l) => l.fin === "\r\n").length;
  return { lignes, bom, eol: crlf > lignes.filter((l) => l.fin === "\n").length ? "\r\n" : "\n" };
}

const nu = (s: string) => s.replace(/\*\*|`/g, "").trim();
const MARQUEURS = /^((!|@|\?)[^\s]+\s+)+/;
const NUMERO = /^\d+[a-z]?( bis)?\.\s+/;

export function titreCourt(brut: string): string {
  let s = brut.replace(MARQUEURS, "").replace(NUMERO, "");
  const g = s.match(/^\*\*(.+?)\*\*/);
  if (g) s = g[1]!;
  s = nu(s.split(/\s+—\s+(?:sortie|contrôle|savoir-faire)(?![\p{L}])/u)[0]!)
    .replace(/\s*\([^()]*\)/g, "")
    .replace(NUMERO, "");
  s = s.replace(/\s*\?\s+(oui|1)\b.*$/i, " ?");
  for (const r of [/\s—\s/, /\s?:\s/, /\.\s/, /\s?;\s/, /,\s/]) {
    if (s.length <= 60) break;
    const p = s.split(r)[0]!;
    if (p.length >= 12) s = p;
  }
  if (s.length > 60)
    s = s.slice(0, 60).replace(/\s+\S*$/, "").replace(/(\s+(et|ou|de|du|des|la|le|les|à|au|un|une|en|dans|pour|que|qui|sur))+$/i, "") + "…";
  s = s.replace(/[\s.:,]+$/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** La trace qu'une tâche déplacée garde de son ancienne section, au bout de sa ligne. */
export const TRACE = / — venu de « (.*?) »$/;

function traduit(ligne: string): { t: string; d: string; fin: string; moi: boolean } {
  const venu = TRACE.exec(ligne)?.[1];
  const brut = ligne.replace(TRACE, "");
  const fin = brut.match(/—\s+sortie\s*:\s*(.+?)(?=\s+—\s|$)/)?.[1] ?? "";
  const t = titreCourt(brut);
  let d = nu(brut.replace(MARQUEURS, "").split(/\s+—\s+sortie(?![\p{L}])/u)[0]!);
  const choix = d.startsWith(t) && t.endsWith("?") ? brut.match(/\?\s+((?:oui|1)\b[^*]*)\*\*/i)?.[1] : undefined;
  if (choix) d = d.replace(choix, "Choix : " + choix.trim() + ".");
  const detail =
    d.replace(/[\s.]+$/, "") === t
      ? ""
      : d.replace(t, "").trim() && d.startsWith(t)
        ? d.slice(t.length).replace(/^[\s.:,;—]+/, "").replace(/^./, (x) => x.toUpperCase())
        : d;
  return { t, d: [detail, venu ? `Venu de « ${venu} ».` : ""].filter(Boolean).join(" "), fin: fin ? nu(fin) : "", moi: /(^|\s)@user\b/.test(brut) };
}

/** Une tâche : sa ligne, ses lignes de suite (`propre`), puis ses sous-tâches plus en retrait (`j`). */
function lireTache(lignes: Ligne[], i: number): Tache {
  const m = CASE.exec(lignes[i]!.t)!;
  const marge = m[1]!.length;
  const suite = (k: number) => k < lignes.length && lignes[k]!.t.trim() !== "" && retrait(lignes[k]!.t) > 0 && !CASE.test(lignes[k]!.t) && !titreDe(lignes[k]!.t);
  let propre = i + 1;
  while (suite(propre)) propre++;
  let j = propre;
  while (j < lignes.length && lignes[j]!.t.trim() !== "" && retrait(lignes[j]!.t) > marge) j++;
  const brut = [m[3]!, ...lignes.slice(i + 1, propre).map((l) => l.t.trim())].join(" ");
  return { i, propre, j, marque: m[2]!.toLowerCase(), brut, cle: empreinte(lignes.slice(i, j).map((l) => l.t).join("\n")) };
}

export function lireTodo(texte: string): Todo {
  const { lignes, bom, eol } = decoupe(texte);
  const taches: Tache[] = [];
  const chantiers: Chantier[] = [];
  let ch: Chantier | null = null;
  const fermer = (k: number) => {
    if (!ch) return;
    while (k > ch.i + 1 && !lignes[k - 1]!.t.trim()) k--;
    ch.j = k;
    ch = null;
  };
  for (let k = 0; k < lignes.length; k++) {
    const titre = titreDe(lignes[k]!.t);
    if (titre) {
      if (ch && titre.niveau <= ch.niveau) fermer(k);
      const p = PARCOURS.exec(titre.texte);
      if (p && !ch) {
        ch = { i: k, j: k + 1, niveau: titre.niveau, nom: nu(p[1] ?? "") || "Parcours en cours", cle: "p:" + empreinte(lignes[k]!.t), etapes: [] };
        chantiers.push(ch);
      }
    } else if (CASE.test(lignes[k]!.t)) {
      const t = lireTache(lignes, k);
      taches.push(t);
      ch?.etapes.push(t);
    }
  }
  fermer(lignes.length);

  const rangs: Rang[] = [];
  const libre = (t: Tache): Rang => {
    const x = traduit(t.brut);
    const s: TodoEtat = t.marque === "x" ? "fini" : x.moi ? "attend" : t.marque === " " ? "suite" : "comm";
    return { tache: t, vue: { cle: t.cle, s, c: t.marque, t: x.t, d: x.d, fin: x.fin } };
  };
  const dans = new Set(chantiers.flatMap((c) => c.etapes));
  const unites = [...taches.filter((t) => !dans.has(t)).map((t) => ({ i: t.i, t, c: undefined })), ...chantiers.map((c) => ({ i: c.i, t: undefined, c }))].sort((a, b) => a.i - b.i);
  for (const u of unites) {
    if (u.t) {
      rangs.push(libre(u.t));
      continue;
    }
    const c = u.c!;
    const E = c.etapes.map((t) => ({ t, x: traduit(t.brut) }));
    for (const e of E.filter((e) => e.x.moi)) rangs.push(libre(e.t));
    const T = E.filter((e) => !e.x.moi);
    if (!T.length) continue;
    let k = T.findIndex((e) => e.t.marque === ">" || e.t.marque === "~");
    const vif = k >= 0;
    if (!vif) k = T.findIndex((e) => e.t.marque === " ");
    const s: TodoEtat = k < 0 ? "fini" : vif || T.some((e) => e.t.marque === "x") ? "comm" : "suite";
    const marque = vif ? T[k]!.t.marque : k < 0 ? "x" : " ";
    rangs.push({
      chantier: c,
      vue: {
        cle: c.cle,
        s,
        c: marque,
        t: titreCourt(c.nom),
        d: "",
        fin: k < 0 ? "" : T[k]!.x.fin,
        etapes: T.map((e, n) => ({ titre: e.x.t, etat: e.t.marque === "x" ? "fait" : n === k && vif ? "ici" : "a-faire" })),
        n: k < 0 ? T.length : k + 1,
        etape: (k < 0 ? T[T.length - 1]! : T[k]!).t.cle,
      },
    });
  }
  // Maintenant : la première marque « > » du fichier, sinon le premier chantier entamé.
  const m = rangs.find((r) => r.vue.s === "comm" && r.vue.c === ">") ?? rangs.find((r) => r.vue.s === "comm" && r.chantier);
  if (m) m.vue.s = "cours";
  return { lignes, bom, eol, taches, chantiers, rangs };
}

const SOMMEIL = /^Mises en sommeil le (\d{4}-\d{2}-\d{2})$/;
export const estSommeil = (texte: string) => SOMMEIL.test(texte);

/** Un bloc endormi : ses lignes `i`..`j` dans le fichier du sommeil ; `niveau` : celui de son titre, pour un chantier. */
export type Dormant = { cle: string; t: string; le: string; i: number; j: number; niveau: number | null; etapes?: number };

/**
 * Les blocs de `todo-sommeil.md`, sous les titres « ## Mises en sommeil le … » : chaque chantier entier, et chaque tâche
 * hors chantier avec ses lignes en retrait.
 */
export function lireSommeil(texte: string): { todo: Todo; dormants: Dormant[] } {
  const todo = lireTodo(texte);
  const jours: { k: number; le: string }[] = [];
  todo.lignes.forEach((l, k) => {
    const m = SOMMEIL.exec(titreDe(l.t)?.texte ?? "");
    if (m) jours.push({ k, le: m[1]! });
  });
  const unites = [
    ...todo.chantiers.map((c) => ({ i: c.i, j: c.j, niveau: c.niveau as number | null, t: titreCourt(c.nom), etapes: c.etapes.length as number | undefined })),
    ...todo.taches.map((t) => ({ i: t.i, j: t.j, niveau: null, t: traduit(t.brut).t, etapes: undefined })),
  ].sort((a, b) => a.i - b.i);
  const dormants: Dormant[] = [];
  let fin = 0;
  for (const u of unites) {
    const le = jours.filter((x) => x.k < u.i).at(-1)?.le;
    // Une sous-tâche, ou une étape, part avec son bloc.
    if (!le || u.i < fin) continue;
    fin = u.j;
    const cle = (u.niveau === null ? "" : "p:") + empreinte(todo.lignes.slice(u.i, u.j).map((l) => l.t).join("\n"));
    dormants.push({ cle, t: u.t, le, i: u.i, j: u.j, niveau: u.niveau, ...(u.etapes === undefined ? {} : { etapes: u.etapes }) });
  }
  return { todo, dormants };
}
