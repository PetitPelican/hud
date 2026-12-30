// L'aide à l'écran : le premier lancement jusqu'aux deux portes (là où HUD ne crée pas de CTO ; sinon : cto.test.ts), puis la carte « Aide » : une question et sa
// réponse, « Montre-le-moi » jusqu'à l'élément, une page du guide.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { attendre, demarrerHud, jouer, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";

let hud: Hud;
before(async () => {
  hud = await demarrerHud();
  // Un dossier CTO déjà là : HUD n'y touche pas, et le premier lancement garde ses deux portes.
  mkdirSync(join(hud.projets, "CTO"));
});
after(() => hud?.fermer());

const present = (p: Page, selecteur: string) => p.lire<boolean>(`Boolean([...document.querySelectorAll(${JSON.stringify(selecteur)})].find((e) => e.getClientRects().length))`);
const attendreElement = (p: Page, quoi: string, selecteur: string) => attendre(quoi, () => present(p, selecteur));

/** Une fois l'élément immobile : le cadre l'entoure à 4 px, et la note a ses marges et reste à l'écran. */
async function cadreSur(p: Page, id: string): Promise<void> {
  let ecart = "";
  await attendre(`le cadre autour de « ${id} »`, async () => {
    ecart = await p.lire<string>(`(() => {
      const l = document.querySelector('[data-lumiere="${id}"]')?.getBoundingClientRect();
      if (!l) return 'pas de cadre';
      const e = [...document.querySelectorAll('[data-aide="${id}"]')].find((x) => { const r = x.getBoundingClientRect(); const d = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width && d && (x === d || x.contains(d)); });
      if (!e) return 'élément recouvert';
      const r = e.getBoundingClientRect();
      return String(Math.round(Math.max(Math.abs(l.left + 4 - r.left), Math.abs(l.top + 4 - r.top), Math.abs(l.right - 4 - r.right), Math.abs(l.bottom - 4 - r.bottom))));
    })()`);
    return ecart === "0" || ecart === "1";
  }).catch((e: Error) => {
    throw new Error(`${e.message} (dernier écart : ${ecart})`);
  });
  const [marge, dedans] = await p.lire<[number, boolean]>(`(() => { const b = document.querySelector('.ad-bulle'), r = b.getBoundingClientRect(); return [parseFloat(getComputedStyle(b).paddingLeft), r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight]; })()`);
  assert.equal(marge, 16, "la note a ses marges");
  assert.ok(dedans, "la note tient dans l'écran");
}

const ouvrirAide = async (p: Page) => {
  await p.cliquer(/^Guide/, "[data-bouton-aide]");
  await attendreElement(p, "la carte d'aide", ".ad-carte");
};

const demanderLeChemin = async (p: Page) => {
  await ouvrirAide(p);
  await p.ecrire("Ta question", "où sont les réglages par rôle ?");
  await p.touche("Enter");
  await p.voir("C'est dans l'Atelier, page « Agents ».", 30_000);
  await p.cliquer("Montre-le-moi");
};

/** Suit la visite comme un humain : il touche ce qui est éclairé, jusqu'au bout. */
async function suivre(p: Page): Promise<void> {
  const vues: string[] = [];
  for (const id of ["atelier", "atelier-agents", "atelier-defauts", "atelier-roles"]) {
    // Une étape déjà franchie par l'écran lui-même est sautée : on suit celle qui est éclairée.
    const vue = await attendre("une étape éclairée", () => p.lire<string | null>(`document.querySelector('[data-lumiere]')?.getAttribute('data-lumiere') ?? null`));
    if (vue !== id) continue;
    vues.push(id);
    await cadreSur(p, id);
    await p.cliquer(/./, `[data-aide="${id}"]`);
    await attendre(`l'étape « ${id} » finie`, async () => !(await present(p, `[data-lumiere="${id}"]`)));
  }
  assert.equal(vues.at(-1), "atelier-roles", "la visite va jusqu'à l'élément demandé");
  await attendre("la visite finie", async () => !(await present(p, ".ad-bulle")));
}

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const) {
  test(`${ou} : premier lancement jusqu'aux deux portes, puis « Passer »`, () =>
    jouer(
      hud,
      `premier lancement ${ou}`,
      taille,
      async (p) => {
        await p.cliquer("Continuer");
        await p.voir("Que veux-tu faire en premier ?", 30_000);
        await p.voir("Créer mon premier agent");
        await p.cliquer("Passer");
        await attendre("la page partie", async () => !(await present(p, "[data-premier]")));
      },
      true,
      false,
    ));

  test(`${ou} : demander à l'aide, lire la réponse, se faire montrer le bouton`, () =>
    jouer(hud, `montre-moi ${ou}`, taille, async (p) => {
      await demanderLeChemin(p);
      await suivre(p);
    }));

  test(`${ou} : ouvrir une page du guide`, () =>
    jouer(hud, `guide ${ou}`, taille, async (p) => {
      await ouvrirAide(p);
      await p.cliquer(/./, ".ad-carte [data-sommaire]");
      await p.cliquer(/./, ".ad-carte [data-guide='05']");
      await attendreElement(p, "la page du guide", ".ad-carte [data-page='05']");
      await p.cliquer("Fermer le guide");
      await attendre("la carte fermée", async () => !(await present(p, ".ad-carte")));
    }));
}

// Avant l'essai qui crée une session : le premier lancement ne se montre plus ensuite.
for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : ce qui manque au poste se lit en entier, sous le titre`, () =>
    jouer(
      hud,
      `prérequis ${ou}`,
      taille,
      async (p) => {
        // Un poste sans Git et au Python trop ancien : seule cette réponse est remplacée.
        await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch.bind(window); window.fetch = (u, o) => (String(u).includes("/api/prerequis") ? Promise.resolve(new Response(JSON.stringify({ python: { etat: "ancien", version: "3.8" }, git: "absent" }), { headers: { "content-type": "application/json" } })) : f(u, o)); })()` });
        await p.aller(hud.base + "/");
        await p.cliquer("Continuer");
        await p.voir("Python 3.8 est trop ancien.", 30_000);
        assert.deepEqual(await p.lire<string[]>(`[...document.querySelectorAll('.ad-req p')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText)`), [], "phrase coupée");
        const ecart = await p.lire<number>(`document.querySelector('.ad-req').getBoundingClientRect().top - document.querySelector('.ad-in > h1').getBoundingClientRect().bottom`);
        assert.ok(ecart >= 16, `le bloc colle au titre : ${ecart} px`);
      },
      true,
      false,
    ));

const fleche = (p: Page) => p.cliquer("Retour", "[data-premier] button, .ad-carte button");
const vueDuPremier = (p: Page, vue: string) => attendre(`le premier lancement sur « ${vue} »`, () => p.lire<boolean>(`document.querySelector('[data-premier]')?.getAttribute('data-premier') === ${JSON.stringify(vue)}`), 30_000);

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : au premier lancement, la flèche remonte écran par écran depuis « Expliquer mon besoin » et depuis le guide`, () =>
    jouer(
      hud,
      `premier lancement retours ${ou}`,
      taille,
      async (p) => {
        await p.cliquer("Continuer");
        await p.voir("Que veux-tu faire en premier ?", 30_000);
        await p.ecrire("Ton besoin", "Je suis kiné et je veux suivre mes impayés");
        await p.touche("Enter");
        await p.voir("Un agent seul suffit", 30_000);
        await p.cliquer(/./, "[data-premier] .ad-lui [data-guide='03']");
        await attendreElement(p, "la page citée", "[data-premier] [data-page='03']");
        await p.cliquer(/./, "[data-premier] .ad-pp .apres");
        await attendreElement(p, "la page suivante", "[data-premier] [data-page='04']");
        await fleche(p);
        await attendreElement(p, "la page d'avant", "[data-premier] [data-page='03']");
        await fleche(p);
        await vueDuPremier(p, "besoin");
        await p.voir("Un agent seul suffit");
        await fleche(p);
        await vueDuPremier(p, "portes");
      },
      true,
      false,
    ));

// Trois questions par écran : la carte tient dans la fenêtre et les trois se lisent sans défiler.
for (const [largeur, hauteur, tactile] of [[1440, 900, false], [320, 568, true], [360, 640, true], [390, 844, true]] as const)
  test(`${largeur} × ${hauteur} : les trois questions de l'aide tiennent dans la carte`, () =>
    jouer(hud, `aide trois questions ${largeur}`, { largeur, hauteur, tactile }, async (p) => {
      const juger = async () => {
        await ouvrirAide(p);
        await attendre("trois questions", () => p.lire<boolean>(`document.querySelectorAll('.ad-carte button[data-question]').length === 3`));
        const [dedans, vues] = await p.lire<[boolean, number]>(`(() => { const c = document.querySelector('.ad-carte').getBoundingClientRect(), z = document.querySelector('.ad-de').getBoundingClientRect();
          return [c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight, [...document.querySelectorAll('.ad-carte button[data-question]')].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= z.top && r.bottom <= z.bottom; }).length]; })()`);
        assert.ok(dedans, "la carte sort de l'écran");
        assert.equal(vues, 3, "une question est coupée");
        await p.cliquer("Fermer le guide");
      };
      await juger();
      await p.aller(await session(hud, join(hud.projets, "Projet-essai")));
      await juger();
    }));

test("téléphone : depuis une conversation, où les onglets sont cachés, la liste revient puis l'onglet s'éclaire", () =>
  jouer(hud, "montre-moi depuis une conversation", TELEPHONE, async (p) => {
    await p.aller(await session(hud, join(hud.projets, "Projet-essai")));
    await demanderLeChemin(p);
    await suivre(p);
  }));

test("ordinateur : la page demandée est déjà ouverte, la visite le dit au lieu de la refaire", () =>
  jouer(hud, "tu y es", ORDINATEUR, async (p) => {
    await demanderLeChemin(p);
    await suivre(p);
    await ouvrirAide(p);
    await p.cliquer(/./, ".ad-carte [data-reprendre]");
    await p.cliquer("Montre-le-moi");
    await p.voir("Tu y es");
    assert.ok(!(await present(p, "[data-lumiere]")), "rien à cliquer, rien d'éclairé");
    await p.touche("Escape");
    await attendre("la note fermée", async () => !(await present(p, ".ad-bulle")));
  }));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : l'aide ouverte devant une autorisation laisse ses boutons libres`, () =>
    jouer(hud, `aide et autorisation ${ou}`, taille, async (p) => {
      await p.aller(await session(hud, join(hud.projets, "Projet-essai")));
      await p.ecrire("Message à l'agent", "une permission");
      await p.cliquer("Envoyer");
      await p.voir("echo bonjour");
      await ouvrirAide(p);
      await p.ecrire("Ta question", "comment régler les autorisations ?");
      await p.touche("Enter");
      await p.voir("C'est le mode d'autorisation", 30_000);
      if (taille.tactile) {
        // La feuille garde sa place en bas ; sa ligne reste sur une réponse et ramène à la demande.
        assert.ok(await p.lire<boolean>(`Math.abs(document.querySelector('.ad-carte').getBoundingClientRect().bottom - innerHeight) <= 1`), "la feuille n'est pas en bas");
        assert.ok(!(await p.texte()).includes("Une autorisation est ouverte"));
        await p.cliquer(/attend ton accord/, "[data-demande-ouverte]");
        await attendre("le guide fermé", async () => !(await present(p, ".ad-carte")));
      } else
        // La carte grandit avec la réponse : toujours au-dessus de la demande, et entière à l'écran.
        await attendre("la carte au-dessus de la demande", () => p.lire<boolean>(`(() => { const c = document.querySelector('.ad-carte').getBoundingClientRect(), d = document.querySelector('[data-aide="demande"]').getBoundingClientRect(); return c.top >= 0 && c.height >= 200 && c.bottom <= d.top; })()`));
      await p.cliquer(/^Autoriser( |$)/);
      await p.voir("commande exécutée");
    }));

const cliquerEn = async (p: Page, x: number, y: number) => {
  for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
};
const carteFermee = (p: Page) => attendre("le guide fermé", async () => !(await present(p, ".ad-carte")));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : un clic à côté ferme le guide, garde la question commencée${taille.tactile ? ", et n'enlève qu'une couche" : ""}`, () =>
    jouer(hud, `clic à côté ${ou}`, taille, async (p) => {
      await ouvrirAide(p);
      await p.ecrire("Ta question", "comment régler");
      await cliquerEn(p, taille.largeur / 2, 90);
      await carteFermee(p);
      await ouvrirAide(p);
      assert.equal(await p.lire<string>(`document.querySelector(".ad-carte input").value`), "comment régler");
      await p.cliquer("Fermer le guide");
      await ouvrirAide(p);
      assert.equal(await p.lire<string>(`document.querySelector(".ad-carte input").value`), "", "la croix repart de zéro");
      await p.cliquer("Fermer le guide");
      // Le guide par-dessus les Réglages, au téléphone seulement : le voile ferme le guide, puis les Réglages.
      if (!taille.tactile) return;
      await p.lire(`dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true, bubbles: true }))`);
      const reglages = "[aria-label='Réglages de HUD']";
      await attendreElement(p, "les Réglages", reglages);
      await p.cliquer("Guide", `${reglages} [data-bouton-aide]`);
      await attendreElement(p, "le guide", ".ad-carte");
      await cliquerEn(p, 4, 4);
      await carteFermee(p);
      assert.ok(await present(p, reglages), "les Réglages sont partis avec le guide");
      await cliquerEn(p, 4, 4);
      await attendre("les Réglages fermés", async () => !(await present(p, reglages)));
    }));

test("téléphone : le guide s'ouvre au-dessus des Réglages, sa croix les rend, une autre feuille le ferme", () =>
  jouer(hud, "guide et réglages", TELEPHONE, async (p) => {
    const devant = () => p.lire<string>(`(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight - 40)?.closest('.ad-carte, [role=dialog]'); return e?.getAttribute('aria-label') ?? ''; })()`);
    await p.lire(`dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true, bubbles: true }))`);
    await attendreElement(p, "les Réglages", "[aria-label='Réglages de HUD']");
    await p.cliquer("Guide", "[aria-label='Réglages de HUD'] [data-bouton-aide]");
    await attendreElement(p, "le guide", ".ad-carte");
    assert.notEqual(await devant(), "Réglages de HUD", "le guide est derrière");
    await p.cliquer("Fermer le guide");
    await attendre("les Réglages rendus", async () => !(await present(p, ".ad-carte")) && (await present(p, "[aria-label='Réglages de HUD']")));
  }));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const) {
  test(`${ou} : une question posée depuis une page montre sa réponse, et la flèche ramène à la page`, () =>
    jouer(hud, `question depuis une page ${ou}`, taille, async (p) => {
      await ouvrirAide(p);
      await p.cliquer(/./, ".ad-carte [data-sommaire]");
      await p.cliquer(/./, ".ad-carte [data-guide='05']");
      await attendreElement(p, "la page du guide", ".ad-carte [data-page='05']");
      await p.ecrire("Ta question", "comment régler les autorisations ?");
      await p.touche("Enter");
      await p.voir("C'est le mode d'autorisation", 30_000);
      await p.cliquer("Retour", ".ad-carte button");
      await attendreElement(p, "la page d'avant", ".ad-carte [data-page='05']");
    }));

  test(`${ou} : après une panne, « Réessayer » repose la même question`, () =>
    jouer(hud, `panne et nouvel essai ${ou}`, taille, async (p) => {
      // Le premier envoi seulement n'arrive pas au service.
      await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch.bind(window); let n = 0; window.fetch = (u, o) => (String(u).includes("/api/aide/question") && n++ === 0 ? Promise.reject(new TypeError("coupé")) : f(u, o)); })()` });
      await p.aller(hud.base + "/");
      await ouvrirAide(p);
      await p.ecrire("Ta question", "comment régler les autorisations ?");
      await p.touche("Enter");
      await p.voir("Le service ne répond pas.");
      await p.cliquer("Réessayer");
      await p.voir("C'est le mode d'autorisation", 30_000);
      assert.equal(await p.lire<number>(`document.querySelector('.ad-carte .ad-de').innerText.split('comment régler les autorisations ?').length - 1`), 1, "la question ne s'affiche qu'une fois");
      assert.ok(!(await p.texte()).includes("Pas de réponse"), "la panne est partie");
    }));
}

const hauteur = (p: Page) => p.lire<number>(`Math.round(document.querySelector('.ad-carte').getBoundingClientRect().height)`);
const nomDeLEcran = (p: Page) => p.lire<string>(`document.querySelector('.ad-carte .ad-marque h2').innerText`);

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const) {
  test(`${ou} : la flèche ramène à l'écran d'avant, et la carte garde sa hauteur`, () =>
    jouer(hud, `retours ${ou}`, taille, async (p) => {
      await ouvrirAide(p);
      const h = await hauteur(p);
      const sur = async (nom: string, quoi: string) => {
        await attendreElement(p, quoi, quoi);
        assert.equal(await nomDeLEcran(p), nom);
        assert.equal(await hauteur(p), h, `la carte change de hauteur sur « ${nom} »`);
        assert.equal(await present(p, ".ad-carte [data-retour]"), nom !== "Guide", `la flèche sur « ${nom} »`);
        assert.deepEqual(await p.debords(), []);
      };
      await sur("Guide", ".ad-carte [data-question]");
      await p.ecrire("Ta question", "comment régler les autorisations ?");
      await sur("Guide", ".ad-carte [data-demander]");
      await p.touche("Enter");
      await p.voir("C'est le mode d'autorisation", 30_000);
      await sur("Réponse", ".ad-carte .ad-qu");
      await p.cliquer(/./, ".ad-carte .ad-lui [data-guide='05']");
      await sur("Les autorisations", ".ad-carte [data-page='05']");
      await p.cliquer(/./, ".ad-carte .ad-pp .apres");
      await sur("Modèles, effort et forfait", ".ad-carte [data-page='06']");
      await fleche(p);
      await sur("Les autorisations", ".ad-carte [data-page='05']");
      await fleche(p);
      await sur("Réponse", ".ad-carte .ad-lui");
      // Une deuxième question : la première reste, repliée.
      await p.ecrire("Ta question", "et pour les rôles ?");
      await p.touche("Enter");
      await p.voir("C'est dans l'Atelier, page « Agents ».", 30_000);
      assert.ok(!(await p.texte()).includes("C'est le mode d'autorisation"), "la première réponse reste dépliée");
      await p.cliquer(/^comment régler les autorisations/, ".ad-carte [data-avant]");
      await p.voir("C'est le mode d'autorisation");
      await p.cliquer("Tout le guide", ".ad-carte button");
      await attendreElement(p, "le sommaire", ".ad-carte .ad-groupes");
      assert.equal(await nomDeLEcran(p), "Tout le guide");
      assert.equal(await p.lire<number>(`document.querySelectorAll('.ad-carte .ad-groupes section').length`), 6);
      await p.cliquer(/./, ".ad-carte [data-guide='09']");
      await sur("Le harnais", ".ad-carte [data-page='09']");
      await fleche(p);
      await sur("Tout le guide", ".ad-carte .ad-groupes");
      await fleche(p);
      await sur("Réponse", ".ad-carte .ad-qu");
      await fleche(p);
      await sur("Guide", ".ad-carte [data-reprendre]");
      await p.voir("Ta dernière question");
      // Le foyer n'est pas perdu : la flèche a disparu avec l'écran d'avant.
      assert.notEqual(await p.lire<string>("document.activeElement.tagName"), "BODY", "le foyer est perdu");
      await p.touche("Escape");
      await attendre("la carte fermée par Échap", async () => !(await present(p, ".ad-carte")));
    }));

  test(`${ou} : une réponse arrivée après le départ est dite « Réponse prête »`, () =>
    jouer(hud, `réponse prête ${ou}`, taille, async (p) => {
      await ouvrirAide(p);
      await p.ecrire("Ta question", "réponds lentement");
      await p.touche("Enter");
      await p.voir("Je cherche, 30 secondes au plus.");
      await p.cliquer("Fermer le guide");
      await ouvrirAide(p);
      await p.voir("Réponse prête", 30_000);
      await p.cliquer(/./, ".ad-carte [data-reprendre]");
      await p.voir("Voilà, après une longue attente.");
      await fleche(p);
      await attendreElement(p, "l'accueil", ".ad-carte [data-reprendre]");
      assert.ok(!(await p.texte()).includes("Réponse prête"), "lue, elle n'est plus dite prête");
    }));

  test(`${ou} : « Retour au guide » rouvre la réponse quittée pour « Montre-le-moi »`, () =>
    jouer(hud, `retour au guide ${ou}`, taille, async (p) => {
      await demanderLeChemin(p);
      await p.cliquer("Retour au guide");
      await attendreElement(p, "la réponse rouverte", ".ad-carte [data-montre]");
      assert.equal(await nomDeLEcran(p), "Réponse");
      assert.ok(!(await present(p, ".ad-bulle")) && !(await present(p, "[data-lumiere]")), "la visite reste affichée");
      await fleche(p);
      await attendreElement(p, "l'accueil", ".ad-carte [data-reprendre]");
    }));
}

// Un poste où Claude n'est pas encore connecté. Le téléphone commence, l'ordinateur finit : la connexion est au service.
test("connecter Claude au premier lancement : le champ du code est sous le service, large, et mène au CTO", async () => {
  const neuf = await demarrerHud({ env: { FAKE_AUTH_FILE: join(hud.projets, "..", "pas-connecte") } });
    // L'écran affiché : la page de derrière, inerte, porte la même ligne quand Claude est le seul service du poste.
  const champ = async (p: Page) => {
    await attendreElement(p, "le champ du code", "[data-premier] [data-service=claude] form input");
    const [large, carte, ecart] = await p.lire<[number, number, number]>(`(() => { const s = document.querySelector('[data-premier] [data-service=claude]'), i = s.querySelector('form input').getBoundingClientRect(); return [i.width, s.getBoundingClientRect().width, i.top - s.querySelector('small').getBoundingClientRect().bottom]; })()`);
    assert.ok(large >= carte * 0.55, `champ trop étroit : ${large} px dans ${carte}`);
    assert.ok(ecart > 0, "le champ est à côté du nom, pas dessous");
  };
  try {
    await jouer(neuf, "connexion en cours téléphone", TELEPHONE, async (p) => {
      await p.cliquer("Continuer");
      // Sans compte, le guide se lit en grand : la flèche remonte de la page au sommaire, puis à la connexion.
      await p.cliquer("Lire le guide d'abord");
      await attendreElement(p, "le sommaire en grand", "[data-premier=guide] .ad-col");
      await p.cliquer(/./, "[data-premier] [data-guide='09']");
      await attendreElement(p, "la page", "[data-premier] [data-page='09']");
      await fleche(p);
      await attendreElement(p, "le sommaire retrouvé", "[data-premier] .ad-col");
      await fleche(p);
      await p.cliquer("Se connecter à Claude");
      await champ(p);
    }, true, false);
    await jouer(neuf, "connexion en cours ordinateur", ORDINATEUR, async (p) => {
      await p.cliquer("Continuer");
      await champ(p);
      await p.ecrire("Si elle te donne un code, colle-le ici :", "bon-code");
      await p.cliquer("Valider");
      await p.voir("Voici le CTO, ton premier agent.", 30_000);
    }, true, false);
  } finally {
    await neuf.fermer();
  }
});
