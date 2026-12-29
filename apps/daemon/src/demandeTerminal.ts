// La demande d'autorisation d'un Claude ouvert dans un terminal : HUD la lit à l'écran et y répond au clavier.
//
// Relevé sur Claude Code 2.1.358 (24/12/2026), sans contrat public : un filet « ─── », le titre, le contenu
// entre deux filets « ╌╌╌ », « Do you want …? » (ou « Ready to code? » et « Would you like to proceed? » pour un plan), des choix numérotés (« ❯ » sur celui que « Entrée » prendrait),
// puis « esc to cancel » tout en bas. Au moindre écart, HUD ne propose rien : mieux vaut pas de bouton
// qu'un bouton qui accepterait autre chose que ce qu'il montre.
import { createHash } from "node:crypto";
import type { PermissionOption } from "../../../packages/protocol/src/index.ts";
import type { Volet } from "./reglagesTerminal.ts";

export type Demande = { key: string; title: string; detail: string; options: PermissionOption[]; cursor: number };

function nommer(raw: string): Omit<PermissionOption, "optionId"> {
  if (/^no\b/i.test(raw)) return { name: "Refuser", kind: "reject_once" };
  if (/^yes$/i.test(raw)) return { name: "Autoriser", kind: "allow_once" };
  if (/switch to auto mode/i.test(raw)) return { name: "Autoriser et passer en mode auto", kind: "allow_always" };
  if (/accept edits|allow all edits/i.test(raw)) return { name: "Autoriser et accepter les modifications", kind: "allow_always" };
  return { name: `Toujours autoriser (${raw.replace(/^yes,\s*(and\s+)?/i, "")})`, kind: "allow_always" };
}

function nommerPlan(raw: string): Omit<PermissionOption, "optionId"> | null {
  // Valider « sans plus jamais rien demander » ne se propose pas d'ici : HUD réserve ce mode à son réglage.
  if (!/^yes\b/i.test(raw) || /bypass|dangerous/i.test(raw)) return null;
  if (/auto mode/i.test(raw)) return { name: "Valider et passer en mode auto", kind: "allow_always" };
  if (/manually approve/i.test(raw)) return { name: "Valider, et demander avant de modifier", kind: "allow_once" };
  if (/accept edits/i.test(raw)) return { name: "Valider et accepter les modifications", kind: "allow_always" };
  return { name: `Valider (${raw.replace(/^yes,\s*(and\s+)?/i, "")})`, kind: "allow_always" };
}

const empreinte = (parts: string[]) => createHash("sha1").update(parts.join("\n")).digest("hex").slice(0, 12);
const marge = (l: string) => l.replace(/^ {1,3}/, "").trimEnd();

/** Le texte du plan dont le fichier finit par `fin`, ou `null`. */
export type PlanOf = (fin: string) => string | null;

/** L'écran sans le filet du bas qui porte le nom de la conversation : il cacherait ce qui attend au-dessus. */
export const sansNom = (screen: string) => screen.replace(/\s+$/, "").replace(/\n─{10,} [^\n]+ ─+$/, "").replace(/\s+$/, "");

/** Une liste de choix attend une touche : « Entrée » y répondrait. */
export function choiceOpen(screen: string): boolean {
  const lines = sansNom(screen).split("\n");
  return /esc to cancel/i.test(lines.at(-1) ?? "") && lines.some((l) => /^\s*❯\s*\d+\.\s/.test(l));
}

export function permissionDialog(screen: string, planOf?: PlanOf): Demande | null {
  const lines = sansNom(screen).split("\n");
  // La demande prend la place de la saisie : son pied est la dernière ligne. Une réponse qui la recopie plus haut n'en est pas une.
  if (!/esc to cancel/i.test(lines.at(-1) ?? "")) return null;
  let ask = lines.length - 2;
  while (ask >= 0 && !/^\s*(Do you want .*|Would you like to proceed\?)/.test(lines[ask]!)) ask--;
  if (ask < 0) return null;
  const rows: { raw: string; cursor: boolean }[] = [];
  const question = [lines[ask]!.trim()];
  for (const line of lines.slice(ask + 1, -1)) {
    const m = /^\s*(❯)?\s*(\d+)\.\s+(.*\S)\s*$/.exec(line);
    if (m && Number(m[2]) === rows.length + 1) rows.push({ raw: m[3]!, cursor: Boolean(m[1]) });
    else if (!line.trim() || /tab to amend|shift\+tab|ctrl\+g/i.test(line)) continue;
    else if (rows.length) rows.at(-1)!.raw += ` ${line.trim()}`;
    else question.push(line.trim()); // un long nom de fichier fait passer la question à la ligne
  }
  const cursor = rows.findIndex((r) => r.cursor);
  if (rows.length < 2 || cursor < 0 || !/^yes\b/i.test(rows[0]!.raw)) return null;
  if (/Would you like/.test(lines[ask]!)) {
    const file = /ctrl\+g to edit in [^·]*·\s*(?:…|\S*\/)?([\w.-]+\.md)/.exec(lines.at(-1)!)?.[1];
    return planDialog(lines.slice(0, ask), rows.map((r) => r.raw), cursor, file ? planOf?.(file) : null);
  }
  if (!/^no\b/i.test(rows.at(-1)!.raw)) return null;
  let top = ask - 1;
  while (top >= 0 && !/^\s*─{10,}/.test(lines[top]!)) top--;
  // Le haut de la demande hors de l'écran : on ne fait pas accepter ce qu'on ne peut pas montrer.
  if (top < 0) return null;
  const body = lines.slice(top + 1, ask).filter((l) => !/^\s*[╌┄]{5,}/.test(l) && l.trim()).map((l) => l.replace(/^ {1,2}/, "").trimEnd());
  const [title, ...rest] = body;
  if (!title) return null;
  const detail = [...rest, question.join(" ")].join("\n");
  const key = empreinte([title, detail, ...rows.map((r) => r.raw)]);
  return { key, title: title.trim(), detail, cursor, options: rows.map((r, i) => ({ optionId: String(i), ...nommer(r.raw) })) };
}

function planDialog(above: string[], rows: string[], cursor: number, file?: string | null): Demande | null {
  const start = above.findLastIndex((l) => /^\s*Ready to code\?/.test(l));
  if (start < 0) return null; // le début du plan n'est pas à l'écran : on ne fait pas valider ce qu'on ne peut pas montrer
  const filets = above.flatMap((l, i) => (i > start && /^\s*╌{5,}/.test(l) ? [i] : []));
  // Sans le fichier, l'écran ne vaut que s'il montre le plan jusqu'à son filet de fin.
  const shown = filets.length < 2 ? "" : above.slice(filets[0]! + 1, filets.at(-1)).map(marge).join("\n");
  const detail = (file ?? shown).trim();
  if (!detail) return null;
  const options = rows.flatMap((raw, i) => {
    const o = nommerPlan(raw);
    return o ? [{ optionId: String(i), ...o }] : [];
  });
  options.push({ optionId: "esc", name: "Continuer le plan", kind: "reject_once" });
  return { key: empreinte([detail, ...rows]), title: "Valider le plan ?", detail, cursor, options };
}

/** Amène « ❯ » sur le choix et valide, seulement si l'écran montre toujours la demande à laquelle on répond. */
export async function answerDialog(volet: Volet, key: string, optionId: string, planOf?: PlanOf): Promise<void> {
  const gone = () => new Error("cette demande a changé ou n'attend plus : relis-la avant de répondre");
  let shown = permissionDialog(await volet.screen(), planOf);
  const to = Number(optionId);
  if (!shown || shown.key !== key || !shown.options.some((o) => o.optionId === optionId)) throw gone();
  if (optionId === "esc") return volet.key("Escape");
  for (let i = shown.cursor; i !== to; i += to > i ? 1 : -1) {
    await volet.key(to > i ? "Down" : "Up");
    await volet.wait(150);
  }
  await volet.wait(250);
  shown = permissionDialog(await volet.screen(), planOf);
  if (!shown || shown.key !== key || shown.cursor !== to) throw gone();
  await volet.key("Enter");
}
