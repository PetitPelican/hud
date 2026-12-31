// Le mode Atelier rangé par tâches : le sommaire de Designer (lot 2), ce qui attend un geste, et les phrases.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ONGLETS_TRAVAIL } from "../src/lib/conversations.ts";
import { dernierAFaire, garderAFaire, aFaire, attendUnClic, AVANCE, constatDit, duree, ecrireResume, entreeDuSommaire, entretien, etatAgent, gardesAgent, groupesAgents, HORS_HUD, lireEntree, lireResume, liste, misesAJour, nomCourt, nomDocument, PAGES, phraseOutilsAgent, phraseTravail, pointsSante, presentation, SANS_SUIVI, servicesBranches, SOMMAIRE, texteUtiliser, trouve, uniteDe, versionAgent, type Point } from "../src/lib/atelier.ts";
import type { LigneSante } from "../src/lib/sante.ts";
import type { MonitoringReport, SauvegardeInventaire } from "../../../packages/protocol/src/index.ts";

const H = 3_600_000;
const MAINTENANT = new Date(2026, 11, 28, 12).getTime(); // un lundi, midi
const local = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 19);

test("le sommaire : six entrées, puis « Avancé », dans l'ordre de Designer", () => {
  assert.deepEqual(SOMMAIRE.map((x) => PAGES[x.id].titre), ["Accueil", "Agents", "Outils", "Modèles", "Consommation", "Sauvegarde", "Entretien", "Avancé"]);
  assert.deepEqual(AVANCE.map((x) => PAGES[x].titre), ["Automatismes", "Gestes répétés", "Dépôts de code", "Mesures"]);
  // Les réglages par rôle vivent sur la page Agents ; ce qui reste de l'ancienne page s'ouvre de là.
  assert.equal(entreeDuSommaire("roles"), "agents");
  assert.equal(entreeDuSommaire("agent"), "agents", "la page d'un agent garde « Agents » marqué");
  assert.equal(entreeDuSommaire("mesures"), "avance");
  assert.equal(entreeDuSommaire("outils"), "outils");
  // Chaque page a un titre, et chaque page du sommaire une phrase qui dit à quoi elle sert.
  for (const x of SOMMAIRE) assert.ok(PAGES[x.id].phrase.length > 10 && x.mot.length > 5, x.id);
});

test("une entrée gardée sur l'appareil : l'ancienne retrouve sa remplaçante, l'inconnue revient à l'accueil", () => {
  assert.equal(lireEntree("sante"), "entretien");
  assert.equal(lireEntree("maj"), "entretien");
  assert.equal(lireEntree("connecteurs"), "outils");
  assert.equal(lireEntree("memoire"), "agents");
  assert.equal(lireEntree("agent"), "agents", "sans l'agent choisi, sa page n'a rien à montrer");
  assert.equal(lireEntree("depots"), "depots");
  assert.equal(lireEntree("ensemble"), "accueil");
  assert.equal(lireEntree("benchmarks"), "accueil");
  assert.equal(lireEntree("constructor"), "accueil");
  assert.equal(lireEntree(undefined), "accueil");
  assert.equal(lireEntree(42), "accueil");
});

const s = (id: string, title: string, status: string, min = 5, archived = false) => ({ id, title, status, archived, updatedAt: MAINTENANT - min * 60_000 });
const vide = { maintenant: MAINTENANT, sessions: [], questions: {}, entretien: [], copie: null };

test("à faire : rien quand tout va, et la section disparaît", () => {
  assert.deepEqual(aFaire({ ...vide, sessions: [s("s", "QA", "idle"), s("w", "Harness", "running")], copie: { jamais: false, github: "relie" } }), []);
});

test("à faire : qui attend une réponse d'abord, le plus ancien en tête, puis l'entretien, puis la copie ; chacun a son geste", () => {
  const point: Point = { cle: "x", ton: "bad", titre: "OPS : outil chargé deux fois", phrase: "Rouvrir sa session suffit.", geste: null };
  const r = aFaire({
    ...vide,
    sessions: [s("p", "Designer", "waiting_permission", 3), s("q", "QA", "waiting_question", 12), s("z", "Rangée", "waiting_question", 1, true)],
    questions: { q: "Je garde l'ancienne page ?" },
    entretien: [point],
    copie: { jamais: true, github: "a-relier" },
  });
  assert.deepEqual(
    r.map((x) => [x.ton, x.titre, x.phrase, x.geste?.texte, x.geste?.fait]),
    [
      ["accent", "QA te pose une question", "« Je garde l'ancienne page ? » Depuis 12 min.", "Répondre", { quoi: "session", id: "q" }],
      ["accent", "Designer attend ton accord", "Depuis 3 min.", "Répondre", { quoi: "session", id: "p" }],
      ["bad", "OPS : outil chargé deux fois", "Rouvrir sa session suffit.", undefined, undefined],
      ["accent", "Tes agents ne sont pas sauvegardés", "Si ce poste tombe en panne, leur mémoire est perdue.", "Se connecter à GitHub", { quoi: "github" }],
    ],
  );
  assert.deepEqual(r.map((x) => Boolean(x.geste?.plein)), [true, false, false, false], "un seul bouton plein");
});

test("à faire : plusieurs points d'entretien se disent en un seul ; la copie dit où se connecter", () => {
  const p = (cle: string, ton: Point["ton"], geste: Point["geste"] = null): Point => ({ cle, ton, titre: cle, phrase: "", geste });
  const r = aFaire({ ...vide, entretien: [p("Un point", "accent"), p("Un autre", "bad"), p("Le dernier", "accent")] });
  assert.equal(r.length, 1);
  assert.equal(r[0]!.phrase, "Un point. Un autre.", "deux phrases, séparées par un point");
  const verifier = { texte: "Vérifier", fait: { quoi: "verifier" as const, noms: ["marche"] } };
  assert.deepEqual(aFaire({ ...vide, entretien: [p("Seul", "accent", verifier)] })[0]!.geste, verifier, "un seul point garde son propre bouton");
  assert.equal(r[0]!.titre, "3 points à corriger");
  assert.equal(r[0]!.ton, "bad");
  assert.deepEqual(r[0]!.geste, { texte: "Voir", fait: { quoi: "page", entree: "entretien" } });
  const tel = aFaire({ ...vide, copie: { jamais: true, github: "ailleurs" } })[0]!;
  assert.match(tel.phrase!, /pas encore depuis ce poste/);
  assert.equal(tel.geste!.texte, "Choisir quoi garder");
  assert.equal(aFaire({ ...vide, copie: { jamais: true, github: "relie" } })[0]!.geste!.texte, "Choisir quoi garder");
});

const verif = (nom: string, livree = true) => ({ nom, libelle: `Libellé ${nom}`, frequence_h: 24, livree }) as MonitoringReport["liste"][number];
const res = (etat: string, heures: number, ecarts: object[] = [], pas_mesure: string[] = []) => ({ quand: local(MAINTENANT - heures * H), etat, ecarts, pas_mesure }) as unknown as MonitoringReport["resultats"][string];
const ecart = (agent: string, constat: string) => ({ agent, constat, geste: "rouvrir sa session.", destinataire: agent });

test("l'entretien : un écart par ligne, en phrases, puis ce qui est à refaire ; aucun nom technique à l'écran", () => {
  const e = entretien(
    {
      etat: "ok", version: "1.0.0", error: null,
      liste: [verif("versions"), verif("marche"), verif("disque"), verif("neuve"), verif("abimee"), verif("future", false)],
      resultats: { versions: res("mauvais", 1, [ecart("C:/x/OPS", "Sert deux versions."), ecart("Nova", "ONE outil manque")]), marche: res("bon", 2), disque: res("bon", 120) },
      illisibles: { abimee: "JSON coupé" }, enCours: {},
      cibles: { versions: [{ nom: "OPS", sessionId: "s1" }, { nom: "Nova", sessionId: null }] },
      envois: {},
    } as unknown as MonitoringReport,
    MAINTENANT,
  );
  assert.deepEqual(
    e.points.map((p) => [p.ton, p.titre, p.phrase, p.geste?.texte]),
    [
      ["bad", "OPS sert deux versions", "Rouvrir sa session.", "Demander à OPS"],
      ["bad", "Nova, ONE outil manque", "Rouvrir sa session. Ouvre la session de Nova pour le lui demander.", undefined],
      ["accent", "Libellé disque, à vérifier de nouveau", "Une vérification prend quelques secondes.", "Vérifier"],
      ["accent", "Libellé abimee, à vérifier de nouveau", "Le dernier résultat ne se lit pas.", "Vérifier"],
    ],
  );
  assert.deepEqual(e.jamais.map((v) => v.nom), ["neuve"], "une vérification pas encore livrée ne se montre pas");
  assert.deepEqual(e.bons.map((v) => v.libelle), ["La source des mises à jour"]);
  assert.equal(e.dernier, "il y a 1 h");
  assert.doesNotMatch(JSON.stringify(e.points.map((p) => [p.titre, p.phrase])), /harnais|JSON/);
  assert.match(e.points[0]!.technique!, /harnais verifie versions/, "le nom technique au survol");
});

test("l'entretien se dit en phrases, sans deux-points, avec le bon accord", () => {
  assert.equal(constatDit("C:/x/OPS", "A chargé deux fois le même outil."), "OPS a chargé deux fois le même outil");
  assert.equal(constatDit("QA", "sert la 1.2.0, la dernière est la 1.3.0"), "QA sert la 1.2.0, la dernière est la 1.3.0");
  assert.equal(constatDit("QA", "n'a pas répondu"), "QA n'a pas répondu");
  assert.equal(constatDit("QA", "inscrit en 1.2.0, la dernière est la 1.3.0"), "QA est inscrit en 1.2.0, la dernière est la 1.3.0");
  assert.equal(constatDit("poste", "l'étiquette v1.3.0 manque"), "L'étiquette v1.3.0 manque", "le poste n'est pas un agent");
  assert.equal(constatDit("QA", "assez de place ne reste pas"), "QA, assez de place ne reste pas", "un mot qui commence comme un verbe n'en est pas un");
  const titre = (resultats: object, illisibles = {}) => entretien({ etat: "ok", version: "1", error: null, liste: [verif("marche")], resultats, illisibles, enCours: {}, cibles: {}, envois: {} } as unknown as MonitoringReport, MAINTENANT).points[0]!.titre;
  assert.equal(titre({ marche: res("bon", 120) }), "La source des mises à jour n'a pas été vérifiée depuis 5 jours");
  assert.equal(titre({ marche: res("mauvais", 1) }), "La source des mises à jour est à revoir");
  assert.equal(titre({ marche: res("pas_mesure", 1) }), "La source des mises à jour n'a pas pu être vérifiée");
  assert.equal(titre({}, { marche: "coupé" }), "La source des mises à jour n'a pas pu être vérifiée");
});

test("l'entretien : un écart déjà demandé n'attend plus rien de l'humain ; sans relevé, rien n'est dit", () => {
  const e = entretien(
    { etat: "ok", version: "1.0.0", error: null, liste: [verif("versions")], resultats: { versions: res("mauvais", 1, [ecart("OPS", "Un souci")]) }, illisibles: {}, enCours: {}, cibles: { versions: [{ nom: "OPS", sessionId: "s1" }] }, envois: { versions: { "0": { a: "OPS", at: MAINTENANT - H } } } } as unknown as MonitoringReport,
    MAINTENANT,
  );
  assert.equal(e.points.length, 0);
  assert.equal(e.demandes.length, 1);
  assert.match(e.demandes[0]!.phrase, /^Demandé à OPS à 11:00/);
  assert.equal(e.demandes[0]!.geste, null);
  assert.deepEqual(entretien(null, MAINTENANT), { points: [], demandes: [], jamais: [], bons: [], dernier: null });
});

test("la mesure des agents : une ligne par agent en panne, rien pour les autres", () => {
  const l = (nom: string, o: Partial<LigneSante>) => ({ key: nom, nom, battement: "bat", erreurs: [], leurre: { kind: "jamais" }, alertes: [], ...o }) as unknown as LigneSante;
  const p = pointsSante([l("Nova", {}), l("OPS", { battement: "muet", erreurs: [{}, {}] as unknown as LigneSante["erreurs"], alertes: ["muet"] })]);
  assert.equal(p.length, 1);
  assert.equal(p[0]!.titre, "OPS a un souci");
  assert.equal(p[0]!.phrase, "Ses contrôles automatiques ne répondent plus et 2 erreurs en 7 jours.");
});

const agentMaj = (name: string, o: { upToDate?: boolean | null; harnaisVersion?: string | null; aRedemarrer?: string[] } = {}) => ({ name, cwd: "C:/x/" + name, upToDate: true as boolean | null, harnaisVersion: "1.0.1" as string | null, harnaisDeclared: true, ...o });
const vieux = (name: string) => agentMaj(name, { upToDate: false, harnaisVersion: "1.0.0" });
const parc = (...agents: ReturnType<typeof agentMaj>[]) => ({ version: "1.0.1", agents });
const ligneMaj = (p: Point) => [p.ton, p.titre, p.phrase, p.geste?.texte ?? null];

test("mises à jour : une ancienne version se nomme jusqu'à trois agents, se compte au-delà, et le bouton les prend tous", () => {
  assert.deepEqual(misesAJour(null, {}, SANS_SUIVI), []);
  assert.deepEqual(misesAJour(parc(agentMaj("Nova"), agentMaj("X", { upToDate: null, harnaisVersion: null })), {}, SANS_SUIVI), []);
  const deux = misesAJour(parc(vieux("Nova"), vieux("OPS"), agentMaj("QA")), {}, SANS_SUIVI);
  assert.deepEqual(deux.map(ligneMaj), [["accent", "Nova et OPS ont une ancienne version", "1.0.0. La 1.0.1 est disponible.", "Les mettre à jour"]]);
  assert.deepEqual(deux[0]!.geste!.fait, { quoi: "maj", cwds: ["C:/x/Nova", "C:/x/OPS"] });
  assert.deepEqual(misesAJour(parc(vieux("Nova")), {}, SANS_SUIVI).map(ligneMaj), [["accent", "Nova a une ancienne version", "1.0.0. La 1.0.1 est disponible.", "Mettre à jour"]]);
  assert.equal(misesAJour(parc(...["A", "B", "C", "D"].map(vieux)), {}, SANS_SUIVI)[0]!.titre, "4 agents ont une ancienne version");
  assert.deepEqual(misesAJour(parc({ ...vieux("Nova"), harnaisDeclared: false }), {}, SANS_SUIVI), [], "un dossier sans le paquet ne se met pas à jour d'ici");
});

test("mises à jour : la même ligne passe d'un état à l'autre, et seul ce qui attend un clic se compte", () => {
  const cwds = ["C:/x/Nova", "C:/x/OPS"];
  const pendant = misesAJour(parc(vieux("Nova"), vieux("OPS"), vieux("QA")), {}, { ...SANS_SUIVI, maj: { cwds, fait: 1 } });
  assert.deepEqual(pendant.map(ligneMaj), [
    ["cours", "Mise à jour de Nova et OPS", "Tes agents peuvent continuer à travailler.", null],
    ["accent", "QA a une ancienne version", "1.0.0. La 1.0.1 est disponible.", null],
  ]);
  const prets = misesAJour(parc(agentMaj("Nova", { aRedemarrer: ["n"] }), agentMaj("OPS", { aRedemarrer: ["o"] }), agentMaj("QA", { aRedemarrer: ["q"] })), { n: { status: "idle" }, o: { status: "running" }, q: { status: "waiting_question" } }, { ...SANS_SUIVI, faits: cwds });
  assert.deepEqual(prets.map(ligneMaj), [
    ["accent", "Nova est à redémarrer", "La 1.0.1 est prête. Sa conversation reprend. Ce qu'il a lancé en arrière-plan s'arrête.", "Redémarrer"],
    ["muted", "OPS travaille", "La 1.0.1 est prête. Tu pourras le redémarrer quand il aura fini.", null],
    ["muted", "QA attend ta réponse", "La 1.0.1 est prête. Tu pourras le redémarrer quand il aura fini.", "Répondre"],
  ]);
  assert.equal(prets.filter(attendUnClic).length, 1);
  const rate = misesAJour(parc(vieux("OPS")), {}, { ...SANS_SUIVI, echecs: { "C:/x/OPS": "marché injoignable" } });
  assert.deepEqual(rate.map(ligneMaj), [["bad", "OPS n'a pas pu être mis à jour", "Il garde la 1.0.0 et peut travailler.", "Réessayer"]]);
  assert.match(rate[0]!.technique!, /marché injoignable/, "la raison du paquet reste dans le détail");
  const faits = misesAJour(parc(agentMaj("Nova"), agentMaj("OPS")), {}, { ...SANS_SUIVI, faits: cwds });
  assert.deepEqual(faits.map(ligneMaj), [["fait", "Nova et OPS sont à jour", "Ils utilisent la 1.0.1.", null]]);
  assert.equal(faits.filter(attendUnClic).length, 0);
  assert.equal(misesAJour(parc(agentMaj("Nova", { aRedemarrer: ["n"] })), { n: { status: "idle" } }, { ...SANS_SUIVI, redemarre: ["C:/x/Nova"] })[0]!.titre, "Nova redémarre");
});

test("mises à jour : l'accueil réunit au-delà de trois redémarrages et tait ceux qui travaillent ; deux agents du même nom gardent leur équipe", () => {
  const quatre = parc(...["A", "B", "C", "D"].map((n) => agentMaj(n, { aRedemarrer: [n] })));
  const tete = misesAJour(quatre, {}, SANS_SUIVI);
  assert.deepEqual(tete.map(ligneMaj), [
    ["accent", "4 agents sont à redémarrer", "Leurs conversations reprennent. Ce qu'ils ont lancé en arrière-plan s'arrête.", "Les redémarrer"],
    ...["A", "B", "C", "D"].map((n) => ["muted", n, "", "Redémarrer"]),
  ]);
  assert.deepEqual(tete[0]!.geste!.fait, { quoi: "redemarrer", cwds: ["C:/x/A", "C:/x/B", "C:/x/C", "C:/x/D"] });
  assert.equal(tete.filter(attendUnClic).length, 1, "un seul clic les redémarre tous");
  assert.deepEqual(misesAJour(quatre, {}, SANS_SUIVI, true).map(ligneMaj), [["accent", "4 agents sont à redémarrer", "La 1.0.1 est prête.", "Voir"]]);
  const h = parc(agentMaj("Nova", { aRedemarrer: ["n"] }), agentMaj("OPS", { aRedemarrer: ["o"] }));
  const maj = misesAJour(h, { n: { status: "idle" }, o: { status: "running" } }, SANS_SUIVI, true);
  assert.deepEqual(aFaire({ ...vide, maj }).map((p) => p.titre), ["Nova est à redémarrer"]);
  assert.equal(misesAJour(parc(vieux("Nova/OPS"), vieux("Site/OPS")), {}, SANS_SUIVI)[0]!.titre, "Nova/OPS et Site/OPS ont une ancienne version");
});

test("redémarrages : chaque ligne change sur place, et garde son rang jusqu'à ce qu'on quitte la page", () => {
  const h = parc(agentMaj("Atlas", { aRedemarrer: ["a"] }), agentMaj("Nova"), agentMaj("OPS", { aRedemarrer: ["o"] }), agentMaj("PO", { aRedemarrer: ["p"] }), agentMaj("QA"));
  const m = { ...SANS_SUIVI, faits: ["C:/x/QA", "C:/x/Nova"], relances: ["C:/x/QA", "C:/x/Nova"], neuves: { "C:/x/QA": "s-qa" }, redemarre: ["C:/x/PO"] };
  assert.deepEqual(misesAJour(h, { o: { status: "running" } }, m).map(ligneMaj), [
    ["accent", "Atlas est à redémarrer", "La 1.0.1 est prête. Sa conversation reprend. Ce qu'il a lancé en arrière-plan s'arrête.", "Redémarrer"],
    ["fait", "Nova est à jour", "Il utilise la 1.0.1.", null],
    ["muted", "OPS travaille", "La 1.0.1 est prête. Tu pourras le redémarrer quand il aura fini.", null],
    ["cours", "PO redémarre", "Sa conversation va reprendre où elle en était.", null],
    ["fait", "QA est à jour, dans une nouvelle conversation", "L'ancienne n'a pas pu reprendre. Tu peux toujours la relire.", "Ouvrir la session"],
  ]);
});

test("redémarrages : au travail dans une autre de ses sessions, l'agent n'a pas de bouton, ici comme sur sa page", () => {
  const nova = agentMaj("Nova", { aRedemarrer: ["vieille"] });
  const s = (status: string, o = {}) => ({ vieille: { status: "idle", cwd: "C:\\x\\Nova" }, autre: { status, cwd: "C:\\x\\Nova", ...o } });
  assert.equal(misesAJour(parc(nova), s("running"), SANS_SUIVI)[0]!.titre, "Nova travaille");
  assert.equal(versionAgent(nova, "1.0.1", s("running"), SANS_SUIVI).geste, null);
  assert.deepEqual(misesAJour(parc(nova), s("waiting_question"), SANS_SUIVI)[0]!.geste!.fait, { quoi: "session", id: "autre" });
  assert.equal(misesAJour(parc(nova), s("running", { archived: true }), SANS_SUIVI)[0]!.titre, "Nova est à redémarrer", "une session rangée ne compte pas");
  assert.equal(misesAJour(parc(nova), { ...s("idle"), ailleurs: { status: "running", cwd: "C:/x/OPS" } }, SANS_SUIVI)[0]!.titre, "Nova est à redémarrer");
});

test("mises à jour : la vérification des versions se tait pour un agent qui a déjà sa ligne, et pour lui seul", () => {
  const rep = { etat: "ok", version: "1.0.1", error: null, liste: [verif("versions")], resultats: { versions: res("mauvais", 1, [ecart("C:/x/Site/agents/OPS", "Un souci"), ecart("Site/QA", "Un souci"), ecart("poste", "Un souci")]) }, illisibles: {}, enCours: {}, cibles: {}, envois: {} } as unknown as MonitoringReport;
  assert.equal(entretien(rep, MAINTENANT).points.length, 3);
  assert.equal(entretien(rep, MAINTENANT, ["C:\\x\\Site\\agents\\OPS"]).points.length, 2);
  assert.equal(entretien(rep, MAINTENANT, ["C:/x/Site/agents/QA"]).points.length, 2, "« Projet/Agent » désigne son dossier");
  assert.equal(entretien(rep, MAINTENANT, ["C:/x/Autre/agents/QA"]).points.length, 3, "l'agent du même nom d'une autre équipe ne la cache pas");
});

test("la version d'un agent, sur sa page : les mêmes états, dits pour lui", () => {
  const v = (a: ReturnType<typeof agentMaj>, status = "idle", m = SANS_SUIVI) => {
    const p = versionAgent(a, "1.0.1", { s: { status } }, m);
    return [p.ton, p.phrase, p.geste?.texte ?? null];
  };
  assert.deepEqual(v(agentMaj("OPS")), [null, "1.0.1, à jour.", null]);
  assert.deepEqual(v(vieux("OPS")), ["accent", "1.0.0. La 1.0.1 est disponible.", "Mettre à jour"]);
  assert.deepEqual(v(agentMaj("OPS", { aRedemarrer: ["s"] })), ["accent", "La 1.0.1 est prête. Redémarrer arrête ce qu'il a lancé en arrière-plan.", "Redémarrer"]);
  assert.deepEqual(v(agentMaj("OPS", { aRedemarrer: ["s"] }), "running"), ["muted", "La 1.0.1 est prête. À redémarrer quand il aura fini.", null]);
  assert.deepEqual(v(agentMaj("OPS"), "idle", { ...SANS_SUIVI, faits: ["C:/x/OPS"] }), ["fait", "1.0.1, à jour.", null]);
  assert.deepEqual(v(agentMaj("OPS", { harnaisVersion: null })), [null, "Cet agent n'a pas d'outils partagés.", null]);
});

test("les agents : seuls d'abord, puis par équipe ; un dossier sans consignes n'en est pas un", () => {
  const a = (cwd: string, hasClaudeMd = true) => ({ name: cwd.split("/").pop()!, cwd, hasClaudeMd });
  const g = groupesAgents([a("C:/w/Nova"), a("C:/w/Boutique/agents/QA"), a("C:/w/Atlas"), a("C:/w/vide", false), a("C:/w/Boutique/agents/OPS")]);
  assert.deepEqual(g.map((x) => [x.nom, x.liste.map(nomCourt)]), [["Agents seuls", ["Atlas", "Nova"]], ["Équipe Boutique", ["OPS", "QA"]]]);
  assert.deepEqual(["running", "waiting_question", "idle"].map((status) => etatAgent({ status }).mot), ["Au travail", "T'attend", "Au repos"]);
  assert.equal(etatAgent(null).mot, "Au repos");
});

test("les agents : le service décide quand il le dit ; d'un service d'avant, les consignes", () => {
  const a = (cwd: string, hasClaudeMd: boolean, estAgent?: boolean) => ({ name: cwd.split("/").pop()!, cwd, hasClaudeMd, ...(estAgent === undefined ? {} : { estAgent }) });
  const noms = (l: ReturnType<typeof a>[]) => groupesAgents(l).flatMap((g) => g.liste.map(nomCourt));
  assert.deepEqual(noms([a("C:/w/depot", true, false), a("C:/w/Atlas", true, true)]), ["Atlas"]);
  assert.deepEqual(noms([a("C:/w/depot", true)]), ["depot"]);
});

test("ce que fait un agent, en une ligne, tiré de ses consignes ; sinon son rôle", () => {
  assert.equal(presentation("Tu es Nova, le développeur du site de la boutique : tu écris le code.", "executant"), "Le développeur du site de la boutique");
  assert.equal(presentation("Tu tiens les rapports du mois. Le reste suit.", "executant"), "Tient les rapports du mois");
  assert.equal(presentation(undefined, "conseiller"), "Conseille, sans toucher au code");
  assert.equal(presentation("Consignes actives", "executant"), "Fait le travail");
  assert.ok(presentation("mot ".repeat(60), "executant").length <= 91);
  assert.equal(presentation("Tu es PO, tu décides quoi faire et dans quel ordre.", "conseiller"), "", "une consigne qui parle à l'agent ne le présente pas à l'humain");
  assert.equal(presentation("Prépare tes rapports", "executant"), "");
  assert.equal(presentation("Tient la tête du tableau et le total", "executant"), "Tient la tête du tableau et le total", "« tê », « ta », « to » dans un mot ne comptent pas");
});

test("la page d'un agent : son travail, ses outils, ses documents et ses longues conversations en clair", () => {
  assert.equal(phraseTravail({ title: "t", current: "Accès.", done: 0, total: 10 }, 3), "Étape 1 sur 10, Accès.");
  assert.equal(phraseTravail({ title: "t", current: null, done: 4, total: 4 }, 3), "Ses 4 étapes sont finies.");
  assert.equal(phraseTravail(null, 0), "Rien de noté pour l'instant.");
  assert.equal(phraseOutilsAgent(3, 16), "3 sur 16. Moins il en a, plus il est rapide.");
  assert.equal(nomDocument({ name: "CLAUDE.md", relPath: "CLAUDE.md" }), "Ses consignes");
  assert.equal(nomDocument({ name: "base-de_donnees.md", relPath: "x" }), "Base de donnees");
  assert.equal(lireResume({ autoCompact: false } as never), "non");
  assert.equal(lireResume(null), "auto");
  assert.equal(ecrireResume({ autoCompact: true } as never, "auto"), null, "une exception vide disparaît");
  assert.deepEqual(ecrireResume({ compactAt: 5 } as never, "non"), { compactAt: 5, autoCompact: false }, "les autres réglages restent");
});

test("la sauvegarde d'un agent : la sienne, ou celle de son équipe", () => {
  const inv = { unites: [{ nom: "Nova", sorte: "agent", dossier: "C:\\w\\Nova" }, { nom: "Boutique", sorte: "equipe", dossier: "C:\\w\\Boutique" }] } as unknown as SauvegardeInventaire;
  assert.equal(uniteDe(inv, "c:/w/nova/")!.sienne, true);
  assert.deepEqual([uniteDe(inv, "C:/w/Boutique/agents/QA")!.unite.nom, uniteDe(inv, "C:/w/Boutique/agents/QA")!.sienne], ["Boutique", false]);
  assert.equal(uniteDe(inv, "C:/w/Boutique2"), null, "un dossier voisin au nom proche n'est pas de l'équipe");
  assert.equal(uniteDe(null, "C:/w/Nova"), null);
});

test("les outils : le début du message, les services sans doublon, la recherche", () => {
  assert.equal(texteUtiliser("/parcours · harnais parcours range"), "/parcours ");
  assert.equal(texteUtiliser("harnais ecart AVANT.png APRES.png"), "Utilise « harnais ecart » pour ");
  assert.equal(texteUtiliser("harnais pbi carte | cherche | connexion"), "Utilise « harnais pbi » pour ");
  assert.deepEqual(
    servicesBranches([
      { name: "drive", provider: "claude", scope: "user", transport: "stdio" },
      { name: "drive", provider: "antigravity", scope: "user", transport: "stdio" },
      { name: "base", provider: "claude", scope: "project", transport: "http" },
    ]).map((x) => [x.nom, x.phrase]),
    [["base", "Pour tes agents Claude, dans ce projet."], ["drive", "Pour tes agents Antigravity et Claude."]],
  );
  const pour = (provider: string) => servicesBranches([{ name: "x", provider, scope: "user", transport: "http" }])[0]!.phrase;
  assert.equal(pour("claude"), "Pour tes agents Claude.");
  assert.equal(pour("shared"), "Pour tous tes agents.");
  assert.equal(trouve("capt deux", "Comparer deux captures"), true);
  assert.equal(trouve("deux rapport", "Comparer deux captures"), false);
  assert.equal(liste(["a", "b", "c", "d", "e"]), "a, b, c et 2 autres");
  assert.deepEqual([duree(20_000), duree(12 * 60_000), duree(3 * H), duree(120 * H)], ["1 min", "12 min", "3 h", "5 jours"]);
});

const lire = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

test("les Réglages ne parlent que de l'app : les comptes d'abord, et un renvoi vers l'Atelier", () => {
  const src = lire("components/Sheets.tsx");
  const bloc = src.slice(src.indexOf("const SETTINGS_TABS"), src.indexOf("];", src.indexOf("const SETTINGS_TABS")));
  assert.deepEqual([...bloc.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]), ["Comptes", "Apparence", "Raccourcis", "Système", "Accès distant", "Liste"]);
  assert.match(src, /Réglages de HUD/);
  assert.match(src, /Agents, outils et sauvegarde/);
});

test("la liste n'ouvre plus l'atelier par trois entrées : il a son onglet ; créer un agent reste dans la barre", () => {
  const chrome = lire("components/Chrome.tsx");
  for (const vieux of ["Outils & Atelier", "Agents & Mémoire", "Benchmark Modèles"]) assert.doesNotMatch(chrome, new RegExp(`>${vieux}<`), vieux);
  // L'humain, 28/12 : « la feature la plus importante sur la barre de gauche […] il fallait la garder ».
  assert.match(chrome, /tab === "code" && \(\s*<button onClick=\{\(\) => set\(\{ sheet: "create_agent" \}\)\}[\s\S]{0,260}>Créer agent \/ équipe</);
  assert.match(chrome, /\{ONGLETS_TRAVAIL\.map\(\(t\) => \(/);
  assert.deepEqual([...ONGLETS_TRAVAIL], ["code", "pages", "atelier"]);
  assert.match(chrome, /<LigneConversations /, "les conversations restent à portée, à part (Designer, 28/12)");
  assert.match(lire("lib/store.ts"), /export type Tab = "code" \| "chat" \| "pages" \| "atelier"/);
});

test("le dernier « À faire » se garde par poste ; illisible ou refusé, il vaut « jamais lu »", () => {
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  const p = [{ cle: "copie", ton: "accent" as const, titre: "T", phrase: "P", geste: null }];
  assert.equal(dernierAFaire(null, s), null);
  garderAFaire(null, p, s);
  assert.deepEqual(dernierAFaire(null, s), p);
  assert.equal(dernierAFaire("autre", s), null);
  m.set([...m.keys()][0]!, "[{}]");
  assert.equal(dernierAFaire(null, s), null);
  const refuse = { getItem: () => { throw new Error("refusé"); }, setItem: () => { throw new Error("plein"); } };
  assert.equal(dernierAFaire(null, refuse), null);
  assert.doesNotThrow(() => garderAFaire(null, p, refuse));
});

test("OpenCode : l'écran dit ce que HUD ne lit ni ne règle chez lui", () => {
  assert.match(HORS_HUD.services, /OpenCode/);
  assert.match(HORS_HUD.extensions, /OpenCode/);
  assert.match(lire("components/AtelierTaches.tsx"), /HORS_HUD\[sorte\]/);
  assert.match(lire("components/PlusMenu.tsx"), /HORS_HUD\.services/);
});

test("les Réglages : les autorisations lues sont dites celles de Claude, aucun titre ne s'arrête à deux moteurs", () => {
  const src = lire("components/Sheets.tsx");
  assert.match(src, /title="Règles d'autorisation de Claude"/);
  assert.match(src, /Lues dans les réglages de Claude seul/);
  assert.doesNotMatch(src, /Claude \+ Antigravity"|\(Claude \+ Antigravity\)|\(Claude \/ Antigravity\)/);
});

test("la ligne « Gardes » ne paraît que pour un agent Claude dont les gardes manquent", () => {
  assert.equal(gardesAgent({ gardesManquantes: true }, "claude")?.phrase, "Pas actives dans son dossier : Claude n'y charge ni le briefing ni les protections du harnais.");
  assert.equal(gardesAgent({ gardesManquantes: false }, "claude"), null);
  assert.equal(gardesAgent({}, "claude"), null);
  assert.equal(gardesAgent({ gardesManquantes: true }, "antigravity"), null);
});
