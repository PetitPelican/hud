import assert from "node:assert/strict";
import { test } from "node:test";
import { etatVerif, fraicheur, frequenceTexte, ilYA, instant, pastilleMonitoring, resumeMonitoring } from "../src/lib/monitoring.ts";
import type { MonitoringReport, ResultatVerification, Verification } from "../../../packages/protocol/src/index.ts";

const H = 3_600_000;
const v = (nom: string, frequence_h: number, livree = true): Verification => ({ numero: 1, nom, libelle: nom, frequence_h, livree, duree_max_s: livree ? 30 : null });
const r = (nom: string, quand: string, etat: ResultatVerification["etat"] = "bon"): ResultatVerification => ({
  numero: 1,
  nom,
  etat,
  quand,
  duree_s: 1,
  paquet: "1.0.0",
  claude_code: null,
  ecarts: [],
  pas_mesure: [],
});
const T = "2026-12-22T14:05:00+01:00";
const t0 = Date.parse(T);

test("instant : les deux écritures du décalage horaire du paquet se lisent", () => {
  assert.equal(instant("2026-12-22T14:05:00+0100"), t0);
  assert.equal(instant(T), t0);
  assert.equal(instant("n'importe quoi"), null);
});

test("etatVerif : jamais lancée, l'état du résultat, et « sans résultat récent » au-delà de deux fois la fréquence", () => {
  assert.equal(etatVerif(v("a", 24), undefined, t0), "jamais");
  assert.equal(etatVerif(v("a", 24, false), undefined, t0), "pas_livree");
  assert.equal(etatVerif(v("a", 24), r("a", T, "mauvais"), t0 + 47 * H), "mauvais");
  assert.equal(etatVerif(v("a", 24), r("a", T, "bon"), t0 + 49 * H), "vieux");
  assert.equal(etatVerif(v("a", 0), r("a", T, "bon"), t0 + 1000 * H), "bon", "« à chaque passage » : jamais vieille");
  assert.equal(etatVerif(v("a", 24), r("a", T, "pas_mesure"), t0), "pas_mesure");
});

test("fraicheur : de 0 à deux fois la fréquence, gris puis ambre puis rouge ; absente sans fenêtre ou sans passage", () => {
  assert.deepEqual(fraicheur(v("a", 24), r("a", T), t0 + 12 * H), { part: 0.25, ton: "gris" });
  assert.deepEqual(fraicheur(v("a", 24), r("a", T), t0 + 30 * H), { part: 0.625, ton: "ambre" });
  assert.deepEqual(fraicheur(v("a", 24), r("a", T), t0 + 100 * H), { part: 1, ton: "rouge" });
  assert.equal(fraicheur(v("a", 0), r("a", T), t0), null);
  assert.equal(fraicheur(v("a", 24), undefined, t0), null);
});

test("resumeMonitoring : le dernier passage de tous, et les quatre états comptés sur les seules livrées", () => {
  const rep = {
    liste: [v("versions", 24), v("marche", 24), v("todo", 24), v("battements", 24, false)],
    resultats: { versions: r("versions", T, "mauvais"), marche: r("marche", "2026-12-20T10:00:00+01:00", "bon") },
  } as unknown as MonitoringReport;
  const s = resumeMonitoring(rep, t0 + H);
  assert.equal(s.dernier?.quand, t0);
  assert.deepEqual(s.dernier?.noms, ["versions"]);
  assert.deepEqual(s.comptes, { bon: 0, mauvais: 1, jamais: 1, vieux: 1 });
  assert.equal(pastilleMonitoring(rep, t0 + H), 2, "mauvais + sans résultat récent");
  const rien = resumeMonitoring({ liste: [v("versions", 24)], resultats: {} } as unknown as MonitoringReport, t0);
  assert.equal(rien.dernier, null);
});

test("textes : fréquence et âge", () => {
  assert.equal(frequenceTexte(24), "chaque jour");
  assert.equal(frequenceTexte(168), "chaque semaine");
  assert.equal(frequenceTexte(0), "à chaque passage");
  assert.equal(frequenceTexte(12), "toutes les 12 h");
  assert.equal(ilYA(20_000), "à l'instant");
  assert.equal(ilYA(12 * 60_000), "il y a 12 min");
  assert.equal(ilYA(3 * H), "il y a 3 h");
  assert.equal(ilYA(26 * H), "il y a 26 h");
  assert.equal(ilYA(72 * H), "il y a 3 j");
});
