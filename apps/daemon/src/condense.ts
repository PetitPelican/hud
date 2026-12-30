import { compteDiff } from "../../../packages/protocol/src/diff.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

type Coupe = { input?: number; output?: number; diff?: number };
type Maj = { toolCallId: string; status?: string; title?: string; input?: unknown; paths?: string[]; output?: string; diff?: { path: string; oldText: string | null; newText: string }; coupe?: Coupe };
const fini = (s: unknown) => s === "completed" || s === "failed";

/** Au-delà, le détail d'un outil ne part pas avec l'historique : l'écran le demande quand on déplie la ligne. */
export const DETAIL_MAX = 500;

/** Ce qui fait le titre d'une ligne de geste : il reste, borné, même quand le reste part au journal. */
const TITRE = ["subagent_type", "description", "to", "title", "path", "file_path", "pattern", "query", "url", "command", "CommandLine", "message"];
const TITRE_MAX = 300;
export function entreeLegere(input: unknown): Record<string, string> | undefined {
  if (!input || typeof input !== "object") return undefined;
  const i = input as Record<string, unknown>;
  const out = Object.fromEntries(TITRE.flatMap((k) => (typeof i[k] === "string" ? [[k, (i[k] as string).slice(0, TITRE_MAX)]] : [])));
  return Object.keys(out).length ? out : undefined;
}

/** Ce qui reste d'un détail trop gros : de quoi le titrer, et le numéro de l'événement où il se lit en entier. */
function allege(e: NormalizedEvent): NormalizedEvent {
  const p = e.payload as any;
  const coupe: Coupe = {};
  const n = { ...p };
  if (p.input !== undefined && (JSON.stringify(p.input)?.length ?? 0) > DETAIL_MAX) {
    coupe.input = e.seq;
    // Le compte des sous-agents au travail se lit là aussi.
    const leger = entreeLegere(p.input);
    if (leger) n.input = leger;
    else delete n.input;
  }
  if (typeof p.output === "string" && p.output.length > DETAIL_MAX) {
    coupe.output = e.seq;
    delete n.output;
  }
  if (p.diff && (p.diff.oldText?.length ?? 0) + (p.diff.newText?.length ?? 0) > DETAIL_MAX) {
    coupe.diff = e.seq;
    n.diff = { path: p.diff.path, oldText: null, newText: "", compte: compteDiff(p.diff) };
  }
  return Object.keys(coupe).length ? ({ ...e, payload: { ...n, coupe } } as NormalizedEvent) : e;
}

/**
 * L'historique d'un fil, réduit à ce qui compte pour le montrer : un outil envoie six ou sept états successifs,
 * une réponse arrive par bouts de quelques mots, la jauge se redit à chaque pas. Rejouer le condensé donne le
 * MÊME fil que rejouer le tout (essayé sur de vrais journaux), aux gros détails près, qui se lisent à la demande ;
 * rien n'est retiré du journal lui-même.
 *
 * Chaque événement fusionné garde le numéro du DERNIER qu'il remplace : un écran coupé au milieu du rejeu
 * reprend à son dernier numéro sans rien revoir ni rien manquer.
 */
export function condense(events: NormalizedEvent[]): NormalizedEvent[] {
  const out: (NormalizedEvent | null)[] = [];
  /** Où est la dernière mise à jour encore ouverte de chaque outil. */
  const majs = new Map<string, number>();
  let jauge = -1;
  /** Où est le dernier état de chaque geste de sous-agent : chacun se redit en entier, le dernier suffit. */
  const gestes = new Map<string, number>();
  /** La parole (ou la réflexion) qui s'écrit : sa place, et ses bouts. */
  let texte: { at: number; type: string; bouts: string[] } | null = null;
  const clos = () => {
    if (texte && texte.bouts.length > 1) out[texte.at] = { ...out[texte.at]!, payload: { ...(out[texte.at]!.payload as object), text: texte.bouts.join("") } } as NormalizedEvent;
    texte = null;
  };
  for (const brut of events) {
    const e = brut.type === "tool_use_start" || brut.type === "tool_use_update" || brut.type === "subagent_step" ? allege(brut) : brut;
    const p = e.payload as any;
    switch (e.type) {
      case "assistant_text_delta":
      case "thinking_delta": {
        if (texte && texte.type === e.type) {
          // Le début garde son heure (la durée d'une réflexion en dépend), la fin donne son numéro et sa place.
          const debut = out[texte.at]!;
          out[texte.at] = null;
          texte.bouts.push(String(p.text ?? ""));
          texte.at = out.length;
          out.push({ ...debut, seq: e.seq });
        } else {
          clos();
          texte = { at: out.length, type: e.type, bouts: [String(p.text ?? "")] };
          out.push(e);
        }
        continue;
      }
      case "context_usage":
        // Elle ne coupe pas la parole : le fil ne la montre pas.
        if (jauge >= 0) out[jauge] = null;
        jauge = out.length;
        out.push(e);
        continue;
      case "subagent_step": {
        const id = `${p.id}\0${p.toolCallId}`;
        const at = gestes.get(id);
        // Chaque état se redit en entier, le dernier suffit ; l'heure du premier reste, la durée en dépend.
        let debut: number | undefined;
        if (at !== undefined) {
          const avant = out[at]!;
          const a = avant.payload as { status?: string; debut?: number };
          debut = a.debut ?? (fini(a.status) ? undefined : avant.timestamp);
          out[at] = null;
        }
        gestes.set(id, out.length);
        out.push(debut === undefined ? e : ({ ...e, payload: { ...p, debut } } as NormalizedEvent));
        continue;
      }
      case "tool_use_update": {
        const id = String(p.toolCallId);
        const at = majs.get(id);
        if (at !== undefined) {
          const precedent = out[at]!;
          const avant = precedent.payload as Maj;
          out[at] = null;
          // Mêmes règles que l'écran : un titre ou un état vide ne remplace rien, une sortie vide si.
          const uni: Maj = { ...avant, ...(p.status ? { status: p.status } : {}), ...(p.title ? { title: p.title } : {}) };
          const coupe: Coupe = { ...avant.coupe };
          if (p.input !== undefined || p.coupe?.input) {
            uni.input = p.input;
            coupe.input = p.coupe?.input;
          }
          if (p.paths?.length) uni.paths = p.paths;
          if (p.output !== undefined || p.coupe?.output) {
            uni.output = p.output;
            coupe.output = p.coupe?.output;
          }
          if (p.diff) {
            uni.diff = p.diff;
            coupe.diff = p.coupe?.diff;
          }
          uni.coupe = coupe.input || coupe.output || coupe.diff ? coupe : undefined;
          majs.set(id, out.length);
          // L'heure de la fin est celle de l'état qui l'a dite, pas d'une retouche venue après.
          const heure = !fini(p.status) && fini(avant.status) ? precedent.timestamp : e.timestamp;
          out.push({ ...e, timestamp: heure, payload: uni } as NormalizedEvent);
        } else {
          majs.set(id, out.length);
          out.push(e);
        }
        continue;
      }
      case "tool_use_start":
        // Un nouveau départ du même outil reprend titre et état : ce qui suit ne se fond pas avec ce qui précède.
        majs.delete(String(p.toolCallId));
        break;
      default:
        break;
    }
    clos();
    out.push(e);
  }
  clos();
  return out.filter((e): e is NormalizedEvent => e !== null);
}
