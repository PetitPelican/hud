// Le PATH relu et les Python trouvés : registre et dossiers simulés.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { candidatsPython } from "../src/harnais.ts";
import { developper, fusionner, rafraichirPath } from "../src/poste-path.ts";
import { lirePrerequis } from "../src/prerequis.ts";

test("variables développées sans égard à la casse, l'inconnue reste", () => {
  assert.equal(developper("%localappdata%\\Programs;%RIEN%", { LOCALAPPDATA: "C:\\U\\L" }), "C:\\U\\L\\Programs;%RIEN%");
});

test("le registre donne l'ordre, les ajouts du service restent devant, sans doublon", () => {
  const r = { machine: "C:\\W;C:\\Git\\cmd", utilisateur: "%LOCALAPPDATA%\\Py\\;%LOCALAPPDATA%\\Microsoft\\WindowsApps" };
  assert.equal(
    fusionner("C:\\hud;c:\\w\\;L:\\Microsoft\\WindowsApps", r, { LOCALAPPDATA: "L:" }),
    "C:\\hud;C:\\W;C:\\Git\\cmd;L:\\Py\\;L:\\Microsoft\\WindowsApps",
  );
});

test("le PATH se relit à chaque fois ; un registre illisible le laisse tel quel ; ailleurs, rien n'est lu", async () => {
  const env: NodeJS.ProcessEnv = { Path: "C:\\a" };
  let machine = "C:\\a";
  const lire = async () => ({ machine, utilisateur: "" });
  await rafraichirPath({ env, platform: "win32", lire });
  assert.equal(env.Path, "C:\\a");
  machine = "C:\\a;C:\\Git\\cmd";
  await rafraichirPath({ env, platform: "win32", lire });
  assert.equal(env.Path, "C:\\a;C:\\Git\\cmd");
  await rafraichirPath({ env, platform: "win32", lire: () => Promise.reject(new Error("essai")) });
  assert.equal(env.Path, "C:\\a;C:\\Git\\cmd");
  await rafraichirPath({ env, platform: "linux", lire: () => assert.fail("pas de registre ici") });
});

test("Python là où winget le pose, hors du PATH : le plus récent, 3.9 au moins, jamais WindowsApps", () => {
  const dir = mkdtempSync(join(tmpdir(), "py-"));
  try {
    const poser = (...p: string[]) => {
      mkdirSync(join(dir, ...p), { recursive: true });
      writeFileSync(join(dir, ...p, "python.exe"), "");
      return join(dir, ...p, "python.exe");
    };
    const env = { LOCALAPPDATA: dir, PATH: join(dir, "Microsoft", "WindowsApps") };
    poser("Microsoft", "WindowsApps");
    poser("Programs", "Python", "Python38");
    assert.deepEqual(candidatsPython(env, "win32"), []);
    const vieux = poser("Programs", "Python", "Python39");
    const neuf = poser("Programs", "Python", "Python313");
    assert.deepEqual(candidatsPython(env, "win32"), [neuf, vieux]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("un vieux Python ne cache pas un bon ; la relecture précède la réponse", async () => {
  let lu = false;
  const p = await lirePrerequis({
    rafraichir: async () => void (lu = true),
    python: () => (lu ? ["vieux", "neuf"] : null),
    git: () => (lu ? "git" : null),
    version: async (c) => (c === "neuf" ? "3.13" : "3.8"),
  });
  assert.deepEqual(p, { python: { etat: "ok", version: "3.13" }, git: "ok" });
});
