// Les appels au modèle notés dans les journaux de Claude Code, pour dire qui consomme. Ces journaux portent aussi les
// images : sept jours pèsent des gigaoctets, et un seul fichier peut dépasser ce qu'une chaîne de caractères sait tenir
// (mesuré le 31/12). On les lit donc par morceaux, à part du service, et une relecture ne reprend que ce qui s'est ajouté.
import { open, readdir, realpath, stat, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import type { NatureConso } from "../../../packages/protocol/src/index.ts";
import { natureOutil, repartir, type Jetons, type Natures } from "./nature-conso.ts";

/** `t` : quand ; `cote` : fait par un sous-agent. */
export type Appel = { cle: string; t: number; neufs: number; relus: number; cote: boolean; natures: Natures };
export type AppelsConversation = { conversation: string; cote: boolean; appels: Appel[] };

/** Ce qu'on lit d'avance : « 5 h » et « Aujourd'hui » se servent alors l'un l'autre. */
const JOUR_MS = 24 * 3_600_000;
const MORCEAU = 4 * 1024 * 1024;
const MARQUE = Buffer.from('input_tokens"');
const FIN = 10;

/** Le dernier appel lu d'un fil et celui d'avant : la nature d'un appel dépend de ce que le précédent a demandé. */
type Maillon = { cle: string; jetons: Jetons; outils: Map<string, NatureConso> };
type Fil = { dernier: Maillon | null; avant: Maillon | null };
type Fils = { agent: Fil; cote: Fil };
const fils = (): Fils => ({ agent: { dernier: null, avant: null }, cote: { dernier: null, avant: null } });

/** `couvre` : les appels sont tous là depuis cet instant ; `vers` : jusqu'où le fichier est lu. */
type Lu = { taille: number; mtime: number; vers: number; couvre: number; appels: Map<string, Appel>; fils: Fils };
const lus = new Map<string, Lu>();

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

function noter(ligne: Buffer, ou: string, { appels, fils, couvre }: Lu): void {
  let j: any;
  try {
    j = JSON.parse(ligne.toString("utf8"));
  } catch {
    return; // la dernière ligne peut être en cours d'écriture : elle se relira
  }
  const u = j?.message?.usage;
  const t = Date.parse(j?.timestamp);
  if (!u || !Number.isFinite(t) || t < couvre) return;
  const jetons = { lu: num(u.input_tokens) + num(u.cache_creation_input_tokens), ecrit: num(u.output_tokens), relus: num(u.cache_read_input_tokens) };
  const relus = jetons.relus;
  const neufs = jetons.lu + jetons.ecrit;
  if (neufs + relus <= 0) return;
  // Un même appel s'écrit sur plusieurs lignes, et une conversation reprise recopie les siens : un seul compte.
  const cle = j.message.id || j.requestId ? `${j.message.id ?? ""}:${j.requestId ?? ""}` : ou;
  const cote = j.isSidechain === true;
  const fil = cote ? fils.cote : fils.agent;
  if (fil.dernier?.cle !== cle) {
    fil.avant = fil.dernier;
    fil.dernier = { cle, jetons, outils: new Map() };
  }
  const moi = fil.dernier!;
  moi.jetons = jetons;
  // Chaque ligne d'un même appel porte un de ses outils.
  if (Array.isArray(j.message.content)) for (const c of j.message.content) if (c?.type === "tool_use") moi.outils.set(String(c.id), natureOutil(String(c.name), c.input));
  const avant = fil.avant && { jetons: fil.avant.jetons, outils: [...fil.avant.outils.values()] };
  appels.set(cle, { cle, t, neufs, relus, cote, natures: repartir(jetons, [...moi.outils.values()], avant) });
}

/** Les lignes de ce bloc qui portent une consommation ; `base` : où il commence dans le fichier. */
function lireBloc(bloc: Buffer, base: number, fichier: string, lu: Lu): void {
  for (let i = bloc.indexOf(MARQUE); i >= 0; ) {
    const debut = bloc.lastIndexOf(FIN, i) + 1;
    const f = bloc.indexOf(FIN, i);
    const fin = f < 0 ? bloc.length : f;
    noter(bloc.subarray(debut, fin), `${fichier}:${base + debut}`, lu);
    i = bloc.indexOf(MARQUE, fin);
  }
}

/**
 * Où commencer pour ne rien manquer depuis `plancher` : un journal s'écrit à la suite, on cherche donc par moitiés une
 * ligne plus ancienne. Dans le doute (une ligne sans date, ou plus grosse qu'un morceau), on commence plus tôt.
 */
async function debutUtile(f: FileHandle, taille: number, plancher: number): Promise<number> {
  let sur = 0;
  let haut = taille;
  while (haut - sur > 2 * MORCEAU) {
    const milieu = Math.floor((sur + haut) / 2);
    const b = Buffer.allocUnsafe(MORCEAU);
    const { bytesRead } = await f.read(b, 0, MORCEAU, milieu);
    let apres = -1;
    for (let d = b.subarray(0, bytesRead).indexOf(FIN) + 1; d > 0; ) {
      const fin = b.subarray(0, bytesRead).indexOf(FIN, d);
      if (fin < 0) break;
      let t = NaN;
      try {
        t = Date.parse(JSON.parse(b.toString("utf8", d, fin)).timestamp);
      } catch {
        /* pas une ligne datée : la suivante */
      }
      if (Number.isFinite(t)) {
        if (t < plancher) apres = milieu + fin + 1;
        break;
      }
      d = fin + 1;
    }
    if (apres > 0) sur = apres;
    else haut = milieu;
  }
  return sur;
}

async function appelsDe(fichier: string, depuis: number, plancher: number): Promise<Appel[]> {
  const st = await stat(fichier).catch(() => null);
  if (!st?.isFile()) {
    lus.delete(fichier);
    return [];
  }
  if (st.mtimeMs < depuis) return [];
  let lu = lus.get(fichier);
  if (!lu || st.size < lu.vers || lu.couvre > plancher) lu = { taille: -1, mtime: 0, vers: -1, couvre: plancher, appels: new Map(), fils: fils() };
  if (lu.taille !== st.size || lu.mtime !== st.mtimeMs) {
    const f = await open(fichier, "r");
    try {
      if (lu.vers < 0) lu.vers = await debutUtile(f, st.size, plancher);
      let morceaux: Buffer[] = [];
      let ou = lu.vers;
      for (;;) {
        const b = Buffer.allocUnsafe(MORCEAU);
        const { bytesRead } = await f.read(b, 0, MORCEAU, ou);
        if (!bytesRead) break;
        ou += bytesRead;
        const m = b.subarray(0, bytesRead);
        const n = m.lastIndexOf(FIN);
        morceaux.push(m);
        if (n < 0) continue;
        // Jusqu'à la dernière ligne entière ; la suite attend le morceau d'après.
        const tout = morceaux.length === 1 ? m : Buffer.concat(morceaux);
        const entier = tout.length - (bytesRead - n - 1);
        lireBloc(tout.subarray(0, entier), lu.vers, fichier, lu);
        lu.vers += entier;
        morceaux = entier < tout.length ? [tout.subarray(entier)] : [];
      }
      // Une dernière ligne sans retour compte si elle est complète ; elle sera relue sans compter deux fois.
      if (morceaux.length) lireBloc(Buffer.concat(morceaux), lu.vers, fichier, lu);
    } finally {
      await f.close();
    }
    lu.taille = st.size;
    lu.mtime = st.mtimeMs;
    lus.set(fichier, lu);
  }
  return [...lu.appels.values()].filter((a) => a.t >= depuis);
}

const liste = (dir: string) => readdir(dir, { withFileTypes: true }).catch(() => []);

/** Les journaux des racines, chacun avec sa conversation et s'il est celui d'un sous-agent. */
async function journaux(racines: string[]): Promise<{ fichier: string; conversation: string; cote: boolean }[]> {
  const out: { fichier: string; conversation: string; cote: boolean }[] = [];
  const vues = new Set<string>();
  for (const r of racines) {
    const racine = await realpath(r).catch(() => null);
    if (!racine || vues.has(racine)) continue; // deux comptes peuvent partager le même dossier
    vues.add(racine);
    for (const projet of await liste(racine)) {
      const dossier = join(racine, projet.name);
      for (const e of await liste(dossier)) {
        if (e.name.endsWith(".jsonl")) out.push({ fichier: join(dossier, e.name), conversation: e.name.slice(0, -6), cote: false });
        else if (e.isDirectory()) {
          const sous = join(dossier, e.name, "subagents");
          for (const f of await liste(sous)) if (f.name.endsWith(".jsonl")) out.push({ fichier: join(sous, f.name), conversation: e.name, cote: true });
        }
      }
    }
  }
  return out;
}

let file: Promise<unknown> = Promise.resolve();
/** Les appels faits depuis `depuis`, conversation par conversation. Une lecture à la fois : elles avancent dans les mêmes fichiers. */
export function lireAppels(racines: string[], depuis: number, maintenant: number): Promise<AppelsConversation[]> {
  const lu = file.then(() => lire(racines, depuis, maintenant));
  file = lu.catch(() => undefined);
  return lu;
}

async function lire(racines: string[], depuis: number, maintenant: number): Promise<AppelsConversation[]> {
  const plancher = Math.min(depuis, maintenant - JOUR_MS);
  const out: AppelsConversation[] = [];
  const tous = await journaux(racines);
  const connus = new Set(tous.map((j) => j.fichier));
  for (const [f, lu] of lus) {
    if (!connus.has(f)) lus.delete(f);
    else for (const [k, a] of lu.appels) if (a.t < maintenant - 8 * JOUR_MS) lu.appels.delete(k); // plus aucune période ne les montre
  }
  for (const j of tous) {
    const appels = await appelsDe(j.fichier, depuis, plancher);
    if (appels.length) out.push({ conversation: j.conversation, cote: j.cote, appels });
  }
  return out;
}
