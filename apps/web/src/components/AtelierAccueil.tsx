// L'accueil de l'Atelier (forme de Designer) : ce qui attend un geste en cartes, les agents au travail avec leur
// étape, et ce qu'on peut faire ici. Au téléphone, c'est le sommaire : les entrées y sont en tuiles.
import { LignePostes } from "./LignePostes.tsx";
import { PAGES, aideDe, attendUnClic, etatAgent, groupesAgents, nomCourt, normPath, SOMMAIRE, type Entree, type Point } from "../lib/atelier.ts";
import { useStore } from "../lib/store.ts";
import { sessionDe } from "./AtelierAgent.tsx";
import { ouvrirPage, useGeste } from "./AtelierBase.tsx";
import { useAFaire, useIndicateurs } from "./AtelierPage.tsx";
import { useVersionsFraiches } from "./AtelierTaches.tsx";
import { Avatar, Picto, type NomPicto } from "./AtelierVisuel.tsx";

const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** `tuile` : au téléphone, une tuile de l'accueil le dit déjà. */
const GESTES: { titre: string; picto: NomPicto; tuile?: boolean; fait: () => void }[] = [
  { titre: "Créer un agent", picto: "plus", fait: () => useStore.getState().set({ sheet: "create_agent" }) },
  { titre: "Changer ce qu'un agent sait", picto: "livre", tuile: true, fait: () => ouvrirPage("choisir-savoir") },
  { titre: "Donner un outil à un agent", picto: "outils", fait: () => ouvrirPage("choisir-outils") },
  { titre: "Choisir un modèle", picto: "modeles", tuile: true, fait: () => ouvrirPage("modeles") },
];

const TUILE: Partial<Record<Entree, NomPicto>> = { agents: "agents", outils: "outils", modeles: "modeles", consommation: "consommation", sauvegarde: "sauvegarde", entretien: "entretien", avance: "avance" };

/** Le dessin d'une carte : l'agent qui attend, sinon le sujet du geste. */
function Dessin({ p }: { p: Point }) {
  const fait = p.geste?.fait;
  const session = useStore((s) => (fait?.quoi === "session" ? s.sessions[fait.id] : undefined));
  const agent = useStore((s) => (session ? s.harnais?.agents.find((a) => normPath(a.cwd) === normPath(session.cwd)) : undefined));
  if (session) return <Avatar nom={agent ? nomCourt(agent) : session.title} ton="accent" parcours={agent?.parcours} taille={26} />;
  const cle = p.cle;
  const picto: NomPicto = cle.startsWith("maj:") ? "maj" : cle === "copie" ? "sauvegarde" : "entretien";
  return (
    <span className={`atv-pic ${p.ton === "bad" ? "bad" : p.ton === "accent" ? "acc" : p.ton === "fait" ? "ok" : ""}`}>
      <Picto nom={picto} />
    </span>
  );
}

function Carte({ p }: { p: Point }) {
  const { dit, bouton } = useGeste(p, true);
  return (
    <div className="atv-rang atv-afr" title={p.technique} data-point={p.cle}>
      <Dessin p={p} />
      <h3>{p.titre}</h3>
      <p>
        {p.phrase}
        {dit && <span className="block text-bad">{dit}</span>}
      </p>
      {bouton && <span className="atv-geste flex flex-col">{bouton}</span>}
    </div>
  );
}

function EnCeMoment() {
  const harnais = useStore((s) => s.harnais);
  const sessions = useStore((s) => s.sessions);
  const agents = groupesAgents(harnais?.agents ?? []).flatMap((g) => g.liste).map((a) => ({ a, ton: etatAgent(sessionDe(sessions, a.cwd)).ton }));
  const travail = agents.filter((x) => x.ton === "ok");
  const repos = agents.filter((x) => x.ton === "muted");
  if (!travail.length && !repos.length) return null;
  const voir = (cwd: string) => ouvrirPage("agent", { cwd, partie: null });
  return (
    <section className="atv-bl">
      <h2 className="atv-h2">En ce moment</h2>
      <div className="atv-liste atv-poste">
        {travail.map(({ a, ton }) => {
          const p = a.parcours && a.parcours.total > 0 ? a.parcours : null;
          return (
            <button key={a.cwd} type="button" onClick={() => voir(a.cwd)} className="atv-rang atv-po">
              <Avatar nom={nomCourt(a)} ton={ton} parcours={a.parcours} taille={26} />
              <div>
                <h3>{nomCourt(a)}</h3>
                <p>{p?.current ?? "Au travail"}</p>
                {p && p.done < p.total && (
                  <p className="tabular-nums">
                    Étape {p.done + 1} sur {p.total}
                  </p>
                )}
              </div>
            </button>
          );
        })}
        {repos.length > 0 && (
          <div className="atv-rang atv-repos">
            <div>
              {repos.map(({ a, ton }) => (
                <button key={a.cwd} type="button" onClick={() => voir(a.cwd)} aria-label={`Ouvrir ${nomCourt(a)}`} title={nomCourt(a)} className="rounded-full">
                  <Avatar nom={nomCourt(a)} ton={ton} parcours={a.parcours} taille={26} />
                </button>
              ))}
            </div>
            <span className="text-[13px] text-muted">{repos.length} au repos</span>
          </div>
        )}
      </div>
    </section>
  );
}

export function Accueil({ maintenant }: { maintenant: number }) {
  useVersionsFraiches();
  const { points, lu, connu, calme } = useAFaire(maintenant);
  const indicateurs = useIndicateurs(maintenant);
  const harnais = useStore((s) => s.harnais);
  const sessions = useStore((s) => s.sessions);
  const travail = groupesAgents(harnais?.agents ?? []).flatMap((g) => g.liste).filter((a) => etatAgent(sessionDe(sessions, a.cwd)).ton === "ok").length;
  const n = points.filter(attendUnClic).length;
  return (
    <div>
      <header>
        <h1 className="text-[20px] font-semibold tracking-[-0.015em] max-md:text-[24px]">
          <span className="md:hidden">Atelier</span>
          <span className="max-md:hidden">{PAGES.accueil.titre}</span>
        </h1>
        <LignePostes tous={false} className="-mx-2.5 md:hidden" />
        {harnais && lu && <p className="text-sm text-muted">{`${n ? `${pl(n, "chose")} à faire` : "Rien ne t'attend"}, ${pl(travail, "agent")} au travail.`}</p>}
      </header>
      <section className="atv-bl">
        <h2 className="atv-h2">À faire</h2>
        {points.length ? (
          <div className="atv-liste atv-af" inert={!lu}>
            {points.map((p) => (
              <Carte key={p.cle} p={p} />
            ))}
          </div>
        ) : (
          <div className={"atv-ca atv-rien"}>
            {connu && (
              <span className="atv-pic ok">
                <Picto nom="ok" />
              </span>
            )}
            <b className="font-medium">{!connu ? "Lecture de l'atelier…" : calme ? "Rien à faire. Tout est à jour." : "Rien à faire."}</b>
          </div>
        )}
      </section>
      <EnCeMoment />
      <section className="atv-bl atv-tuiles">
        {SOMMAIRE.filter((x) => x.id !== "accueil").map((x) => (
          <button key={x.id} type="button" data-aide={aideDe(x.id)} onClick={() => ouvrirPage(x.id)} className="atv-ca">
            <span className="flex min-h-[22px] w-full items-center justify-between">
              <Picto nom={TUILE[x.id]!} taille={18} />
              {indicateurs[x.id]}
            </span>
            <span>
              <span className="block text-[15px] font-medium">{PAGES[x.id].titre}</span>
              <span className="block text-[12.5px] leading-snug text-muted">{x.mot}</span>
            </span>
          </button>
        ))}
      </section>
      <section className="atv-bl">
        <h2 className="atv-h2">Que veux-tu faire ?</h2>
        <div className="atv-ge">
          {GESTES.map((g) => (
            <button key={g.titre} type="button" onClick={g.fait} className={g.tuile ? "max-md:hidden" : undefined}>
              <span className="atv-pic">
                <Picto nom={g.picto} />
              </span>
              {g.titre}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
