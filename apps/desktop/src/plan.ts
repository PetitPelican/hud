// Les décisions de l'application de bureau, sans rien d'Electron : où trouver le
// cockpit, ce qui a le droit de sortir de la fenêtre, où la rouvrir, quoi dire
// dans la zone de notification. Fonctions pures, essayées telles quelles.
import { join } from "node:path";
import type { LogoChoisi } from "../../daemon/src/apparence.ts";
import { worthTelling } from "../../daemon/src/push.ts";
import type { ProviderId, SessionSummary } from "../../../packages/protocol/src/index.ts";

/** Le nom que le service donne de lui-même sur sa route de santé. */
export const SERVICE = "agent-cockpit";
/** L'identité de l'application pour Windows : ses fenêtres se rangent sous le même bouton, avec son icône. */
export const APP_ID = "agent-cockpit.desktop";
/** Le témoin de connexion que le service attend. */
export const COOKIE = "cockpit_token";

// ── les icônes du logo choisi ───────────────────────────────────────────

/**
 * Les icônes de l'application pour le logo choisi : chaque version a sa série (l'inline dans son
 * dossier, mêmes noms). La fenêtre prend le .ico sous Windows, où chaque taille est dessinée à part ;
 * le raccourci, celle du programme pour l'inline (le défaut, son icône d'origine), le .ico pour le contour.
 */
export function iconesBureau(assets: string, logo: LogoChoisi, platform: NodeJS.Platform, programme: string) {
  const d = logo === "inline" ? join(assets, "inline") : assets;
  const png = join(d, "icon.png");
  return {
    fenetre: platform === "win32" ? join(d, "icon.ico") : png,
    notification: png,
    plateau: join(d, "tray.png"), // et tray@1.25x, @1.5x, @2x à côté : le système prend celle de son échelle
    raccourci: logo === "large" ? join(d, "icon.ico") : programme,
  };
}

// ── où est le cockpit ───────────────────────────────────────────────────

/** L'adresse d'un cockpit qui tourne ailleurs, si elle est donnée et propre ; sinon `null` : on lance le nôtre. */
export function remoteUrl(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return null;
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null; // jamais de secret dans une adresse
  return u.origin;
}

/** Les réglages de l'application, tels qu'écrits dans son fichier ; un fichier absent ou abîmé ne règle rien. */
export function readSettings(text: string | null): { url: string | null } {
  if (!text) return { url: null };
  try {
    const o = JSON.parse(text) as { url?: unknown } | null;
    return { url: remoteUrl(o?.url) };
  } catch {
    return { url: null };
  }
}

/** Ce qui répond sur le port voulu : rien, un cockpit (le nôtre ou non), ou autre chose. */
export type Probe = "free" | "busy" | { cockpit: true; ours: boolean };

/**
 * Que faire du port voulu : s'y brancher si notre cockpit y tourne déjà (lancé à
 * la main, ou par une autre fenêtre), y lancer le service s'il est libre, et
 * sinon le lancer ailleurs — jamais deux services sur le même port.
 */
export function decide(probe: Probe): "attach" | "spawn" | "elsewhere" {
  if (probe === "free") return "spawn";
  if (probe !== "busy" && probe.ours) return "attach";
  return "elsewhere";
}

// ── ce qui sort de la fenêtre ───────────────────────────────────────────

const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/** Une adresse reste-t-elle dans la fenêtre ? Seulement celles du cockpit lui-même. */
export const inside = (url: string, origin: string): boolean => originOf(url) === origin && origin !== "null";

/** Une adresse peut-elle s'ouvrir dans le navigateur de la machine ? Le web et le courrier, rien d'autre. */
export function outside(url: string): boolean {
  try {
    const p = new URL(url).protocol;
    return p === "http:" || p === "https:" || p === "mailto:";
  } catch {
    return false;
  }
}

/** Une navigation suit-elle un geste de l'humain (clic, touche) ? Une seconde, pas plus. */
export const gesteRecent = (geste: number, maintenant: number): boolean => geste > 0 && maintenant - geste >= 0 && maintenant - geste <= 1000;

const GRANTED = new Set(["notifications", "clipboard-read", "clipboard-sanitized-write", "fullscreen"]);

/** Une permission du navigateur : accordée au cockpit seul, et seulement celles dont il se sert. */
export const allowed = (permission: string, requester: string | undefined, origin: string): boolean => GRANTED.has(permission) && typeof requester === "string" && inside(requester, origin);

// ── où rouvrir la fenêtre ───────────────────────────────────────────────

export type Bounds = { x: number; y: number; width: number; height: number };
export type Placement = { width: number; height: number; x?: number; y?: number; maximized: boolean };

const MIN = { width: 380, height: 520 };
const whole = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * La place de la fenêtre au démarrage : celle d'avant si elle tient encore sur
 * un écran (un écran débranché ne doit pas la laisser hors de vue), sinon une
 * taille ordinaire, centrée par le système.
 */
export function fitBounds(saved: unknown, areas: Bounds[], fallback = { width: 1280, height: 860 }): Placement {
  const s = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  const first = areas[0];
  const cap = (v: number, min: number, max: number | undefined) => Math.round(Math.max(min, Math.min(v, max ?? v)));
  const width = cap(whole(s.width) ? s.width : fallback.width, MIN.width, first?.width);
  const height = cap(whole(s.height) ? s.height : fallback.height, MIN.height, first?.height);
  const maximized = s.maximized === true;
  if (!whole(s.x) || !whole(s.y)) return { width, height, maximized };
  const x = Math.round(s.x);
  const y = Math.round(s.y);
  // Il faut que la barre de titre soit attrapable : son haut dans un écran, et cent points de large visibles.
  const reachable = areas.some((a) => y >= a.y && y < a.y + a.height - 40 && x + width > a.x + 100 && x < a.x + a.width - 100);
  return reachable ? { width, height, x, y, maximized } : { width, height, maximized };
}

// ── la barre de titre fondue dans la fenêtre ────────────────────────────

/** La hauteur de la rangée du haut de l'écran : les boutons de la fenêtre s'y alignent. */
export const BAR_HEIGHT = 52;
const PAPER = "#FAF9F5";
const COAL = "#191918";

/** Une couleur écrite en « #rvb » ou « #rrvvbb » est-elle sombre ? `null` : on ne sait pas la lire. */
export function isDark(color: string): boolean | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/**
 * Les boutons de la fenêtre (réduire, agrandir, fermer) posés sur l'écran : leur
 * fond est celui que l'écran annonce, leurs signes se lisent dessus. Tant que
 * l'écran n'a rien annoncé de lisible, on suit le thème du système.
 */
export function overlay(announced: string | null | undefined, systemDark: boolean): { color: string; symbolColor: string; height: number } {
  const dark = announced ? isDark(announced) : null;
  if (announced && dark !== null) return { color: announced.trim(), symbolColor: dark ? PAPER : COAL, height: BAR_HEIGHT };
  return { color: systemDark ? COAL : PAPER, symbolColor: systemDark ? PAPER : COAL, height: BAR_HEIGHT };
}

// ── la zone de notification ─────────────────────────────────────────────

type Seen = Pick<SessionSummary, "id" | "title" | "provider" | "status" | "updatedAt" | "archived">;

const isWaiting = (s: Pick<Seen, "status" | "archived">): boolean => !s.archived && (s.status === "waiting_permission" || s.status === "waiting_question");

/** Les sessions qui attendent l'humain, la plus récente d'abord : celles que le menu de l'icône propose d'ouvrir. */
export function waitingSessions<T extends Seen>(sessions: Iterable<T>, max = 5): T[] {
  return [...sessions]
    .filter(isWaiting)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, max);
}

/** Ce que dit l'icône au survol : qui attend, qui travaille. */
export function trayText(sessions: Iterable<Pick<Seen, "status" | "archived">>): string {
  let waiting = 0;
  let running = 0;
  for (const s of sessions) {
    if (isWaiting(s)) waiting++;
    else if (!s.archived && s.status === "running") running++;
  }
  const parts: string[] = [];
  if (waiting) parts.push(waiting === 1 ? "1 session t'attend" : `${waiting} sessions t'attendent`);
  if (running) parts.push(running === 1 ? "1 agent au travail" : `${running} agents au travail`);
  return parts.length ? `HUD — ${parts.join(", ")}` : "HUD";
}

const NAMES: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" };

/**
 * La notification du système que mérite un changement d'état — la même règle
 * que pour le téléphone. Rien quand l'humain a déjà la fenêtre sous les yeux.
 * `poste` : le nom de la machine, quand ce n'est pas celle-ci.
 */
export function toast(before: string | undefined, s: Pick<Seen, "title" | "provider" | "status">, watching: boolean, poste?: string): { title: string; body: string } | null {
  if (watching) return null;
  const what = worthTelling(before, s.status);
  return what ? { title: poste ? `${s.title} · ${poste}` : s.title, body: `${NAMES[s.provider]} ${what}` } : null;
}

/** Faut-il faire clignoter la fenêtre dans la barre des tâches ? Quand un agent attend, pas quand il a fini. */
export const urgent = (status: string): boolean => status === "waiting_permission" || status === "waiting_question";
