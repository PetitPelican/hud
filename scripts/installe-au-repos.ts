// Installe l'application fabriquée dès que HUD est au repos, puis relance HUD.
//   node scripts/installe-au-repos.ts            attend, installe (install-app.ts), relance
//   node scripts/installe-au-repos.ts --essai    attend et dit ce qu'il ferait, sans rien installer
//   --avant-relance=<f>  un programme Node à lancer une fois installé, service arrêté, avant de relancer HUD (réparer la base)
//   --calme=<s> --pas=<s> --max=<h>              calme continu exigé (120 s), relecture (15 s), abandon (12 h)
//
// L'installation arrête le service, donc toutes les sessions : on ne la lance jamais pendant qu'une
// session travaille ou attend l'humain. Ce programme doit tourner HORS de HUD (tâche planifiée de
// Windows) : lancé depuis une session, il serait arrêté avec le service qu'il remplace.
// Le chemin de l'application, la garde du repos et le journal (`install.log`) sont ceux de
// install-app.ts, qui revérifie le repos juste avant d'arrêter quoi que ce soit.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, portDuService } from "../apps/daemon/src/config.ts";
import { attendreRepos, verifierRepos } from "../apps/desktop/src/garde-install.ts";

const essai = process.argv.includes("--essai");
const opt = (nom: string, defaut: number) => {
  const a = process.argv.find((x) => x.startsWith(`--${nom}=`));
  const v = a ? Number(a.slice(nom.length + 3)) : defaut;
  if (!Number.isFinite(v) || v <= 0) throw new Error(`--${nom} invalide`);
  return v;
};
const calmeMs = opt("calme", 120) * 1000;
const pasMs = opt("pas", 15) * 1000;
const maxMs = opt("max", 12) * 3600 * 1000;

const donnees = dataDir();
mkdirSync(donnees, { recursive: true });
const journal = (m: string) => {
  const l = `${new Date().toISOString()} [${process.pid}] attente${essai ? " (essai)" : ""} : ${m}`;
  console.log(l);
  try {
    appendFileSync(join(donnees, "install.log"), l + "\n", "utf8");
  } catch {
    /* le journal ne bloque rien */
  }
};

// Une seule attente à la fois : deux installations croisées se marcheraient dessus.
const verrou = join(donnees, "install-attente.pid");
if (existsSync(verrou)) {
  const autre = Number(readFileSync(verrou, "utf8"));
  let vivant = false;
  try {
    process.kill(autre, 0);
    vivant = true;
  } catch {
    /* processus disparu : verrou orphelin */
  }
  if (vivant) {
    journal(`refus : une attente tourne déjà (processus ${autre})`);
    process.exit(1);
  }
}
writeFileSync(verrou, String(process.pid), { flag: "w" });
process.on("exit", () => rmSync(verrou, { force: true }));

const jetonF = join(donnees, "token");
const port = portDuService(donnees); // celui que le service a vraiment ouvert
journal(`début, port ${port}, calme ${calmeMs / 1000} s, relecture ${pasMs / 1000} s, abandon après ${maxMs / 3600000} h`);
const verdict = await attendreRepos({
  verifier: () => verifierRepos({ dbPath: join(donnees, "state.db"), port, token: process.env.COCKPIT_TOKEN || (existsSync(jetonF) ? readFileSync(jetonF, "utf8").trim() : "") }),
  calmeMs,
  pasMs,
  maxMs,
  log: journal,
});
if (verdict === "délai") {
  journal("abandon : HUD n'a jamais été au repos assez longtemps ; rien n'est installé");
  process.exit(2);
}
if (essai) {
  journal("au repos : ici, l'installation serait lancée, puis HUD relancé");
  process.exit(0);
}

journal("au repos : installation");
const install = spawnSync(process.execPath, [join(import.meta.dirname, "install-app.ts")], { encoding: "utf8", windowsHide: true, timeout: 10 * 60 * 1000 });
journal(`installation finie, code ${install.status}${install.stderr ? " — " + install.stderr.trim().split("\n").slice(-3).join(" | ") : ""}`);

// Relance comme un clic sur l'icône : le raccourci du menu Démarrer, ouvert par l'explorateur, hors
// de ce processus. Seulement si le service ne répond plus (installation faite, ou arrêt suivi d'un
// échec) : si l'installation a refusé avant d'arrêter, HUD tourne encore et on n'ouvre rien.
const repond = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
const lnk = join(process.env.APPDATA ?? "", "Microsoft", "Windows", "Start Menu", "Programs", "HUD.lnk");
if (repond) journal("le service répond encore : HUD n'est pas relancé");
else if (existsSync(lnk)) {
  const reparation = process.argv.find((x) => x.startsWith("--avant-relance="))?.slice("--avant-relance=".length);
  if (reparation && install.status === 0) {
    const f = spawnSync(process.execPath, [reparation, join(donnees, "state.db"), "--go"], { encoding: "utf8", windowsHide: true, timeout: 60_000 });
    journal(`avant la relance, code ${f.status} : ${`${f.stdout ?? ""}${f.stderr ?? ""}`.trim().split(/\r?\n/).join(" | ")}`);
  }
  spawn("explorer.exe", [lnk], { detached: true, stdio: "ignore" }).unref();
  journal("HUD relancé par son raccourci");
} else journal("raccourci HUD absent : HUD n'est pas relancé");
process.exit(install.status === 0 ? 0 : 1);
