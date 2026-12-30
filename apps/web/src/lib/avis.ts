// « Valider » et « Retoucher » : l'avis de l'humain sur ce que l'agent lui montre exprès (Designer, 30/12). L'avis part
// comme un message normal, et c'est le fil qui dit ensuite ce qui a été donné : rien d'autre à garder. Il vaut pour la
// version montrée : remontré ou modifié, le fichier attend de nouveau un avis. Fonctions pures.
import { cleFichier } from "./fil.ts";
import { baseName, type Item } from "./timeline.ts";

export type Etat = "ok" | "non";
/** La dernière version montrée d'un fichier. `montre` : la ligne du fil qui l'a montrée ; `reponse` : celle où elle est. */
export type Montre = { cle: string; montre: string; path: string; nom: string; reponse: string; avis: Etat | null };

const nette = (t: string) => t.replace(/\s+/g, " ").trim();
/** Son nom dans le message ; deux fichiers du même nom se distinguent par leur chemin. */
const designe = (m: Montre, tous: Iterable<Montre>): string => {
  const double = [...tous].some((x) => x.cle !== m.cle && x.nom === m.nom);
  return `« ${m.nom} »${double ? ` (${m.path})` : ""}`;
};
const debut = (etat: Etat, qui: string) => (etat === "ok" ? `Validé : ${qui}` : `À retoucher : ${qui}.`);

/** Le message qui porte ces avis. */
export const messageAvis = (avis: readonly { m: Montre; etat: Etat; mot: string }[], tous: Iterable<Montre>): string => {
  const l = [...tous];
  return avis.map((a) => debut(a.etat, designe(a.m, l)) + (a.etat === "non" ? ` ${a.mot.trim()}` : "")).join("\n");
};

/** Ce que chaque fichier montré attend ou a reçu. `attente` : les messages de l'humain écrits et pas encore lus par l'agent. */
export function montres(items: readonly Item[], attente: readonly string[], cwd?: string): Map<string, Montre> {
  const vus = new Map<string, Montre>();
  const lire = (texte: string) => {
    const lignes = texte.split("\n").map((l) => l.trim());
    for (const m of vus.values()) {
      const qui = designe(m, vus.values());
      for (const l of lignes) {
        if (l === debut("ok", qui)) m.avis = "ok";
        else if (l.startsWith(debut("non", qui) + " ")) m.avis = "non";
      }
    }
  };
  let reponse = "";
  for (const it of items) {
    if (it.kind === "user") {
      reponse = it.key;
      if (!it.from && !it.lost) lire(it.text);
    } else if (it.kind === "artifact") {
      const cle = cleFichier(it.path, cwd);
      const nom = nette(it.title ?? "") || vus.get(cle)?.nom || baseName(it.path);
      vus.delete(cle); // le dernier montré passe en dernier
      vus.set(cle, { cle, montre: it.key, path: it.path, nom, reponse, avis: null });
    } else if (it.kind === "tools" && vus.size) {
      for (const t of it.tools) {
        if (t.kind !== "edit" || t.status !== "completed") continue;
        const m = vus.get(cleFichier(t.diff?.path ?? t.paths[0] ?? "", cwd));
        if (m) m.avis = null;
      }
    }
  }
  attente.forEach(lire);
  return vus;
}

/** Ceux de la même réponse qui attendent encore un avis : plusieurs, et les avis s'accumulent jusqu'à « Envoyer ». */
export const aJuger = (tous: Iterable<Montre>, reponse: string): Montre[] => [...tous].filter((m) => m.reponse === reponse && m.avis === null);
