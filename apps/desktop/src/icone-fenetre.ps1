# Donne à la fenêtre de HUD sa vraie icône, et la lui garde.
#
# Pourquoi : la fenêtre est Edge en mode application. Edge ne garde l'icône d'un
# site qu'à la taille d'un onglet (20 px sur un écran à 125 %) et l'agrandit
# deux fois pour la barre des tâches : flou, quel que soit le dessin (mesuré le
# 14/12/2026 en lisant l'icône que la fenêtre tend à Windows). Ici, on lui pose
# les images du .ico à la taille exacte que Windows attend, et on la repose si
# Edge la remplace.
#
# Le logo choisi dans les réglages (le contour ou l'inline) est gardé par le
# service dans -Reglage : le veilleur le relit chaque seconde, pose l'icône de
# cette version à la fenêtre et la reporte sur les raccourcis de HUD (menu
# Démarrer, barre des tâches, bureau) qui portent l'une de ses deux icônes.
# Demande de l'humain, 28/12 : « le faire changer de partout ».
#
#   pwsh -File icone-fenetre.ps1 -Ico <.ico du contour> [-IcoInline <.ico de l'inline>] [-Reglage <apparence.json>] [-Titre HUD] [-Attente 30]
#
# Un seul veilleur à la fois (verrou nommé) ; il s'arrête quand plus aucune
# fenêtre de HUD n'est ouverte. Il n'écrit que les raccourcis à changer.
param(
  [Parameter(Mandatory)] [string]$Ico,
  [string]$IcoInline = "",
  [string]$Reglage = "",
  [string]$Titre = "HUD",
  [int]$Attente = 30,
  [string[]]$DossiersRaccourcis = @(), # où chercher les raccourcis ; par défaut le menu Démarrer, le bureau, la barre des tâches
  [string]$NomVerrou = "Local\HUD-icone-fenetre"
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path -LiteralPath $Ico)) { exit 2 }
$Ico = [System.IO.Path]::GetFullPath($Ico)
if ($IcoInline -and (Test-Path -LiteralPath $IcoInline)) { $IcoInline = [System.IO.Path]::GetFullPath($IcoInline) } else { $IcoInline = "" }

$verrou = New-Object System.Threading.Mutex($false, $NomVerrou)
if (-not $verrou.WaitOne(0)) { exit 0 } # un autre veilleur tient déjà les fenêtres

Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class HudIcone {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr h, string n, uint t, int cx, int cy, uint f);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int i, uint dpi);
  delegate bool Rappel(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Rappel r, IntPtr p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern void SHChangeNotify(int e, uint f, string a, IntPtr b);

  /** Dit à l'explorateur qu'un raccourci a changé d'icône (SHCNE_UPDATEITEM, SHCNF_PATHW). */
  public static void Change(string chemin) { SHChangeNotify(0x2000, 0x5, chemin, IntPtr.Zero); }

  /** Les fenêtres visibles d'Edge (classe Chrome_WidgetWin_1) qui portent exactement ce titre. */
  public static List<IntPtr> Fenetres(string titre) {
    var l = new List<IntPtr>();
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h)) return true;
      var t = new StringBuilder(256); GetWindowText(h, t, 256);
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (t.ToString() == titre && c.ToString() == "Chrome_WidgetWin_1") l.Add(h);
      return true;
    }, IntPtr.Zero);
    return l;
  }

  static readonly Dictionary<string, IntPtr> charge = new Dictionary<string, IntPtr>();
  static IntPtr Image(string ico, int cote) {
    var k = ico + "|" + cote;
    if (!charge.ContainsKey(k)) charge[k] = LoadImage(IntPtr.Zero, ico, 1, cote, cote, 0x10); // IMAGE_ICON, LR_LOADFROMFILE
    return charge[k];
  }
  static IntPtr Lis(IntPtr h, int type) {
    IntPtr r; SendMessageTimeout(h, 0x7F, (IntPtr)type, IntPtr.Zero, 2, 1000, out r); return r; // WM_GETICON
  }
  static void Pose(IntPtr h, int type, IntPtr icone) {
    IntPtr r; SendMessageTimeout(h, 0x80, (IntPtr)type, icone, 2, 1000, out r); // WM_SETICON
  }

  /** Pose la grande et la petite icône à la taille que Windows attend pour l'écran de la fenêtre ; vrai si elle a dû changer. */
  public static bool Tiens(IntPtr h, string ico) {
    uint dpi = (uint)GetDpiForWindow(h); if (dpi == 0) dpi = 96;
    var grande = Image(ico, GetSystemMetricsForDpi(11, dpi)); // SM_CXICON
    var petite = Image(ico, GetSystemMetricsForDpi(49, dpi)); // SM_CXSMICON
    if (grande == IntPtr.Zero || petite == IntPtr.Zero) return false;
    bool change = false;
    if (Lis(h, 1) != grande) { Pose(h, 1, grande); change = true; }
    if (Lis(h, 0) != petite) { Pose(h, 0, petite); change = true; }
    return change;
  }
}
"@

# Le .ico de la version choisie : le contour si l'humain l'a choisi, l'inline sinon (le défaut depuis le 29/12).
# Un contour gardé sans « choisi » est l'ancien défaut, pas un choix : même règle que le service (apparence.ts).
$script:vuLe = $null
$script:choisi = $IcoInline
function Choisi {
  if (-not $IcoInline) { return $Ico }
  if (-not $Reglage) { return $IcoInline }
  try {
    $f = Get-Item -LiteralPath $Reglage -ErrorAction Stop
    if ($f.LastWriteTimeUtc -ne $script:vuLe) {
      $script:vuLe = $f.LastWriteTimeUtc
      $r = Get-Content -LiteralPath $Reglage -Raw | ConvertFrom-Json
      $script:choisi = if ($r.logo -eq "large" -and $r.choisi -eq $true) { $Ico } else { $IcoInline }
    }
  } catch {
    $script:vuLe = $null; $script:choisi = $IcoInline # pas de réglage (jamais choisi) ou illisible : le défaut
  }
  return $script:choisi
}

# Les raccourcis de HUD : ceux qui portent l'une de ses deux icônes, et eux seuls, prennent celle de la version choisie.
function Raccourcis([string]$voulu) {
  if (-not $IcoInline) { return }
  $dossiers = if ($DossiersRaccourcis.Count) { $DossiersRaccourcis } else { @(
    [Environment]::GetFolderPath("Programs"),
    [Environment]::GetFolderPath("Desktop"),
    (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")
  ) }
  $dossiers = $dossiers | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
  $w = New-Object -ComObject WScript.Shell
  foreach ($d in $dossiers) {
    foreach ($lnk in Get-ChildItem -LiteralPath $d -Filter *.lnk -File -ErrorAction SilentlyContinue) {
      try {
        $s = $w.CreateShortcut($lnk.FullName)
        $porte = ($s.IconLocation -replace ',-?\d+$', '')
        if (-not $porte) { continue }
        $porte = [System.IO.Path]::GetFullPath($porte)
        $nous = ($porte -ieq $Ico) -or ($porte -ieq $IcoInline)
        if ($nous -and -not ($porte -ieq $voulu)) {
          $s.IconLocation = "$voulu,0"
          $s.Save()
          [HudIcone]::Change($lnk.FullName)
        }
      } catch { } # un raccourci qu'on ne peut lire ni écrire reste tel quel ; la fenêtre, elle, change
    }
  }
}

$debut = Get-Date
$vu = $false
$absent = 0
$pose = $null
while ($true) {
  $voulu = Choisi
  if ($voulu -ne $pose) { Raccourcis $voulu; $pose = $voulu }
  $fenetres = [HudIcone]::Fenetres($Titre)
  if ($fenetres.Count -gt 0) {
    $vu = $true; $absent = 0
    foreach ($h in $fenetres) { [void][HudIcone]::Tiens($h, $voulu) }
  } elseif ($vu) {
    # la page recharge parfois : on laisse quelques secondes avant de conclure qu'elle est fermée
    if (++$absent -ge 5) { break }
  } elseif (((Get-Date) - $debut).TotalSeconds -gt $Attente) {
    break
  }
  Start-Sleep -Milliseconds 1000
}
$verrou.ReleaseMutex()
