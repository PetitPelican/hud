// La carte de questions, côté calcul : ce qui est coché ou écrit, et la réponse qui en sort.
import type { AnswerInput, Question } from "../../../../packages/protocol/src/index.ts";

export type Draft = { selected: string[]; other: string };

type Jointe = { mimeType: string; data: string; name?: string };

/** Ce qui est coché, écrit ou joint devient la réponse envoyée ; `null` tant qu'une question n'a rien. */
export function toAnswers(questions: Question[], drafts: Draft[], images: readonly (readonly Jointe[])[] = []): AnswerInput[] | null {
  const out: AnswerInput[] = [];
  for (let i = 0; i < questions.length; i++) {
    const d = drafts[i] ?? { selected: [], other: "" };
    const other = d.other.trim();
    const jointes = (images[i] ?? []).map(({ mimeType, data, name }) => ({ mimeType, data, ...(name ? { name } : {}) }));
    if (!d.selected.length && !other && !jointes.length) return null;
    out.push({ selected: d.selected, ...(other ? { other } : {}), ...(jointes.length ? { images: jointes } : {}) });
  }
  return out;
}

/** Pourquoi la réponse à cette question ne prend pas d'image ; `null` : elle en prend. */
export function obstacleImages(images: boolean | undefined): string | null {
  if (images) return null;
  return images === false
    ? "Cet agent ne lit pas les images."
    : "HUD est plus ancien sur ce poste : il ne joint pas encore d'image à une réponse. Envoie-la en message.";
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

type Attente = { deferred?: number; delaissee?: boolean };

/** L'agent attend encore la réponse : ni mise de côté, ni tour fini sans elle. */
export const attend = (a: Attente): boolean => a.deferred === undefined && !a.delaissee;

/** La pastille des questions, sur l'onglet Suivi : l'agent attend, ou tout est de côté ; `null` : aucune question. */
export function pastille(asks: (Attente & { requestId: string })[], envoyees: readonly string[] = []): "attend" | "cote" | null {
  const restent = asks.filter((a) => !envoyees.includes(a.requestId));
  return restent.some(attend) ? "attend" : restent.length ? "cote" : null;
}

/** Ce qui reste avant la mise de côté, et la part du délai ; `null` : rien à décompter (ou rien de connu). */
export function decompte(a: Attente & { askedAt?: number; deferAfterMs?: number }, maintenant: number): { texte: string; part: number } | null {
  if (!attend(a) || a.askedAt === undefined || !a.deferAfterMs) return null;
  const reste = Math.min(a.deferAfterMs, a.askedAt + a.deferAfterMs - maintenant);
  if (reste <= 0) return null;
  const s = Math.ceil(reste / 1000);
  return { texte: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, part: (reste / a.deferAfterMs) * 100 };
}

/**
 * L'ordre où les questions se montrent, partout le même : le décompte le plus court d'abord, puis celles que l'agent
 * attend sans délai, puis les mises de côté ; à égalité, la plus ancienne en tête.
 */
export function parUrgence<T extends Attente & { askedAt?: number; deferAfterMs?: number }>(asks: readonly T[]): T[] {
  const rang = (a: T): number => (!attend(a) ? 2 : a.askedAt !== undefined && a.deferAfterMs ? 0 : 1);
  return [...asks].sort((a, b) => rang(a) - rang(b) || (rang(a) === 0 ? a.askedAt! + a.deferAfterMs! - (b.askedAt! + b.deferAfterMs!) : 0));
}

/** Une réponse est commencée : une case cochée, un texte saisi ou une image jointe. */
export const commencee = (ds: readonly Draft[], images: readonly (readonly unknown[])[] = []): boolean =>
  ds.some((d) => d.selected.length > 0 || d.other.trim() !== "") || images.some((l) => l.length > 0);

/** La question de la carte : celle qu'on a choisie, sinon celle qu'on est en train de remplir, sinon la plus pressée. */
export function aMontrer<T extends Attente & { requestId: string; askedAt?: number; deferAfterMs?: number }>(asks: readonly T[], choisie: string | null, remplie: (id: string) => boolean): T | undefined {
  const l = parUrgence(asks);
  return l.find((a) => a.requestId === choisie) ?? l.find((a) => remplie(a.requestId)) ?? l[0];
}

/** Une seule question à choix unique : un clic envoie. Sinon on coche, puis « Envoyer ». */
export const dUnGeste = (questions: readonly Question[]): boolean => questions.length === 1 && !questions[0]!.multiSelect;

const motsDe = (t: string): string => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** La question qui dit la même chose qu'une tâche « attend ta réponse » : le même texte, ou l'un contenu dans l'autre. */
export function memeQuestion<T extends { questions: Question[] }>(titre: string, asks: readonly T[]): T | undefined {
  const t = motsDe(titre);
  if (!t) return undefined;
  return asks.find((a) =>
    a.questions.some((q) => {
      const m = motsDe(q.question);
      return m === t || (Math.min(m.length, t.length) >= 15 && (m.includes(t) || t.includes(m)));
    }),
  );
}

/** Les tâches « attend ta réponse » dont la question n'est pas déjà posée : elle ne se montre qu'une fois. */
export const sansPosees = <L extends { t: string }>(lignes: readonly L[], asks: readonly { questions: Question[] }[]): L[] => lignes.filter((l) => !memeQuestion(l.t, asks));

/** « il y a 48 s », « il y a 18 min », « il y a 1 h », « il y a 3 j ». */
export function ilYa(quand: number, maintenant: number): string {
  const s = Math.max(0, Math.floor((maintenant - quand) / 1000));
  return `il y a ${s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86_400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86_400)} j`}`;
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
