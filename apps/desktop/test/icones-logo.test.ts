// Les icônes du bureau suivent le logo choisi (l'humain, 28/12 : « quand je change le logo inline, est-ce
// possible de le faire changer de partout ? ») : la fenêtre, la barre des tâches, le plateau, les raccourcis.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pwsh, veilleur } from "../src/lanceur.ts";
import { iconesBureau } from "../src/plan.ts";

const src = join(import.meta.dirname, "..", "src");
const assets = join(import.meta.dirname, "..", "assets");

test("chaque version a sa série au bureau : la fenêtre, les notifications, le plateau et le raccourci", () => {
  const large = iconesBureau(assets, "large", "win32", "C:\\HUD\\HUD.exe");
  assert.equal(large.fenetre, join(assets, "icon.ico"));
  assert.equal(large.raccourci, join(assets, "icon.ico"));
  const inline = iconesBureau(assets, "inline", "win32", "C:\\HUD\\HUD.exe");
  assert.equal(inline.fenetre, join(assets, "inline", "icon.ico"));
  assert.equal(inline.raccourci, "C:\\HUD\\HUD.exe"); // l'inline, le défaut : l'icône d'origine du programme
  assert.equal(iconesBureau(assets, "inline", "darwin", "/HUD").fenetre, join(assets, "inline", "icon.png"));
  for (const i of [large, inline]) {
    for (const f of [i.fenetre, i.notification, i.plateau]) assert.ok(existsSync(f), f);
    for (const e of ["@1.25x", "@1.5x", "@2x"]) assert.ok(existsSync(i.plateau.replace(".png", e + ".png")), i.plateau + e);
  }
});

test("le veilleur reçoit les deux .ico et le réglage du service, par wscript comme en direct", () => {
  const caché = veilleur("pwsh.exe", src, { WINDIR: "C:\\Windows" }, "win32", "C:\\donnees\\apparence.json");
  const [, vbs, , , ico, inline, reglage] = caché.args;
  assert.equal(ico, join(src, "..", "assets", "icon.ico"));
  assert.equal(inline, join(src, "..", "assets", "inline", "icon.ico"));
  assert.ok(existsSync(inline!), inline);
  assert.equal(reglage, "C:\\donnees\\apparence.json");
  const v = readFileSync(vbs!, "utf8");
  assert.match(v, /-IcoInline """ & WScript\.Arguments\(3\)/);
  assert.match(v, /-Reglage """ & WScript\.Arguments\(4\)/);
  const direct = veilleur("pwsh", src, {}, "linux", "/donnees/apparence.json");
  assert.deepEqual(direct.args.slice(-6), ["-Ico", ico, "-IcoInline", inline, "-Reglage", "/donnees/apparence.json"]);
});

const ps = process.platform === "win32" ? pwsh() : null;
test("le veilleur, pour de vrai : les raccourcis de HUD prennent l'icône du logo choisi, les autres restent tels quels", { skip: !ps }, () => {
  const d = mkdtempSync(join(tmpdir(), "hud-raccourcis-"));
  const ico = join(assets, "icon.ico");
  const inline = join(assets, "inline", "icon.ico");
  const reglage = join(d, "apparence.json");
  const nous = join(d, "HUD.lnk");
  const autre = join(d, "Autre.lnk");
  const lance = (script: string) => spawnSync(ps!, ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true, timeout: 60000 });
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const icone = (lnk: string) => lance(`(New-Object -ComObject WScript.Shell).CreateShortcut(${q(lnk)}).IconLocation`).stdout.trim();
  const veille = () => {
    const r = spawnSync(ps!, ["-NoProfile", "-NonInteractive", "-File", join(src, "icone-fenetre.ps1"), "-Ico", ico, "-IcoInline", inline, "-Reglage", reglage, "-Titre", "HUD essai sans fenêtre", "-Attente", "1", "-DossiersRaccourcis", d, "-NomVerrou", "Local\\HUD-essai-" + process.pid], { encoding: "utf8", windowsHide: true, timeout: 60000 });
    assert.equal(r.status, 0, r.stderr);
  };
  try {
    const pose = lance(
      `$w = New-Object -ComObject WScript.Shell; ` +
        `$s = $w.CreateShortcut(${q(nous)}); $s.TargetPath = ${q(process.execPath)}; $s.IconLocation = ${q(ico + ",0")}; $s.Save(); ` +
        `$s = $w.CreateShortcut(${q(autre)}); $s.TargetPath = ${q(process.execPath)}; $s.IconLocation = ${q(process.execPath + ",0")}; $s.Save()`,
    );
    assert.equal(pose.status, 0, pose.stderr);
    writeFileSync(reglage, JSON.stringify({ logo: "large" }));
    veille(); // le contour d'avant le 29/12, gardé par défaut : pas un choix, l'inline prend sa place
    assert.equal(icone(nous), inline + ",0");
    assert.equal(icone(autre), process.execPath + ",0"); // un raccourci qui n'est pas à HUD n'est jamais touché
    writeFileSync(reglage, JSON.stringify({ logo: "large", choisi: true }));
    veille();
    assert.equal(icone(nous), ico + ",0"); // le contour choisi est respecté
    rmSync(reglage);
    veille();
    assert.equal(icone(nous), inline + ",0"); // aucun réglage : le défaut
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
