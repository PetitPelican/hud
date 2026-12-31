import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { TodoGeste, TodoLigne } from "../../../packages/protocol/src/todo.ts";
import { lireTodo } from "../src/todo-lecture.ts";
import { reecrire } from "../src/todo-fichier.ts";
import { NotesTodo } from "../src/todo-notes.ts";
import { Store } from "../src/store.ts";
import { Todos } from "../src/todo.ts";

const EXEMPLE = `# À faire

- [ ] !haut @user **Garder l'offre gratuite ? oui / non** Les dix applications la gardent.

## Parcours — Refaire la page tarifs
- [x] 1. Relever les textes actuels — sortie : la liste des textes
- [>] 2. Comparer dix applications (offres gratuites seulement) — sortie : un tableau — contrôle : \`python verifier.py\`
- [ ] 3. Écrire les trois offres — sortie : trois textes relus

## Demandes
- [ ] Réécrire les questions fréquentes
      en garder quatre
- [ ] Alléger les images
- [ ] Préparer la lettre
- [~] Changer les photos
- [x] Mettre l'adresse à jour
`;

function monter(texte: string | null = EXEMPLE) {
  const racine = mkdtempSync(join(tmpdir(), "hud-todo-"));
  const mind = join(racine, "Agent", "brain", "mind");
  mkdirSync(mind, { recursive: true });
  const chemin = join(mind, "todo.md");
  if (texte !== null) writeFileSync(chemin, texte);
  const store = new Store(":memory:");
  const notes = new NotesTodo(store);
  const envois: string[] = [];
  const todos = new Todos({ roots: [racine], notes, maintenant: async (_s, t) => void envois.push(t) });
  const s = { id: "s1", cwd: join(racine, "Agent"), kind: "code" };
  const lignes = (): TodoLigne[] => (todos.vue(s) as { lignes: TodoLigne[] }).lignes;
  const de = (debut: string) => lignes().find((l) => l.t.startsWith(debut))!;
  const lire = () => readFileSync(chemin, "utf8");
  return { racine, chemin, mind, notes, envois, todos, s, lignes, de, lire, fin: () => (store.close(), rmSync(racine, { recursive: true, force: true })) };
}
const pleines = (t: string) => t.split(/\r?\n/).filter((l) => l.trim()).sort();
/** Chaque ligne d'avant est encore là après, dans la liste ou aux archives. */
function rienDePerdu(avant: string, ...apres: string[]) {
  const reste = apres.flatMap(pleines);
  for (const l of pleines(avant)) {
    const i = reste.findIndex((r) => r === l || r.startsWith(l + " — venu de «"));
    assert.ok(i >= 0, "ligne perdue : " + l);
    reste.splice(i, 1);
  }
}

test("lecture : les états, le chantier, le titre court, le choix et « Fini quand »", () => {
  const L = lireTodo(EXEMPLE).rangs.map((r) => r.vue);
  assert.deepEqual(L.map((l) => l.s), ["attend", "cours", "suite", "suite", "suite", "comm", "fini"]);
  assert.equal(L[0]!.t, "Garder l'offre gratuite ?");
  assert.match(L[0]!.d, /^Choix : oui \/ non\./);
  assert.equal(L[1]!.t, "Refaire la page tarifs");
  assert.equal(L[1]!.n, 2);
  assert.equal(L[1]!.fin, "un tableau");
  assert.deepEqual(L[1]!.etapes!.map((e) => e.etat), ["fait", "ici", "a-faire"]);
  assert.equal(L[1]!.etapes![1]!.titre, "Comparer dix applications");
});

const titres = (...l: string[]) => lireTodo(l.map((x) => `- [ ] ${x}\n`).join("")).rangs.map((r) => r.vue.t);

test("titre court : la provenance qui ouvre la ligne ne mange pas la tâche, elle reste dans le détail", () => {
  const lignes = [
    "QA, 30/12, V0 : P0.2 ParcoursDuCompte 0/11 sur compte neuf, sept essais à rejouer",
    "QA, 30/12, V1 : 1.11 modèles de la base, 95 tables et essai d'empreinte",
    "QA, 30/12, V2 : 3.9 ancienne app, une panne n'est plus un refus",
    "QA, 31/12, 16 h 30 : relire la page des tarifs",
    "**QA, 31/12, V3** : ranger les images",
    "!haut Marie Dupont, lot B — écrire la lettre",
  ];
  assert.deepEqual(titres(...lignes), [
    "P0.2 ParcoursDuCompte 0/11 sur compte neuf",
    "1.11 modèles de la base, 95 tables et essai d'empreinte",
    "3.9 ancienne app, une panne n'est plus un refus",
    "Relire la page des tarifs",
    "Ranger les images",
    "Écrire la lettre",
  ]);
  assert.match(lireTodo(`- [ ] ${lignes[0]}\n`).rangs[0]!.vue.d, /^QA, 30\/12, V0 : P0\.2 .* sept essais à rejouer$/);
  // Les étapes d'un chantier passent par le même chemin.
  const e = lireTodo(`## Parcours — Audit\n${lignes.slice(0, 3).map((l) => `- [ ] ${l}\n`).join("")}`).rangs[0]!.vue.etapes!;
  assert.equal(new Set(e.map((x) => x.titre)).size, 3);
});

test("titre court : un vrai titre se coupe à ses deux-points, un début trop court garde sa suite", () => {
  assert.deepEqual(titres("Refaire la page des tarifs publics : trois offres, un tableau, et les liens vers chaque application"), ["Refaire la page des tarifs publics"]);
  assert.deepEqual(titres("Site public : reprendre la page des tarifs avec ses trois offres, puis les liens"), ["Site public : reprendre la page des tarifs avec ses trois…"]);
  assert.deepEqual(titres("Publier V2 : relire, puis envoyer", "P1 — anglais par défaut"), ["Publier V2 : relire, puis envoyer", "P1 — anglais par défaut"]);
});

test("titre court : deux tâches au même début ont chacune le leur ; deux lignes identiques gardent le même", () => {
  const debut = "Retour de la contre-expertise du site";
  assert.deepEqual(titres(`${debut} : la page des tarifs dépasse au téléphone`, `${debut} : le lien du pied de page ne répond pas`), ["La page des tarifs dépasse au téléphone", "Le lien du pied de page ne répond pas"]);
  assert.deepEqual(titres("Alléger les images", "Alléger les images"), ["Alléger les images", "Alléger les images"]);
});

const GESTES: [string, (m: ReturnType<typeof monter>) => TodoGeste][] = [
  ["déplacer vers le haut", (m) => ({ type: "deplacer", cle: m.de("Préparer").cle, avant: m.de("Réécrire").cle })],
  ["déplacer à la fin", (m) => ({ type: "deplacer", cle: m.de("Réécrire").cle, avant: null })],
  ["mettre en premier", (m) => ({ type: "premier", cle: m.de("Préparer").cle })],
  ["cocher", (m) => ({ type: "cocher", cle: m.de("Alléger").cle, fait: true })],
  ["cocher l'étape du chantier", (m) => ({ type: "cocher", cle: m.de("Refaire").etape!, fait: true })],
  ["ajouter", () => ({ type: "ajouter", texte: "Une de plus\n- [x] injectée" })],
  ["retirer", (m) => ({ type: "retirer", cle: m.de("Réécrire").cle })],
  ["retirer un chantier", (m) => ({ type: "retirer", cle: m.de("Refaire").cle })],
  ["faire maintenant", (m) => ({ type: "maintenant", cle: m.de("Alléger").cle })],
];

for (const crlf of [false, true])
  for (const [nom, geste] of GESTES)
    test(`${nom} (${crlf ? "CRLF et BOM" : "LF"}) : aucune ligne perdue, fins de ligne gardées, annuler rend le fichier à l'octet`, async () => {
      const texte = crlf ? "\uFEFF" + EXEMPLE.replace(/\n/g, "\r\n") : EXEMPLE;
      const m = monter(texte);
      try {
        const r = await m.todos.geste(m.s, geste(m));
        const apres = m.lire();
        assert.notEqual(apres, texte);
        const archives = join(m.mind, "todo-fait.md");
        const neutre = (t: string) => t.replace(/^\uFEFF/, "").replace(/\[[ x>~]\]/g, "[ ]");
        rienDePerdu(neutre(texte), neutre(apres), existsSync(archives) ? neutre(readFileSync(archives, "utf8")) : "");
        if (crlf) assert.ok(apres.startsWith("\uFEFF") && !/(?<!\r)\n/.test(apres));
        else assert.ok(!apres.includes("\r"));
        m.todos.annuler(m.s, r.annule);
        assert.equal(m.lire(), texte);
        if (existsSync(archives)) assert.ok(!readFileSync(archives, "utf8").includes("questions fréquentes"));
        assert.deepEqual(readdirSync(m.mind).filter((f) => f.includes("hud")), []);
      } finally {
        m.fin();
      }
    });

test("un fichier sans fin de ligne finale la garde absente", async () => {
  const m = monter("## A\n- [ ] un\n- [ ] deux");
  try {
    await m.todos.geste(m.s, { type: "premier", cle: m.de("Deux").cle });
    assert.equal(m.lire(), "## A\n- [ ] deux\n- [ ] un");
  } finally {
    m.fin();
  }
});

test("une tâche qui change de section garde la trace de l'ancien titre, et la rend en revenant", async () => {
  const m = monter("## A\n- [ ] un\n  suite\n\n## B\n- [ ] deux\n- [ ] trois\n");
  try {
    const r = await m.todos.geste(m.s, { type: "deplacer", cle: m.de("Trois").cle, avant: m.de("Un").cle });
    assert.equal(m.lire(), "## A\n- [ ] trois — venu de « B »\n- [ ] un\n  suite\n\n## B\n- [ ] deux\n");
    await m.todos.geste(m.s, { type: "deplacer", cle: r.cle!, avant: null });
    assert.equal(m.lire(), "## A\n- [ ] un\n  suite\n\n## B\n- [ ] deux\n- [ ] trois\n");
  } finally {
    m.fin();
  }
});

test("un chantier se déplace d'un bloc et n'emporte pas les tâches voisines ; une tâche posée après lui n'en devient pas une étape", async () => {
  const texte = "## Parcours — Un\n- [ ] a\n- [ ] b\n\n## Libres\n- [ ] x\n- [ ] y\n";
  const m = monter(texte);
  try {
    await m.todos.geste(m.s, { type: "deplacer", cle: m.de("Un").cle, avant: m.de("Y").cle });
    assert.deepEqual(m.lignes().map((l) => [l.t, l.etapes?.length]), [["X", undefined], ["Un", 2], ["Y", undefined]]);
    await m.todos.geste(m.s, { type: "deplacer", cle: m.de("X").cle, avant: null });
    assert.deepEqual(m.lignes().map((l) => [l.t, l.etapes?.length]), [["Un", 2], ["Y", undefined], ["X", undefined]]);
    await m.todos.geste(m.s, { type: "deplacer", cle: m.de("Un").cle, avant: null });
    await m.todos.geste(m.s, { type: "ajouter", texte: "z" });
    assert.deepEqual(m.lignes().map((l) => [l.t, l.etapes?.length]), [["Y", undefined], ["X", undefined], ["Un", 2], ["Z", undefined]]);
    rienDePerdu(texte, m.lire());
  } finally {
    m.fin();
  }
});

test("faire maintenant : la tâche choisie passe en cours, l'ancienne en tête d'Ensuite, message tout de suite et aucune note", async () => {
  const m = monter("- [>] ancienne\n- [ ] une\n- [ ] choisie\n");
  try {
    await m.todos.geste(m.s, { type: "maintenant", cle: m.de("Choisie").cle });
    assert.deepEqual(m.lignes().map((l) => [l.t, l.s]), [["Ancienne", "suite"], ["Une", "suite"], ["Choisie", "cours"]]);
    assert.equal(m.envois.length, 1);
    assert.match(m.envois[0]!, /Choisie/);
    assert.equal(m.notes.bloc("s1"), null);
  } finally {
    m.fin();
  }
});

test("ordre, case, ajout : aucun message, une ligne pour le prochain ; annulé avant d'être lu, il n'en reste rien", async () => {
  const m = monter();
  try {
    const r = await m.todos.geste(m.s, { type: "cocher", cle: m.de("Alléger").cle, fait: true });
    assert.equal(m.envois.length, 0);
    assert.match(m.notes.bloc("s1")!.texte, /L'humain a changé ta todo : cochée comme faite : « Alléger les images »/);
    m.todos.annuler(m.s, r.annule);
    assert.equal(m.notes.bloc("s1"), null);
    assert.throws(() => m.todos.annuler(m.s, r.annule), /ne s'annule plus/);
  } finally {
    m.fin();
  }
});

test("annuler défait le geste seul, jamais ce que l'agent a écrit depuis", async () => {
  const m = monter();
  try {
    const r = await m.todos.geste(m.s, { type: "premier", cle: m.de("Préparer").cle });
    const agent = m.lire().replace("- [>] 2.", "- [x] 2.") + "- [ ] notée par l'agent\n";
    writeFileSync(m.chemin, agent);
    m.todos.annuler(m.s, r.annule);
    assert.equal(m.lire(), EXEMPLE.replace("- [>] 2.", "- [x] 2.") + "- [ ] notée par l'agent\n");
  } finally {
    m.fin();
  }
});

test("annuler un retrait après que l'agent a écrit : la tâche revient, les archives perdent le seul ajout", async () => {
  const m = monter();
  try {
    const r = await m.todos.geste(m.s, { type: "retirer", cle: m.de("Alléger").cle });
    writeFileSync(m.chemin, m.lire().replace("- [ ] Préparer la lettre", "- [ ] Préparer la lettre\n- [ ] notée par l'agent"));
    m.todos.annuler(m.s, r.annule);
    assert.equal(m.lire(), EXEMPLE.replace("- [ ] Préparer la lettre", "- [ ] Préparer la lettre\n- [ ] notée par l'agent"));
    assert.ok(!readFileSync(join(m.mind, "todo-fait.md"), "utf8").includes("Alléger"));
  } finally {
    m.fin();
  }
});

test("tâche disparue ou devenue ambiguë : rien n'est écrit, et c'est dit", async () => {
  const m = monter("- [ ] pareil\n- [ ] autre\n");
  try {
    const cle = m.de("Pareil").cle;
    writeFileSync(m.chemin, "- [ ] changé\n- [ ] autre\n");
    await assert.rejects(m.todos.geste(m.s, { type: "cocher", cle, fait: true }), /L'agent vient de changer sa liste/);
    await assert.rejects(m.todos.geste(m.s, { type: "retirer", cle }), /L'agent vient de changer sa liste/);
    writeFileSync(m.chemin, "- [ ] pareil\n- [ ] autre\n- [ ] pareil\n");
    await assert.rejects(m.todos.geste(m.s, { type: "premier", cle }), /Deux lignes identiques/);
    assert.equal(m.lire(), "- [ ] pareil\n- [ ] autre\n- [ ] pareil\n");
    assert.ok(!existsSync(join(m.mind, "todo-fait.md")));
  } finally {
    m.fin();
  }
});

test("le fichier changé entre la lecture et l'écriture : le geste se refait sur la version neuve", () => {
  const m = monter("a\n");
  try {
    let fois = 0;
    const r = reecrire(m.chemin, (texte) => {
      if (++fois === 1) writeFileSync(m.chemin, "a\nb\n");
      return { texte: texte + "hud\n", rendu: null };
    });
    assert.equal(fois, 2);
    assert.equal(r.apres, "a\nb\nhud\n");
    assert.equal(m.lire(), "a\nb\nhud\n");
  } finally {
    m.fin();
  }
});

test("un second programme écrit en même temps, en boucle : aucune de ses lignes n'est perdue, ni aucune de celles d'avant", async (t) => {
  const m = monter("- [ ] un\n- [ ] deux\n");
  // Il écrit comme un agent : relit, ajoute une ligne, pose à côté puis renomme ; avant de poser, il revérifie que le
  // fichier n'a pas bougé (la garde « modifié depuis la lecture » de l'outil d'écriture).
  const script = `
    const fs = require("node:fs"); const p = process.argv[1]; let n = 0;
    const lire = () => { try { return fs.readFileSync(p, "utf8"); } catch (e) { if (e.code === "ENOENT" || e.code === "EPERM" || e.code === "EBUSY") return null; throw e; } };
    const pas = () => {
      if (n >= 150) return console.log("fini");
      const avant = lire();
      if (avant !== null) {
        fs.writeFileSync(p + ".agent", avant + "- [ ] agent " + n + "\\n");
        if (lire() === avant) { try { fs.renameSync(p + ".agent", p); n++; } catch (e) { if (!["EPERM","EBUSY","EACCES"].includes(e.code)) throw e; } }
      }
      setTimeout(pas, 1);
    };
    console.log("prêt"); pas();`;
  const autre = spawn(process.execPath, ["-e", script, m.chemin], { stdio: ["ignore", "pipe", "inherit"] });
  let sortie = "";
  autre.stdout.on("data", (d) => (sortie += d));
  const fini = new Promise<number | null>((r) => autre.on("close", r));
  try {
    while (!sortie.includes("prêt")) await new Promise((r) => setTimeout(r, 5));
    let poses = 0;
    while (!sortie.includes("fini")) {
      reecrire(m.chemin, (t) => ({ texte: t + `- [ ] hud ${poses}\n`, rendu: null }), 500);
      poses++;
      await new Promise((r) => setTimeout(r, 3));
    }
    assert.equal(await fini, 0);
    const lignes = m.lire().split("\n");
    for (let i = 0; i < 150; i++) assert.ok(lignes.includes(`- [ ] agent ${i}`), "ligne de l'agent perdue : " + i);
    assert.ok(poses > 20, "trop peu d'écritures croisées : " + poses);
    // Une des nôtres peut sauter dans la fenêtre du second programme (entre sa relecture et son renommage), que rien
    // côté HUD ne ferme : on la compte, sans seuil.
    const gardees = Array.from({ length: poses }, (_, i) => i).filter((i) => lignes.includes(`- [ ] hud ${i}`)).length;
    t.diagnostic(`nos lignes gardées : ${gardees} sur ${poses}`);
    assert.ok(gardees > 0);
    assert.ok(lignes.includes("- [ ] un") && lignes.includes("- [ ] deux"));
  } finally {
    autre.kill();
    m.fin();
  }
});

test("le chemin vient de la session : hors des racines, refus ; sans mémoire ni todo, pas de liste ; mémoire seule, elle naît", async () => {
  const m = monter(null);
  try {
    assert.throws(() => m.todos.vue({ id: "x", cwd: tmpdir() }), /hors des dossiers autorisés/);
    mkdirSync(join(m.racine, "Nu"));
    assert.deepEqual(m.todos.vue({ id: "x", cwd: join(m.racine, "Nu") }), { presente: false });
    assert.deepEqual(m.todos.vue(m.s), { presente: true, lignes: [] });
    await m.todos.geste(m.s, { type: "ajouter", texte: "première" });
    assert.equal(m.lire(), "# À faire\n\n- [ ] première\n");
  } finally {
    m.fin();
  }
});
