// Les réglages d'une session tels que la saisie les montre, à la manière de l'app
// Claude : le modèle, l'effort et le mode, chacun son bouton et son menu, en
// français, les modes en anglais. Les noms viennent de l'agent ; ceux qu'on connaît sont traduits.
import type { Choice, SessionOption } from "../../../../packages/protocol/src/index.ts";
import { dernieres } from "./modeles.ts";

/** L'effort de réflexion, parmi les réglages qu'annonce l'agent. */
export const isEffort = (o: Pick<SessionOption, "id" | "name">): boolean => /effort|thought/i.test(o.id) || /effort|thinking/i.test(o.name);

const EFFORT: Record<string, string> = { default: "Par défaut", none: "Aucun", minimal: "Minimal", low: "Faible", medium: "Moyen", high: "Élevé", xhigh: "Extra", max: "Max" };

/** Le nom d'un niveau d'effort : traduit quand on le connaît, celui de l'agent sinon. */
export const effortName = (c: Choice): string => EFFORT[c.id.toLowerCase()] ?? c.name;

/**
 * « Par défaut » ne dit rien du niveau : l'agent choisit. On montre entre parenthèses
 * celui qu'il a vraiment pris au dernier tour (lu dans son journal), sinon qu'on le saura au premier.
 */
export const defaultEffortLabel = (seen: string | null): string =>
  `Par défaut (${seen ? effortName({ id: seen, name: seen }) : "connu après le premier message"})`;

/** Le niveau qui coûte beaucoup plus que les autres : signalé dans le menu (`max` Claude, `xhigh` Antigravity). */
export const costly = (c: Choice): boolean => {
  const id = c.id.toLowerCase();
  return id === "max" || id === "xhigh";
};

/** Modèle orchestrateur Antigravity (pilote plusieurs sous-agents / planification avancée). */
export const isOrchestrator = (c: Choice): boolean => /orchestrator/i.test(c.id) || /orchestrator/i.test(c.name);

const MODE: Record<string, { name: string; description: string; danger?: boolean }> = {
  default: { name: "Manual", description: "Asks before every edit and most commands" },
  acceptEdits: { name: "Accept edits", description: "Edits project files without asking" },
  "accept-edits": { name: "Accept edits", description: "Edits project files without asking" },
  plan: { name: "Plan", description: "Explores and proposes a plan before changing anything" },
  auto: { name: "Auto", description: "Handles low-risk actions, blocks the rest, rarely asks" },
  dontAsk: { name: "Don't ask", description: "Denies anything not allowed in advance" },
  "dont-ask": { name: "Don't ask", description: "Denies anything not allowed in advance" },
  bypassPermissions: { name: "Bypass permissions", description: "Runs everything without asking, even dangerous actions", danger: true },
  "bypass-permissions": { name: "Bypass permissions", description: "Runs everything without asking, even dangerous actions", danger: true },
};

/** Un mode, nommé et décrit en anglais comme dans l'app Claude (l'humain, 30/12/2026). */
export function modeLabel(m: Choice): { name: string; description: string | null; danger: boolean } {
  const k = MODE[m.id];
  return k ? { name: k.name, description: k.description, danger: Boolean(k.danger) } : { name: m.name, description: m.description ?? null, danger: false };
}

/**
 * Les autorisations qu'un menu propose. Un mode dangereux ne s'y choisit que si l'interrupteur des réglages est allumé ;
 * `masques` : les noms de ceux qu'il retire, pour que le menu le dise au lieu de les taire.
 */
export function modesDuMenu<T extends Choice>(modes: T[], courant: string | null, permis: boolean): { montres: T[]; masques: string[] } {
  const montres = modes.filter((m) => !modeLabel(m).danger || m.id === courant || permis);
  return { montres, masques: [...new Set(modes.filter((m) => !montres.includes(m)).map((m) => modeLabel(m).name))] };
}

/** Combien de modèles le menu montre d'emblée quand aucun n'est dépassé ; les autres sous « Plus de modèles ». */
export const PRIMARY = 4;

/**
 * Les modèles du menu : « par défaut » n'est pas une ligne à lui, c'est une
 * étiquette posée sur le modèle qu'il désigne (l'agent le dit dans sa description).
 */
export function splitModels(models: Choice[], current: string | null): { primary: Choice[]; more: Choice[]; byDefault: string | null; label: string | null } {
  const def = models.find((m) => m.id === "default");
  const list = models.filter((m) => m !== def);
  const target = def?.description ? list.find((m) => m.name === def.description) : undefined;
  const byDefault = target?.id ?? null;
  const label = current === null ? null : current === "default" ? (target?.name ?? "Par défaut") : (models.find((m) => m.id === current)?.name ?? current);
  const { recents, anciens } = dernieres(list);
  return { ...(anciens.length ? { primary: recents, more: anciens } : { primary: list.slice(0, PRIMARY), more: list.slice(PRIMARY) }), byDefault, label };
}

/**
 * Les chiffres du menu des modèles, comme dans l'app Claude : le modèle coché n'en a
 * pas (le choisir ne changerait rien), les autres sont numérotés à la suite, jusqu'à 9.
 */
export function modelKeys(rows: Choice[], checked: string | null): Map<string, number> {
  const keys = new Map<string, number>();
  for (const m of rows) if (m.id !== checked && keys.size < 9) keys.set(m.id, keys.size + 1);
  return keys;
}

/** L'identifiant choisi, ramené à une ligne du menu : « par défaut » coche le modèle qu'il désigne. */
export const checkedModel = (current: string | null, byDefault: string | null): string | null => (current === "default" ? byDefault : current);

/** Un réglage à deux valeurs, marche ou arrêt : il se montre en interrupteur. */
export function toggle(o: SessionOption): { on: string; off: string } | null {
  if (o.choices.length !== 2) return null;
  const on = o.choices.find((c) => /^(on|true|yes|oui)$/i.test(c.id) || /^(on|true|yes|oui)$/i.test(c.name));
  const off = o.choices.find((c) => /^(off|false|no|non)$/i.test(c.id) || /^(off|false|no|non)$/i.test(c.name));
  return on && off ? { on: on.id, off: off.id } : null;
}
