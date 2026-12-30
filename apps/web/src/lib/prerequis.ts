// Ce qui manque au poste pour le harnais, et le geste qui le règle.
import type { Prerequis } from "../../../../packages/protocol/src/aide.ts";

export type Manque = { nom: string; geste: string; lien: string; libelle: string };

export function manques(p: Prerequis): Manque[] {
  const python = { lien: "https://www.python.org/downloads/", libelle: "Télécharger Python" };
  const vus: Manque[] = [];
  if (p.python.etat === "absent") vus.push({ ...python, nom: "Python 3.9 ou plus manque", geste: "Installe Python, puis quitte et relance HUD." });
  if (p.python.etat === "ancien") vus.push({ ...python, nom: `Python ${p.python.version} est trop ancien`, geste: "Installe Python 3.9 ou plus, puis quitte et relance HUD." });
  if (p.python.etat === "muet") vus.push({ ...python, nom: "Python est là mais ne répond pas", geste: "Réinstalle Python 3.9 ou plus, puis quitte et relance HUD." });
  if (p.git === "absent") vus.push({ nom: "Git manque", geste: "Installe Git, puis quitte et relance HUD.", lien: "https://git-scm.com/downloads", libelle: "Télécharger Git" });
  return vus;
}
