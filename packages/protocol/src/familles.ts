// La famille d'un modèle : son nom sans numéro de version. Rien n'est nommé ici : la version suivante remplace
// l'actuelle d'elle-même (l'humain, 30/12 : « il ne faut prendre que la dernière version »).

/** « K3.1 », « M4 », « V2.6 », « 5.6 » : une version, avec au plus une lettre. « Qwen4 » : un nom qui la porte. */
const PORTE = /^([a-z]*?)(\d+(?:\.\d+)*)$/i;

/** « Claude Opus 5.6 » → famille « claude opus », version [5, 6] ; « claude-opus-5-6 » se lit pareil. */
export function lireVersion(nom: string): { famille: string; version: number[] } {
  const mots: string[] = [];
  const version: number[] = [];
  for (const mot of nom.toLowerCase().split(/[\s_-]+/).filter(Boolean)) {
    const m = PORTE.exec(mot);
    if (!m) mots.push(mot);
    else {
      version.push(...m[2]!.split(".").map(Number));
      if (m[1]!.length > 1) mots.push(m[1]!);
    }
  }
  return { famille: mots.join(" "), version };
}

/** Négatif quand `a` est plus ancienne que `b`. */
export function comparerVersions(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
