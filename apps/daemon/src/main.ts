// Le point d'entrée du service : `node apps/daemon/src/main.ts`.
import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { ecouterReveil, priseReveil } from "./reveil.ts";
import { join } from "node:path";
import { discoverClaudeConfigDirs, AccountProfileStore, accountsOf } from "./accountProfiles.ts";
import { Awake } from "./awake.ts";
import { preparateur } from "./compte-partage.ts";
import { fichierPort, loadConfig } from "./config.ts";
import { garderLeService } from "./garde-service.ts";
import { versionPrise } from "./version-chargee.ts";
import { enfantsSansDossierCourant } from "./programmes.ts";
import { buildServer, providers } from "./server.ts";
import { SessionManager } from "./sessions.ts";
import { Store } from "./store.ts";
import { Suivi } from "./suivi.ts";

// Avant tout lancement : aucun programme ne se cherche dans le dossier d'une session (Windows).
enfantsSansDossierCourant();
const config = loadConfig();
// Le journal : celui du lanceur s'il en donne un, sinon `service.log` du dossier de données. Un service lancé
// caché ne meurt plus sans une ligne (audit du CTO, 22/12).
const logFile = process.env.COCKPIT_LOG || join(config.dataDir, "service.log");
const log = (line: string) => {
  console.log(line);
  try {
    appendFileSync(logFile, `${new Date().toISOString()} service : ${line}\n`);
  } catch {
    /* un journal qui ne s'écrit pas n'arrête pas le service */
  }
};
garderLeService({ log, arreter: (code) => void stop(code) });

const store = new Store(join(config.dataDir, "state.db"), log);
store.preparerIndex();
// COCKPIT_QUESTION_DEFER_S : secondes avant qu'une question sans réponse se mette de côté (0 : jamais ; défaut 5 min).
const deferS = process.env.COCKPIT_QUESTION_DEFER_S;
if (deferS !== undefined && !/^\d+$/.test(deferS)) throw new Error(`COCKPIT_QUESTION_DEFER_S doit être un nombre entier de secondes, pas « ${deferS} »`);
// COCKPIT_TURN_SILENCE_S : silence de l'agent pendant un tour avant que HUD l'interrompe (0 : jamais ; défaut 30 min).
const silenceS = process.env.COCKPIT_TURN_SILENCE_S;
if (silenceS !== undefined && !/^\d+$/.test(silenceS)) throw new Error(`COCKPIT_TURN_SILENCE_S doit être un nombre entier de secondes, pas « ${silenceS} »`);
const otherProjectsDirs = () => discoverClaudeConfigDirs().flatMap((p) => (p.configDir ? [join(p.configDir, "projects")] : []));
const comptes = new AccountProfileStore(config.dataDir);
const manager = new SessionManager(store, {
  account: accountsOf(comptes),
  compteActif: () => comptes.envFor("claude").CLAUDE_CONFIG_DIR,
  preparerCompte: preparateur(comptes, config.dataDir, log),
  otherProjectsDirs,
  versionPrise,
  roots: config.roots,
  attachmentsDir: join(config.dataDir, "attachments"),
  worktreesDir: join(config.dataDir, "worktrees"),
  chatsDir: join(config.dataDir, "conversations"),
  opencodeDir: join(config.dataDir, "opencode"),
  opencodeEnv: process.env,
  filesDir: join(config.dataDir, "files"),
  handoffDir: join(config.dataDir, "handoffs"),
  liveFile: join(config.dataDir, "live.json"),
  ...(process.env.COCKPIT_BRANCH_PREFIX ? { branchPrefix: process.env.COCKPIT_BRANCH_PREFIX } : {}),
  ...(deferS !== undefined ? { questionDeferMs: Number(deferS) * 1000 } : {}),
  ...(silenceS !== undefined ? { turnSilenceMs: Number(silenceS) * 1000 } : {}),
});
// L'arrêt demandé par le lanceur passe par le même chemin que les autres.
const app = await buildServer({ config, manager, onStop: () => void stop() });
// La machine ne se met pas en veille au milieu d'un tour (COCKPIT_KEEP_AWAKE=0 pour s'en passer).
const awake = process.env.COCKPIT_KEEP_AWAKE === "0" ? null : new Awake();
if (awake) manager.on("session", (s: { id: string; status: string }) => awake.note(s.id, s.status));

/** Le fichier du port n'est retiré que s'il dit encore le nôtre. */
function oublierPort(): void {
  try {
    const ouvert = (app.server.address() as { port: number } | null)?.port;
    if (ouvert && readFileSync(fichierPort(config.dataDir), "utf8").trim() === String(ouvert)) rmSync(fichierPort(config.dataDir), { force: true });
  } catch {
    /* absent : rien à retirer */
  }
}

// Les agents ouverts dans un terminal, pilotés par l'app Claude : HUD les suit et leur écrit là-bas (COCKPIT_SUIVI=0 pour s'en passer).
const suivi = process.env.COCKPIT_SUIVI === "0" ? null : new Suivi(manager, process.env.COCKPIT_SUIVI_DIR ? { configDirs: () => [process.env.COCKPIT_SUIVI_DIR!] } : {});

let stopping = false;
let reveil: Server | undefined;
async function stop(code = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  manager.garderActifs();
  // Un arrêt qui bloque ne retient pas le service indéfiniment (audit du CTO, 22/12).
  setTimeout(() => process.exit(code || 1), 20_000).unref();
  try {
    awake?.release();
    suivi?.stop();
    reveil?.close(); // sa prise s'efface avec lui
    oublierPort();
    await app.close();
    await manager.shutdown();
    store.close();
  } catch (e) {
    log(`arrêt incomplet : ${(e as Error).message}`);
  }
  process.exit(code);
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
// Lancé par l'application de bureau : elle demande l'arrêt par ce canal (Windows n'a pas de
// signal pour ça), et si elle disparaît le service s'arrête aussi — jamais d'agent orphelin.
if (process.send) {
  process.on("message", (m) => {
    if (m === "stop") void stop();
  });
  process.on("disconnect", () => void stop());
}

await app.listen({ host: config.host, port: config.port });
const shown = config.host === "0.0.0.0" || config.host === "::" ? "localhost" : config.host;
// Les agents joignent le relais sur la machine même, au port réellement ouvert.
const port = (app.server.address() as { port: number } | null)?.port ?? config.port;
const near = config.host === "0.0.0.0" || config.host === "::" ? "127.0.0.1" : config.host.includes(":") ? `[${config.host}]` : config.host;
manager.setRelay(`http://${near}:${port}`, config.token);
// Le port réellement ouvert, pour l'installation et le lanceur (l'app de bureau peut en avoir pris un autre que 4400).
try {
  writeFileSync(fichierPort(config.dataDir), String(port));
} catch (e) {
  log(`port non écrit : ${(e as Error).message}`);
}
// Avant de rouvrir quoi que ce soit : savoir quels agents sont déjà ouverts dans un terminal.
suivi?.start();
manager.preloadHistory();
// Les messages restés en file au dernier arrêt repartent, maintenant que le relais est posé.
// Ceux qui tournaient reviennent dans l'app Claude sans attendre un message (lu avant la reprise des files). Sous
// Windows ils ne s'ouvrent que dans HUD, qui les réveille au message suivant : les rouvrir tous chargerait le poste pour rien.
if (process.platform !== "win32") void manager.relancerActifs();
manager.resumeQueues();
// La voie du harnais pour réveiller un agent Antigravity au repos. Sans elle, le reste du service marche.
if (process.platform !== "win32") {
  ecouterReveil(priseReveil(config.dataDir), (dossier, numero) => manager.reveiller(dossier, numero)).then(
    (s) => (reveil = s),
    (e) => log(`réveil non ouvert : ${(e as Error).message}`),
  );
}
log(`agent-cockpit : http://${shown}:${config.port}`);
log(`  écran      : ${config.webDir ?? "pas construit (npm run build)"}`);
log(`  dossiers   : ${config.roots.join(", ")}`);
for (const p of providers()) log(`  ${p.name.padEnd(11)}: ${p.available ? "prêt" : "indisponible — " + p.reason}`);
log(`  jeton      : dans ${join(config.dataDir, "token")} (ou la variable COCKPIT_TOKEN)`);
