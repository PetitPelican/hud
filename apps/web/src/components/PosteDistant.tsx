// Le poste distant choisi ne s'ouvre pas (ou pas encore) : son état, à la place de la page, la barre de gauche gardée.
// La page de connexion, elle, ne sert qu'à entrer dans le HUD qu'on ouvre (forme de Designer, 29/12/2026).
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { direPoste, PUBLIER } from "../lib/poste.ts";
import { usePick, useStore } from "../lib/store.ts";
import { coupureDeMaj, DIT_MAJ, useEnMaj } from "../lib/maj.ts";
import { adressePrivee, lireReseau, passerParReseau, useReseau } from "../lib/reseauPrive.ts";
import { OuverturePoste, PosteReseau } from "./PosteReseau.tsx";

export const PLEIN = "h-9 rounded-full bg-ink px-4 text-sm font-medium text-bg hover:opacity-90 disabled:opacity-40 max-md:h-12 max-md:w-full max-md:text-base";
export const CADRE = "h-9 rounded-full border border-line px-4 text-sm font-medium hover:bg-hover max-md:h-12 max-md:w-full max-md:text-base";

const Boutons = ({ children }: { children?: ReactNode }) => (
  <div className="mt-5 flex gap-2 max-md:flex-col md:flex-wrap">
    {children}
    <button type="button" onClick={() => void useStore.getState().switchHost(null)} className={CADRE}>
      Revenir en local
    </button>
  </div>
);

const Cadre = ({ children }: { children: ReactNode }) => (
  <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-6">
    <div className="w-full max-w-[400px] min-w-0">{children}</div>
  </div>
);

/** L'état du poste : son dessin, un titre, une phrase, ce qui s'y ajoute, puis les gestes. */
export const PagePoste = ({ titre, texte, children, boutons }: { titre: string; texte: string; children?: ReactNode; boutons?: ReactNode }) => (
  <Cadre>
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="text-muted">
      <path d="M4.5 4.5h15a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15V6a1.5 1.5 0 0 1 1.5-1.5zM9 20h6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    <div role="status">
      <h1 className="mt-4 text-[17px] leading-6 font-semibold [overflow-wrap:anywhere] max-md:text-xl">{titre}</h1>
      <p className="mt-1.5 text-sm leading-[21px] text-muted [overflow-wrap:anywhere] max-md:text-base max-md:leading-6">{texte}</p>
    </div>
    {children}
    {boutons && <div className="mt-5 flex gap-2 max-md:flex-col md:flex-wrap">{boutons}</div>}
  </Cadre>
);

export function PosteDistant() {
  const { poste, remoteHosts, activeHostId, sheet, boot, switchHost, changerAcces, set } = usePick("poste", "remoteHosts", "activeHostId", "sheet", "boot", "switchHost", "changerAcces", "set");
  const hote = remoteHosts.find((h) => h.id === activeHostId);
  const nom = hote?.name ?? "Le poste distant";
  const reseau = useReseau((s) => s.etat);
  const maj = useEnMaj(activeHostId);
  const [jeton, setJeton] = useState("");
  const [refuse, setRefuse] = useState(false);
  const [occupe, setOccupe] = useState(false);
  // Une connexion d'un instant ne se dit pas.
  const [dire, setDire] = useState(false);
  const rouvert = useRef(false);
  const plein = useRef<HTMLButtonElement | null>(null);
  // Le bouton reçoit la main tout seul : son anneau ne se montre qu'à qui se sert du clavier.
  const [clavier, setClavier] = useState(false);
  useEffect(() => {
    const k = () => setClavier(true);
    window.addEventListener("keydown", k, { once: true });
    return () => window.removeEventListener("keydown", k);
  }, []);
  const attend = poste?.etat === "connexion";
  const cause = poste?.etat === "refus" ? poste.cause : null;
  useEffect(() => {
    if (!attend) return setDire(false);
    const t = setTimeout(() => setDire(true), 300);
    return () => clearTimeout(t);
  }, [attend]);
  // Entrée fait le geste du bouton plein.
  // De quoi reconnaître un réseau privé éteint derrière un poste qui ne répond pas.
  useEffect(() => {
    if (cause === "injoignable") void lireReseau();
  }, [cause]);
  useEffect(() => plein.current?.focus({ preventScroll: true }), [cause]);
  useEffect(() => {
    if (sheet) return; // une fenêtre ouverte garde son Échap
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      void switchHost(null);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [sheet, switchHost]);

  const cadre = (children: ReactNode) => <Cadre>{children}</Cadre>;
  if (!poste || !activeHostId) return null;
  if (poste.etat === "connexion" && rouvert.current) return <OuverturePoste nom={nom} />;
  if (poste.etat === "connexion")
    return cadre(
      dire && (
        <>
          <p role="status" className="flex items-center gap-2.5 text-sm text-muted [overflow-wrap:anywhere] max-md:text-base">
            <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-[1.5px] border-line border-t-ink motion-reduce:animate-none" aria-hidden />
            Connexion à {nom}…
          </p>
          <Boutons />
        </>
      ),
    );

  // Une adresse du réseau privé qui ne répond pas, ce réseau éteint : la cause est là, même si le poste n'est pas réglé pour y passer.
  const horsReglage = poste.cause === "injoignable" && hote !== undefined && !hote.reseauPrive && adressePrivee(hote.url) && reseau?.plateforme === "windows" && reseau.phase !== "installe";
  const reseauEteint = poste.cause === "reseau-eteint" || horsReglage;
  if (reseauEteint) return <PosteReseau nom={nom} avant={horsReglage ? () => passerParReseau(activeHostId, true) : undefined} rouvert={rouvert} />;
  const { titre, texte } = maj && coupureDeMaj(poste.cause) ? { titre: DIT_MAJ, texte: "" } : direPoste(poste.cause, nom, poste.detail);
  const connecter = async (e: FormEvent) => {
    e.preventDefault();
    if (!jeton.trim() || occupe) return;
    setOccupe(true);
    const r = await changerAcces(activeHostId, { token: jeton.trim() });
    setOccupe(false);
    if (r.ok) return void boot();
    if (r.cause === "jeton") return setRefuse(true);
    // Le poste s'est éteint entre-temps, par exemple : c'est un autre état, dit comme tel.
    if (useStore.getState().activeHostId === activeHostId) set({ poste: { etat: "refus", cause: r.cause, detail: r.error } });
  };
  return cadre(
    <>
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="text-muted">
        <path d="M4.5 4.5h15a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15V6a1.5 1.5 0 0 1 1.5-1.5zM9 20h6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <h1 className="mt-4 text-[17px] leading-6 font-semibold [overflow-wrap:anywhere] max-md:text-xl">{titre}</h1>
      <p className="mt-1.5 text-sm leading-[21px] text-muted [overflow-wrap:anywhere] max-md:text-base max-md:leading-6">{poste.cause === "non-publie" ? texte.replace(PUBLIER, "").trimEnd() : texte}</p>
      {poste.cause === "non-publie" && !maj && <code className="mt-3 block rounded-[10px] border border-line bg-raised px-3 py-2 font-mono text-[13px] [overflow-wrap:anywhere] select-all">{PUBLIER}</code>}
      {poste.cause === "jeton" ? (
        <form onSubmit={(e) => void connecter(e)}>
          <input
            type="password"
            autoFocus
            autoComplete="off"
            value={jeton}
            onChange={(e) => (setJeton(e.target.value), setRefuse(false))}
            placeholder={`Jeton de ${nom}`}
            aria-label={`Jeton de ${nom}`}
            aria-invalid={refuse}
            aria-describedby={refuse ? "poste-refus" : undefined}
            className={`mt-4 h-10 w-full rounded-[10px] border bg-raised px-3 text-sm outline-none max-md:h-12 max-md:text-base ${refuse ? "border-bad" : "border-line focus:border-muted"}`}
          />
          {refuse && (
            <p id="poste-refus" role="alert" className="mt-2 text-[13px] text-bad [overflow-wrap:anywhere] max-md:text-sm">
              {nom} refuse aussi ce jeton.
            </p>
          )}
          <Boutons>
            <button disabled={!jeton.trim() || occupe} className={PLEIN}>
              {occupe ? "Connexion…" : "Se connecter"}
            </button>
          </Boutons>
        </form>
      ) : (
        <>
          {(poste.cause === "injoignable" || poste.cause === "hors-ligne" || poste.cause === "non-publie" || poste.cause === "muet") && hote && <p className="mt-2 text-[13px] text-muted [overflow-wrap:anywhere] max-md:text-sm">{hote.url}</p>}
          <Boutons>
            {poste.cause === "acces" ? (
              <button ref={plein} type="button" onClick={() => set({ sheet: "settings_remote", modifierPoste: activeHostId })} className={`${PLEIN} ${clavier ? "" : "sans-contour"}`}>
                Modifier ce poste
              </button>
            ) : (
              <button ref={plein} type="button" onClick={() => void boot()} className={`${PLEIN} ${clavier ? "" : "sans-contour"}`}>
                Réessayer
              </button>
            )}
          </Boutons>
        </>
      )}
    </>,
  );
}
