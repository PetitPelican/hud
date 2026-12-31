// Le processus de l'envoi. Le service le lance sans aucun paramètre et sans son jeton ; tout le reste est relu
// ici : l'app, sa clé et le dépôt gardés, ce qui est préparé, la portée réelle de l'app, l'état du dépôt distant.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ecrirePrive, ecrireReglages } from "../../../daemon/src/atomique.ts";
import { dataDir, projectRoots } from "../../../daemon/src/config.ts";
import { compareVersions, findHarnaisRoot, readHarnaisVersion, runHarnais } from "../../../daemon/src/harnais.ts";
import { depotSauvegarde, dossierSauvegarde, fichierRelie, fichierTentes, fichierTrace, lisChoix, lisDernier, maintenantLocal, preparerSauvegarde } from "../../../daemon/src/sauvegarde.ts";
import { TETE_REQUISE } from "../../../../packages/protocol/src/index.ts";
import { ouvrirCanal } from "./canal.ts";
import { CoffreMuet, proteger, reprendre } from "./coffre.ts";
import { dernierEnvoye, ecrireConfig, lireContenu, lireTentes, noterTente } from "./depot-local.ts";
import { ouvrirFenetre } from "./fenetre.ts";
import { effacerFichierCle, lireFichierCle } from "./fichier-cle.ts";
import { Github, lireApp, lireCle, lireDepot, PAGE_NOUVEAU_DEPOT } from "./github.ts";
import { parcours, type Reglage, type ResultatPaquet } from "./parcours.ts";
import { prendreVerrou, envoiOuvert } from "./verrou.ts";

/** Ouvre une page dans le navigateur de l'humain. Seules GitHub et la page locale de création passent. */
export function ouvrirPage(url: string): void {
  if (url !== PAGE_NOUVEAU_DEPOT && !/^https:\/\/github\.com\/[\w./-]+$/.test(url) && !/^http:\/\/127\.0\.0\.1:\d+\/creer\?state=[0-9a-f]+$/.test(url)) throw new Error("adresse refusée");
  const p = spawn(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "rundll32.exe"), ["url.dll,FileProtocolHandler", url], { stdio: "ignore", detached: true, windowsHide: true });
  p.on("error", () => {}); // l'adresse reste écrite dans la fenêtre
  p.unref();
}

/** Lit la sortie de `harnais sauvegarde envoyer --json`. */
export function lireResultat(stdout: string, code: number | null): ResultatPaquet {
  try {
    const o = JSON.parse(stdout.trim().split(/\r?\n/).pop() ?? "") as Record<string, unknown>;
    if (typeof o.erreur === "string") return { etat: "erreur", raison: o.erreur };
    if (o.etat === "ok" || o.etat === "rien" || o.etat === "a_voir" || o.etat === "en_retard" || o.etat === "refuse") return { etat: o.etat, raison: typeof o.raison === "string" ? o.raison : null, ...(typeof o.pousse === "boolean" ? { pousse: o.pousse } : {}) };
  } catch {
    // Illisible : dit ci-dessous.
  }
  return { etat: "erreur", raison: `le paquet du harnais n'a rien rendu de lisible (code ${code ?? "?"})` };
}

/** Le premier paquet qui n'envoie que ce qui est montré : avant lui, un texte retiré partait encore dans l'historique. */
export const PAQUET_MINIMUM = "1.3.2";

/** Pourquoi ce paquet ne doit rien envoyer, ou `null`. Une version illisible ne prouve rien : elle est refusée. */
export function paquetRefuse(racine: string | null): string | null {
  if (!racine) return "Le paquet du harnais est introuvable sur ce poste.";
  const v = readHarnaisVersion(racine);
  if (v && compareVersions(v, PAQUET_MINIMUM) >= 0) return null;
  return `Le harnais de ce poste est trop ancien pour envoyer (${v ?? "version inconnue"}, il faut ${PAQUET_MINIMUM}). Mets-le à jour, puis recommence.`;
}

/** La commande que git lancera pour s'identifier : notre assistant, par notre Node. */
export function assistantGit(node = process.execPath, script = join(import.meta.dirname, "identifiant-git.ts")): string {
  const q = (s: string) => `'${s.replace(/\\/g, "/").replace(/'/g, `'\\''`)}'`;
  return `!${q(node)} ${q(script)}`;
}

/** Le dépôt local réglé, le canal ouvert, le paquet lancé ; canal et réglages refermés quoi qu'il arrive. */
export async function pousser(o: { depot: string; url: string; arbre: string; jeton: string; harnais: (args: string[], env: Record<string, string>) => Promise<{ code: number | null; stdout: string }> }): Promise<ResultatPaquet> {
  const canal = await ouvrirCanal(o.jeton);
  try {
    ecrireConfig(o.depot, { url: o.url, assistant: assistantGit() });
    const r = await o.harnais(["sauvegarde", "envoyer", "--json", "--depot-local", o.depot, "--url", o.url, "--vu", o.arbre], canal.env);
    return lireResultat(r.stdout, r.code);
  } finally {
    await canal.fermer();
    ecrireConfig(o.depot, null);
  }
}

/**
 * Une clé illisible (autre compte Windows, fichier abîmé) vaut une clé absente : on relie de nouveau. Windows qui ne
 * répond pas, lui, arrête l'envoi : refaire une app laisserait l'ancienne clé valable chez GitHub.
 */
export async function lireReglage(fichier: string, relire: (garde: string) => Promise<string> = reprendre): Promise<Reglage> {
  let o: { app?: unknown; cle?: unknown; depot?: unknown };
  try {
    o = (JSON.parse(readFileSync(fichier, "utf8")) ?? {}) as typeof o;
  } catch {
    return { app: null, cle: null, depot: null }; // jamais relié, ou fichier abîmé
  }
  const app = lireApp(o.app);
  const cle = app && typeof o.cle === "string" ? lireCle(await relire(o.cle).catch((e) => (e instanceof CoffreMuet ? Promise.reject(e) : null))) : null;
  return { app, cle, depot: cle ? lireDepot(o.depot) : null };
}

/** La clé n'est écrite que chiffrée ; si Windows ne peut pas, rien n'est écrit. */
export async function ecrireReglage(fichier: string, r: Reglage): Promise<void> {
  ecrirePrive(fichier, JSON.stringify({ app: r.app, cle: r.cle ? await proteger(r.cle) : null, depot: r.depot }, null, 1) + "\n");
}

async function principal(): Promise<void> {
  const dir = dataDir();
  mkdirSync(dossierSauvegarde(dir), { recursive: true });
  let devant = () => {};
  const verrou = await prendreVerrou(dir, () => devant());
  if (!verrou) return void (await envoiOuvert(dir, true));
  const fenetre = ouvrirFenetre();
  devant = fenetre.devant;
  const depot = depotSauvegarde(dir);
  try {
    await parcours({
      fenetre,
      github: new Github(),
      ouvrir: ouvrirPage,
      lireReglage: () => lireReglage(fichierRelie(dir)),
      ecrireReglage: (r) => ecrireReglage(fichierRelie(dir), r),
      lireFichierCle,
      effacerFichierCle,
      tracer: (t) => ecrireReglages(fichierTrace(dir), JSON.stringify({ quand: maintenantLocal(), ...t }) + "\n"),
      paquetRefuse: () => paquetRefuse(findHarnaisRoot([])),
      lireContenu: () => lireContenu(depot),
      lireChoix: () => lisChoix(dir),
      dernierEnvoye: () => dernierEnvoye(depot),
      lireTentes: (url) => lireTentes(fichierTentes(dir), url),
      noterTente: (url, commit) => noterTente(fichierTentes(dir), url, commit),
      sansReponse: () => lisDernier(dir)?.code === TETE_REQUISE,
      preparer: async (tete) => (await preparerSauvegarde(projectRoots(dir), dir, true, tete)).error,
      pousser: (url, arbre, jeton) =>
        pousser({
          depot, url, arbre, jeton,
          harnais: async (args, env) => {
            // Le paquet de la machine seulement : une copie de travail, qu'un agent modifie, ne reçoit pas un envoi.
            // Relu ici : le paquet a pu changer pendant que l'humain lisait.
            const racine = findHarnaisRoot([]);
            const vieux = paquetRefuse(racine);
            if (vieux) return { code: 1, stdout: JSON.stringify({ etat: "refuse", raison: vieux, pousse: false }) };
            return runHarnais(racine!, args, { timeoutMs: 420_000, env });
          },
        }),
    });
  } finally {
    fenetre.fermer();
    verrou.close();
  }
}

if (import.meta.main) await principal();
