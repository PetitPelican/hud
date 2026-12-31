// Épingler HUD épinglait Edge (l'humain, 30/12) : la fenêtre porte désormais l'identité de HUD pour Windows.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { edge, pwsh, veilleur } from "../src/lanceur.ts";
import { APP_ID } from "../src/plan.ts";

const src = join(import.meta.dirname, "..", "src");
const assets = join(import.meta.dirname, "..", "assets");
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const win = process.platform === "win32";
const ps = win ? pwsh() : null;
const nav = win ? edge() : null;

test("le veilleur reçoit le Node qui relance HUD et l'identité de l'application, par wscript comme en direct", () => {
  const direct = veilleur("pwsh", src, {}, "linux").args;
  assert.equal(direct[direct.indexOf("-Node") + 1], process.execPath);
  assert.equal(direct[direct.indexOf("-Identite") + 1], APP_ID);
  const cache = veilleur("pwsh.exe", src, { WINDIR: "C:\\Windows" }, "win32").args;
  assert.deepEqual(cache.slice(-2), [process.execPath, APP_ID]);
  const v = readFileSync(join(src, "icone-cache.vbs"), "utf8");
  assert.match(v, /-Node """ & WScript\.Arguments\(5\)/);
  assert.match(v, /-Identite """ & WScript\.Arguments\(6\)/);
});

test("une vraie fenêtre Edge prend l'identité de HUD et la garde ; le raccourci qui lance HUD porte la même", { skip: !ps || !nav }, async () => {
  const d = mkdtempSync(join(tmpdir(), "hud-identite-"));
  const titre = "HUD-essai-identite-" + process.pid;
  const page = join(d, "page.html");
  const ico = join(assets, "icon.ico");
  const inline = join(assets, "inline", "icon.ico");
  const lanceur = join(src, "lanceur.ts");
  const script = join(src, "icone-fenetre.ps1");
  const conhost = join(process.env.WINDIR ?? "C:\\Windows", "System32", "conhost.exe");
  writeFileSync(page, `<!doctype html><title>${titre}</title>`);
  // Un profil à elle, hors de l'écran : ni le navigateur ni la fenêtre de l'humain ne sont touchés.
  const fenetre = spawn(nav!, ["--app=file:///" + page.replaceAll("\\", "/"), "--user-data-dir=" + join(d, "profil"), "--no-first-run", "--window-position=-4000,-4000", "--window-size=400,300"], { stdio: "ignore" });
  try {
    // Le veilleur tourne le temps de l'essai ; on relit la fenêtre 4 s après, pour voir qu'Edge ne reprend pas la sienne.
    const essai = [
      `$w = New-Object -ComObject WScript.Shell`,
      `foreach ($r in @(@('HUD', ''), @('Arrêter HUD', ' --quit'))) { $s = $w.CreateShortcut((Join-Path ${q(d)} ($r[0] + '.lnk'))); $s.TargetPath = ${q(conhost)}; $s.Arguments = '--headless "node" "' + ${q(lanceur)} + '"' + $r[1]; $s.IconLocation = ${q(inline + ",0")}; $s.Save() }`,
      `$v = Start-Process -PassThru -WindowStyle Hidden -FilePath ${q(ps!)} -ArgumentList @('-NoProfile', '-NonInteractive', '-File', ${q(`"${script}"`)}, '-Ico', ${q(`"${ico}"`)}, '-IcoInline', ${q(`"${inline}"`)}, '-Titre', ${q(titre)}, '-Node', ${q(`"${process.execPath}"`)}, '-Identite', ${q(APP_ID)}, '-DossiersRaccourcis', ${q(`"${d}"`)}, '-NomVerrou', ${q("Local\\HUD-identite-" + process.pid)})`,
      `$src = Get-Content -LiteralPath ${q(script)} -Raw`,
      `Add-Type ([regex]::Match($src, '(?s)Add-Type @"\\r?\\n(.*?)\\r?\\n"@').Groups[1].Value)`,
      `$fin = (Get-Date).AddSeconds(40); $lu = @(); $depuis = $null`,
      `while ((Get-Date) -lt $fin) { $h = [HudIcone]::Fenetres(${q(titre)}); if ($h.Count) { $lu = [HudIcone]::Lue($h[0]); if ($lu[0] -eq ${q(APP_ID)}) { if (-not $depuis) { $depuis = Get-Date } elseif (((Get-Date) - $depuis).TotalSeconds -gt 4) { break } } else { $depuis = $null } }; Start-Sleep -Milliseconds 300 }`,
      `Stop-Process -Id $v.Id -Force`,
      `$sh = (New-Object -ComObject Shell.Application).Namespace(${q(d)})`,
      `[pscustomobject]@{ fenetre = $lu; tenue = [bool]$depuis; lance = $sh.ParseName('HUD.lnk').ExtendedProperty('System.AppUserModel.ID'); arrete = $sh.ParseName('Arrêter HUD.lnk').ExtendedProperty('System.AppUserModel.ID') } | ConvertTo-Json -Compress`,
    ].join("\n");
    const f = join(d, "essai.ps1");
    writeFileSync(f, "\ufeff" + essai);
    const r = spawnSync(ps!, ["-NoProfile", "-NonInteractive", "-File", f], { encoding: "utf8", windowsHide: true, timeout: 90_000 });
    assert.equal(r.status, 0, r.stderr);
    const vu = JSON.parse(r.stdout.trim().split(/\r?\n/).at(-1)!) as { fenetre: string[]; tenue: boolean; lance: string | null; arrete: string | null };
    assert.deepEqual(vu.fenetre, [APP_ID, `"${conhost}" --headless "${process.execPath}" "${lanceur}"`, "HUD", inline + ",0"]);
    assert.equal(vu.tenue, true, "Edge a repris son identité");
    assert.equal(vu.lance, APP_ID);
    assert.ok(!vu.arrete, "« Arrêter HUD » n'est pas la fenêtre de HUD");
  } finally {
    if (fenetre.exitCode === null) {
      const mort = new Promise((ok) => fenetre.once("exit", ok));
      spawnSync("taskkill", ["/PID", String(fenetre.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      await mort;
    }
    rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});
