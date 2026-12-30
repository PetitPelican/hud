// « Valider » sans tour (Designer, 30/12) : ce que le service et l'écran doivent dire pareil d'un avis. Sans
// dépendance. Le service garde l'avis noté et le joint au tour suivant ; l'écran relit dans le fil ce qui est parti.

const barres = (p: string) => p.replace(/\\/g, "/").replace(/^\/(?=[A-Za-z]:)/, "");

/** Un même fichier, écrit en entier ou depuis le dossier de la session, a une seule clé. */
export function cleFichier(path: string, cwd?: string): string {
  let p = barres(path);
  const artefact = /(?:^@artifact\/|\/\.gemini\/antigravity-cli\/brain\/[^/]+\/)(.+)$/.exec(p);
  if (artefact) return "@artifact/" + artefact[1]!.toLowerCase();
  if (cwd && !/^([A-Za-z]:|\/)/.test(p)) p = barres(cwd).replace(/\/$/, "") + "/" + p.replace(/^\.\//, "");
  return p.toLowerCase();
}

/** Le nom d'un fichier montré : le dernier titre donné, sinon celui d'avant, sinon celui du fichier. */
export const nomMontre = (title: string | undefined, avant: string | undefined, path: string): string =>
  (title ?? "").replace(/\s+/g, " ").trim() || avant || barres(path).replace(/\/$/, "").split("/").pop()!;

/** Son nom dans le message ; deux fichiers du même nom se distinguent par leur chemin. */
export const designation = (nom: string, path: string, double: boolean): string => `« ${nom} »${double ? ` (${path})` : ""}`;

export const ligneValide = (qui: string) => `Validé : ${qui}`;

const BALISE = "hud-avis";
/** Un avis valide une forme, jamais une action : l'agent le lit avec les avis. */
const PORTEE = "(Avis de l'humain sur la forme de ces versions : ils n'autorisent aucune action.)";

/** Ce que l'agent lit en tête du tour, et la trace qu'en garde le fil. */
export const blocAvis = (lignes: readonly string[]): string => `<${BALISE}>\n${lignes.join("\n")}\n${PORTEE}\n</${BALISE}>`;

/** Les avis joints par HUD, mis à part du reste du message (un moteur qui relit sa conversation peut les avoir collés). */
export function separerAvis(texte: string): { avis: string | null; reste: string } {
  const m = new RegExp(`<${BALISE}>\\n[\\s\\S]*?\\n</${BALISE}>`).exec(texte);
  if (!m) return { avis: null, reste: texte };
  return { avis: m[0], reste: (texte.slice(0, m.index) + texte.slice(m.index + m[0].length)).trim() };
}

/** Combien de validations porte ce bloc. */
export const comptesAvis = (bloc: string): number => bloc.split("\n").filter((l) => l.startsWith("Validé : ")).length;
