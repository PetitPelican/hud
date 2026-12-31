// Le paquet harnais sur ce poste : est-il là, et l'obtenir, sur un clic. La même commande sert à « Avant de
// commencer », à l'Entretien de l'Atelier et à la pose chez le CTO ; deux demandes en même temps n'en lancent qu'une.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AgentCommand } from "./acp.ts";
import { tuerArbre } from "./arbre.ts";
import { compareVersions, readHarnaisVersion, stripAnsi } from "./harnais.ts";
import type { EtatPaquet } from "../../../packages/protocol/src/aide.ts";

/** Avant elle, le paquet ignore `--json` et `--sans-poste` sans le dire, et écrit hors de la racine des agents. */
export const VERSION_MIN = "1.4.2";
export const DEPOT_HARNAIS = "https://github.com/PetitPelican/hud-harness.git";

/** Pourquoi un geste a échoué : la phrase de HUD, qui se lit, et ce qu'une commande a rendu, qui se copie. */
export type Cause = { raison: string; detail?: string };
export type Sortie = { code: number | null; stdout: string; stderr: string };

export function lancer(cmd: AgentCommand, args: string[], cwd: string, delaiMs: number, coupe: AbortSignal): Promise<Sortie> {
  return new Promise((fini) => {
    const child = spawn(cmd.command, [...cmd.args, ...args], { cwd, env: cmd.env ?? process.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let tard = false;
    const couper = () => void tuerArbre(child);
    const t = setTimeout(() => ((tard = true), couper()), delaiMs);
    coupe.addEventListener("abort", couper, { once: true });
    const rendre = (code: number | null) => {
      clearTimeout(t);
      coupe.removeEventListener("abort", couper);
      fini({ code: tard ? null : code, stdout, stderr: tard ? `pas fini en ${delaiMs / 60_000} minutes : arrêté` : stderr });
    };
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", (e) => ((stderr = e.message), rendre(null)));
    child.on("close", rendre);
  });
}

export const fin = (s: Sortie): string => stripAnsi(s.stderr.trim() || s.stdout.trim()).slice(-300) || `code ${s.code}`;

/** Le paquet que Claude sert sur ce compte ; `HUD_HARNAIS_ROOT` le désigne exprès. */
export function dossierPaquet(env: NodeJS.ProcessEnv): string {
  return process.env.HUD_HARNAIS_ROOT || join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "plugins", "marketplaces", "atelier");
}

const versionPaquet = (dossier: string): string | null => (existsSync(join(dossier, "py", "main.py")) ? readHarnaisVersion(dossier) : null);
const suffit = (version: string | null): boolean => version !== null && compareVersions(version, VERSION_MIN) >= 0;

/**
 * Inscrit le paquet pour un dossier. Le citer dans ses réglages ne suffit pas : sans cette inscription, Claude ne charge
 * ni le briefing ni les gardes, sans rien dire (mesuré le 31/12 sur un poste neuf). `null` : c'est fait.
 */
export async function inscrire(claude: AgentCommand, dossier: string, coupe: AbortSignal): Promise<Cause | null> {
  const s = await lancer(claude, ["plugin", "install", "harnais@atelier", "--scope", "project", "--json"], dossier, 300_000, coupe);
  return s.code === 0 || coupe.aborted ? null : { raison: "le paquet harnais n'a pas pu être inscrit", detail: fin(s) };
}

export class PaquetHarnais {
  /** Une seule course par dossier : deux comptes n'ont pas le même paquet. */
  private courses = new Map<string, Promise<Cause | null>>();
  private echecs = new Map<string, Cause>();
  private coupe = new AbortController();

  etat(env: NodeJS.ProcessEnv): EtatPaquet {
    const dossier = dossierPaquet(env);
    const version = versionPaquet(dossier);
    const dit = (etat: EtatPaquet["etat"], cause?: Cause): EtatPaquet => ({ etat, version, raison: cause?.raison ?? null, detail: cause?.detail ?? null });
    if (this.courses.has(dossier)) return dit("en_cours");
    if (suffit(version)) return dit("installe");
    const echec = this.echecs.get(dossier);
    return echec ? dit("echec", echec) : dit(version === null ? "absent" : "ancien");
  }

  /** Télécharge le paquet, ou le met à jour s'il est trop ancien. Déjà là : rien ne part. `null` : il est là. */
  obtenir(claude: AgentCommand): Promise<Cause | null> {
    const dossier = dossierPaquet(claude.env ?? process.env);
    const deja = this.courses.get(dossier);
    if (deja) return deja;
    if (suffit(versionPaquet(dossier))) return Promise.resolve(null);
    this.echecs.delete(dossier);
    const course = this.telecharger(claude, dossier)
      .catch((e: Error): Cause => ({ raison: "le téléchargement s'est arrêté sur une erreur de HUD", detail: e.message }))
      .then((cause) => {
        this.courses.delete(dossier);
        if (cause && !this.coupe.signal.aborted) this.echecs.set(dossier, cause);
        return cause;
      });
    this.courses.set(dossier, course);
    return course;
  }

  /** Inscrit des agents neufs, l'un après l'autre : ils partagent le registre du compte. Rend ceux qui restent sans gardes. */
  async inscrireTous(claude: AgentCommand, dossiers: string[]): Promise<{ dossier: string; cause: Cause }[]> {
    const manques: { dossier: string; cause: Cause }[] = [];
    for (const dossier of dossiers) {
      const cause = this.coupe.signal.aborted ? { raison: "HUD s'est arrêté pendant la création" } : await inscrire(claude, dossier, this.coupe.signal);
      if (cause) manques.push({ dossier, cause });
    }
    return manques;
  }

  arreter(): void {
    this.coupe.abort();
  }

  private async telecharger(claude: AgentCommand, dossier: string): Promise<Cause | null> {
    const args = versionPaquet(dossier) === null ? ["plugin", "marketplace", "add", DEPOT_HARNAIS, "--json"] : ["plugin", "marketplace", "update", "atelier"];
    // Depuis le dossier de l'utilisateur : celui des agents n'existe pas encore sur un poste neuf.
    const s = await lancer(claude, args, homedir(), 180_000, this.coupe.signal);
    if (this.coupe.signal.aborted) return { raison: "HUD s'est arrêté pendant le téléchargement" };
    if (s.code !== 0) return { raison: "le paquet harnais n'a pas pu être téléchargé", detail: fin(s) };
    const version = versionPaquet(dossier);
    if (version === null) return { raison: "le paquet harnais reste introuvable après son téléchargement" };
    if (!suffit(version)) return { raison: "le paquet harnais disponible est trop ancien", detail: `version ${version}, il faut ${VERSION_MIN} ou plus` };
    return null;
  }
}
