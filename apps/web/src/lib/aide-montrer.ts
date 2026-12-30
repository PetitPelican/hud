// « Montre-le-moi » sans affichage : le chemin jusqu'à un élément, et l'étape où l'on en est.
export type Element = { id: string; nom: string; ou: string; apres: string | null; phrase: string };

/** Du premier geste au dernier ; `null` si l'identifiant est inconnu, ou la liste cassée (parent inconnu, boucle). */
export function chemin(elements: readonly Element[], id: string): Element[] | null {
  const vus = new Set<string>();
  const etapes: Element[] = [];
  let suivant: string | null = id;
  while (suivant !== null) {
    const e: Element | undefined = elements.find((x) => x.id === suivant);
    if (!e || vus.has(e.id)) return null;
    vus.add(e.id);
    etapes.unshift(e);
    suivant = e.apres;
  }
  return etapes;
}

/** L'étape à montrer : la plus avancée qui est déjà à l'écran, jamais en arrière de celle où l'on est. */
export function etapeVisible(etapes: readonly Element[], depuis: number, present: (id: string) => boolean): number {
  for (let k = etapes.length - 1; k > depuis; k--) if (present(etapes[k]!.id)) return k;
  return depuis;
}

/** La page de l'Atelier qu'un élément ouvre, quand elle est déjà celle qu'on lit : il n'y a plus rien à cliquer. */
export const dejaOuvert = (id: string, atelier: boolean, entree: string): boolean => atelier && id === `atelier-${entree}`;

/** Après le clic de la personne sur l'élément montré : l'étape suivante, ou `null` quand c'était la dernière. */
export const apresClic = (etapes: readonly Element[], i: number): number | null => (i + 1 < etapes.length ? i + 1 : null);
