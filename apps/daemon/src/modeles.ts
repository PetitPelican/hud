// Le menu des modèles côté service : favoris et plis, et « les plus utilisés » — les messages envoyés par modèle
// sur 30 jours. Le journal ne dit pas le modèle d'un message : il se note ici à l'envoi (celui que la session
// porte à cet instant), si bien que la lecture ne parcourt jamais le journal.
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import { ChangementModeles, PreferencesModeles, type EtatModeles, type UsageModele } from "../../../packages/protocol/src/modeles.ts";

const FENETRE_MS = 30 * 86_400_000;
const CLE = "modeles";
const REPRIS = "modeles.repris";
const SOUFFLE_MS = 25;

type Reglages = { getSetting<T>(key: string): T | null; setSetting(key: string, value: unknown): void };

export class Modeles {
  private readonly db: DatabaseSync;
  private readonly reglages: Reglages;
  private readonly signaler: (ligne: string) => void;
  private minuteur: ReturnType<typeof setTimeout> | null = null;

  constructor(db: DatabaseSync, reglages: Reglages, signaler: (ligne: string) => void) {
    this.db = db;
    this.reglages = reglages;
    this.signaler = signaler;
    // `info` : un avis posté, pas un message qui fait travailler un modèle. Le premier message d'une session neuve
    // part avant que l'agent ait dit son modèle : le second déclencheur le complète dès qu'il le dit.
    db.exec(`
      CREATE TABLE IF NOT EXISTS envois_modele (session_id TEXT NOT NULL, seq INTEGER NOT NULL, ts INTEGER NOT NULL, provider TEXT NOT NULL, model TEXT, PRIMARY KEY (session_id, seq));
      CREATE INDEX IF NOT EXISTS envois_modele_compte ON envois_modele (ts, provider, model);
      CREATE TRIGGER IF NOT EXISTS envois_modele_note AFTER INSERT ON events
        WHEN NEW.type = 'user_message' AND json_extract(NEW.payload, '$.info') IS NOT 1
        BEGIN
          INSERT OR IGNORE INTO envois_modele (session_id, seq, ts, provider, model)
          SELECT NEW.session_id, NEW.seq, NEW.ts, provider, model FROM sessions WHERE id = NEW.session_id;
        END;
      CREATE TRIGGER IF NOT EXISTS envois_modele_complete AFTER UPDATE OF model ON sessions
        WHEN OLD.model IS NULL AND NEW.model IS NOT NULL
        BEGIN
          UPDATE envois_modele SET model = NEW.model, provider = NEW.provider WHERE session_id = NEW.id AND model IS NULL;
        END;
    `);
  }

  preferences(): PreferencesModeles {
    const garde = this.reglages.getSetting<unknown>(CLE);
    return garde === null ? { favoris: [], plis: {} } : PreferencesModeles.parse(garde);
  }

  changer({ favori, pli }: ChangementModeles): PreferencesModeles {
    const p = this.preferences();
    if (favori) {
      const autres = p.favoris.filter((c) => c !== favori.cle);
      p.favoris = favori.actif ? [...autres, favori.cle] : autres;
    }
    if (pli) p.plis[pli.groupe] = pli.ouvert;
    const garde = PreferencesModeles.parse(p);
    this.reglages.setSetting(CLE, garde);
    return garde;
  }

  usage(now = Date.now()): UsageModele[] {
    const depuis = now - FENETRE_MS;
    this.db.prepare("DELETE FROM envois_modele WHERE ts < ?").run(depuis);
    return this.db
      .prepare("SELECT provider, model, COUNT(*) AS n FROM envois_modele WHERE ts >= ? AND model IS NOT NULL GROUP BY provider, model ORDER BY n DESC, model")
      .all(depuis) as UsageModele[];
  }

  /**
   * Une fois : les messages des 30 derniers jours, envoyés avant que leur modèle soit noté. Une session à la fois,
   * en arrière-plan. Interrompue, la reprise repart au lancement suivant sans rien compter deux fois.
   */
  preparer(now = Date.now()): void {
    if (this.reglages.getSetting<boolean>(REPRIS)) return;
    const depuis = now - FENETRE_MS;
    const reste = (this.db.prepare("SELECT id FROM sessions WHERE updated_at >= ?").all(depuis) as { id: string }[]).map((r) => r.id);
    const suite = () => {
      const id = reste.pop();
      try {
        if (id === undefined) return this.reglages.setSetting(REPRIS, true);
        this.reprendre(id, depuis);
      } catch (e) {
        return this.signaler(`modèles les plus utilisés : reprise arrêtée (${(e as Error).message}), elle repartira au prochain lancement`);
      }
      this.minuteur = setTimeout(suite, SOUFFLE_MS);
      this.minuteur.unref();
    };
    this.minuteur = setTimeout(suite, SOUFFLE_MS);
    this.minuteur.unref();
  }

  /**
   * D'où vient le modèle d'un ancien message : du dernier changement de modèle que le fil a noté avant lui ; sans
   * aucun changement depuis la dernière bascule d'agent, du modèle actuel de la session. Sinon il est inconnu
   * (avant le premier changement, avant une bascule) et le message n'est pas compté.
   */
  private reprendre(id: string, depuis: number): void {
    const s = this.db.prepare("SELECT provider, model FROM sessions WHERE id = ?").get(id) as { provider: string; model: string | null } | undefined;
    if (!s) return;
    const lignes = this.db
      .prepare(
        `SELECT seq, ts, type, payload FROM events WHERE session_id = ? AND (type = 'user_message'
           OR (type = 'session_info' AND json_extract(payload, '$.model') IS NOT NULL)
           OR (type = 'history' AND instr(payload, '<handoff-agent>') > 0)) ORDER BY seq`,
      )
      .all(id) as { seq: number; ts: number; type: string; payload: string }[];
    const fil = lignes.slice(lignes.findLastIndex((l) => l.type === "history") + 1);
    let modele = fil.some((l) => l.type === "session_info") ? null : s.model;
    const noter = this.db.prepare("INSERT OR IGNORE INTO envois_modele (session_id, seq, ts, provider, model) VALUES (?, ?, ?, ?, ?)");
    // Une seule écriture par session : une par message faisait attendre le service.
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const l of fil) {
        if (l.type === "session_info") modele = (JSON.parse(l.payload) as { model: string }).model;
        else if (modele && Number(l.ts) >= depuis && (JSON.parse(l.payload) as { info?: boolean }).info !== true) noter.run(id, l.seq, l.ts, s.provider, modele);
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  fermer(): void {
    if (this.minuteur) clearTimeout(this.minuteur);
    this.minuteur = null;
  }
}

/** `GET` et `PUT /api/modeles`, derrière la même authentification que les autres routes. */
export function monterModeles(app: FastifyInstance, modeles: Modeles): void {
  const etat = (): EtatModeles => ({ ...modeles.preferences(), usage: modeles.usage() });
  app.get("/api/modeles", async () => etat());
  app.put("/api/modeles", async (req, reply) => {
    const c = ChangementModeles.safeParse(req.body);
    if (!c.success) return reply.code(400).send({ error: "changement du menu des modèles invalide" });
    modeles.changer(c.data);
    return etat();
  });
}
