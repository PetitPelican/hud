// De quelques paquets à tout ce dont ils ont besoin pour tourner : leurs
// dépendances, celles de leurs dépendances, et ainsi de suite — trouvées là où
// Node les trouverait. Sert à n'embarquer dans l'application que le nécessaire.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Le dossier d'un paquet vu depuis un dossier : chez lui d'abord, puis en remontant, comme Node. */
export function locate(name: string, from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", ...name.split("/"));
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dirname(dir) === dir) return null;
  }
}

/**
 * Les dossiers de tous les paquets nécessaires, sans doublon. Une dépendance
 * facultative absente (prévue pour un autre système) est passée ; une
 * dépendance obligatoire absente est une erreur.
 */
export function closure(names: string[], from: string): string[] {
  const seen = new Set<string>();
  const walk = (name: string, base: string, optional: boolean): void => {
    const dir = locate(name, base);
    if (!dir) {
      if (optional) return;
      throw new Error(`dépendance introuvable : ${name} (depuis ${base})`);
    }
    if (seen.has(dir)) return;
    seen.add(dir);
    const fiche = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; peerDependencies?: Record<string, string> };
    const optionals = new Set([...Object.keys(fiche.optionalDependencies ?? {}), ...Object.keys(fiche.peerDependencies ?? {})]);
    for (const dep of new Set([...Object.keys(fiche.dependencies ?? {}), ...optionals])) walk(dep, dir, optionals.has(dep) && !(dep in (fiche.dependencies ?? {})));
  };
  for (const n of names) walk(n, from, false);
  return [...seen].sort();
}
