// Les pages du guide à proposer pour une question : une recherche par mots, sans modèle. Elle donne des pages
// à lire, jamais un passage présenté comme la réponse.
const plat = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const VIDES = new Set("les des une pour avec dans que qui est pas sur mon mes ton tes son ses comment quoi quel quelle peut faire fait moins plus ou je tu il elle ca ce cette ces".split(" "));

export const motsDe = (q: string): string[] => [...new Set(plat(q).split(/[^a-z0-9]+/).filter((m) => m.length > 2 && !VIDES.has(m)))].map((m) => (m.length > 4 ? m.replace(/[sx]$/, "") : m));

/** `n` pages, les plus proches d'abord ; les places restantes vont à `sinon`. */
export function chercher(pages: readonly { id: string; titre: string; texte: string }[], question: string, n = 3, sinon: readonly string[] = []): string[] {
  const mots = motsDe(question);
  const notes = pages
    .map((p) => {
      const titre = plat(p.titre);
      const texte = plat(p.texte);
      // Un mot rare dans le guide désigne mieux sa page qu'un mot écrit partout.
      const note = mots.reduce((s, m) => {
        const chez = pages.filter((x) => plat(x.texte).includes(m)).length;
        const fois = Math.min(5, texte.split(m).length - 1);
        return chez ? s + (fois + (titre.includes(m) ? 8 : 0)) / chez : s;
      }, 0);
      return { id: p.id, note };
    })
    .filter((x) => x.note > 0)
    .sort((a, b) => b.note - a.note)
    .map((x) => x.id);
  return [...new Set([...notes, ...sinon])].slice(0, n);
}
