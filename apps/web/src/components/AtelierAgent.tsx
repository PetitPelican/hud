// La page d'un agent, dans l'Atelier (forme de Designer, lot 2) : ce qu'il sait, ses outils,
// comment il travaille, son état. Huit pages montraient chacune un morceau du même agent.
import { useEffect, useMemo, useState } from "react";
import type { AgentMemoryFile, AgentMemoryResponse, HarnaisAgentStatus, HarnaisInstructionFile, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { nomCourt, nomDocument, normPath, uniteDe } from "../lib/atelier.ts";
import { joindreFichier } from "../lib/brouillons.ts";
import { moteurAgent } from "../lib/moteurs.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { basculeChoix } from "../lib/sauvegarde.ts";
import { useStore, type PartieAgent } from "../lib/store.ts";
import { Bascule, Bloc, DISCRET, Ligne, Liste, ouvrirPage, Retour, Tete } from "./AtelierBase.tsx";
import { Fiche } from "./AtelierFiche.tsx";
import { Sheet } from "./Sheets.tsx";
import { Md } from "./Thread.tsx";

/** La session d'un agent : celle de son dossier, la plus récente. */
export function sessionDe(sessions: Record<string, SessionSummary>, cwd: string): SessionSummary | null {
  const c = normPath(cwd);
  return Object.values(sessions).filter((s) => !s.archived && s.kind !== "chat" && normPath(s.cwd) === c).sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
}

/** Ouvre la session d'un agent, ou lui en démarre une ; rend son identifiant. */
export async function ouvrirSession(a: { name: string; cwd: string }): Promise<string | null> {
  const st = useStore.getState();
  const s = sessionDe(st.sessions, a.cwd);
  if (s) {
    st.select(s.id);
    return s.id;
  }
  // Sans conversation : le moteur réglé pour lui, son rôle, ou les nouveaux agents ; sinon celui de la saisie.
  if (!useReglages.getState().etat) await useReglages.getState().lire();
  const etat = useReglages.getState().etat;
  const voulu = moteurAgent(etat, etat?.agents.find((x) => normPath(x.chemin) === normPath(a.cwd)) ?? null, null, st.draftProvider);
  const erreur = await st.openAgentSession(a.cwd, st.providers.some((p) => p.id === voulu && p.available) ? voulu : st.draftProvider, a.name);
  if (erreur) st.set({ notice: erreur });
  return erreur ? null : useStore.getState().activeId;
}

/** Ouvre la session d'un agent et y prépare le message : `ecrire` range le texte, la saisie le relit. Rien ne part. */
export async function ecrireA(a: { name: string; cwd: string }, ecrire: (id: string) => void): Promise<void> {
  const id = await ouvrirSession(a);
  if (!id) return;
  ecrire(id);
  useStore.getState().set({ joindre: { sessionId: id, n: Date.now() } });
}

/** Le résumé de ses consignes, d'où vient sa présentation. */
export function resumeConsignes(instructions: HarnaisInstructionFile[], cwd: string): string | undefined {
  const c = normPath(cwd) + "/claude.md";
  return instructions.find((i) => normPath(i.path) === c)?.summary;
}

export const PARTIES: Record<Exclude<PartieAgent, "outils">, { titre: string; groupe: AgentMemoryFile["group"]; vide: string }> = {
  consignes: { titre: "Ses consignes", groupe: "identity", vide: "Il n'a pas de consignes à lui." },
  retenu: { titre: "Ce qu'il a retenu", groupe: "fact", vide: "Il n'a encore rien retenu." },
  travail: { titre: "Son travail en cours", groupe: "mind", vide: "Rien de noté pour l'instant." },
  documents: { titre: "Ses documents", groupe: "docs", vide: "Aucun document." },
};

const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Les réglages de l'agent d'une session, sans la quitter : la même page que dans l'Atelier, en fenêtre. */
export function AgentSheet() {
  const vu = useStore((s) => s.reglagesAgent);
  const nom = useStore((s) => s.harnais?.agents.find((a) => vu && normPath(a.cwd) === normPath(vu.cwd)));
  const actif = useStore((s) => s.activeId);
  const [depart] = useState(actif);
  const fermer = () => useStore.getState().set({ sheet: null, reglagesAgent: null });
  useEffect(() => {
    if (!useStore.getState().harnais) void useStore.getState().loadHarnais();
  }, []);
  // Un geste de la page a ouvert une autre session : la fenêtre s'efface devant elle.
  useEffect(() => {
    if (actif !== depart) fermer();
  }, [actif, depart]);
  if (!vu) return null;
  return (
    <Sheet title={vu.partie ? "Réglages" : "Réglages de l'agent"} maxWidth="md:max-w-4xl" onClose={fermer}>
      {vu.partie && nom && <Retour vers="agent" nom={nomCourt(nom)} onClick={() => ouvrirPage("agent", { cwd: vu.cwd, partie: null })} className="md:hidden" />}
      <div className="pb-2 md:px-2">
        <PageAgent vu={vu} fenetre />
      </div>
    </Sheet>
  );
}

export function PageAgent({ vu, fenetre = false }: { vu: { cwd: string; partie: PartieAgent | null } | null; fenetre?: boolean }) {
  const harnais = useStore((s) => s.harnais);
  const agent = useMemo(() => harnais?.agents.find((a) => vu && normPath(a.cwd) === normPath(vu.cwd)) ?? null, [harnais, vu]);
  const cwd = agent?.cwd;
  const loadAgentMemory = useStore((s) => s.loadAgentMemory);
  const [memoire, setMemoire] = useState<AgentMemoryResponse | null>(null);
  useEffect(() => {
    if (!cwd) return;
    let vivant = true;
    setMemoire(null);
    void loadAgentMemory(cwd).then((r) => vivant && setMemoire(r));
    return () => {
      vivant = false;
    };
  }, [cwd, loadAgentMemory]);
  if (!agent || !vu) {
    return (
      <div>
        {!fenetre && <Tete titre="Agent" retour={<Retour vers="agents" />} />}
        <p className="py-8 text-sm text-muted">{!harnais ? "Lecture des agents…" : fenetre ? "Cette session travaille dans un dossier sans agent : ses réglages sont sous la saisie." : "Cet agent n'est plus sur ce poste."}</p>
      </div>
    );
  }
  if (vu.partie === "outils") return <ChoixOutils agent={agent} />;
  if (vu.partie) return <Lecture agent={agent} partie={vu.partie} memoire={memoire} />;
  return <Fiche agent={agent} memoire={memoire} fenetre={fenetre} />;
}

/** L'inventaire et les agents choisis, que « Sauvegarde » et la page d'un agent partagent. `relire` : à l'ouverture, même déjà lus. */
export function useCopie(relire = false) {
  const inventaire = useStore((s) => s.sauvegardeInventaire);
  const etat = useStore((s) => s.sauvegardeEtat);
  const choisirSauvegarde = useStore((s) => s.choisirSauvegarde);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    const st = useStore.getState();
    if (relire || !st.sauvegardeInventaire) void st.loadSauvegarde();
    void st.loadSauvegardeEtat().then((e) => "error" in e && setErreur(e.error));
  }, [relire]);
  const garder = async (choix: string[]) => {
    const e = await choisirSauvegarde(choix);
    setErreur("error" in e ? e.error : null);
  };
  const basculer = (cle: string) => {
    // L'état du moment, pas celui du dernier dessin : deux clics rapides se suivent sans se perdre.
    const e = useStore.getState().sauvegardeEtat;
    return e ? garder(basculeChoix(e.choix, cle)) : Promise.resolve();
  };
  return { inventaire, etat, erreur, garder, basculer };
}

export function CopieAgent({ agent }: { agent: HarnaisAgentStatus }) {
  const { inventaire, etat, erreur, basculer } = useCopie();
  const u = uniteDe(inventaire?.inventaire, agent.cwd);
  const cle = u?.unite.cle;
  const on = Boolean(cle && etat?.choix.includes(cle));
  const phrase =
    erreur ?? inventaire?.error
      ? (erreur ?? inventaire?.error)
      : !inventaire
        ? "Lecture…"
        : !u
          ? "Rien à copier pour lui."
          : u.unite.exclu_poste
            ? "Reste toujours sur ce poste."
            : !u.sienne
              ? `Suit son équipe : ${on ? "sa mémoire part avec chaque copie" : "elle n'est pas dans la copie"}.`
              : on
                ? "Sa mémoire part avec chaque copie."
                : "Sa mémoire ne part pas dans la copie.";
  return (
    <Ligne
      titre="Sauvegarde"
      phrase={phrase}
      apres={
        u?.sienne && cle && etat && !u.unite.exclu_poste ? (
          <Bascule nom={`Sauvegarder ${agent.name}`} on={on} onChange={() => void basculer(cle)} />
        ) : u && !u.sienne && !u.unite.exclu_poste ? (
          <button type="button" onClick={() => ouvrirPage("sauvegarde")} className={DISCRET}>
            Voir
          </button>
        ) : null
      }
    />
  );
}

function Lecture({ agent, partie, memoire }: { agent: HarnaisAgentStatus; partie: Exclude<PartieAgent, "outils">; memoire: AgentMemoryResponse | null }) {
  const p = PARTIES[partie];
  const fichiers = useMemo(() => memoire?.files.filter((f) => f.group === p.groupe) ?? [], [memoire, p.groupe]);
  // HUD n'écrit pas dans la mémoire d'un agent : c'est à lui de la tenir. On lui demande, le document déjà joint.
  const demander = (path: string) => ecrireA(agent, (id) => void joindreFichier(id, path));
  const retour = () => ouvrirPage("agent", { cwd: agent.cwd, partie: null });
  return (
    <div>
      <Tete titre={p.titre} phrase={`${nomCourt(agent)}. Pour changer un document, demande-le à l'agent : c'est lui qui le tient.`} retour={<Retour vers="agent" nom={nomCourt(agent)} onClick={retour} />} />
      {!memoire ? (
        <p className="py-8 text-sm text-muted">Lecture…</p>
      ) : !memoire.ok ? (
        <p role="alert" className="py-8 text-sm text-bad">
          {memoire.error ?? "Impossible de lire cet agent."}
        </p>
      ) : (
        <Lecteur documents={fichiers.map((f) => ({ path: f.path, titre: nomDocument(f), phrase: f.summary }))} vide={p.vide} geste={{ texte: "Demander un changement", fait: (path) => void demander(path) }} />
      )}
    </div>
  );
}

/** Une liste de documents, celui qu'on lit en dessous ou à côté. */
export function Lecteur({ documents, vide, geste }: { documents: { path: string; titre: string; phrase: string }[]; vide: string; geste?: { texte: string; fait: (path: string) => void } }) {
  const readHarnaisDoc = useStore((s) => s.readHarnaisDoc);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [doc, setDoc] = useState<{ path: string; texte: string; coupe: boolean; erreur: string | null } | null>(null);
  const ouvert = documents.find((d) => d.path === choisi) ?? documents[0] ?? null;
  const path = ouvert?.path;
  useEffect(() => {
    if (!path) return;
    let vivant = true;
    void readHarnaisDoc(path).then((r) => vivant && setDoc({ path, texte: r.content, coupe: r.truncated, erreur: r.ok ? null : (r.error ?? "Lecture impossible.") }));
    return () => {
      vivant = false;
    };
  }, [path, readHarnaisDoc]);
  if (!ouvert) return <p className="py-8 text-sm text-muted">{vide}</p>;
  const lu = doc?.path === ouvert.path ? doc : null;
  return (
    <div className={`mt-5 ${documents.length > 1 ? "grid items-start gap-[22px] lg:grid-cols-[260px_minmax(0,1fr)]" : ""}`}>
      {documents.length > 1 && (
        <nav aria-label="Documents" className="overflow-y-auto rounded-xl border border-line bg-raised p-1.5 max-lg:max-h-64 lg:max-h-[70vh]">
          {documents.map((d) => {
            const on = d.path === ouvert.path;
            return (
              <button key={d.path} type="button" title={d.path} onClick={() => setChoisi(d.path)} aria-current={on ? "true" : undefined} className={`flex min-h-11 w-full flex-col justify-center rounded-lg px-2.5 py-1 text-left ${on ? "bg-sel" : "hover:bg-hover"}`}>
                <span className="block truncate text-sm font-medium">{d.titre}</span>
                <span className="block truncate text-[12.5px] text-muted">{d.phrase}</span>
              </button>
            );
          })}
        </nav>
      )}
      <article className="min-w-0 rounded-xl border border-line bg-raised">
        <header className="flex min-h-11 flex-wrap items-center gap-3 border-b border-line px-3 py-1.5">
          <h2 title={ouvert.path} className="min-w-0 flex-1 truncate text-[15px] font-semibold">
            {ouvert.titre}
          </h2>
          {geste && (
            <button type="button" onClick={() => geste.fait(ouvert.path)} className={DISCRET}>
              {geste.texte}
            </button>
          )}
        </header>
        <div className="px-3 py-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
          {!lu ? (
            <p className="text-muted">Lecture…</p>
          ) : lu.erreur ? (
            <p role="alert" className="text-bad">
              {lu.erreur}
            </p>
          ) : (
            <>
              {lu.coupe && <p className="mb-3 text-[13px] text-accent-text">Document trop long : seul le début est montré.</p>}
              <Md text={lu.texte} />
            </>
          )}
        </div>
      </article>
    </div>
  );
}

/** Ses outils, choisis : chaque clic s'enregistre ; refusé, l'interrupteur revient où il était et la raison s'affiche. */
export function useOutils(agent: HarnaisAgentStatus) {
  const types = useStore((s) => s.harnais?.toolTypes) ?? [];
  const updateAgentTools = useStore((s) => s.updateAgentTools);
  const [actifs, setActifs] = useState<string[]>(() => {
    const refuses = new Set(agent.deniedTools);
    return types.filter((t) => !t.tools.every((x) => refuses.has(x))).map((t) => t.id);
  });
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const basculer = async (id: string) => {
    const avant = actifs;
    const apres = avant.includes(id) ? avant.filter((x) => x !== id) : [...avant, id];
    setActifs(apres);
    setErreur(null);
    setOccupe(true);
    const r = await updateAgentTools({ cwd: agent.cwd, enabledToolTypes: apres });
    setOccupe(false);
    if (r.ok) return;
    setActifs(avant);
    setErreur(r.error ?? "Impossible d'enregistrer ses outils.");
  };
  return { types, actifs, occupe, erreur, basculer };
}

function ChoixOutils({ agent }: { agent: HarnaisAgentStatus }) {
  const { types, actifs, occupe, erreur, basculer } = useOutils(agent);
  const retour = () => ouvrirPage("agent", { cwd: agent.cwd, partie: null });
  return (
    <div>
      <Tete
        titre="Ses outils"
        phrase={`${nomCourt(agent)}. Éteins ce dont il n'a pas besoin : moins il en a, plus il est rapide. Effet à sa prochaine session.`}
        retour={<Retour vers="agent" nom={nomCourt(agent)} onClick={retour} />}
      />
      {erreur && (
        <p role="alert" className="mt-3 text-sm text-bad">
          {erreur}
        </p>
      )}
      <Bloc>
        <Liste>
          {types.map((t) => (
            <Ligne
              key={t.id}
              titre={t.label}
              phrase={t.description}
              technique={`${t.tools.join(", ")} : environ ${t.estimatedTokens} jetons à chaque tour`}
              apres={
                <>
                  {t.estimatedTokens >= 6000 && <span className="text-[12.5px] text-muted">Ralentit l'agent</span>}
                  <Bascule nom={t.label} on={actifs.includes(t.id)} disabled={occupe} onChange={() => void basculer(t.id)} />
                </>
              }
            />
          ))}
        </Liste>
      </Bloc>
    </div>
  );
}
