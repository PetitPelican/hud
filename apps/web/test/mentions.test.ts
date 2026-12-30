// Ce que l'écran dit de la liste des mots à ne jamais envoyer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { avecListe, bilanSaisie, envoiBloque } from "../src/lib/mentions-dit.ts";
import type { Entete } from "../src/lib/sauvegarde.ts";

const m = (etat: "absente" | "vide" | "ok" | "illisible") => ({ etat, mots: etat === "ok" ? 2 : 0, marque: false, raison: null });
const envoyer: Entete = { ton: "neutre", titre: "T", detail: "Jamais envoyé.", bouton: { texte: "Envoyer la sauvegarde", geste: "envoyer", plein: true } };

test("sans au moins un mot, « Envoyer » s'éteint et l'en-tête dit quoi faire", () => {
  for (const etat of ["absente", "vide", "illisible"] as const) {
    const t = avecListe(envoyer, m(etat));
    assert.equal(t.bouton?.eteint, true);
    assert.equal(t.ton, "attention");
    assert.match(t.titre, /mots à ne jamais envoyer/);
    assert.match(t.detail, etat === "illisible" ? /L'envoi est bloqué/ : /Sans cette liste, rien ne part/);
    assert.equal(t.mots, true, "le bandeau demande la liste");
  }
});

test("avec la liste, ou tant que son état n'est pas lu, l'en-tête ne change pas", () => {
  assert.equal(avecListe(envoyer, m("ok")), envoyer);
  assert.equal(avecListe(envoyer, null), envoyer);
  assert.equal(envoiBloque(null), false);
});

test("un refus reste dit tel quel, et la connexion à GitHub reste possible", () => {
  const refus = { ...envoyer, ton: "mauvais" as const, detail: "Raison." };
  assert.equal(avecListe(refus, m("absente")).detail, "Raison.");
  assert.equal(avecListe(refus, m("absente")).bouton?.eteint, true);
  const relier: Entete = { ...envoyer, bouton: { texte: "Se connecter à GitHub", geste: "ouvrir", plein: true } };
  assert.equal(avecListe(relier, m("absente")), relier);
});

test("le bilan de la saisie compte les mots et les très courts, pas les notes", () => {
  assert.deepEqual(bilanSaisie("# a\nab\nAcme\n\nx\n"), { mots: 3, courts: 2 });
});
