// La carte de questions, côté calcul : ce qui est coché ou écrit, et la réponse qui en sort.
import type { Question, QuestionAnswer } from "../../../../packages/protocol/src/index.ts";

export type Draft = { selected: string[]; other: string };

/** Ce qui est coché ou écrit devient la réponse envoyée ; `null` tant qu'une question n'a rien. */
export function toAnswers(questions: Question[], drafts: Draft[]): QuestionAnswer[] | null {
  const out: QuestionAnswer[] = [];
  for (let i = 0; i < questions.length; i++) {
    const d = drafts[i] ?? { selected: [], other: "" };
    const other = d.other.trim();
    if (!d.selected.length && !other) return null;
    out.push({ selected: d.selected, ...(other ? { other } : {}) });
  }
  return out;
}

/** Cocher une option : seule pour un choix unique, en plus des autres pour un choix multiple ; recocher décoche. */
export function toggle(q: Question, d: Draft, label: string): Draft {
  if (q.multiSelect) return { ...d, selected: d.selected.includes(label) ? d.selected.filter((x) => x !== label) : [...d.selected, label] };
  return { ...d, selected: d.selected.includes(label) ? [] : [label] };
}

/** La pastille d'une option, comme dans l'app Claude : A, B, C… (vingt-six au plus, puis plus rien). */
export function optionLetter(j: number): string {
  return j >= 0 && j < 26 ? String.fromCharCode(65 + j) : "";
}

/** Un délai dit court : « 5 min », « 45 s ». */
export function delaiLu(ms: number): string {
  return ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.max(1, Math.round(ms / 1000))} s`;
}

/** Les questions en attente, de la plus ancienne à la plus récente, avec ce qu'en dit la liste du panneau. */
export function enAttente<T extends { requestId: string; questions: Question[]; deferred?: number }>(asks: T[]): { requestId: string; titre: string; autres: number; misDeCote: boolean }[] {
  return asks.map((a) => ({
    requestId: a.requestId,
    titre: a.questions[0]?.question ?? "",
    autres: Math.max(0, a.questions.length - 1),
    misDeCote: a.deferred !== undefined,
  }));
}

/** La touche qui choisit une option : sa lettre (a, b…) ou son rang (1 à 9). `-1` : aucune. */
export function optionKey(key: string, count: number): number {
  const k = key.toLowerCase();
  const i = /^[1-9]$/.test(k) ? Number(k) - 1 : /^[a-z]$/.test(k) ? k.charCodeAt(0) - 97 : -1;
  return i < count ? i : -1;
}
