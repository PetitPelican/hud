// Gestion des postes HUD distants (ex. Poste distant sur le réseau local ou Tailscale).
// Les jetons distants restent strictement sur disque (0600) et ne sont jamais renvoyés au navigateur :
// le service local agit en proxy authentifié (HTTP + WebSocket) vers le poste choisi.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type RemoteHostSecret = {
  id: string;
  name: string;
  url: string;
  token: string;
  /** Optionnel : Service Token Cloudflare Access (Zero Trust), stocké uniquement côté disque (0600). */
  cfClientId?: string;
  cfClientSecret?: string;
  createdAt: number;
};

export type RemoteHostPublic = {
  id: string;
  name: string;
  url: string;
  hasCfAccess?: boolean;
  createdAt: number;
};

/** Normalise et valide une URL de poste HUD distant (`http://` ou `https://`, sans slash final). */
export function normalizeHostUrl(raw: string): string {
  const s = raw.trim().replace(/\/+$/, "");
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new Error("adresse invalide (exemple : http://192.168.1.20:4400 ou https://mac-mini.tailnet.ts.net:4400)");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("l'adresse doit commencer par http:// ou https://");
  }
  return u.origin;
}

export class HostStore {
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = join(dataDir, "hosts.json");
  }

  private readAll(): RemoteHostSecret[] {
    if (!existsSync(this.file)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8"));
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (x): x is RemoteHostSecret =>
          Boolean(x) &&
          typeof x.id === "string" &&
          typeof x.name === "string" &&
          typeof x.url === "string" &&
          typeof x.token === "string",
      );
    } catch {
      return [];
    }
  }

  private writeAll(list: RemoteHostSecret[]): void {
    mkdirSync(join(this.file, ".."), { recursive: true });
    writeFileSync(this.file, JSON.stringify(list, null, 2) + "\n", { mode: 0o600 });
    try {
      chmodSync(this.file, 0o600);
    } catch {
      /* Windows : ACL utilisateur */
    }
  }

  list(): RemoteHostPublic[] {
    return this.readAll().map(({ id, name, url, cfClientId, cfClientSecret, createdAt }) => ({
      id,
      name,
      url,
      ...(cfClientId && cfClientSecret ? { hasCfAccess: true } : {}),
      createdAt,
    }));
  }

  get(id: string): RemoteHostSecret | null {
    return this.readAll().find((h) => h.id === id) ?? null;
  }

  add(input: { name: string; url: string; token: string; cfClientId?: string; cfClientSecret?: string }): RemoteHostPublic {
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
    const list = this.readAll();
    const item: RemoteHostSecret = {
      id: randomBytes(6).toString("hex"),
      name,
      url,
      token,
      ...(cfClientId && cfClientSecret ? { cfClientId, cfClientSecret } : {}),
      createdAt: Date.now(),
    };
    list.push(item);
    this.writeAll(list);
    return {
      id: item.id,
      name: item.name,
      url: item.url,
      ...(cfClientId && cfClientSecret ? { hasCfAccess: true } : {}),
      createdAt: item.createdAt,
    };
  }

  remove(id: string): boolean {
    const list = this.readAll();
    const next = list.filter((h) => h.id !== id);
    if (next.length === list.length) return false;
    this.writeAll(next);
    return true;
  }
}

/** En-têtes d'authentification vers un poste distant (jeton HUD + Service Token Cloudflare Access si configuré). */
export function hostAuthHeaders(host: RemoteHostSecret): Record<string, string> {
  return {
    authorization: `Bearer ${host.token}`,
    ...(host.cfClientId && host.cfClientSecret
      ? { "CF-Access-Client-Id": host.cfClientId, "CF-Access-Client-Secret": host.cfClientSecret }
      : {}),
  };
}

/** Convertit une URL HTTP(S) de poste distant en URL WebSocket (le jeton passe en en-tête Authorization). */
export function hostWsUrl(host: RemoteHostSecret): string {
  const base = host.url.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
  return `${base}/ws`;
}
