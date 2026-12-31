#define MyAppName "HUD"
#define MyAppExeName "HUD.exe"
#ifndef MyAppVersion
  #define MyAppVersion "0.1.0"
#endif

[Setup]
AppId={{8F6D4E9C-2A1B-4C7D-9E3A-5B8C1D2E4F6A}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=HUD
; Le même dossier que l'installation du poste (scripts/install-app.ts) : jamais deux HUD côte à côte.
DefaultDirName={localappdata}\Programs\HUD
DefaultGroupName=HUD
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\release-assets
OutputBaseFilename=HUD-Setup-Windows-x64
SetupIconFile=..\apps\desktop\assets\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
; Les fichiers encore tenus (fenêtre restée ouverte) : Windows les fait relâcher.
CloseApplications=yes
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "french"; MessagesFile: "compiler:Languages\French.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\dist\app\HUD-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[Code]
// Le même chemin que l'installation du poste (scripts/install-app.ts), audit du CTO du 22/12 : on n'arrête
// jamais HUD pendant qu'une session travaille ou attend la réponse de l'humain. Le service en juge lui-même au
// moment de s'arrêter (POST /api/service/stop {"siRepos":true}, 409 s'il refuse) ; un service d'avant ce
// jugement est d'abord interrogé sur ses sessions. Rien ne tourne : l'installation continue.

const
  PasAuRepos = 'Des sessions de HUD travaillent ou attendent ta réponse. Termine-les ou réponds-leur, puis recommence : rien n''a été touché.';

function Appel(const Verbe, Url, Jeton, Corps: String; var Statut: Integer; var Texte: String): Boolean;
var
  Req: Variant;
begin
  Result := False;
  try
    Req := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    Req.SetTimeouts(2000, 2000, 5000, 5000);
    Req.Open(Verbe, Url, False);
    if Jeton <> '' then Req.SetRequestHeader('Authorization', 'Bearer ' + Jeton);
    if Corps <> '' then Req.SetRequestHeader('Content-Type', 'application/json');
    Req.Send(Corps);
    Statut := Req.Status;
    Texte := Req.ResponseText;
    Result := True;
  except
    Result := False; // personne n'écoute : le service ne tourne pas
  end;
end;

function DossierDonnees(): String;
begin
  Result := GetEnv('COCKPIT_HOME');
  if Result = '' then Result := ExpandConstant('{%USERPROFILE}') + '\.agent-cockpit';
end;

function LireJeton(): String;
var
  Brut: AnsiString;
begin
  Result := GetEnv('COCKPIT_TOKEN');
  if Length(Result) >= 16 then Exit;
  Result := '';
  if LoadStringFromFile(DossierDonnees() + '\token', Brut) then Result := Trim(String(Brut));
end;

// Le port réellement ouvert : l'app de bureau en prend un autre que 4400 quand celui-ci est tenu par autre chose,
// et le service l'écrit dans `service.port` de son dossier de données (même règle que portDuService du service).
function PortDuService(): String;
var
  Brut: AnsiString;
  N: Integer;
begin
  Result := GetEnv('COCKPIT_PORT');
  if Result <> '' then Exit;
  Result := '4400';
  if LoadStringFromFile(DossierDonnees() + '\service.port', Brut) then
  begin
    N := StrToIntDef(Trim(String(Brut)), 0);
    if (N > 0) and (N < 65536) then Result := IntToStr(N);
  end;
end;

function Occupee(const Texte: String): Boolean;
begin
  Result := (Pos('"running"', Texte) > 0) or (Pos('"waiting_permission"', Texte) > 0) or (Pos('"waiting_question"', Texte) > 0);
end;

// Le service sorti, l'app ferme ses fenêtres et sort à son tour. Tant qu'elle vit, Windows refuse d'ouvrir son programme en
// écriture : on attend qu'il se libère, plutôt qu'un délai. Copier plus tôt tomberait sur des fichiers tenus (code 5).
function ProgrammeLibre(): Boolean;
var
  Programme: String;
  F: TFileStream;
begin
  Result := True;
  Programme := ExpandConstant('{app}\{#MyAppExeName}');
  if not FileExists(Programme) then Exit;
  try
    F := TFileStream.Create(Programme, fmOpenReadWrite or fmShareExclusive);
    F.Free;
  except
    Result := False;
  end;
end;

function AttendreFermeture(): String;
var
  I: Integer;
begin
  Result := '';
  for I := 1 to 120 do
  begin
    if ProgrammeLibre() then Exit;
    Sleep(250);
  end;
  Result := 'HUD ne s''est pas fermé à temps : quitte HUD (menu « Quitter »), puis recommence.';
end;

// `Maj` : HUD va revenir (mise à jour), ses écrans le disent au lieu d'annoncer une panne.
// Arrête HUD s'il tourne et qu'il est au repos ; rend la raison de ne pas continuer, vide si la voie est libre.
function ArreterHud(Maj: Boolean): String;
var
  Port, Base, Jeton, Texte, Corps: String;
  Statut, I: Integer;
begin
  Result := '';
  Port := PortDuService();
  Base := 'http://127.0.0.1:' + Port;
  if not Appel('GET', Base + '/api/health', '', '', Statut, Texte) then Exit; // rien ne tourne
  if Pos('agent-cockpit', Texte) = 0 then Exit; // ce port n'est pas tenu par HUD : on n'y touche pas
  Jeton := LireJeton();
  if Jeton = '' then
  begin
    Result := 'HUD tourne, mais son jeton est introuvable : quitte HUD (menu « Quitter »), puis recommence.';
    Exit;
  end;
  // Un service d'avant le jugement du repos : ses sessions d'abord.
  if Appel('GET', Base + '/api/service/repos', Jeton, '', Statut, Texte) and (Statut = 404) then
    if Appel('GET', Base + '/api/sessions', Jeton, '', Statut, Texte) and (Statut = 200) and Occupee(Texte) then
    begin
      Result := PasAuRepos;
      Exit;
    end;
  if Maj then Corps := '{"siRepos":true,"maj":true}' else Corps := '{"siRepos":true}';
  if not Appel('POST', Base + '/api/service/stop', Jeton, Corps, Statut, Texte) then Exit; // parti entre-temps
  if Statut = 409 then
  begin
    Result := PasAuRepos;
    Exit;
  end;
  if Statut <> 200 then
  begin
    Result := 'HUD n''a pas accepté de s''arrêter (code ' + IntToStr(Statut) + ') : quitte HUD (menu « Quitter »), puis recommence.';
    Exit;
  end;
  // Le service éteint ses agents, puis sort : on attend qu'il ne réponde plus, puis que l'app soit partie.
  for I := 1 to 160 do
  begin
    if not Appel('GET', Base + '/api/health', '', '', Statut, Texte) then
    begin
      Result := AttendreFermeture();
      Exit;
    end;
    Sleep(250);
  end;
  Result := 'HUD ne s''est pas arrêté à temps : quitte HUD (menu « Quitter »), puis recommence.';
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := ArreterHud(True);
end;

// Désinstaller suit la même règle : sans arrêt, Windows garderait les fichiers tenus et HUD resterait à moitié là.
// Les données (`.agent-cockpit`) ne sont pas touchées.
function InitializeUninstall(): Boolean;
var
  Raison: String;
begin
  Raison := ArreterHud(False);
  Result := Raison = '';
  if not Result then
  begin
    Log(Raison);
    if not UninstallSilent() then MsgBox(Raison, mbError, MB_OK);
  end;
end;
