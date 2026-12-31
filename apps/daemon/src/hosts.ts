// Gestion des postes HUD distants (ex. Poste distant sur le réseau local ou Tailscale).
// Les jetons distants restent strictement sur disque (0600) et ne sont jamais renvoyés au navigateur :
// le service local agit en proxy authentifié (HTTP + WebSocket) vers le poste choisi.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ecrirePrive } from "./atomique.ts";

export type RemoteHostSecret = {
  id: string;
  name: string;
  url: string;
  token: string;
  /** Optionnel : Service Token Cloudflare Access (Zero Trust), stocké uniquement côté disque (0600). */
  cfClientId?: string;
  cfClientSecret?: string;
  /** Ce poste se joint par le réseau privé (`reseau-prive.ts`). */
  reseauPrive?: boolean;
  createdAt: number;
};

/** Ce qui ouvre un poste distant, et rien d'autre de lui. */
export type AccesPoste = Partial<Pick<RemoteHostSecret, "token" | "cfClientId" | "cfClientSecret">>;

export type RemoteHostPublic = {
  id: string;
  name: string;
  url: string;
  hasCfAccess?: boolean;
  reseauPrive?: boolean;
  createdAt: number;
};

/** Normalise et valide une URL de poste HUD distant (`http://` ou `https://`, sans slash final). */
export function normalizeHostUrl(raw: string): string {
  const s = raw.trim().replace(/\/+$/, "");
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new Error("adresse invalide (exemple : http://192.168.1.20:4400 ou https://poste-essai.tailnet.ts.net)");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("l'adresse doit commencer par http:// ou https://");
  }
  return u.origin;
}

export class HostStore {
  private readonly file: string;

  private readonly fichierIci: string;

  constructor(dataDir: string) {
    this.file = join(dataDir, "hosts.json");
    this.fichierIci = join(dataDir, "poste-ici.json");
  }

  /** Le nom que l'humain donne à ce poste-ci ; `null` : « Local ». */
  nomIci(): string | null {
    try {
      const nom = (JSON.parse(readFileSync(this.fichierIci, "utf8")) as { name?: unknown }).name;
      return typeof nom === "string" && nom ? nom : null;
    } catch {
      return null; // jamais nommé, ou illisible : le nom par défaut
    }
  }

  nommerIci(nom: string): void {
    ecrirePrive(this.fichierIci, JSON.stringify({ name: nom.replace(/\s+/g, " ").trim().slice(0, 60) }) + "\n");
  }

  /** Les postes enregistrés. Un fichier qui ne se lit pas est une erreur : le prendre pour vide l'effacerait à l'ajout suivant. */
  private lire(): RemoteHostSecret[] {
    if (!existsSync(this.file)) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      throw new Error("la liste des postes distants ne se lit pas : rien n'a été changé");
    }
    if (!Array.isArray(parsed)) throw new Error("la liste des postes distants n'a pas la forme attendue : rien n'a été changé");
    return parsed.filter(
      (x): x is RemoteHostSecret =>
        Boolean(x) &&
        typeof x.id === "string" &&
        typeof x.name === "string" &&
        typeof x.url === "string" &&
        typeof x.token === "string",
    );
  }

  private readAll(): RemoteHostSecret[] {
    try {
      return this.lire();
    } catch {
      return []; // rien à montrer ; seules les écritures le disent
    }
  }

  private writeAll(list: RemoteHostSecret[]): void {
    ecrirePrive(this.file, JSON.stringify(list, null, 2) + "\n");
  }

  list(): RemoteHostPublic[] {
    return this.readAll().map(({ id, name, url, cfClientId, cfClientSecret, reseauPrive, createdAt }) => ({
      id,
      name,
      url,
      ...(cfClientId && cfClientSecret ? { hasCfAccess: true } : {}),
      ...(reseauPrive ? { reseauPrive: true } : {}),
      createdAt,
    }));
  }

  get(id: string): RemoteHostSecret | null {
    return this.readAll().find((h) => h.id === id) ?? null;
  }

  add(input: { name: string; url: string; token: string; cfClientId?: string; cfClientSecret?: string; reseauPrive?: boolean }): RemoteHostPublic {
    const name = input.name.trim().slice(0, 60);
    if (!name) throw new Error("donne un nom au poste distant (ex. Poste distant)");
    const url = normalizeHostUrl(input.url);
    const token = input.token.trim();
    if (token.length < 8) throw new Error("le jeton HUD distant est requis");
    const cfClientId = input.cfClientId?.trim() || undefined;
    const cfClientSecret = input.cfClientSecret?.trim() || undefined;
    if ((cfClientId && !cfClientSecret) || (!cfClientId && cfClientSecret)) {
      throw new Error("renseigne à la fois l'ID et le Secret Cloudflare Access (ou laisse les deux vides)");
    }
    const list = this.lire();
    const item: RemoteHostSecret = {
      id: randomBytes(6).toString("hex"),
      name,
      url,
      token,
      ...(cfClientId && cfClientSecret ? { cfClientId, cfClientSecret } : {}),
      ...(input.reseauPrive ? { reseauPrive: true } : {}),
      createdAt: Date.now(),
    };
    list.push(item);
    this.writeAll(list);
    return {
      id: item.id,
      name: item.name,
      url: item.url,
      ...(cfClientId && cfClientSecret ? { hasCfAccess: true } : {}),
      ...(item.reseauPrive ? { reseauPrive: true } : {}),
      createdAt: item.createdAt,
    };
  }

  /** Change le nom, le jeton, l'accès protégé ou le passage d'un poste, son adresse jamais : le jeton gardé partirait vers une autre machine. */
  changer(id: string, { reseauPrive, ...acces }: AccesPoste & { name?: string; reseauPrive?: boolean }): boolean {
    const list = this.lire();
    const h = list.find((x) => x.id === id);
    if (!h) return false;
    Object.assign(h, acces);
    if (reseauPrive === true) h.reseauPrive = true;
    else if (reseauPrive === false) delete h.reseauPrive;
    this.writeAll(list);
    return true;
  }

  /** La même machine à son adresse publiée : seul le port change, jamais l'hôte, à qui le jeton gardé est destiné. */
  corrigerAdresse(id: string, url: string): boolean {
    const list = this.lire();
    const h = list.find((x) => x.id === id);
    if (!h || new URL(url).protocol !== "https:" || new URL(url).hostname !== new URL(h.url).hostname) return false;
    h.url = normalizeHostUrl(url);
    this.writeAll(list);
    return true;
  }

  remove(id: string): boolean {
    const list = this.lire();
    const next = list.filter((h) => h.id !== id);
    if (next.length === list.length) return false;
    this.writeAll(next);
    return true;
  }
}

/** Le passage de Cloudflare Access, s'il en faut un pour atteindre ce poste. */
export function cfHeaders(host: RemoteHostSecret): Record<string, string> {
  return host.cfClientId && host.cfClientSecret ? { "CF-Access-Client-Id": host.cfClientId, "CF-Access-Client-Secret": host.cfClientSecret } : {};
}

/** Convertit une URL HTTP(S) de poste distant en URL WebSocket (le jeton passe en en-tête Authorization). */
export function hostWsUrl(host: RemoteHostSecret): string {
  const base = host.url.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
  return `${base}/ws`;
}
