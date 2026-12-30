// Ce que l'humain a changé dans la todo et que l'agent n'a pas encore lu : joint à son prochain message, jamais de quoi
// le réveiller. Gardé en base : un redémarrage du service ne le perd pas.
import { sansBalises } from "./relay.ts";
import type { Store } from "./store.ts";

type Note = { id: string; texte: string };
const MAX = 20;

export class NotesTodo {
  private store: Store;
  constructor(store: Store) {
    this.store = store;
  }

  private lire(session: string): Note[] {
    return this.store.getSetting<Note[]>("todo-notes:" + session) ?? [];
  }

  private garder(session: string, notes: Note[]): void {
    this.store.setSetting("todo-notes:" + session, notes.slice(-MAX));
  }

  ajouter(session: string, id: string, texte: string): void {
    this.garder(session, [...this.lire(session), { id, texte: sansBalises(texte) }]);
  }

  /** Vrai si la note attendait encore : l'agent n'en a rien su. */
  retirer(session: string, id: string): boolean {
    const notes = this.lire(session);
    const reste = notes.filter((n) => n.id !== id);
    if (reste.length === notes.length) return false;
    this.garder(session, reste);
    return true;
  }

  /** La ligne à joindre au message qui part, et les notes qu'elle porte. */
  bloc(session: string): { texte: string; ids: string[] } | null {
    const notes = this.lire(session);
    if (!notes.length) return null;
    return { texte: `<system-reminder>\nL'humain a changé ta todo : ${notes.map((n) => n.texte).join(" ; ")}. Relis-la avant de continuer.\n</system-reminder>`, ids: notes.map((n) => n.id) };
  }

  /** Lues par l'agent : elles ne se redisent pas. */
  confirmer(session: string, ids: string[]): void {
    this.garder(session, this.lire(session).filter((n) => !ids.includes(n.id)));
  }
}
