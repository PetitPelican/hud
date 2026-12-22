# Donne à la fenêtre de HUD sa vraie icône, et la lui garde.
#
# Pourquoi : la fenêtre est Edge en mode application. Edge ne garde l'icône d'un
# site qu'à la taille d'un onglet (20 px sur un écran à 125 %) et l'agrandit
# deux fois pour la barre des tâches : flou, quel que soit le dessin (mesuré le
# 14/12/2026 en lisant l'icône que la fenêtre tend à Windows). Ici, on lui pose
# les images du .ico à la taille exacte que Windows attend, et on la repose si
# Edge la remplace.
#
#   pwsh -File icone-fenetre.ps1 -Ico <chemin du .ico> [-Titre HUD] [-Attente 30]
#
# Un seul veilleur à la fois (verrou nommé) ; il s'arrête quand plus aucune
# fenêtre de HUD n'est ouverte. Rien d'écrit sur le disque.
param(
  [Parameter(Mandatory)] [string]$Ico,
  [string]$Titre = "HUD",
  [int]$Attente = 30
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path -LiteralPath $Ico)) { exit 2 }

$verrou = New-Object System.Threading.Mutex($false, "Local\HUD-icone-fenetre")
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

$debut = Get-Date
$vu = $false
$absent = 0
while ($true) {
  $fenetres = [HudIcone]::Fenetres($Titre)
  if ($fenetres.Count -gt 0) {
    $vu = $true; $absent = 0
    foreach ($h in $fenetres) { [void][HudIcone]::Tiens($h, $Ico) }
  } elseif ($vu) {
    # la page recharge parfois : on laisse quelques secondes avant de conclure qu'elle est fermée
    if (++$absent -ge 5) { break }
  } elseif (((Get-Date) - $debut).TotalSeconds -gt $Attente) {
    break
  }
  Start-Sleep -Milliseconds 1000
}
$verrou.ReleaseMutex()
