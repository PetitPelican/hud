import assert from "node:assert/strict";
import { test } from "node:test";
import type { SortieProfil } from "../../../packages/protocol/src/profil.ts";
import { groupesApercu, nomProfil, nomsOutils, ouRelire, phraseCopie, phraseRefus, reglagesFiche } from "../src/lib/profil.ts";

test("chaque code de refus a sa phrase ; un code inconnu montre le message reçu", () => {
  const codes = ["profil_inconnu", "dossier_invalide", "agent_au_travail", "apercu_perime", "memoire_expert", "reglages_illisibles", "modifie_depuis", "rien_a_annuler", "echec_pose"];
  assert.equal(new Set(codes.map((c) => phraseRefus(c, "`--x`").phrase)).size, codes.length);
  for (const c of codes) assert.doesNotMatch(phraseRefus(c, "`--x`").phrase, /--|\b_/);
  assert.equal(phraseRefus("agent_au_travail", "Il est ouvert dans un terminal.").phrase, "Il est ouvert dans un terminal.");
  assert.match(phraseRefus("modifie_depuis", "CLAUDE.md").detail!, /CLAUDE/);
  assert.equal(phraseRefus("occupe", "Un autre changement.").phrase, "Un autre changement.");
});

const vide: SortieProfil = {
  format: 1, ok: true, go: false, code: null, message: null, dossier: "d", avant: "po+bi", apres: "qa", empreinte: "e", fiche: null,
  savoirs: { ajoutes: [], retires: [], gardes: [], absents: [] },
  outils: { ouverts: [], refuses: [], gardes_recents: [] },
  sous_agents: { ajoutes: [], retires: [] },
  variables: { ajoutees: [], retirees: [] },
  a_relire: [], annulable: false, redemarrage: false, copie: null,
};

const TYPES = [{ label: "Recherche web", tools: ["WebSearch", "WebFetch"] }, { label: "Pages & artefacts", tools: ["Artifact"] }];

test("les outils portent leur nom de la grille, une fois chacun, et les consignes ne se disent pas par leur fichier", () => {
  assert.deepEqual(nomsOutils(["WebSearch", "WebFetch", "Inconnu"], TYPES), ["Recherche web", "Inconnu"]);
  assert.equal(ouRelire("CLAUDE.md", 5), "Ses consignes, ligne 5");
  assert.equal(ouRelire("notes.md", 2), "notes.md, ligne 2");
  assert.deepEqual(phraseRefus("illisible", "Le profil ne se lit pas.", "Code 1."), { phrase: "Le profil ne se lit pas.", detail: "Code 1." });
});

test("l'aperçu range en gagné, perdu, gardé, sans rubrique vide ni valeur inventée", () => {
  assert.deepEqual(groupesApercu(vide, []), []);
  const g = groupesApercu({ ...vide, savoirs: { ajoutes: ["recette"], retires: [], gardes: ["a-lui"], absents: [] }, outils: { ouverts: [], refuses: ["Artifact"], gardes_recents: [] } }, TYPES);
  assert.deepEqual(g[1]!.lignes[0]!.valeurs, ["Pages & artefacts"]);
  assert.deepEqual(g.map((x) => [x.titre, x.lignes.map((l) => l.nom)]), [["Gagné", ["Savoir-faire"]], ["Perdu", ["Outils"]], ["Gardé", ["Savoir-faire"]]]);
  assert.deepEqual(reglagesFiche({ titre: null, modele: "opus", effort: null, classe: null, fenetre: null }), ["Modèle opus"]);
  assert.equal(nomProfil("po+bi", [{ id: "po", nom: "PO" }]), "PO et bi");
  assert.equal(nomProfil(null, []), "Sans fiche");
  assert.equal(phraseCopie("a_jour"), null);
  assert.ok(phraseCopie("modifiee"));
});
