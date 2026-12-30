// Les écrans du guide sans affichage : la pile de retour, « Retour au guide », le nouvel essai après une panne et le
// sommaire.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { useAide, useConversation } from "../src/lib/aide.ts";
import { creerConversation } from "../src/lib/aide-conversation.ts";
import { ACCUEIL, aller, type Vue } from "../src/lib/aide-pile.ts";
import { GROUPES, TITRES_COURTS } from "../src/lib/aide-sommaire.ts";
import type { AideReponse } from "../../../packages/protocol/src/aide.ts";

const reponse: AideReponse = { ok: true, texte: "oui", proposition: null, guide: "09", montrer: "suivi" };
const page = (id: string): Vue => ({ v: "page", id });
const noms = () => useAide.getState().pile.map((v) => (v.v === "page" ? v.id : v.v));

test("la pile : chaque écran s'empile, sauf celui qu'on lit déjà", () => {
  const p = aller(aller([ACCUEIL], { v: "reponse" }), page("09"));
  assert.equal(aller(p, page("09")), p);
  assert.deepEqual(aller(p, page("10")).map((v) => v.v), ["accueil", "reponse", "page", "page"]);
});

test("la flèche ramène à l'écran d'avant ; une question posée depuis une page montre la réponse, et ramène à la page", async () => {
  const vrai = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(reponse), { headers: { "content-type": "application/json" } })) as typeof fetch;
  try {
    const a = useAide.getState();
    a.ouvrir();
    a.voir({ v: "sommaire" });
    a.voir(page("05"));
    a.demander("comment ?");
    assert.deepEqual(noms(), ["accueil", "sommaire", "05", "reponse"]);
    a.voir(page("09"));
    a.retour();
    assert.deepEqual(noms(), ["accueil", "sommaire", "05", "reponse"], "la page ouverte depuis la réponse y revient");
    a.retour();
    assert.deepEqual(noms(), ["accueil", "sommaire", "05"]);
    a.retour();
    a.retour();
    a.retour();
    assert.deepEqual(noms(), ["accueil"], "l'accueil est le fond");
    // Une seconde question pendant la première ne part pas, et ne change pas d'écran.
    useConversation.setState((c) => ({ courante: { ...c.courante, attente: true } }));
    a.demander("encore ?");
    assert.deepEqual(noms(), ["accueil"]);
    useConversation.setState((c) => ({ courante: { ...c.courante, attente: false } }));
  } finally {
    globalThis.fetch = vrai;
  }
});

test("« Retour au guide » rouvre la conversation et l'écran quittés pour « Montre-le-moi »", () => {
  const a = useAide.getState();
  a.ouvrir();
  useConversation.setState((c) => ({ courante: { ...c.courante, id: "vue", fil: [{ de: "moi", texte: "où ?" }, { de: "aide", texte: "là", proposition: null, guide: null, montrer: "suivi" }] } }));
  a.voir({ v: "reponse" });
  a.montrer([{ id: "suivi", nom: "Suivi", ou: "à droite", apres: null, phrase: "Là." }]);
  assert.equal(useAide.getState().ouverte, false);
  assert.equal(useConversation.getState().courante.fil.length, 0);
  useAide.getState().revenir();
  assert.equal(useAide.getState().ouverte, true);
  assert.equal(useAide.getState().visite, null);
  assert.deepEqual(noms(), ["accueil", "reponse"]);
  assert.equal(useConversation.getState().courante.id, "vue");
});

test("« Réessayer » repose la même question, qui ne s'écrit qu'une fois", async () => {
  const demandes: [string, number][] = [];
  const c = creerConversation(async (d) => (demandes.push([d.question, d.historique.length]), demandes.length === 1 ? Promise.reject(new Error("coupé")) : reponse), null);
  await c.getState().dire("un");
  await c.getState().reessayer();
  assert.deepEqual(demandes, [["un", 0], ["un", 0]]);
  assert.deepEqual(c.getState().courante.fil.map((m) => m.texte), ["un", "oui"]);
  assert.equal(c.getState().courante.panne, null);
  await c.getState().reessayer();
  assert.equal(demandes.length, 2, "sans panne, rien ne repart");
});

test("une réponse arrivée après le départ est « prête » jusqu'à ce qu'on la lise", async () => {
  let rendre!: (r: AideReponse) => void;
  const c = creerConversation(() => new Promise<AideReponse>((r) => (rendre = r)), null);
  const fin = c.getState().dire("un");
  c.getState().neuve();
  rendre(reponse);
  await fin;
  assert.equal(c.getState().precedente!.nouvelle, true);
  c.getState().reprendre();
  c.getState().lue();
  assert.equal(c.getState().courante.nouvelle, false);
});

test("une question restée sans réponse se reprend avec son nouvel essai, sans rejouer un blocage ancien", () => {
  const garde = (panne: unknown) => creerConversation(async () => reponse, { getItem: () => JSON.stringify({ id: "a", fil: [{ de: "moi", texte: "un" }], attente: true, panne }), setItem: () => {} }).getState().precedente!;
  assert.deepEqual([garde(null).attente, garde(null).panne?.code], [false, "panne"]);
  assert.equal(garde({ code: "epuise", message: "plus de forfait" }).panne?.code, "panne");
});

test("le sommaire porte chaque page du guide, une seule fois", () => {
  const pages = readdirSync(join(import.meta.dirname, "../../../packages/guide"))
    .flatMap((f) => /^(\d\d)-.+\.md$/.exec(f)?.[1] ?? [])
    .sort();
  const rangees = GROUPES.flatMap((g) => g.pages);
  assert.deepEqual([...rangees].sort(), pages, "une page neuve se range dans un groupe de lib/aide-sommaire.ts");
  assert.equal(new Set(rangees).size, rangees.length);
  assert.equal(GROUPES.length, 6);
  for (const id of Object.keys(TITRES_COURTS)) assert.ok(pages.includes(id), id);
});
