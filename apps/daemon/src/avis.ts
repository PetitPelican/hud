// « Valider » sans tour (Designer, 30/12) : l'avis noté est gardé ici, par session, et part en tête du premier tour
// qui suit. Il vaut pour la version montrée : remontré, modifié ou parti, il tombe. Il ne quitte la base qu'une fois
// l'agent au travail avec ; d'ici là il est « en route », ni renvoyé ni annulable, et un départ raté le rend.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { blocAvis, cleFichier, designation, ligneValide, nomMontre } from "../../../packages/protocol/src/avis.ts";

/** `seq` : l'événement qui a montré la version jugée ; `empreinte` : le fichier au moment du clic. */
export type AvisNote = { cle: string; seq: number; path: string; nom: string; empreinte: string; at: number };

export class AvisGardes {
  private db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec("CREATE TABLE IF NOT EXISTS avis (session_id TEXT NOT NULL, cle TEXT NOT NULL, seq INTEGER NOT NULL, path TEXT NOT NULL, nom TEXT NOT NULL, empreinte TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (session_id, cle))");
  }

  /** Dans l'ordre où les versions ont été montrées. */
  liste(sessionId: string): AvisNote[] {
    return (this.db.prepare("SELECT cle, seq, path, nom, empreinte, at FROM avis WHERE session_id = ? ORDER BY seq").all(sessionId) as AvisNote[]).map((r) => ({ ...r, seq: Number(r.seq), at: Number(r.at) }));
  }

  poser(sessionId: string, n: AvisNote): void {
    this.db.prepare("INSERT OR REPLACE INTO avis (session_id, cle, seq, path, nom, empreinte, at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(sessionId, n.cle, n.seq, n.path, n.nom, n.empreinte, n.at);
  }

  retirer(sessionId: string, cles: readonly string[]): void {
    const un = this.db.prepare("DELETE FROM avis WHERE session_id = ? AND cle = ?");
    for (const cle of cles) un.run(sessionId, cle);
  }

  oublier(sessionId: string): void {
    this.db.prepare("DELETE FROM avis WHERE session_id = ?").run(sessionId);
  }

  /** Ce que la session a montré, dans l'ordre. */
  montres(sessionId: string): { seq: number; path: string; title?: string }[] {
    return (this.db.prepare("SELECT seq, payload FROM events WHERE session_id = ? AND type = 'artifact' ORDER BY seq").all(sessionId) as { seq: number; payload: string }[]).map((r) => ({ seq: Number(r.seq), ...(JSON.parse(r.payload) as { path: string; title?: string }) }));
  }
}

export type AvisMoyens = {
  gardes: AvisGardes;
  cwd: (sessionId: string) => string;
  /** Le fichier sur le disque, avec les règles de l'aperçu ; lève s'il n'y est plus. */
  fichier: (sessionId: string, path: string) => string;
  /** Les textes de l'humain qui attendent dans la file : les avis qu'ils disent partent avec eux. */
  enFile: (sessionId: string) => string[];
  /** L'état des avis notés, pour tous les écrans. */
  dire: (sessionId: string, notes: { seq: number; path: string }[]) => void;
  /** La trace au fil de ce qui est parti. */
  tracer: (sessionId: string, bloc: string) => void;
};

/** Les avis en route avec un tour : leur texte, à mettre en tête. */
export type Depart = { texte: string };

export class Avis {
  private m: AvisMoyens;
  private route = new Map<string, { notes: AvisNote[]; texte: string; parti: boolean }>();
  constructor(m: AvisMoyens) {
    this.m = m;
  }

  private empreinte(sessionId: string, path: string): string {
    return createHash("sha256").update(readFileSync(this.m.fichier(sessionId, path))).digest("hex");
  }

  /** La dernière version montrée de chaque fichier, à son nom. */
  private versions(sessionId: string): Map<string, { seq: number; path: string; nom: string }> {
    const cwd = this.m.cwd(sessionId);
    const vus = new Map<string, { seq: number; path: string; nom: string }>();
    for (const e of this.m.gardes.montres(sessionId)) {
      const cle = cleFichier(e.path, cwd);
      vus.set(cle, { seq: e.seq, path: e.path, nom: nomMontre(e.title, vus.get(cle)?.nom, e.path) });
    }
    return vus;
  }

  private redire(sessionId: string): void {
    this.m.dire(sessionId, this.m.gardes.liste(sessionId).map((n) => ({ seq: n.seq, path: n.path })));
  }

  private enRoute(sessionId: string): Set<string> {
    return new Set(this.route.get(sessionId)?.notes.map((n) => n.cle));
  }

  noter(sessionId: string, seq: number, path: string): void {
    const cle = cleFichier(path, this.m.cwd(sessionId));
    const vu = this.versions(sessionId).get(cle);
    if (!vu) throw new Error("ce fichier n'a pas été montré");
    if (vu.seq !== seq) throw new Error("le fichier a été remontré depuis : juge sa nouvelle version");
    if (this.enRoute(sessionId).has(cle)) return;
    this.m.gardes.poser(sessionId, { cle, seq, path: vu.path, nom: vu.nom, empreinte: this.empreinte(sessionId, vu.path), at: Date.now() });
    this.redire(sessionId);
  }

  annuler(sessionId: string, seq: number): void {
    const n = this.m.gardes.liste(sessionId).find((x) => x.seq === seq);
    if (!n || this.enRoute(sessionId).has(n.cle)) throw new Error("trop tard pour annuler : l'agent a déjà cet avis");
    this.m.gardes.retirer(sessionId, [n.cle]);
    this.redire(sessionId);
  }

  /** Retire les avis qui ne valent plus : fichier remontré, modifié ou parti. Rend ceux qui restent à envoyer. */
  verifier(sessionId: string): AvisNote[] {
    const notes = this.m.gardes.liste(sessionId);
    if (!notes.length) return [];
    const vus = this.versions(sessionId);
    const route = this.enRoute(sessionId);
    const morts = notes.filter((n) => {
      if (route.has(n.cle)) return false;
      if (vus.get(n.cle)?.seq !== n.seq) return true;
      try {
        return this.empreinte(sessionId, n.path) !== n.empreinte;
      } catch {
        return true; // parti, ou plus lisible : ce qui a été jugé n'est plus là
      }
    });
    if (morts.length) {
      this.m.gardes.retirer(sessionId, morts.map((n) => n.cle));
      this.redire(sessionId);
    }
    return notes.filter((n) => !morts.includes(n) && !route.has(n.cle));
  }

  /** Les lignes de ces avis, et ceux que ces textes disent déjà. */
  private lignes(sessionId: string, notes: AvisNote[]): { note: AvisNote; ligne: string; dite: (textes: readonly string[]) => boolean }[] {
    const vus = this.versions(sessionId);
    const tous = [...vus.values()];
    return notes.map((note) => {
      const nom = vus.get(note.cle)!.nom;
      const double = tous.filter((v) => v.nom === nom).length > 1;
      const formes = [ligneValide(designation(nom, note.path, true)), ...(notes.filter((n) => vus.get(n.cle)!.nom === nom).length === 1 ? [ligneValide(designation(nom, note.path, false))] : [])];
      return { note, ligne: ligneValide(designation(nom, note.path, double)), dite: (textes) => textes.some((t) => t.split("\n").some((l) => formes.includes(l.trim()))) };
    });
  }

  /**
   * Ce qu'un tour qui part emporte en tête. `textes` : les messages de l'humain de ce tour ; un avis qu'ils disent
   * déjà part avec eux, sans être redit. Rend `null` s'il n'y a rien à ajouter.
   */
  prendre(sessionId: string, textes: readonly string[]): Depart | null {
    const notes = this.verifier(sessionId);
    if (!notes.length || this.route.has(sessionId)) return null;
    const file = this.m.enFile(sessionId);
    const pris = this.lignes(sessionId, notes).filter((l) => l.dite(textes) || !l.dite(file));
    if (!pris.length) return null;
    const ajoutes = pris.filter((l) => !l.dite(textes));
    const texte = ajoutes.length ? blocAvis(ajoutes.map((l) => l.ligne)) : "";
    this.route.set(sessionId, { notes: pris.map((l) => l.note), texte, parti: false });
    return { texte };
  }

  /** L'agent les a : ils quittent la base, et le fil dit ce qui est parti avec le message. */
  recu(sessionId: string): void {
    const r = this.route.get(sessionId);
    if (!r || r.parti) return;
    r.parti = true;
    this.m.gardes.retirer(sessionId, r.notes.map((n) => n.cle));
    this.redire(sessionId);
    if (r.texte) this.m.tracer(sessionId, r.texte);
  }

  /** La fin du départ : ce qui n'a pas été reçu reste noté. */
  lacher(sessionId: string): void {
    this.route.delete(sessionId);
  }

  /** L'agent a répondu par sa limite de quota : il n'a rien pris, les avis reviennent avec le message remis en file. */
  rendre(sessionId: string): void {
    const r = this.route.get(sessionId);
    if (!r) return;
    this.route.delete(sessionId);
    if (!r.parti) return;
    for (const n of r.notes) this.m.gardes.poser(sessionId, n);
    this.redire(sessionId);
  }

  /** « Prévenir l'agent » : le message qui dit les avis notés ; `null` si tous sont déjà en chemin. */
  message(sessionId: string): string | null {
    const notes = this.verifier(sessionId);
    if (!notes.length) return null;
    const file = this.m.enFile(sessionId);
    const l = this.lignes(sessionId, notes).filter((x) => !x.dite(file));
    return l.length ? l.map((x) => x.ligne).join("\n") : null;
  }
}
