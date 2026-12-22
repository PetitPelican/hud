// Les commandes « / » de l'agent dans la zone de saisie : quand proposer la
// liste, quoi y mettre, et ce que choisir une commande écrit.
import type { Command } from "../../../../packages/protocol/src/index.ts";

/**
 * Ce que l'humain cherche : le texte tapé après la barre, tant que le message
 * n'est QUE ce début de commande. Une fois une espace tapée, la commande est
 * choisie : la liste se retire.
 */
export function slashQuery(text: string): string | null {
  const m = /^\/(\S*)$/.exec(text);
  return m ? m[1]!.toLowerCase() : null;
}

/** Les commandes qui répondent à la recherche : celles qui commencent par elle d'abord, puis celles qui la contiennent. */
export function matchCommands(commands: Command[], query: string): Command[] {
  const q = query.toLowerCase();
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(q));
  const holds = commands.filter((c) => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q));
  return [...starts, ...holds];
}

/** Ce que choisir une commande écrit dans la zone de saisie : prête à recevoir sa suite. */
export const completeCommand = (c: Command): string => `/${c.name} `;

/** La première phrase d'une description : celles des compétences font un paragraphe. */
export function shortDescription(c: Command, max = 110): string {
  const d = (c.description ?? "").replace(/\s+/g, " ").trim();
  const end = d.search(/[.:;](\s|$)/);
  const first = end > 20 ? d.slice(0, end + 1) : d;
  return first.length > max ? first.slice(0, max - 1).trimEnd() + "…" : first;
}
