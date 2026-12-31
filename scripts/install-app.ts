// Installe l'application fabriquée pour l'utilisateur de cette session Windows, sans droits
// d'administrateur : son dossier sous « Programmes » de l'utilisateur, et deux raccourcis au menu
// Démarrer, « HUD » et « Arrêter HUD ». Ils passent par le lanceur (le service sous Node,
// la fenêtre dans Edge) : le contrôle intelligent des applications de Windows refuse le programme
// de bureau, non signé. « conhost --headless » : aucune fenêtre de console ne s'ouvre.
//   npm run app:install            installe (ou remplace) l'application
//   npm run app:install -- --remove  la retire
// Les données du service (sessions, jeton) et les réglages de la fenêtre ne sont jamais touchés.
//
// L'application s'appelait « Cockpit » jusqu'au 14/12/2026 : une installation sous l'ancien nom
// est arrêtée et retirée (son dossier et ses deux raccourcis), une seule fois, comme la nôtre.
//
// Chaque étape s'écrit dans `install.log` du dossier de données : le 19/12/2026, une
// réinstallation lancée depuis une session de HUD a été annoncée faite alors que rien n'avait
// été remplacé (mesuré le 20/12 : fichiers installés plus vieux que le build). Le journal dit
// où elle s'arrête, et la fin compare les fichiers copiés à ceux du build.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { dataDir, portDuService } from "../apps/daemon/src/config.ts";
import { pluriel } from "../packages/protocol/src/mots.ts";
import { verifierRepos } from "../apps/desktop/src/garde-install.ts";
import { arretDesNotres, echanger, preparer, ranger } from "../apps/desktop/src/remplacer.ts";

const NOM = "HUD";
const retirer = process.argv.includes("--remove");
const forcer = process.argv.includes("--force");

if (process.platform === "darwin") {
  const sourceApp = join(import.meta.dirname, "..", "dist", "app", `${NOM}-darwin-${process.arch}`, `${NOM}.app`);
  const cibleApp = join("/Applications", `${NOM}.app`);
  // Ferme l'app si elle tourne (sans arrêter le service launchd, auquel elle était simplement branchée).
  spawnSync("osascript", ["-e", `tell application "${NOM}" to quit`], { stdio: "ignore", timeout: 10000 });
  await new Promise((r) => setTimeout(r, 800));
  if (existsSync(cibleApp)) rmSync(cibleApp, { recursive: true, force: true });
  if (retirer) {
    console.log(`application retirée de ${cibleApp} (les données du service sont gardées)`);
  } else {
    if (!existsSync(sourceApp)) throw new Error("l'application n'est pas fabriquée : npm run app:build");
    const res = spawnSync("ditto", [sourceApp, cibleApp], { stdio: "inherit" });
    if (res.status !== 0) throw new Error(`échec de la copie vers ${cibleApp}`);
    console.log(`application installée dans ${cibleApp}`);
  }
  process.exit(0);
}

if (process.platform !== "win32") throw new Error("cette installation est prévue pour Windows et macOS");
const local = process.env.LOCALAPPDATA;
if (!local) throw new Error("dossier de l'utilisateur introuvable");
const ANCIEN = "Cockpit";
const source = join(import.meta.dirname, "..", "dist", "app", `${NOM}-win32-x64`);
const cible = join(local, "Programs", NOM);
const menu = join(process.env.APPDATA ?? "", "Microsoft", "Windows", "Start Menu", "Programs");
const raccourcis = (nom: string) => [
  { nom, args: [] as string[], aide: "Piloter ses agents" },
  { nom: `Arrêter ${nom}`, args: ["--quit"], aide: `Arrêter le service de ${nom} et ses agents` },
];
const lanceurDe = (dir: string) => join(dir, "resources", "app", "apps", "desktop", "src", "lanceur.ts");

/** Les raccourcis du menu Démarrer, posés par PowerShell (l'objet de Windows qui sait les écrire). */
function poserRaccourcis(): boolean {
  const q = (x: string) => "'" + x.replace(/'/g, "''") + "'";
  const conhost = join(process.env.WINDIR ?? "C:\\Windows", "System32", "conhost.exe");
  const icone = join(cible, "resources", "app", "apps", "desktop", "assets", "inline", "icon.ico"); // le logo par défaut ; un autre choix est reporté ensuite par le veilleur
  const lignes = ["$w = New-Object -ComObject WScript.Shell"];
  for (const r of raccourcis(NOM)) {
    const args = ["--headless", `"${process.execPath}"`, `"${lanceurDe(cible)}"`, ...r.args].join(" ");
    lignes.push(`$s = $w.CreateShortcut(${q(join(menu, r.nom + ".lnk"))}); $s.TargetPath = ${q(conhost)}; $s.Arguments = ${q(args)}; $s.WorkingDirectory = ${q(cible)}; $s.IconLocation = ${q(icone + ",0")}; $s.WindowStyle = 7; $s.Description = ${q(r.aide)}; $s.Save()`);
  }
  const encoded = Buffer.from(lignes.join("\n"), "utf16le").toString("base64");
  return spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], { stdio: "ignore", windowsHide: true, timeout: 30000 }).status === 0;
}

/** Le dossier de l'application et rien d'autre : son nom, sa place, et notre programme dedans (ou vide). */
function estLeNotre(dir: string, nom: string): boolean {
  if (basename(dir) !== nom || basename(dirname(dir)) !== "Programs") return false;
  return !existsSync(dir) || existsSync(join(dir, `${nom}.exe`)) || readdirSync(dir).length === 0;
}

/**
 * Arrête une installation (son service par son lanceur, puis son programme) ; `retrait` : la retire aussi, avec ses
 * raccourcis. `siRepos` : le service juge lui-même, au moment de s'arrêter, qu'aucune session ne travaille ni
 * n'attend l'humain ; s'il refuse, rien n'est arrêté et `false` revient (audit du CTO, 22/12 : un tour pouvait
 * partir entre le contrôle du repos et l'arrêt). Sans retrait, c'est une mise à jour : le service le dit aux écrans.
 */
async function arreter(dir: string, nom: string, retrait: boolean, siRepos = false): Promise<boolean> {
  const exe = join(dir, `${nom}.exe`);
  if (!existsSync(exe)) return true;
  // Une application en marche tient ses fichiers : on lui demande de s'arrêter, service compris —
  // le service lancé par le lanceur d'abord, puis le programme de bureau s'il tourne encore.
  if (existsSync(lanceurDe(dir))) {
    const q = spawnSync(process.execPath, [lanceurDe(dir), "--quit", ...(siRepos ? ["--si-repos"] : []), ...(retrait ? [] : ["--maj"])], { stdio: "ignore", windowsHide: true, timeout: 40000 });
    if (siRepos && q.status === 3) return false;
  }
  spawnSync(exe, ["--quit"], { stdio: "ignore", windowsHide: true, timeout: 20000 });
  // Le veilleur d'icône (icone-fenetre.ps1) et tout lanceur résiduel tiennent un verrou sur le dossier tant que la fenêtre Edge est ouverte.
  spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", arretDesNotres(dir)], { stdio: "ignore", windowsHide: true, timeout: 20000 });
  await new Promise((r) => setTimeout(r, 400));
  for (let i = 0; i < 40; i++) {
    const vivants = execFileSync("tasklist", ["/FI", `IMAGENAME eq ${nom}.exe`, "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true });
    if (!vivants.includes(`${nom}.exe`)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  if (retrait) {
    for (const r of raccourcis(nom)) rmSync(join(menu, r.nom + ".lnk"), { force: true });
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  return true;
}

const donnees = dataDir();
mkdirSync(donnees, { recursive: true });
const journal = (m: string) => {
  try {
    appendFileSync(join(donnees, "install.log"), `${new Date().toISOString()} [${process.pid}] ${m}\n`, "utf8");
  } catch {
    /* le journal ne bloque jamais l'installation */
  }
};
process.on("exit", (code) => journal(`fin, code ${code}`));
journal(`début : ${retirer ? "retrait" : "installation"}${forcer ? " (--force)" : ""}, source ${source}`);
if (!estLeNotre(cible, NOM)) {
  journal("refus : la cible n'est pas l'application");
  throw new Error(`${cible} existe et n'est pas l'application : on n'y touche pas`);
}
const jetonF = join(donnees, "token");
const jeton = existsSync(jetonF) ? readFileSync(jetonF, "utf8").trim() : "";
const port = portDuService(donnees); // le port réellement ouvert par le service, pas seulement 4400
const repos = await verifierRepos({ dbPath: join(donnees, "state.db"), port, token: jeton, force: forcer });
if (!repos.ok) {
  journal(`refus : ${repos.message}`);
  console.error(repos.message);
  process.exit(1);
}
if (repos.actives.length && forcer) {
  console.warn(`attention : --force passé avec ${pluriel(repos.actives.length, "session")} non au repos`);
}
// La nouvelle d'abord, copiée à côté et vérifiée, pendant que l'ancienne tourne : sans build ou sans place, rien ne s'arrête.
if (!retirer) {
  try {
    preparer(source, cible, `${NOM}.exe`);
    journal("nouvelle application copiée à côté, identique au build");
  } catch (e) {
    journal(`refus : ${(e as Error).message}`);
    throw e;
  }
}
const ancienne = join(local, "Programs", ANCIEN);
if (existsSync(join(ancienne, `${ANCIEN}.exe`)) && estLeNotre(ancienne, ANCIEN)) {
  await arreter(ancienne, ANCIEN, true);
  console.log(`ancienne installation « ${ANCIEN} » arrêtée et retirée, raccourcis compris`);
}
journal("arrêt de l'installation en place");
if (!(await arreter(cible, NOM, retirer, !forcer))) {
  journal("refus : une session s'est mise au travail juste avant l'arrêt ; le service a refusé, rien n'est touché");
  ranger(cible);
  console.error("installation refusée : une session s'est mise au travail juste avant l'arrêt ; rien n'a été touché");
  process.exit(1);
}
journal("installation en place arrêtée");

if (retirer) {
  console.log(`application retirée de ${cible} (les données du service sont gardées)`);
} else {
  try {
    await echanger(cible, `${NOM}.exe`);
  } catch (e) {
    journal(`ÉCHEC : ${(e as Error).message}`);
    throw e;
  }
  // La preuve : les sources du service installées sont celles du build.
  const temoin = join("resources", "app", "apps", "daemon", "src", "server.ts");
  const pareil = existsSync(join(cible, temoin)) && readFileSync(join(cible, temoin)).equals(readFileSync(join(source, temoin)));
  journal(pareil ? "copie faite, sources du service identiques au build" : "ÉCHEC : sources du service installées différentes du build");
  if (!pareil) {
    console.error(`la copie n'a pas remplacé ${temoin} : installation à refaire`);
    process.exit(1);
  }
  if (!ranger(cible)) journal("l'ancienne application est encore tenue par un programme : elle partira à la prochaine installation");
  const ok = poserRaccourcis();
  console.log(`application installée dans ${cible}`);
  console.log(ok ? `raccourcis « ${NOM} » et « Arrêter ${NOM} » posés au menu Démarrer` : `raccourcis non posés : lance « node ${lanceurDe(cible)} » à la main`);
}
