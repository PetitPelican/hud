// La fiche posée chez un agent par `harnais profil` (`.claude/rules/profil.md`) : la seule vérité de son profil.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function lireFichePosee(cwd: string): { profil: string; classe: string | null } | null {
  const f = join(cwd, ".claude", "rules", "profil.md");
  if (!existsSync(f)) return null;
  const entete = /^\uFEFF?\s*---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(f, "utf8"))?.[1];
  const valeur = (cle: string) => new RegExp(`^${cle}\\s*:\\s*([^#\\r\\n]*)`, "m").exec(entete ?? "")?.[1]?.trim().replace(/^["']|["']$/g, "").toLowerCase() || null;
  const profil = valeur("profil");
  return profil ? { profil, classe: valeur("classe") } : null;
}
