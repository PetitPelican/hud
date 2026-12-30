// La sortie du mode plan à l'écran, comme dans l'app Claude : le plan s'ouvre sur le
// côté, et la carte d'accord dit en français ce que chaque « oui » fait ensuite.
import type { PermissionOption } from "../../../../packages/protocol/src/index.ts";

const LABEL: Record<string, { label: string; danger?: boolean }> = {
  "exit-plan-default": { label: "Approuver, et valider chaque modification" },
  "exit-plan-accept-edits": { label: "Approuver, et accepter les modifications" },
  "exit-plan-auto": { label: "Approuver, en mode Auto" },
  "exit-plan-bypass": { label: "Approuver, sans aucune autorisation", danger: true },
  reject: { label: "Continuer à planifier" },
};

/**
 * Les choix d'une sortie du mode plan, nommés chacun par ce qu'il fait (l'agent en
 * donne deux du même genre « toujours » : le genre ne suffit pas à les nommer).
 * « Sans aucune autorisation » n'est montré que si les réglages le permettent,
 * comme le mode du même nom.
 */
export function planOptions(options: PermissionOption[], allowBypass: boolean): (PermissionOption & { label: string; danger: boolean })[] {
  return options
    .map((o) => ({ ...o, label: LABEL[o.optionId]?.label ?? o.name, danger: Boolean(LABEL[o.optionId]?.danger) }))
    .filter((o) => !o.danger || allowBypass);
}
