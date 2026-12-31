// La Corbeille du système, et rien d'autre : un dossier que la Corbeille ne peut pas prendre reste où il est.
// Jamais d'effacement définitif, et aucun repli : un refus se dit.
import { execFile } from "node:child_process";
import { existsSync, realpathSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";

export type Corbeille = {
  /** `null` : la Corbeille peut le prendre ; sinon la raison, à dire à l'humain. */
  possible(chemin: string, octets: number): Promise<string | null>;
  jeter(chemin: string, octets: number): Promise<void>;
};

const RAISONS: Readonly<Record<string, string>> = {
  reseau: "il est sur un disque du réseau, qui n'a pas de Corbeille",
  amovible: "il est sur un disque amovible, sans Corbeille",
  eteinte: "la Corbeille est désactivée sur ce disque",
  "trop-gros": "il est trop gros pour elle",
  refus: "le système l'aurait effacé pour de bon au lieu de l'y ranger",
  tenu: "le système n'a pas pu le déplacer : un programme tient peut-être un de ses fichiers",
};
const dire = (code: string) => `La Corbeille ne peut pas le prendre : ${RAISONS[code] ?? RAISONS.tenu}. Rien n'est changé.`;

/**
 * Windows : l'API de la Corbeille (IFileOperation). Deux protections : avant, le disque et la place ; pendant, le
 * témoin refuse tout effacement que le système ne prévoit pas de ranger à la Corbeille. Le chemin passe par
 * l'environnement : il n'entre dans aucune commande.
 */
export const SCRIPT_WINDOWS = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
[ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellItem { }
[ComVisible(true), Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface ITemoin {
  [PreserveSig] int StartOperations();
  [PreserveSig] int FinishOperations(int hr);
  [PreserveSig] int PreRenameItem(uint f, IShellItem a, [MarshalAs(UnmanagedType.LPWStr)] string n);
  [PreserveSig] int PostRenameItem(uint f, IShellItem a, [MarshalAs(UnmanagedType.LPWStr)] string n, int hr, IShellItem c);
  [PreserveSig] int PreMoveItem(uint f, IShellItem a, IShellItem d, [MarshalAs(UnmanagedType.LPWStr)] string n);
  [PreserveSig] int PostMoveItem(uint f, IShellItem a, IShellItem d, [MarshalAs(UnmanagedType.LPWStr)] string n, int hr, IShellItem c);
  [PreserveSig] int PreCopyItem(uint f, IShellItem a, IShellItem d, [MarshalAs(UnmanagedType.LPWStr)] string n);
  [PreserveSig] int PostCopyItem(uint f, IShellItem a, IShellItem d, [MarshalAs(UnmanagedType.LPWStr)] string n, int hr, IShellItem c);
  [PreserveSig] int PreDeleteItem(uint f, IShellItem a);
  [PreserveSig] int PostDeleteItem(uint f, IShellItem a, int hr, IShellItem c);
  [PreserveSig] int PreNewItem(uint f, IShellItem d, [MarshalAs(UnmanagedType.LPWStr)] string n);
  [PreserveSig] int PostNewItem(uint f, IShellItem d, [MarshalAs(UnmanagedType.LPWStr)] string n, [MarshalAs(UnmanagedType.LPWStr)] string t, uint at, int hr, IShellItem c);
  [PreserveSig] int UpdateProgress(uint total, uint fait);
  [PreserveSig] int ResetTimer();
  [PreserveSig] int PauseTimer();
  [PreserveSig] int ResumeTimer();
}
[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public class Temoin : ITemoin {
  public bool Refuse; public int Ranges;
  public int StartOperations() { return 0; }
  public int FinishOperations(int hr) { return 0; }
  public int PreRenameItem(uint f, IShellItem a, string n) { return 0; }
  public int PostRenameItem(uint f, IShellItem a, string n, int hr, IShellItem c) { return 0; }
  public int PreMoveItem(uint f, IShellItem a, IShellItem d, string n) { return 0; }
  public int PostMoveItem(uint f, IShellItem a, IShellItem d, string n, int hr, IShellItem c) { return 0; }
  public int PreCopyItem(uint f, IShellItem a, IShellItem d, string n) { return 0; }
  public int PostCopyItem(uint f, IShellItem a, IShellItem d, string n, int hr, IShellItem c) { return 0; }
  // 0x80 : « sera rangé à la Corbeille ». Sans lui, l'effacement serait définitif : on l'arrête.
  public int PreDeleteItem(uint f, IShellItem a) { if ((f & 0x80) == 0) { Refuse = true; return unchecked((int)0x80004004); } return 0; }
  public int PostDeleteItem(uint f, IShellItem a, int hr, IShellItem c) { if (hr >= 0 && c != null) Ranges++; return 0; }
  public int PreNewItem(uint f, IShellItem d, string n) { return 0; }
  public int PostNewItem(uint f, IShellItem d, string n, string t, uint at, int hr, IShellItem c) { return 0; }
  public int UpdateProgress(uint total, uint fait) { return 0; }
  public int ResetTimer() { return 0; }
  public int PauseTimer() { return 0; }
  public int ResumeTimer() { return 0; }
}
[ComImport, Guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFileOperation {
  uint Advise(ITemoin t);
  void Unadvise(uint c);
  void SetOperationFlags(uint f);
  void SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)] string m);
  void SetProgressDialog(IntPtr d);
  void SetProperties(IntPtr p);
  void SetOwnerWindow(IntPtr h);
  void ApplyPropertiesToItem(IShellItem i);
  void ApplyPropertiesToItems(IntPtr i);
  void RenameItem(IShellItem i, [MarshalAs(UnmanagedType.LPWStr)] string n, IntPtr s);
  void RenameItems(IntPtr i, [MarshalAs(UnmanagedType.LPWStr)] string n);
  void MoveItem(IShellItem i, IShellItem d, [MarshalAs(UnmanagedType.LPWStr)] string n, IntPtr s);
  void MoveItems(IntPtr i, IShellItem d);
  void CopyItem(IShellItem i, IShellItem d, [MarshalAs(UnmanagedType.LPWStr)] string n, IntPtr s);
  void CopyItems(IntPtr i, IShellItem d);
  void DeleteItem(IShellItem i, IntPtr s);
  void DeleteItems(IntPtr i);
  void NewItem(IShellItem d, uint a, [MarshalAs(UnmanagedType.LPWStr)] string n, [MarshalAs(UnmanagedType.LPWStr)] string t, IntPtr s);
  void PerformOperations();
  [return: MarshalAs(UnmanagedType.Bool)] bool GetAnyOperationsAborted();
}
public static class Corbeille {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string chemin, IntPtr bc, [MarshalAs(UnmanagedType.LPStruct)] Guid iid, out IShellItem item);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool GetVolumeNameForVolumeMountPoint(string point, StringBuilder nom, uint taille);
  public static string Volume(string racine) {
    StringBuilder b = new StringBuilder(64);
    return GetVolumeNameForVolumeMountPoint(racine, b, 64) ? b.ToString() : null;
  }
  public static bool Ranger(string chemin) {
    IShellItem item;
    SHCreateItemFromParsingName(chemin, IntPtr.Zero, typeof(IShellItem).GUID, out item);
    IFileOperation op = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3ad05575-8857-4850-9277-11b85bdb8e09")));
    Temoin t = new Temoin();
    op.Advise(t);
    // Sans fenêtre ni question, annulable, à la Corbeille, et l'arrêt à la première erreur.
    op.SetOperationFlags(0x4 | 0x10 | 0x40 | 0x400 | 0x00080000 | 0x00100000);
    op.DeleteItem(item, IntPtr.Zero);
    try { op.PerformOperations(); } catch (COMException) { if (t.Refuse) return false; throw; }
    return !t.Refuse && !op.GetAnyOperationsAborted() && t.Ranges > 0;
  }
}
'@
function Dire($code) { Write-Output "HUD:$code"; exit 0 }
try {
  $p = $env:HUD_CORBEILLE_CHEMIN
  if ($p.StartsWith('\\')) { Dire 'reseau' }
  $racine = [IO.Path]::GetPathRoot($p)
  $disque = New-Object IO.DriveInfo($racine)
  if ($disque.DriveType -eq 'Network') { Dire 'reseau' }
  if ($disque.DriveType -ne 'Fixed') { Dire 'amovible' }
  foreach ($c in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer') {
    if ((Get-ItemProperty -LiteralPath $c -Name NoRecycleFiles -ErrorAction SilentlyContinue).NoRecycleFiles -eq 1) { Dire 'eteinte' }
  }
  $max = [int64]($disque.TotalSize / 20)
  $volume = [Corbeille]::Volume($racine)
  if ($volume -and $volume -match '\{[0-9a-fA-F-]+\}') {
    $reglage = Get-ItemProperty -LiteralPath ('HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\' + $Matches[0]) -ErrorAction SilentlyContinue
    if ($reglage.NukeOnDelete -eq 1) { Dire 'eteinte' }
    if ($reglage.MaxCapacity) { $max = [int64]$reglage.MaxCapacity * 1MB }
  }
  if ([int64]$env:HUD_CORBEILLE_OCTETS -ge $max) { Dire 'trop-gros' }
  if ($env:HUD_CORBEILLE_VOIR -eq '1') { Dire 'ok' }
  if ([Corbeille]::Ranger($p)) { Dire 'ok' } else { Dire 'refus' }
} catch { Dire 'tenu' }
`;

function windows(chemin: string, octets: number, voir: boolean): Promise<string> {
  const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const env = { ...process.env, HUD_CORBEILLE_CHEMIN: chemin, HUD_CORBEILLE_OCTETS: String(Math.round(octets)), HUD_CORBEILLE_VOIR: voir ? "1" : "0" };
  // Le texte du script voyage encodé, sans rien du chemin ; le dossier de travail n'est pas celui qu'on jette.
  const args = ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(SCRIPT_WINDOWS, "utf16le").toString("base64")];
  return new Promise((ok) => {
    execFile(powershell, args, { env, cwd: tmpdir(), windowsHide: true, timeout: 120_000 }, (_err, stdout) => ok(/HUD:([a-z-]+)/.exec(String(stdout))?.[1] ?? "tenu"));
  });
}

const refus = (raison: string) => async () => raison;
const jamais = (raison: string): Corbeille => ({ possible: refus(raison), jeter: async () => Promise.reject(new Error(raison)) });

/** macOS : `/usr/bin/trash`, et le seul disque du Mac ; un disque branché ou du réseau n'est pas pris. */
function mac(): Corbeille {
  const possible = async (chemin: string): Promise<string | null> => {
    if (!existsSync("/usr/bin/trash")) return "Ce Mac ne sait pas mettre un dossier à la Corbeille depuis HUD. Fais-le dans le Finder.";
    return realpathSync(chemin).startsWith("/Volumes/") ? dire("amovible") : null;
  };
  return {
    possible,
    jeter: async (chemin) => {
      const non = await possible(chemin);
      if (non) throw new Error(non);
      await new Promise<void>((ok, ko) => execFile("/usr/bin/trash", [chemin], { timeout: 120_000 }, (err) => (err || existsSync(chemin) ? ko(new Error(dire("tenu"))) : ok())));
    },
  };
}

export function corbeilleDuSysteme(plateforme: NodeJS.Platform = process.platform): Corbeille {
  if (plateforme === "darwin") return mac();
  if (plateforme !== "win32") return jamais("HUD ne sait pas mettre à la Corbeille sur ce système. Fais-le avec ton gestionnaire de fichiers.");
  return {
    possible: async (chemin, octets) => {
      const code = await windows(chemin, octets, true);
      return code === "ok" ? null : dire(code);
    },
    jeter: async (chemin, octets) => {
      const code = await windows(chemin, octets, false);
      if (code !== "ok" || existsSync(chemin)) throw new Error(dire(code === "ok" ? "tenu" : code));
    },
  };
}

/**
 * Pour les essais seulement : la Corbeille est un dossier temporaire. Elle ne prend que ce qui est lui aussi dans le
 * dossier temporaire du système : posée par erreur sur un vrai poste, elle ne déplace rien.
 */
export function corbeilleFactice(dossier: string): Corbeille {
  const temporaire = (p: string) => realpathSync.native(p).startsWith(realpathSync.native(tmpdir()) + sep);
  const possible = async (chemin: string) => (temporaire(chemin) && temporaire(dossier) ? null : "La Corbeille d'essai ne prend que des dossiers temporaires.");
  return {
    possible,
    jeter: async (chemin) => {
      const non = await possible(chemin);
      if (non) throw new Error(non);
      try {
        renameSync(chemin, join(dossier, basename(chemin)));
      } catch {
        throw new Error(dire("tenu"));
      }
    },
  };
}

/** La Corbeille du service : celle du système, sauf pour un parcours d'essai qui en désigne une. */
export const corbeilleDuService = (): Corbeille => (process.env.HUD_CORBEILLE_ESSAI ? corbeilleFactice(process.env.HUD_CORBEILLE_ESSAI) : corbeilleDuSysteme());
