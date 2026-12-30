// L'installation ne laisse jamais sans application (audit d'Archi, 28/12, M12).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { arretDesNotres, echanger, preparer, ranger } from "../src/remplacer.ts";

let dir: string;
let source: string;
let cible: string;
const app = (d: string, version: string) => {
  mkdirSync(join(d, "resources", "app"), { recursive: true });
  writeFileSync(join(d, "HUD.exe"), "programme " + version);
  writeFileSync(join(d, "a.dll"), version);
  writeFileSync(join(d, "resources", "app", "server.ts"), "// " + version);
};
const version = (d = cible) => readFileSync(join(d, "a.dll"), "utf8") + readFileSync(join(d, "HUD.exe"), "utf8").slice(9) + readFileSync(join(d, "resources", "app", "server.ts"), "utf8").slice(2);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hud-installe-"));
  source = join(dir, "build");
  cible = join(dir, "HUD");
  app(source, "v2");
  app(cible, "v1");
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

test("la nouvelle remplace l'ancienne, sans reste", async () => {
  writeFileSync(join(cible, "disparu.dll"), "x");
  preparer(source, cible, "HUD.exe");
  assert.equal(version(), "v1 v1 v1", "la préparation ne touche pas à ce qui tourne");
  await echanger(cible, "HUD.exe");
  assert.equal(ranger(cible), true);
  assert.equal(version(), "v2 v2 v2");
  assert.equal(existsSync(join(cible, "disparu.dll")), false);
  assert.deepEqual(readdirSync(dir).sort(), ["HUD", "build"]);
});

test("pas de build : l'ancienne reste intacte", () => {
  rmSync(join(source, "HUD.exe"));
  assert.throws(() => preparer(source, cible, "HUD.exe"), /pas fabriquée/);
  assert.equal(version(), "v1 v1 v1");
});

test("première installation : le dossier n'existe pas encore", async () => {
  rmSync(cible, { recursive: true });
  preparer(source, cible, "HUD.exe");
  await echanger(cible, "HUD.exe");
  assert.equal(version(), "v2 v2 v2");
});

test("une coupure entre la sortie et l'entrée se reprend à l'installation suivante", async () => {
  preparer(source, cible, "HUD.exe");
  // L'état laissé par une coupure de courant : tout est sorti, rien n'est entré.
  app(cible + ".ancien", "v1");
  rmSync(cible, { recursive: true });
  mkdirSync(cible);
  preparer(source, cible, "HUD.exe");
  await echanger(cible, "HUD.exe");
  assert.equal(version(), "v2 v2 v2");
});

const windows = { skip: process.platform !== "win32" && "propre à Windows" };

test("un fichier tenu par un programme : l'échange échoue et l'ancienne revient", windows, async () => {
  preparer(source, cible, "HUD.exe");
  const p = join(cible, "a.dll").replace(/'/g, "''");
  const tient = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$f = [IO.File]::Open('${p}', 'Open', 'Read', 'Read'); [Console]::Out.WriteLine('tenu'); Start-Sleep 60`], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  try {
    await new Promise((r) => tient.stdout.once("data", r));
    await assert.rejects(echanger(cible, "HUD.exe", 2), /l'ancienne application est remise en place/);
  } finally {
    const fini = new Promise((r) => tient.once("exit", r));
    tient.kill();
    await fini;
  }
  assert.equal(version(), "v1 v1 v1");
});

test("seuls nos programmes sont arrêtés, pas celui qui cite le dossier", windows, async () => {
  const src = join(cible, "resources", "app", "apps", "desktop", "src");
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, "lanceur.ts"), "setInterval(() => {}, 1000);");
  const notre = spawn(process.execPath, [join(src, "lanceur.ts")], { stdio: "ignore", windowsHide: true });
  const autre = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", cible, join(cible, "resources")], { stdio: "ignore", windowsHide: true });
  try {
    await Promise.all([notre, autre].map((p) => new Promise((r) => p.once("spawn", r))));
    const fini = new Promise((r) => notre.once("exit", r));
    const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", arretDesNotres(cible)], { encoding: "utf8", windowsHide: true, timeout: 30000 });
    assert.equal(r.stderr, "");
    await fini;
    assert.equal(autre.exitCode, null);
    assert.equal(autre.signalCode, null);
    process.kill(autre.pid!, 0);
  } finally {
    notre.kill();
    autre.kill();
  }
});
