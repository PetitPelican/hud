// Un texte Markdown coupé en blocs qui se lisent seuls. Pendant qu'une réponse s'écrit, les blocs
// finis ne changent plus : seul le dernier est relu, au lieu de tout le texte à chaque image.

const CLOTURE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const PUCE = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;
/** Ce qui vaut pour tout le texte, ou enjambe les lignes vides : une référence, une note, du HTML ouvert. */
const PARTOUT = /^ {0,3}(?:>\s*)*(?:\[[^\]\n]+\]:|<(?:script|pre|style|textarea|!--|\?|!))/im;

export type Decoupe = { blocs: string[]; /** Le dernier bloc est un code pas encore fermé. */ ouvert: boolean };

/**
 * Coupe aux lignes vides, hors du code, et seulement là où la suite commence un bloc neuf : jamais
 * dans une liste (ses éléments espacés n'en font qu'une) ni avant une ligne en retrait.
 * Mis bout à bout, les blocs redonnent le texte exact.
 */
export function decoupe(texte: string): Decoupe {
  const blocs: string[] = [];
  let cloture: { signe: string; long: number } | null = null;
  let debut = 0;
  let vide = false; // la ligne d'avant était vide
  let liste = false; // le bloc en cours contient une liste
  const entier = PARTOUT.test(texte);
  for (let i = 0; i < texte.length; ) {
    const fin = texte.indexOf("\n", i);
    const suivant = fin < 0 ? texte.length : fin + 1;
    const ligne = texte.slice(i, fin < 0 ? texte.length : fin).replace(/\r$/, "");
    if (cloture) {
      const m = CLOTURE.exec(ligne);
      if (m && m[1]![0] === cloture.signe && m[1]!.length >= cloture.long && !m[2]!.trim()) cloture = null;
      vide = false;
      i = suivant;
      continue;
    }
    if (!ligne.trim()) {
      vide = true;
      i = suivant;
      continue;
    }
    const puce = PUCE.test(ligne);
    if (vide && i > debut && !entier && !/^\s/.test(ligne) && !(liste && puce)) {
      blocs.push(texte.slice(debut, i));
      debut = i;
      liste = false;
    }
    if (puce) liste = true;
    vide = false;
    const m = CLOTURE.exec(ligne);
    // Une clôture en accents graves n'en porte pas d'autre sur sa ligne : ce serait du code dans la phrase.
    if (m && !(m[1]![0] === "`" && m[2]!.includes("`"))) cloture = { signe: m[1]![0]!, long: m[1]!.length };
    i = suivant;
  }
  blocs.push(texte.slice(debut));
  return { blocs, ouvert: cloture !== null };
}
