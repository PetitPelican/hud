// Remplacer l'application installée sans jamais rester sans application (audit d'Archi, 28/12, M12 : l'ancienne était
// effacée avant qu'on ait vérifié la nouvelle). La nouvelle est copiée à côté et comparée au build pendant que l'ancienne
// tourne encore ; l'échange ne fait que des renommages ; s'il échoue, l'ancienne revient.
// On échange le contenu du dossier et non le dossier : une fenêtre encore ouverte peut le tenir.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Les fichiers d'un dossier et leur poids, pour comparer une copie à son modèle. */
function inventaire(dir: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const p = join(e.parentPath, e.name);
    out.set(relative(dir, p), statSync(p).size);
  }
  return out;
}

/** Copie la nouvelle application à côté de l'ancienne, et vérifie que la copie est entière. Rend son dossier. */
export function preparer(source: string, cible: string, programme: string): string {
  if (!existsSync(join(source, programme))) throw new Error("l'application n'est pas fabriquée : npm run app:build");
  const neuf = cible + ".neuf";
  rmSync(neuf, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  cpSync(source, neuf, { recursive: true });
  const [a, b] = [inventaire(source), inventaire(neuf)];
  const manque = [...a].find(([f, n]) => b.get(f) !== n);
  if (manque || a.size !== b.size) {
    rmSync(neuf, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    throw new Error(`la copie est incomplète${manque ? ` (${manque[0]})` : ""} : rien n'est changé`);
  }
  return neuf;
}

/** Un antivirus ou un programme qui finit tient parfois un fichier un instant : on réessaie, puis on le dit. */
async function deplacer(de: string, vers: string, essais: number): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      return renameSync(de, vers);
    } catch (e) {
      if (i >= essais || !["EPERM", "EBUSY", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await pause(250);
    }
  }
}

/**
 * Met en place l'application préparée. Le programme sort en dernier et entre en premier : un dossier sans lui est vide,
 * et une coupure au milieu laisse un état que l'installation suivante sait reprendre.
 */
export async function echanger(cible: string, programme: string, essais = 40): Promise<void> {
  const neuf = cible + ".neuf";
  const ancien = cible + ".ancien";
  mkdirSync(cible, { recursive: true });
  if (existsSync(join(cible, programme))) rmSync(ancien, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  mkdirSync(ancien, { recursive: true });
  const sortis: string[] = [];
  const entres: string[] = [];
  const range = (noms: string[], premier: boolean) => {
    const autres = noms.filter((n) => n !== programme);
    const lui = noms.filter((n) => n === programme);
    return premier ? [...lui, ...autres] : [...autres, ...lui];
  };
  try {
    for (const n of range(readdirSync(cible), false)) {
      await deplacer(join(cible, n), join(ancien, n), essais);
      sortis.push(n);
    }
    for (const n of range(readdirSync(neuf), true)) {
      await deplacer(join(neuf, n), join(cible, n), essais);
      entres.push(n);
    }
  } catch (e) {
    for (const n of entres.reverse()) await deplacer(join(cible, n), join(neuf, n), essais);
    for (const n of range(readdirSync(ancien), true)) await deplacer(join(ancien, n), join(cible, n), essais);
    throw new Error(`l'échange a échoué (${(e as Error).message}) : l'ancienne application est remise en place`);
  }
}

/** Ce qui reste à côté après l'échange ; un reste tenu par un programme partira à l'installation suivante. */
export function ranger(cible: string): boolean {
  try {
    for (const d of [".neuf", ".ancien"]) rmSync(cible + d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    return true;
  } catch {
    return false;
  }
}

/**
 * La commande PowerShell qui arrête ce qui tourne encore de cette installation : ses propres programmes, et ses trois
 * scripts. Pas les autres : un terminal ou un agent qui ne fait que citer le dossier n'est pas à nous.
 */
export function arretDesNotres(dir: string): string {
  const q = (s: string) => "'" + s.toLowerCase().replace(/'/g, "''") + "'";
  const apps = join(dir, "resources", "app", "apps");
  const scripts = [join(apps, "desktop", "src", "lanceur.ts"), join(apps, "desktop", "src", "icone-fenetre.ps1"), join(apps, "daemon", "src", "main.ts")];
  return [
    `$dossier = ${q(dir + "\\")}`,
    `$scripts = @(${scripts.map(q).join(", ")})`,
    "Get-CimInstance Win32_Process | Where-Object {",
    "  if ($_.ProcessId -eq $PID) { return $false }",
    "  if ($_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith($dossier)) { return $true }",
    "  if (-not $_.CommandLine -or $_.Name -notin 'node.exe', 'pwsh.exe', 'powershell.exe', 'conhost.exe') { return $false }",
    "  $ligne = $_.CommandLine.ToLower(); foreach ($s in $scripts) { if ($ligne.Contains($s)) { return $true } }; return $false",
    "} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
  ].join("\n");
}
