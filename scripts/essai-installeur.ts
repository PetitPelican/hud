// L'installeur Windows, joué pour de vrai : il installe, l'app s'ouvre, une mise à jour par-dessus l'app ouverte garde
// les données, la désinstallation enlève tout le programme et rien d'autre.
//   node scripts/essai-installeur.ts   (après npm run app:build et iscc scripts\installer.iss)
// Il pose HUD à sa vraie place, celle du HUD de la machine : réservé à une machine jetable (CI).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { freePort } from "../apps/desktop/src/service.ts";

if (process.platform !== "win32") throw new Error("l'installeur ne se joue que sous Windows");
if (process.env.GITHUB_ACTIONS !== "true") throw new Error("réservé à la machine jetable du CI : il remplacerait puis retirerait le HUD de ce poste");
const racine = join(import.meta.dirname, "..");
const installeur = join(racine, "release-assets", "HUD-Setup-Windows-x64.exe");
const cible = join(process.env.LOCALAPPDATA!, "Programs", "HUD");
const programme = join(cible, "HUD.exe");
if (!existsSync(installeur)) throw new Error("l'installeur n'est pas fabriqué");
if (existsSync(cible)) throw new Error("HUD est déjà installé ici : rien n'est touché");

const attendue = JSON.parse(readFileSync(join(racine, "package.json"), "utf8")).version as string;
const essai = mkdtempSync(join(tmpdir(), "hud-essai-installeur-"));
const donnees = join(essai, "donnees");
const bureau = join(essai, "bureau");
mkdirSync(donnees);
mkdirSync(bureau);
const port = await freePort();
const jeton = randomBytes(24).toString("hex");
const env = { ...process.env, COCKPIT_HOME: donnees, COCKPIT_DESKTOP_HOME: bureau, COCKPIT_DESKTOP_QUIET: "1", COCKPIT_ROOTS: essai, COCKPIT_TOKEN: jeton, COCKPIT_PORT: String(port), COCKPIT_KEEP_AWAKE: "0" };
const base = `http://127.0.0.1:${port}`;
const entetes = { authorization: "Bearer " + jeton, "content-type": "application/json" };

const exiger = (vrai: boolean, quoi: string) => {
  if (!vrai) throw new Error("ÉCHEC : " + quoi);
  console.log("bon : " + quoi);
};
/** Attend qu'une chose devienne vraie ; rend faux au bout du délai. */
async function attendre(quoi: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  for (const fin = Date.now() + ms; Date.now() < fin; await pause(500)) if (await quoi()) return true;
  return false;
}
const sante = () => fetch(base + "/api/health", { signal: AbortSignal.timeout(3000) }).then((r) => r.json() as Promise<{ version?: string }>).catch(() => null);

function installer(quoi: string): void {
  const trace = join(essai, "installeur.log");
  const r = spawnSync(installeur, ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", `/LOG=${trace}`], { env, timeout: 300_000 });
  let raison = "";
  if (r.status !== 0) {
    const lignes = existsSync(trace) ? readFileSync(trace, "utf8").split(/\r?\n/).filter(Boolean) : [];
    console.error(lignes.slice(-60).join("\n"));
    // La fin du journal, sans ses dates : elle se lit sur la page de la vérification.
    raison = ` (code ${r.status ?? r.signal ?? r.error?.message}) ${lignes.slice(-14).map((l) => l.replace(/^[\d-]+ [\d:.]+\s+/, "")).join(" | ")}`;
  }
  exiger(r.status === 0, quoi + raison);
  exiger(existsSync(programme), "le programme est à sa place");
}

let app: ChildProcess | undefined;
let sortie = true;
async function ouvrir(): Promise<void> {
  sortie = false;
  app = spawn(programme, [], { env, stdio: "ignore" });
  app.once("exit", () => (sortie = true));
  exiger(await attendre(async () => (await sante())?.version === attendue, 90_000), `l'app installée s'ouvre et son service répond, en version ${attendue}`);
  const titre = () => spawnSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${app!.pid}).MainWindowTitle`], { encoding: "utf8" }).stdout.trim();
  exiger(await attendre(() => titre() !== "", 60_000), "sa fenêtre est là");
}

try {
  installer("l'installeur va au bout");
  await ouvrir();
  const cree = await fetch(base + "/api/sections", { method: "POST", headers: entetes, body: JSON.stringify({ name: "Témoin" }) });
  exiger(cree.ok, "une section se crée");

  installer("la mise à jour par-dessus l'app ouverte va au bout");
  exiger(await attendre(() => sortie, 30_000), "l'app s'était fermée d'elle-même");
  await ouvrir();
  const { sections } = (await (await fetch(base + "/api/sections", { headers: entetes })).json()) as { sections: { name: string }[] };
  exiger(sections.some((s) => s.name === "Témoin"), "la section est toujours là");

  const r = spawnSync(join(cible, "unins000.exe"), ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], { env, timeout: 180_000 });
  exiger(r.status === 0, "la désinstallation va au bout, app ouverte");
  exiger(await attendre(() => sortie, 30_000), "l'app s'est fermée");
  exiger(await attendre(() => !existsSync(cible), 60_000), "il ne reste rien du programme");
  exiger(existsSync(join(donnees, "state.db")), "les données sont restées");
} catch (e) {
  // Lisible depuis la page de la vérification, sans ouvrir le journal du CI.
  console.log(`::error title=Installeur Windows::${(e as Error).message.replace(/\r?\n/g, " ")}`);
  const journal = join(bureau, "cockpit.log");
  if (existsSync(journal)) console.error(readFileSync(journal, "utf8").split("\n").slice(-60).join("\n"));
  throw e;
} finally {
  if (app?.pid && !sortie) spawnSync("taskkill", ["/PID", String(app.pid), "/T", "/F"]);
  await pause(1000);
  rmSync(essai, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
