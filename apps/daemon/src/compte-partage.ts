// Changer de compte Claude ne change que le compte. Claude range tout par dossier de configuration : sans ce module, un
// agent passé sur un second compte perdait sa conversation (« Resource not found », mesuré le 30/12), ses outils et ses
// serveurs MCP. Un dossier créé par HUD mène donc à celui du compte principal, sauf pour la connexion ; un dossier créé
// par l'humain (`~/.claude-pro`) reste tel quel : seule la conversation à reprendre y est recopiée.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, symlinkSync, utimesSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ecrirePrive, ecrireReglages, lireReglages } from "./atomique.ts";
import type { AccountProfileStore } from "./accountProfiles.ts";
import { memeDossier } from "./dossier.ts";

/** Ce que l'agent a écrit : rien ne s'en perd, le dossier du compte est versé dans celui du principal. */
const VERSES = ["projects", "plans", "file-history"];
/** Ce qui équipe l'agent : celui du principal vaut pour tous. */
const COMMUNS = ["plugins", "skills", "agents", "commands", "rules", "output-styles"];
const FICHIERS = ["settings.json", "CLAUDE.md"];

const etat = (p: string) => lstatSync(p, { throwIfNoEntry: false });

/** Copie en gardant la date : c'est elle qui dit laquelle de deux conversations est la plus récente. */
function copier(de: string, vers: string): void {
  mkdirSync(dirname(vers), { recursive: true });
  copyFileSync(de, vers);
  const { atime, mtime } = statSync(de);
  utimesSync(vers, atime, mtime);
}

/** Verse un dossier dans un autre : ce qui manque arrive, le plus récent l'emporte, l'ancien reste à côté. */
export function verser(de: string, vers: string): void {
  mkdirSync(vers, { recursive: true });
  for (const e of readdirSync(de, { withFileTypes: true })) {
    const a = join(de, e.name);
    const b = join(vers, e.name);
    if (e.isDirectory()) {
      verser(a, b);
      continue;
    }
    if (!e.isFile()) continue;
    const la = statSync(b, { throwIfNoEntry: false });
    if (!la) copier(a, b);
    else if (statSync(a).mtimeMs > la.mtimeMs && !readFileSync(a).equals(readFileSync(b))) {
      copier(b, b + ".hud-avant");
      copier(a, b);
    }
  }
}

function relier(nom: string, compte: string, principal: string): void {
  const ici = join(compte, nom);
  const la = join(principal, nom);
  if (!existsSync(la)) {
    // Seul ce que l'agent écrit se crée d'avance : le reste n'existe pas tant que l'humain n'en a pas.
    if (!VERSES.includes(nom)) return;
    mkdirSync(la, { recursive: true });
  }
  const deja = etat(ici);
  if (deja?.isSymbolicLink()) {
    if (memeDossier(ici, la)) return;
    throw new Error(`${ici} est un lien qui mène ailleurs`);
  }
  if (deja) {
    if (VERSES.includes(nom)) verser(ici, la);
    let cote = ici + ".avant-partage";
    for (let n = 2; etat(cote); n++) cote = `${ici}.avant-partage-${n}`;
    renameSync(ici, cote);
  }
  symlinkSync(la, ici, "junction"); // une jonction : Windows la crée sans droit particulier
}

/** Le verrou que Claude prend lui-même sur son fichier (un dossier `<fichier>.lock`), pour ne pas écrire en même temps. */
async function sousVerrou(fichier: string, f: () => void): Promise<void> {
  const verrou = fichier + ".lock";
  for (const fin = Date.now() + 5000; ; await new Promise((r) => setTimeout(r, 50))) {
    try {
      mkdirSync(verrou);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const s = etat(verrou);
      // Claude rafraîchit son verrou : au-delà, celui qui l'a posé n'est plus là.
      if (s?.isDirectory() && Date.now() - s.mtimeMs > 30_000) rmdirSync(verrou);
      else if (Date.now() > fin) throw new Error(`${fichier} reste occupé par Claude`);
    }
  }
  try {
    f();
  } finally {
    rmdirSync(verrou);
  }
}

type Projets = Record<string, Record<string, unknown>>;

/** Les serveurs MCP et les projets connus du principal, sans toucher à la connexion ni au reste. */
async function reprendreServeurs(compte: string, fichierPrincipal: string): Promise<void> {
  const fichier = join(compte, ".claude.json");
  if (!existsSync(fichier) || !existsSync(fichierPrincipal)) return; // pas encore connecté : rien à compléter
  const la = lireReglages(fichierPrincipal);
  const voulu = (ici: Record<string, unknown>) => {
    const projets = { ...(ici.projects as Projets | undefined) };
    for (const [p, v] of Object.entries((la.projects as Projets | undefined) ?? {})) projets[p] = projets[p] ? { ...projets[p], ...(v.mcpServers ? { mcpServers: v.mcpServers } : {}) } : v;
    return { ...ici, mcpServers: la.mcpServers ?? {}, projects: projets };
  };
  const avant = lireReglages(fichier);
  if (isDeepStrictEqual(voulu(avant), avant)) return;
  await sousVerrou(fichier, () => ecrirePrive(fichier, JSON.stringify(voulu(lireReglages(fichier)), null, 2)));
}

/** Rend un dossier de compte créé par HUD équivalent au principal. Rend ce qui n'a pas pu l'être, pour le journal. */
export async function partagerCompte(compte: string, principal = join(homedir(), ".claude"), fichierPrincipal = join(homedir(), ".claude.json")): Promise<string[]> {
  const rates: string[] = [];
  const essayer = async (quoi: string, f: () => void | Promise<void>) => {
    try {
      await f();
    } catch (e) {
      rates.push(`${quoi} : ${(e as Error).message}`);
    }
  };
  mkdirSync(compte, { recursive: true });
  for (const nom of [...VERSES, ...COMMUNS]) await essayer(nom, () => relier(nom, compte, principal));
  for (const nom of FICHIERS)
    await essayer(nom, () => {
      const de = join(principal, nom);
      const vers = join(compte, nom);
      if (existsSync(de) && !(existsSync(vers) && readFileSync(de).equals(readFileSync(vers)))) ecrireReglages(vers, readFileSync(de, "utf8"));
    });
  await essayer("serveurs MCP", () => reprendreServeurs(compte, fichierPrincipal));
  return rates;
}

/** Où est une conversation dans un dossier de configuration ; les projets sont rangés par dossier de travail. */
function trouver(config: string, sid: string): { projet: string; fichier: string; at: number } | null {
  const racine = join(config, "projects");
  if (!existsSync(racine)) return null;
  for (const projet of readdirSync(racine)) {
    const fichier = join(racine, projet, sid + ".jsonl");
    const s = statSync(fichier, { throwIfNoEntry: false });
    if (s) return { projet, fichier, at: s.mtimeMs };
  }
  return null;
}

/** La conversation, à jour dans le dossier où l'agent va démarrer. Vrai si elle y a été recopiée. */
export function amenerConversation(sid: string, vers: string, dossiers: string[]): boolean {
  if (!/^[\w-]+$/.test(sid)) return false;
  const ici = trouver(vers, sid);
  let mieux = ici;
  for (const d of dossiers) {
    const t = trouver(d, sid);
    if (t && (!mieux || t.at > mieux.at)) mieux = t;
  }
  if (!mieux || mieux === ici || (ici && memeDossier(ici.fichier, mieux.fichier))) return false;
  const cible = join(vers, "projects", mieux.projet);
  if (ici) copier(ici.fichier, ici.fichier + ".hud-avant");
  copier(mieux.fichier, ici?.fichier ?? join(cible, sid + ".jsonl"));
  // Les sorties longues et les sous-agents d'une conversation sont dans un dossier à son nom, à côté d'elle.
  const annexe = mieux.fichier.slice(0, -".jsonl".length);
  if (etat(annexe)?.isDirectory()) verser(annexe, ici ? ici.fichier.slice(0, -".jsonl".length) : join(cible, sid));
  return true;
}

/**
 * Avant de lancer un Claude : le dossier de son compte a tout ce qu'il lui faut. Un partage incomplet se note et n'arrête
 * pas l'agent ; une conversation qui n'arrive pas l'arrête, sinon il repartirait sans son fil.
 */
export function preparateur(comptes: Pick<AccountProfileStore, "state">, dataDir: string, log: (ligne: string) => void, maison = homedir()) {
  const principal = join(maison, ".claude");
  const aHud = join(dataDir, "account-profiles", "claude");
  return async (dossierClaude: string | undefined, conversation: string | null): Promise<void> => {
    const ici = dossierClaude || principal;
    if (memeDossier(dirname(ici), aHud)) for (const rate of await partagerCompte(ici, principal, join(maison, ".claude.json"))) log(`compte Claude, partage incomplet : ${rate}`);
    if (!conversation) return;
    const autres = comptes.state().profiles.flatMap((p) => (p.provider === "claude" ? [p.configDir ?? principal] : []));
    amenerConversation(conversation, ici, autres);
  };
}
