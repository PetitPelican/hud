// La liste des mots à ne jamais envoyer, lue et écrite pour l'écran seul. Le paquet refuse tout envoi sans elle.
// Ces mots sont sensibles : aucun n'entre dans un message d'erreur, un journal, un export ou un outil d'agent
// (aucune route sous `/api/relay/`), et aucune copie de l'ancienne liste n'est gardée.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { type MentionsEtat, MentionsRequest, type MentionsTexte, motsDeListe } from "../../../packages/protocol/src/mentions.ts";
import { ecrirePrive } from "./atomique.ts";

/** Le dossier personnel tel que le paquet le résout (`socle.maison`) : les deux doivent lire le même fichier. */
export const maison = (homeDir?: string): string => homeDir ?? (process.env.HOME || process.env.USERPROFILE || homedir());
export const fichierMentions = (homeDir?: string) => join(maison(homeDir), ".claude", "harnais-sauvegarde-mentions");

const ABSENTE = "absente";

type Lu = { etat: "absente" } | { etat: "illisible"; raison: string } | { etat: "lu"; texte: string; marque: boolean; version: string };

const codeDe = (e: unknown) => (e as NodeJS.ErrnoException).code ?? "erreur inconnue";
const PAS_UTF8 = "le fichier n'est pas un texte en UTF-8";

function lis(file: string): Lu {
  let brut: Buffer;
  try {
    brut = readFileSync(file);
  } catch (e) {
    if (codeDe(e) !== "ENOENT") return { etat: "illisible", raison: `le fichier ne s'ouvre pas (${codeDe(e)})` };
    return { etat: "absente" };
  }
  let texte: string;
  try {
    texte = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(brut);
  } catch {
    return { etat: "illisible", raison: PAS_UTF8 };
  }
  if (texte.includes("\0")) return { etat: "illisible", raison: PAS_UTF8 };
  const marque = texte.startsWith("\uFEFF");
  return { etat: "lu", texte: marque ? texte.slice(1) : texte, marque, version: createHash("sha256").update(brut).digest("hex") };
}

export function etatMentions(file: string): MentionsEtat {
  const l = lis(file);
  if (l.etat === "absente") return { etat: "absente", mots: 0, marque: false, raison: null };
  if (l.etat === "illisible") return { etat: "illisible", mots: 0, marque: false, raison: l.raison };
  const mots = motsDeListe(l.texte).length;
  return { etat: mots ? "ok" : "vide", mots, marque: l.marque, raison: null };
}

export type Refus = { code: 400 | 409 | 500; corps: { error: string; code: "vide" | "conflit" | "illisible" | "ecriture" } };

export function texteMentions(file: string): MentionsTexte | Refus {
  const l = lis(file);
  if (l.etat === "illisible") return { code: 409, corps: { error: `La liste ne se lit pas : ${l.raison}.`, code: "illisible" } };
  return l.etat === "absente" ? { texte: "", version: ABSENTE } : { texte: l.texte, version: l.version };
}

/**
 * Écrit la liste entière, notes comprises, si elle n'a pas changé depuis la version lue. Une liste sans aucun mot est
 * refusée : le paquet la tient pour absente.
 */
export function ecrisMentions(file: string, texte: string, version: string): MentionsEtat | Refus {
  const saisi = texte.replace(/^\uFEFF/, "");
  if (!motsDeListe(saisi).length || saisi.includes("\0")) return { code: 400, corps: { error: "Il faut au moins un mot : avec une liste vide, le paquet refuse tout envoi.", code: "vide" } };
  // Relue juste avant d'écrire.
  const avant = lis(file);
  if (avant.etat === "illisible") return { code: 409, corps: { error: `La liste ne se lit pas : ${avant.raison}. Elle n'a pas été touchée.`, code: "illisible" } };
  if ((avant.etat === "lu" ? avant.version : ABSENTE) !== version) return { code: 409, corps: { error: "La liste a changé ailleurs depuis que tu l'as ouverte. Rien n'a été écrasé.", code: "conflit" } };
  // Les fins de ligne du fichier restent les siennes.
  const fin = avant.etat === "lu" && avant.texte.includes("\r\n") ? "\r\n" : "\n";
  const propre = saisi.replace(/\r\n|\r/g, "\n").replace(/\n*$/, "\n").replace(/\n/g, fin);
  try {
    // Un lien (liste rangée ailleurs) reste un lien : on écrit son fichier.
    const cible = avant.etat === "lu" && lstatSync(file).isSymbolicLink() ? realpathSync(file) : file;
    ecrirePrive(cible, propre);
  } catch (e) {
    return { code: 500, corps: { error: `La liste n'a pas pu être écrite (${codeDe(e)}).`, code: "ecriture" } };
  }
  return etatMentions(file);
}

/** Les routes de l'écran : derrière la connexion comme tout `/api/`, jamais gardées en cache. */
export function routesMentions(app: FastifyInstance, homeDir?: string): void {
  const chemin = "/api/sauvegarde/mentions";
  const sansCache = { "cache-control": "no-store" };
  app.get(chemin, async (_req, reply) => reply.headers(sansCache).send(etatMentions(fichierMentions(homeDir))));
  app.get(`${chemin}/texte`, async (_req, reply) => {
    const r = texteMentions(fichierMentions(homeDir));
    return reply.code("code" in r ? r.code : 200).headers(sansCache).send("code" in r ? r.corps : r);
  });
  app.put(chemin, async (req, reply) => {
    const parsed = MentionsRequest.safeParse(req.body);
    // Sans le détail du refus : il pourrait redire les mots.
    if (!parsed.success) return reply.code(400).send({ error: "liste invalide ou trop longue" });
    const r = ecrisMentions(fichierMentions(homeDir), parsed.data.texte, parsed.data.version);
    return reply.code("code" in r ? r.code : 200).headers(sansCache).send("code" in r ? r.corps : r);
  });
}
