// Ce que HUD donne à OpenCode à son lancement : ses sous-agents et ses autorisations, dans un fichier désigné par
// `OPENCODE_CONFIG`. Mesuré avec la 2.6.7 : ce fichier passe avant les réglages du projet, qui gardent donc la main
// (son refus reste un refus, ses sous-agents gardent leur modèle) ; sans règle du projet, « Demander » arrête bien une
// commande et une écriture, sous-agents compris. OpenCode ne le lit qu'au démarrage.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Choice } from "../../../packages/protocol/src/index.ts";
import { effortPossible, type Resolu } from "./reglages.ts";

/** Ses sous-agents à lui ; ceux qu'un projet définit gardent les leurs. */
const SOUS_AGENTS = ["explore", "general"];
const DEMANDER = [
  { action: "shell", resource: "*", effect: "ask" },
  { action: "edit", resource: "*", effect: "ask" },
];

/** Ce que ce poste a déjà réglé lui-même : HUD ne passe pas par-dessus. */
export function dejaRegle(env: Record<string, string | undefined> = process.env): { tout: boolean; droits: boolean } {
  if (env.OPENCODE_CONFIG || env.OPENCODE_CONFIG_CONTENT) return { tout: true, droits: true };
  const dossier = join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode");
  const droits = ["config.json", "opencode.json", "opencode.jsonc"].some((f) => {
    try {
      return /"permissions?"\s*:/.test(readFileSync(join(dossier, f), "utf8"));
    } catch (e) {
      // Pas de fichier : rien de réglé. Un fichier là mais illisible : dans le doute, on n'y touche pas.
      return (e as NodeJS.ErrnoException).code !== "ENOENT";
    }
  });
  return { tout: false, droits };
}

/** Le contenu du fichier, ou `null` quand OpenCode garde tout tel quel. */
export function configOpencode(v: Pick<Resolu, "modele" | "effort" | "sousModele" | "sousEffort">, agent: { modele: string | null; effort: string | null }, efforts: Record<string, Choice[]>, demander: boolean): string | null {
  const m = v.sousModele.valeur;
  const e = v.sousEffort.valeur;
  const aLui = m && m !== "agent" ? m.id : null;
  const niveau = e && e !== "agent" ? e : null;
  const config: Record<string, unknown> = {};
  const modele = aLui ?? v.modele.valeur?.id ?? agent.modele;
  if ((aLui || niveau) && modele) {
    const voulu = niveau ?? v.effort.valeur ?? agent.effort;
    const variante = voulu ? effortPossible(voulu, efforts[modele] ?? []) : null;
    config.agents = Object.fromEntries(SOUS_AGENTS.map((a) => [a, { model: variante ? `${modele}#${variante}` : modele }]));
  }
  if (demander) config.permissions = DEMANDER;
  return Object.keys(config).length ? JSON.stringify(config) : null;
}

/** Pose le fichier d'une session et rend son chemin ; écrit à côté puis renommé : OpenCode ne le lit jamais à moitié. */
export function poserConfig(dossier: string, id: string, contenu: string): string {
  mkdirSync(dossier, { recursive: true });
  const fichier = join(dossier, `${id}.json`);
  writeFileSync(`${fichier}.neuf`, contenu, { mode: 0o600 });
  renameSync(`${fichier}.neuf`, fichier);
  return fichier;
}
