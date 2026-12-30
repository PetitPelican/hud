// Sauvegarde de l'atelier vers un dépôt privé (décisions de l'humain des 22 et 27/12/2026) : les agents COCHÉS
// sont recopiés par le paquet dans un dépôt local (`harnais sauvegarde preparer`). Rien n'est coché par défaut :
// un agent de l'entreprise ne part jamais sans avoir été choisi.
//
// Ce service NE POUSSE JAMAIS (avis d'Archi du 27/12, garde d.1) : les agents joignent ce service, une route
// d'envoi leur permettrait de faire sortir la mémoire. Il sait seulement OUVRIR la fenêtre d'envoi, un autre
// processus lancé sans aucun paramètre ni jeton, où rien ne part sans que l'humain clique « Envoyer » devant ce
// qui part (avis d'Archi du 28/12 ; depuis le 30/12, la clé de l'app gardée sur le poste remplace le code).
// Ici : le choix, la préparation locale, et la lecture de ce que l'envoi a laissé.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { SauvegardeGeste, SauvegardeJournal, SauvegardePreparation, SauvegardeRelie, SauvegardeReport, type SauvegardeEtat, type SauvegardeResultat } from "../../../packages/protocol/src/index.ts";
import { envoiOuvert } from "../../desktop/src/envoi/verrou.ts";
import { ecrireReglages } from "./atomique.ts";
import { asNode } from "./config.ts";
import { findHarnaisRoot, runBackupInventory, runHarnais, stripAnsi } from "./harnais.ts";

const TIMEOUT_MS = 180_000;

/** L'heure locale, à la seconde, sans décalage : la forme du journal du paquet, pour comparer et afficher pareil. */
export function maintenantLocal(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}

export const dossierSauvegarde = (dataDir: string) => join(dataDir, "sauvegarde");
export const depotSauvegarde = (dataDir: string) => join(dossierSauvegarde(dataDir), "depot");
const fichierChoix = (dataDir: string) => join(dossierSauvegarde(dataDir), "choix.json");
const fichierDernier = (dataDir: string) => join(dossierSauvegarde(dataDir), "dernier.json");
/** Le journal que le paquet tient à chaque tentative d'envoi, hors de ce qui part. */
const journalEnvois = (dataDir: string) => join(depotSauvegarde(dataDir), ".git", "harnais-envois.jsonl");

/** Ce que l'envoi garde entre deux fois : quelle app GitHub, sa clé (chiffrée par Windows), quel dépôt. */
export const fichierRelie = (dataDir: string) => join(dossierSauvegarde(dataDir), "envoi-github.json");
/** Le compte rendu du dernier geste d'envoi, écrit par sa fenêtre. */
export const fichierTrace = (dataDir: string) => join(dossierSauvegarde(dataDir), "envoi-dernier.json");
/** Les commits dont la poussée a commencé, notés par la fenêtre avant chacune. */
export const fichierTentes = (dataDir: string) => join(dossierSauvegarde(dataDir), "envoi-tentes.json");

/** Une clé d'unité telle que le paquet la rend : `compte`, ou un chemin relatif sans remontée, sans virgule. */
export function cleValide(cle: string): boolean {
  if (cle === "compte") return true;
  if (!cle || cle.length > 300 || /[,\\:\0]/.test(cle) || cle.startsWith("/") || cle.startsWith("-")) return false;
  return cle.split("/").every((x) => x !== "" && x !== "." && x !== "..");
}

function lisTexte(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function lisJson(file: string): unknown {
  const t = lisTexte(file);
  if (t === null) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

export function lisChoix(dataDir: string): string[] {
  const raw = lisJson(fichierChoix(dataDir));
  const liste = raw && typeof raw === "object" && Array.isArray((raw as { choix?: unknown }).choix) ? (raw as { choix: unknown[] }).choix : [];
  return liste.filter((x): x is string => typeof x === "string" && cleValide(x));
}

/** Enregistre les cases cochées. Une clé invalide refuse tout l'enregistrement : rien à moitié. */
export function ecrisChoix(dataDir: string, choix: string[]): string[] {
  const mauvaise = choix.find((c) => !cleValide(c));
  if (mauvaise !== undefined) throw new Error(`clé d'agent refusée : ${JSON.stringify(mauvaise)}`);
  const propre = [...new Set(choix)].sort((a, b) => a.localeCompare(b, "fr"));
  ecrireReglages(fichierChoix(dataDir), JSON.stringify({ choix: propre }, null, 1) + "\n");
  return propre;
}

export function lisDernier(dataDir: string): SauvegardeResultat | null {
  const raw = lisJson(fichierDernier(dataDir));
  if (!raw || typeof raw !== "object") return null;
  const r = raw as SauvegardeResultat;
  return typeof r.quand === "string" && typeof r.ok === "boolean" ? r : null;
}

/** La dernière tentative d'envoi lisible du journal du paquet ; null s'il n'y en a pas. */
export function dernierEnvoi(dataDir: string): SauvegardeJournal | null {
  const t = lisTexte(journalEnvois(dataDir));
  if (!t) return null;
  const lignes = t.split("\n").filter((l) => l.trim());
  for (let i = lignes.length - 1; i >= 0; i--) {
    try {
      const e = SauvegardeJournal.safeParse(JSON.parse(lignes[i]!));
      if (e.success) return e.data;
    } catch {
      // Une ligne coupée (écriture interrompue) : on lit la précédente.
    }
  }
  return null;
}

const fichierInventaire = (dataDir: string) => join(dossierSauvegarde(dataDir), "inventaire.json");
let inventaireEnCours: Promise<SauvegardeReport> | null = null;

/**
 * L'inventaire relit tous les agents par le paquet : 21 s sur le poste de l'humain (28/12), où rien ne se cochait.
 * Le dernier lu se montre donc tout de suite, daté ; l'écran demande ensuite le frais, une seule lecture à la fois.
 */
export function inventaireSauvegarde(roots: string[], dataDir: string, frais: boolean): Promise<SauvegardeReport> {
  if (!frais) {
    const garde = SauvegardeReport.safeParse(lisJson(fichierInventaire(dataDir)));
    // Une autre racine : ce n'est pas l'inventaire de cet atelier.
    if (garde.success && garde.data.inventaire && garde.data.racine === (roots[0] ? resolve(roots[0]) : null)) return Promise.resolve(garde.data);
  }
  inventaireEnCours ??= runBackupInventory(roots)
    .then((r) => {
      const date = { ...r, lu: Date.now() };
      if (r.etat === "ok") {
        try {
          ecrireReglages(fichierInventaire(dataDir), JSON.stringify(date) + "\n");
        } catch {
          // Pas gardé : la prochaine ouverture attendra, rien d'autre.
        }
      }
      return date;
    })
    .finally(() => (inventaireEnCours = null));
  return inventaireEnCours;
}

/** `ouverte` : une fenêtre d'envoi est ouverte sur ce poste (`envoiOuvert`). */
export function etatSauvegarde(dataDir: string, ouverte = false): SauvegardeEtat {
  // Sans la clé de l'app (liaison d'avant le 30/12/2026, ou coupée en route), HUD ne peut rien envoyer : ce n'est pas relié.
  const garde = lisJson(fichierRelie(dataDir)) as { cle?: unknown } | null;
  const relie = SauvegardeRelie.safeParse(typeof garde?.cle === "string" ? garde : null);
  const geste = SauvegardeGeste.safeParse(lisJson(fichierTrace(dataDir)));
  return {
    depot: depotSauvegarde(dataDir),
    choix: lisChoix(dataDir),
    preparation: lisDernier(dataDir),
    envoi: dernierEnvoi(dataDir),
    relie: relie.success ? relie.data : null,
    geste: geste.success ? geste.data : null,
    fenetre: process.platform !== "win32" ? "impossible" : ouverte ? "ouverte" : "fermee",
  };
}

export const etatAvecFenetre = async (dataDir: string): Promise<SauvegardeEtat> => etatSauvegarde(dataDir, await envoiOuvert(dataDir));

/** Ce que la fenêtre d'envoi reçoit du service : de quoi démarrer sur ce système, et où sont les données. Rien d'autre. */
const ENV_ENVOI = /^(SystemRoot|windir|SystemDrive|ComSpec|PATH|PATHEXT|TEMP|TMP|USERPROFILE|HOMEDRIVE|HOMEPATH|HOME|USERNAME|APPDATA|LOCALAPPDATA|ProgramData|ProgramFiles|ProgramFiles\(x86\)|ProgramW6432|COCKPIT_HOME|COCKPIT_ROOTS|HUD_HARNAIS_ROOT|HARNAIS_PYTHON)$/i;
export const envEnvoi = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([k]) => ENV_ENVOI.test(k)));

/**
 * Ouvre la fenêtre d'envoi, ou ramène devant celle qui est ouverte. Rien ne lui est dit : ni quoi envoyer, ni où.
 * `lancer` : pour les essais.
 */
export async function ouvrirEnvoi(dataDir: string, lancer: (entree: string, env: NodeJS.ProcessEnv) => void = lancerEnvoi): Promise<{ ok: true } | { ok: false; error: string }> {
  if (process.platform !== "win32") return { ok: false, error: "L'envoi ne se fait pas encore depuis ce système." };
  if (await envoiOuvert(dataDir, true)) return { ok: true };
  lancer(join(import.meta.dirname, "..", "..", "desktop", "src", "envoi", "main.ts"), { ...envEnvoi(process.env), COCKPIT_HOME: resolve(dataDir) });
  return { ok: true };
}

function lancerEnvoi(entree: string, env: NodeJS.ProcessEnv): void {
  // Détaché : redémarrer le service ne coupe pas un envoi en cours, qui doit finir par éteindre son jeton.
  const p = spawn(process.execPath, [entree], { cwd: resolve(entree, ".."), env: { ...env, ...asNode(process.execPath) }, detached: true, windowsHide: true, stdio: "ignore" });
  p.on("error", () => {}); // la fenêtre ne s'ouvre pas : l'écran le voit, son état reste « fermée »
  p.unref();
}

const ANCIEN = "Le paquet installé ne sait pas encore préparer une sauvegarde (il faut la 1.2.0).";

/** Lance `harnais sauvegarde preparer` et lit sa sortie JSON ; une erreur est toujours dite. */
async function preparerPaquet(roots: string[], args: string[], installe: boolean): Promise<{ data: unknown } | { error: string; code?: string }> {
  // Pour un envoi, le paquet de la machine seulement : jamais une copie de travail, qu'un agent modifie.
  const harnaisRoot = findHarnaisRoot(installe ? [] : roots);
  if (!harnaisRoot) return { error: "Paquet harnais introuvable sur cette machine." };
  const racine = roots.length ? resolve(roots[0]!) : undefined;
  const res = await runHarnais(harnaisRoot, ["sauvegarde", "preparer", ...args], { cwd: racine, timeoutMs: TIMEOUT_MS });
  const stderr = stripAnsi(res.stderr).trim();
  if (/verbe inconnu|sous-commande inconnue/i.test(stderr)) return { error: ANCIEN };
  if (res.code === null) return { error: `Délai de ${Math.round(TIMEOUT_MS / 1000)} s dépassé.` };
  let raw: unknown;
  try {
    raw = JSON.parse(res.stdout);
  } catch {
    return { error: stderr || `La commande a échoué (code ${res.code}).` };
  }
  if (raw && typeof raw === "object" && typeof (raw as { erreur?: unknown }).erreur === "string") {
    const code = (raw as { code?: unknown }).code;
    return { error: (raw as { erreur: string }).erreur, ...(typeof code === "string" ? { code } : {}) };
  }
  return { data: raw };
}

let enCours: Promise<SauvegardeResultat> | null = null;

/**
 * Prépare les agents cochés : à blanc (`go` faux, rien d'écrit) ou dans le dépôt local, avec un commit si le scan
 * du contenu ne bloque rien. Une préparation écrite à la fois ; elle est gardée comme « dernière préparation ».
 * `tete` : le commit que la fenêtre d'envoi vient de relire sur GitHub, `null` si le dépôt y est vide. Le service, sans
 * accès, ne le donne jamais.
 */
export function preparerSauvegarde(roots: string[], dataDir: string, go: boolean, tete?: string | null): Promise<SauvegardeResultat> {
  if (go && enCours) return enCours;
  const tache = (async (): Promise<SauvegardeResultat> => {
    const quand = maintenantLocal();
    const fin = (r: SauvegardeResultat) => {
      if (go) {
        try {
          ecrireReglages(fichierDernier(dataDir), JSON.stringify(r, null, 1) + "\n");
        } catch {
          // L'état n'est qu'un rappel : une écriture ratée ne change pas le résultat rendu.
        }
      }
      return r;
    };
    const choix = lisChoix(dataDir);
    if (!choix.length) return fin({ ok: false, quand, preparation: null, error: "Aucun agent coché : rien à préparer." });
    const racine = roots[0];
    if (!racine) return fin({ ok: false, quand, preparation: null, error: "Aucune racine d'atelier configurée." });
    const args = ["--json", "--racine", resolve(racine), "--depot-local", depotSauvegarde(dataDir), "--agents", choix.join(",")];
    if (tete !== undefined) args.push("--tete-distante", tete ?? "aucune");
    const r = await preparerPaquet(roots, go ? [...args, "--go"] : args, tete !== undefined);
    if ("error" in r) return fin({ ok: false, quand, preparation: null, error: r.error, ...(r.code ? { code: r.code } : {}) });
    const p = SauvegardePreparation.safeParse(r.data);
    if (!p.success) {
      const first = p.error.issues[0];
      return fin({ ok: false, quand, preparation: null, error: `Sortie de préparation illisible${first ? ` (${first.path.join(".") || "racine"} : ${first.message})` : ""}.` });
    }
    if (p.data.bloque.length) {
      return fin({ ok: false, quand, preparation: p.data, error: "Le contrôle de ce qui part a trouvé un secret ou une mention interdite : rien n'est commité." });
    }
    return fin({ ok: true, quand, preparation: p.data, error: null });
  })();
  if (!go) return tache;
  enCours = tache.finally(() => {
    enCours = null;
  });
  return enCours;
}
