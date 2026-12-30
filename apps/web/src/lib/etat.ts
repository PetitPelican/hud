import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";

/** L'état d'un agent dans les listes : pendant un compactage lancé par HUD, il est au repos, il ne travaille pour personne. */
export const etatListe = (s: Pick<SessionSummary, "status" | "compactage">): SessionSummary["status"] => (s.compactage && s.status === "running" ? "idle" : s.status);
