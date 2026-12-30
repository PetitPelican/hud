// Le guide embarqué dans l'écran à la construction, avec ses listes : il se lit sans service ni compte.
import ecrans from "../../../../../packages/guide/aide/ecrans.json";
import elements from "../../../../../packages/guide/aide/elements.json";
import readme from "../../../../../packages/guide/README.md?raw";
import { ordonnerGuide } from "../../../../../packages/protocol/src/guide.ts";
import type { Element } from "../../lib/aide-montrer.ts";
import { TITRES_COURTS } from "../../lib/aide-sommaire.ts";

const FICHIERS = import.meta.glob("../../../../../packages/guide/[0-9][0-9]-*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const PAR_NOM = new Map(Object.entries(FICHIERS).map(([chemin, texte]) => [chemin.slice(chemin.lastIndexOf("/") + 1), texte]));

/** Dans l'ordre du sommaire du guide, comme pour l'agent qui répond. */
export const PAGES = ordonnerGuide(readme, [...PAR_NOM.keys()]).map((nom) => ({ id: nom.slice(0, 2), titre: /^# (.+)$/m.exec(PAR_NOM.get(nom)!)?.[1]?.trim() ?? "", texte: PAR_NOM.get(nom)! }));

export const titrePage = (id: string): string => TITRES_COURTS[id] ?? PAGES.find((p) => p.id === id)?.titre ?? "";
export const ELEMENTS: Element[] = elements;
export const ECRANS: { ecran: string; questions: { q: string; montre: string | null }[] }[] = ecrans;
