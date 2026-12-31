// Le lanceur : le service sous Node s'il ne tourne pas, la fenêtre dans Edge ; l'arrêt sur demande.
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { edge, headless, pwsh, relancer, run, veilleur, type Deps } from "../src/lanceur.ts";
import type { Probe } from "../src/plan.ts";

/** Une machine jouée : ce que dit le port, au fil des appels, et ce que le lanceur a fait. */
function machine(states: Probe[], stopOk: boolean | "occupé" = true) {
  const did: string[] = [];
  let i = 0;
  const d: Deps = {
    probe: async () => states[Math.min(i++, states.length - 1)]!,
    startService: () => void did.push("service"),
    openWindow: (url) => void did.push("fenêtre " + url),
    askStop: async (siRepos) => (did.push(siRepos ? "arrêt si repos" : "arrêt"), stopOk),
    sleep: async () => {},
    log: () => {},
  };
  return { d, did };
}
const OURS: Probe = { cockpit: true, ours: true };
const OTHER: Probe = { cockpit: true, ours: false };

test("rien ne tourne : le service démarre, puis la fenêtre s'ouvre une fois qu'il répond", async () => {
  const m = machine(["free", "free", "free", OURS]);
  assert.equal(await run([], 4400, m.d), 0);
  assert.deepEqual(m.did, ["service", "fenêtre http://127.0.0.1:4400/"]);
});

test("le service tourne déjà : seulement la fenêtre, jamais un second service", async () => {
  const m = machine([OURS]);
  assert.equal(await run([], 4400, m.d), 0);
  assert.deepEqual(m.did, ["fenêtre http://127.0.0.1:4400/"]);
});

test("le port est pris par autre chose, ou le service ne répond pas : rien d'ouvert, une erreur", async () => {
  for (const other of ["busy", OTHER] as Probe[]) {
    const m = machine([other]);
    assert.equal(await run([], 4400, m.d), 1);
    assert.deepEqual(m.did, []);
  }
  const m = machine(["free"]);
  assert.equal(await run([], 4400, m.d, 1000), 1);
  assert.deepEqual(m.did, ["service"]);
});

test("arrêter : seulement notre cockpit, et on attend qu'il soit parti", async () => {
  const m = machine([OURS, OURS, "free"]);
  assert.equal(await run(["--quit"], 4400, m.d), 0);
  assert.deepEqual(m.did, ["arrêt"]);
  const rien = machine(["free"]);
  assert.equal(await run(["--quit"], 4400, rien.d), 0);
  assert.deepEqual(rien.did, []);
  const autre = machine([OTHER]);
  assert.equal(await run(["--quit"], 4400, autre.d), 1);
  assert.deepEqual(autre.did, []);
  const refus = machine([OURS], false);
  assert.equal(await run(["--quit"], 4400, refus.d), 1);
  const lent = machine([OURS]);
  assert.equal(await run(["--quit"], 4400, lent.d, 1000), 1);
});

test("arrêter si au repos : le service refuse s'il travaille, le lanceur le dit par son code (3)", async () => {
  const occupe = machine([OURS], "occupé");
  assert.equal(await run(["--quit", "--si-repos"], 4400, occupe.d), 3);
  assert.deepEqual(occupe.did, ["arrêt si repos"]);
  const libre = machine([OURS, "free"]);
  assert.equal(await run(["--quit", "--si-repos"], 4400, libre.d), 0);
  assert.deepEqual(libre.did, ["arrêt si repos"]);
});

test("Edge se trouve là où Windows l'installe ; absent, le navigateur par défaut", () => {
  const env = { "ProgramFiles(x86)": "C:/PF86", ProgramFiles: "C:/PF", LOCALAPPDATA: "C:/L" };
  const at = (p: string) => p.split(/[\\/]/).slice(0, 2).join("/");
  assert.match(edge(env, (p) => at(p) === "C:/PF")!,/^C:[\\/]PF[\\/]Microsoft[\\/]Edge[\\/]Application[\\/]msedge\.exe$/);
  assert.equal(edge(env, () => false), null);
});

test("PowerShell 7 se trouve là où il s'installe ; absent, pas de veilleur", () => {
  const env = { ProgramFiles: "C:\\PF", LOCALAPPDATA: "C:\\L" };
  assert.equal(pwsh(env, (p) => p === join("C:\\PF", "PowerShell", "7", "pwsh.exe")), join("C:\\PF", "PowerShell", "7", "pwsh.exe"));
  assert.equal(pwsh(env, () => false), null);
  // installé par le Store : l'alias d'exécution (le cas du poste de l'humain)
  const alias = join("C:\\L", "Microsoft", "WindowsApps", "pwsh.exe");
  assert.equal(pwsh(env, (p) => p === alias), alias);
});

test("sur ce poste, PowerShell 7 est trouvé tel qu'il est installé", { skip: process.platform !== "win32" }, () => {
  assert.notEqual(pwsh(), null);
});

test("le veilleur d'icône est livré avec le lanceur et pose le .ico de l'application, caché via wscript sous Windows", () => {
  const src = join(import.meta.dirname, "..", "src");
  const v = veilleur("pwsh.exe", src, { WINDIR: "C:\\Windows" }, "win32");
  assert.equal(v.cmd, join("C:\\Windows", "System32", "wscript.exe"));
  const [nologo, vbs, shell, script, ico] = v.args;
  assert.equal(nologo, "//Nologo");
  assert.equal(shell, "pwsh.exe");
  assert.ok(existsSync(vbs!), vbs);
  assert.ok(existsSync(script!), script);
  assert.ok(existsSync(ico!), ico);
  assert.deepEqual(v.opts, { detached: true, windowsHide: true, stdio: "ignore" });
  const texte = readFileSync(script!, "utf8");
  assert.match(texte, /SM_CXICON/); // la taille que Windows attend, pas une taille figée
  assert.ok(texte.includes("Local\\HUD-icone-fenetre")); // un seul veilleur à la fois
  assert.match(texte, /Chrome_WidgetWin_1/); // seulement les fenêtres d'Edge titrées HUD
});

test("headless encapsule le service dans conhost --headless sous Windows et laisse tel quel ailleurs", () => {
  const win = headless("C:\\Node\\node.exe", ["main.ts"], { WINDIR: "C:\\Windows" }, "win32");
  assert.equal(win.command, join("C:\\Windows", "System32", "conhost.exe"));
  assert.deepEqual(win.args, ["--headless", "C:\\Node\\node.exe", "main.ts"]);
  const mac = headless("/usr/local/bin/node", ["main.ts"], {}, "darwin");
  assert.equal(mac.command, "/usr/local/bin/node");
  assert.deepEqual(mac.args, ["main.ts"]);
});

// Audit du CTO, 22/12 : un service mort d'une panne restait mort, avec tous ses agents.
test("le service mort d'une panne est relancé, trois fois au plus en dix minutes ; un arrêt demandé ne l'est jamais", () => {
  const min = 60_000;
  assert.equal(relancer([], 70, 0), true);
  assert.equal(relancer([], 1, 0), true);
  assert.equal(relancer([], 0, 0), false); // arrêt demandé (« Arrêter HUD », installation)
  assert.equal(relancer([], null, 0), false); // tué de l'extérieur : on n'insiste pas
  assert.equal(relancer([0, 2 * min, 4 * min], 70, 5 * min), false);
  assert.equal(relancer([0, 2 * min, 4 * min], 70, 11 * min), true); // la plus ancienne est sortie de la fenêtre
});

test("« --quit --maj » dit au service que l'arrêt est celui d'une mise à jour ; sans lui, non", async () => {
  for (const [argv, attendu] of [[["--quit"], false], [["--quit", "--si-repos", "--maj"], true]] as const) {
    const { d } = machine([OURS, "free"]);
    const dits: boolean[] = [];
    d.askStop = async (_siRepos, maj) => (dits.push(maj), true);
    await run([...argv], 4400, d);
    assert.deepEqual(dits, [attendu], argv.join(" "));
  }
});
