// Le nom d'hôte sous lequel on parle au service. Sans ce contrôle, une page d'un site dont le nom se résout
// soudain en 127.0.0.1 (rebinding DNS) parle au service comme si elle était chez elle (audits d'Archi et du
// CTO, 22/12). Passent : une adresse IP écrite telle quelle (un nom est nécessaire au rebinding), `localhost`,
// un nom du tunnel privé (`*.ts.net`), et les noms déclarés : le tunnel sortant, COCKPIT_ALLOWED_HOSTS.
import { isIP } from "node:net";

/** Le nom seul, en minuscules, sans port ni point final ; `null` si l'en-tête est illisible. */
export function hostName(header: string | undefined): string | null {
  if (!header) return null;
  const h = header.trim().toLowerCase();
  if (h.startsWith("[")) {
    const end = h.indexOf("]");
    return end > 1 ? h.slice(1, end) : null;
  }
  const colon = h.indexOf(":");
  if (colon !== h.lastIndexOf(":")) return isIP(h) === 6 ? h : null; // IPv6 sans crochets
  const name = (colon < 0 ? h : h.slice(0, colon)).replace(/\.$/, "");
  return name || null;
}

export function hostAllowed(header: string | undefined, declared: ReadonlySet<string>): boolean {
  const name = hostName(header);
  if (!name) return false;
  if (isIP(name)) return true;
  if (name === "localhost" || name.endsWith(".ts.net")) return true;
  return declared.has(name);
}

/** Les noms déclarés : liste séparée par des virgules, en minuscules, sans port. */
export function declaredHosts(...lists: (string | string[] | null | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const l of lists) {
    for (const raw of Array.isArray(l) ? l : (l ?? "").split(",")) {
      const n = hostName(raw);
      if (n) out.add(n);
    }
  }
  return out;
}
