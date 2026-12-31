// Les postes de la vue « Tous » : pour chacun, sa liste, tenue par son propre fil, et les gestes d'une ligne qui le visent,
// lui, quel que soit le poste affiché. Le magasin principal garde un seul poste actif, celui de la conversation ouverte.
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { Project, SearchHit, Section, ServerMessage, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { appliquer, demasquer, ICI, lienPoste, lienRefus, masquer, posteVide, urlPoste, type LienPoste, type Masquee, type Poste } from "./postes.ts";
import { annoncerMaj, revenuDeMaj } from "./maj.ts";
import { lireCause, passagere, type CausePoste } from "./poste.ts";
import { useReseau } from "./reseauPrive.ts";
import { surRetour, useCoupure, vientDeRevenir } from "./retour.ts";
import { keep, noter, pref, usePick, useStore, type AccountProfileItem, type AccountProfilesView } from "./store.ts";

type Etat = {
  /** « Tous » est choisi ; gardé sur l'appareil, distinct du poste actif. */
  tous: boolean;
  /** Ce que la dernière sonde a dit des postes qui ne sont ni affichés ni lus par un bloc. */
  sondes: Record<string, LienPoste>;
  postes: Record<string, Poste>;
  /** Les comptes de chaque poste ; à part des sessions, pour ne redessiner les lignes que s'ils changent. */
  comptes: Record<string, AccountProfileItem[]>;
  choisirTous: (on: boolean) => void;
  /** Les sections masquées sous « Tous les postes », gardées sur l'appareil. */
  masquees: Masquee[];
  masquer: (m: Masquee) => void;
  demasquer: (cle: string, id: string) => void;
};

export const usePostes = create<Etat>((set, get) => ({
  tous: pref<boolean>("tous", false),
  sondes: {},
  postes: {},
  comptes: {},
  choisirTous: (on) => {
    keep("tous", on);
    set({ tous: on });
  },
  masquees: pref<Masquee[]>("masquees", []),
  masquer: (m) => {
    const masquees = masquer(get().masquees, m);
    keep("masquees", masquees);
    set({ masquees });
  },
  demasquer: (cle, id) => {
    const masquees = demasquer(get().masquees, cle, id);
    keep("masquees", masquees);
    set({ masquees });
  },
}));

/** La vue « Tous » est à l'écran : choisie, avec au moins un poste distant. */
export function useVueTous(): boolean {
  const tous = usePostes((s) => s.tous);
  const distants = useStore((s) => s.remoteHosts.length > 0);
  return tous && distants;
}

/** Affiche ce poste seul. */
export function choisirPoste(id: string | null): void {
  usePostes.getState().choisirTous(false);
  void useStore.getState().switchHost(id);
}

// ── le lien avec un poste ──
const PING_MS = 10_000;
const SILENCE_MS = 25_000;
const LECTURE_MS = 15_000;
const REPONSE_MS = 5000;

class Refus extends Error {
  readonly cause: CausePoste;
  constructor(message: string, cause: CausePoste) {
    super(message);
    this.cause = cause;
  }
}

async function demander<T>(cle: string, chemin: `/api/${string}`, init: RequestInit = {}): Promise<T> {
  const r = await fetch(urlPoste(cle, chemin), { credentials: "same-origin", ...init, headers: init.body !== undefined ? { "content-type": "application/json" } : {} });
  // 401 : la connexion de cet écran à CE service (un poste distant qui refuse le dit autrement).
  if (r.status === 401) {
    useStore.setState({ authed: false });
    throw new Refus("connexion requise", "autre");
  }
  const corps = await r.json().catch(() => ({}));
  if (!r.ok) throw new Refus((corps as { error?: string }).error ?? "erreur " + r.status, lireCause((corps as { cause?: unknown }).cause));
  return corps as T;
}

const changer = (cle: string, f: (p: Poste) => Poste) =>
  usePostes.setState((st) => {
    const avant = st.postes[cle];
    if (!avant) return st;
    const apres = f(avant);
    return apres === avant ? st : { postes: { ...st.postes, [cle]: apres } };
  });

class Lien {
  private ws: WebSocket | null = null;
  private retour: ReturnType<typeof setTimeout> | undefined;
  private battement: ReturnType<typeof setInterval> | undefined;
  private essais = 0;
  /** Lectures manquées de suite. */
  private rates = 0;
  private couper: (() => void) | null = null;
  /** La dernière nouvelle reçue du poste. */
  private vu: number | null = null;
  /** Une lecture ou un fil remplacé ne dit plus rien. */
  private tour = 0;
  private comptesEnLecture = false;
  readonly cle: string;
  constructor(cle: string) {
    this.cle = cle;
    void this.lire();
  }

  fermer(): void {
    this.tour++;
    clearTimeout(this.retour);
    clearInterval(this.battement);
    this.ws?.close();
    this.ws = null;
  }

  reessayer(): void {
    this.fermer();
    this.essais = 0;
    void this.lire();
  }

  /** De retour sur la page : ce fil mène-t-il encore quelque part ? */
  verifier(): void {
    const sock = this.ws;
    if (sock?.readyState !== WebSocket.OPEN) return this.reessayer();
    const depuis = Date.now();
    sock.send(JSON.stringify({ type: "ping" }));
    setTimeout(() => this.ws === sock && (this.vu ?? 0) < depuis && this.reessayer(), REPONSE_MS);
  }

  private plusTard(): void {
    clearTimeout(this.retour);
    this.retour = setTimeout(() => void this.lire(), Math.min(8000, 400 * 2 ** this.essais++));
  }

  private async lire(): Promise<void> {
    const tour = ++this.tour;
    try {
      const b = await demander<{ sessions: SessionSummary[]; sections?: Section[]; projects: Project[] }>(this.cle, "/api/bootstrap", { signal: AbortSignal.timeout(LECTURE_MS) });
      if (tour !== this.tour) return;
      this.vu = Date.now();
      this.rates = 0;
      revenuDeMaj(this.cle);
      changer(this.cle, () => ({ sessions: Object.fromEntries(b.sessions.map((s) => [s.id, s])), sections: b.sections ?? [], projects: b.projects, lues: true, panne: null }));
      noter(b.sessions);
      this.brancher(tour);
      void this.lireComptes(tour);
    } catch (e) {
      if (tour !== this.tour) return;
      const cause = e instanceof Refus ? e.cause : "injoignable";
      // Un raté d'un instant, ou juste au retour sur la page, n'est pas une panne : on réessaie avant de la dire.
      const incertain = passagere(cause) && (++this.rates < 2 || vientDeRevenir());
      if (!incertain) changer(this.cle, (p) => ({ ...p, panne: { cause, detail: (e as Error).message, depuis: this.vu } }));
      if (useStore.getState().authed) this.plusTard();
    }
  }

  private brancher(tour: number): void {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const sock = new WebSocket(`${proto}//${location.host}${this.cle === ICI ? "/ws" : `/ws/host/${encodeURIComponent(this.cle)}`}`);
    this.ws = sock;
    let dernier = Date.now();
    const ping = () => sock.readyState === WebSocket.OPEN && sock.send(JSON.stringify({ type: "ping" }));
    sock.onopen = () => {
      ping();
      clearInterval(this.battement);
      // Un poste qui s'endort ne ferme rien : son silence le dit.
      this.battement = setInterval(() => (Date.now() - dernier > SILENCE_MS ? coupe() : void ping()), PING_MS);
    };
    sock.onmessage = (e) => {
      if (tour !== this.tour) return;
      dernier = this.vu = Date.now();
      this.essais = 0;
      const m = JSON.parse(String(e.data)) as ServerMessage;
      const connue = m.type !== "session" || Boolean(usePostes.getState().postes[this.cle]?.sessions[m.session.id]);
      changer(this.cle, (p) => appliquer(p, m));
      if (m.type === "arret") annoncerMaj(m.relais ? ICI : this.cle);
      if (m.type === "session") noter([m.session]);
      else if (m.type === "sessions") noter(m.sessions);
      // Un compte ajouté là-bas depuis la lecture.
      if (m.type === "session" && m.session.accountId && !usePostes.getState().comptes[this.cle]?.some((c) => c.id === m.session.accountId)) void this.lireComptes(tour);
      // Un agent neuf peut vivre dans un dossier neuf : on relit les projets, sans quoi il n'aurait pas son nom.
      if (!connue) void this.relireProjets(tour);
    };
    const coupe = () => {
      if (tour !== this.tour || this.ws !== sock) return;
      this.ws = null; // un fil mort peut mettre des minutes à se dire fermé : on ne l'attend pas
      sock.close();
      clearInterval(this.battement);
      // La relecture dira s'il répond encore : une coupure d'un instant ne montre pas de panne.
      this.plusTard();
    };
    sock.onclose = coupe;
    this.couper = coupe;
  }

  private async lireComptes(tour: number): Promise<void> {
    if (this.comptesEnLecture) return;
    this.comptesEnLecture = true;
    try {
      const { profiles } = await demander<AccountProfilesView>(this.cle, "/api/account-profiles", { signal: AbortSignal.timeout(LECTURE_MS) });
      if (tour === this.tour) usePostes.setState((s) => ({ comptes: { ...s.comptes, [this.cle]: profiles } }));
    } catch {
      this.couper?.(); // le fil se refait, et dira la panne s'il y en a une
    } finally {
      this.comptesEnLecture = false;
    }
  }

  private async relireProjets(tour: number): Promise<void> {
    try {
      const b = await demander<{ projects: Project[] }>(this.cle, "/api/bootstrap", { signal: AbortSignal.timeout(LECTURE_MS) });
      if (tour === this.tour) changer(this.cle, (p) => ({ ...p, projects: b.projects }));
    } catch {
      this.couper?.(); // le fil se refait, et dira la panne s'il y en a une
    }
  }
}

const liens = new Map<string, Lien>();

/** Ouvre et ferme les liens d'après ce qui est à l'écran : un par poste pendant « Tous », aucun sinon. */
function accorder(): void {
  const st = useStore.getState();
  const actif = st.authed && usePostes.getState().tous && st.remoteHosts.length > 0;
  const voulus = actif ? [ICI, ...st.remoteHosts.map((h) => h.id)] : [];
  for (const [cle, lien] of liens) {
    if (voulus.includes(cle)) continue;
    lien.fermer();
    liens.delete(cle);
    usePostes.setState((s) => {
      const { [cle]: _parti, ...postes } = s.postes;
      return { postes };
    });
  }
  for (const cle of voulus) {
    if (liens.has(cle)) continue;
    // Le poste affiché est déjà lu : son bloc paraît plein, sans attendre la relecture.
    const lu = cle === (st.activeHostId ?? ICI) && st.sessionsLues;
    usePostes.setState((s) => ({ postes: { ...s.postes, [cle]: lu ? { sessions: st.sessions, sections: st.sections, projects: st.projects, lues: true, panne: null } : posteVide() } }));
    liens.set(cle, new Lien(cle));
  }
}

useStore.subscribe((st, avant) => {
  if (st.authed !== avant.authed || st.remoteHosts !== avant.remoteHosts) accorder();
  // Ajouté, renommé ou retiré ici : le poste affiché est le premier à le savoir.
  const profils = st.accountProfiles?.profiles;
  if (profils && profils !== avant.accountProfiles?.profiles) usePostes.setState((s) => ({ comptes: { ...s.comptes, [st.activeHostId ?? ICI]: profils } }));
});
usePostes.subscribe((st, avant) => st.tous !== avant.tous && accorder());
accorder();

// ── qui répond, parmi les postes qu'on n'affiche pas ──
const SONDE_MS = 60_000;
const RELANCE_MS = 4000;
const enSonde = new Set<string>();

async function sonderUn(cle: string): Promise<void> {
  if (enSonde.has(cle)) return;
  enSonde.add(cle);
  const lire = () => demander(cle, "/api/sections", { signal: AbortSignal.timeout(LECTURE_MS) }).then((): LienPoste => "relie", (e: unknown) => lienRefus(e instanceof Refus ? e.cause : "injoignable"));
  try {
    let lien = await lire();
    // Un raté d'un instant n'est pas une panne : on ne la dit qu'au second, et pas au moment où l'on revient.
    for (let i = 0; lien === "muet" && usePostes.getState().sondes[cle] !== "muet" && (i < 1 || vientDeRevenir()); i++) {
      if (document.visibilityState === "hidden") return; // personne ne regarde : le retour redemandera
      await new Promise((r) => setTimeout(r, RELANCE_MS));
      lien = await lire();
    }
    usePostes.setState((s) => ({ sondes: { ...s.sondes, [cle]: lien } }));
  } finally {
    enSonde.delete(cle);
  }
}

surRetour(() => {
  for (const l of liens.values()) l.verifier();
});

/** Demande des nouvelles des postes dont aucun fil n'en donne. */
export function sonder(): void {
  const st = useStore.getState();
  if (!st.authed || document.visibilityState === "hidden") return;
  for (const h of st.remoteHosts) if (h.id !== st.activeHostId && !liens.has(h.id)) void sonderUn(h.id);
}

/** Tant que la ligne des postes est à l'écran : une sonde par minute, et une au retour sur la page. */
export function useSonde(): void {
  const hotes = useStore((s) => s.remoteHosts);
  const actif = useStore((s) => s.activeHostId);
  const tous = usePostes((s) => s.tous);
  useEffect(() => {
    if (!hotes.length) return;
    sonder();
    const t = setInterval(sonder, SONDE_MS);
    document.addEventListener("visibilitychange", sonder);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", sonder);
    };
  }, [hotes, actif, tous]);
}

/** Le lien de chaque poste distant. */
export function useLiens(): Record<string, LienPoste> {
  const { remoteHosts, activeHostId, poste, connected, causeFil } = usePick("remoteHosts", "activeHostId", "poste", "connected", "causeFil");
  const { postes, sondes } = usePostes();
  const coupure = useCoupure((s) => s.coupure);
  const reseau = useReseau((r) => r.etat?.phase ?? null);
  return Object.fromEntries(
    remoteHosts.map((h) => [h.id, lienPoste({ affiche: h.id === activeHostId ? { poste, reseau, connecte: connected, coupe: causeFil !== null && coupure === "panne" } : null, bloc: postes[h.id], sonde: sondes[h.id] })]),
  );
}

export function reessayer(cle: string): void {
  liens.get(cle)?.reessayer();
  const st = useStore.getState();
  if (cle === (st.activeHostId ?? ICI) && st.poste) void st.boot();
}

/** Ouvre un agent sur son poste : on y passe d'abord, puis on le choisit. La bascule reste comme elle est. */
export async function ouvrir(cle: string, id: string): Promise<void> {
  const hote = cle === ICI ? null : cle;
  const st = useStore.getState();
  if (st.activeHostId !== hote) st.clearPick();
  const la = () => useStore.getState().activeHostId === hote;
  const choisir = () => la() && useStore.getState().sessions[id] && useStore.getState().activeId !== id && useStore.getState().select(id);
  const passage = st.switchHost(hote);
  choisir(); // son écran est déjà connu : la conversation s'ouvre dans le même dessin
  await passage;
  // Déjà en cours de lecture : on attend sa liste, ou son refus.
  if (la() && !useStore.getState().sessionsLues && useStore.getState().poste?.etat !== "refus") {
    await new Promise<void>((fini) => {
      const stop = useStore.subscribe((s) => (s.activeHostId !== hote || s.sessionsLues || s.poste?.etat === "refus") && (stop(), fini()));
    });
  }
  choisir();
}

/** Les gestes d'une ligne d'un poste qui n'est pas affiché : chacun le vise, lui. */
export function gestes(cle: string) {
  const dire = (e: unknown) => useStore.setState({ notice: (e as Error).message });
  const poser = async (id: string, patch: object): Promise<void> => {
    try {
      const s = await demander<SessionSummary>(cle, `/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
      changer(cle, (p) => appliquer(p, { type: "session", session: s }));
    } catch (e) {
      dire(e);
    }
  };
  return {
    renommer: (id: string, title: string) => void poser(id, { title }),
    epingler: (id: string, pinned: boolean) => void poser(id, { pinned }),
    archiver: (id: string, archived: boolean) => void poser(id, { archived }),
    ranger: (id: string, sectionId: string | null) => void poser(id, { sectionId }),
    detacher: (id: string) => void poser(id, { parentId: null }),
    supprimer: async (id: string): Promise<void> => {
      try {
        const fait = await demander<{ kept?: string | null }>(cle, `/api/sessions/${id}`, { method: "DELETE" });
        if (fait.kept) useStore.setState({ notice: `Session supprimée. Sa copie de travail reste sur le disque, elle porte des modifications non validées : ${fait.kept}` });
        changer(cle, (p) => {
          const { [id]: _partie, ...sessions } = p.sessions;
          return { ...p, sessions };
        });
      } catch (e) {
        dire(e);
      }
    },
    plier: async (section: Section): Promise<void> => {
      const poseur = (collapsed: boolean) => changer(cle, (p) => ({ ...p, sections: p.sections.map((x) => (x.id === section.id ? { ...x, collapsed } : x)) }));
      poseur(!section.collapsed);
      try {
        await demander(cle, `/api/sections/${section.id}`, { method: "PATCH", body: JSON.stringify({ collapsed: !section.collapsed }) });
      } catch (e) {
        poseur(section.collapsed);
        dire(e);
      }
    },
  };
}
export type Gestes = ReturnType<typeof gestes>;

/** Ce qui s'est dit, sur les postes qui ne sont pas affichés ; un poste muet n'est pas interrogé. */
export async function chercherAilleurs(cles: string[], q: string): Promise<{ cle: string; hits: SearchHit[]; partiel: boolean }[]> {
  return Promise.all(
    cles.map(async (cle) => {
      try {
        const r = await demander<{ hits: SearchHit[]; partiel?: boolean }>(cle, `/api/search?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(LECTURE_MS) });
        return { cle, hits: r.hits, partiel: r.partiel === true };
      } catch {
        // Sa recherche n'a pas répondu : la palette le dit, elle ne fait pas comme s'il n'y avait rien.
        return { cle, hits: [], partiel: true };
      }
    }),
  );
}

/** Pour la palette, sous « Tous » : les sessions des postes qui ne sont pas affichés, leur recherche, et le nom de celui qui l'est. */
export function usePalettePostes() {
  const tous = useVueTous();
  const postes = usePostes((s) => s.postes);
  const hotes = useStore((s) => s.remoteHosts);
  const actif = useStore((s) => s.activeHostId);
  const nomIci = useStore((s) => s.nomIci);
  return useMemo(() => {
    const autres = tous ? [{ id: ICI, name: nomIci }, ...hotes].filter((h) => h.id !== (actif ?? ICI)) : [];
    const cles = autres.filter((h) => !postes[h.id]?.panne).map((h) => h.id);
    return {
      /** Change quand la liste des postes à interroger change. */
      cle: cles.join(),
      ici: tous ? { nom: hotes.find((h) => h.id === actif)?.name ?? nomIci, distant: Boolean(actif) } : undefined,
      sessions: autres.flatMap((h) => Object.values(postes[h.id]?.sessions ?? {}).map((s) => ({ cle: h.id, nom: h.name, marque: { nom: h.name, distant: h.id !== ICI }, s }))).sort((a, b) => b.s.updatedAt - a.s.updatedAt),
      chercher: (q: string) => chercherAilleurs(cles, q),
    };
  }, [tous, postes, hotes, actif]);
}
