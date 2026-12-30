import type { DatabaseSync } from "node:sqlite";
import type { EventType, NormalizedEvent, ProviderId } from "../../../packages/protocol/src/index.ts";
import { condense } from "./condense.ts";

/** Une tranche : assez d'événements pour que le condensé serve, assez peu pour que personne n'attende sa mise en forme. */
export const TAILLE = 2000;
const SOUFFLE_MS = 25;
/** À monter quand la condensation change : les tranches d'avant se refont. */
const FORME = 2;

/**
 * L'historique des fils, condensé d'avance et prêt à envoyer. Relire et condenser 97 000 événements bloquait le
 * service 4 s à chaque ouverture (28/12) ; ce qui est passé ne change plus, il se garde donc par tranches.
 * Une tranche n'est qu'un reflet du journal : l'effacer ne perd rien, elle se refait.
 */
export class Tranches {
  private readonly db: DatabaseSync;
  private readonly signaler: (ligne: string) => void;
  private minuteur: ReturnType<typeof setTimeout> | null = null;
  private ferme = false;

  constructor(db: DatabaseSync, signaler: (ligne: string) => void) {
    this.db = db;
    this.signaler = signaler;
    // Le déclencheur suit tout effacement du journal, même fait hors du service : jamais un historique qui n'existe plus.
    db.exec(`
      CREATE TABLE IF NOT EXISTS tranches (session_id TEXT NOT NULL, de INTEGER NOT NULL, a INTEGER NOT NULL, forme INTEGER NOT NULL, lot TEXT NOT NULL, PRIMARY KEY (session_id, de));
      CREATE TRIGGER IF NOT EXISTS tranches_effacement AFTER DELETE ON events BEGIN DELETE FROM tranches WHERE session_id = OLD.session_id; END;
      CREATE TRIGGER IF NOT EXISTS tranches_correction AFTER UPDATE ON events BEGIN DELETE FROM tranches WHERE session_id = OLD.session_id; END;
    `);
    db.prepare("DELETE FROM tranches WHERE forme <> ?").run(FORME);
  }

  fermer(): void {
    this.ferme = true;
    if (this.minuteur) clearTimeout(this.minuteur);
    this.minuteur = null;
  }

  private lire(id: string, de: number, a: number, limite: number, provider: ProviderId): NormalizedEvent[] {
    return this.db
      .prepare("SELECT seq, ts, type, payload FROM events WHERE session_id = ? AND seq > ? AND seq <= ? ORDER BY seq LIMIT ?")
      .all(id, de, a, limite)
      .map((r: any) => ({ seq: Number(r.seq), sessionId: id, provider, timestamp: Number(r.ts), type: r.type as EventType, payload: JSON.parse(r.payload) }));
  }

  /** Ce qui suit `lastSeq` dans le fil : des lots d'événements condensés, dans l'ordre, déjà écrits en JSON. */
  depuis(id: string, lastSeq: number, provider: ProviderId): string[] {
    const lots: string[] = [];
    const brut = (de: number, a: number) => {
      const evs = condense(this.lire(id, de, a, -1, provider));
      for (let i = 0; i < evs.length; i += TAILLE) lots.push(JSON.stringify(evs.slice(i, i + TAILLE)));
    };
    const rangees = this.db.prepare("SELECT de, a, lot FROM tranches WHERE session_id = ? AND de >= ? ORDER BY de").all(id, lastSeq) as { de: number; a: number; lot: string }[];
    let la = lastSeq;
    for (const t of rangees) {
      if (t.de > la) brut(la, t.de);
      lots.push(t.lot);
      la = t.a;
    }
    brut(la, Number.MAX_SAFE_INTEGER);
    return lots;
  }

  /** Range en arrière-plan, une tranche à la fois, ce que les fils ont d'avance ; le plus récent d'abord. */
  preparer(): void {
    if (this.minuteur || this.ferme) return;
    const ratees = new Set<string>();
    const pas = () => {
      this.minuteur = null;
      if (this.ferme) return;
      const s = (
        this.db
          .prepare("SELECT s.id, s.provider, COALESCE((SELECT MAX(a) FROM tranches t WHERE t.session_id = s.id), 0) AS la FROM sessions s WHERE s.last_seq - la >= ? ORDER BY s.updated_at DESC")
          .all(TAILLE) as { id: string; provider: ProviderId; la: number }[]
      ).find((x) => !ratees.has(x.id));
      if (!s) return;
      try {
        const evs = this.lire(s.id, s.la, Number.MAX_SAFE_INTEGER, TAILLE, s.provider);
        // Une tranche incomplète changerait encore : elle attend.
        if (evs.length < TAILLE) ratees.add(s.id);
        else this.db.prepare("INSERT OR REPLACE INTO tranches (session_id, de, a, forme, lot) VALUES (?, ?, ?, ?, ?)").run(s.id, s.la, evs.at(-1)!.seq, FORME, JSON.stringify(condense(evs)));
      } catch (e) {
        ratees.add(s.id);
        this.signaler(`historique condensé de ${s.id} : ${(e as Error).message}`);
      }
      this.minuteur = setTimeout(pas, SOUFFLE_MS).unref();
    };
    this.minuteur = setTimeout(pas, SOUFFLE_MS).unref();
  }
}
