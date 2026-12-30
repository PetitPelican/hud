// Les éléments que l'aide peut éclairer : chacun porte son identifiant (packages/guide/aide/elements.json)
// sur le vrai élément de l'écran. Un essai vérifie que la liste et l'écran disent la même chose.
export const aide = (id: string): { "data-aide": string } => ({ "data-aide": id });
