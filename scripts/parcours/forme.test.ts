// La forme au téléphone et en fenêtre étroite : chaque menu tient dans l'écran à 8 px des bords, la ligne sous la
// saisie tient en deux rangs, le nom d'un onglet ne reste pas posé, et un relevé mal formé ne vide pas l'app.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { attendre, demarrerHud, ETROIT, jouer, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";

let hud: Hud;
let adresse = "";
const faux = join(import.meta.dirname, "..", "..", "apps", "daemon", "test", "fake-agent.mjs");

before(async () => {
  // Deux services prêts : le menu de l'agent n'existe qu'à partir de là.
  hud = await demarrerHud({ env: { COCKPIT_AGENT_ANTIGRAVITY: JSON.stringify([process.execPath, faux]) } });
  adresse = await session(hud, join(hud.projets, "Projet-essai"));
});
after(() => hud?.fermer());

/** La page sur la session, dont la jauge de contexte est mesurée. */
async function ouvrirSession(p: Page): Promise<void> {
  await p.aller(adresse);
  await p.ecrire("Message à l'agent", "contexte 143000");
  await p.cliquer("Envoyer");
  await attendre("la jauge du contexte", () => p.lire<boolean>(`Boolean(document.querySelector('button[aria-label^="Contexte :"]'))`));
}

/** Les menus et fiches ouverts qui sortent de leurs 8 px d'air. */
const hors = (p: Page) =>
  p.lire<{ vus: number; sortis: string[] }>(`(() => {
    const vus = [...document.querySelectorAll('[role=menu], [role=dialog]')].filter((e) => e.checkVisibility());
    return { vus: vus.length, sortis: vus.map((e) => [e.getAttribute('aria-label'), e.getBoundingClientRect()]).filter(([, r]) => r.left < 7.5 || r.right > innerWidth - 7.5 || r.top < 0 || r.bottom > innerHeight + .5).map(([n, r]) => n + ' : ' + Math.round(r.left) + '..' + Math.round(r.right)) };
  })()`);

test("téléphone : chaque menu de la session tient dans l'écran, à 8 px des bords", () =>
  jouer(hud, "menus téléphone", TELEPHONE, async (p) => {
    await ouvrirSession(p);
    for (const menu of [/^Agent de cette conversation/, /^Modèle/, /^Permission mode/, /^Contexte :/, /^Ajouter du contexte/, /^Actions sur la session/]) {
      await p.cliquer(menu, "button");
      const { vus, sortis } = await attendre(`le menu ${menu}`, async () => {
        const m = await hors(p);
        return m.vus ? m : null;
      });
      assert.deepEqual(sortis, [], `${menu} (${vus} ouvert)`);
      await p.touche("Escape");
      await attendre(`le menu ${menu} fermé`, async () => (await hors(p)).vus === 0);
    }
  }));

test("fenêtre étroite : la ligne sous la saisie tient en deux rangs, le moteur réduit à son icône", () =>
  jouer(hud, "ligne étroite", ETROIT, async (p) => {
    await ouvrirSession(p);
    await p.cliquer("Afficher ou masquer les détails de la session");
    await attendre("la ligne resserrée", () => p.lire<boolean>(`Boolean(document.querySelector('[data-etroit] [data-reglages]'))`));
    const { rangs, moteur } = await p.lire<{ rangs: number; moteur: number }>(`(() => {
      const reglages = document.querySelector('[data-reglages]');
      const boutons = [...reglages.parentElement.querySelectorAll('button')].map((b) => b.getBoundingClientRect()).filter((r) => r.height);
      return { rangs: new Set(boutons.map((r) => Math.round((r.top + r.height / 2) / 16))).size, moteur: reglages.querySelector('button[data-aide=service]').getBoundingClientRect().width };
    })()`);
    assert.ok(rangs <= 2, `${rangs} rangs`);
    assert.ok(moteur >= 24 && moteur <= 40, `moteur : ${moteur} px`);
  }));

const nomPose = (p: Page, onglet: string) => p.lire<{ contenu: string; opacite: string }>(`(() => { const s = getComputedStyle(document.querySelector('.go [aria-label="${onglet}"]'), '::after'); return { contenu: s.content, opacite: s.opacity }; })()`);

test("le nom d'un onglet paraît au survol, s'efface au clic, n'existe pas au téléphone", async () => {
  await jouer(hud, "nom d'onglet ordinateur", ORDINATEUR, async (p) => {
    await p.aller(adresse);
    await p.cliquer("Fichiers", "[role=tab]");
    // La souris est restée dessus, et la barre a été remontée par le changement de panneau.
    await attendre("le nom effacé", async () => (await nomPose(p, "Fichiers")).opacite === "0");
    const { x, y } = await p.lire<{ x: number; y: number }>(`(() => { const r = document.querySelector('.go [aria-label="Git"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await p.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await attendre("le nom au survol", async () => (await nomPose(p, "Git")).opacite === "1");
  });
  await jouer(hud, "nom d'onglet téléphone", TELEPHONE, async (p) => {
    await p.aller(adresse);
    await p.cliquer("Afficher ou masquer les détails de la session");
    await p.cliquer("Fichiers", "[role=tab]");
    await attendre("l'onglet ouvert", () => p.lire<boolean>(`document.querySelector('.go [aria-label="Fichiers"]')?.getAttribute('aria-selected') === 'true'`));
    assert.equal((await nomPose(p, "Fichiers")).contenu, "none");
  });
});

test("un relevé de contexte mal formé se dit dans son panneau, l'app reste là", () =>
  jouer(hud, "relevé mal formé", ORDINATEUR, async (p) => {
    await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const F = window.fetch; window.fetch = (u, i) => /\\/context(\\?|$)/.test(String(u?.url ?? u)) ? Promise.resolve(new Response('{"provider":"claude"}', { headers: { 'content-type': 'application/json' } })) : F(u, i); })()` });
    await p.aller(adresse);
    await p.cliquer(/^(Contexte :|Analyser le contexte)/, "button");
    await p.voir("Une partie du relevé n'a pas pu être lue.");
    assert.ok(await p.lire<boolean>(`Boolean(document.querySelector('[aria-label="Message à l\\'agent"]'))`));
  }));

// La casse se fait par la réponse du service : une forme qui passe la lecture et fait tomber le rendu.
test("un panneau en panne garde sa barre : la phrase, les autres onglets, la croix, jamais l'erreur", () =>
  jouer(hud, "panneau en panne", ORDINATEUR, async (p) => {
    await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const F = window.fetch; window.fetch = (u, i) => (window.casse && /\\/sessions\\/[^/]+\\/git(\\?|$)/.test(String(u?.url ?? u)) ? Promise.resolve(new Response('{"repo":true}', { headers: { 'content-type': 'application/json' } })) : F(u, i)); })()` });
    await p.aller(adresse);
    await p.lire("window.casse = true");
    await p.cliquer("Fichiers modifiés", "[role=tab]");
    await p.voir("Ce panneau n'a pas pu s'afficher");
    assert.ok(!/undefined|TypeError|Cannot read/.test(await p.texte()), "l'erreur se lit brute");
    assert.equal(await p.lire(`document.querySelectorAll('[data-panneau-casse] [data-copier-detail]').length`), 1);
    await p.cliquer("Fichiers", "[role=tab]");
    await p.disparu("Ce panneau n'a pas pu s'afficher");
    await p.cliquer("Fichiers modifiés", "[role=tab]");
    await p.voir("Ce panneau n'a pas pu s'afficher");
    await p.cliquer("Fermer la barre");
    await p.disparu("Ce panneau n'a pas pu s'afficher");
  }));

test("une pièce hors des panneaux qui tombe se dit, au lieu d'un écran noir", () =>
  jouer(hud, "app en panne", ORDINATEUR, async (p) => {
    await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const F = window.fetch; window.fetch = (u, i) => (/\\/depot(\\?|$)/.test(String(u?.url ?? u)) ? Promise.resolve(new Response('{"repo":true}', { headers: { 'content-type': 'application/json' } })) : F(u, i)); })()` });
    await p.aller(adresse);
    await p.voir("HUD n'a pas pu s'afficher.");
    assert.ok(!/undefined|TypeError|Cannot read/.test(await p.texte()), "l'erreur se lit brute");
  }));

/** Les zones de la feuille ouverte plus larges que leur place (un nom coupé par « … » ou un champ ne comptent pas). */
const larges = (p: Page) =>
  p.lire<string[]>(`(() => { const d = document.querySelector('[role=dialog]'); return [d, ...d.querySelectorAll('*')].filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis' && !e.matches('input, textarea, select')).map((e) => String(e.className).slice(0, 60) + ' : ' + e.scrollWidth + ' pour ' + e.clientWidth); })()`);

test("au téléphone, « Créer un agent » ne défile de côté à aucune étape, et ses gestes font 44 px", async () => {
  for (const largeur of [390, 320]) {
    await jouer(hud, `créer un agent à ${largeur}`, { ...TELEPHONE, largeur }, async (p) => {
      const dans = "[role=dialog] button";
      await p.cliquer(/^Atelier/, "button, [role=tab]");
      // La tuile est sous la barre d'onglets : on fait défiler jusqu'à elle, comme au doigt.
      await attendre("la tuile", () => p.lire<boolean>(`[...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === 'Créer un agent' && b.checkVisibility()).map((b) => b.scrollIntoView({ block: 'center' })).length > 0`));
      await p.cliquer(/^Créer un agent/, "button");
      await attendre("la racine de l'atelier", () => p.lire<boolean>(`Boolean(document.querySelector('[role=dialog]')) && !document.querySelector('[role=dialog]').innerText.includes('Chargement')`));
      const voir = async (etape: string) => {
        assert.deepEqual(await larges(p), [], `${largeur}, ${etape}`);
        const petits = await p.lire<string[]>(`[...document.querySelectorAll('[role=dialog] button')].filter((b) => b.checkVisibility() && /^(Fermer|Annuler|Claude|Antigravity|OpenCode|[123]\\.|Suivant|←)/.test(b.getAttribute('aria-label') || b.innerText.trim()) && b.getBoundingClientRect().height < 43.5).map((b) => b.getAttribute('aria-label') || b.innerText)`);
        assert.deepEqual(petits, [], `${largeur}, ${etape} : sous 44 px`);
      };
      await voir("étape 1");
      await p.ecrire(/Nom du nouve/, "Essai");
      await p.cliquer(/^2\./, dans);
      await voir("étape 2");
      await p.cliquer(/^3\./, dans);
      await voir("étape 3");
    });
  }
});

test("à 320 px, le nom de l'agent reste lisible et la ligne sous la saisie tient en deux rangs", async () => {
  const dir = join(hud.projets, "Depot-etroit");
  mkdirSync(dir, { recursive: true });
  const git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=essai", "-c", "user.email=essai@exemple.test", ...a], { stdio: "pipe" });
  writeFileSync(join(dir, "a.txt"), "a\n");
  git("init");
  git("add", "-A");
  git("commit", "-m", "essai");
  writeFileSync(join(dir, "a.txt"), "b\n");
  const ici = await session(hud, dir);
  await jouer(hud, "session à 320", { ...TELEPHONE, largeur: 320 }, async (p) => {
    await p.aller(ici);
    await p.ecrire("Message à l'agent", "contexte 143000");
    await p.cliquer("Envoyer");
    await attendre("la jauge et le dépôt", () => p.lire<boolean>(`Boolean(document.querySelector('button[aria-label^="Contexte :"]') && document.querySelector('[aria-label="Dépôt git"]'))`));
    const { nom, bascule } = await p.lire<{ nom: number; bascule: boolean }>(`(() => { const h = document.querySelector('main header'); return { nom: h.querySelector('h1').getBoundingClientRect().width, bascule: [...h.querySelectorAll('button[aria-label^="Passer sur"]')].some((b) => b.checkVisibility()) }; })()`);
    assert.equal(bascule, false, "le raccourci de moteur quitte l'en-tête");
    assert.ok(nom >= 70, `nom de l'agent : ${nom} px`);
    // Des noms longs, comme ceux d'un vrai service : la ligne se resserre et les coupe.
    await p.lire(`(() => { for (const [debut, mot] of [['Modèle', 'Opus 5.6 en contexte long'], ["Permission mode", 'Accept edits, long name']]) document.querySelector('[data-reglages] button[aria-label^="' + debut + '"] span').firstChild.data = mot; return 1; })()`);
    const rangs = () => p.lire<number>(`new Set([...document.querySelector('[data-reglages]').querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height).map((b) => Math.round((b.getBoundingClientRect().top + b.getBoundingClientRect().height / 2) / 16))).size`);
    await attendre("les réglages sur un seul rang", async () => (await rangs()) === 1);
  });
});

test("une fenêtre a son titre à gauche et sa croix à droite ; l'accès à distance est une ligne et son sous-menu", () =>
  jouer(hud, "en-tête et accès à distance", TELEPHONE, async (p) => {
    await p.aller(adresse);
    await p.cliquer("Actions sur la session");
    await p.cliquer("Accès à distance");
    await p.voir("Couper");
    await p.touche("Escape");
    await p.cliquer(/^Consommation/, "button");
    await attendre("la feuille Consommation", () => p.lire<boolean>(`Boolean(document.querySelector('[role=dialog][aria-label=Consommation] h2'))`));
    const { titre, croix, fenetre } = await p.lire<{ titre: number; croix: number; fenetre: number[] }>(`(() => { const d = document.querySelector('[role=dialog][aria-label=Consommation]'); const r = d.getBoundingClientRect(); return { titre: d.querySelector('h2').getBoundingClientRect().left, croix: d.querySelector('[aria-label=Fermer]').getBoundingClientRect().right, fenetre: [r.left, r.right] }; })()`);
    assert.ok(titre - fenetre[0]! < 24 && fenetre[1]! - croix < 24, `titre à ${titre - fenetre[0]!} px, croix à ${fenetre[1]! - croix} px`);
  }));

test("le fil suit le bas quand un grand bloc arrive juste après un défilement ; remonté, il ne bouge plus", () =>
  jouer(hud, "suivre le bas", ORDINATEUR, async (p) => {
    await p.aller(adresse);
    await attendre("le fil", () => p.lire<boolean>("Boolean(document.querySelector('[data-fil]')?.firstElementChild)"));
    await p.lire(`(() => { const f = document.querySelector('[data-fil]'); window.bloc = (h) => { const d = document.createElement('div'); d.style.height = h + 'px'; f.firstElementChild.append(d); }; window.reste = () => Math.round(f.scrollHeight - f.scrollTop - f.clientHeight); window.bloc(2000); return 1; })()`);
    await attendre("collé en bas", () => p.lire<boolean>("window.reste() < 2"));
    // Le défilement et le bloc dans la même image : l'annonce du défilement arrive quand le bas s'est déjà éloigné.
    await p.lire(`(() => { const f = document.querySelector('[data-fil]'); window.bloc(200); f.scrollTop = f.scrollHeight; window.bloc(200); return 1; })()`);
    await attendre("toujours collé en bas", () => p.lire<boolean>("window.reste() < 2"), 3000);
    const haut = await p.lire<number>(`(() => { const f = document.querySelector('[data-fil]'); f.scrollTop -= 500; return f.scrollTop; })()`);
    await p.lire(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => (window.bloc(200), r(1)))))`);
    await attendre("le bloc sous la vue", () => p.lire<boolean>("window.reste() >= 700"));
    assert.equal(await p.lire("document.querySelector('[data-fil]').scrollTop"), haut);
  }));

/** L'humain, 31/12 : l'orbite violette ne disait rien. Une commande en fond montre l'invite, à la couleur du moteur. */
test("une commande en arrière-plan se montre comme une commande, à la couleur de son moteur, agent ouvert ou fermé", async () => {
  const dir = join(hud.projets, "Fond");
  mkdirSync(dir, { recursive: true });
  const ici = await session(hud, dir);
  const id = new URL(ici).searchParams.get("session")!;
  await jouer(hud, "commande en fond", ORDINATEUR, async (p) => {
    const signe = (ou: string) =>
      p.lire<{ invite: boolean; bouge: number; couleur: string; moteur: string } | null>(`(() => {
        const s = document.querySelector(${JSON.stringify(ou)} + ' [role=img][aria-label^="Tâche de fond"] svg');
        if (!s) return null;
        const t = document.createElement('i'); t.style.color = 'var(--signe)'; document.body.append(t);
        const moteur = getComputedStyle(t).color; t.remove();
        return { invite: Boolean(s.querySelector('.cursor')), bouge: s.getAnimations({ subtree: true }).length, couleur: getComputedStyle(s).color, moteur };
      })()`);
    const juste = (v: Awaited<ReturnType<typeof signe>>) => assert.deepEqual(v && [v.invite, v.bouge, v.couleur], [true, 1, v?.moteur]);
    await p.aller(ici);
    await p.ecrire("Message à l'agent", "fond suivi calcul");
    await p.cliquer("Envoyer");
    juste(await attendre("le signe dans la liste, agent ouvert", () => signe(`[data-sid="${id}"]`)));
    await p.aller(adresse);
    juste(await attendre("le signe dans la liste, agent fermé", () => signe(`[data-sid="${id}"]`)));
  });
});
