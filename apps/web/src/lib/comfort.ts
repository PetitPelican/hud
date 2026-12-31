// Le confort de l'écran : passer d'une session à l'autre au clavier, exporter
// une conversation, se souvenir du mode choisi dans un dossier. Fonctions pures.
import { sansMarquesCollage } from "../../../../packages/protocol/src/collages.ts";
import type { Group } from "./groups.ts";
import { noticeLabel, toolLabel, type Item, type Timeline } from "./timeline.ts";
import type { ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";

/**
 * La session d'avant ou d'après dans la barre latérale, telle qu'elle est
 * rangée — groupes repliés compris : on ne saute pas une session parce que son
 * groupe est fermé. Au bout de la liste on repart de l'autre bout.
 */
export function neighbor(groups: Group[], activeId: string | null, delta: 1 | -1): string | null {
  const ids = groups.flatMap((g) => g.rows.map((r) => r.s.id));
  if (!ids.length) return null;
  const i = activeId ? ids.indexOf(activeId) : -1;
  if (i < 0) return delta > 0 ? ids[0]! : ids[ids.length - 1]!;
  return ids[(i + delta + ids.length) % ids.length]!;
}

/** La clé sous laquelle on retient le mode : un fournisseur, dans un dossier. */
/** Le moment d'une page, à la façon d'une liste de fichiers : l'heure aujourd'hui, « hier », la date avant. */
export function when(t: number, now = Date.now()): string {
  const d = new Date(t);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "hier";
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
}

export const modeKey =(provider: ProviderId, cwd: string): string => `${provider}|${cwd.replace(/[\\/]+$/, "").toLowerCase()}`;

/** Retient le mode choisi pour ce dossier ; on ne garde que les dossiers les plus récents. */
export function rememberMode(known: Record<string, string>, key: string, mode: string, max = 100): Record<string, string> {
  const { [key]: _old, ...rest } = known;
  const next = { ...rest, [key]: mode }; // remis en dernier : c'est le plus récent
  const keys = Object.keys(next);
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) delete next[k];
  return next;
}

/** Un nom de fichier tiré d'un titre : lisible, sans rien qu'un système de fichiers refuse. */
export function fileName(title: string, ext = "md"): string {
  const base = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "")
    .toLowerCase();
  return `${base || "conversation"}.${ext}`;
}

const NAMES: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" };
const ENDS: Record<string, string> = { cancelled: "interrompu", cancelled_unsent: "interrompu avant le départ", service_stopped: "coupé par un arrêt de HUD", max_tokens: "limite de longueur atteinte", refusal: "refus du modèle", max_turn_requests: "limite d'étapes atteinte" };

/** Un texte cité tel quel dans le fichier : chaque ligne précédée du signe de citation. */
const quote = (text: string): string => text.split(/\r?\n/).map((l) => ("> " + l).trimEnd()).join("\n");

function block(it: Item, agent: string): string | null {
  switch (it.kind) {
    case "user": {
      const n = it.attachments?.length ?? 0;
      const images = n ? `*(${n} image${n > 1 ? "s" : ""} jointe${n > 1 ? "s" : ""})*` : "";
      const head = it.from ? `## ${it.from.kind === "report" ? "Rapport de" : "Message de"} ${it.from.title}` : it.lost ? "## Toi (jamais parti)" : "## Toi";
      return [head, sansMarquesCollage(it.text), images].filter(Boolean).join("\n\n");
    }
    case "assistant":
      return it.text.trim() ? `## ${agent}\n\n${it.text.trim()}` : null;
    case "subagent":
      return `- Sous-agent lancé : ${it.title}`;
    case "plan":
      return `## Plan ${it.plan.state === "approved" ? "approuvé" : "renvoyé"} : ${it.plan.title}\n\n${it.plan.content.trim()}`;
    case "tools":
      // Les gestes de l'agent, en une liste courte : ce qu'il a fait, pas ce que ça a rendu.
      return it.tools.map((t) => `- ${toolLabel(t.kind, t.title, t.paths)}${t.status === "failed" ? " (échec)" : ""}`).join("\n");
    case "question": {
      const r = it.resolved;
      return it.questions
        .map((q, i) => {
          const a = r?.answers?.[i];
          const said = a ? [...a.selected, ...(a.other ? [a.other] : []), ...(a.attachments ?? []).map((p) => `(image jointe${p.name ? ` : ${p.name}` : ""})`)].join(" · ") : !r ? "sans réponse" : r.outcome === "cancelled" ? "annulée" : "écartée";
          return `- **${q.question}** ${said}`;
        })
        .join("\n");
    }
    case "error":
      return quote("Erreur : " + it.message);
    case "avis":
      // Ce que HUD a joint au message au-dessus, tel que l'agent l'a lu.
      return it.text.split("\n").filter((l) => l.startsWith("Validé : ")).map((l) => `- ${l}`).join("\n");
    case "harnais":
      return `*(${{ en_cours: "Mise en place du harnais", pose: "Harnais posé", en_place: "Harnais en place", echec: "Le harnais n'a pas pu être mis en place" }[it.etat]})*`;
    case "vidage":
      return "---\n\n*Conversation vidée : l'agent ne garde rien de ce qui précède.*";
    case "refused":
      return quote(`Refusé par HUD : ${it.message} (${it.title})`);
    case "turn_end":
      return ENDS[it.stopReason] ? `*(${ENDS[it.stopReason]})*` : null;
    case "thinking":
      return null; // la réflexion de l'agent n'est pas la conversation
    case "notice":
      return `*(${noticeLabel(it.tag, it.text)})*`; // l'avis se nomme, son texte brut ne s'exporte pas
    case "artifact":
      return `*(${agent} a montré « ${it.title ?? it.path.split("/").pop()} » : ${it.path})*`;
  }
}

/** La conversation en un fichier lisible : qui a dit quoi, et ce que l'agent a fait entre deux. */
export function toMarkdown(session: Pick<SessionSummary, "title" | "provider" | "cwd" | "createdAt" | "worktree">, tl: Pick<Timeline, "items">, when: (ms: number) => string = (ms) => new Date(ms).toISOString().slice(0, 10)): string {
  const agent = NAMES[session.provider];
  const head = [`# ${session.title}`, "", `${agent} · ${session.worktree?.origin ?? session.cwd} · ${when(session.createdAt)}`];
  const body = tl.items.map((it) => block(it, agent)).filter((b): b is string => Boolean(b));
  return [...head, "", body.join("\n\n")].join("\n").trimEnd() + "\n";
}

type Meta = { getAttribute(name: string): string | null; setAttribute(name: string, value: string): void; removeAttribute(name: string): void; remove(): void };

/**
 * Dit au système la couleur de fond réellement affichée — la barre d'état du
 * téléphone et les boutons de fenêtre de l'application la suivent. La page
 * arrive avec deux annonces (clair, sombre, selon le système) ; un thème forcé
 * à la main ne les changeait pas : on n'en garde qu'une, sans condition.
 */
export function announceBackground(doc: { querySelectorAll(selector: string): Iterable<Meta> }, color: string): void {
  const c = color.trim();
  if (!c) return;
  [...doc.querySelectorAll('meta[name="theme-color"]')].forEach((m, i) => {
    if (i > 0) return m.remove();
    m.removeAttribute("media");
    if (m.getAttribute("content") !== c) m.setAttribute("content", c);
  });
}

export type PermissionShortcutInput = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  inEditable: boolean;
  editableHasText: boolean;
  modalOpen: boolean;
};

const PERM_KEYS: Record<string, string> = { allow_once: "Y", allow_always: "A", reject_once: "N", reject_always: "N" };

/**
 * Résout un raccourci clavier sur la demande d'autorisation active :
 * - Ctrl+Entrée (ou Cmd+Entrée) : autorise la commande / action en attente, y compris depuis une saisie vide.
 *   Dès qu'un texte y est écrit, le raccourci sert à l'envoyer (`envoiClavier`), jamais à autoriser.
 * - Y / A / N : hors champ de saisie, choisit l'option correspondante.
 */
export function resolvePermissionShortcut(
  options: readonly { optionId: string; kind: string }[],
  ev: PermissionShortcutInput,
): string | null {
  if (ev.modalOpen || ev.altKey) return null;
  if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key === "Enter") {
    if (ev.inEditable && ev.editableHasText) return null;
    const allow = options.find((x) => x.kind === "allow_once") ?? options.find((x) => x.kind === "allow_always");
    return allow?.optionId ?? null;
  }
  if (ev.ctrlKey || ev.metaKey || ev.inEditable) return null;
  const k = ev.key.toUpperCase();
  return options.find((x) => PERM_KEYS[x.kind] === k)?.optionId ?? null;
}

export type Touche = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };

/**
 * Ce que la touche fait du message écrit : « suite » l'envoie (à la file si l'agent travaille), « maintenant » l'envoie
 * tout de suite, comme l'éclair de la file (l'humain, 28/12). Si le réglage donne Ctrl+Entrée à l'envoi ordinaire,
 * l'envoi immédiat prend Ctrl+Maj+Entrée.
 */
export function envoiClavier(ev: Touche, etat: { ctrlEnterSend: boolean; ready: boolean; attendAccord: boolean }): "suite" | "maintenant" | null {
  if (ev.key !== "Enter" || ev.altKey) return null;
  const ctrl = ev.ctrlKey || ev.metaKey;
  if (ctrl && ev.shiftKey === etat.ctrlEnterSend) return etat.ready ? "maintenant" : null;
  if (ev.shiftKey || ctrl !== etat.ctrlEnterSend) return null;
  // Rien d'écrit et une autorisation attend : Ctrl+Entrée est pour elle.
  return ctrl && !etat.ready && etat.attendAccord ? null : "suite";
}
