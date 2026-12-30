// Le guide embarqué dans l'écran à la construction, avec ses listes : il se lit sans service ni compte.
import ecrans from "../../../../../packages/guide/aide/ecrans.json";
import elements from "../../../../../packages/guide/aide/elements.json";
import type { Element } from "../../lib/aide-montrer.ts";

const FICHIERS = import.meta.glob("../../../../../packages/guide/[0-9][0-9]-*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export const PAGES = Object.entries(FICHIERS)
  .map(([chemin, texte]) => ({ id: chemin.slice(chemin.lastIndexOf("/") + 1).slice(0, 2), titre: /^# (.+)$/m.exec(texte)?.[1]?.trim() ?? "", texte }))
  .sort((a, b) => a.id.localeCompare(b.id));

export const titrePage = (id: string): string => PAGES.find((p) => p.id === id)?.titre ?? "";
export const ELEMENTS: Element[] = elements;
export const ECRANS: { ecran: string; questions: { q: string; montre: string | null }[] }[] = ecrans;
