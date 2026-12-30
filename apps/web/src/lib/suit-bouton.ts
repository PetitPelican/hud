// Un menu posé en position fixe vaut tant que son bouton ne bouge pas. Un défilement ailleurs (le fil d'un agent qui
// écrit suit le bas plusieurs fois par seconde) ne le concerne pas : il fermait le menu aussitôt ouvert (30/12).

type Mesurable = { getBoundingClientRect: () => { left: number; top: number } };

/** Appelle `siBouge` quand un défilement a déplacé le bouton. Rend de quoi arrêter. */
export function suivreBouton(bouton: () => Mesurable | null, siBouge: () => void, page: Pick<EventTarget, "addEventListener" | "removeEventListener"> = window): () => void {
  let place = bouton()?.getBoundingClientRect();
  const voir = () => {
    const ici = bouton()?.getBoundingClientRect();
    if (ici && place && Math.abs(ici.left - place.left) < 1 && Math.abs(ici.top - place.top) < 1) return;
    place = ici;
    siBouge();
  };
  page.addEventListener("scroll", voir, true);
  return () => page.removeEventListener("scroll", voir, true);
}
