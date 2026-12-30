// L'ordre des pages du guide : celui du tableau de son README, pas leur numéro. Lu des deux côtés.

/** Les fichiers des pages dans l'ordre du tableau ; une page absente du tableau vient à la fin, par son nom. */
export function ordonnerGuide(readme: string, fichiers: readonly string[]): string[] {
  const rang = new Map<string, number>();
  for (const m of readme.matchAll(/^\|\s*\[[^\]]*\]\(([^)]+\.md)\)/gm)) if (!rang.has(m[1]!)) rang.set(m[1]!, rang.size);
  return [...fichiers].sort((a, b) => (rang.get(a) ?? rang.size) - (rang.get(b) ?? rang.size) || a.localeCompare(b));
}
