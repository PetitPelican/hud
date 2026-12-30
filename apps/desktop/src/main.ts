// L'application de bureau : une fenêtre sur le cockpit, le service lancé et
// arrêté avec elle, une icône dans la zone de notification, et les
// notifications du système quand un agent a besoin de l'humain.
//
// Rien ici n'attend au premier niveau : Electron ne dit « prêt » qu'une fois ce
// fichier entièrement chargé, et l'attendre avant le bloquerait pour toujours.
import { app, BrowserWindow, Menu, Notification, Tray, dialog, nativeImage, nativeTheme, screen, session, shell, type MenuItemConstructorOptions, type NativeImage } from "electron";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, watchFile, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDir, loadToken } from "../../daemon/src/config.ts";
import { APP_ID, COOKIE, allowed, decide, fitBounds, gesteRecent, iconesBureau, inside, outside, overlay, readSettings, remoteUrl, toast, trayText, urgent, waitingSessions } from "./plan.ts";
import { fichierApparence, LOGO_DU_SERVICE, logoGarde, type LogoChoisi } from "../../daemon/src/apparence.ts";
import { freePort, launch, probe, waitReady, type Launched } from "./service.ts";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";
import { JETON_REFUSE } from "../../../packages/protocol/src/reseau.ts";

const here = import.meta.dirname;
const root = join(here, "..", "..", ".."); // le dépôt — ou le dossier de l'application une fois empaquetée
const ENTRY = process.env.COCKPIT_SERVICE_ENTRY || join(root, "apps", "daemon", "src", "main.ts");
// Les icônes suivent le logo choisi dans les réglages, que le service garde (demande de l'humain, 28/12).
// La fenêtre : le .ico, où Windows prend l'image dessinée pour chaque taille (à 125 %, une image
// de 512 réduite à 20 points était floue).
const ASSETS = join(here, "..", "assets");
let logo: LogoChoisi = LOGO_DU_SERVICE;
const icones = () => iconesBureau(ASSETS, logo, process.platform, process.execPath);
const MAC = process.platform === "darwin";
const HIDDEN = process.argv.includes("--hidden"); // lancée à l'ouverture de session : pas de fenêtre, l'icône seule
const FUSED = (process.platform === "win32" || MAC) && process.env.COCKPIT_TITLEBAR !== "system"; // barre de titre fondue dans l'écran

app.setName("HUD");
if (process.env.COCKPIT_DESKTOP_HOME) app.setPath("userData", process.env.COCKPIT_DESKTOP_HOME);
// Windows range les notifications et l'icône de la barre des tâches sous ce nom ; il ne montre
// les notifications d'une application que si son raccourci du menu Démarrer porte le même.
app.setAppUserModelId(app.isPackaged ? APP_ID : process.execPath);

const home = app.getPath("userData");
const LOG = join(home, "cockpit.log");
const STATE = join(home, "window.json");

function log(line: string): void {
  try {
    mkdirSync(home, { recursive: true });
    appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* un journal qui ne s'écrit pas n'arrête pas l'application */
  }
}
// Le journal ne grossit pas sans fin : au-delà de deux mégaoctets, l'ancien est mis de côté.
try {
  if (existsSync(LOG) && statSync(LOG).size > 2 * 1024 * 1024) renameSync(LOG, LOG + ".1");
} catch {
  /* on écrira à la suite */
}

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let service: Launched | null = null;
let origin = "";
let token: string | null = null; // le jeton du cockpit local ; `null` quand le cockpit est ailleurs
let quitting = false;
let stopped = false;
/** Une session suivie, et le poste où elle tourne (`null` : celui-ci). */
type Suivie = SessionSummary & { poste: string | null };
const sessions = new Map<string, Suivie>();
/** Les postes distants enregistrés, par identifiant : leur nom, et de quoi cesser de les suivre. */
const postes = new Map<string, { nom: string; arreter: () => void }>();
const cle = (poste: string | null, id: string) => `${poste ?? ""}/${id}`;
const toasts = new Map<string, Notification>();
let dot: NativeImage | null = null;

// ── démarrage ───────────────────────────────────────────────────────────

const SHORTCUT = process.argv.includes("--shortcut") ? "create" : process.argv.includes("--unshortcut") ? "remove" : null;
// Un port de débogage ouvert donnerait la fenêtre, donc le jeton, à tout programme du poste (audit du CTO, 22/12).
const DEBOGAGE = app.commandLine.hasSwitch("remote-debugging-port") || app.commandLine.hasSwitch("remote-debugging-pipe");
if (DEBOGAGE) {
  app.exit(1);
} else if (SHORTCUT) {
  // Pose (ou retire) le raccourci du menu Démarrer, puis sort : c'est l'installation qui le demande.
  void app.whenReady().then(() => app.exit(shortcut(SHORTCUT === "create") ? 0 : 1));
} else if (!app.requestSingleInstanceLock()) {
  app.quit(); // une seule application à la fois : la seconde réveille la première et s'en va
} else if (process.argv.includes("--quit")) {
  app.quit(); // « quitte » demandé alors que rien ne tourne : rien à faire
} else {
  // Relancer l'application la remet devant ; la relancer avec « --quit » l'arrête proprement, service compris.
  app.on("second-instance", (_e, argv) => (argv.includes("--quit") ? void quit() : show()));
  app.on("activate", () => show());
  app.on("window-all-closed", () => {
    /* fenêtre fermée, l'application reste dans la zone de notification */
  });
  app.on("before-quit", (e) => {
    if (stopped) return;
    e.preventDefault();
    void quit();
  });
  process.on("uncaughtException", (e) => log("erreur : " + (e.stack ?? e.message)));
  process.on("unhandledRejection", (e) => log("erreur : " + String((e as Error)?.stack ?? e)));
  void app.whenReady().then(start).catch(fatal);
}

/** Le raccourci du menu Démarrer de cet utilisateur, au nom que Windows attend pour les notifications. */
const raccourciMenu = () => join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "HUD.lnk");

function shortcut(on: boolean): boolean {
  if (process.platform !== "win32") return true;
  const lnk = raccourciMenu();
  logo = logoGarde(dataDir()) ?? LOGO_DU_SERVICE; // le raccourci posé à l'installation porte déjà le logo choisi
  try {
    if (!on) {
      if (existsSync(lnk)) unlinkSync(lnk);
      return true;
    }
    return shell.writeShortcutLink(lnk, { target: process.execPath, cwd: dirname(process.execPath), description: "Piloter ses agents", appUserModelId: APP_ID, icon: icones().raccourci, iconIndex: 0 });
  } catch (e) {
    log("raccourci : " + (e as Error).message);
    return false;
  }
}

function fatal(e: unknown): void {
  const message = (e as Error)?.message ?? String(e);
  log("démarrage impossible : " + message);
  if (process.env.COCKPIT_DESKTOP_QUIET !== "1") dialog.showErrorBox("HUD", `HUD n'a pas pu démarrer : ${message}.\n\nLe détail est dans ${LOG}`);
  stopped = true;
  void service?.stop().finally(() => app.exit(1));
  if (!service) app.exit(1);
}

async function start(): Promise<void> {
  const settings = readSettings(existsSync(join(home, "desktop.json")) ? readFileSync(join(home, "desktop.json"), "utf8") : null);
  const remote = remoteUrl(process.env.COCKPIT_URL) ?? settings.url;
  if (remote) {
    // Le cockpit tourne ailleurs (une autre machine) : la fenêtre s'y branche, rien n'est lancé ici.
    origin = remote;
    log("cockpit distant : " + origin);
  } else {
    token = loadToken(dataDir());
    const wanted = Number(process.env.COCKPIT_PORT || 4400);
    const what = decide(await probe(wanted, token));
    if (what === "attach") {
      origin = `http://127.0.0.1:${wanted}`;
      log("cockpit déjà en marche sur le port " + wanted + " : on s'y branche");
    } else {
      const port = what === "spawn" ? wanted : await freePort();
      await startService(port);
      origin = `http://127.0.0.1:${port}`;
    }
    // La fenêtre est connectée d'office, par une connexion que le service tire pour elle : le témoin ne porte
    // jamais le jeton maître (audit du CTO, 22/12), et rien ne passe par une adresse.
    await connecter(origin, token);
  }
  guard();
  menu();
  if (!remote) suivreLogo();
  const trayImg = nativeImage.createFromPath(icones().plateau);
  if (MAC) trayImg.setTemplateImage(true);
  tray = new Tray(trayImg);
  if (!MAC) tray.on("click", () => show());
  refresh();
  createWindow();
  watch();
}

/**
 * Le logo choisi, gardé par le service de ce poste : lu au démarrage, puis suivi. Quand il change, la
 * fenêtre, la barre des tâches, le plateau, le Dock et le raccourci du menu Démarrer prennent sa série.
 */
function suivreLogo(): void {
  const dir = dataDir();
  logo = logoGarde(dir) ?? LOGO_DU_SERVICE;
  watchFile(fichierApparence(dir), { interval: 1000 }, () => {
    const l = logoGarde(dir) ?? LOGO_DU_SERVICE;
    if (l === logo) return;
    logo = l;
    const i = icones();
    log("logo : " + l);
    win?.setIcon(i.fenetre);
    tray?.setImage(nativeImage.createFromPath(i.plateau));
    if (process.platform === "darwin") app.dock?.setIcon(i.notification);
    if (process.platform === "win32" && existsSync(raccourciMenu())) {
      try {
        shell.writeShortcutLink(raccourciMenu(), "replace", { ...shell.readShortcutLink(raccourciMenu()), icon: i.raccourci, iconIndex: 0 });
      } catch (e) {
        log("raccourci : " + (e as Error).message);
      }
    }
  });
  if (process.platform === "darwin" && logo !== LOGO_DU_SERVICE) app.dock?.setIcon(icones().notification);
}

/** Ouvre une connexion pour la fenêtre et pose son témoin ; en cas d'échec, la fenêtre montre l'écran de connexion. */
async function connecter(base: string, jeton: string): Promise<void> {
  try {
    // La connexion d'un lancement précédent, si elle tient : on n'en tire pas une par lancement.
    const garde = (await session.defaultSession.cookies.get({ url: base, name: COOKIE }))[0];
    if (garde) {
      const t = await fetch(base + "/api/connexion", { headers: { authorization: "Bearer " + decodeURIComponent(garde.value) } }).catch(() => null);
      const reste = t?.ok ? ((await t.json()) as { reste?: number | null }).reste : null;
      if (typeof reste === "number" && reste > 0) {
        // Le témoin suit l'échéance du service, prolongée ou non par cette vérification.
        await session.defaultSession.cookies.set({ url: base, name: COOKIE, value: garde.value, httpOnly: true, sameSite: "strict", expirationDate: Math.floor(Date.now() / 1000) + reste });
        return;
      }
    }
    const r = await fetch(base + "/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: jeton }) });
    const brut = r.ok ? r.headers.get("set-cookie") : null;
    const m = brut ? new RegExp("^" + COOKIE + "=([^;]+);.*Max-Age=(\\d+)").exec(brut) : null;
    if (!m) throw new Error(`le service a répondu ${r.status} sans témoin`);
    const expirationDate = Math.floor(Date.now() / 1000) + Number(m[2]);
    await session.defaultSession.cookies.set({ url: base, name: COOKIE, value: m[1]!, httpOnly: true, sameSite: "strict", expirationDate });
  } catch (e) {
    log("connexion de la fenêtre impossible : " + (e instanceof Error ? e.message : String(e)));
  }
}

async function startService(port: number): Promise<void> {
  log("lancement du service sur le port " + port);
  const s = launch({ entry: ENTRY, port, log });
  service = s;
  void s.exited.then((code) => {
    if (service !== s) return;
    service = null;
    log("service sorti, code " + code);
    // Code 0 : un arrêt demandé (l'installation, « Arrêter HUD ») ; la fenêtre s'en va avec lui, sans alerte.
    if (!quitting) void (code === 0 ? quit() : crashed(port));
  });
  await waitReady(port, s);
}

/** Le service est tombé en marche : on le dit, et on propose de le relancer. */
async function crashed(port: number): Promise<void> {
  if (process.env.COCKPIT_DESKTOP_QUIET === "1") return void quit();
  const { response } = await dialog.showMessageBox({ type: "warning", title: "HUD", message: "Le service de HUD s'est arrêté.", detail: `Les agents en cours se sont arrêtés avec lui. Le détail est dans ${LOG}`, buttons: ["Relancer", "Quitter"], defaultId: 0, cancelId: 1 });
  if (response !== 0) return void quit();
  try {
    await startService(port);
    win?.webContents.reload();
  } catch (e) {
    fatal(e);
  }
}

// ── la fenêtre ──────────────────────────────────────────────────────────

/** Ce qui a le droit de sortir : le cockpit reste dans la fenêtre, le web part au navigateur, le reste nulle part. */
function guard(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, done, details) => done(allowed(permission, details.requestingUrl, origin)));
  ses.setPermissionCheckHandler((_wc, permission, requester) => allowed(permission, requester, origin));
  app.on("web-contents-created", (_e, wc) => {
    wc.setWindowOpenHandler(({ url }) => {
      // Un fichier ou une image du cockpit s'ouvre dans une fenêtre à nous, aussi fermée que la première. `plugins` :
      // la visionneuse PDF de Chromium n'y tourne qu'ainsi (l'écran ouvre un PDF dans une fenêtre, jamais en cadre) ;
      // elle reste isolée du cockpit, sans Node (mesuré dans Edge le 22/12 : le PDF ne joint rien hors de sa visionneuse).
      if (inside(url, origin)) return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: icones().fenetre, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, plugins: true } } };
      if (outside(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    let geste = 0; // la dernière fois que l'humain a cliqué ou tapé dans cette page
    wc.on("will-navigate", (e, url) => {
      if (inside(url, origin)) return;
      e.preventDefault();
      // Une page qui se dirige seule n'ouvre rien : son adresse peut porter ce qu'elle a lu (audit d'Archi, 28/12, H3).
      // Les liens de HUD demandent une fenêtre neuve et passent par la ligne du dessus.
      if (outside(url) && gesteRecent(geste, Date.now())) void shell.openExternal(url);
    });
    wc.on("input-event", (_ev, entree) => {
      if (entree.type === "mouseDown" || entree.type === "touchStart" || entree.type === "keyDown" || entree.type === "rawKeyDown") geste = Date.now();
    });
    wc.on("will-attach-webview", (e) => e.preventDefault());
  });
}

function createWindow(): void {
  const place = fitBounds(readJson(STATE), screen.getAllDisplays().map((d) => d.workArea));
  const w = new BrowserWindow({
    width: place.width,
    height: place.height,
    ...(place.x !== undefined && place.y !== undefined ? { x: place.x, y: place.y } : {}),
    minWidth: 380,
    minHeight: 520,
    show: false,
    title: "HUD",
    icon: icones().fenetre,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#191918" : "#FAF9F5",
    // Pas de barre de titre à part : sous Windows les trois boutons se posent en haut à droite,
    // sous macOS les feux tricolores s'intègrent en haut à gauche comme dans l'app Claude.
    ...(FUSED
      ? MAC
        ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 14, y: 14 } }
        : { titleBarStyle: "hidden" as const, titleBarOverlay: overlay(null, nativeTheme.shouldUseDarkColors) }
      : {}),
    // L'écran apprend par là qu'il est dans l'application, et si le cockpit est celui de cette machine.
    webPreferences: { preload: join(here, "preload.cjs"), additionalArguments: [...(FUSED ? ["--cockpit-fused"] : []), ...(MAC ? ["--cockpit-mac"] : []), ...(token ? ["--cockpit-local"] : [])], contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true },
  });
  win = w;
  // L'écran annonce sa couleur de fond (thème clair, sombre, ou forcé) : les boutons de la fenêtre la suivent (Windows).
  if (FUSED && !MAC) w.webContents.on("did-change-theme-color", (_e, color) => w.setTitleBarOverlay(overlay(color, nativeTheme.shouldUseDarkColors)));
  if (!MAC) w.setMenuBarVisibility(false); // le menu ne sert qu'à porter les raccourcis ; Alt reste à l'écran
  if (place.maximized) w.maximize();
  w.once("ready-to-show", () => {
    if (!HIDDEN) w.show();
  });
  w.on("focus", () => w.flashFrame(false));
  w.on("close", (e) => {
    remember();
    if (quitting) return;
    // Fermer la fenêtre ne coupe pas les agents : l'application reste dans la zone de notification.
    e.preventDefault();
    w.hide();
    hint();
  });
  w.on("closed", () => {
    if (win === w) win = null;
  });
  // Le cockpit ne répond pas (machine distante éteinte, service en train de repartir) : on réessaie.
  w.webContents.on("did-fail-load", (_e, code, why, _url, isMain) => {
    if (!isMain || quitting || code === -3) return;
    log(`écran injoignable (${why}) : nouvel essai dans 3 s`);
    setTimeout(() => {
      if (win === w && !quitting) void w.loadURL(origin + "/").catch(() => undefined);
    }, 3000);
  });
  void w.loadURL(origin + "/").catch(() => undefined);
}

function remember(): void {
  if (!win) return;
  try {
    const hinted = (readJson(STATE) as { hinted?: boolean } | null)?.hinted === true;
    writeFileSync(STATE, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized(), hinted }) + "\n");
  } catch {
    /* la place sera celle d'avant */
  }
}

/** La première fois que la fenêtre se ferme, dire où l'application est restée. */
function hint(): void {
  const state = (readJson(STATE) as Record<string, unknown> | null) ?? {};
  if (state.hinted === true) return;
  try {
    writeFileSync(STATE, JSON.stringify({ ...state, hinted: true }) + "\n");
  } catch {
    /* on le redira */
  }
  if (process.platform === "win32") tray?.displayBalloon({ title: "HUD reste ouvert", content: "Les agents continuent. Un clic sur cette icône rouvre la fenêtre ; clic droit, « Quitter », pour tout arrêter.", iconType: "info" });
}

function show(sessionId?: string, poste: string | null = null): void {
  if (!win) createWindow();
  const w = win!;
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
  if (sessionId) w.webContents.send("open-session", sessionId, poste);
}

function menu(): void {
  const dev: MenuItemConstructorOptions[] = app.isPackaged ? [] : [{ role: "toggleDevTools", label: "Outils de développement" }];
  if (MAC) {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "HUD",
          submenu: [
            { role: "about", label: "À propos de HUD" },
            { type: "separator" },
            { role: "hide", label: "Masquer HUD" },
            { role: "hideOthers", label: "Masquer les autres" },
            { role: "unhide", label: "Tout afficher" },
            { type: "separator" },
            { label: "Quitter HUD", accelerator: "CommandOrControl+Q", click: () => void quit() },
          ],
        },
        { role: "editMenu", label: "Édition" },
        {
          label: "Affichage",
          submenu: [
            { role: "reload", label: "Recharger" },
            { type: "separator" },
            { role: "zoomIn", label: "Agrandir", accelerator: "CommandOrControl+=" },
            { role: "zoomOut", label: "Réduire" },
            { role: "resetZoom", label: "Taille normale" },
            { type: "separator" },
            { role: "togglefullscreen", label: "Plein écran" },
            ...dev,
          ],
        },
        { role: "windowMenu", label: "Fenêtre" },
      ]),
    );
    return;
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "HUD",
        submenu: [{ role: "reload", label: "Recharger" }, { role: "zoomIn", label: "Agrandir", accelerator: "CommandOrControl+=" }, { role: "zoomOut", label: "Réduire" }, { role: "resetZoom", label: "Taille normale" }, { role: "togglefullscreen", label: "Plein écran" }, ...dev, { type: "separator" }, { label: "Quitter", accelerator: "CommandOrControl+Q", click: () => void quit() }],
      },
      { role: "editMenu", label: "Édition" },
    ]),
  );
}

// ── la zone de notification ─────────────────────────────────────────────

function refresh(): void {
  if (!tray) return;
  const waiting = waitingSessions(sessions.values());
  tray.setToolTip(trayText(sessions.values()));
  const login: MenuItemConstructorOptions[] = app.isPackaged
    ? [{ label: "Lancer à l'ouverture de session", type: "checkbox", checked: app.getLoginItemSettings({ args: ["--hidden"] }).openAtLogin, click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ["--hidden"] }) }, { type: "separator" }]
    : [];
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Ouvrir HUD", click: () => show() },
      ...(waiting.length ? [{ type: "separator" } as MenuItemConstructorOptions, ...waiting.map((s): MenuItemConstructorOptions => ({ label: `${s.title.slice(0, 48)}${s.poste ? ` · ${postes.get(s.poste)?.nom ?? ""}` : ""} — t'attend`, click: () => show(s.id, s.poste) }))] : []),
      { type: "separator" },
      ...login,
      { label: "Quitter", click: () => void quit() },
    ]),
  );
  // Sur l'icône de la barre des tâches / du Dock : une pastille tant qu'une session attend.
  if (process.platform === "win32" && win) win.setOverlayIcon(waiting.length ? (dot ??= pastille()) : null, waiting.length ? trayText(sessions.values()) : "");
  if (MAC && app.dock) app.dock.setBadge(waiting.length ? String(waiting.length) : "");
}

/** Une pastille ronde, dessinée point par point : aucune image à embarquer. */
function pastille(size = 32): NativeImage {
  const px = Buffer.alloc(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x - c, y - c) > size / 2 - 1) continue;
      px.set([0x2a, 0x6a, 0xd9, 0xff], (y * size + x) * 4); // bleu, vert, rouge, opacité : l'orange du cockpit
    }
  }
  return nativeImage.createFromBitmap(px, { width: size, height: size });
}

/** L'humain regarde-t-il ce poste ? L'écran affiché dit lequel ; sans réponse de lui, celui-ci. */
async function regarde(poste: string | null): Promise<boolean> {
  if (!win || !win.isVisible() || !win.isFocused()) return false;
  const affiche: unknown = await win.webContents.executeJavaScript('document.documentElement.dataset.poste ?? ""').catch(() => "");
  return affiche === (poste ?? "");
}

/** Une session a changé : la retenir, et prévenir si ça le mérite (`premiere` : l'état trouvé en arrivant ne prévient de rien). */
async function note(s: SessionSummary, poste: string | null, premiere: boolean): Promise<void> {
  const k = cle(poste, s.id);
  const before = sessions.get(k)?.status;
  sessions.set(k, { ...s, poste });
  if (premiere) return;
  const t = toast(before, s, false, poste ? postes.get(poste)?.nom : undefined);
  if (!t || (await regarde(poste))) return;
  toasts.get(k)?.close(); // une session ne s'empile pas : sa dernière nouvelle remplace la précédente
  const n = new Notification({ title: t.title, body: t.body, icon: icones().notification });
  n.on("click", () => show(s.id, poste));
  n.on("close", () => {
    if (toasts.get(k) === n) toasts.delete(k);
  });
  toasts.set(k, n);
  n.show();
  log(`notification : ${t.body} (session ${s.id.slice(0, 8)}${poste ? ", poste distant" : ""})`);
  if (urgent(s.status)) {
    win?.flashFrame(true);
    if (MAC && app.dock) app.dock.bounce("informational");
  }
}

/** Le jeton à présenter au fil : le nôtre, ou celui que la fenêtre a reçu en se connectant à un cockpit distant. */
async function bearer(): Promise<string | null> {
  if (token) return token;
  const found = await session.defaultSession.cookies.get({ url: origin, name: COOKIE });
  return found[0] ? decodeURIComponent(found[0].value) : null;
}

/**
 * Suit l'état des sessions d'un poste par le fil du service, comme un écran de plus, et se rebranche s'il casse.
 * Un poste distant passe par le relais du service d'ici, qui garde son jeton. Rend de quoi cesser.
 */
function suivre(poste: string | null): () => void {
  let delay = 1000;
  let fini = false;
  let attente: NodeJS.Timeout | undefined;
  let courant: WebSocket | null = null;
  const again = () => {
    if (quitting || fini) return;
    attente = setTimeout(() => void open(), delay);
    delay = Math.min(delay * 2, poste ? 120_000 : 15_000); // un poste éteint se redemande sans insister
  };
  const oublier = () => {
    for (const [k, s] of [...sessions]) if (s.poste === poste) sessions.delete(k);
    refresh();
  };
  const open = async (): Promise<void> => {
    if (quitting || fini) return;
    const b = await bearer().catch(() => null);
    if (fini) return;
    if (!b) return again(); // cockpit distant, pas encore connecté
    let ws: WebSocket;
    try {
      // L'en-tête d'autorisation n'est pas dans la norme du navigateur ; le WebSocket de Node l'accepte.
      const chemin = poste ? `/ws/host/${encodeURIComponent(poste)}` : "/ws";
      ws = new (WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => WebSocket)(origin.replace(/^http/, "ws") + chemin, { headers: { authorization: "Bearer " + b } });
    } catch (e) {
      log("fil : " + (e as Error).message);
      return again();
    }
    courant = ws;
    let seeded = false;
    let entendu = Date.now();
    const ping = setInterval(() => {
      // Un poste endormi ne ferme pas son fil : plus un mot, on le refait.
      if (Date.now() - entendu > 90_000) ws.close();
      else if (ws.readyState === 1) ws.send(JSON.stringify({ type: "ping" }));
    }, 30_000);
    ws.addEventListener("message", (e) => {
      entendu = Date.now();
      let m: { type?: string; sessions?: SessionSummary[]; session?: SessionSummary };
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (fini) return;
      if (m.type === "sessions" && Array.isArray(m.sessions)) {
        delay = 1000; // le poste a vraiment répondu
        const alive = new Set(m.sessions.map((s) => s.id));
        for (const [k, s] of [...sessions]) if (s.poste === poste && !alive.has(s.id)) sessions.delete(k);
        for (const s of m.sessions) void note(s, poste, !seeded);
        seeded = true;
      } else if (m.type === "session" && m.session) void note(m.session, poste, !seeded);
      else return;
      refresh();
    });
    ws.addEventListener("close", (e) => {
      clearInterval(ping);
      if (e.code === JETON_REFUSE) delay = 600_000; // rien ne changera avant un autre jeton
      if (poste) oublier(); // son état n'est plus connu : il n'attend plus rien de nous
      again();
    });
    ws.addEventListener("error", () => undefined);
  };
  void open();
  return () => {
    fini = true;
    clearTimeout(attente);
    courant?.close();
    oublier();
  };
}

/** Suit aussi chaque poste distant enregistré : ses agents préviennent comme ceux d'ici. La liste se relit chaque minute. */
async function suivrePostes(): Promise<void> {
  try {
    const b = await bearer();
    if (!b) return;
    const r = await fetch(`${origin}/api/hosts`, { headers: { authorization: "Bearer " + b }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return;
    const { hosts } = (await r.json()) as { hosts: { id: string; name: string }[] };
    for (const [id, p] of [...postes])
      if (!hosts.some((h) => h.id === id)) {
        postes.delete(id);
        p.arreter();
      }
    for (const h of hosts) {
      const p = postes.get(h.id);
      if (p) p.nom = h.name;
      else postes.set(h.id, { nom: h.name, arreter: suivre(h.id) });
    }
  } catch (e) {
    log("postes distants : " + (e as Error).message); // relu à la minute suivante
  }
}

function watch(): void {
  suivre(null);
  void suivrePostes();
  setInterval(() => void (quitting || suivrePostes()), 60_000);
}

// ── arrêt ───────────────────────────────────────────────────────────────

/** Quitter pour de bon : la fenêtre, puis le service — qui éteint ses agents avant de sortir. */
async function quit(): Promise<void> {
  if (quitting) return;
  quitting = true;
  remember();
  log("arrêt demandé");
  try {
    await service?.stop();
  } finally {
    stopped = true;
    tray?.destroy();
    app.quit();
  }
}
