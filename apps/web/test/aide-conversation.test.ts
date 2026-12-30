// La conversation d'aide sans affichage : envoi, réponse, proposition, rangement, panne. Le service est faux.
import assert from "node:assert/strict";
import { test } from "node:test";
import { creerConversation, type Appel, type Demande } from "../src/lib/aide-conversation.ts";
import type { AideReponse } from "../../../packages/protocol/src/aide.ts";

const coffre = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const reponse = (texte: string): AideReponse => ({ ok: true, texte, proposition: null, guide: null, montrer: null });

test("une question part avec ce qui précède, la réponse et sa proposition s'ajoutent au fil", async () => {
  const demandes: Demande[] = [];
  const proposition = { forme: "seul" as const, nom: "Factures", profil: "expert", objectif: "", premier_message: "Bonjour." };
  const c = creerConversation(async (d) => (demandes.push(d), { ok: true, texte: "ok " + d.question, proposition, guide: "03", montrer: "saisie" }), null);
  await c.getState().dire("  un ");
  await c.getState().dire("deux");
  assert.deepEqual(demandes.map((d) => [d.question, d.historique.map((m) => m.texte)]), [["un", []], ["deux", ["un", "ok un"]]]);
  assert.equal(demandes[0]!.conversation, demandes[1]!.conversation);
  assert.deepEqual(c.getState().courante.fil[3], { de: "aide", texte: "ok deux", proposition, guide: "03", montrer: "saisie" });
});

test("rien de vide, et une seule question à la fois ; la réponse suit sa conversation même rangée", async () => {
  let rendre!: (r: AideReponse) => void;
  let appels = 0;
  const appel: Appel = () => (appels++, new Promise((r) => (rendre = r)));
  const coffret = coffre();
  const c = creerConversation(appel, coffret);
  await c.getState().dire("   ");
  const fin = c.getState().dire("un");
  await c.getState().dire("deux");
  assert.equal(appels, 1);
  const id = c.getState().courante.id;
  c.getState().neuve();
  rendre(reponse("tard"));
  await fin;
  assert.equal(c.getState().courante.fil.length, 0);
  assert.equal(c.getState().precedente!.id, id);
  assert.equal(c.getState().precedente!.fil.length, 2);
  // Rangée, elle survit à un rechargement et se reprend.
  const apres = creerConversation(appel, coffret);
  apres.getState().reprendre();
  assert.equal(apres.getState().courante.fil.length, 2);
  assert.equal(apres.getState().precedente, null);
});

test("un service qui ne répond pas ou refuse : une panne dite, jamais une réponse", async () => {
  const coupe = creerConversation(async () => Promise.reject(new Error("coupé")), null);
  await coupe.getState().dire("un");
  assert.equal(coupe.getState().courante.panne?.code, "panne");
  assert.equal(coupe.getState().courante.panne!.message, "Le service ne répond pas. Le guide reste lisible.", "la cause technique reste au journal");
  assert.equal(coupe.getState().courante.attente, false);
  assert.equal(coupe.getState().courante.fil.length, 1);
  const epuise = creerConversation(async () => ({ ok: false, code: "epuise", message: "plus de forfait" }), null);
  await epuise.getState().dire("un");
  assert.deepEqual(epuise.getState().courante.panne, { code: "epuise", message: "plus de forfait" });
});

test("un souvenir illisible ne se reprend pas", () => {
  const c = creerConversation(async () => reponse(""), { getItem: () => "{pas du json", setItem: () => {} });
  assert.equal(c.getState().precedente, null);
});

test("l'écran du moment part avec chaque question ; pendant une attente longue, rien d'autre ne part", async () => {
  let ecran = "vide";
  let rendre!: (r: AideReponse) => void;
  const demandes: Demande[] = [];
  const c = creerConversation(
    (d) => (demandes.push(d), new Promise((r) => (rendre = r))),
    null,
    () => ({ ecran, demande: ecran === "demande" ? "Écrire un fichier" : undefined }),
  );
  const fin = c.getState().dire("un");
  ecran = "demande";
  await c.getState().dire("deux");
  assert.equal(c.getState().courante.attente, true);
  assert.equal(demandes.length, 1);
  rendre(reponse("oui"));
  await fin;
  const suite = c.getState().dire("trois");
  rendre(reponse("oui"));
  await suite;
  assert.deepEqual(demandes.map((d) => [d.ecran, d.demande]), [["vide", undefined], ["demande", "Écrire un fichier"]]);
});
