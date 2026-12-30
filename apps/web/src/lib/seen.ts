// Le « pas lu » de la liste, comme le point bleu de l'app Claude : une session a
// du nouveau quand elle a fini un travail pendant qu'on ne la regardait pas. On
// suit le passage « au travail » → « au repos », pas un compteur d'événements :
// un changement de réglage, un relevé d'usage ou un titre neuf font avancer le
// fil sans rien de neuf à lire, et ne rallument pas le point (relu le 10/12/2026).
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { etatListe } from "./etat.ts";

/**
 * Pour chaque session, ce qu'on en sait : « busy » vue au travail, « idle » vue au
 * repos, « new » finie depuis sans qu'on la regarde. Gardé sur l'appareil : une
 * session finie pendant que l'écran était fermé a son point à la réouverture.
 * Les nombres d'avant (le compteur) valent « idle ».
 */
export type Seen = Record<string, "busy" | "idle" | "new" | number>;

const busy = (s: SessionSummary) => etatListe(s) === "running" || s.status === "waiting_permission" || s.status === "waiting_question";

/**
 * Met à jour ce qu'on sait : une session regardée est lue, une session jamais
 * croisée aussi (pas de flot de points au premier lancement ni à la reprise de
 * l'app Claude), une session qui passe du travail au repos sans qu'on la regarde
 * a du nouveau. Rend le même objet quand rien ne change.
 */
export function see(seen: Seen, sessions: SessionSummary[], open: (string | null)[]): Seen {
  let next: Seen | null = null;
  for (const s of sessions) {
    const was = seen[s.id];
    const now = busy(s) ? "busy" : "idle";
    const here = open.includes(s.id) || was === undefined || typeof was === "number" ? now : was === "busy" && now === "idle" ? "new" : was === "new" ? (now === "busy" ? "busy" : "new") : now;
    // Lue sur un autre appareil : le point s'éteint ici aussi.
    const mark = here === "new" && s.readSeq !== undefined && s.readSeq >= s.lastSeq ? "idle" : here;
    if (mark !== was) {
      next ??= { ...seen };
      next[s.id] = mark;
    }
  }
  return next ?? seen;
}

/** Le point bleu : finie sans qu'on la regarde, au repos (au travail, c'est l'anneau qui parle), et pas sous les yeux. */
export function unread(s: SessionSummary, seen: Seen, open: boolean): boolean {
  return !open && etatListe(s) === "idle" && seen[s.id] === "new";
}
