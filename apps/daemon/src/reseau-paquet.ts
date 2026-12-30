// Le programme officiel du réseau privé : téléchargé à la demande, contrôlé, déballé sans installation ni droits.
// Trois contrôles : l'empreinte épinglée ici, la signature Authenticode (éditeur exact) et, à chaque lancement suivant,
// les fichiers déballés inchangés. Rien ne se lance si l'un manque.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";

export const VERSION = "1.106.6";
export const EDITEUR = "CN=Tailscale Inc., O=Tailscale Inc., L=Toronto, S=Ontario, C=CA, SERIALNUMBER=1131559-5, OID.2.5.4.15=Private Organization, OID.1.3.6.1.4.1.311.60.2.1.3=CA";
/** Empreintes SHA-256 des paquets de cette version, relevées sur le site officiel. */
export const EMPREINTES: Record<string, string> = {
  x64: "9b7bef47bc3b6eb717118fc591413321eb0737c59b801c5347ec71dd25cab38b",
  arm64: "a1eee062b29e7cb4464e212d29aa7f2c7dad526ba2ac710d1d8070515e0b0e99",
};
const ARCHI: Record<string, string> = { x64: "amd64", arm64: "arm64" };

export type Programmes = { daemon: string; cli: string };
export type Signature = { statut: string; editeur: string };
export type Avancee = (a: { phase: "telechargement"; progres?: number } | { phase: "verification" }) => void;

export type OptionsPaquet = {
  dossier: string;
  arch?: string;
  version?: string;
  empreinte?: string;
  telecharger?: (url: string, signal?: AbortSignal) => Promise<Response>;
  signature?: (fichier: string) => Promise<Signature>;
  deballer?: (msi: string, dest: string) => Promise<void>;
};

const systeme = (...p: string[]) => join(process.env.SystemRoot ?? "C:\\Windows", "System32", ...p);

/** La signature lue par Windows. Le chemin passe par l'environnement : aucun nom de fichier n'entre dans la commande. */
export function signatureWindows(fichier: string): Promise<Signature> {
  // Un `PSModulePath` hérité d'un autre PowerShell empêche celui de Windows de charger ce contrôle.
  const env: NodeJS.ProcessEnv = { ...process.env, HUD_FICHIER: fichier };
  for (const k of Object.keys(env)) if (k.toLowerCase() === "psmodulepath") delete env[k];
  const commande = "$s = Get-AuthenticodeSignature -LiteralPath $env:HUD_FICHIER; \"$($s.Status)`n$($s.SignerCertificate.Subject)\"";
  return new Promise((resolve, reject) => {
    execFile(systeme("WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", commande], { env, windowsHide: true, timeout: 120_000 }, (e, sortie, erreur) => {
      if (e) return reject(new Error(`la signature ne se lit pas : ${(erreur || e.message).trim().slice(0, 300)}`));
      const [statut = "", editeur = ""] = sortie.trim().split(/\r?\n/);
      resolve({ statut, editeur });
    });
  });
}

/** `msiexec /a` : les fichiers sortent du paquet, rien ne s'installe. */
export function deballerMsi(msi: string, dest: string): Promise<void> {
  // msiexec lit sa ligne lui-même : les guillemets se placent après le signe égal.
  return new Promise((resolve, reject) => {
    execFile(systeme("msiexec.exe"), ["/a", `"${msi}"`, "/qn", `TARGETDIR="${dest}"`], { windowsVerbatimArguments: true, windowsHide: true, timeout: 300_000 }, (e) =>
      e ? reject(new Error(`le paquet ne se déballe pas (code ${e.code ?? "inconnu"})`)) : resolve(),
    );
  });
}

async function empreinte(fichier: string): Promise<string> {
  const h = createHash("sha256");
  for await (const bloc of createReadStream(fichier)) h.update(bloc as Buffer);
  return h.digest("hex");
}

function trouver(dossier: string, nom: string): string | null {
  for (const e of readdirSync(dossier, { withFileTypes: true })) {
    const chemin = join(dossier, e.name);
    if (e.isDirectory()) {
      const dedans = trouver(chemin, nom);
      if (dedans) return dedans;
    } else if (e.name.toLowerCase() === nom) return chemin;
  }
  return null;
}

type Marque = { fichiers: Record<"daemon" | "cli", { chemin: string; sha256: string }> };

function lireMarque(fichier: string): Marque | null {
  try {
    const m = JSON.parse(readFileSync(fichier, "utf8")) as Marque;
    const bon = (f: Marque["fichiers"]["cli"]) => typeof f.chemin === "string" && typeof f.sha256 === "string";
    return bon(m.fichiers.daemon) && bon(m.fichiers.cli) ? m : null;
  } catch {
    return null;
  }
}

/** Le fichier n'est pas celui de l'éditeur : l'humain lit une phrase, la raison exacte est dans `detail`. */
export class VerificationEchouee extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super("La vérification du programme a échoué. Rien n'a été installé.");
    this.detail = detail;
  }
}

async function exigerSignature(o: OptionsPaquet, fichier: string): Promise<void> {
  const s = await (o.signature ?? signatureWindows)(fichier);
  if (s.statut !== "Valid" || s.editeur !== EDITEUR) throw new VerificationEchouee(`signature refusée (${s.statut || "absente"}) : ce fichier ne vient pas de l'éditeur attendu, il n'est pas lancé`);
}

/** Les programmes de cette version, prêts à lancer : déjà contrôlés, ou téléchargés et contrôlés maintenant. */
export async function preparerPaquet(o: OptionsPaquet, avancee: Avancee, signal?: AbortSignal): Promise<Programmes> {
  const arch = o.arch ?? process.arch;
  const version = o.version ?? VERSION;
  const attendue = o.empreinte ?? EMPREINTES[arch];
  if (!attendue) throw new Error(`pas de paquet vérifié pour ce processeur (${arch})`);
  const dest = join(o.dossier, version);
  const marque = join(dest, "verifie.json");

  // Une marque illisible compte comme un changement : on efface, et le paquet est repris plus bas.
  const m = existsSync(marque) ? lireMarque(marque) : null;
  if (m) {
    avancee({ phase: "verification" });
    for (const f of Object.values(m.fichiers)) {
      if (!existsSync(join(dest, f.chemin)) || (await empreinte(join(dest, f.chemin))) !== f.sha256) {
        rmSync(dest, { recursive: true, force: true });
        throw new Error("le programme du réseau privé a changé depuis sa vérification : il est supprimé, rallume pour le télécharger à nouveau");
      }
    }
    return { daemon: join(dest, m.fichiers.daemon.chemin), cli: join(dest, m.fichiers.cli.chemin) };
  }

  const travail = dest + ".partiel";
  rmSync(travail, { recursive: true, force: true });
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(travail, { recursive: true });
  try {
    const msi = join(travail, "paquet.msi");
    avancee({ phase: "telechargement" });
    const url = `https://pkgs.tailscale.com/stable/tailscale-setup-${version}-${ARCHI[arch] ?? arch}.msi`;
    const r = await (o.telecharger ?? ((u, s) => fetch(u, { signal: s })))(url, signal);
    if (!r.ok || !r.body) throw new Error(`le téléchargement a échoué (HTTP ${r.status})`);
    const total = Number(r.headers.get("content-length")) || 0;
    let recu = 0;
    let dit = 0;
    const compte = new Transform({
      transform(bloc: Buffer, _e, suite) {
        recu += bloc.length;
        if (total && recu / total - dit >= 0.01) avancee({ phase: "telechargement", progres: (dit = recu / total) });
        suite(null, bloc);
      },
    });
    await pipeline(Readable.fromWeb(r.body as ReadableStream), compte, createWriteStream(msi), { signal });

    avancee({ phase: "verification" });
    if ((await empreinte(msi)) !== attendue) throw new VerificationEchouee("l'empreinte du paquet téléchargé n'est pas celle attendue : il n'est pas ouvert");
    await exigerSignature(o, msi);
    signal?.throwIfAborted();
    const sortie = join(travail, "x");
    mkdirSync(sortie);
    await (o.deballer ?? deballerMsi)(msi, sortie);
    rmSync(msi, { force: true });
    rmSync(join(sortie, "paquet.msi"), { force: true }); // msiexec en garde une copie
    const fichiers = {} as Marque["fichiers"];
    for (const [role, nom] of [["daemon", "tailscaled.exe"], ["cli", "tailscale.exe"]] as const) {
      const f = trouver(sortie, nom);
      if (!f) throw new Error(`le paquet déballé ne contient pas ${nom}`);
      await exigerSignature(o, f);
      fichiers[role] = { chemin: f.slice(travail.length + 1), sha256: await empreinte(f) };
    }
    signal?.throwIfAborted();
    writeFileSync(join(travail, "verifie.json"), JSON.stringify({ fichiers }));
    renameSync(travail, dest);
    return { daemon: join(dest, fichiers.daemon.chemin), cli: join(dest, fichiers.cli.chemin) };
  } finally {
    rmSync(travail, { recursive: true, force: true });
  }
}
