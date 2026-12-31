// À quoi sert un appel au modèle, d'après les outils qu'il appelle : la consommation se détaille ainsi par nature.
import type { NatureConso } from "../../../packages/protocol/src/index.ts";

/** Dans l'ordre : une commande qui enchaîne plusieurs gestes prend le premier qui lui va. */
const COMMANDES: readonly [NatureConso, RegExp][] = [
  ["essais", /--test\b|\b(pytest|vitest|jest|playwright|tsc|eslint|ruff|mypy|xcodebuild)\b|\b(npm|pnpm|yarn|bun)\s+(run\s+[\w:.-]*)?(test|build|lint|typecheck|check|ci)\b|\b(cargo|go|swift|dotnet|gradle|make)\s+(test|build|check)\b|\bvite\s+build\b|(^|[\s/])(suite|tests?|build|check|essais?)[\w.-]*\.(sh|py|ps1|[mc]?[jt]s)\b/],
  ["git", /\bgit\b[^|;&\n]*\b(commit|push|pull|merge|rebase|tag|cherry-pick)\b/],
  ["ecrire", /<<|\bsed\s+-i|\btee\s|\b(cat|echo|printf)\b[^|;&\n]*[^0-9&]>\s*[^&\s]|\b(Set-Content|Add-Content|Out-File)\b/],
  ["web", /\b(curl|wget|Invoke-WebRequest|Invoke-RestMethod)\b/],
  ["git", /\b(git|gh)\b/],
  ["lire", /\b(cat|grep|rg|sed|head|tail|ls|find|diff|wc|jq|awk|tree|Get-Content|Get-ChildItem|Select-String)\b/],
];
/** Le texte d'un fichier écrit depuis la commande n'est pas la commande. */
const TEXTE_JOINT = /<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\s|$)/g;

export function natureOutil(nom: string, entree: unknown): NatureConso {
  if (nom === "Bash" || nom === "PowerShell") {
    const c = (entree as { command?: unknown } | null)?.command;
    if (typeof c !== "string") return "autres";
    const nue = c.replace(TEXTE_JOINT, "<<");
    return COMMANDES.find(([, r]) => r.test(nue))?.[0] ?? "autres";
  }
  if (nom === "Edit" || nom === "Write" || nom === "MultiEdit" || nom === "NotebookEdit") return "ecrire";
  if (nom === "Read" || nom === "Grep" || nom === "Glob") return "lire";
  if (nom === "WebSearch" || nom === "WebFetch") return "web";
  if (nom === "Agent" || nom === "Task" || nom === "SendMessage") return "sousAgents";
  return nom.startsWith("mcp__") ? "branches" : "autres";
}

export type Natures = Partial<Record<NatureConso, number>>;
/** Ce que porte un appel : `lu` neuf ou remis en cache, `ecrit`, et ce qu'il a relu du cache. */
export type Jetons = { lu: number; ecrit: number; relus: number };

/**
 * Ce que l'appel écrit va aux outils qu'il appelle ; ce qu'il lit de neuf, aux outils de l'appel d'avant, dont il reçoit
 * les résultats. Ce qui était déjà dans l'appel d'avant et n'est plus dans le cache est la conversation rechargée.
 */
export function repartir(a: Jetons, outils: readonly NatureConso[], avant: { jetons: Jetons; outils: readonly NatureConso[] } | null): Natures {
  const n: Natures = {};
  const mettre = (jetons: number, a: readonly NatureConso[]) => {
    if (jetons > 0) for (const k of a.length ? a : (["messages"] as const)) n[k] = (n[k] ?? 0) + jetons / (a.length || 1);
  };
  const recharge = avant ? Math.min(a.lu, Math.max(0, avant.jetons.lu + avant.jetons.relus - a.relus)) : 0;
  mettre(recharge, ["recharge"]);
  mettre(a.lu - recharge, avant?.outils ?? []);
  mettre(a.ecrit, outils);
  return n;
}

export function cumuler(total: Natures, n: Natures): void {
  for (const [k, v] of Object.entries(n) as [NatureConso, number][]) total[k] = (total[k] ?? 0) + v;
}
