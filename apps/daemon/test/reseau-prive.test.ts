// Le réseau privé avec un faux programme : aucun téléchargement, aucune connexion.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { listerProgrammes, nettoyerRestes, ReseauPrive, type OptionsReseau } from "../src/reseau-prive.ts";
import { VERSION } from "../src/reseau-paquet.ts";

const racine = mkdtempSync(join(tmpdir(), "hud-reseau-"));
const FAUX = join(import.meta.dirname, "fixtures", "faux-tailscale.mjs");
const ouverts: ReseauPrive[] = [];
after(async () => {
  await Promise.all(ouverts.map((r) => r.eteindre()));
  rmSync(racine, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

let n = 0;
function monter(etat: Record<string, unknown> = {}, options: Partial<OptionsReseau> = {}) {
  const dossier = join(racine, `r${++n}`);
  const fichier = join(racine, `etat${n}.json`);
  writeFileSync(fichier, JSON.stringify(etat));
  const poser = (c: Record<string, unknown>) => writeFileSync(fichier, JSON.stringify({ ...JSON.parse(readFileSync(fichier, "utf8")), ...c }));
  let demandes = 0;
  const r = new ReseauPrive({
    dossier,
    portHud: () => 4400,
    plateforme: "win32",
    pas: 30,
    installe: () => null,
    outils: async () => (demandes++, { daemon: [process.execPath, FAUX, "daemon", fichier], cli: [process.execPath, FAUX, "cli", fichier] }),
    ...options,
  });
  ouverts.push(r);
  const appels = () => (existsSync(fichier + ".appels") ? readFileSync(fichier + ".appels", "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]) : []);
  const pids = () => (existsSync(fichier + ".pids") ? [...readFileSync(fichier + ".pids", "utf8").matchAll(/\d+/g)].map((m) => Number(m[0])) : []);
  return { r, dossier, fichier, poser, appels, pids, demandes: () => demandes };
}

const vivant = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function jusqua(vrai: () => boolean, quoi: string, delai = 8000) {
  const fin = Date.now() + delai;
  while (!vrai()) {
    if (Date.now() > fin) assert.fail(`jamais : ${quoi}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const phase = (r: ReseauPrive, p: string) => jusqua(() => r.etat().phase === p, `phase ${p} (reste ${r.etat().phase} ${r.etat().message ?? ""})`);

test("éteint par défaut : rien n'est préparé ni lancé avant le clic", async () => {
  const m = monter();
  assert.deepEqual(m.r.etat(), { plateforme: "windows", portHud: 4400, version: VERSION, phase: "eteint" });
  assert.deepEqual(await m.r.passage(), { type: "ferme" });
  assert.equal(m.demandes(), 0);
  assert.equal(existsSync(m.dossier), false);
});

test("hors Windows, pas d'interrupteur, et le relais suit les routes du poste", async () => {
  const m = monter({}, { plateforme: "darwin" });
  assert.equal(m.r.etat().plateforme, "autre");
  assert.throws(() => m.r.allumer(), /que sous Windows/);
  assert.deepEqual(await m.r.passage(), { type: "direct" });
  await assert.rejects(m.r.enLigne("bureau.essai.ts.net"), /aucun réseau privé/);
});

test("lien, puis relié : réglages blindés dans la commande, lien jamais écrit, tout s'arrête à l'extinction", async () => {
  const m = monter();
  m.r.allumer();
  await phase(m.r, "lien");
  assert.match(m.r.etat().lien!, /secret-de-connexion/);
  m.poser({ autorise: true });
  await phase(m.r, "relie");
  assert.equal(m.r.etat().lien, undefined);
  assert.match(m.r.etat().nom!, /^hud-pc-[0-9a-f]{4}$/);
  assert.equal((await m.r.passage()).type, "mandataire");

  const daemon = m.appels().find((a) => a[0] === "daemon")!;
  for (const attendu of ["--windows-mode=dev", "--tun=userspace-networking", "--port=0", "--no-logs-no-support"]) assert.ok(daemon.includes(attendu), attendu);
  assert.ok(daemon.filter((a) => /(socks5-server|http-proxy-listen)=127\.0\.0\.1:\d+$/.test(a)).length === 2);
  const login = m.appels().find((a) => a[0] === "login")!;
  assert.deepEqual(login.slice(1, 3), ["--shields-up=true", "--accept-routes=false"]);
  assert.match(login[3]!, /^--hostname=hud-pc-/);
  assert.ok(!m.appels().flat().some((a) => a.includes("unattended") || a.includes("auth-key")));
  for (const f of readdirSync(m.dossier, { recursive: true, withFileTypes: true })) if (f.isFile()) assert.ok(!readFileSync(join(f.parentPath, f.name), "utf8").includes("secret-de-connexion"), f.name);

  const pids = m.pids();
  await m.r.eteindre();
  assert.equal(m.r.etat().phase, "eteint");
  await jusqua(() => pids.every((p) => !vivant(p)), "processus arrêtés");
  assert.equal(existsSync(join(m.dossier, "processus.json")), false);
  assert.equal(existsSync(join(m.dossier, "journaux")), false);
});

test("poste déjà connu mais arrêté : `up` avec les mêmes réglages, sans lien", async () => {
  const m = monter({ BackendState: "Stopped" });
  m.r.allumer();
  await phase(m.r, "relie");
  assert.ok(m.appels().some((a) => a[0] === "up" && a.includes("--shields-up=true") && a.includes("--accept-routes=false")));
  assert.ok(!m.appels().some((a) => a[0] === "login"));
});

test("entrées non bloquées après connexion : coupé, et dit", async () => {
  const m = monter({ ignoreBlindage: true, autorise: true });
  m.r.allumer();
  await phase(m.r, "erreur");
  assert.match(m.r.etat().message!, /entrées vers ce PC n'étaient pas bloquées/);
  assert.ok(m.appels().some((a) => a[0] === "down"));
  assert.deepEqual(await m.r.passage(), { type: "ferme" });
  await jusqua(() => m.pids().every((p) => !vivant(p)), "processus arrêtés");
});

test("un réglage changé une fois relié coupe aussi", async () => {
  const m = monter({ autorise: true });
  m.r.allumer();
  await phase(m.r, "relie");
  m.poser({ prefs: { ShieldsUp: true, RouteAll: true, WantRunning: true } });
  await phase(m.r, "erreur");
  assert.match(m.r.etat().message!, /routes/);
});

test("le programme ou la connexion qui meurt : tout s'éteint, sans lien dans le message", async () => {
  const a = monter({ daemonMeurt: true });
  a.r.allumer();
  await phase(a.r, "erreur");
  const b = monter({ loginEchoue: true });
  b.r.allumer();
  await phase(b.r, "erreur");
  assert.match(b.r.etat().message!, /lien masqué/);
  assert.doesNotMatch(b.r.etat().message!, /secret-de-connexion/);
  await jusqua(() => [...a.pids(), ...b.pids()].every((p) => !vivant(p)), "processus arrêtés");
});

test("éteint pendant la mise en route : rien ne reste, et on peut rallumer", async () => {
  const m = monter();
  m.r.allumer();
  await m.r.eteindre();
  assert.equal(m.r.etat().phase, "eteint");
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(m.pids().every((p) => !vivant(p)));
  m.r.allumer();
  await phase(m.r, "lien");
});

test("un Tailscale installé et connecté sert tel quel : rien n'est préparé, le relais va en direct", async () => {
  const fichier = join(racine, "installe.json");
  writeFileSync(fichier, JSON.stringify({ BackendState: "Running", Peer: { a: { DNSName: "bureau.essai.ts.net.", TailscaleIPs: ["100.64.0.2"], Online: true } } }));
  const m = monter({}, { installe: () => [process.execPath, FAUX, "cli", fichier] });
  m.r.allumer();
  await phase(m.r, "installe");
  assert.equal(m.demandes(), 0);
  assert.deepEqual(await m.r.passage(), { type: "direct" });
  assert.equal(await m.r.enLigne("bureau.essai.ts.net"), true);
  assert.equal(await m.r.enLigne("100.64.0.2"), true);
  assert.equal(await m.r.enLigne("absent.essai.ts.net"), false);
});

test("un reste n'est arrêté que si le programme et le canal sont ceux notés", async () => {
  const fichier = join(racine, "restes.json");
  writeFileSync(fichier, JSON.stringify([{ pid: 1, exe: "C:\\a\\tailscaled.exe", socket: "canal-1" }, { pid: 2, exe: "C:\\a\\tailscaled.exe", socket: "canal-2" }, { pid: 3, exe: "C:\\a\\tailscaled.exe", socket: "canal-3" }, { pid: 4, exe: "x", socket: "c" }]));
  const vus: Record<number, { exe: string; ligne: string } | null> = { 1: { exe: "c:\\A\\TAILSCALED.exe", ligne: "x --socket=canal-1" }, 2: { exe: "C:\\autre\\tailscaled.exe", ligne: "--socket=canal-2" }, 3: { exe: "C:\\a\\tailscaled.exe", ligne: "--socket=ailleurs" }, 4: null };
  const tues: number[] = [];
  assert.deepEqual(await nettoyerRestes(fichier, async (p) => vus[p]!, (p) => (tues.push(p), true)), [1]);
  assert.deepEqual(tues, [1]);
  assert.equal(existsSync(fichier), false);
});

test("une note illisible ne bloque pas : seuls les programmes du dossier paquet sont arrêtés, puis elle est effacée", async () => {
  for (const abime of ["[{ coupé", "{}", "null", '[{"pid":"x"}]']) {
    const dossier = join(racine, `note${++n}`);
    const paquet = join(dossier, "paquet");
    mkdirSync(paquet, { recursive: true });
    const fichier = join(dossier, "processus.json");
    writeFileSync(fichier, abime);
    const la = realpathSync.native(paquet);
    const programmes = [
      { pid: 11, exe: join(la, "1.0", "tailscaled.exe") },
      { pid: 12, exe: join(la, "1.0", "TAILSCALE.EXE").toUpperCase() },
      { pid: 13, exe: join(la + "-autre", "tailscaled.exe") }, // un dossier voisin au nom qui commence pareil
      { pid: 14, exe: join(racine, "ailleurs", "tailscaled.exe") }, // le même nom, ailleurs
    ];
    const tues: number[] = [];
    assert.deepEqual(await nettoyerRestes(fichier, async () => null, (p) => (tues.push(p), true), async () => programmes), [11, 12], abime);
    assert.deepEqual(tues, [11, 12]);
    assert.equal(existsSync(fichier), false);
  }
});

test("la liste des programmes de Windows donne le chemin complet", { skip: process.platform !== "win32" && "Windows" }, async () => {
  const moi = (await listerProgrammes()).find((p) => p.pid === process.pid);
  assert.equal(moi?.exe.toLowerCase(), process.execPath.toLowerCase());
});

test("un lien qui ne mène pas à la connexion de Tailscale n'est pas donné", async () => {
  const m = monter({ lienDonne: "https://login.tailscale.com.invalid/a/secret-de-connexion" });
  m.r.allumer();
  await phase(m.r, "erreur");
  assert.equal(m.r.etat().lien, undefined);
  assert.match(m.r.etat().message!, /page de connexion de Tailscale/);
  assert.doesNotMatch(m.r.etat().message!, /secret-de-connexion/);
  await jusqua(() => m.pids().every((p) => !vivant(p)), "processus arrêtés");
});

test("HUD tué net : ses processus du réseau privé meurent avec lui", { skip: process.platform !== "win32" && "objet de travail de Windows" }, async () => {
  const fichier = join(racine, "tue.json");
  writeFileSync(fichier, "{}");
  const source = pathToFileURL(join(import.meta.dirname, "..", "src", "reseau-prive.ts")).href;
  const script = join(racine, "hud.mjs");
  writeFileSync(script, `
    const { ReseauPrive } = await import(${JSON.stringify(source)});
    const outils = { daemon: [process.execPath, ${JSON.stringify(FAUX)}, "daemon", ${JSON.stringify(fichier)}], cli: [process.execPath, ${JSON.stringify(FAUX)}, "cli", ${JSON.stringify(fichier)}] };
    new ReseauPrive({ dossier: ${JSON.stringify(join(racine, "tue"))}, portHud: () => 0, plateforme: "win32", installe: () => null, pas: 30, outils: async () => outils }).allumer();
    setInterval(() => {}, 1000);
  `);
  const hud = spawn(process.execPath, [script], { stdio: "ignore", windowsHide: true });
  const lus = () => (existsSync(fichier + ".pids") ? [...readFileSync(fichier + ".pids", "utf8").matchAll(/\d+/g)].map((m) => Number(m[0])) : []);
  await jusqua(() => lus().length >= 3, "les trois processus lancés");
  const pids = lus();
  assert.ok(pids.every(vivant));
  hud.kill("SIGKILL"); // lui seul, sans prévenir ni arbre
  await jusqua(() => pids.every((p) => !vivant(p)), "plus aucun processus");
});
