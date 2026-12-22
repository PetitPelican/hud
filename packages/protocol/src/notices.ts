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
