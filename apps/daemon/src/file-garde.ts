// Ce qui attend dans la file, dit à la garde du harnais (son contrat, 25/12) : `files/<conversation>.json`, avec
// {"paused", "messages": [débuts]}, réécrit à chaque changement et retiré quand la file est vide. Sans lui, l'agent
// ne sait pas que l'humain attend derrière son tour (l'humain, 28/12 : « le garde qui indique si tu dois rendre la main »).
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ecrirePrive } from "./atomique.ts";

/** Le nom vient de l'agent : rien d'autre qu'un identifiant n'entre dans un chemin. */
const CONVERSATION = /^[A-Za-z0-9-]{8,64}$/;
/** Le début suffit à dire de quoi il s'agit ; le message entier arrive par la file. */
const DEBUT = 100;

export type FileDite = { paused: boolean; messages: string[] };

export class FileGarde {
  private dir: string;
  /** Pour chaque session, la conversation dite en dernier : elle change quand la session change d'agent. */
  private dites = new Map<string, string>();

  /** Les fiches d'un arrêt précédent partent : la file relue au démarrage fait foi. */
  constructor(dir: string) {
    this.dir = dir;
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith(".json") || f.endsWith(".tmp")) this.retirer(f);
  }

  /** Ce qui attend dans cette session ; `null` ou rien en attente : sa fiche s'en va. */
  dire(session: string, conversation: string | null, file: FileDite | null): void {
    const avant = this.dites.get(session);
    const messages = (file?.messages ?? []).map((m) => m.replace(/\s+/g, " ").trim().slice(0, DEBUT)).filter(Boolean);
    const ici = conversation && CONVERSATION.test(conversation) && messages.length ? conversation : null;
    if (avant && avant !== ici) {
      this.retirer(avant + ".json");
      this.dites.delete(session);
    }
    if (!ici) return;
    try {
      ecrirePrive(join(this.dir, ici + ".json"), JSON.stringify({ paused: file!.paused, messages }));
      this.dites.set(session, ici);
    } catch (e) {
      console.error(`file d'attente : la fiche pour la garde n'a pas pu s'écrire (${(e as Error).message})`);
    }
  }

  private retirer(nom: string): void {
    try {
      rmSync(join(this.dir, nom), { force: true });
    } catch (e) {
      console.error(`file d'attente : une ancienne fiche n'a pas pu être retirée (${(e as Error).message})`);
    }
  }
}
