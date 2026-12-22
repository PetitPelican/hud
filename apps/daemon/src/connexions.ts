// Les connexions des navigateurs : le témoin d'un appareil porte un identifiant tiré pour lui, jamais le jeton maître
// (audit du CTO, 22/12 : le témoin valait le jeton maître pendant un an). Le service n'en garde que l'empreinte et
// l'échéance, dans le dossier de données : une connexion survit au redémarrage, expire seule, et la déconnexion
// l'efface vraiment.
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Trente jours ; une connexion utilisée dans sa seconde moitié repart pour trente jours. */
export const DUREE_CONNEXION_MS = 30 * 24 * 3600 * 1000;
/** Au-delà, les plus vieilles tombent : un essai en série ne fait pas grossir le fichier. */
const MAX_CONNEXIONS = 64;

const empreinte = (id: string) => createHash("sha256").update(id).digest("hex");

export type Verdict = { ok: false } | { ok: true; prolongee: boolean };

export class Connexions {
  private echeances = new Map<string, number>();
  private file: string;
  private now: () => number;
  private duree: number;

  constructor(file: string, now: () => number = Date.now, duree: number = DUREE_CONNEXION_MS) {
    this.file = file;
    this.now = now;
    this.duree = duree;
    if (!existsSync(file)) return;
    try {
      const lu = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      for (const [k, v] of Object.entries(lu)) if (/^[0-9a-f]{64}$/.test(k) && typeof v === "number") this.echeances.set(k, v);
    } catch {
      /* fichier abîmé : toutes les connexions sont à refaire, rien de plus */
    }
    this.purger();
  }

  /** Une connexion neuve : l'identifiant à poser dans le témoin, et sa durée en secondes. */
  ouvrir(): { id: string; maxAge: number } {
    const id = randomBytes(32).toString("base64url");
    this.echeances.set(empreinte(id), this.now() + this.duree);
    this.purger();
    while (this.echeances.size > MAX_CONNEXIONS) {
      let vieille: string | null = null;
      let min = Infinity;
      for (const [k, t] of this.echeances) if (t < min) [vieille, min] = [k, t];
      this.echeances.delete(vieille!);
    }
    this.ecrire();
    return { id, maxAge: this.maxAge };
  }

  /** L'identifiant vaut-il une connexion en cours ? Prolongée quand elle a passé la moitié de sa vie. */
  verifier(id: string): Verdict {
    if (!id || id.length > 200) return { ok: false };
    const k = empreinte(id);
    const t = this.echeances.get(k);
    const maintenant = this.now();
    if (t === undefined) return { ok: false };
    if (t <= maintenant) {
      this.echeances.delete(k);
      this.ecrire();
      return { ok: false };
    }
    if (t - maintenant < this.duree / 2) {
      this.echeances.set(k, maintenant + this.duree);
      this.ecrire();
      return { ok: true, prolongee: true };
    }
    return { ok: true, prolongee: false };
  }

  /** Les secondes qui restent à une connexion en cours, `null` si elle ne tient pas. */
  reste(id: string): number | null {
    const t = this.echeances.get(empreinte(id));
    const r = t === undefined ? 0 : t - this.now();
    return r > 0 ? Math.floor(r / 1000) : null;
  }

  fermer(id: string): void {
    if (this.echeances.delete(empreinte(id))) this.ecrire();
  }

  /** La durée d'une connexion, en secondes, pour le témoin. */
  get maxAge(): number {
    return Math.floor(this.duree / 1000);
  }

  get taille(): number {
    return this.echeances.size;
  }

  private purger(): void {
    const maintenant = this.now();
    for (const [k, t] of this.echeances) if (t <= maintenant) this.echeances.delete(k);
  }

  private ecrire(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.echeances)), { mode: 0o600 });
      try {
        chmodSync(tmp, 0o600);
      } catch {
        /* Windows : les droits du dossier de l'utilisateur suffisent */
      }
      renameSync(tmp, this.file);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  }
}
