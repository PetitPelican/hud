// Le banc des parcours d'écran : le vrai service dans un dossier neuf, le faux agent des essais, et un navigateur sans
// fenêtre qui clique là où un humain cliquerait. Rien du poste n'est lu ni touché, aucun port fixe.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { freePort, launch, waitReady } from "../../apps/desktop/src/service.ts";

const racine = join(import.meta.dirname, "..", "..");
const ECHECS = join(racine, "parcours-echecs");
export const JETON = "parcours-jeton-local-0123456789";
/** Les écrans joués : un ordinateur, un portable étroit, un téléphone. */
export const ORDINATEUR = { largeur: 1440, hauteur: 900, tactile: false };
export const ETROIT = { largeur: 1024, hauteur: 700, tactile: false };
export const TELEPHONE = { largeur: 390, hauteur: 844, tactile: true };
export type Taille = typeof ORDINATEUR;
/** Les animations se jouent, quel que soit le réglage « moins de mouvement » de la machine. */
const MOUVEMENT = { name: "prefers-reduced-motion", value: "no-preference" };

function navigateur(): string {
  const candidats = [
    process.env.HUD_NAVIGATEUR,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ].filter((c): c is string => Boolean(c));
  const vu = candidats.find((c) => existsSync(c));
  if (!vu) throw new Error("aucun navigateur trouvé (Edge ou Chrome) : donne son chemin dans HUD_NAVIGATEUR");
  return vu;
}

/**
 * Ferme le navigateur que le banc a lancé, attend sa fin, puis supprime son profil. Un arrêt forcé rendait la main avant
 * que Windows ait lâché les fichiers, et la suppression échouait en EPERM : on lui demande de se fermer (`Browser.close`),
 * et on n'arrête de force que ce processus-là s'il n'obéit pas, ce qui se dit.
 */
async function eteindre(processus: ChildProcess, profil: string): Promise<void> {
  const fini = () => processus.exitCode !== null || processus.signalCode !== null || !processus.pid;
  let refus: Error | undefined;
  try {
    const [port, chemin] = readFileSync(join(profil, "DevToolsActivePort"), "utf8").split("\n") as [string, string];
    const fil = new WebSocket(`ws://127.0.0.1:${port.trim()}${chemin.trim()}`);
    await new Promise<void>((ok, non) => (fil.addEventListener("open", () => ok()), fil.addEventListener("error", () => non(new Error("le navigateur ne répond pas à sa fermeture")))));
    fil.send(JSON.stringify({ id: 1, method: "Browser.close" }));
    await attendre("la fin du navigateur", fini, 20_000);
  } catch (e) {
    refus = e as Error;
  }
  if (!fini()) {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(processus.pid), "/T", "/F"]);
    else processus.kill("SIGKILL");
    // Poste saturé : Windows a mis plus de 40 s à finir un navigateur déjà arrêté (30/12).
    await attendre("la fin du navigateur arrêté de force", fini, 90_000);
  }
  await supprimer(profil);
  if (refus) throw new Error(`le navigateur ne s'est pas fermé de lui-même : ${refus.message}`, { cause: refus });
}

/** Ses sous-processus finissent juste après lui : tant que Windows tient un fichier, on patiente ; passé le délai, l'erreur sort. */
async function supprimer(dossier: string, ms = 20_000): Promise<void> {
  for (const fin = Date.now() + ms; ; await pause(100)) {
    try {
      return rmSync(dossier, { recursive: true, force: true });
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (!["EPERM", "EBUSY", "ENOTEMPTY"].includes(code) || Date.now() > fin) throw e;
    }
  }
}

/** Attend qu'une chose devienne vraie et la rend ; l'échec dit ce qui manquait. */
export async function attendre<T>(quoi: string, lire: () => Promise<T> | T, ms = 15_000): Promise<NonNullable<T>> {
  for (const fin = Date.now() + ms; ; await pause(100)) {
    const v = await lire();
    if (v) return v as NonNullable<T>;
    if (Date.now() > fin) throw new Error(`jamais vu en ${ms / 1000} s : ${quoi}`);
  }
}

export type Hud = { base: string; projets: string; donnees: string; maison: string; fermer: () => Promise<void> };

/** `env` : les réglages propres à un parcours (un faux paquet, par exemple) ; ils passent devant ceux du banc. */
export async function demarrerHud(options: { env?: Record<string, string> } = {}): Promise<Hud> {
  if (!existsSync(join(racine, "apps", "web", "dist", "index.html"))) throw new Error("l'écran n'est pas construit : npm run build");
  const dossier = mkdtempSync(join(tmpdir(), "hud-parcours-"));
  const [donnees, projets, maison, corbeille] = ["donnees", "projets", "maison", "corbeille"].map((d) => join(dossier, d)) as [string, string, string, string];
  for (const d of [donnees, maison, corbeille, join(projets, "Projet-essai"), join(projets, "Equipe", "agents", "OPS"), join(projets, "Equipe", "agents", "QA")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(projets, "Projet-essai", "note.txt"), "note d'essai\n");
  const connecte = join(dossier, "compte-claude");
  writeFileSync(connecte, "1");
  // Ni réglages HUD hérités, ni dossier personnel, ni paquet du poste.
  const herite = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(COCKPIT_|CLAUDE|ANTHROPIC_|HUD_|FAKE_)/i.test(k)));
  const journal: string[] = [];
  const port = await freePort();
  const service = launch({
    entry: join(racine, "apps", "daemon", "src", "main.ts"),
    port,
    env: {
      ...herite,
      HOME: maison,
      USERPROFILE: maison,
      COCKPIT_HOME: donnees,
      COCKPIT_ROOTS: projets,
      COCKPIT_TOKEN: JETON,
      COCKPIT_SUIVI: "0",
      // Ce qu'un parcours supprime ne va jamais dans la vraie Corbeille.
      HUD_CORBEILLE_ESSAI: corbeille,
      COCKPIT_KEEP_AWAKE: "0",
      COCKPIT_CLAUDE_APP_DIR: join(dossier, "sans-app-claude"),
      HUD_HARNAIS_ROOT: join(dossier, "sans-paquet"),
      COCKPIT_AGENT_CLAUDE: JSON.stringify([process.execPath, join(racine, "apps", "daemon", "test", "fake-agent.mjs")]),
      // Claude seul, comme sur un poste neuf : un OpenCode ou un Antigravity installé ici changerait les écrans.
      COCKPIT_OPENCODE: join(dossier, "sans-opencode"),
      COCKPIT_AGY: join(dossier, "sans-antigravity"),
      FAKE_AUTH_FILE: connecte,
      // Comme le vrai Claude : relancé, il reprend une conversation sans la redire.
      FAKE_RESUME: "1",
      FAKE_LOAD_ANY: "1",
      ...options.env,
    },
    log: (l) => journal.push(l),
  });
  const fermer = async () => {
    await service.stop(20_000);
    rmSync(dossier, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  };
  try {
    await waitReady(port, service, 60_000);
  } catch (e) {
    console.error(journal.join("\n"));
    await fermer();
    throw e;
  }
  return { base: `http://127.0.0.1:${port}`, projets, donnees, maison, fermer };
}

type Reponse = { result?: { result?: { value?: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } }; data?: string }; error?: { message: string } };

/** Une page pilotée : elle ne clique que ce qui se voit et n'est recouvert par rien. */
export class Page {
  readonly erreurs: string[] = [];
  private n = 0;
  private attente = new Map<number, { rendre: (r: Reponse) => void; rater: (e: Error) => void }>();
  private charge = false;
  private readonly fil: WebSocket;
  private readonly processus: ChildProcess;
  private readonly profil: string;
  private constructor(fil: WebSocket, processus: ChildProcess, profil: string) {
    this.fil = fil;
    this.processus = processus;
    this.profil = profil;
    fil.addEventListener("message", (m) => {
      const d = JSON.parse(String(m.data)) as Reponse & { id?: number; method?: string; params?: { exceptionDetails?: { text: string; exception?: { description?: string } } } };
      if (d.id) {
        this.attente.get(d.id)?.rendre(d);
        this.attente.delete(d.id);
      } else if (d.method === "Page.loadEventFired") this.charge = true;
      else if (d.method === "Runtime.exceptionThrown") this.erreurs.push((d.params?.exceptionDetails?.exception?.description ?? d.params?.exceptionDetails?.text ?? "?").slice(0, 400));
    });
    fil.addEventListener("close", () => {
      for (const a of this.attente.values()) a.rater(new Error("le navigateur s'est fermé"));
      this.attente.clear();
    });
  }

  static async ouvrir(): Promise<Page> {
    const profil = mkdtempSync(join(tmpdir(), "hud-navigateur-"));
    const processus = spawn(navigateur(), ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profil}`, "about:blank"], { stdio: "ignore" });
    try {
      // Le navigateur choisit son port et l'écrit : jamais celui d'un autre déjà ouvert.
      const fichier = join(profil, "DevToolsActivePort");
      const port = await attendre("le port du navigateur", () => (existsSync(fichier) ? readFileSync(fichier, "utf8").split("\n")[0]!.trim() : ""), 30_000);
      const cible = await attendre("l'onglet du navigateur", async () => {
        const l = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json() as Promise<{ type: string; webSocketDebuggerUrl: string }[]>, () => []);
        return l.find((t) => t.type === "page");
      });
      const fil = new WebSocket(cible.webSocketDebuggerUrl);
      await new Promise<void>((ok, non) => (fil.addEventListener("open", () => ok()), fil.addEventListener("error", () => non(new Error("le navigateur ne répond pas")))));
      const p = new Page(fil, processus, profil);
      await p.cdp("Page.enable");
      await p.cdp("Runtime.enable");
      return p;
    } catch (e) {
      // L'échec d'ouverture reste la cause ; celui de la fermeture s'y ajoute.
      await eteindre(processus, profil).catch((f: Error) => {
        throw new AggregateError([e, f], `${(e as Error).message}\n  puis : ${f.message}`);
      });
      throw e;
    }
  }

  async fermer(): Promise<void> {
    this.fil.close();
    await eteindre(this.processus, this.profil);
  }

  async cdp(method: string, params: object = {}): Promise<NonNullable<Reponse["result"]>> {
    const id = ++this.n;
    const r = await new Promise<Reponse>((rendre, rater) => {
      this.attente.set(id, { rendre, rater });
      this.fil.send(JSON.stringify({ id, method, params }));
    });
    if (r.error) throw new Error(`${method} : ${r.error.message}`);
    return r.result ?? {};
  }

  /** Calcule dans la page ; une exception là-bas en est une ici. */
  async lire<T>(expression: string): Promise<T> {
    const r = await this.cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result?.value as T;
  }

  async aller(url: string): Promise<void> {
    this.charge = false;
    await this.cdp("Page.navigate", { url });
    await attendre(`la page ${url}`, () => this.charge, 30_000);
  }

  taille(t: Taille): Promise<unknown> {
    return this.cdp("Emulation.setEmulatedMedia", { features: [MOUVEMENT] }).then(() => this.cdp("Emulation.setDeviceMetricsOverride", { width: t.largeur, height: t.hauteur, deviceScaleFactor: 1, mobile: t.tactile })).then(() => this.cdp("Emulation.setTouchEmulationEnabled", { enabled: t.tactile }));
  }

  async theme(t: "dark" | "light"): Promise<void> {
    await this.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: t }, MOUVEMENT] });
  }

  texte = () => this.lire<string>("document.body.innerText");
  voir = (texte: string, ms?: number) => attendre(`« ${texte} » à l'écran`, async () => (await this.texte()).includes(texte), ms);
  disparu = (texte: string, ms?: number) => attendre(`« ${texte} » parti de l'écran`, async () => !(await this.texte()).includes(texte), ms);

  /** Le milieu d'un élément visible que rien ne recouvre, cherché par son nom ; `null` tant qu'il n'y est pas. */
  private place(nom: string | RegExp, selecteur: string): Promise<{ x: number; y: number } | null> {
    return this.lire(`(() => {
      const va = ${typeof nom === "string" ? `(t) => t === ${JSON.stringify(nom)}` : `(t) => ${String(nom)}.test(t)`};
      const dit = (e) => [e.getAttribute('aria-label'), e.innerText, e.getAttribute('title'), e.getAttribute('placeholder'), ...[...(e.labels ?? [])].map((l) => l.innerText)].some((t) => t && va(t.replace(/\\s+/g, ' ').trim()));
      for (const e of document.querySelectorAll(${JSON.stringify(selecteur)})) {
        if (!dit(e) || e.disabled || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        // Sous une barre posée en bas de l'écran, il est « visible » mais couvert : on fait défiler jusqu'au milieu, comme au doigt.
        for (const block of ['nearest', 'center']) {
          e.scrollIntoView({ block, inline: 'nearest' });
          const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
          const dessus = document.elementFromPoint(x, y);
          if (dessus && (e === dessus || e.contains(dessus))) return { x, y };
        }
      }
      return null;
    })()`);
  }

  /** Clique comme un humain : l'élément doit se voir, être actif et ne pas être recouvert. */
  async cliquer(nom: string | RegExp, selecteur = "button, a, [role=menuitem], [role=menuitemradio], [role=option], [role=tab], [role=switch]"): Promise<void> {
    let avant = "";
    // Immobile d'une lecture à l'autre : un écran qui finit de se remplir déplace ce qu'on allait toucher.
    const { x, y } = await attendre(`« ${nom} » cliquable`, async () => {
      const ici = await this.place(nom, selecteur);
      const pareil = ici !== null && avant === `${ici.x},${ici.y}`;
      avant = ici ? `${ici.x},${ici.y}` : "";
      if (!pareil) return null;
      // La souris dessus, il doit encore y être : un voisin arrivé entre-temps l'aurait poussé, et recevrait le clic.
      await this.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: ici.x, y: ici.y });
      const encore = await this.place(nom, selecteur);
      return encore && `${encore.x},${encore.y}` === avant ? encore : null;
    });
    for (const type of ["mousePressed", "mouseReleased"]) await this.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }

  /** Écrit dans un champ, au clavier. */
  async ecrire(champ: string | RegExp, texte: string): Promise<void> {
    await this.cliquer(champ, "input, textarea, [contenteditable=true]");
    await this.cdp("Input.insertText", { text: texte });
  }

  async touche(key: "Enter" | "Escape"): Promise<void> {
    const o = { key, code: key, windowsVirtualKeyCode: key === "Enter" ? 13 : 27 };
    await this.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...o, ...(key === "Enter" ? { text: "\r" } : {}) });
    await this.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...o });
  }

  /** Ce qui sort de l'écran par la droite, et ce qui oblige la page à défiler de côté. */
  debords(): Promise<string[]> {
    return this.lire(`(() => {
      const l = innerWidth, sorties = [];
      if (document.documentElement.scrollWidth > l) sorties.push('la page défile de côté : ' + document.documentElement.scrollWidth + ' px pour ' + l);
      for (const f of document.querySelectorAll('[data-fil]')) if (f.clientWidth && f.scrollWidth > f.clientWidth + 1) sorties.push('le fil défile de côté : ' + f.scrollWidth + ' px pour ' + f.clientWidth);
      for (const e of document.querySelectorAll('button, a, input, textarea, [role=dialog], [role=menu]')) {
        if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.right <= l + 1 || r.left >= l) continue;
        let p = e.parentElement; // dans une zone qui défile exprès (tableau, code), sortir est normal
        while (p && !(/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth)) p = p.parentElement;
        if (!p) sorties.push((e.getAttribute('aria-label') || e.innerText || e.tagName).slice(0, 60) + ' : ' + Math.round(r.right) + ' px pour ' + l);
      }
      return sorties;
    })()`);
  }

  async capture(nom: string): Promise<string> {
    mkdirSync(ECHECS, { recursive: true });
    const fichier = join(ECHECS, `${nom.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 80)}.png`);
    writeFileSync(fichier, Buffer.from((await this.cdp("Page.captureScreenshot", { format: "png" })).data!, "base64"));
    return fichier;
  }

  async connecter(hud: Hud): Promise<void> {
    const r = await fetch(hud.base + "/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: JETON }) });
    const [nom, valeur] = r.headers.get("set-cookie")!.split(";")[0]!.split("=") as [string, string];
    await this.cdp("Network.setCookie", { url: hud.base, name: nom, value: valeur, httpOnly: true, sameSite: "Strict" });
  }
}

/** Joue un parcours dans une page neuve : ni erreur de script, ni débordement à la fin ; l'échec laisse sa capture. */
export async function jouer(hud: Hud, nom: string, taille: Taille, fait: (p: Page) => Promise<void>, connecte = true, dejaVu = true): Promise<void> {
  const p = await Page.ouvrir();
  let echec: Error | undefined;
  try {
    await p.taille(taille);
    if (connecte) await p.connecter(hud);
    // Comme un humain qui a déjà passé le premier lancement : sa clé locale est posée avant la page.
    if (dejaVu) await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("cockpit.premierLancement", "fait")` });
    await p.aller(hud.base + "/");
    await fait(p);
    const debords = await p.debords();
    if (debords.length) throw new Error("déborde : " + debords.join(" · "));
    if (p.erreurs.length) throw new Error("erreurs de script : " + p.erreurs.join(" · "));
  } catch (e) {
    const vu = await p.capture(nom).catch((c: Error) => `capture impossible (${c.message})`);
    echec = new Error(`${(e as Error).message}\n  capture : ${vu}${p.erreurs.length ? `\n  erreurs de script : ${p.erreurs.join(" · ")}` : ""}`, { cause: e });
  }
  // Une fermeture ratée ne cache jamais l'erreur du parcours : les deux sont dites.
  await p.fermer().catch((f: Error) => {
    if (!echec) throw f;
    throw new AggregateError([echec, f], `${echec.message}\n  puis : ${f.message}`);
  });
  if (echec) throw echec;
}

/** L'aperçu s'ouvre au milieu, sur la conversation ; pour toucher les deux à la fois, on le met à côté, comme l'humain. */
export async function mettreACote(p: Page): Promise<void> {
  const place = `document.querySelector('aside[aria-label="Fichier ouvert"]')?.dataset.apercu`;
  await attendre("l'aperçu au milieu", () => p.lire<boolean>(`${place} === "milieu"`));
  await p.cliquer("À côté de la conversation");
  await attendre("l'aperçu à côté", () => p.lire<boolean>(`${place} === "droite"`));
}

/** Une session neuve dans ce dossier, créée comme le fait l'écran ; rend son adresse. */
export async function session(hud: Hud, cwd: string, provider = "claude"): Promise<string> {
  const r = await fetch(hud.base + "/api/sessions", { method: "POST", headers: { authorization: "Bearer " + JETON, "content-type": "application/json" }, body: JSON.stringify({ provider, cwd }) });
  const s = (await r.json()) as { id?: string; error?: string };
  if (!s.id) throw new Error(`session refusée (${r.status}) : ${s.error}`);
  return `${hud.base}/?session=${s.id}`;
}
