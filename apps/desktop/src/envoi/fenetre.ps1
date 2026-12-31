# La fenetre de l'envoi de la sauvegarde, forme du Designer (29/12/2026). Texte ASCII : tout ce qui se lit arrive en
# JSON, une ligne par ecran, par l'entree standard. Les clics repartent par la sortie : "clic <ecran> <bouton>".
# Un seul champ, pour un numero. Le bouton qui choisit un fichier ajoute a son clic le numero et le chemin (JSON en
# base64) : la fenetre n'ouvre pas le fichier. L'entree fermee ferme la fenetre. Rien n'est ecrit nulle part.
param([string]$Icone, [string]$Polices, [string]$Identite)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type -Namespace Hud -Name Win -MemberDefinition @"
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int n);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(System.IntPtr h, int a, ref int v, int t);
[System.Runtime.InteropServices.DllImport("shell32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, PreserveSig = false)] public static extern void SetCurrentProcessExplicitAppUserModelID(string id);
"@
# Avant toute fenetre : la barre des taches range celle-ci avec HUD, sous son icone, et non sous PowerShell.
if ($Identite) { [Hud.Win]::SetCurrentProcessExplicitAppUserModelID($Identite) }

# Les couleurs de HUD, selon le theme de Windows.
$clair = 1
$cle = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" -ErrorAction Ignore
if ($cle -and $null -ne $cle.AppsUseLightTheme) { $clair = $cle.AppsUseLightTheme }
# Les couleurs de HUD, telles quelles. "voile" est la ligne survolee, "alerte" l'ambre pose a 12 %.
if ($clair -eq 0) { $c = @{ fond = "#000000"; haut = "#111113"; ligne = "#242427"; encre = "#ededef"; surEncre = "#0a0a0b"; doux = "#8b8b93"; accent = "#ff9b17"; ok = "#34d399"; mauvais = "#f87171"; attention = "#ffc247"; alerte = "#1FFF9B17" } }
else { $c = @{ fond = "#fafafa"; haut = "#ffffff"; ligne = "#e4e4e8"; encre = "#09090b"; surEncre = "#fafafa"; doux = "#63636e"; accent = "#ffb238"; ok = "#15803d"; mauvais = "#dc2626"; attention = "#8f5700"; alerte = "#1FFFB238" } }
$racine = ([Uri]((Resolve-Path $Polices).Path + "\")).AbsoluteUri
$geist = "${racine}#Geist, Segoe UI Variable Text, Segoe UI"
$mono = "${racine}#Geist Mono, Cascadia Mono, Consolas"
$github = "M 8 0.2 a 8 8 0 0 0 -2.5 15.6 c 0.4 0 0.5 -0.2 0.5 -0.4 v -1.5 c -2.2 0.5 -2.7 -1 -2.7 -1 c -0.4 -0.9 -0.9 -1.2 -0.9 -1.2 c -0.7 -0.5 0.1 -0.5 0.1 -0.5 c 0.8 0.1 1.2 0.8 1.2 0.8 c 0.7 1.3 1.9 0.9 2.3 0.7 c 0.1 -0.5 0.3 -0.9 0.5 -1.1 c -1.8 -0.2 -3.6 -0.9 -3.6 -4 c 0 -0.9 0.3 -1.6 0.8 -2.1 c -0.1 -0.2 -0.4 -1 0.1 -2.1 c 0 0 0.7 -0.2 2.2 0.8 a 7.5 7.5 0 0 1 4 0 c 1.5 -1 2.2 -0.8 2.2 -0.8 c 0.4 1.1 0.2 1.9 0.1 2.1 c 0.5 0.6 0.8 1.3 0.8 2.1 c 0 3.1 -1.9 3.8 -3.6 4 c 0.3 0.3 0.6 0.8 0.6 1.5 v 2.2 c 0 0.2 0.1 0.5 0.6 0.4 A 8 8 0 0 0 8 0.2 z"

# Le logo inline de HUD, sans fond : le trace du Designer pour les petites tailles (hud-inline-icone-petite.svg).
$hud = "M 2.85 77 V 47 A 27.15 27.15 0 0 1 57.15 47 V 77 M 13.15 77 V 47 A 16.85 16.85 0 0 1 46.85 47 V 77"

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
  Title="HUD" SizeToContent="WidthAndHeight" ResizeMode="CanMinimize" WindowStartupLocation="CenterScreen"
  Background="$($c.fond)" Foreground="$($c.encre)" FontFamily="$geist" FontSize="14" UseLayoutRounding="True">
  <Window.Resources>
    <Style x:Key="Geste" TargetType="Button">
      <Setter Property="Height" Value="36"/><Setter Property="Padding" Value="16,0"/><Setter Property="Margin" Value="8,0,0,0"/><Setter Property="FontSize" Value="13"/><Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Background" Value="$($c.haut)"/><Setter Property="Foreground" Value="$($c.encre)"/><Setter Property="BorderBrush" Value="$($c.ligne)"/>
      <Setter Property="FocusVisualStyle" Value="{x:Null}"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
        <Border x:Name="b" CornerRadius="9" BorderThickness="1" BorderBrush="{TemplateBinding BorderBrush}" Background="{TemplateBinding Background}" Padding="{TemplateBinding Padding}"><ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/></Border>
        <ControlTemplate.Triggers>
          <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="b" Property="Opacity" Value="0.85"/></Trigger>
          <Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="b" Property="BorderBrush" Value="$($c.accent)"/></Trigger>
        </ControlTemplate.Triggers>
      </ControlTemplate></Setter.Value></Setter>
    </Style>
    <Style TargetType="ScrollBar">
      <Setter Property="Width" Value="6"/><Setter Property="MinWidth" Value="6"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="ScrollBar"><Track x:Name="PART_Track" IsDirectionReversed="True"><Track.Thumb><Thumb><Thumb.Template><ControlTemplate TargetType="Thumb"><Border CornerRadius="3" Background="$($c.doux)" Opacity="0.45"/></ControlTemplate></Thumb.Template></Thumb></Track.Thumb></Track></ControlTemplate></Setter.Value></Setter>
    </Style>
  </Window.Resources>
  <Grid Width="464" Height="500">
  <DockPanel Margin="28,22,28,24" LastChildFill="True">
    <Grid DockPanel.Dock="Bottom" Height="36"><StackPanel x:Name="gauche" Orientation="Horizontal" HorizontalAlignment="Left"/><StackPanel x:Name="boutons" Orientation="Horizontal" HorizontalAlignment="Right"/></Grid>
    <ScrollViewer x:Name="defile" VerticalScrollBarVisibility="Auto" Margin="0,0,-14,18" Padding="0,0,14,0" Focusable="False">
    <DockPanel LastChildFill="True">
      <StackPanel x:Name="corps" DockPanel.Dock="Top">
      <StackPanel Orientation="Horizontal" Height="40">
        <Viewbox Height="40"><Canvas Width="60" Height="77">
          <Path Data="$hud" StrokeThickness="5.7"><Path.Stroke><LinearGradientBrush StartPoint="0,1" EndPoint="0,0"><GradientStop Color="#FFC247" Offset="0"/><GradientStop Color="#FF9B17" Offset="0.55"/><GradientStop Color="#F27405" Offset="1"/></LinearGradientBrush></Path.Stroke></Path>
          <Ellipse Canvas.Left="2.5" Width="11" Height="11" Fill="#FFB32E"/>
        </Canvas></Viewbox>
        <Grid Width="64"><StackPanel x:Name="lien" Orientation="Horizontal" HorizontalAlignment="Center" VerticalAlignment="Center"/>
          <Border x:Name="issue" Width="22" Height="22" CornerRadius="11"><Path x:Name="signe" StrokeThickness="1.8" StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeLineJoin="Round" Width="22" Height="22"/></Border></Grid>
        <Border Width="40" Height="40" CornerRadius="11" Background="$($c.haut)" BorderBrush="$($c.ligne)" BorderThickness="1"><Path Data="$github" Fill="$($c.encre)" Stretch="Uniform" Width="21" Height="21"/></Border>
      </StackPanel>
      <TextBlock x:Name="titre" Margin="0,20,0,0" FontSize="20" FontWeight="SemiBold" TextWrapping="Wrap"/>
      <StackPanel x:Name="texte" Margin="0,6,0,0"/>
      <StackPanel x:Name="etapes" Margin="0,18,0,0"/>
      <StackPanel x:Name="cadreChamp" Margin="0,8,0,0">
        <TextBlock x:Name="libelle" FontSize="13" Foreground="$($c.doux)"/>
        <TextBox x:Name="champ" MaxLength="12" Margin="0,6,0,0" Height="36" Padding="10,0" VerticalContentAlignment="Center" FontFamily="$mono" Background="$($c.haut)" Foreground="$($c.encre)" CaretBrush="$($c.encre)" BorderBrush="$($c.ligne)"/>
      </StackPanel>
      <Border x:Name="cadreGarde" Margin="0,14,0,0" Padding="12,10" CornerRadius="9" Background="$($c.alerte)"><TextBlock x:Name="garde" FontSize="13" TextWrapping="Wrap" LineHeight="19" Foreground="$($c.attention)"/></Border>
      <Border x:Name="cadreFaits" Margin="0,18,0,0" Padding="14,6" CornerRadius="11" Background="$($c.haut)" BorderBrush="$($c.ligne)" BorderThickness="1"><Grid x:Name="faits"/></Border>
      </StackPanel>
      <Border x:Name="cadreListe" VerticalAlignment="Top" Margin="0,8,0,0" Padding="14,10" CornerRadius="11" Background="$($c.haut)" BorderBrush="$($c.ligne)" BorderThickness="1"><ScrollViewer x:Name="defileListe" VerticalScrollBarVisibility="Auto" Focusable="False"><TextBlock x:Name="fichiers" FontFamily="$mono" FontSize="12" LineHeight="19" TextWrapping="Wrap" Foreground="$($c.doux)"/></ScrollViewer></Border>
    </DockPanel>
    </ScrollViewer>
  </DockPanel>
  </Grid>
</Window>
"@
$w = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
$el = @{}
foreach ($n in "defile", "corps", "defileListe", "lien", "issue", "signe", "titre", "texte", "etapes", "cadreChamp", "libelle", "champ", "cadreGarde", "garde", "cadreFaits", "faits", "cadreListe", "fichiers", "gauche", "boutons") { $el[$n] = $w.FindName($n) }
$w.Icon = [Windows.Media.Imaging.BitmapFrame]::Create([Uri]$Icone)
$pinceau = New-Object Windows.Media.BrushConverter
function Get-Couleur($x) { $pinceau.ConvertFromString($x) }
function Set-Visible($e, $oui) { $e.Visibility = $(if ($oui) { "Visible" } else { "Collapsed" }) }
function New-Texte($t, $couleur, $taille = 14, $haut = 21) {
  $b = New-Object Windows.Controls.TextBlock
  $b.Text = $t; $b.TextWrapping = "Wrap"; $b.FontSize = $taille; $b.LineHeight = $haut; $b.Foreground = Get-Couleur $couleur
  $b
}

# Le seul champ : des chiffres, rien d'autre, qu'ils soient frappes ou colles.
$el.champ.Add_TextChanged({ $t = $el.champ.Text -replace '[^0-9]', ''; if ($t -ne $el.champ.Text) { $el.champ.Text = $t; $el.champ.CaretIndex = $t.Length } })

# Le lien entre HUD et GitHub dit l'etat : trois points au repos, qui s'allument l'un apres l'autre pendant un travail,
# puis une coche, une croix ou un point d'exclamation.
function Set-Lien($e) {
  $el.lien.Children.Clear()
  $fini = $e.ton -in "ok", "mauvais", "attention"
  Set-Visible $el.lien (-not $fini); Set-Visible $el.issue $fini
  if ($fini) {
    $t = $c[$e.ton]; $el.signe.Stroke = Get-Couleur $c.fond; $el.issue.Background = Get-Couleur $t
    $el.signe.Data = [Windows.Media.Geometry]::Parse($(switch ($e.ton) { "ok" { "M 6.5 11.4 L 9.6 14.4 L 15.5 8.2" } "mauvais" { "M 7.8 7.8 L 14.2 14.2 M 14.2 7.8 L 7.8 14.2" } default { "M 11 6.4 L 11 11.8 M 11 15.2 L 11 15.3" } }))
    return
  }
  foreach ($i in 0, 1, 2) {
    $p = New-Object Windows.Shapes.Ellipse
    $p.Width = 5; $p.Height = 5; $p.Margin = "4,0,4,0"
    $p.Fill = Get-Couleur $(if ($e.occupe) { $c.accent } else { $c.doux })
    $p.Opacity = $(if ($e.occupe) { 0.3 } else { 0.55 })
    if ($e.occupe) {
      # Opacite 0,3 -> 1 -> 0,3 en 1,2 s, decalee de 0,2 s par point ; fixe si Windows coupe ses animations.
      $p.Opacity = 0.35 + 0.32 * $i
      if ([Windows.SystemParameters]::ClientAreaAnimation) {
        $a = New-Object Windows.Media.Animation.DoubleAnimation 0.3, 1, ([Windows.Duration][TimeSpan]::FromMilliseconds(600))
        $a.AutoReverse = $true; $a.RepeatBehavior = "Forever"; $a.BeginTime = [TimeSpan]::FromMilliseconds(200 * $i)
        $p.BeginAnimation([Windows.UIElement]::OpacityProperty, $a)
      }
    }
    [void]$el.lien.Children.Add($p)
  }
}

# Un seul ascenseur : la liste ouverte prend la hauteur qui reste et defile seule ; s'il en reste trop peu pour la
# lire (moins de trois lignes), tout defile d'un bloc et la liste se montre entiere.
function Set-Defile($liste) {
  $seule = $false
  if ($liste) { $w.UpdateLayout(); $seule = ($el.defile.ViewportHeight - $el.corps.ActualHeight) -ge 84 }
  $el.defile.VerticalScrollBarVisibility = $(if ($seule) { "Disabled" } else { "Auto" })
  $el.defileListe.VerticalScrollBarVisibility = $(if ($seule) { "Auto" } else { "Disabled" })
  $el.defileListe.ScrollToTop()
}

# Le numero ecrit et le chemin du fichier choisi, rien d'autre : le programme lit le fichier lui-meme. Sans numero,
# aucun fichier n'est demande, et le programme dit ce qui manque.
function Send-Fichier($s) {
  $numero = $el.champ.Text; $chemin = ""
  if ($numero) {
    $dialogue = New-Object Microsoft.Win32.OpenFileDialog
    $dialogue.Title = "Choisis le fichier .pem de ton app"
    $dialogue.Filter = "Fichier .pem|*.pem"
    if (-not $dialogue.ShowDialog($w)) { return }
    $chemin = $dialogue.FileName
  }
  $paquet = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -Compress @{ id = $numero; chemin = $chemin })))
  [Console]::Out.WriteLine("clic " + $s.Tag + " " + $paquet); [Console]::Out.Flush()
}

$script:courant = $null
function Show-Ecran($e) {
  $script:courant = $e
  Set-Lien $e
  $el.defile.ScrollToTop()
  $el.titre.Text = $e.titre
  $el.texte.Children.Clear()
  foreach ($t in $e.texte) { [void]$el.texte.Children.Add((New-Texte $t $c.doux)) }
  Set-Visible $el.texte ($e.texte.Count -gt 0)
  $el.etapes.Children.Clear(); $k = 0
  foreach ($t in $e.etapes) {
    $k++
    $l = New-Object Windows.Controls.DockPanel; $l.Margin = "0,0,0,10"
    $r = New-Object Windows.Controls.Border; $r.Width = 22; $r.Height = 22; $r.CornerRadius = 7; $r.Background = Get-Couleur $c.haut; $r.BorderBrush = Get-Couleur $c.ligne; $r.BorderThickness = 1; $r.Margin = "0,0,12,0"; $r.VerticalAlignment = "Top"
    $q = New-Texte "$k" $c.doux 12 16; $q.HorizontalAlignment = "Center"; $q.VerticalAlignment = "Center"; $r.Child = $q
    if ($e.etapes.Count -gt 1) { [Windows.Controls.DockPanel]::SetDock($r, "Left"); [void]$l.Children.Add($r) }   # une consigne seule ne se numerote pas
    [void]$l.Children.Add((New-Texte $t $c.encre))
    [void]$el.etapes.Children.Add($l)
  }
  Set-Visible $el.etapes ($k -gt 0)
  Set-Visible $el.cadreChamp ([bool]$e.champ)
  $el.libelle.Text = [string]$e.champ.libelle; $el.champ.Text = [string]$e.champ.valeur
  $el.garde.Text = [string]$e.garde; Set-Visible $el.cadreGarde ([bool]$e.garde)
  $el.faits.Children.Clear(); $el.faits.RowDefinitions.Clear(); $el.faits.ColumnDefinitions.Clear()
  foreach ($l in "Auto", "*") { $d = New-Object Windows.Controls.ColumnDefinition; $d.Width = (New-Object Windows.GridLengthConverter).ConvertFromString($l); $el.faits.ColumnDefinitions.Add($d) }
  $i = 0
  foreach ($f in $e.faits) {
    $el.faits.RowDefinitions.Add((New-Object Windows.Controls.RowDefinition))
    $a = New-Texte $f[0] $c.doux 13 19; $b = New-Texte $f[1] $c.encre 13 19
    $b.TextAlignment = "Right"; $b.Margin = "16,4,0,4"; $a.Margin = "0,4,0,4"
    if ($f[0] -eq "Empreinte") { $b.FontFamily = New-Object Windows.Media.FontFamily $mono; $b.FontSize = 12 }
    foreach ($x in $a, $b) { [Windows.Controls.Grid]::SetRow($x, $i); [void]$el.faits.Children.Add($x) }
    [Windows.Controls.Grid]::SetColumn($b, 1); $i++
  }
  Set-Visible $el.cadreFaits ($i -gt 0)
  $el.fichiers.Text = ($e.fichiers -join "`n")
  Set-Visible $el.cadreListe ([bool]$e.listeOuverte)
  Set-Defile ([bool]$e.listeOuverte)
  $el.boutons.Children.Clear(); $el.gauche.Children.Clear()
  $qs = @($e.boutons)
  if ($e.fichiers.Count -gt 0) { $qs += [pscustomobject]@{ id = "voir"; texte = $(if ($e.listeOuverte) { "Masquer les fichiers" } else { $e.voir }); principal = $false } }
  foreach ($q in $qs) {
    $b = New-Object Windows.Controls.Button
    $b.Style = $w.FindResource("Geste"); $b.Content = $q.texte; $b.Tag = "$($e.n) $($q.id)"
    if ($q.principal) { $b.Background = Get-Couleur $c.encre; $b.BorderBrush = $b.Background; $b.Foreground = Get-Couleur $c.surEncre; $b.FontWeight = "SemiBold" }
    # La liste s'ouvre ici : ce clic ne repart pas, il ne dit rien de l'accord.
    if ($q.id -eq "voir") { $b.Add_Click({ $e = $script:courant; $e | Add-Member -Force listeOuverte (-not $e.listeOuverte); Show-Ecran $e; if ($e.listeOuverte -and $el.defile.VerticalScrollBarVisibility -eq "Auto") { $w.UpdateLayout(); $el.cadreListe.BringIntoView() } }) }
    elseif ($q.saisie) { $b.Add_Click({ param($s, $ev) Send-Fichier $s }) }
    else { $b.Add_Click({ param($s, $ev) [Console]::Out.WriteLine("clic " + $s.Tag); [Console]::Out.Flush() }) }
    if ($q.id -eq "voir") { $b.Background = "Transparent"; $b.BorderBrush = "Transparent"; $b.Foreground = Get-Couleur $c.doux; $b.Margin = "-10,0,0,0"; $b.Padding = "10,0"; [void]$el.gauche.Children.Add($b) }
    else { [void]$el.boutons.Children.Insert(0, $b) }
  }
}

function Set-Devant {
  $h = (New-Object Windows.Interop.WindowInteropHelper $w).Handle
  if ($w.WindowState -eq "Minimized") { $w.WindowState = "Normal" }
  [void][Hud.Win]::ShowWindow($h, 5)
  $w.Topmost = $true; [void]$w.Activate(); [void][Hud.Win]::SetForegroundWindow($h); $w.Topmost = $false
}

# L'entree est lue sans bloquer la fenetre : une lecture en attente, regardee dix fois par seconde.
$lecteur = New-Object IO.StreamReader ([Console]::OpenStandardInput()), (New-Object Text.UTF8Encoding $false)
$script:lecture = $lecteur.ReadLineAsync()
$minuteur = New-Object Windows.Threading.DispatcherTimer
$minuteur.Interval = [TimeSpan]::FromMilliseconds(100)
$minuteur.Add_Tick({
  while ($script:lecture.IsCompleted) {
    $l = $script:lecture.Result
    if ($null -eq $l) { $minuteur.Stop(); $w.Close(); return }
    $m = $l | ConvertFrom-Json
    if ($m.devant) { Set-Devant } else { Show-Ecran $m }
    $script:lecture = $lecteur.ReadLineAsync()
  }
})
$w.Add_SourceInitialized({
  # Le cadre suit le theme (20), et la barre de titre prend la couleur du fond (35, Windows 11 ; ailleurs, sans effet).
  $h = (New-Object Windows.Interop.WindowInteropHelper $w).Handle
  $v = [int]($clair -eq 0); [void][Hud.Win]::DwmSetWindowAttribute($h, 20, [ref]$v, 4)
  $f = Get-Couleur $c.fond; $v = [int]$f.Color.R + 256 * $f.Color.G + 65536 * $f.Color.B; [void][Hud.Win]::DwmSetWindowAttribute($h, 35, [ref]$v, 4)
})
$w.Add_ContentRendered({ Set-Devant })
$w.Add_Loaded({ $minuteur.Start(); [void][Hud.Win]::ShowWindow((New-Object Windows.Interop.WindowInteropHelper $w).Handle, 5) })
[void]$w.ShowDialog()
