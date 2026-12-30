// Les avis glissés dans une conversation comme des messages : sans dépendance, pour l'écran aussi.

/** Ce que Claude Code glisse pour le modèle seul : personne n'a à le relire, rien au fil. */
const SILENT_NOTICE = /^\s*<(system-reminder|local-command-caveat)[\s>]/;
/** Les traces d'une commande ou d'un hook : des avis, même quand plusieurs balises se suivent. */
const TOOLING_NOTICE = /^\s*<(command-|local-command-|user-prompt-submit-hook)/;
/** Un texte qui tient tout entier dans une seule balise (« <side-sessions-event>…</side-sessions-event> »). */
const WRAPPED = /^\s*<([a-z][a-z0-9-]*)(\s[^>]*)?>[\s\S]*<\/\1>\s*$/;

/**
 * Un texte « de l'humain » qui est en fait un avis de l'app ou de Claude Code :
 * rend sa balise (« side-sessions-event », « command-name »…), « silent » pour ce
 * qui ne se montre pas du tout, null pour un vrai message.
 */
export function noticeTag(text: string): string | null {
  if (SILENT_NOTICE.test(text)) return "silent";
  if (!WRAPPED.test(text) && !TOOLING_NOTICE.test(text)) return null;
  return /^\s*<([a-z][a-z0-9-]*)/.exec(text)?.[1] ?? null;
}

/** La balise du repère laissé au fil quand la conversation d'un agent est vidée. */
export const BALISE_VIDEE = "conversation-videe";

/** La balise de la carte « harnais » du fil du CTO : l'écran n'en montre qu'une, à l'état du dernier événement. */
export const BALISE_HARNAIS_CTO = "harnais-cto";

/**
 * « /clear » (ou ses synonymes « /reset » et « /new ») écrit seul : HUD vide lui-même la conversation. Chez Claude,
 * une commande de ce nom offerte par l'agent est celle de l'humain (le relais retire la sienne de la liste) : elle part.
 */
export function estVider(text: string, provider: string, commands: { name: string }[]): boolean {
  const nom = /^\/(clear|reset|new)$/.exec(text.trim())?.[1];
  return Boolean(nom) && !(provider === "claude" && commands.some((c) => c.name === nom));
}
