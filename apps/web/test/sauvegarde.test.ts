// Onglet Sauvegarde : l'inventaire rendu en lignes lisibles, le choix par agent, l'aperçu, la pastille d'état.
import assert from "node:assert/strict";
import { test } from "node:test";
import { agentsDits, basculeChoix, bloques, entete, envoiPossible, groupesSauvegarde, lignesSauvegarde, maintenantLocal, partageChoix, quandDit, raisonCourte, resteCourt, resteDit, taille, totalDit } from "../src/lib/sauvegarde.ts";
import { type SauvegardeEtat, type SauvegardeInventaire, type SauvegardePreparation, type SauvegardeResultat, type SauvegardeUnite, TETE_REQUISE } from "../../../packages/protocol/src/index.ts";

const unite = (nom: string, sorte: SauvegardeUnite["sorte"], exclus: SauvegardeUnite["exclus"] = [], octets = 2048): SauvegardeUnite => ({
  nom,
  sorte,
  dossier: `/atelier/${nom}`,
  fichiers: [{ chemin: "CLAUDE.md", octets }],
  exclus,
  octets,
});
const inv = (unites: SauvegardeUnite[]): SauvegardeInventaire => ({
  format: 1,
  quand: "2026-12-22T17:00:00",
  racine: "/atelier",
  maison: "/maison",
  unites,
  total: { unites: unites.length, fichiers: unites.length, octets: 0, exclus: 0 },
  jamais: [],
});

test("la taille se lit comme un humain la lit", () => {
  assert.equal(taille(0), "0 Ko");
  assert.equal(taille(100), "1 Ko");
  assert.equal(taille(12 * 1024), "12 Ko");
  assert.equal(taille(3.7 * 1024 * 1024), "3,7 Mo");
});

test("la raison courte tombe avant ses détails", () => {
  assert.equal(raisonCourte("lien vers un autre dossier (C:\\x\\y) : noté, pas copié"), "lien vers un autre dossier");
  assert.equal(raisonCourte("clé en clair : sorte (empreinte ab12)"), "clé en clair");
  assert.equal(raisonCourte("réglages locaux : restent sur le poste"), "réglages locaux");
  assert.equal(raisonCourte("fichier de secrets"), "fichier de secrets");
});

test("ce qui reste sur le poste se regroupe par raison, les secrets d'abord", () => {
  const [l] = lignesSauvegarde(
    inv([
      unite("Alpha", "agent", [
        { chemin: ".claude/skills/a", raison: "lien vers un autre dossier (C:\\a) : noté, pas copié" },
        { chemin: ".claude/skills/b", raison: "lien vers un autre dossier (C:\\b) : noté, pas copié" },
        { chemin: "brain/mind/x.md", raison: "clé en clair : sorte (empreinte ab12)" },
      ]),
    ]),
  );
  assert.deepEqual(
    l!.restent.map((g) => [g.raison, g.n]),
    [
      ["clé en clair", 1],
      ["lien vers un autre dossier", 2],
    ],
  );
  assert.equal(l!.secret, true);
  assert.equal(l!.fichiers, 1);
  assert.equal(l!.taille, "2 Ko");
});

test("les lignes : un secret écarté d'abord, le compte en dernier, sinon par nom", () => {
  const lignes = lignesSauvegarde(
    inv([
      unite("Compte", "compte"),
      unite("Zeta", "agent"),
      unite("Beta", "equipe"),
      unite("Gamma", "agent", [{ chemin: ".env", raison: "fichier de secrets" }]),
    ]),
  );
  assert.deepEqual(
    lignes.map((l) => `${l.nom}:${l.sorte}`),
    ["Gamma:agent", "Beta:équipe", "Zeta:agent", "Compte:compte"],
  );
});

// ── Lot 2 : le choix par agent, l'aperçu, la pastille d'état ─────────────

test("basculeChoix coche, décoche, trie et ne double jamais", () => {
  assert.deepEqual(basculeChoix([], "atelier/B"), ["atelier/B"]);
  assert.deepEqual(basculeChoix(["atelier/B"], "atelier/A"), ["atelier/A", "atelier/B"]);
  assert.deepEqual(basculeChoix(["atelier/A", "atelier/B"], "atelier/A"), ["atelier/B"]);
  const avant = ["atelier/A"];
  basculeChoix(avant, "atelier/C");
  assert.deepEqual(avant, ["atelier/A"], "la liste reçue n'est pas modifiée");
});

const prep = (over: Partial<SauvegardePreparation> = {}): SauvegardePreparation => ({
  format: 1,
  depot: "/hud/sauvegarde/depot",
  go: false,
  rien_coche: false,
  inconnus: [],
  exclus_poste: [],
  commit: null,
  rien_de_neuf: null,
  bloque: [],
  arbre: null,
  contenu: [],
  unites: [
    { cle: "atelier/A", nom: "A", sorte: "agent", retenus: ["CLAUDE.md", "brain/fact/base.md"], ecartes: [{ chemin: "x", motif: "mention" }], retires: [] },
    { cle: "compte", nom: "compte", sorte: "compte", retenus: ["CLAUDE.md"], ecartes: [], retires: [] },
  ],
  ...over,
});

test("ce qui part : le total des cochés seulement ; ce qui reste se dit en une phrase vraie", () => {
  const u = (nom: string, over: Partial<SauvegardeUnite> = {}) => ({ ...unite(nom, "agent"), cle: nom, ...over });
  const lignes = lignesSauvegarde(inv([u("A"), u("B", { fichiers: [{ chemin: "a", octets: 1 }, { chemin: "b", octets: 1 }] }), u("X", { exclu_poste: true })]));
  assert.equal(totalDit(lignes, ["A", "B"]), "2 agents, 3 fichiers");
  assert.equal(totalDit(lignes, ["A", "X", "Absent"]), "1 agent, 1 fichier", "ni un exclu du poste, ni un absent");
  assert.equal(totalDit(lignes, []), "aucun agent");
  assert.deepEqual(lignes.find((l) => l.nom === "B")!.chemins, ["a", "b"], "la ligne se déplie sur ses fichiers");
  const reste = (...raisons: string[]) => resteDit(lignesSauvegarde(inv([u("A", { exclus: raisons.map((raison, i) => ({ chemin: String(i), raison })) })]))[0]!);
  assert.equal(reste(), "");
  assert.equal(reste("fichier de secrets"), "1 reste sur ce poste : il contient un secret.");
  assert.equal(reste("fichier de secrets", "clé en clair : sorte"), "2 restent sur ce poste : ils contiennent un secret.");
  assert.equal(reste("réglages locaux"), "1 reste sur ce poste.");
  assert.equal(reste("réglages locaux", "clé en clair", "réglages locaux"), "3 restent sur ce poste, dont 1 qui contient un secret.");
});

test("quandDit : aujourd'hui, hier, sinon la date ; hier traverse le mois et l'année", () => {
  const n = new Date(2026, 11, 29, 9, 0);
  assert.equal(quandDit("2026-12-29T08:05:00", n), "aujourd'hui à 08:05");
  assert.equal(quandDit("2026-12-28T18:40:00", n), "hier à 18:40");
  assert.equal(quandDit("2026-12-27T18:40:00", n), "le 27/12 à 18:40");
  assert.equal(quandDit("2025-12-28T18:40:00", n), "le 28/12/2025 à 18:40");
  assert.equal(quandDit("2026-12-31T23:59:00", new Date(2027, 0, 1, 0, 5)), "hier à 23:59");
});

type Journal = NonNullable<SauvegardeEtat["envoi"]>;
const etat = (preparation: SauvegardeResultat | null, envoi: Journal | null = null): SauvegardeEtat => ({ depot: "/hud/sauvegarde/depot", choix: [], preparation, envoi, relie: null, geste: null, fenetre: "fermee" });
const res = (over: Partial<SauvegardeResultat>): SauvegardeResultat => ({ ok: true, quand: "2026-12-28T10:00:00Z", preparation: null, error: null, ...over });
const journal = (e: Journal["etat"], over: Partial<Journal> = {}): Journal => ({ quand: "2026-12-28T11:00:00Z", url: "https://h/x.git", etat: e, raison: null, commit: "c1", arbre: "a1", premier: false, fichiers: null, ...over });
const ecrite = (over: Partial<SauvegardePreparation> = {}) => res({ preparation: prep({ go: true, commit: "c1", arbre: "a1", ...over }) });

const RELIE: SauvegardeEtat["relie"] = { app: { slug: "s", owner: "moi" }, depot: { id: 1, full_name: "moi/memoires" } };
const LE_29 = new Date(2026, 11, 29, 9, 0);
/** L'en-tête d'un poste relié, deux agents cochés. */
const vu = (e: SauvegardeEtat, partent = 2) => entete({ ...e, relie: RELIE, choix: ["A", "B"] }, partent, LE_29);

test("l'en-tête avant tout envoi : lecture, poste sans fenêtre, à relier, fenêtre ouverte ; un seul bouton à la fois", () => {
  assert.equal(entete(null, 0).bouton, null);
  assert.equal(entete({ ...etat(null), fenetre: "impossible" }, 1).bouton, null);
  const non = entete(etat(null), 0);
  assert.deepEqual(non.bouton, { texte: "Se connecter à GitHub", geste: "ouvrir", plein: true });
  assert.equal(non.titre, "Pas encore de copie");
  assert.match(entete(etat(null), 1).detail, /Rien ne part avant ton accord/);
  const ouverte = vu({ ...etat(ecrite()), fenetre: "ouverte" });
  assert.equal(ouverte.titre, "Envoi en attente de ton accord");
  assert.equal(ouverte.detail, "Continue dans la fenêtre ouverte sur ce poste.");
  assert.deepEqual(ouverte.bouton, { texte: "Montrer la fenêtre", geste: "ouvrir", plein: false }, "simple : le geste est ailleurs");
});

test("l'en-tête : une app sans dépôt n'est pas reliée, il reste à le choisir", () => {
  const t = entete({ ...etat(null), relie: { app: { slug: "s", owner: "moi" }, depot: null } }, 1);
  assert.equal(t.titre, "GitHub");
  assert.match(t.detail, /choisir le dépôt privé/);
  assert.deepEqual(t.bouton, { texte: "Choisir le dépôt", geste: "ouvrir", plein: true });
});

test("l'en-tête relié : le dépôt, le dernier envoi en gris ; un abandon n'est pas une alerte, un refus si", () => {
  assert.deepEqual(vu(etat(null)), { ton: "neutre", titre: "Jamais envoyé", detail: "Dans moi/memoires, ton dépôt privé.", bouton: { texte: "Envoyer la sauvegarde", geste: "envoyer", plein: true } });
  assert.equal(vu(etat(ecrite(), journal("ok"))).titre, "Dernier envoi hier à 11:00");
  assert.equal(vu(etat(ecrite(), journal("rien"))).ton, "neutre");
  assert.equal(vu(etat(null), 0).bouton!.eteint, true, "rien de coché, rien à envoyer");
  assert.match(vu(etat(null), 0).detail, /Choisis au moins un agent/);
  const retard = vu(etat(ecrite(), journal("en_retard", { raison: "réseau coupé" })));
  assert.equal(retard.ton, "attention");
  assert.equal(retard.detail, "Réseau coupé.");
  const refus = vu(etat(ecrite(), journal("refuse", { raison: "dépôt public" })));
  assert.deepEqual([refus.ton, refus.titre, refus.detail, refus.bouton!.texte], ["mauvais", "Rien n'est parti", "Dépôt public.", "Recommencer"]);
  // Préparé après le dernier envoi, puis laissé : on revient au dernier envoi.
  const neuve = res({ quand: "2026-12-28T12:00:00Z", preparation: prep({ go: true, commit: "c2", arbre: "a2" }) });
  assert.equal(vu(etat(neuve, journal("ok"))).titre, "Dernier envoi hier à 11:00");
  const ratee = vu(etat(res({ ok: false, quand: "2026-12-28T12:00:00Z", error: "le paquet a échoué" }), journal("ok")));
  assert.deepEqual([ratee.ton, ratee.titre, ratee.detail], ["mauvais", "La préparation a échoué", "Le paquet a échoué."]);
  const geste = (e: NonNullable<SauvegardeEtat["geste"]>["etat"], quand: string, raison: string | null = null, env = journal("ok")) => vu({ ...etat(ecrite(), env), geste: { quand, etat: e, raison, depot: null, jeton: true, revoque: true } });
  assert.equal(geste("refuse", "2026-12-28T12:00:00Z", "quelqu'un d'autre a écrit").detail, "Quelqu'un d'autre a écrit.");
  assert.deepEqual([geste("abandonne", "2026-12-28T12:00:00Z").ton, geste("abandonne", "2026-12-28T12:00:00Z").titre], ["neutre", "Dernier envoi hier à 11:00"]);
  assert.equal(geste("refuse", "2026-12-28T09:00:00Z").ton, "neutre", "un compte rendu plus vieux ne compte plus");
  assert.equal(geste("ok", "2026-12-28T11:00:00Z", null, journal("en_retard")).titre, "Dernier envoi hier à 11:00", "relu sur GitHub : arrivé, malgré la réponse perdue");
});

test("dernier envoi sans réponse : pas une panne, et l'envoi reste possible", () => {
  const r = res({ ok: false, quand: "2026-12-28T12:00:00Z", error: "tête requise", code: TETE_REQUISE });
  const t = vu(etat(r, journal("en_retard")));
  assert.deepEqual([t.ton, t.bouton!.texte], ["attention", "Envoyer la sauvegarde"]);
  assert.match(t.detail, /regarde d'abord s'il est arrivé/);
  assert.deepEqual(envoiPossible(r, "fermee"), { ok: true, arbre: null });
  assert.equal(envoiPossible(r, "impossible").ok, false);
});

test("un contrôle qui bloque : l'agent est nommé, avec ses fichiers ; décoché, il ne bloque plus", () => {
  const p = prep({ go: true, unites: ["A", "B"].map((cle) => ({ cle, nom: cle === "B" ? "Beta" : "Alpha", sorte: "agent", retenus: [], ecartes: [], retires: [] })) });
  const avec = (bloque: SauvegardePreparation["bloque"]) => etat(res({ ok: false, preparation: { ...p, bloque }, error: "bloqué" }));
  const un = avec([{ chemin: "atelier/B/x.md", liste: "secret" }, { chemin: "atelier/B/n/y.md", liste: "secret" }]);
  assert.deepEqual(bloques(un.preparation!.preparation!), [{ cle: "B", nom: "Beta", secret: true, chemins: ["x.md", "n/y.md"] }]);
  const t = vu(un);
  assert.equal(t.titre, "Rien n'est parti");
  assert.equal(t.detail, "Beta contient un secret. Retire-le ou décoche cet agent, puis recommence.");
  assert.equal(t.ton, "mauvais");
  assert.deepEqual(t.aCorriger, [{ nom: "Beta", chemins: ["x.md", "n/y.md"] }]);
  assert.equal(entete({ ...un, relie: RELIE, choix: ["A"] }, 1, LE_29).ton, "neutre");
  assert.match(vu(avec([{ chemin: "atelier/A/x.md", liste: "mentions du poste" }])).detail, /Alpha contient un texte qui ne doit pas sortir/);
  assert.match(vu(avec([{ chemin: "(message du commit)", liste: "secret ou mention du poste" }])).detail, /\(message du commit\)/, "ce qui n'est à personne se montre");
  assert.equal(vu(avec([{ chemin: "(message du commit)", liste: "secret" }])).aCorriger![0]!.nom, null);
});

test("envoiPossible : un poste qui sait envoyer, une préparation écrite, rien de bloqué, une empreinte", () => {
  const pont = "fermee" as const;
  assert.deepEqual(envoiPossible(ecrite(), "impossible"), { ok: false, pourquoi: "Pas encore possible depuis ce poste." });
  assert.equal(envoiPossible(null, pont).ok, false);
  assert.equal(envoiPossible(res({ preparation: prep({ go: false }) }), pont).ok, false, "un aperçu à blanc ne s'envoie pas");
  const bloquee = envoiPossible(res({ ok: false, preparation: prep({ go: true, bloque: [{ chemin: "x", liste: "secret" }] }) }), pont);
  assert.deepEqual(bloquee, { ok: false, pourquoi: "Le contrôle a bloqué : rien n'est commité." });
  assert.match((envoiPossible(ecrite({ arbre: null }), pont) as { pourquoi: string }).pourquoi, /1\.3\.0/);
  assert.deepEqual(envoiPossible(ecrite(), pont), { ok: true, arbre: "a1" });
});

test("partageChoix : un coché hors de l'inventaire n'est pas compté, mais il est montré", () => {
  assert.deepEqual(partageChoix(["atelier/A", "atelier/Z", "compte"], ["atelier/A", "atelier/B", "compte"]), {
    presents: ["atelier/A", "compte"],
    absents: ["atelier/Z"],
  });
  assert.deepEqual(partageChoix(["atelier/Z"], null), { presents: ["atelier/Z"], absents: [] }, "sans inventaire, rien n'est jugé absent");
});

test("maintenantLocal : l'heure locale sans décalage, comme le journal du paquet", () => {
  const d = new Date(2026, 11, 28, 9, 5, 7);
  assert.equal(maintenantLocal(d), "2026-12-28T09:05:07");
  assert.ok(maintenantLocal(new Date(2026, 11, 28, 10)) > maintenantLocal(d), "comparable telle quelle");
});

test("une unité exclue par le poste se montre, marquée", () => {
  const u = { ...unite("Archi", "agent"), cle: "Archi", fichiers: [], octets: 0, exclu_poste: true };
  assert.equal(lignesSauvegarde(inv([u]))[0]!.exclu, true);
  assert.equal(lignesSauvegarde(inv([unite("Beta", "agent")]))[0]!.exclu, false);
});

test("la liste se lit par agents seuls, équipes puis compte ; le compte des agents ignore l'exclu, la mémoire d'équipe et le compte", () => {
  const u = (nom: string, sorte: SauvegardeUnite["sorte"], dossier: string, over: Partial<SauvegardeUnite> = {}) => ({ ...unite(nom, sorte), cle: nom, dossier, ...over });
  const lignes = lignesSauvegarde(
    inv([
      u("Compte", "compte", "/maison"),
      u("Produit", "equipe", "/atelier/Produit"),
      u("Produit · PO", "agent", "/atelier/Produit/agents/PO"),
      u("Produit · QA", "agent", "/atelier/Produit/agents/QA"),
      u("Seul", "agent", "/atelier/Seul"),
      u("Clos", "agent", "/atelier/Clos", { exclu_poste: true, fichiers: [] }),
      u("Vide", "equipe", "/atelier/Vide"),
    ]),
  );
  const g = groupesSauvegarde(lignes);
  assert.deepEqual(g.seuls.map((l) => l.nom), ["Clos", "Seul", "Vide"], "une équipe sans membre reste une ligne");
  assert.deepEqual(g.equipes.map((e) => [e.tete.nom, e.membres.map((m) => m.nom)]), [["Produit", ["PO", "QA"]]]);
  assert.deepEqual(g.comptes.map((l) => l.nom), ["Compte"]);
  assert.equal(agentsDits(lignes, ["Produit", "Produit · PO", "Seul", "Compte", "Clos"]), "2 agents sur 3");
  assert.equal(agentsDits(lignes, []), "0 agent sur 3");
});

test("ce qui reste, en court : les secrets à part des autres fichiers", () => {
  const reste = (...raisons: string[]) => resteCourt(lignesSauvegarde(inv([unite("A", "agent", raisons.map((raison, i) => ({ chemin: String(i), raison })))]))[0]!.restent);
  assert.equal(reste(), "");
  assert.equal(reste("fichier de secrets"), "1 secret");
  assert.equal(reste("binaire : pas une mémoire", "binaire : pas une mémoire"), "2 fichiers");
  assert.equal(reste("clé en clair : x", "réglages locaux", "réglages locaux", "trop gros"), "1 secret, 3 fichiers");
});
