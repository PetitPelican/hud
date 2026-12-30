// L'aide à l'écran : le premier lancement jusqu'aux deux portes, puis la carte « Aide » : une question et sa
// réponse, « Montre-le-moi » jusqu'à l'élément, une page du guide.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { attendre, demarrerHud, jouer, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";

let hud: Hud;
before(async () => void (hud = await demarrerHud()));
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
  await p.cliquer(/Aide/, "[data-bouton-aide]");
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
  for (const id of ["atelier", "atelier-agents", "atelier-roles"]) {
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
      await p.cliquer("Fermer l'aide");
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
        await p.voir("Python 3.8 est trop ancien.", 30_000);
        assert.deepEqual(await p.lire<string[]>(`[...document.querySelectorAll('.ad-req p')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText)`), [], "phrase coupée");
        const ecart = await p.lire<number>(`document.querySelector('.ad-req').getBoundingClientRect().top - document.querySelector('.ad-in > h1').getBoundingClientRect().bottom`);
        assert.ok(ecart >= 16, `le bloc colle au titre : ${ecart} px`);
      },
      true,
      false,
    ));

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
    await p.cliquer(/^Reprendre : /);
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
      // La carte grandit avec la réponse : toujours au-dessus de la demande, et entière à l'écran.
      await attendre("la carte au-dessus de la demande", () => p.lire<boolean>(`(() => { const c = document.querySelector('.ad-carte').getBoundingClientRect(), d = document.querySelector('[data-aide="demande"]').getBoundingClientRect(); return c.top >= 0 && c.height >= 200 && c.bottom <= d.top; })()`));
      await p.cliquer(/^Autoriser( |$)/);
      await p.voir("commande exécutée");
    }));

// Un poste où Claude n'est pas encore connecté. Le téléphone commence, l'ordinateur finit : la connexion est au service.
test("connecter Claude au premier lancement : le champ du code est sous le service, large, et mène aux deux portes", async () => {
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
      await p.cliquer("Se connecter à Claude");
      await champ(p);
    }, true, false);
    await jouer(neuf, "connexion en cours ordinateur", ORDINATEUR, async (p) => {
      await champ(p);
      await p.ecrire("Si elle te donne un code, colle-le ici :", "bon-code");
      await p.cliquer("Valider");
      await p.voir("Que veux-tu faire en premier ?", 30_000);
    }, true, false);
  } finally {
    await neuf.fermer();
  }
});
