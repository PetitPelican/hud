// Chercher dans ce qui s'est dit : les messages de l'humain et les réponses des
// agents, sans tenir compte des majuscules ni des accents.

/** Un texte ramené à ce qu'on compare : minuscules, sans accents. */
import { sansMarquesCollage } from "../../../packages/protocol/src/collages.ts";
export const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Où commence, dans le texte d'origine, la première réponse à la recherche (déjà ramenée) ; -1 si elle n'y est pas. */
export function find(text: string, folded: string): number {
  // La plupart des textes ne répondent pas : on le sait d'un coup, sans suivre chaque signe.
  if (!folded || !fold(text).includes(folded)) return -1;
  // Retirer un accent change la longueur du texte : on garde, pour chaque signe comparé, sa place d'origine.
  let flat = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    for (const c of fold(text[i]!)) {
      flat += c;
      at.push(i);
    }
  }
  const k = flat.indexOf(folded);
  return k < 0 ? -1 : at[k]!;
}

/** Le passage autour de ce qu'on a trouvé, sur une ligne. */
export function excerpt(text: string, index: number, length: number, before = 40, after = 80): string {
  const from = Math.max(0, index - before);
  const to = Math.min(text.length, index + length + after);
  const body = text.slice(from, to).replace(/\s+/g, " ").trim();
  return (from > 0 ? "…" : "") + body + (to < text.length ? "…" : "");
}

/**
 * Le début d'un message, ramené à une ligne lisible pour la liste des sessions :
 * sans blocs de code, ni marques de mise en forme, ni adresse des liens.
 * `null` : il ne reste rien à montrer.
 */
export function preview(text: string, max = 160): string | null {
  const flat = sansMarquesCollage(text)
    .replace(/```[\s\S]*?(```|$)/g, " ") // un bloc de code ne se résume pas en une ligne
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // un lien : son texte, pas son adresse
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "") // titres, citations, puces
    .replace(/(\*\*|__|\*|_|~~|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return null;
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

export type Segment = { sessionId: string; seq: number; role: "user" | "assistant"; text: string };
export type Hit = { sessionId: string; seq: number; role: "user" | "assistant"; excerpt: string };

/**
 * Les passages qui répondent à la recherche, dans l'ordre où les textes
 * arrivent (les sessions les plus récentes d'abord) : trois au plus par
 * session, pour qu'une seule conversation bavarde ne prenne pas toute la liste.
 */
export function searchSegments(segments: Iterable<Segment>, query: string, limit = 20, perSession = 3): Hit[] {
  const q = fold(query.trim());
  if (q.length < 2) return [];
  const hits: Hit[] = [];
  const count = new Map<string, number>();
  for (const s of segments) {
    const n = count.get(s.sessionId) ?? 0;
    if (n >= perSession) continue;
    const i = find(s.text, q);
    if (i < 0) continue;
    count.set(s.sessionId, n + 1);
    hits.push({ sessionId: s.sessionId, seq: s.seq, role: s.role, excerpt: excerpt(s.text, i, query.trim().length) });
    if (hits.length >= limit) break;
  }
  return hits;
}

/**
 * Du journal aux textes à fouiller : un message de l'humain est un texte ; les
 * morceaux d'une réponse se recollent, jusqu'à ce qu'autre chose (un outil, la
 * fin du tour) les sépare. C'est la lecture de référence : l'index (index-journal.ts)
 * doit rendre les mêmes passages, ses essais le comparent à elle.
 */
export function* segments(rows: Iterable<{ id: string; seq: number; type: string; payload: string }>): Generator<Segment> {
  let cur: Segment | null = null;
  for (const r of rows) {
    if (r.type === "assistant_text_delta") {
      const text = String((JSON.parse(r.payload) as { text?: unknown }).text ?? "");
      if (cur && cur.sessionId === r.id) cur.text += text;
      else {
        if (cur) yield cur;
        cur = { sessionId: r.id, seq: r.seq, role: "assistant", text };
      }
      continue;
    }
    if (cur) yield cur;
    cur = null;
    if (r.type === "user_message") yield { sessionId: r.id, seq: r.seq, role: "user", text: sansMarquesCollage(String((JSON.parse(r.payload) as { text?: unknown }).text ?? "")) };
  }
  if (cur) yield cur;
}
