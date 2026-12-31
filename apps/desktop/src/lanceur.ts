// Le lanceur de HUD quand le programme de bureau ne peut pas tourner (le
// contrôle intelligent des applications de Windows refuse ses fichiers non
// signés) : le service sous Node, caché, puis la fenêtre dans Edge, en mode
// application. Tout passe par des programmes signés : Node, Edge.
//
//   node lanceur.ts           démarre le service s'il ne tourne pas, ouvre la fenêtre
//   node lanceur.ts --quit    arrête le service (il éteint ses agents avant de sortir)
//   node lanceur.ts --quit --si-repos   seulement si aucune session ne travaille ni n'attend l'humain
//                                       (le service en juge lui-même ; sinon, code 3 et rien n'est arrêté)
//   node lanceur.ts --quit --maj        l'arrêt d'une mise à jour : les écrans disent qu'il revient, pas qu'il est en panne
//
// Le raccourci le lance par « conhost --headless » : aucune fenêtre de console.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, statSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fichierApparence } from "../../daemon/src/apparence.ts";
import { dataDir, loadToken, portDuService } from "../../daemon/src/config.ts";
import { APP_ID, decide, type Probe } from "./plan.ts";
import { probe } from "./service.ts";

export type Deps = {
  probe: () => Promise<Probe>;
  /** Lance le service, détaché : il survit au lanceur. */
  startService: () => void;
  /** Ouvre la fenêtre du cockpit. */
  openWindow: (url: string) => void;
  /** Demande au service de s'arrêter ; `false` s'il refuse ; `siRepos` : « occupé » si une session n'est pas au repos. */
  askStop: (siRepos: boolean, maj: boolean) => Promise<boolean | "occupé">;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
};

/** Ce que fait le lanceur, sans rien toucher lui-même : l'essai lui passe des doublures. */
export async function run(argv: string[], port: number, d: Deps, waitMs = 30000): Promise<number> {
  const url = `http://127.0.0.1:${port}/`;
  const until = async (ok: (p: Probe) => boolean): Promise<boolean> => {
    for (let t = 0; t < waitMs; t += 250) {
      if (ok(await d.probe())) return true;
      await d.sleep(250);
    }
    return false;
  };
  const ours = (p: Probe) => decide(p) === "attach";
  if (argv.includes("--quit")) {
    const p = await d.probe();
    if (p === "free") return d.log("lanceur : rien à arrêter"), 0;
    if (!ours(p)) return d.log(`lanceur : le port ${port} n'est pas tenu par notre service, on n'y touche pas`), 1;
    const r = await d.askStop(argv.includes("--si-repos"), argv.includes("--maj"));
    if (r === "occupé") return d.log("lanceur : arrêt refusé, des sessions ne sont pas au repos"), 3;
    if (!r) return d.log("lanceur : le service a refusé l'arrêt"), 1;
    d.log("lanceur : arrêt demandé");
    if (await until((x) => x === "free")) return d.log("lanceur : service arrêté"), 0;
    return d.log("lanceur : le service ne s'est pas arrêté à temps"), 1;
  }
  const what = decide(await d.probe());
  if (what === "elsewhere") return d.log(`lanceur : le port ${port} est pris par autre chose que notre service`), 1;
  if (what === "spawn") {
    d.log("lanceur : lancement du service sur le port " + port);
    d.startService();
    if (!(await until(ours))) return d.log("lanceur : le service ne répond pas"), 1;
  }
  d.openWindow(url);
  return 0;
}

/** Un fichier présent, alias d'exécution du Store compris (un lien que `existsSync` ne suit pas). */
const present = (p: string): boolean => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

/**
 * PowerShell 7, installé à la main ou par le Store (alors un alias d'exécution) :
 * il compile en mémoire, sans écrire de bibliothèque que Windows pourrait refuser.
 */
export function pwsh(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = present): string | null {
  const ici = [env.ProgramFiles, env["ProgramW6432"]].filter((b): b is string => Boolean(b)).map((b) => join(b, "PowerShell", "7", "pwsh.exe"));
  const store = env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "Microsoft", "WindowsApps", "pwsh.exe")] : [];
  return [...ici, ...store].find(exists) ?? null;
}

/**
 * Le veilleur d'icône (icone-fenetre.ps1) : Edge tend à Windows l'icône d'onglet
 * agrandie deux fois, floue dans la barre des tâches ; lui pose celle du .ico, à
 * la taille exacte, et la garde tant que la fenêtre vit. Celle du logo choisi :
 * il relit `reglage` (le fichier où le service le garde) et la reporte aux raccourcis.
 * Il donne aussi à la fenêtre l'identité de HUD : épinglée, c'est HUD qui l'est, pas Edge.
 */
export function veilleur(
  shell: string,
  dir: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  reglage: string = fichierApparence(dataDir()),
): { cmd: string; args: string[]; opts: { detached: boolean; windowsHide: true; stdio: "ignore" } } {
  const script = join(dir, "icone-fenetre.ps1");
  const ico = join(dir, "..", "assets", "icon.ico");
  const inline = join(dir, "..", "assets", "inline", "icon.ico");
  const vbs = join(dir, "icone-cache.vbs");
  // Sous Windows, l'alias d'exécution du Store (`WindowsApps\pwsh.exe`) ignore parfois
  // `CREATE_NO_WINDOW` et ouvre brièvement un Terminal avant `-WindowStyle Hidden`.
  // Passer par `wscript.exe` (binaire GUI signé Microsoft) avec `WshShell.Run(..., 0, False)`
  // applique SW_HIDE dès la création du processus : zéro flash, et `pwsh.exe` survit librement.
  if (platform === "win32" && existsSync(vbs)) {
    const wscript = join(env.WINDIR ?? "C:\\Windows", "System32", "wscript.exe");
    return {
      cmd: wscript,
      args: ["//Nologo", vbs, shell, script, ico, inline, reglage, process.execPath, APP_ID],
      opts: { detached: true, windowsHide: true, stdio: "ignore" },
    };
  }
  return {
    cmd: shell,
    args: ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-File", script, "-Node", process.execPath, "-Identite", APP_ID, "-Ico", ico, "-IcoInline", inline, "-Reglage", reglage],
    opts: { detached: false, windowsHide: true, stdio: "ignore" },
  };
}

/**
 * Sous Windows, encapsule un programme de fond dans `conhost.exe --headless` :
 * le processus reçoit une console invisible qui lui est propre, héritée par
 * tous ses enfants et petits-enfants (claude.exe, relay-mcp, agy.exe, git, hooks)
 * afin qu'aucune fenêtre de Terminal ne surgisse à l'écran.
 */
export function headless(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
  if (platform !== "win32") return { command, args };
  const conhost = join(env.WINDIR ?? "C:\\Windows", "System32", "conhost.exe");
  return { command: conhost, args: ["--headless", command, ...args] };
}

/** Edge, là où Windows l'installe ; sinon le navigateur par défaut. */
export function edge(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): string | null {
  const bases = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter((b): b is string => Boolean(b));
  return bases.map((b) => join(b, "Microsoft", "Edge", "Application", "msedge.exe")).find(exists) ?? null;
}

/**
 * Relancer le service qu'on tient, qui vient de sortir avec `code` ? Oui après une panne (code non nul), trois
 * fois au plus en dix minutes (`morts` : les heures des relances déjà faites) ; jamais après un arrêt demandé
 * (code 0) ni quand il a été tué de l'extérieur (pas de code). Audit du CTO, 22/12.
 */
export function relancer(morts: readonly number[], code: number | null, maintenant: number): boolean {
  if (code === null || code === 0) return false;
  return morts.filter((t) => maintenant - t < 10 * 60_000).length < 3;
}

// ── lancé pour de vrai ──────────────────────────────────────────────────

if (import.meta.main) {
  // L'arrêt vise le service de ce dossier de données, là où il tourne (l'app de bureau a pu prendre un autre port).
  const port = process.argv.includes("--quit") ? portDuService() : Number(process.env.COCKPIT_PORT || 4400);
  const token = loadToken(dataDir());
  const home = join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "HUD");
  const LOG = join(home, "cockpit.log");
  mkdirSync(home, { recursive: true });
  try {
    if (existsSync(LOG) && statSync(LOG).size > 2 * 1024 * 1024) renameSync(LOG, LOG + ".1");
  } catch {
    /* on écrira à la suite */
  }
  const log = (line: string) => {
    try {
      appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
    } catch {
      /* un journal qui ne s'écrit pas n'arrête rien */
    }
  };
  const entry = join(import.meta.dirname, "..", "..", "daemon", "src", "main.ts");
  // Sous Windows, `detached: true` pose CREATE_NEW_CONSOLE, qui fait apparaître brièvement
  // Windows Terminal au lancement. En restant dans le `conhost --headless` du raccourci
  // (`detached: false, windowsHide: true`), le service et tous ses enfants héritent de la
  // console invisible — zéro flash. Le lanceur attend simplement la sortie du service.
  const hold: { child: ReturnType<typeof spawn> | null } = { child: null };
  function startService(): void {
    const win = process.platform === "win32";
    // Sous Windows, `lanceur.ts` tourne déjà dans `conhost --headless` (posé par HUD.lnk) :
    // en laissant `windowsHide: false` sans `detached`, le service et TOUS ses enfants
    // (claude, agy, git, hooks sh/python) héritent de la console invisible — zéro flash.
    const child = spawn(process.execPath, [entry], {
      detached: !win,
      windowsHide: !win,
      stdio: "ignore",
      env: { ...process.env, COCKPIT_PORT: String(port), COCKPIT_LOG: LOG },
    });
    if (win) hold.child = child;
    else child.unref();
  }
  const code = await run(process.argv.slice(2), port, {
    probe: () => probe(port, token),
    startService,
    openWindow: (url) => {
      const e = edge();
      const child = e ? spawn(e, ["--app=" + url], { detached: true, stdio: "ignore" }) : spawn("explorer.exe", [url], { detached: true, stdio: "ignore" });
      child.unref();
      const ps = e ? pwsh() : null;
      if (ps) {
        const v = veilleur(ps, import.meta.dirname);
        // `detached: false` + `windowsHide: true` (CREATE_NO_WINDOW) : l'alias Store
        // `pwsh.exe` démarre vraiment (contrairement à `conhost --headless` avec `detached: true`),
        // survit à la sortie du lanceur et ne fait apparaître aucune fenêtre de console.
        spawn(v.cmd, v.args, v.opts).unref();
      } else if (e) log("lanceur : PowerShell 7 absent, l'icône de la barre des tâches restera celle d'Edge");
    },
    askStop: async (siRepos, maj) => {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/service/stop`, {
          method: "POST",
          headers: { authorization: "Bearer " + token, ...(siRepos || maj ? { "content-type": "application/json" } : {}) },
          ...(siRepos || maj ? { body: JSON.stringify({ ...(siRepos ? { siRepos } : {}), ...(maj ? { maj } : {}) }) } : {}),
          signal: AbortSignal.timeout(5000),
        });
        if (r.status === 409) {
          const actives = ((await r.json().catch(() => ({}))) as { actives?: { title?: string; status?: string }[] }).actives ?? [];
          log(`lanceur : pas au repos : ${actives.map((a) => `${a.title} (${a.status})`).join(", ")}`);
          return "occupé";
        }
        return r.ok;
      } catch {
        return false;
      }
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log,
  });
  // Le lanceur tient le service (Windows) : il attend sa sortie, et le relance s'il est mort d'une panne.
  if (code === 0 && hold.child) {
    const morts: number[] = [];
    for (;;) {
      const c = hold.child;
      const sortie = c.exitCode !== null ? c.exitCode : await new Promise<number | null>((r) => c.once("exit", (x) => r(x)));
      if (!relancer(morts, sortie, Date.now())) {
        if (sortie) log(`lanceur : service sorti (code ${sortie}), pas relancé : trop de pannes en dix minutes, voir service.log`);
        break;
      }
      morts.push(Date.now());
      log(`lanceur : service sorti sur une panne (code ${sortie}), relancé`);
      startService();
    }
  }
  process.exit(code);
}
