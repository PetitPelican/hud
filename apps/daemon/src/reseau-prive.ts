// Le réseau privé, pour HUD seul : le programme officiel lancé caché, en mode sans carte réseau, avec ses deux
// passages (SOCKS5 et HTTP) sur 127.0.0.1. Éteint à chaque démarrage du service ; il s'éteint avec lui.
//
// Arrêt : ses processus sont des enfants directs non détachés. Sous Windows, le moteur de Node les tient dans un
// objet de travail fermé avec lui : HUD tué net, ils meurent aussi (mesuré). Un reste se nettoie au lancement suivant,
// sur preuve : même programme et même canal dans sa ligne de commande.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, truncateSync, readdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, sep } from "node:path";
import { tuerArbre } from "./arbre.ts";
import { ecrirePrive } from "./atomique.ts";
import { preparerPaquet, VerificationEchouee, VERSION, type Avancee, type OptionsPaquet } from "./reseau-paquet.ts";
import { lienDeConnexion, type EtatReseau } from "../../../packages/protocol/src/reseau.ts";

/** De quoi lancer les deux programmes : l'exécutable, puis ce qui passe avant ses arguments (les essais s'en servent). */
export type Outils = { daemon: string[]; cli: string[] };

export type Passage = { type: "direct" } | { type: "mandataire"; port: number } | { type: "ferme" };

export type OptionsReseau = {
  dossier: string;
  /** Le port du service, pour dire comment publier HUD. */
  portHud: () => number;
  plateforme?: NodeJS.Platform;
  outils?: (avancee: Avancee, signal: AbortSignal) => Promise<Outils>;
  /** La commande d'un Tailscale installé sur ce poste, s'il y en a un. */
  installe?: () => string[] | null;
  paquet?: Omit<OptionsPaquet, "dossier">;
  /** Entre deux relectures de l'état (ms). */
  pas?: number;
};

type Statut = {
  BackendState?: string;
  AuthURL?: string;
  Self?: { DNSName?: string };
  Peer?: Record<string, { DNSName?: string; HostName?: string; TailscaleIPs?: string[]; Online?: boolean }> | null;
};
type Prefs = { ShieldsUp?: boolean; RouteAll?: boolean; WantRunning?: boolean };
type Lancement = { outils: Outils; socket: string; port: number; processus: ChildProcess[]; fin: AbortController };

const sansLien = (t: string) => t.replace(/https?:\/\/\S+/g, "(lien masqué)");
const BLINDE = ["--shields-up=true", "--accept-routes=false"];

export function tailscaleInstalle(): string[] | null {
  if (process.platform !== "win32") return null;
  const exe = join(process.env.ProgramFiles ?? "C:\\Program Files", "Tailscale", "tailscale.exe");
  return existsSync(exe) ? [exe] : null;
}

const portLibre = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

function executer(cmd: string[], args: string[], signal?: AbortSignal, delai = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd[0]!, [...cmd.slice(1), ...args], { windowsHide: true, timeout: delai, signal, maxBuffer: 8 * 1024 * 1024 }, (e, sortie, erreur) =>
      e ? reject(new Error(sansLien((erreur || e.message).trim()).slice(-400))) : resolve(sortie),
    );
  });
}

const json = async <T>(cmd: string[], args: string[], signal?: AbortSignal) => JSON.parse(await executer(cmd, args, signal)) as T;

/** Une question à Windows sur ses processus ; la réponse en UTF-8, pour les dossiers aux noms accentués. */
function interroger(commande: string): Promise<string[]> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (k.toLowerCase() === "psmodulepath") delete env[k];
  const exe = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const args = ["-NoProfile", "-NonInteractive", "-Command", `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${commande}`];
  return new Promise((resolve, reject) => {
    execFile(exe, args, { env, windowsHide: true, timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }, (e, sortie) =>
      e ? reject(new Error("la liste des programmes de Windows ne se lit pas")) : resolve(sortie.trim().split(/\r?\n/)),
    );
  });
}

/** Le programme et la ligne de commande d'un processus Windows ; `null` s'il n'existe plus. */
async function decrire(pid: number): Promise<{ exe: string; ligne: string } | null> {
  const [chemin = "", ...ligne] = await interroger(`$p = Get-CimInstance Win32_Process -Filter "ProcessId=${Math.trunc(pid)}"; if ($p) { $p.ExecutablePath; $p.CommandLine }`);
  return chemin ? { exe: chemin, ligne: ligne.join(" ") } : null;
}

export type Programme = { pid: number; exe: string };

/** Les processus Windows dont le chemin du programme se lit. */
export async function listerProgrammes(): Promise<Programme[]> {
  const lignes = await interroger('Get-CimInstance Win32_Process | Where-Object ExecutablePath | ForEach-Object { "$($_.ProcessId)|$($_.ExecutablePath)" }');
  return lignes.filter(Boolean).map((l) => ({ pid: Number(l.slice(0, l.indexOf("|"))), exe: l.slice(l.indexOf("|") + 1) }));
}

export type Reste = { pid: number; exe: string; socket: string };

function lireNotes(fichier: string): Reste[] | null {
  try {
    const notes = JSON.parse(readFileSync(fichier, "utf8")) as Reste[];
    const bonne = (n: Reste) => Number.isInteger(n?.pid) && n.pid > 0 && typeof n.exe === "string" && typeof n.socket === "string";
    return Array.isArray(notes) && notes.every(bonne) ? notes : null;
  } catch {
    return null;
  }
}

/**
 * Arrête les processus notés d'une vie précédente, seulement ceux dont le programme et le canal sont bien les notés.
 * Note illisible : seuls ceux dont le programme est dans le dossier `paquet` de HUD, chemin complet comparé.
 */
export async function nettoyerRestes(fichier: string, voir = decrire, tuer = (pid: number) => process.kill(pid, "SIGKILL"), lister = listerProgrammes): Promise<number[]> {
  if (!existsSync(fichier)) return [];
  const notes = lireNotes(fichier);
  const tues: number[] = [];
  const arreter = (pid: number) => {
    try {
      tuer(pid);
      tues.push(pid);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e; // déjà parti : avec le programme, ses clients s'arrêtent
    }
  };
  if (notes) {
    for (const n of notes) {
      const p = await voir(n.pid);
      if (p && p.exe.toLowerCase() === n.exe.toLowerCase() && p.ligne.includes(n.socket)) arreter(n.pid);
    }
  } else {
    const paquet = join(dirname(fichier), "paquet");
    if (existsSync(paquet)) {
      const dedans = (realpathSync.native(paquet) + sep).toLowerCase();
      for (const p of await lister()) if (p.exe.toLowerCase().startsWith(dedans)) arreter(p.pid);
    }
  }
  rmSync(fichier, { force: true });
  return tues;
}

export class ReseauPrive {
  private readonly o: OptionsReseau;
  private readonly plateforme: NodeJS.Platform;
  private readonly pas: number;
  private etatCourant: Omit<EtatReseau, "plateforme" | "portHud">;
  private courant: Lancement | null = null;
  private travail: Promise<void> = Promise.resolve();
  private arretEnCours: Promise<void> | null = null;
  private vuInstalle: { a: number; relie: boolean } | null = null;

  constructor(o: OptionsReseau) {
    this.o = o;
    this.plateforme = o.plateforme ?? process.platform;
    this.pas = o.pas ?? 1000;
    this.etatCourant = { phase: "eteint" };
  }

  private fichier = (nom: string) => join(this.o.dossier, nom);

  etat(): EtatReseau {
    const chez = this.plateforme === "win32" ? ({ plateforme: "windows", portHud: this.o.portHud(), version: VERSION } as const) : ({ plateforme: "autre", portHud: this.o.portHud() } as const);
    return { ...chez, ...this.etatCourant };
  }

  /** Lance la mise en route et rend la main : l'écran suit l'état. */
  allumer(): EtatReseau {
    if (this.plateforme !== "win32") throw new Error("l'interrupteur du réseau privé n'existe que sous Windows");
    if (!["eteint", "erreur", "installe"].includes(this.etatCourant.phase)) return this.etat();
    const fin = new AbortController();
    const lancement: Lancement = { outils: { daemon: [], cli: [] }, socket: "", port: 0, processus: [], fin };
    this.courant = lancement;
    this.etatCourant = { phase: "verification" };
    const avant = this.arretEnCours ?? Promise.resolve();
    this.travail = avant.then(() => this.demarrer(lancement)).catch((e) => {
      if (e instanceof VerificationEchouee) console.error(`réseau privé : ${e.detail}`);
      return this.echec(lancement, (e as Error).message);
    });
    return this.etat();
  }

  async eteindre(): Promise<EtatReseau> {
    const l = this.courant;
    this.courant = null;
    if (l) {
      this.etatCourant = { phase: "arret" };
      this.arretEnCours = this.arreter(l);
      await this.arretEnCours;
    }
    await this.travail;
    if (!this.courant) this.etatCourant = { phase: "eteint" };
    return this.etat();
  }

  private async arreter(l: Lancement): Promise<void> {
    l.fin.abort();
    await Promise.all(
      l.processus.map(async (p) => {
        if (p.exitCode !== null || p.signalCode !== null || !p.pid) return;
        const sorti = new Promise<void>((r) => p.once("exit", () => r()));
        await tuerArbre(p);
        await sorti;
      }),
    );
    rmSync(this.fichier("processus.json"), { force: true });
    this.purgerJournaux();
  }

  private async echec(l: Lancement, message: string): Promise<void> {
    if (this.courant !== l) return; // éteint ou relancé entre-temps : cet échec n'est plus le sien
    this.courant = null;
    this.etatCourant = { phase: "arret" };
    this.arretEnCours = this.arreter(l);
    await this.arretEnCours;
    if (!this.courant) this.etatCourant = { phase: "erreur", message: sansLien(message) };
  }

  /**
   * Le programme officiel écrit un journal local même sans envoi, et il peut porter le lien de connexion : vidé dès
   * que le poste est relié, supprimé à l'arrêt.
   */
  private purgerJournaux(vider = false): void {
    const dossier = this.fichier("journaux");
    if (!existsSync(dossier)) return;
    if (!vider) return rmSync(dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    for (const f of readdirSync(dossier, { recursive: true, withFileTypes: true })) if (f.isFile()) truncateSync(join(f.parentPath, f.name), 0);
  }

  /** Le nom sous lequel ce poste apparaît sur le réseau : propre à HUD, tiré une fois, sans nom de personne. */
  private nom(): string {
    const fichier = this.fichier("nom");
    if (existsSync(fichier)) {
      const lu = readFileSync(fichier, "utf8").trim();
      if (/^hud-pc-[0-9a-f]{4}$/.test(lu)) return lu;
    }
    const nom = `hud-pc-${randomBytes(2).toString("hex")}`;
    ecrirePrive(fichier, nom + "\n");
    return nom;
  }

  private async installeRelie(): Promise<boolean> {
    const cmd = (this.o.installe ?? tailscaleInstalle)();
    if (!cmd) return false;
    let relie = false;
    try {
      relie = (await json<Statut>(cmd, ["status", "--json"])).BackendState === "Running";
    } catch {
      /* service arrêté ou jamais connecté : ce n'est pas une panne de HUD, il prend le sien */
    }
    this.vuInstalle = { a: Date.now(), relie };
    return relie;
  }

  private async demarrer(l: Lancement): Promise<void> {
    const vivant = () => this.courant === l;
    if (!vivant()) return;
    mkdirSync(this.o.dossier, { recursive: true });
    if (await this.installeRelie()) {
      if (vivant()) this.etatCourant = { phase: "installe" };
      return;
    }
    await nettoyerRestes(this.fichier("processus.json"));
    this.purgerJournaux();
    const avancee: Avancee = (a) => void (vivant() && (this.etatCourant = a));
    const outils = this.o.outils
      ? await this.o.outils(avancee, l.fin.signal)
      : await preparerPaquet({ dossier: this.fichier("paquet"), ...this.o.paquet }, avancee, l.fin.signal).then((p) => ({ daemon: [p.daemon], cli: [p.cli] }));
    l.fin.signal.throwIfAborted();
    this.etatCourant = { phase: "demarrage" };
    l.outils = outils;
    l.socket = `\\\\.\\pipe\\hud-reseau-${randomBytes(12).toString("hex")}`;
    const socks = await portLibre();
    l.port = await portLibre();
    mkdirSync(this.fichier("etat"), { recursive: true });
    mkdirSync(this.fichier("journaux"), { recursive: true });
    l.fin.signal.throwIfAborted();
    this.lancer(l, outils.daemon, [
      "--windows-mode=dev",
      "--tun=userspace-networking",
      `--socks5-server=127.0.0.1:${socks}`,
      `--outbound-http-proxy-listen=127.0.0.1:${l.port}`,
      `--statedir=${this.fichier("etat")}`,
      `--socket=${l.socket}`,
      "--port=0",
      "--no-logs-no-support",
    ], "le programme du réseau privé");

    const cli = [...outils.cli, `--socket=${l.socket}`];
    let statut = await this.attendreService(cli, l);
    // Un réglage gardé qui laisserait entrer se corrige avant tout : ouvrir un client reconnecte le poste.
    const avant = await json<Prefs>(cli, ["debug", "prefs"], l.fin.signal);
    if (avant.WantRunning && (avant.ShieldsUp !== true || avant.RouteAll !== false)) await executer(cli, ["set", ...BLINDE], l.fin.signal);

    // Ce client reste ouvert : sans lui, Windows déconnecte le poste. Ce qu'il dit relance une relecture.
    let change = false;
    const veille = this.lancer(l, outils.cli, [`--socket=${l.socket}`, "debug", "watch-ipn"], "le client de surveillance", "pipe");
    veille.stdout!.on("data", () => (change = true));

    statut = await json<Statut>(cli, ["status", "--json"], l.fin.signal);
    if (statut.BackendState !== "Running") {
      const verbe = statut.BackendState === "Stopped" ? "up" : "login";
      const connexion = this.lancer(l, outils.cli, [`--socket=${l.socket}`, verbe, ...BLINDE, `--hostname=${this.nom()}`], null, "pipe-erreur");
      let dit = "";
      connexion.stderr!.on("data", (d) => (dit = (dit + d).slice(-2000)));
      while (statut.BackendState !== "Running") {
        if (connexion.exitCode !== null && connexion.exitCode !== 0) throw new Error(`la connexion au réseau privé a échoué : ${sansLien(dit).trim().slice(-300) || `code ${connexion.exitCode}`}`);
        if (statut.BackendState === "NeedsMachineAuth") this.etatCourant = { phase: "approbation" };
        else if (statut.AuthURL) {
          const lien = lienDeConnexion(statut.AuthURL);
          if (!lien) throw new Error("le lien de connexion reçu ne mène pas à la page de connexion de Tailscale : il n'est pas montré");
          this.etatCourant = { phase: "lien", lien };
        }
        await this.patienter(l, this.pas);
        statut = await json<Statut>(cli, ["status", "--json"], l.fin.signal);
      }
    }
    await this.verifierBlindage(cli, l);
    this.purgerJournaux(true);
    this.etatCourant = { phase: "relie", nom: this.nom(), port: l.port };

    // Ensuite : relu quand la veille parle, et de loin en loin.
    let depuis = 0;
    while (vivant()) {
      await this.patienter(l, this.pas);
      if (!change && (depuis += this.pas) < 15 * this.pas) continue;
      change = false;
      depuis = 0;
      statut = await json<Statut>(cli, ["status", "--json"], l.fin.signal);
      if (statut.BackendState === "NeedsLogin" || statut.BackendState === "Stopped") throw new Error("le réseau privé a déconnecté ce poste : rallume pour le relier à nouveau");
      if (statut.BackendState === "Running") await this.verifierBlindage(cli, l);
    }
  }

  /** ShieldsUp et les routes relus sur le programme lui-même : sinon le poste est déconnecté, puis tout s'éteint. */
  private async verifierBlindage(cli: string[], l: Lancement): Promise<void> {
    const p = await json<Prefs>(cli, ["debug", "prefs"], l.fin.signal);
    if (p.ShieldsUp === true && p.RouteAll === false) return;
    await executer(cli, ["down"], l.fin.signal);
    throw new Error(`connexion coupée : ${p.ShieldsUp !== true ? "les entrées vers ce PC n'étaient pas bloquées" : "les routes des autres appareils étaient acceptées"}`);
  }

  private async attendreService(cli: string[], l: Lancement): Promise<Statut> {
    for (let essai = 0; ; essai++) {
      try {
        return await json<Statut>(cli, ["status", "--json"], l.fin.signal);
      } catch (e) {
        l.fin.signal.throwIfAborted();
        if (essai >= 60) throw new Error(`le programme du réseau privé ne répond pas : ${(e as Error).message}`);
        await this.patienter(l, Math.min(this.pas, 500));
      }
    }
  }

  private patienter(l: Lancement, ms: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const stop = () => (clearTimeout(t), reject(new Error("arrêté")));
      const t = setTimeout(() => (l.fin.signal.removeEventListener("abort", stop), resolve()), ms);
      if (l.fin.signal.aborted) return stop();
      l.fin.signal.addEventListener("abort", stop, { once: true });
    });
  }

  /** Un enfant direct, caché, jamais détaché, noté pour le nettoyage. S'il meurt seul, tout s'éteint. */
  private lancer(l: Lancement, cmd: string[], args: string[], vital: string | null, lire: "rien" | "pipe" | "pipe-erreur" = "rien"): ChildProcess {
    const env = { ...process.env, TS_LOGS_DIR: this.fichier("journaux") };
    const p = spawn(cmd[0]!, [...cmd.slice(1), ...args], { env, windowsHide: true, stdio: ["ignore", lire === "pipe" ? "pipe" : "ignore", lire === "pipe-erreur" ? "pipe" : "ignore"] });
    l.processus.push(p);
    p.on("error", (e) => void this.echec(l, `${vital ?? "la connexion"} ne se lance pas : ${e.message}`));
    if (vital) p.on("exit", (code) => void this.echec(l, `${vital} s'est arrêté (code ${code ?? "inconnu"})`));
    this.noter(l);
    return p;
  }

  private noter(l: Lancement): void {
    const notes: Reste[] = l.processus.filter((p) => p.pid && p.exitCode === null).map((p) => ({ pid: p.pid!, exe: p.spawnfile, socket: l.socket }));
    ecrirePrive(this.fichier("processus.json"), JSON.stringify(notes));
  }

  // ── pour le relais ───────────────────────────────────────────────────

  /** Par où joindre un poste qui demande le réseau privé. Jamais en direct quand le réseau n'est pas là. */
  async passage(): Promise<Passage> {
    // Hors Windows, Tailscale est celui du poste : ses routes sont celles de tout programme, HUD compris.
    if (this.plateforme !== "win32") return { type: "direct" };
    if (this.etatCourant.phase === "relie") return { type: "mandataire", port: this.courant!.port };
    const frais = this.vuInstalle && Date.now() - this.vuInstalle.a < 10_000;
    return (frais ? this.vuInstalle!.relie : await this.installeRelie()) ? { type: "direct" } : { type: "ferme" };
  }

  /** Ce que le réseau dit d'un poste : en ligne ou non. Un nom qui n'y figure pas est hors ligne. */
  async enLigne(hote: string): Promise<boolean> {
    const nom = hote.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
    const cli = this.courant && this.etatCourant.phase === "relie" ? [...this.courant.outils.cli, `--socket=${this.courant.socket}`] : (this.o.installe ?? tailscaleInstalle)();
    if (!cli) throw new Error("aucun réseau privé à interroger ici");
    const s = await json<Statut>(cli, ["status", "--json"]);
    return Object.values(s.Peer ?? {}).some((p) => {
      const dns = (p.DNSName ?? "").toLowerCase().replace(/\.$/, "");
      return p.Online === true && (dns === nom || dns.split(".")[0] === nom || (p.TailscaleIPs ?? []).includes(nom));
    });
  }
}
