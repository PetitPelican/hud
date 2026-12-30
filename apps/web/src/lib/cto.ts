// Le CTO, le premier agent : son arrivée, ses trois demandes, et ce que l'écran retient de ses propositions.
import { create } from "zustand";
import type { EtatCto, Proposition } from "../../../../packages/protocol/src/aide.ts";
import type { ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { ecrireTexte, lireTexte } from "./brouillons.ts";
import { cleanFolderName } from "./creation.ts";
import { demander, lirePoste, posteComplet } from "./harnais-poste.ts";
import { useStore } from "./store.ts";

export const NOMS_SERVICES: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" };

/** Ce qu'on peut lui demander d'abord ; `saisie` : ce qui se pose dans la saisie quand ce n'est pas la phrase lue. */
export const DEMANDES: { lue: string; saisie: string }[] = [
  { lue: "Vérifie que mon ordinateur est prêt et installe ce qui manque.", saisie: "Vérifie que mon ordinateur est prêt et installe ce qui manque." },
  { lue: "Voici ce que je voudrais faire : (ton projet).", saisie: "Voici ce que je voudrais faire : " },
  { lue: "Propose-moi mon premier agent.", saisie: "Propose-moi mon premier agent." },
];

/** Pose une demande dans la saisie. Ce que l'humain a écrit lui-même reste : la demande se met à la suite. */
export function avecDemande(avant: string, demande: string): string {
  if (!avant.trim() || DEMANDES.some((d) => d.saisie.trim() === avant.trim())) return demande;
  return `${avant.trimEnd()}\n${demande}`;
}

/** La saisie ne contient que ce que HUD y a posé : le premier toucher met le curseur au bout, pas au milieu de la phrase. */
export const demandePosee = (texte: string): boolean => DEMANDES.some((d) => d.saisie === texte);

export function poserDemande(sessionId: string, i: number): void {
  ecrireTexte(sessionId, avecDemande(lireTexte(sessionId), DEMANDES[i]!.saisie));
  useStore.setState({ saisieRendue: { id: sessionId, n: (useStore.getState().saisieRendue?.n ?? 0) + 1 } });
}

/** Sous son nom, dans la liste, tant qu'il n'attend rien. Sans gardes possibles, son premier message suffit à changer la ligne. */
export const ligneCto = (s: Pick<SessionSummary, "gardesManquantes" | "provider" | "preview">): string =>
  s.gardesManquantes && (s.provider === "claude" || !s.preview) ? "Prépare ton ordinateur" : "Ton ordinateur et tes agents";

let enCours: Promise<string | null> | null = null;

/**
 * Sa conversation, créée si elle n'existe pas encore, sa première demande déjà dans la saisie. Rend `null` quand HUD
 * n'en crée pas (un dossier CTO est déjà là, ou il a été supprimé) ; lève l'erreur d'une création ratée.
 */
export function rejoindreCto(provider: ProviderId): Promise<string | null> {
  enCours ??= (async () => {
    const etat = await demander<EtatCto>("/api/cto");
    if (etat.sessionId) return etat.sessionId;
    if (!etat.creable) return null;
    const [s, poste] = await Promise.all([demander<SessionSummary>("/api/cto", { provider }), lirePoste()]);
    if (!lireTexte(s.id)) ecrireTexte(s.id, DEMANDES[posteComplet(poste) ? 1 : 0]!.saisie);
    const st = useStore.getState();
    useStore.setState({ sessions: { ...st.sessions, [s.id]: s } });
    return s.id;
  })().finally(() => (enCours = null));
  return enCours;
}

/** Sa conversation ouverte, le volet droit fermé : l'accueil prend la page. */
export function ouvrirCto(id: string): void {
  useStore.getState().select(id);
  useStore.getState().set({ panel: null });
}

export const reessayerHarnais = (): Promise<EtatCto> => demander<EtatCto>("/api/cto/harnais", {});

// ── ses propositions ───────────────────────────────────────────────────

const BLOC = /^[ \t]*```proposition\b/m;
/** Le texte à lire pendant qu'il s'écrit : le bloc de la proposition ne se montre jamais brut. */
export const sansBloc = (texte: string): string => texte.replace(/^[ \t]*```proposition\b[\s\S]*?(?:^[ \t]*```[ \t]*$|$(?![\s\S]))/gm, "").trimEnd();
export const porteProposition = (texte: string): boolean => BLOC.test(texte);

export type Lue = { texte: string; proposition: Proposition | null };
const lues = new Map<string, Promise<Lue>>();
/** Lue par le service, comme dans l'Aide. Une lecture ratée se redemandera. */
export function lireProposition(texte: string): Promise<Lue> {
  const deja = lues.get(texte);
  if (deja) return deja;
  const p = demander<Lue>("/api/cto/reponse", { texte });
  lues.set(texte, p);
  p.catch(() => lues.delete(texte));
  return p;
}

const CREES = "cockpit.ctoCrees";
function lireCrees(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CREES) ?? "{}") as Record<string, string>;
  } catch {
    return {}; // illisible ou refusé : l'agent se retrouve par son nom
  }
}
/** L'agent né de chaque proposition, par la ligne du fil qui la porte. */
export const useCrees = create<{ crees: Record<string, string>; noter: (cle: string, sessionId: string) => void }>((set, get) => ({
  crees: typeof localStorage === "undefined" ? {} : lireCrees(),
  noter: (cle, sessionId) => {
    const crees = { ...get().crees, [cle]: sessionId };
    set({ crees });
    try {
      localStorage.setItem(CREES, JSON.stringify(crees));
    } catch {
      /* stockage refusé : le bouton tient jusqu'au rechargement, puis l'agent se retrouve par son nom */
    }
  },
}));

/** L'agent déjà créé depuis cette proposition : retenu ici, ou reconnu par son dossier (créée depuis un autre appareil). */
export function agentCree(cle: string, p: Pick<Proposition, "nom">, crees: Record<string, string>, sessions: Record<string, Pick<SessionSummary, "id" | "title" | "cwd" | "kind" | "archived" | "cto">>): { id: string; title: string } | null {
  const retenu = crees[cle] ? sessions[crees[cle]!] : undefined;
  if (retenu) return retenu;
  const nom = cleanFolderName(p.nom).toLowerCase();
  if (!nom) return null;
  return Object.values(sessions).find((s) => s.kind !== "chat" && !s.cto && !s.archived && s.cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop()?.toLowerCase() === nom) ?? null;
}
