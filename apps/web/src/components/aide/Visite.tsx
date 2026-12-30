// « Montre-le-moi » : le vrai élément s'éclaire et la personne clique elle-même ; le code ne clique jamais à
// sa place. Absent de l'écran : son nom et où le trouver.
import { useEffect, useRef, useState } from "react";
import { useClicDehors } from "../../lib/clic-dehors.ts";
import { useAide } from "../../lib/aide.ts";
import { apresClic, etapeVisible } from "../../lib/aide-montrer.ts";
import { useStore } from "../../lib/store.ts";
import { D, Trait } from "./icones.tsx";
import "./visite.css";

/** Ceux qui portent l'identifiant et s'affichent : un même élément existe parfois en version large et étroite. */
const porteurs = (id: string): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>(`[data-aide="${id}"]`)].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !e.closest("[inert]") && e.checkVisibility({ visibilityProperty: true });
  });

/** Son milieu est à l'écran et rien ne le recouvre ; la note de la visite ne compte pas. */
const degage = (e: HTMLElement): boolean => {
  const r = e.getBoundingClientRect();
  const dessus = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((x) => !x.closest(".ad-bulle"));
  return Boolean(dessus && (e === dessus || e.contains(dessus)));
};

const porteur = (id: string): HTMLElement | null => porteurs(id).find(degage) ?? null;

/** Hors de la fenêtre, ou d'une zone qui défile : on l'y ramène. Un voile ou un panneau par-dessus n'en est pas. */
const horsVue = (e: HTMLElement): boolean => {
  const r = e.getBoundingClientRect();
  if (r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth) return true;
  for (let z = e.parentElement; z; z = z.parentElement) {
    if (z.scrollHeight <= z.clientHeight || !/auto|scroll/.test(getComputedStyle(z).overflowY)) continue;
    const c = z.getBoundingClientRect();
    if (r.top < c.top - 1 || r.bottom > c.bottom + 1) return true;
  }
  return false;
};

/** Au téléphone, ces onglets sont cachés dans une conversation : ils se montrent depuis la liste. */
const DANS_LA_LISTE = new Set(["atelier", "conversations"]);

const avancer = (i: number | null) => useAide.setState((a) => ({ visite: i === null || !a.visite ? null : { ...a.visite, i } }));

export function Visite() {
  const visite = useAide((a) => a.visite);
  const [boite, setBoite] = useState<DOMRect | null>(null);
  const etape = visite?.etapes[visite.i];
  const bulle = useRef<HTMLDivElement>(null);
  // « Tu y es » n'attend aucun clic : à côté, elle se ferme. En chemin, la personne clique justement ailleurs.
  useClicDehors(Boolean(visite?.arrive), () => [bulle.current], () => avancer(null));

  useEffect(() => {
    if (!visite || !etape) return setBoite(null);
    if (visite.arrive) {
      setBoite(null);
      const fermer = (ev: KeyboardEvent) => ev.key === "Escape" && (ev.stopPropagation(), avancer(null));
      window.addEventListener("keydown", fermer, true);
      return () => window.removeEventListener("keydown", fermer, true);
    }
    // La place se relit à chaque image : page changée, défilement, contenu arrivé après coup qui pousse
    // l'élément. Tant que c'est l'écran qui bouge, on le ramène en vue ; dès que la personne défile, on la laisse.
    let libre = false;
    let ramene = "";
    let image = 0;
    let aLaListe = DANS_LA_LISTE.has(etape.id) && window.innerWidth < 768;
    const suivre = () => {
      image = requestAnimationFrame(suivre);
      const k = etapeVisible(visite.etapes, visite.i, (id) => Boolean(porteur(id)));
      if (k !== visite.i) return avancer(k);
      let e = porteur(etape.id);
      // Une fois : la liste s'ouvre, et la personne touche l'onglet elle-même.
      if (aLaListe && !e && !porteurs(etape.id).length) useStore.getState().set({ sidebar: true });
      aLaListe = false;
      const cache = e ? null : (porteurs(etape.id).find(horsVue) ?? null);
      const cible = e && horsVue(e) ? e : cache;
      if (cible && !libre) {
        const r = cible.getBoundingClientRect();
        const ou = `${Math.round(r.left)},${Math.round(r.top)}`;
        if (ou !== ramene) ((ramene = ou), cible.scrollIntoView({ block: "center", inline: "nearest" }));
        e = porteur(etape.id);
      }
      const r = e?.getBoundingClientRect() ?? null;
      setBoite((avant) => (avant?.x === r?.x && avant?.y === r?.y && avant?.width === r?.width && avant?.height === r?.height ? avant : r));
    };
    suivre();
    const lacher = () => (libre = true);
    window.addEventListener("wheel", lacher, { capture: true, passive: true });
    window.addEventListener("touchmove", lacher, { capture: true, passive: true });
    const clic = (ev: MouseEvent) => {
      if ((ev.target as Element | null)?.closest?.(`[data-aide="${etape.id}"]`)) setTimeout(() => avancer(apresClic(visite.etapes, visite.i)), 0);
    };
    const touche = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.stopPropagation();
      avancer(null);
    };
    document.addEventListener("click", clic, true);
    window.addEventListener("keydown", touche, true);
    return () => {
      cancelAnimationFrame(image);
      window.removeEventListener("wheel", lacher, true);
      window.removeEventListener("touchmove", lacher, true);
      document.removeEventListener("click", clic, true);
      window.removeEventListener("keydown", touche, true);
    };
  }, [visite, etape]);

  if (!visite || !etape) return null;
  // La note se pose au-dessus de l'élément, sinon dessous, sans sortir de l'écran.
  const large = 308;
  const place = boite ? { left: Math.max(10, Math.min(boite.right - large, window.innerWidth - large - 10)), ...(boite.top > 200 ? { bottom: window.innerHeight - boite.top + 14 } : { top: Math.min(boite.bottom + 14, window.innerHeight - 230) }) } : undefined;
  return (
    <>
      {boite && <div className="ad-lum" data-lumiere={etape.id} style={{ left: boite.left - 4, top: boite.top - 4, width: boite.width + 8, height: boite.height + 8 }} />}
      <div ref={bulle} className={`ad-bulle ${place ? "" : "libre"}`} style={place} role="status">
        <div className="h">
          <b>{boite ? "Clique ici" : visite.arrive ? "Tu y es" : etape.nom}</b>
          <button type="button" onClick={() => avancer(null)} aria-label="Arrêter de montrer">
            <Trait d={D.non} />
          </button>
        </div>
        {!boite && !visite.arrive && <p data-absent={etape.id}>Il n'est pas à l'écran : {etape.ou}.</p>}
        <p>{visite.arrive ? `La page « ${etape.nom} » est déjà ouverte.` : etape.phrase}</p>
        <div className="pied">
          <button type="button" data-retour onClick={() => useAide.getState().revenir()}>
            <Trait d={D.gauche} size={14} />
            Retour au guide
          </button>
          {visite.etapes.length > 1 && !visite.arrive && (
            <small>
              Étape {visite.i + 1} sur {visite.etapes.length}
            </small>
          )}
        </div>
      </div>
    </>
  );
}
