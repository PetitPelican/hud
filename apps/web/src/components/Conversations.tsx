// Les conversations à part (forme de Designer, 28/12) : une ligne nommée en bas de la barre, hors de la pastille.
import type { ReactNode } from "react";
import { estTravail, phraseAttente, resumeConversations, type OngletTravail } from "../lib/conversations.ts";
import { keep, pref, usePick, useStore } from "../lib/store.ts";

const TRAVAIL_KEY = "onglet-travail";

/** Le dernier onglet de travail, retenu aussi après un rechargement sur les conversations. */
const retenir = (tab: unknown) => {
  if (estTravail(tab)) keep(TRAVAIL_KEY, tab);
};
retenir(useStore.getState().tab);
useStore.subscribe((s, avant) => {
  if (s.tab !== avant.tab) retenir(s.tab);
});
function dernierTravail(): OngletTravail {
  const t = pref<unknown>(TRAVAIL_KEY, "code");
  return estTravail(t) ? t : "code";
}

const Chevron = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden className="shrink-0 text-muted">
    <path d="m15 6-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const PointAttente = ({ className = "" }: { className?: string }) => <span className={`h-2 w-2 shrink-0 rounded-full bg-accent ${className}`} aria-hidden />;

/** En bas de la barre : la ligne « Conversations », ou, dans les conversations, le retour aux agents. */
export function LigneConversations({ icone }: { icone: ReactNode }) {
  const { tab, sessions, connected, set } = usePick("tab", "sessions", "connected", "set");
  const { total, attente } = resumeConversations(sessions);
  return (
    <div data-ligne-conversations className="hidden shrink-0 border-t border-line px-2 py-2 md:block">
      {tab === "chat" ? (
        <button type="button" onClick={() => set({ tab: dernierTravail() })} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-hover">
          <Chevron />
          <span className="min-w-0 truncate">Retour aux agents</span>
        </button>
      ) : (
        <button type="button" data-aide="conversations" onClick={() => set({ tab: "chat" })} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-hover">
          <span className="shrink-0 text-muted">{icone}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">Conversations</span>
            <span className={`block truncate text-xs ${attente ? "text-accent-text" : "text-muted"}`}>{attente ? phraseAttente(attente) : "Sans projet, à part de tes agents"}</span>
          </span>
          {/* Liste pas encore reçue : pas de 0 inventé. */}
          {attente ? <PointAttente /> : (connected || total > 0) && <span className="shrink-0 text-xs text-muted tabular-nums">{total}</span>}
        </button>
      )}
    </div>
  );
}

/** Liste masquée, sur ordinateur : ce qui attend se voit sur le bouton qui la rouvre (Designer, 29/12). */
export function useAttenteMasquee(): string | null {
  const { sidebar, tab, sessions } = usePick("sidebar", "tab", "sessions");
  const { attente } = resumeConversations(sessions);
  return !sidebar && tab !== "chat" && attente ? phraseAttente(attente) : null;
}

/** En tête de la liste des conversations, à la place de la ligne Local / Remote. */
export function EnTeteConversations() {
  const { remoteHosts, activeHostId } = usePick("remoteHosts", "activeHostId");
  const poste = remoteHosts.find((h) => h.id === activeHostId)?.name ?? null;
  return (
    <div data-entete-conversations className="shrink-0 px-5 pb-2 md:px-3.5 md:pt-2 md:pb-3">
      {/* Au téléphone, le grand titre est déjà là. */}
      <h2 className="hidden text-[17px] font-semibold md:block">Conversations</h2>
      {poste && <p className="truncate text-xs text-ink md:mt-0.5">Sur le poste {poste}</p>}
      <p className="text-xs leading-[1.45] text-muted md:mt-[3px]">Sans projet : l'agent te répond, il ne touche pas à tes fichiers.</p>
    </div>
  );
}
