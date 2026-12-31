// « Valider » et « Retoucher » : l'avis de l'humain sur ce que l'agent lui montre exprès (Designer, 30/12). « Retoucher »
// part comme un message ; « Valider » est noté par le service, sans tour, et part avec le suivant. Parti, c'est le fil
// qui dit ce qui a été donné. L'avis vaut pour la version montrée : remontré ou modifié, le fichier attend de nouveau.
// Fonctions pures.
import { designation, ligneValide, nomMontre } from "../../../../packages/protocol/src/avis.ts";
import { cleFichier } from "./fil.ts";
import { type AvisNote, type Item } from "./timeline.ts";

export type Etat = "ok" | "non";
/**
 * La dernière version montrée d'un fichier. `montre` : la ligne du fil qui l'a montrée ; `reponse` : celle où elle est.
 * `note` : validée, et l'agent ne l'a pas encore.
 */
export type Montre = { cle: string; montre: string; path: string; nom: string; reponse: string; avis: Etat | null; note: boolean };

/** Son nom dans le message ; deux fichiers du même nom se distinguent par leur chemin. */
const designe = (m: Montre, tous: Iterable<Montre>): string => designation(m.nom, m.path, [...tous].some((x) => x.cle !== m.cle && x.nom === m.nom));
/** Les noms que portent plusieurs fichiers, comptés une fois : chercher un double fichier par fichier figeait un long fil. */
function doubles(tous: Iterable<Montre>): Set<string> {
  const vus = new Set<string>();
  const out = new Set<string>();
  for (const m of tous) (vus.has(m.nom) ? out : vus).add(m.nom);
  return out;
}
const debut = (etat: Etat, qui: string) => (etat === "ok" ? ligneValide(qui) : `À retoucher : ${qui}.`);
/** L'événement d'une ligne du fil (« e42 »). */
export const seqDe = (m: Montre): number => Number(m.montre.slice(1));

/** Le message qui porte ces avis. */
export const messageAvis = (avis: readonly { m: Montre; etat: Etat; mot: string }[], tous: Iterable<Montre>): string => {
  const l = [...tous];
  return avis.map((a) => debut(a.etat, designe(a.m, l)) + (a.etat === "non" ? ` ${a.mot.trim()}` : "")).join("\n");
};

/** Ce que chaque fichier montré attend ou a reçu. `attente` : les messages de l'humain écrits et pas encore lus par l'agent. */
export function montres(items: readonly Item[], attente: readonly string[], cwd?: string, notes: readonly AvisNote[] = []): Map<string, Montre> {
  const vus = new Map<string, Montre>();
  const lire = (texte: string) => {
    const lignes = texte.split("\n").map((l) => l.trim());
    const memeNom = doubles(vus.values());
    for (const m of vus.values()) {
      const qui = designation(m.nom, m.path, memeNom.has(m.nom));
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
    } else if (it.kind === "avis") {
      lire(it.text);
    } else if (it.kind === "artifact") {
      const cle = cleFichier(it.path, cwd);
      const nom = nomMontre(it.title, vus.get(cle)?.nom, it.path);
      vus.delete(cle); // le dernier montré passe en dernier
      vus.set(cle, { cle, montre: it.key, path: it.path, nom, reponse, avis: null, note: false });
    } else if (it.kind === "tools" && vus.size) {
      for (const t of it.tools) {
        if (t.kind !== "edit" || t.status !== "completed") continue;
        const m = vus.get(cleFichier(t.diff?.path ?? t.paths[0] ?? "", cwd));
        if (m) m.avis = null;
      }
    }
  }
  // Noté et pas encore parti : le service fait foi, avant ce que dit un message que l'agent n'a pas pris.
  for (const n of notes) {
    const m = [...vus.values()].find((x) => seqDe(x) === n.seq);
    if (m) ((m.note = true), (m.avis = null));
  }
  for (const texte of attente) lire(texte);
  for (const m of vus.values()) if (m.avis) m.note = false;
  return vus;
}

/** Ceux de la même réponse qui ne sont pas partis : à juger, ou notés. */
export const aJuger = (tous: Iterable<Montre>, reponse: string): Montre[] => [...tous].filter((m) => m.reponse === reponse && m.avis === null);
