// Le sommaire du guide : ses six groupes. Une page neuve s'ajoute ici, un essai le rappelle (sinon elle n'y serait pas).

export const GROUPES: { nom: string; pages: string[] }[] = [
  { nom: "Démarrer", pages: ["00", "01", "18"] },
  { nom: "Travailler avec un agent", pages: ["04", "05", "10", "07"] },
  { nom: "Choisir et régler", pages: ["02", "03", "06", "11"] },
  { nom: "Ce que l'agent retient", pages: ["08", "09"] },
  { nom: "Au quotidien", pages: ["12", "13", "14"] },
  { nom: "En cas de doute", pages: ["15", "16", "17"] },
];

/** Le nom court d'une page dont le titre ne tient pas sur une ligne de la carte. */
export const TITRES_COURTS: Record<string, string> = { "10": "Suivre un gros travail", "12": "Ranger et voir les fichiers", "14": "À distance" };
