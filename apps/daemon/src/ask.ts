// Les questions de l'agent à l'humain : ce qui se juge sans état.
//
// Un agent pose ses questions par un FORMULAIRE du protocole (`elicitation/create`,
// mode « form ») : un schéma plat, un champ par question. Chaque agent l'écrit à
// sa façon — mesuré le 08/12/2026 avec Antigravity, lu le même jour dans le code
// de l'adaptateur de Claude :
//
//   Antigravity   q1, q2…           titre = la question     options const "1", "2"…   réponse libre : q1_other
//   Claude        question_0, _1…   titre = l'étiquette     options const = le libellé réponse libre : question_0_custom
//                 (la question est dans `description`, ou dans `message` quand elle est seule)
//
// Ici on lit ce schéma en questions à boutons, et on rend les réponses de
// l'humain dans la forme que l'agent attend. Ce qu'on ne sait pas lire est
// ignoré ; un formulaire sans rien de lisible n'est pas montré.
import type { AnswerInput, ProviderId, Question, QuestionAnswer } from "../../../packages/protocol/src/index.ts";

/** Comment une question se rend à l'agent : la clé de son champ et la valeur de chaque libellé. */
export type Field = {
  key: string;
  kind: "one" | "many" | "text" | "number" | "bool";
  /** Le libellé montré à l'humain → la valeur que l'agent attend. */
  values: Record<string, unknown>;
  /** Le champ de réponse libre qui accompagne ce choix, s'il y en a un. */
  otherKey?: string;
};

export type Form = { questions: Question[]; fields: Field[] };

const MAX_QUESTIONS = 12;
const MAX_OPTIONS = 24;
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

type Opt = { label: string; description?: string; value: unknown };

/** Les options d'un champ à choix, quelle que soit l'écriture : `oneOf`/`anyOf` (valeur + titre) ou `enum`. */
function options(list: unknown, names?: unknown): Opt[] | null {
  if (!Array.isArray(list) || !list.length) return null;
  const out: Opt[] = [];
  const seen = new Set<string>();
  list.slice(0, MAX_OPTIONS).forEach((o, i) => {
    const isObj = o !== null && typeof o === "object";
    const value = isObj ? (o as any).const : o;
    if (value === undefined || (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean")) return;
    let full = (isObj ? str((o as any).title) : "") || (Array.isArray(names) ? str(names[i]) : "") || String(value);
    let description = isObj ? str((o as any).description) : "";
    // Antigravity colle la description au libellé (« React — Application interactive… ») : on les sépare pour l'écran.
    const cut = description ? null : /^(.{1,80}?)\s+[—–]\s+(\S.*)$/s.exec(full);
    if (cut) [full, description] = [cut[1]!, cut[2]!];
    let label = short(full, 200);
    // Deux options de même libellé ne se distingueraient plus à l'écran ni au retour.
    for (let n = 2; seen.has(label); n++) label = `${label.replace(/ \(\d+\)$/, "")} (${n})`;
    seen.add(label);
    out.push({ label, value, ...(description ? { description: short(description, 800) } : {}) });
  });
  return out.length ? out : null;
}

/**
 * Lit une demande de formulaire en questions à boutons. Rend `null` quand rien
 * n'y est lisible : on décline alors, et l'agent pose sa question en texte.
 */
export function fromElicitation(params: any, provider?: ProviderId): Form | null {
  const props = params?.requestedSchema?.properties;
  if (props === null || typeof props !== "object") return null;
  const entries = Object.entries(props as Record<string, any>).filter(([, p]) => p !== null && typeof p === "object");
  const isChoice = (p: any) => Array.isArray(p.oneOf) || Array.isArray(p.enum) || p.type === "array" || p.type === "boolean";
  // Le champ libre qui accompagne un choix (« Other ») : même clé, suffixe connu, texte simple.
  const companions = new Map<string, string>();
  for (const [k, p] of entries) {
    if (!isChoice(p)) continue;
    for (const suffix of ["_other", "_custom"]) {
      const c = (props as any)[k + suffix];
      if (c && typeof c === "object" && c.type === "string" && !isChoice(c)) companions.set(k, k + suffix);
    }
  }
  const owned = new Set(companions.values());
  const own = entries.filter(([k]) => !owned.has(k));
  const message = str(params?.message);
  const questions: Question[] = [];
  const fields: Field[] = [];
  for (const [key, p] of own) {
    if (questions.length >= MAX_QUESTIONS) break;
    let kind: Field["kind"];
    let opts: Opt[] = [];
    if (p.type === "array") {
      const o = options(p.items?.anyOf ?? p.items?.oneOf ?? p.items?.enum, p.items?.enumNames);
      if (!o) continue;
      kind = "many";
      opts = o;
    } else if (Array.isArray(p.oneOf) || Array.isArray(p.enum)) {
      const o = options(p.oneOf ?? p.enum, p.enumNames);
      if (!o) continue;
      kind = "one";
      opts = o;
    } else if (p.type === "boolean") {
      kind = "bool";
      opts = [{ label: "Oui", value: true }, { label: "Non", value: false }];
    } else if (p.type === "string") kind = "text";
    else if (p.type === "number" || p.type === "integer") kind = "number";
    else continue; // un type qu'on ne connaît pas : ignoré, comme le protocole le demande
    const title = str(p.title);
    const description = str(p.description);
    // Claude met la question dans `description` — ou dans `message` quand elle est seule — et garde `title` pour l'étiquette.
    const alone = own.length === 1;
    const text = description || (alone && provider === "claude" ? message : "") || title || message || key;
    const header = title && title !== text ? short(title, 80) : undefined;
    questions.push({
      question: short(text, 4000),
      ...(header ? { header } : {}),
      multiSelect: kind === "many",
      options: opts.map((o) => ({ label: o.label, ...(o.description ? { description: o.description } : {}) })),
    });
    const other = companions.get(key);
    fields.push({ key, kind, values: Object.fromEntries(opts.map((o) => [o.label, o.value])), ...(other ? { otherKey: other } : {}) });
  }
  return questions.length ? { questions, fields } : null;
}

/** Les réponses de l'humain, rendues dans le contenu que le formulaire de l'agent attend. */
export function toContent(fields: Field[], answers: QuestionAnswer[]): Record<string, unknown> {
  const content: Record<string, unknown> = {};
  fields.forEach((f, i) => {
    const a = answers[i];
    if (!a) return;
    const picked = a.selected.filter((s) => s in f.values).map((s) => f.values[s]);
    const other = (a.other ?? "").trim();
    if (f.kind === "many") {
      if (picked.length) content[f.key] = picked;
    } else if (f.kind === "one" || f.kind === "bool") {
      if (picked.length) content[f.key] = picked[0];
    } else if (f.kind === "number") {
      const n = Number(other.replace(",", "."));
      if (other && Number.isFinite(n)) content[f.key] = n;
    } else if (other) content[f.key] = other;
    // La réponse libre d'un choix va dans son champ à elle ; sans ce champ, elle n'a nulle part où aller.
    if (other && f.otherKey) content[f.otherKey] = other;
  });
  return content;
}

/** Vérifie les réponses de l'humain face aux questions posées et les rend nettoyées. Lève si elles ne tiennent pas. */
export function checkAnswers(questions: Question[], answers: AnswerInput[]): QuestionAnswer[] {
  if (answers.length !== questions.length) throw new Error("il faut une réponse par question");
  return questions.map((q, i) => {
    const a = answers[i]!;
    const labels = new Set(q.options.map((o) => o.label));
    const selected = [...new Set(a.selected)];
    for (const s of selected) if (!labels.has(s)) throw new Error(`« ${s} » n'est pas une option de la question ${i + 1}`);
    if (!q.multiSelect && selected.length > 1) throw new Error(`la question ${i + 1} n'accepte qu'un choix`);
    const other = (a.other ?? "").trim();
    // Une image seule est une réponse : elle se garde à part, une fois toutes les réponses vérifiées.
    if (!selected.length && !other && !a.images?.length) throw new Error(`il manque une réponse à la question ${i + 1}`);
    return { selected, ...(other ? { other } : {}) };
  });
}

/** Un délai dit en minutes, ou en secondes sous la minute (« 5 min », « 30 s »). */
export function delaiLisible(ms: number): string {
  return ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.max(1, Math.round(ms / 1000))} s`;
}

/**
 * La consigne que reçoit l'agent quand l'humain n'a pas répondu dans le délai :
 * il est tenu pour absent. Elle n'a pas la voix de l'humain : elle dit qui parle,
 * et ne tranche rien à sa place.
 */
export function deferText(afterMs: number): string {
  const delai = delaiLisible(afterMs);
  return (
    `Pas de réponse de l'humain en ${delai} : HUD le tient pour absent (message automatique de HUD, pas une réponse de l'humain). ` +
    "Ta question reste ouverte dans HUD ; sa réponse t'arrivera plus tard en message. Ne la repose pas d'ici là. " +
    "Note-la dans ta todo comme une décision qui attend l'humain, puis continue tout ce qui n'en dépend pas, sans trancher à sa place. " +
    "Si tout ton travail en dépend, termine ton tour et attends son retour."
  );
}

/**
 * La consigne rendue dans le formulaire de l'agent : dans la case libre de chaque
 * question, jamais en cochant une option à la place de l'humain. `null` quand le
 * formulaire n'a nulle part où l'écrire.
 */
export function deferContent(fields: Field[], text: string): Record<string, unknown> | null {
  const content: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.otherKey) content[f.otherKey] = text;
    else if (f.kind === "text") content[f.key] = text;
  }
  return Object.keys(content).length ? content : null;
}

/**
 * Le message envoyé à l'agent quand l'humain répond APRÈS que l'agent a cessé
 * d'attendre (tour fini, liaison rompue, service relancé) : la question n'a plus
 * de formulaire ouvert, la réponse repart donc en clair. Une réponse qui porte des images part aussi ainsi : le
 * formulaire ne prend que du texte, et le message les porte dans le même envoi, dans l'ordre des questions.
 */
export function lateText(questions: Question[], answers: QuestionAnswer[]): string {
  const total = answers.reduce((n, a) => n + (a.attachments?.length ?? 0), 0);
  let rang = 0;
  const lines = questions.map((q, i) => {
    const a = answers[i]!;
    const parts = [...a.selected];
    if (a.other) parts.push(`réponse libre : « ${a.other} »`);
    const n = a.attachments?.length ?? 0;
    // Plusieurs images : chacune dit sa question par son rang dans le message.
    if (n) {
      const rangs = Array.from({ length: n }, () => ++rang);
      parts.push(total === 1 ? "image jointe" : `${n > 1 ? "images jointes" : "image jointe"} n° ${rangs.join(", ")}`);
    }
    return `${i + 1}. ${q.header ? `[${q.header}] ` : ""}${q.question}\n   → ${parts.join(" ; ")}`;
  });
  return `Ma réponse à la question que tu m'avais posée :\n${lines.join("\n")}\n\nReprends là où tu t'étais arrêté.`;
}
