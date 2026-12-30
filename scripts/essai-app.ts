// L'application fabriquée démarre-t-elle pour de vrai ?   npm run app:essai   (après npm run app:build)
// Les essais tournent sur les sources ; ici c'est le programme livré, avec ses seules dépendances recopiées : son
// service se lance, répond, sert chaque fichier de l'écran, ouvre un terminal, puis s'arrête proprement.
// Tout se passe dans un dossier temporaire et sur un port libre : jamais les données ni le port du HUD installé.
import { fork, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, launch, waitReady, type Launched } from "../apps/desktop/src/service.ts";

const racine = join(import.meta.dirname, "..");
const mac = process.platform === "darwin";
const dossier = join(racine, "dist", "app", `HUD-${process.platform}-${process.arch}`);
const programme = mac ? join(dossier, "HUD.app", "Contents", "MacOS", "HUD") : join(dossier, process.platform === "win32" ? "HUD.exe" : "HUD");
const app = mac ? join(dossier, "HUD.app", "Contents", "Resources", "app") : join(dossier, "resources", "app");
if (!existsSync(programme)) throw new Error("l'application n'est pas fabriquée : npm run app:build");

const exiger = (vrai: boolean, quoi: string) => {
  if (!vrai) throw new Error("ÉCHEC : " + quoi);
  console.log("bon : " + quoi);
};

const essai = mkdtempSync(join(tmpdir(), "hud-essai-app-"));
const maison = join(essai, "maison");
mkdirSync(maison);
const jeton = randomBytes(24).toString("hex");
// Rien de la machine : ni réglages HUD hérités, ni dossier personnel, ni agents ouverts ailleurs.
const herite = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(COCKPIT_|CLAUDE|ANTHROPIC_)/i.test(k)));
const env = { ...herite, ELECTRON_RUN_AS_NODE: "1", HOME: maison, USERPROFILE: maison, COCKPIT_HOME: join(essai, "donnees"), COCKPIT_ROOTS: essai, COCKPIT_TOKEN: jeton, COCKPIT_SUIVI: "0", COCKPIT_KEEP_AWAKE: "0" };
mkdirSync(env.COCKPIT_HOME);

const journal: string[] = [];
const port = await freePort();
let service: Launched | undefined;
try {
  service = launch({
    entry: join(app, "apps", "daemon", "src", "main.ts"),
    port,
    env,
    log: (l) => journal.push(l),
    start: ((entree: string, args: string[], o: object) => fork(entree, args, { ...o, execPath: programme, execArgv: [] })) as typeof fork,
  });
  await waitReady(port, service, 60_000);
  const base = `http://127.0.0.1:${port}`;
  const lire = (chemin: string, avecJeton = false) => fetch(base + chemin, { headers: avecJeton ? { authorization: "Bearer " + jeton } : {}, signal: AbortSignal.timeout(10_000) });

  const attendue = JSON.parse(readFileSync(join(racine, "package.json"), "utf8")).version as string;
  const sante = (await (await lire("/api/health")).json()) as { version?: string };
  exiger(sante.version === attendue, `le service répond, en version ${attendue} (il dit ${sante.version})`);
  exiger((await lire("/api/sessions")).status === 401, "sans jeton, il refuse");
  exiger((await lire("/api/sessions", true)).status === 200, "avec le jeton, il ouvre sa base neuve");

  const page = await (await lire("/")).text();
  const fichiers = [...page.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]!);
  exiger(fichiers.some((f) => f.endsWith(".js")) && fichiers.some((f) => f.endsWith(".css")), "l'écran est embarqué");
  for (const f of fichiers) {
    const r = await lire(f);
    // Un fichier absent rend la page d'accueil, en 200 : c'est le type qui le trahit.
    const type = r.headers.get("content-type") ?? "";
    exiger(r.status === 200 && !type.includes("text/html"), `${f} (${type})`);
  }

  // Le terminal intégré tient à une pièce compilée pour chaque système : elle se charge et rend ce qu'on lui demande.
  const terminal = spawnSync(
    programme,
    ["-e", `const p = require("node-pty").spawn(${JSON.stringify(process.platform === "win32" ? "cmd.exe" : "/bin/sh")}, ${JSON.stringify(process.platform === "win32" ? ["/c", "echo terminal-ouvert"] : ["-c", "echo terminal-ouvert"])}, {}); let t = ""; p.onData((d) => (t += d)); p.onExit(() => setTimeout(() => { console.log(t); process.exit(t.includes("terminal-ouvert") ? 0 : 1); }, 200));`],
    { cwd: app, env, encoding: "utf8", timeout: 30_000, windowsHide: true },
  );
  exiger(terminal.status === 0, "le terminal intégré s'ouvre" + (terminal.status === 0 ? "" : ` : ${terminal.error?.message ?? ""} ${terminal.stderr} ${terminal.stdout}`));

  await service.stop(25_000);
  exiger((await service.exited) === 0, "il s'arrête proprement");
} catch (e) {
  console.error(journal.join("\n"));
  // « UNKNOWN » au lancement : Windows a refusé le programme lui-même, il n'a rien exécuté.
  if (process.platform === "win32" && (e as { code?: string }).code === "UNKNOWN")
    throw new Error("Windows refuse de lancer ce programme neuf et non signé (contrôle intelligent des applications) : l'essai n'a rien mesuré, à rejouer quand Windows l'aura reconnu", { cause: e });
  throw e;
} finally {
  await service?.stop();
  rmSync(essai, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
