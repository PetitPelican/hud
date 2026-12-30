// Les gestes de l'humain sur la todo : des blocs entiers déplacés, une case changée, une ligne ajoutée. Jamais un texte
// réécrit. Et leur « Annuler », qui défait ce que le geste a fait sans toucher à ce que l'agent a écrit depuis.
import type { TodoGeste } from "../../../packages/protocol/src/todo.ts";
import { CASE, estSommeil, ligne, TRACE, lireTodo, titreDe, type Ligne, type Rang, type Tache, type Todo } from "./todo-lecture.ts";

/** Un geste impossible : rien n'est écrit, et la raison se dit à l'écran. */
export class Refus extends Error {}
export const CHANGE = "L'agent vient de changer sa liste : rien n'a été modifié.";
const DOUBLE = "Deux lignes identiques dans la liste : impossible de savoir laquelle, rien n'a été modifié.";

/** Le fichier garde sa fin : une dernière ligne sans fin de ligne, ou avec, quelle que soit la ligne qui s'y trouve. */
const ecris = (t: Pick<Todo, "bom" | "eol" | "lignes">, lignes: Ligne[]): string => {
  const ouverte = t.lignes.length > 0 && !t.lignes[t.lignes.length - 1]!.fin;
  return t.bom + lignes.map((l, i) => l.t + (i < lignes.length - 1 ? l.fin || t.eol : ouverte ? "" : l.fin || t.eol)).join("");
};

function rang(todo: Todo, cle: string): Rang {
  const trouves = todo.rangs.filter((r) => r.vue.cle === cle);
  if (trouves.length > 1) throw new Refus(DOUBLE);
  if (!trouves.length) throw new Refus(CHANGE);
  return trouves[0]!;
}

function tache(todo: Todo, cle: string): Tache {
  const trouvees = todo.taches.filter((t) => t.cle === cle);
  if (trouvees.length > 1) throw new Refus(DOUBLE);
  if (!trouvees.length) throw new Refus(CHANGE);
  return trouvees[0]!;
}

const etendue = (r: Rang): { i: number; j: number } => r.tache ?? r.chantier!;
const marquer = (l: Ligne, marque: string): Ligne => ligne(l.t.replace(CASE, (tout) => tout.replace(/\[[ xX>~]\]/, `[${marque}]`)), l.fin);

/** Le titre qui coiffe la ligne `k` ; `null` en tête de fichier. */
function sous(lignes: Ligne[], k: number): { i: number; niveau: number; texte: string } | null {
  for (let i = Math.min(k, lignes.length) - 1; i >= 0; i--) {
    const t = titreDe(lignes[i]!.t);
    if (t) return { i, ...t };
  }
  return null;
}
const estParcours = (texte: string) => /^Parcours(?:\s*[—–:-]|$)/i.test(texte);
/** La ligne `k` est-elle dans un chantier (un titre « Parcours » la coiffe, à son niveau ou au-dessus) ? */
function dansChantier(lignes: Ligne[], k: number): boolean {
  let niveau = 7;
  for (let i = Math.min(k, lignes.length) - 1; i >= 0 && niveau > 1; i--) {
    const t = titreDe(lignes[i]!.t);
    if (!t || t.niveau >= niveau) continue;
    if (estParcours(t.texte)) return true;
    niveau = t.niveau;
  }
  return false;
}
const vide = (l: Ligne | undefined) => !l || !l.t.trim();
const precedente = (lignes: Ligne[], k: number): Ligne | undefined => {
  for (let i = k - 1; i >= 0; i--) if (lignes[i]!.t.trim()) return lignes[i];
  return undefined;
};

/** Pose un titre « À faire » (ou un autre) avant ce qu'on insère, avec ses lignes vides. */
function entete(lignes: Ligne[], k: number, titre: string, eol: string): Ligne[] {
  return [...(vide(lignes[k - 1]) ? [] : [ligne("", eol)]), ligne(titre, eol), ligne("", eol)];
}

/**
 * Insère un bloc avant le rang `avant`, sinon après le dernier rang « à la suite ». `lignes` est déjà sans le bloc ;
 * les rangs se relisent sur elle, les identités des lignes faisant le lien.
 */
function inserer(todo: Todo, lignes: Ligne[], bloc: Ligne[], chantier: number | null, avant: string | null): Ligne[] {
  const { eol } = todo;
  const relu = lireTodo(ecris(todo, lignes));
  const niveau = "#".repeat(chantier ?? 2);
  let k: number;
  let tete: Ligne[] = [];
  let pied: Ligne[] = [];
  if (avant !== null) {
    const y = rang(relu, avant);
    k = etendue(y).i;
    if (chantier !== null) {
      // Un chantier posé au milieu d'une section emporterait les tâches qui suivent : il passe avant le titre quand Y
      // l'ouvre, sinon Y retrouve un titre à lui après le chantier.
      if (!y.chantier) {
        const p = precedente(lignes, k);
        if (p && titreDe(p.t)) k = lignes.findIndex((l) => l.id === p.id);
        else {
          const s = sous(lignes, k);
          pied = [ligne("", eol), ligne(s ? `${niveau} ${s.texte} (suite)` : `${niveau} À faire`, eol), ligne("", eol)];
        }
      }
    } else if (dansChantier(lignes, k)) tete = entete(lignes, k, "## À faire", eol);
  } else {
    const suites = relu.rangs.filter((r) => r.vue.s === "suite");
    const z = suites[suites.length - 1] ?? [...relu.rangs].reverse().find((r) => r.tache && r.vue.s !== "fini" && r.vue.s !== "attend" && !dansChantier(relu.lignes, r.tache.i));
    k = z ? etendue(z).j : lignes.length;
    // Une tâche libre après un chantier : elle doit passer sous le titre suivant, sinon elle en devient une étape.
    if (chantier === null && (z ? z.chantier !== undefined : dansChantier(lignes, k))) {
      let p = k;
      while (p < lignes.length && vide(lignes[p])) p++;
      const t = p < lignes.length ? titreDe(lignes[p]!.t) : null;
      if (t && !estParcours(t.texte)) {
        k = p + 1;
        while (k < lignes.length && vide(lignes[k])) k++;
      } else tete = entete(lignes, k, "## À faire", eol);
    }
  }
  if (chantier !== null) {
    if (!vide(lignes[k - 1]) && !tete.length) tete = [ligne("", eol)];
    if (!pied.length && !vide(lignes[k])) pied = [ligne("", eol)];
  } else if (tete.length && !vide(lignes[k])) pied = [ligne("", eol)];
  return [...lignes.slice(0, k), ...tete, ...bloc, ...pied, ...lignes.slice(k)];
}

/** Déplace un rang entier. Une tâche qui change de section garde la trace de son ancien titre. */
function deplacer(todo: Todo, lignes: Ligne[], cle: string, avant: string | null): { lignes: Ligne[]; tete: Ligne } {
  const relu = lireTodo(ecris(todo, lignes));
  const x = rang(relu, cle);
  const e = etendue(x);
  if (cle === avant) return { lignes, tete: lignes[e.i]! };
  // `relu` numérote ses propres lignes : on reprend les nôtres par leur rang. Des copies : « Annuler » les voit parties d'ici et posées là.
  const bloc = lignes.slice(e.i, e.j).map((l) => ligne(l.t, l.fin));
  const reste = [...lignes.slice(0, e.i), ...lignes.slice(e.j)];
  if (x.chantier && vide(reste[e.i - 1]) && vide(reste[e.i]) && e.i < reste.length) reste.splice(e.i, 1);
  const ancien = x.tache ? sous(lignes, e.i)?.texte : undefined;
  const sortie = inserer(todo, reste, bloc, x.chantier?.niveau ?? null, avant);
  if (!x.tache) return { lignes: sortie, tete: bloc[0]! };
  const k = sortie.indexOf(bloc[0]!);
  const nouveau = sous(sortie, k)?.texte;
  const fin = k + x.tache.propre - x.tache.i - 1;
  const porte = TRACE.exec(sortie[fin]!.t);
  if (porte && porte[1] === nouveau) sortie[fin] = ligne(sortie[fin]!.t.replace(TRACE, ""), sortie[fin]!.fin);
  else if (!porte && ancien && ancien !== nouveau) sortie[fin] = ligne(`${sortie[fin]!.t} — venu de « ${ancien} »`, sortie[fin]!.fin);
  return { lignes: sortie, tete: sortie[k]! };
}

export type Fait = { lignes: Ligne[]; retire?: Ligne[]; cle?: string; dit: string; note: string };

/** Ce qu'un geste fait du fichier lu à l'instant : les lignes neuves, ce qui part aux archives, et ce qu'on en dit. */
export function appliquer(todo: Todo, geste: Exclude<TodoGeste, { type: "reprendre" }>): Fait {
  const lignes = [...todo.lignes];
  const nom = (cle: string) => rang(todo, cle).vue.t;
  /** La clé qu'a le rang déplacé une fois écrit : sa trace la change. */
  const cleDe = (sortie: Ligne[], tete: Ligne) => {
    const relu = lireTodo(ecris(todo, sortie));
    const k = sortie.indexOf(tete);
    return relu.rangs.find((r) => etendue(r).i === k)?.vue.cle;
  };
  switch (geste.type) {
    case "cocher": {
      const t = tache(todo, geste.cle);
      if ((t.marque === "x") === geste.fait) throw new Refus(CHANGE);
      lignes[t.i] = marquer(lignes[t.i]!, geste.fait ? "x" : " ");
      const titre = todo.rangs.find((r) => r.vue.cle === t.cle)?.vue.t ?? todo.chantiers.flatMap((c) => c.etapes).find((e) => e === t)?.brut ?? "";
      const dit = geste.fait ? "Marquée comme faite" : "Remise à faire";
      return { lignes, dit, note: `${geste.fait ? "cochée comme faite" : "remise à faire"} : « ${titre} »` };
    }
    case "ajouter": {
      const texte = geste.texte.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();
      if (!texte) throw new Refus("Une tâche vide ne s'ajoute pas.");
      const neuve = ligne(`- [ ] ${texte}`, todo.eol);
      const sortie = lignes.length ? inserer(todo, lignes, [neuve], null, null) : [ligne("# À faire", todo.eol), ligne("", todo.eol), neuve];
      return { lignes: sortie, dit: "Ajoutée à la suite", note: `ajoutée à la suite : « ${texte} »` };
    }
    case "deplacer": {
      const x = rang(todo, geste.cle);
      if (geste.avant !== null) rang(todo, geste.avant);
      const { lignes: sortie, tete } = deplacer(todo, lignes, geste.cle, geste.avant);
      const apres = geste.avant === null ? "à la fin de la suite" : `avant « ${nom(geste.avant)} »`;
      return { lignes: sortie, cle: cleDe(sortie, tete), dit: "Ordre changé", note: `ordre changé : « ${x.vue.t} » passe ${apres}` };
    }
    case "premier": {
      const x = rang(todo, geste.cle);
      const p = todo.rangs.find((r) => r.vue.s === "suite");
      if (!p || p === x) throw new Refus(CHANGE);
      const { lignes: sortie, tete } = deplacer(todo, lignes, geste.cle, p.vue.cle);
      return { lignes: sortie, cle: cleDe(sortie, tete), dit: "Mise en premier", note: `mise en premier : « ${x.vue.t} »` };
    }
    case "retirer": {
      const x = rang(todo, geste.cle);
      const e = etendue(x);
      const retire = lignes.splice(e.i, e.j - e.i);
      if (x.chantier && vide(lignes[e.i - 1]) && vide(lignes[e.i]) && e.i < lignes.length) lignes.splice(e.i, 1);
      return { lignes, retire, dit: "Retirée de la liste", note: `retirée (gardée aux archives) : « ${x.vue.t} »` };
    }
    case "maintenant": {
      const x = rang(todo, geste.cle);
      if (x.vue.s === "cours" || x.vue.s === "fini" || x.vue.s === "attend") throw new Refus(CHANGE);
      const cible = x.tache ?? tache(todo, x.vue.etape!);
      const cours = todo.rangs.find((r) => r.vue.s === "cours");
      // La tâche en cours perd sa marque ; les autres « > » plus haut dans le fichier passeraient devant la choisie.
      const enCours = cours ? (cours.tache ?? tache(todo, cours.vue.etape!)) : null;
      for (const t of todo.taches) if (t.marque === ">" && t !== enCours && t.i < cible.i) lignes[t.i] = marquer(lignes[t.i]!, "~");
      if (enCours) lignes[enCours.i] = marquer(lignes[enCours.i]!, " ");
      lignes[cible.i] = marquer(lignes[cible.i]!, ">");
      const tete = x.tache ? lignes[x.tache.i]! : lignes[x.chantier!.i]!;
      let sortie = lignes;
      if (cours?.tache) {
        // Relue : la clé de l'ancienne tâche en cours a changé avec sa case.
        const relu = lireTodo(ecris(todo, lignes));
        const ancienne = relu.rangs.find((r) => r.tache?.i === cours.tache!.i)!;
        const premiere = relu.rangs.find((r) => r.vue.s === "suite" && r !== ancienne);
        if (premiere) sortie = deplacer(todo, lignes, ancienne.vue.cle, premiere.vue.cle).lignes;
      }
      return { lignes: sortie, cle: cleDe(sortie, tete), dit: "L'agent est prévenu, il s'y met", note: `à faire maintenant : « ${x.vue.t} »` };
    }
  }
}

export const texteDe = ecris;

// ── Reprendre du sommeil ────────────────────────────────────────────────

/** Sans le retrait de sa première ligne : une sous-tâche endormie seule revient au premier rang, pas sous la voisine. */
function aplat(textes: string[]): string[] {
  const marge = /^\s*/.exec(textes[0] ?? "")![0].length;
  return textes.map((t) => t.slice(Math.min(marge, /^\s*/.exec(t)![0].length)));
}
/** Ce qui fait qu'un bloc est « le même » : son texte, la trace de déplacement et la marque d'une case ouverte à part. */
const identite = (textes: string[]) => aplat(textes).map((t) => t.replace(CASE, (tout) => tout.replace(/\[[ >~]\]/, "[ ]").replace("[X]", "[x]")).replace(TRACE, "").trimEnd()).join("\n");

/**
 * La todo avec le bloc endormi remis à la suite ; `null` : il y est déjà (coupure après la première écriture), rien à
 * ajouter. Les lignes prennent la fin de ligne de la todo.
 */
export function reveiller(todo: Todo, bloc: string[], chantier: number | null): Ligne[] | null {
  const cherche = identite(bloc);
  const la = todo.lignes.some((l, k) => (CASE.test(l.t) || titreDe(l.t)) && k + bloc.length <= todo.lignes.length && identite(todo.lignes.slice(k, k + bloc.length).map((x) => x.t)) === cherche);
  if (la) return null;
  const neuves = aplat(bloc).map((t) => ligne(t, todo.eol));
  return todo.lignes.length ? inserer(todo, [...todo.lignes], neuves, chantier, null) : [ligne("# À faire", todo.eol), ligne("", todo.eol), ...neuves];
}

/** Le fichier du sommeil sans les lignes `i`..`j`, ni le titre du jour s'il ne coiffe plus rien. */
export function oterDuSommeil(todo: Todo, i: number, j: number): Ligne[] {
  const out = [...todo.lignes.slice(0, i), ...todo.lignes.slice(j)];
  let h = i - 1;
  while (h >= 0 && !estSommeil(titreDe(out[h]!.t)?.texte ?? "")) h--;
  let suite = h + 1;
  while (suite < out.length && vide(out[suite])) suite++;
  const seul = h >= 0 && (suite === out.length || estSommeil(titreDe(out[suite]!.t)?.texte ?? ""));
  if (seul) out.splice(h, suite - h);
  // Pas de lignes vides en double ni en queue là où le bloc était.
  let k = Math.min(seul ? h : i, out.length);
  while (k > 0 && k < out.length && vide(out[k]) && vide(out[k - 1])) out.splice(k, 1);
  if (k >= out.length) while (out.length && vide(out[out.length - 1])) out.pop();
  return out;
}

// ── Annuler ─────────────────────────────────────────────────────────────

/** Un endroit changé : ce qu'il y avait, ce que le geste a mis, et les lignes restées qui l'entourent. */
export type Morceau = { retire: Ligne[]; ajoute: string[]; avant: string[]; blancs: number; apres: string[] };

/** Les endroits changés entre deux états, les lignes restées se reconnaissant à leur identité. */
export function morceaux(avant: Ligne[], apres: Ligne[]): Morceau[] {
  const gardees = new Set(apres.map((l) => l.id));
  const restees = new Set(avant.filter((l) => gardees.has(l.id)).map((l) => l.id));
  const out: Morceau[] = [];
  let i = 0;
  let j = 0;
  const vus: Ligne[] = [];
  while (i < avant.length || j < apres.length) {
    if (i < avant.length && j < apres.length && avant[i]!.id === apres[j]!.id) {
      vus.push(avant[i]!);
      i++;
      j++;
      continue;
    }
    const retire: Ligne[] = [];
    const ajoute: string[] = [];
    while (i < avant.length && !restees.has(avant[i]!.id)) retire.push(avant[i++]!);
    while (j < apres.length && !restees.has(apres[j]!.id)) ajoute.push(apres[j++]!.t);
    if (!retire.length && !ajoute.length) throw new Error("lignes restées dans un autre ordre");
    let blancs = 0;
    while (blancs < vus.length && !vus[vus.length - 1 - blancs]!.t.trim()) blancs++;
    const autour = (ls: Ligne[]) => ls.filter((l) => l.t.trim()).slice(0, 2).map((l) => l.t);
    out.push({ retire, ajoute, avant: autour([...vus].reverse()), blancs, apres: autour(avant.slice(i).filter((l) => restees.has(l.id))) });
  }
  return out;
}

/** Défait les morceaux sur le fichier d'aujourd'hui. Introuvable ou ambigu : rien n'est écrit. */
export function defaire(lignes: Ligne[], ms: Morceau[], eol: string): Ligne[] {
  const pleines = (depuis: number, sens: 1 | -1): string[] => {
    const out: string[] = [];
    for (let i = depuis; i >= 0 && i < lignes.length && out.length < 2; i += sens) if (lignes[i]!.t.trim()) out.push(lignes[i]!.t);
    return out;
  };
  const meme = (a: string[], b: string[], n: number) => a.slice(0, n).join("\n") === b.slice(0, n).join("\n");
  const seul = (candidats: number[], filtres: ((k: number) => boolean)[]): number | null => {
    let c = candidats;
    for (const f of filtres) if (c.length > 1) c = c.filter(f);
    return c.length === 1 ? c[0]! : null;
  };
  const rangs = [...lignes.keys()];
  const poses: { k: number; ote: number; mis: Ligne[] }[] = [];
  for (const m of ms) {
    const mis = m.retire.map((l) => ligne(l.t, l.fin || eol));
    if (m.ajoute.length) {
      const ici = rangs.filter((k) => m.ajoute.every((t, n) => lignes[k + n]?.t === t));
      const k = seul(ici, [(k) => meme(pleines(k - 1, -1), m.avant, 1), (k) => meme(pleines(k + m.ajoute.length, 1), m.apres, 1), (k) => meme(pleines(k - 1, -1), m.avant, 2)]);
      if (k !== null) poses.push({ k, ote: m.ajoute.length, mis });
      else if (m.ajoute.some((t) => t.trim()) || mis.length) throw new Refus(CHANGE);
      continue;
    }
    const ancre = (texte: string | undefined, cote: -1 | 1, voisines: string[]): number | null =>
      texte === undefined ? null : seul(rangs.filter((k) => lignes[k]!.t === texte), [(k) => meme(pleines(k, cote), voisines, 2)]);
    let k = ancre(m.avant[0], -1, m.avant);
    if (k !== null) {
      k++;
      // Des lignes de suite ajoutées depuis à la tâche d'au-dessus restent avec elle.
      const marge = /^\s*/.exec(m.retire[0]!.t)![0].length;
      if (m.retire[0]!.t.trim()) while (k < lignes.length && lignes[k]!.t.trim() && /^\s*/.exec(lignes[k]!.t)![0].length > marge) k++;
      for (let b = 0; b < m.blancs && k < lignes.length && !lignes[k]!.t.trim(); b++) k++;
    } else {
      k = m.avant.length ? ancre(m.apres[0], 1, m.apres) : 0;
      if (k === null) throw new Refus(CHANGE);
    }
    poses.push({ k, ote: 0, mis });
  }
  const out = [...lignes];
  for (const p of poses.map((p, n) => ({ ...p, n })).sort((a, b) => b.k - a.k || b.ote - a.ote || b.n - a.n)) out.splice(p.k, p.ote, ...p.mis);
  return out;
}
