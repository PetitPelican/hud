// Ce que HUD fait de plus qu'une conversation : modèles, livrables, file d'attente, tâches de l'agent, réseau privé.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { SCHEMA_VERSION } from "../../apps/daemon/src/benchmarks.ts";
import { attendre, demarrerHud, ETROIT, jouer, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";

let hud: Hud;
let projet: string;
before(async () => {
  hud = await demarrerHud();
  projet = join(hud.projets, "Projet-essai");
});
after(() => hud?.fermer());

const envoyer = async (p: Page, texte: string) => {
  await p.ecrire("Message à l'agent", texte);
  await p.cliquer(/^(Envoyer|Ajouter à la file d'attente)$/);
};
/** L'accueil de l'Atelier lu : avant, ses cartes arrivent encore et descendent le sommaire du téléphone. */
const ouvrirAtelier = async (p: Page) => {
  await p.cliquer("Atelier");
  await p.voir("au travail.");
};
const libre = (p: Page) => attendre("la fin du tour", () => p.lire<boolean>(`![...document.querySelectorAll('[aria-label="Interrompre"]')].some((e) => e.offsetParent)`));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const) {
  test(`${ou} : changer de modèle`, () =>
    jouer(hud, `modèles ${ou}`, taille, async (p) => {
      await p.aller(await session(hud, projet));
      await envoyer(p, "bonjour");
      await p.cliquer(/^Modèle : /);
      await p.cliquer(/^Grand/);
      await attendre("le modèle Grand en service", () => p.lire<boolean>(`Boolean(document.querySelector('button[aria-label^="Modèle : Grand"]'))`));
    }));

  test(`${ou} : une page écrite par l'agent s'ouvre en aperçu, puis se ferme`, () =>
    jouer(hud, `aperçu ${ou}`, taille, async (p) => {
      await p.aller(await session(hud, projet));
      await envoyer(p, "une page");
      await p.voir("La page est écrite");
      await p.cliquer("Ouvrir Compteur");
      const cadre = `document.querySelector('aside[aria-label="Fichier ouvert"] iframe')`;
      const adresse = await attendre("le cadre de l'aperçu", () => p.lire<string | null>(`${cadre}?.src || null`));
      assert.match(await (await fetch(adresse)).text(), /Compteur/);
      assert.ok(!(await p.lire<string>(`${cadre}.getAttribute('sandbox') ?? 'aucun'`)).includes("allow-same-origin"), "la page de l'agent reste isolée de HUD");
      await p.cliquer("Fermer", "aside[aria-label='Fichier ouvert'] button");
      await attendre("l'aperçu fermé", () => p.lire<boolean>(`!document.querySelector('aside[aria-label="Fichier ouvert"]')`));
    }));

  test(`${ou} : un message envoyé pendant un tour attend, puis part`, () =>
    jouer(hud, `file ${ou}`, taille, async (p) => {
      await p.aller(await session(hud, projet));
      await envoyer(p, "sois lent");
      await p.voir("j'attends…");
      await envoyer(p, "répète le héron");
      await attendre("le message dans la file", () => p.lire<boolean>(`document.querySelector('[aria-label="File d\\'attente des messages"]')?.innerText.includes('répète le héron')`));
      assert.ok(!(await p.texte()).includes("reçu :"), "il n'est pas parti avant la fin du tour");
      await p.cliquer("Interrompre");
      const reprendre = /^Reprendre/;
      await attendre("la suite", async () => (await p.texte()).includes("reçu :") || (await p.lire<boolean>(`[...document.querySelectorAll('button')].some((b) => ${reprendre}.test(b.innerText.trim()))`)));
      if (!(await p.texte()).includes("reçu :")) await p.cliquer(reprendre);
      await p.voir("reçu : répète le héron");
      await libre(p);
    }));

  test(`${ou} : redémarrer un agent, sa conversation reprend`, () =>
    jouer(hud, `redémarrer ${ou}`, taille, async (p) => {
      await p.aller(await session(hud, projet));
      await envoyer(p, "répète la loutre");
      await p.voir("reçu : répète la loutre");
      await libre(p);
      await p.cliquer("Actions sur la session");
      await p.cliquer(/^Redémarrer/);
      await p.voir("a redémarré, sa conversation reprend.");
      await envoyer(p, "répète le castor");
      await p.voir("reçu : répète le castor");
      assert.ok((await p.texte()).includes("reçu : répète la loutre"), "ce qui était dit avant est toujours là");
    }));

  test(`${ou} : la liste des mots à ne jamais envoyer s'écrit, et ne s'affiche plus une fois fermée`, () =>
    jouer(hud, `mots à protéger ${ou}`, taille, async (p) => {
      const liste = join(hud.maison, ".claude", "harnais-sauvegarde-mentions");
      rmSync(liste, { force: true });
      await ouvrirAtelier(p);
      await p.cliquer(/^Sauvegarde/);
      await p.voir("Pas encore de liste de mots à ne jamais envoyer");
      await p.cliquer("Écrire mes mots");
      await p.ecrire("Tes mots, un par ligne", "ProjetZephyr");
      await p.cliquer("Enregistrer");
      await p.voir("1 mot à ne jamais envoyer");
      assert.ok(existsSync(liste) && readFileSync(liste, "utf8").includes("ProjetZephyr"));
      assert.ok(!(await p.texte()).includes("ProjetZephyr"), "les mots ne restent pas à l'écran");
    }));
}

test("ordinateur : cocher une tâche de l'agent change son fichier, « Annuler » le rend à l'identique", () =>
  jouer(hud, "todo ordinateur", ORDINATEUR, async (p) => {
    const agent = join(hud.projets, "Equipe", "agents", "QA");
    const fichier = join(agent, "brain", "mind", "todo.md");
    const avant = "# À faire\n\n- [>] Relire la page\n- [ ] Corriger le menu\n- [ ] Écrire la note\n";
    mkdirSync(join(agent, "brain", "mind"), { recursive: true });
    writeFileSync(fichier, avant);
    await p.aller(await session(hud, agent));
    await p.voir("Corriger le menu");
    await p.cliquer("Marquer comme fait : Corriger le menu");
    await attendre("la case cochée dans le fichier", () => readFileSync(fichier, "utf8").includes("- [x] Corriger le menu"));
    await p.cliquer("Annuler");
    await attendre("le fichier d'avant", () => readFileSync(fichier, "utf8") === avant);
  }));

const onglet = "[role=tablist][aria-label='Panneaux de droite'] [role=tab]";

test("ordinateur : faire un commit des fichiers choisis, puis le pousser", () =>
  jouer(hud, "git ordinateur", ORDINATEUR, async (p) => {
    const depot = join(hud.projets, "Depot-essai");
    const serveur = join(hud.maison, "serveur.git");
    const git = (...a: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...a], { cwd: depot, encoding: "utf8" }).trim();
    mkdirSync(depot, { recursive: true });
    execFileSync("git", ["init", "-q", "--bare", serveur]);
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Essai");
    git("config", "user.email", "essai@example.invalid");
    writeFileSync(join(depot, "page.txt"), "un\n");
    git("add", ".");
    git("commit", "-q", "-m", "Départ");
    git("remote", "add", "origin", serveur);
    git("push", "-q", "-u", "origin", "main");
    writeFileSync(join(depot, "page.txt"), "deux\n");
    writeFileSync(join(depot, "ailleurs.txt"), "pas pris\n");

    await p.aller(await session(hud, depot));
    await p.cliquer("Git", onglet);
    await p.cliquer("Prendre page.txt", "[role=checkbox]");
    await p.ecrire("Message du commit", "La page dit deux");
    await p.cliquer("Commit de 1 fichier", "button[type=submit]");
    await attendre("le commit", () => git("log", "-1", "--format=%s") === "La page dit deux");
    assert.equal(git("show", "--name-only", "--format=", "HEAD"), "page.txt", "seul le fichier coché est pris");
    assert.notEqual(git("rev-parse", "HEAD"), git("--git-dir", serveur, "rev-parse", "main"), "rien n'est parti avant qu'on pousse");
    await p.cliquer("Pousser 1 commit");
    await p.voir("Pousser 1 commit sur origin");
    await p.cliquer(/^Pousser/, "[role=dialog] button");
    await attendre("le commit sur le serveur", () => git("rev-parse", "HEAD") === git("--git-dir", serveur, "rev-parse", "main"));
  }));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : répondre à une question de l'agent depuis le Backlog`, () =>
    jouer(hud, `backlog ${ou}`, taille, async (p) => {
      await p.aller(await session(hud, projet));
      await envoyer(p, "question claude");
      await p.voir("L'agent te pose une question");
      if (taille.tactile) await p.cliquer("Afficher ou masquer les détails de la session");
      await p.cliquer("Backlog : une question attend ta réponse", onglet);
      const ici = "aside[aria-label=Backlog] button";
      await p.cliquer(/^Quelle couleur/, ici);
      // Une question à choix unique : un clic envoie, comme sur la carte.
      await p.cliquer(/^. Vert$/, ici);
      await p.voir("Aucune question en attente");
      if (taille.tactile) await p.cliquer("Fermer");
      await p.voir("Vert");
      await libre(p);
    }));

test("ordinateur : une question notée dans la todo de l'agent s'ouvre dans le Backlog, sa réponse part de là", () =>
  jouer(hud, "todo vers backlog", ORDINATEUR, async (p) => {
    const agent = join(hud.projets, "Equipe", "agents", "PO");
    mkdirSync(join(agent, "brain", "mind"), { recursive: true });
    writeFileSync(join(agent, "brain", "mind", "todo.md"), "# À faire\n\n- [ ] @user **Quelle couleur ?**\n- [ ] Peindre la porte\n");
    await p.aller(await session(hud, agent));
    await p.voir("Peindre la porte");
    await envoyer(p, "question claude");
    await p.voir("L'agent te pose une question");
    await p.cliquer(/^Quelle couleur \?/, "aside button[aria-expanded]");
    await attendre("le Backlog ouvert", () => p.lire<boolean>(`Boolean(document.querySelector('aside[aria-label=Backlog]')?.offsetWidth)`));
    await p.cliquer(/^. Vert$/, "aside[aria-label=Backlog] button");
    await p.voir("Aucune question en attente");
    await libre(p);
  }));

test("ordinateur : un agent qui finit ailleurs est « Fini, à relire », puis « Lu » dès qu'on l'ouvre", () =>
  jouer(hud, "suivi lu", ORDINATEUR, async (p) => {
    const [fini, autre] = [join(hud.projets, "Suivi-fini"), join(hud.projets, "Suivi-autre")];
    for (const d of [fini, autre]) mkdirSync(d);
    const la = await session(hud, autre);
    await p.aller(await session(hud, fini));
    await envoyer(p, "une tirade");
    await attendre("le tour en cours", () => p.lire<boolean>(`[...document.querySelectorAll('[aria-label="Interrompre"]')].some((e) => e.offsetParent)`));
    await p.aller(la);
    const ligne = /^Suivi-fini (Fini, à relire|Lu)/;
    await p.voir("Fini, à relire", 30_000);
    await p.cliquer(ligne, "button");
    await attendre("la ligne lue", () => p.lire<boolean>(`[...document.querySelectorAll('button')].some((b) => /^Suivi-fini\\s+Lu/.test(b.innerText))`));
  }));

test("ordinateur : le modèle réglé pour tous dans l'Atelier vaut aussi pour une conversation ouverte, « Annuler » la rend comme avant", () =>
  jouer(hud, "réglages de l'Atelier", ORDINATEUR, async (p) => {
    const adresse = await session(hud, projet);
    const enService = (nom: string) => attendre(`le modèle ${nom} en service`, () => p.lire<boolean>(`Boolean(document.querySelector('button[aria-label^="Modèle : ${nom}"]'))`));
    await p.aller(adresse);
    await envoyer(p, "bonjour");
    await enService("Petit");
    await p.cliquer("Atelier");
    await p.cliquer(/^Agents/, "nav button");
    await p.cliquer("Modèle par défaut");
    await p.cliquer(/^Grand/, "[role=option]");
    await attendre("le réglage gardé", () => p.lire<boolean>(`fetch('/api/reglages').then((r) => r.json()).then((r) => r.reglages.defaut.modele?.id === 'grand')`));
    await p.aller(adresse);
    await envoyer(p, "répète la mésange");
    await p.voir("reçu : répète la mésange");
    await enService("Grand");

    // Choisi à la main ici, il résiste au réglage ; « Les faire suivre » le lève, « Annuler » le remet.
    await p.cliquer(/^Modèle : /);
    await p.cliquer(/^Petit/);
    await enService("Petit");
    await p.cliquer("Atelier");
    await p.cliquer(/^Agents/, "nav button");
    await p.cliquer(/^Les? faire suivre$|^La faire suivre$/);
    await p.voir("suit le réglage");
    await p.cliquer("Annuler");
    await p.voir("faire suivre");
  }));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["fenêtre étroite", ETROIT], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : chaque page de l'Atelier s'ouvre et tient`, () =>
    jouer(hud, `atelier ${ou}`, taille, async (p) => {
      await ouvrirAtelier(p);
      for (const page of ["Agents", "Outils", "Modèles", "Sauvegarde", "Entretien", "Avancé"]) {
        // Au téléphone, la tuile dit son compte avant son nom, une fois qu'il est lu.
        await p.cliquer(new RegExp(`^(\\d+ |! )?${page}`));
        await attendre(`la page ${page}`, () => p.lire<boolean>(`[...document.querySelectorAll('h1')].some((h) => h.checkVisibility() && h.innerText.trim() === ${JSON.stringify(page)})`));
        const d = await p.debords();
        assert.deepEqual(d, [], `${page} déborde`);
        if (taille.tactile) await p.cliquer("Atelier");
      }
    }));

for (const largeur of [1280, 1440])
  test(`${largeur} px : aperçu et arborescence ouverts, le fil ne défile pas de côté`, () =>
    jouer(hud, `fil étroit ${largeur}`, { ...ORDINATEUR, largeur }, async (p) => {
      const adresse = await session(hud, projet);
      await p.aller(adresse);
      await envoyer(p, "une page");
      await p.voir("La page est écrite");
      const page = join(projet, "site", "index.html");
      const long = "Un titre de page vraiment très long, qui dépasse de loin la largeur de la colonne du fil";
      writeFileSync(page, readFileSync(page, "utf8").replace(/<title>.*?<\/title>/, `<title>${long}</title>`));
      await p.aller(adresse);
      await p.cliquer(/^Ouvrir /, "[data-livrable] button");
      assert.deepEqual(await p.debords(), [], "aperçu ouvert");
      await p.cliquer(/^Fichiers/);
      await attendre("les deux colonnes ouvertes", () => p.lire<boolean>(`Boolean(document.querySelector('aside[aria-label="Fichier ouvert"]')) && Boolean(document.querySelector('[role=tab][aria-selected=true][aria-label^="Fichiers"]'))`));
      // À 1280, trois colonnes n'entrent pas : l'aperçu prend la place du fil. À 1440, le fil reste, étroit.
      assert.equal(await p.lire<boolean>(`(document.querySelector('[data-fil]')?.clientWidth ?? 0) > 0`), largeur === 1440);
      // Les anneaux sous la saisie restent sur la rangée des réglages, sans leur chiffre.
      // La rangée se resserre à l'image qui suit l'ouverture de la colonne : on attend ce même état.
      if (largeur === 1440) await attendre("les anneaux alignés, sans chiffre", async () => String(await p.lire<number[]>(`(() => { const m = document.querySelector('button[aria-label^="Modèle : "]'), l = document.querySelector('button[title^="Limites"]'); return l ? [Math.round(l.getBoundingClientRect().top + l.offsetHeight / 2 - m.getBoundingClientRect().top - m.offsetHeight / 2), l.innerText.trim().length] : [0, 0]; })()`)) === "0,0");
    }));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : le classement des modèles se filtre et tient sans défiler de côté`, () =>
    jouer(hud, `classement ${ou}`, taille, async (p) => {
      const note = (id: string, provider: string, model: string, effort: string | null, aaIndex: number) => ({ id, provider, creator: "Essai", model, effort, releaseDate: null, aaIndex, costPerTaskUsd: 1.25, priceInPerM: 5, priceOutPerM: 25, speedTps: 61, ttftS: 1 });
      writeFileSync(join(hud.donnees, "benchmarks-cache.json"), JSON.stringify({ schemaVersion: SCHEMA_VERSION, indexVersion: "essai", updatedAt: Date.now(), source: "aa", note: null, entries: [note("a", "claude", "Claude Essai Grand", "high", 70), note("b", "antigravity", "Gemini Essai Très Long Nom", null, 60)] }));
      await ouvrirAtelier(p);
      await p.cliquer(/^(\d+ |! )?Modèles/);
      await p.cliquer("Classement");
      await p.voir("Gemini Essai");
      const zone = `[...document.querySelectorAll('ul, table')].find((e) => e.checkVisibility() && e.innerText.includes('Claude Essai Grand'))`;
      assert.equal(await p.lire<string>(`${zone}.tagName`), taille.tactile ? "UL" : "TABLE");
      assert.ok(await p.lire<boolean>(`${zone}.parentElement.scrollWidth <= ${zone}.parentElement.clientWidth`), "tout tient dans la largeur");
      await p.cliquer("Service", "[role=combobox]");
      await p.cliquer("Claude", "[role=option]");
      await attendre("Gemini filtré", () => p.lire<boolean>(`!${zone}.innerText.includes('Gemini Essai')`));
    }));

test("le réseau privé est éteint tant qu'on ne l'allume pas", () =>
  jouer(hud, "réseau privé", ORDINATEUR, async (p) => {
    await p.cliquer(/^Paramètres de HUD/);
    await p.cliquer(/^Accès distant/, "nav[aria-label='Catégories de réglages'] button");
    await p.voir(process.platform === "win32" ? "Relier HUD au réseau privé" : "tailscale serve");
    if (process.platform === "win32") assert.equal(await p.lire<string>(`document.querySelector('[role=switch][aria-label*="réseau privé"], [role=switch]')?.getAttribute('aria-checked')`), "false");
  }));

// Un second compte Claude : une lecture partie avant la connexion revient après elle. Elle ne doit pas l'effacer de
// l'écran, sinon le compte n'apparaît qu'en rouvrant les Réglages (l'humain, 30/12).
test("ajouter un compte Claude : il apparaît tout seul, même quand une lecture d'avant arrive en retard", async () => {
  const deux = await demarrerHud({ env: { FAKE_AUTH_PAR_DOSSIER: "1" } });
  try {
    await jouer(deux, "second compte", ORDINATEUR, async (p) => {
      await p.lire(`(() => {
        const vrai = window.fetch;
        let connexion = null;
        const partie = new Promise((ok) => (connexion = ok));
        window.fetch = async (u, o) => {
          const r = await vrai(u, o);
          if (/account-profiles\\/claude-[0-9a-f]{8}\\/login$/.test(String(u))) setTimeout(connexion, 300);
          else if (/account-profiles\\/claude-[0-9a-f]{8}\\/account$/.test(String(u)) && !window.retenue) { window.retenue = true; await partie; }
          return r;
        };
      })()`);
      await p.cliquer(/^(Réglages$|Paramètres de HUD)/);
      await p.cliquer(/^Comptes/, "nav[aria-label='Catégories de réglages'] button");
      await p.cliquer(/Ajouter un compte Claude/);
      await attendre("la lecture en retard rendue", () => p.lire<boolean>("window.retenue === true"));
      await p.voir("colle-le ici");
      await new Promise((r) => setTimeout(r, 1000));
      await p.ecrire("Si elle te donne un code, colle-le ici :", "bon-code");
      await p.cliquer("Valider");
      await p.voir("2 comptes connectés");
      await p.cliquer("Utiliser ce compte");
      await p.voir("Chaque agent passe sur ce compte à son prochain message");
    });
  } finally {
    await deux.fermer();
  }
});
