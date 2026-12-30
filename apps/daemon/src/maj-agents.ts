// Mettre à jour un agent depuis HUD, en deux temps. D'abord `harnais maj` inscrit la version montrée à
// l'écran pour UN dossier ; la session ouverte garde, elle, celle avec laquelle elle a démarré. Ensuite
// l'humain la redémarre d'un clic. HUD ne redémarre jamais un agent de lui-même.
import { resolve } from "node:path";
import { compareVersions, findHarnaisRoot, runHarnais, stripAnsi } from "./harnais.ts";
import { versionPrise } from "./version-chargee.ts";
import { SortieMaj, type HarnaisAgentStatus, type MajAgentResult } from "../../../packages/protocol/src/index.ts";

/** Le paquet s'arrête de lui-même : 120 s pour relire le marché, 120 s pour le dossier. HUD attend un peu plus. */
const DELAI_MS = 300_000;
const ANCIEN = "Le paquet installé ne sait pas encore mettre un agent à jour (1.3.0 ou plus).";

const cle = (p: string) => resolve(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** Ce que le paquet a répondu pour ce dossier. `fait` et `rien` (déjà inscrit) sont les deux seuls succès. */
export function lireSortie(stdout: string, cwd: string): MajAgentResult | null {
  let brut: unknown;
  try {
    brut = JSON.parse(stdout.trim().split(/\r?\n/).pop() ?? "");
  } catch {
    return null;
  }
  const s = SortieMaj.safeParse(brut);
  if (!s.success) return null;
  if (s.data.erreur) return { ok: false, apres: null, raison: s.data.erreur };
  const d = s.data.dossiers.find((x) => cle(x.dossier) === cle(cwd));
  if (!d) return null;
  const ok = d.etat === "fait" || d.etat === "rien";
  return { ok, apres: d.apres, raison: ok ? null : (d.raison ?? "Le paquet n'a pas dit pourquoi.") };
}

// Une seule à la fois : le paquet écrit le registre de tout le poste.
let enCours = false;

export type MajDemande = { cwd: string; voulue: string; suite: boolean };

/** `suite` : le marché vient d'être relu pour le dossier d'avant. `claude` : le programme de Claude, s'il se trouve. */
export async function mettreAJourAgent(roots: string[], req: MajDemande, claude: () => Promise<string | null>): Promise<MajAgentResult> {
  const racine = findHarnaisRoot(roots);
  if (!racine) return { ok: false, apres: null, raison: "Paquet harnais introuvable sur cette machine." };
  if (enCours) return { ok: false, apres: null, raison: "Une autre mise à jour est en cours." };
  enCours = true;
  try {
    const cli = await claude();
    const args = ["maj", resolve(req.cwd), "--go", "--json", "--voulue", req.voulue, ...(cli ? ["--claude", cli] : []), ...(req.suite ? ["--sans-rafraichir"] : [])];
    const res = await runHarnais(racine, args, { timeoutMs: DELAI_MS });
    if (res.code === null) return { ok: false, apres: null, raison: `Pas fini en ${DELAI_MS / 60_000} minutes : arrêté.` };
    // Un refus ou un échec sort en erreur AVEC sa réponse : c'est elle qui dit pourquoi.
    const lu = lireSortie(res.stdout, req.cwd);
    if (lu) return lu;
    const stderr = stripAnsi(res.stderr).trim();
    if (/sous-commande inconnue/i.test(stderr)) return { ok: false, apres: null, raison: ANCIEN };
    return { ok: false, apres: null, raison: stderr.slice(-300) || `Réponse illisible du paquet (code ${res.code}).` };
  } finally {
    enCours = false;
  }
}

export type VersionChargee = { sessionId: string; cwd: string; version: string };

/**
 * Ce que Claude charge, à côté de ce qui est inscrit pour chaque agent : ses sessions ouvertes restées sur une
 * version plus ancienne que celle qu'un redémarrage leur donnerait, et l'inscription qui passe devant celle du dossier.
 */
export function avecRedemarrages(agents: HarnaisAgentStatus[], chargees: VersionChargee[], derniere: string | null, prise: (cwd: string) => string | null = versionPrise): HarnaisAgentStatus[] {
  return agents.map((a) => {
    const inscrite = a.harnaisVersion;
    if (inscrite === null) return { ...a, aRedemarrer: [] };
    const autre = prise(a.cwd);
    const cible = autre ?? inscrite;
    const anciennes = chargees.filter((c) => cle(c.cwd) === cle(a.cwd) && compareVersions(c.version, cible) < 0);
    const plusAncienne = anciennes.map((c) => c.version).sort(compareVersions)[0];
    return {
      ...a,
      aRedemarrer: anciennes.map((c) => c.sessionId),
      ...(plusAncienne ? { versionChargee: plusAncienne } : {}),
      ...(autre && compareVersions(autre, inscrite) !== 0 ? { versionPrise: autre, priseEnRetard: compareVersions(autre, derniere && compareVersions(derniere, inscrite) > 0 ? derniere : inscrite) < 0 } : {}),
    };
  });
}
