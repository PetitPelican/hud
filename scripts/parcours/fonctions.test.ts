// Ce que HUD fait de plus qu'une conversation : modèles, livrables, file d'attente, tâches de l'agent, réseau privé.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { relayToken } from "../../apps/daemon/src/relay.ts";
import { SCHEMA_VERSION } from "../../apps/daemon/src/benchmarks.ts";
import { attendre, demarrerHud, ETROIT, JETON, jouer, mettreACote, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";

let hud: Hud;
let projet: string;
before(async () => {
  // Deux services : le choix du service prend sa place sous la saisie, la rangée se resserre.
  hud = await demarrerHud({ env: { COCKPIT_AGENT_OPENCODE: JSON.stringify([process.execPath, join(import.meta.dirname, "..", "..", "apps", "daemon", "test", "fake-agent.mjs")]) } });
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
/** L'agent montre exprès un fichier à la session, comme son outil le fait. */
const montrerFichier = async (id: string, nom: string, titre: string) => {
  writeFileSync(join(projet, nom), `<h1>${titre}</h1>`);
  const r = await fetch(hud.base + "/api/relay/show", { method: "POST", headers: { authorization: "Bearer " + relayToken(JETON, id), "x-cockpit-session": id, "content-type": "application/json" }, body: JSON.stringify({ path: nom, title: titre }) });
  assert.equal(r.status, 200, await r.text());
};
/** Une session dont la dernière réponse montre ces pages, leurs cartes à l'écran. */
const aJugerDans = async (p: Page, noms: string[]) => {
  const url = await session(hud, projet);
  const id = new URL(url).searchParams.get("session")!;
  await p.aller(url);
  await envoyer(p, "bonjour");
  await libre(p);
  for (const n of noms) await montrerFichier(id, `${n.toLowerCase()}.html`, n);
  if (await p.lire<boolean>("innerWidth >= 1024")) await mettreACote(p);
  await attendre("les cartes à juger", () => p.lire<boolean>(`${JSON.stringify(noms)}.every((n) => document.querySelector('[data-fil] [aria-label="Valider ' + n + '"]'))`));
};
/** Où est la main : son nom pour un lecteur d'écran, et si le clavier la voit. */
const main = (p: Page) =>
  p.lire<{ nom: string; visible: boolean; dansLeFil: boolean }>(`(() => { const e = document.activeElement, c = getComputedStyle(e); return { nom: e.getAttribute('aria-label') || e.textContent.trim(), visible: (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== 'none', dansLeFil: Boolean(e.closest('[data-fil]')) }; })()`);
const surMain = (p: Page, nom: string) => attendre(`la main sur « ${nom} », visible`, async () => ((m) => m.nom === nom && m.visible && m.dansLeFil)(await main(p)));
const taper = async (p: Page, key: "Tab" | "Enter" | "Escape", maj = false) => {
  const o = { key, code: key, windowsVirtualKeyCode: { Tab: 9, Enter: 13, Escape: 27 }[key], modifiers: maj ? 8 : 0 };
  await p.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...o, ...(key === "Enter" ? { text: "\r" } : {}) });
  await p.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...o });
};
/** Les messages partis, tels que le fil les montre. */
const bulles = (p: Page) => p.lire<string[]>(`[...document.querySelectorAll('[data-fil] .bg-user')].map((e) => e.textContent.trim())`);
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
      // Un clic dans la page affichée n'arrive pas à HUD : ce qui flotte se ferme quand même.
      if (!taille.tactile)
        for (const [quoi, ouvrir, flotte] of [["le guide", "[data-bouton-aide]", ".ad-carte"], ["le menu des modèles", "button[aria-label^='Modèle : ']", "[role=menu], [role=dialog][aria-label*='odèle']"]] as const) {
          await p.cliquer(/./, ouvrir);
          await attendre(`${quoi} ouvert`, () => p.lire<boolean>(`Boolean(document.querySelector(${JSON.stringify(flotte)}))`));
          const [x, y] = await p.lire<[number, number]>(`(() => { const r = ${cadre}.getBoundingClientRect(); return [r.right - 30, r.top + 40]; })()`);
          for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
          await attendre(`${quoi} fermé`, () => p.lire<boolean>(`!document.querySelector(${JSON.stringify(flotte)})`));
        }
      await p.cliquer("Fermer", "aside[aria-label='Fichier ouvert'] button");
      await attendre("l'aperçu fermé", () => p.lire<boolean>(`!document.querySelector('aside[aria-label="Fichier ouvert"]')`));
    }));

  test(`${ou} : valider sans provoquer de tour, puis l'avis part avec la suite`, () =>
    jouer(hud, `avis ${ou}`, taille, async (p) => {
      const url = await session(hud, projet);
      const id = new URL(url).searchParams.get("session")!;
      const montrer = (nom: string, titre: string) => montrerFichier(id, nom, titre);
      // Un fichier montré ouvre l'aperçu d'office ; au téléphone il couvre le fil : on y juge, puis on le ferme.
      const apercu = `aside[aria-label="Fichier ouvert"]`;
      const fermerApercu = async () => {
        if (ou !== "téléphone") return;
        await p.cliquer("Fermer", "aside[aria-label='Fichier ouvert'] button");
        await attendre("l'aperçu fermé", () => p.lire<boolean>(`!document.querySelector('${apercu}')`));
      };
      await p.aller(url);
      await envoyer(p, "bonjour");
      await libre(p);
      await montrer("accueil.html", "Accueil");
      await attendre("les boutons au pied de l'aperçu", () => p.lire<boolean>(`Boolean(document.querySelector('${apercu} footer [aria-label="Valider Accueil"]'))`));
      await fermerApercu();
      if (ou !== "téléphone") {
        // Au milieu, l'avis se donne au pied de l'aperçu ; pour la suite, les cartes du fil, à côté.
        await p.cliquer("Valider Accueil", `${apercu} footer button`);
        await p.cliquer("Annuler l'avis sur Accueil", `${apercu} footer button`);
        await mettreACote(p);
      }
      const avant = await bulles(p);
      // Une carte seule : notée, rien ne part.
      await p.cliquer("Valider Accueil");
      await p.voir("Lu à son prochain tour");
      await attendre("« Annuler » sur la carte", () => p.lire<boolean>(`Boolean(document.querySelector('[data-fil] [aria-label="Annuler l\\'avis sur Accueil"]'))`));
      assert.deepEqual(await bulles(p), avant, "aucun message");
      await p.cliquer("Annuler l'avis sur Accueil", "[data-fil] button");
      await attendre("les boutons revenus", () => p.lire<boolean>(`Boolean(document.querySelector('[data-fil] [aria-label="Valider Accueil"]')) && !document.querySelector('[data-suite-avis]')`));
      await p.cliquer("Valider Accueil", "[data-fil] button");
      await p.voir("Lu à son prochain tour");
      // « Prévenir l'agent » : un seul message.
      await p.cliquer("Prévenir l'agent", "[data-fil] button");
      await attendre("le message parti", async () => (await bulles(p)).length === avant.length + 1);
      await libre(p);
      assert.equal((await bulles(p)).at(-1), "Validé : « Accueil »");
      await attendre("plus rien à annuler", () => p.lire<boolean>(`!document.querySelector('[data-suite-avis]') && !document.querySelector('[aria-label^="Annuler l\\'avis"]')`));
      // Deux cartes : notées, gardées au rechargement, puis jointes au message suivant.
      await montrer("accueil.html", "Accueil");
      await montrer("contact.html", "Contact");
      await attendre("les deux cartes à juger", () => p.lire<boolean>(`['Accueil', 'Contact'].every((n) => document.querySelector('[data-fil] [aria-label="Valider ' + n + '"]'))`));
      // Au téléphone, l'aperçu couvre le fil : on y juge aussi, avec la même ligne à son pied.
      const messages = await bulles(p);
      if (ou === "téléphone") {
        await p.cliquer("Ouvrir Accueil");
        await p.cliquer("Valider Accueil", `${apercu} button`);
        await attendre("la ligne au pied de l'aperçu", () => p.lire<boolean>(`document.querySelector('${apercu} footer [data-suite-avis]')?.textContent.includes('Lu à son prochain tour') === true`));
        await fermerApercu();
      } else await p.cliquer("Valider Accueil", "[data-fil] button");
      await p.cliquer("Valider Contact", "[data-fil] button");
      const notes = () => p.lire<number>(`document.querySelectorAll('[data-fil] [aria-label^="Annuler l\\'avis"]').length`);
      await attendre("les deux notés", async () => (await notes()) === 2);
      await p.aller(url);
      await attendre("l'état gardé au rechargement", async () => (await notes()) === 2);
      assert.deepEqual(await bulles(p), messages, "deux validations, aucun tour");
      await p.voir("Lu à son prochain tour");
      await envoyer(p, "répète la suite");
      await p.voir("Avec tes 2 validations");
      await libre(p);
      assert.equal((await bulles(p)).at(-1), "répète la suite", "le texte joint ne passe pas pour celui de l'humain");
      // L'agent a bien lu les deux avis, avant le message : il redit ce qu'il a reçu.
      await attendre("les avis redits par l'agent", async () => /reçu :[\s\S]*Validé : « Accueil »[\s\S]*Validé : « Contact »[\s\S]*répète la suite/.test(await p.texte()));
      assert.equal(await notes(), 0);
      assert.ok(!(await p.lire<boolean>(`Boolean(document.querySelector('[data-suite-avis]'))`)));
    }));

  test(`${ou} : valider et retoucher, en un seul message`, () =>
    jouer(hud, `retouche ${ou}`, taille, async (p) => {
      await aJugerDans(p, ["Vitrine", "Panier"]);
      if (ou === "téléphone") await p.cliquer("Fermer", "aside[aria-label='Fichier ouvert'] button");
      const messages = await bulles(p);
      await p.cliquer("Valider Vitrine", "[data-fil] button");
      await p.voir("Lu à son prochain tour");
      await p.cliquer("Retoucher Panier", "[data-fil] button");
      await p.cdp("Input.insertText", { text: "plus d'air en haut" }); // le champ a pris la main
      await p.cliquer("Ajouter", "[data-fil] button");
      await p.voir("1 validé, 1 à retoucher");
      await p.cliquer("Envoyer mes avis", "[data-fil] button");
      await p.voir("Retouche demandée");
      await attendre("un seul message", async () => (await bulles(p)).length === messages.length + 1);
      await libre(p);
      assert.equal((await bulles(p)).at(-1), "Validé : « Vitrine »\nÀ retoucher : « Panier ». plus d'air en haut");
      assert.ok(!(await p.texte()).includes("Avec ta validation"), "le message la dit déjà");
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

  test(`${ou} : vider la conversation, depuis le contexte puis par « /clear »`, () =>
    jouer(hud, `vider ${ou}`, taille, async (p) => {
      await p.aller(await session(hud, projet));
      await envoyer(p, "répète la girafe");
      await p.voir("reçu : répète la girafe");
      await libre(p);
      await p.cliquer(/^(Contexte : |Analyser le contexte)/);
      await p.voir("L'ancienne conversation reste dans ce fil.");
      await p.cliquer("Vider la conversation");
      await p.voir("Conversation vidée");
      assert.ok((await p.texte()).includes("reçu : répète la girafe"), "l'ancienne reste au-dessus du repère");
      await envoyer(p, "répète le zèbre");
      await p.voir("reçu : répète le zèbre");
      await libre(p);
      await envoyer(p, "/clear");
      await attendre("le second repère", () => p.lire<boolean>("document.querySelectorAll('[data-vidage]').length === 2"));
      assert.equal(await p.lire<string>(`document.querySelector('textarea[aria-label="Message à l\\'agent"]').value`), "", "la saisie est vidée");
      // Au travail : refusé en clair, et le message reste dans la saisie.
      await envoyer(p, "sois lent");
      await p.voir("j'attends…");
      await envoyer(p, "/clear");
      await p.voir("l'agent travaille");
      assert.equal(await p.lire<number>("document.querySelectorAll('[data-vidage]').length"), 2);
      await p.lire(`document.querySelector('textarea[aria-label="Message à l\\'agent"]').select()`);
      await p.cliquer("Interrompre");
      await libre(p);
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

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : les épinglés se plient d'un clic, et le restent après un rechargement`, () =>
    jouer(hud, `epingles ${ou}`, taille, async (p) => {
      const url = await session(hud, projet);
      const id = /[0-9a-f-]{36}/.exec(url)![0];
      const epingler = (pinned: boolean) => fetch(`${hud.base}/api/sessions/${id}`, { method: "PATCH", headers: { "content-type": "application/json", authorization: `Bearer ${JETON}` }, body: JSON.stringify({ pinned }) });
      assert.equal((await epingler(true)).status, 200);
      const lignes = () => p.lire<number>("document.querySelectorAll('[aria-label=\"Épinglés\"] [data-sid]').length");
      await p.aller(hud.base + "/");
      await attendre("l'épinglé", async () => (await lignes()) === 1);
      await p.cliquer(/^Épinglés/);
      await attendre("la section pliée", async () => (await lignes()) === 0);
      await p.aller(hud.base + "/");
      await p.voir("Épinglés");
      assert.equal(await lignes(), 0);
      await p.cliquer(/^Épinglés/);
      await attendre("la section dépliée", async () => (await lignes()) === 1);
      assert.equal((await epingler(false)).status, 200);
    }));

test("ordinateur : les avis se donnent au clavier, la main ne se perd pas", () =>
  jouer(hud, "avis clavier", ORDINATEUR, async (p) => {
    await aJugerDans(p, ["Atlas", "Balise"]);
    await p.lire(`document.querySelector('[data-fil] [aria-label="Ouvrir Atlas"]').focus()`);
    await taper(p, "Tab");
    await surMain(p, "Retoucher Atlas");
    await taper(p, "Enter");
    await surMain(p, "Ce qu'il faut retoucher sur Atlas");
    await taper(p, "Escape");
    await surMain(p, "Retoucher Atlas");
    await taper(p, "Enter");
    await surMain(p, "Ce qu'il faut retoucher sur Atlas");
    await p.cdp("Input.insertText", { text: "le titre" });
    await taper(p, "Tab");
    await surMain(p, "Annuler");
    await taper(p, "Escape"); // depuis un bouton aussi : la retouche se referme, l'aperçu reste
    await surMain(p, "Retoucher Atlas");
    assert.ok(await p.lire<boolean>(`Boolean(document.querySelector('aside[aria-label="Fichier ouvert"]'))`), "Échap n'a pas fermé l'aperçu");
    await taper(p, "Enter");
    await surMain(p, "Ce qu'il faut retoucher sur Atlas");
    await taper(p, "Enter", true);
    await p.cdp("Input.insertText", { text: "et le pied" });
    await taper(p, "Enter");
    await surMain(p, "Modifier la retouche de Atlas");
    await p.lire(`document.querySelector('[data-fil] [aria-label="Valider Balise"]').focus()`);
    await taper(p, "Enter");
    await surMain(p, "Annuler l'avis sur Balise");
    await p.lire(`[...document.querySelectorAll('[data-fil] button')].find((b) => b.textContent === 'Envoyer mes avis').focus()`);
    await taper(p, "Enter");
    await surMain(p, "Validé");
    await attendre("les deux avis partis, la retouche sur ses deux lignes", () => p.lire<boolean>(`document.querySelector('[data-fil]').textContent.includes("À retoucher : « Atlas ». le titre\\net le pied\\nValidé : « Balise »")`));
  }));

test("ordinateur étroit : aperçu ouvert, les avis tiennent dans la carte", () =>
  jouer(hud, "avis étroit", ETROIT, async (p) => {
    await aJugerDans(p, ["Un titre de page bien trop long pour tenir sur une seule ligne de la colonne", "Cadran"]);
    await attendre("l'aperçu ouvert", () => p.lire<boolean>(`Boolean(document.querySelector('aside[aria-label="Fichier ouvert"]'))`));
    /** Ce qu'une carte coupe sans rien dire : sa bordure masque ce qui dépasse. */
    const coupes = () =>
      p.lire<string[]>(`[...document.querySelectorAll('[data-fil] [data-livrable]')].flatMap((c) => { const r = c.getBoundingClientRect(); return [...c.querySelectorAll('button:not(.absolute), textarea, [data-avis]')].filter((e) => { const q = e.getBoundingClientRect(); return q.width && (q.left < r.left || q.right > r.right || e.scrollWidth > e.clientWidth + 1 && e.tagName !== 'TEXTAREA'); }).map((e) => e.getAttribute('aria-label') || e.textContent); })`);
    const largeur = await p.lire<number>(`document.querySelector('[data-fil] [data-livrable]').getBoundingClientRect().width`);
    assert.ok(largeur < 560, `la colonne est étroite : ${largeur} px`);
    assert.deepEqual(await coupes(), []);
    await p.cliquer("Valider Cadran", "[data-fil] button");
    await p.voir("Lu à son prochain tour");
    assert.deepEqual(await coupes(), []);
    await p.cliquer(/^Retoucher Un titre/, "[data-fil] button");
    assert.deepEqual(await coupes(), []);
    const champ = await p.lire<number>(`document.querySelector('[data-fil] textarea').getBoundingClientRect().width`);
    assert.ok(champ > largeur - 40, `le champ prend la ligne : ${champ} px sur ${largeur}`);
    await p.cdp("Input.insertText", { text: "plus court" });
    await p.cliquer("Ajouter", "[data-fil] button");
    await p.voir("1 validé, 1 à retoucher");
    assert.deepEqual(await coupes(), []);
  }));

test("ordinateur : un avis refusé par le service n'est pas perdu", () =>
  jouer(hud, "avis refusé", ORDINATEUR, async (p) => {
    // Le service refuse le prochain message quand on le lui demande : la réponse qu'il donnerait, à sa place.
    await p.cdp("Page.addScriptToEvaluateOnNewDocument", {
      source: `const E = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { const m = JSON.parse(d); if (window.__refus && m.type === 'prompt') { window.__refus = false; setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'error', message: "refus d'essai", clientId: m.clientId, sessionId: m.sessionId }) })), 50); return; } return E.call(this, d); };`,
    });
    await aJugerDans(p, ["Delta", "Encre"]);
    await p.cliquer("Valider Delta", "[data-fil] button");
    await p.voir("Lu à son prochain tour");
    // « Prévenir l'agent » refusé : dit, et l'avis reste noté.
    await p.lire(`(() => { const f = window.fetch; window.fetch = (u, o) => String(u).endsWith('/avis/prevenir') ? (window.fetch = f, Promise.resolve(new Response(JSON.stringify({ error: "refus d'essai" }), { status: 400 }))) : f(u, o); })()`);
    await p.cliquer("Prévenir l'agent", "[data-fil] button");
    await p.voir("L'agent n'est pas prévenu : refus d'essai");
    await p.voir("Lu à son prochain tour");
    await p.cliquer("Retoucher Encre", "[data-fil] button");
    await p.cdp("Input.insertText", { text: "plus net" });
    await p.cliquer("Ajouter", "[data-fil] button");
    await p.lire("window.__refus = true");
    await p.cliquer("Envoyer mes avis", "[data-fil] button");
    await attendre("les avis rendus à la saisie", () => p.lire<boolean>(`document.querySelector('[aria-label="Message à l\\'agent"]').value === "Validé : « Delta »\\nÀ retoucher : « Encre ». plus net"`));
    await attendre("les boutons revenus, la validation toujours notée", () => p.lire<boolean>(`Boolean(document.querySelector('[data-fil] [aria-label="Valider Encre"]')) && Boolean(document.querySelector('[data-fil] [aria-label="Annuler l\\'avis sur Delta"]'))`));
  }));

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
    await attendre("la case cochée dans le fichier", () => listeOuRien(fichier).includes("- [x] Corriger le menu"));
    await p.cliquer("Annuler");
    await attendre("le fichier d'avant", () => listeOuRien(fichier) === avant);
  }));

/** La liste telle qu'elle est, ou rien : le service écarte le fichier un instant pour ne jamais écraser un autre écrivain. */
const listeOuRien = (fichier: string): string => {
  try {
    return readFileSync(fichier, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  }
};

// Ce que le paquet a endormi : replié sous « À faire », repris au clavier, le bloc entier revient dans la todo.
for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : reprendre au clavier une tâche en sommeil`, () =>
    jouer(hud, `sommeil ${ou}`, taille, async (p) => {
      const agent = join(hud.projets, "Equipe", "agents", taille.tactile ? "Dort2" : "Dort1");
      const mind = join(agent, "brain", "mind");
      mkdirSync(mind, { recursive: true });
      writeFileSync(join(mind, "todo.md"), "# À faire\n\n- [ ] Peindre la porte\n");
      writeFileSync(join(mind, "todo-sommeil.md"), "# En sommeil\n\n## Mises en sommeil le 2026-12-01\n\n- [ ] **Ranger la cave**\n  d'abord les cartons\n- [ ] Vider le grenier\n");
      await p.aller(await session(hud, agent));
      if (taille.tactile) await p.cliquer("Afficher ou masquer les détails de la session");
      await p.cliquer("Tout voir");
      const clavier = async (selecteur: string) => {
        await attendre(selecteur, () => p.lire<boolean>(`Boolean(document.querySelector(${JSON.stringify(selecteur)}))`));
        await p.lire(`document.querySelector(${JSON.stringify(selecteur)}).focus(), 1`);
        await p.touche("Enter");
      };
      await p.voir("En sommeil");
      assert.ok(!(await p.texte()).includes("Ranger la cave"), "la section arrive repliée");
      await p.cliquer(/^En sommeil/);
      await p.voir("en sommeil depuis le 01/12");
      await clavier('[aria-label="Reprendre : Ranger la cave"]');
      await attendre("le bloc revenu", () => listeOuRien(join(mind, "todo.md")).endsWith("- [ ] **Ranger la cave**\n  d'abord les cartons\n"));
      await attendre("la main sur le suivant", () => p.lire<boolean>(`document.activeElement?.getAttribute('aria-label') === 'Reprendre : Vider le grenier'`));
      await p.touche("Enter");
      await attendre("la section partie", () => p.lire<boolean>(`![...document.querySelectorAll('button')].some((e) => e.innerText.startsWith('En sommeil'))`));
      await attendre("la main en tête de page", () => p.lire<boolean>(`document.activeElement?.innerText?.trim() === 'Suivi'`));
      assert.ok(!readFileSync(join(mind, "todo-sommeil.md"), "utf8").includes("- [ ]"));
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
    await p.cliquer("Commit d'un fichier", "button[type=submit]");
    await attendre("le commit", () => git("log", "-1", "--format=%s") === "La page dit deux");
    assert.equal(git("show", "--name-only", "--format=", "HEAD"), "page.txt", "seul le fichier coché est pris");
    assert.notEqual(git("rev-parse", "HEAD"), git("--git-dir", serveur, "rev-parse", "main"), "rien n'est parti avant qu'on pousse");
    await p.cliquer("Pousser 1 commit");
    await p.voir("Pousser 1 commit sur origin");
    await p.cliquer(/^Pousser/, "[role=dialog] button");
    await attendre("le commit sur le serveur", () => git("rev-parse", "HEAD") === git("--git-dir", serveur, "rev-parse", "main"));
  }));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : une branche neuve, un commit défait puis refait, un travail mis de côté puis repris, tout depuis l'onglet Git`, () =>
    jouer(hud, `git gestes ${ou}`, taille, async (p) => {
      const depot = join(hud.projets, `Depot-${ou.slice(0, 3)}`);
      mkdirSync(join(depot, "src"), { recursive: true });
      const git = (...a: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...a], { cwd: depot, encoding: "utf8" }).trim();
      git("init", "-q", "-b", "main");
      git("config", "user.name", "Essai");
      git("config", "user.email", "essai@example.invalid");
      // HUD lit ce dépôt sans les réglages de l'essai : les fins de ligne se règlent dans le dépôt même.
      git("config", "core.autocrlf", "false");
      for (const n of ["un", "deux"]) {
        writeFileSync(join(depot, "src", "page.txt"), n + "\n");
        git("add", ".");
        git("commit", "-q", "-m", `La page dit ${n}`);
      }
      writeFileSync(join(depot, "src", "page.txt"), "trois\n");
      await p.aller(await session(hud, depot));
      if (taille.tactile) await p.cliquer("Afficher ou masquer les détails de la session");
      await p.cliquer("Git", onglet);
      // Au téléphone, le graphe naît plié : les fichiers d'abord.
      if (taille.tactile) await p.cliquer(/^Graphe/);
      await p.voir("La page dit deux");
      const menu = async (ou: string | RegExp, choix: string | RegExp) => {
        await p.cliquer(ou);
        await p.cliquer(choix, "[role=menuitem]");
      };

      await menu(/^Branche /, "Nouvelle branche…");
      await p.ecrire("Nom", "pas possible");
      await p.cliquer("Créer", "[role=dialog] button");
      await p.voir("n'est pas un nom possible");
      await p.touche("Escape");
      await menu(/^Branche /, "Nouvelle branche…");
      await p.ecrire("Nom", "essai");
      await p.cliquer("Créer", "[role=dialog] button");
      await attendre("la branche", () => git("symbolic-ref", "--short", "HEAD") === "essai");
      await attendre("la fenêtre fermée", () => p.lire<boolean>("!document.querySelector('[role=dialog]')"));

      // Un fichier déplié montre ses lignes sur place.
      await p.cliquer(/page\.txt/, ".gf .nom");
      await p.voir("+trois");
      await p.cliquer(/page\.txt/, ".gf .nom");

      await menu("Autres façons de faire un commit", /^Défaire le dernier commit/);
      await attendre("le commit défait", () => git("log", "-1", "--format=%s") === "La page dit un");
      assert.equal(readFileSync(join(depot, "src", "page.txt"), "utf8"), "trois\n", "les fichiers n'ont pas bougé");
      await attendre("son message revenu", () => p.lire<boolean>("document.querySelector('[aria-label=\"Message du commit\"]')?.value === 'La page dit deux'"));

      await p.cliquer("Prendre src/page.txt", "[role=checkbox]");
      await menu("Autres gestes Git", /^Mettre de côté les fichiers cochés/);
      await p.cliquer("Mettre de côté", "[role=dialog] button");
      await attendre("le dossier propre", () => git("--no-optional-locks", "status", "--porcelain") === "");
      await p.voir("Mis de côté");
      // Ses gestes se montrent quand on est sur sa ligne : on l'ouvre pour voir ce qu'elle contient, puis on la reprend.
      await p.cliquer(/^1 fichier/, "button[aria-expanded]");
      await p.voir("page.txt");
      await menu("Gestes sur « 1 fichier »", "Reprendre");
      await attendre("le travail revenu", () => readFileSync(join(depot, "src", "page.txt"), "utf8") === "trois\n");
      // git rend les fichiers avant de vider sa liste : lue entre les deux, elle échoue (« bad revision 'refs/stash' »).
      await attendre("la mise de côté retirée", () => git("for-each-ref", "refs/stash") === "");
      assert.equal(git("stash", "list"), "");
      await p.disparu("Mis de côté");
      assert.deepEqual(await p.debords(), []);
    }));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : répondre à une question de l'agent depuis le Backlog`, () =>
    jouer(hud, `backlog ${ou}`, taille, async (p) => {
      await p.aller(await session(hud, projet));
      await envoyer(p, "question claude");
      await p.voir("L'agent te pose une question");
      if (taille.tactile) await p.cliquer("Afficher ou masquer les détails de la session");
      await p.cliquer("Suivi : une question attend ta réponse", onglet);
      const ici = "section[aria-label=Backlog] button";
      // Plié, il garde la première question en vue ; déplié, on y répond.
      await p.cliquer(/^Backlog/, ici);
      await attendre("le Backlog plié", () => p.lire<boolean>(`document.querySelectorAll(${JSON.stringify(ici)}).length === 1 && document.querySelector(${JSON.stringify(ici)}).innerText.includes('Quelle couleur')`));
      await p.cliquer(/^Backlog/, ici);
      await p.cliquer(/^Quelle couleur/, ici);
      // Une question à choix unique : un clic envoie, comme sur la carte.
      await p.cliquer(/^. Vert$/, ici);
      await attendre("plus de question, plus de Backlog", () => p.lire<boolean>("!document.querySelector('section[aria-label=Backlog]')"));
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
    // Montrée une seule fois, en haut de Suivi : la ligne de la todo s'efface devant elle.
    assert.equal(await p.lire<number>(`[...document.querySelectorAll('aside button')].filter((b) => b.offsetParent && b.innerText.includes('Quelle couleur ?')).length`), 1);
    await p.cliquer("Tout voir");
    await p.cliquer(/^Quelle couleur \?/, "aside button[aria-expanded]");
    await attendre("le Backlog ouvert", () => p.lire<boolean>(`Boolean(document.querySelector('section[aria-label=Backlog]')?.offsetWidth)`));
    await p.cliquer(/^. Vert$/, "section[aria-label=Backlog] button");
    await attendre("plus de question, plus de Backlog", () => p.lire<boolean>("!document.querySelector('section[aria-label=Backlog]')"));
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
    await p.cliquer(/^Réglages par défaut/, "[role=tab]");
    await p.cliquer("Modèle sur Claude");
    await p.cliquer(/^Grand/, "[role=option]");
    await attendre("le réglage gardé", () => p.lire<boolean>(`fetch('/api/reglages/moteurs').then((r) => r.json()).then((r) => r.reglages.moteurs.claude.modele === 'grand')`));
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
    await p.cliquer(/^Réglages par défaut/, "[role=tab]");
    await p.cliquer(/^Les? faire suivre$|^La faire suivre$/);
    await p.voir("suit le réglage");
    await p.cliquer("Annuler");
    await p.voir("faire suivre");
  }));

// L'humain, 30/12 : « supprime réglages en dessous et mets ultracode dans les options du modèle ».
for (const [liste, FAKE_MODELES] of [["longue", "Opus 9.2,Opus 9.1,Opus 9,Opus 8.4,Opus 8.3,Opus 8.2,Opus 8.1,Opus 8,Opus 7"], ["courte", "Opus 9.2,Sonnet 9.2"]] as const)
  test(`liste ${liste} : ce que l'agent règle à part s'allume dans le menu du modèle, sans bouton « Réglages »`, async () => {
    const deux = await demarrerHud({ env: { FAKE_CONFIG: "1", FAKE_MODELES } });
    try {
      for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
        await jouer(deux, `réglages dans le modèle ${liste} ${ou}`, taille, async (p) => {
          await p.aller(await session(deux, join(deux.projets, "Projet-essai")));
          await envoyer(p, "bonjour");
          await libre(p);
          assert.equal(await p.lire<boolean>(`[...document.querySelectorAll("[data-reglages] button")].some((b) => b.innerText.trim() === "Réglages")`), false);
          await p.cliquer(/^Modèle : /);
          await p.cliquer(/^Mode rapide/);
          await attendre("allumé dans le menu", () => p.lire<boolean>(`[...document.querySelectorAll("[role=switch], [role=menuitemcheckbox]")].some((b) => b.innerText.startsWith("Mode rapide") && b.getAttribute("aria-checked") === "true")`));
          await p.touche("Escape");
          await attendre("le point du bouton", () => p.lire<boolean>(`Boolean(document.querySelector('[data-reglages] [aria-label="Mode rapide activé"]'))`));
          assert.deepEqual(await p.debords(), []);
        });
    } finally {
      await deux.fermer();
    }
  });

// L'humain, 31/12 : la longue liste des rôles d'un paquet ne laissait qu'un trait à celle des modèles.
for (const [liste, FAKE_MODELES] of [["longue", "Opus 9.2,Opus 9.1,Opus 9,Opus 8.4,Opus 8.3,Opus 8.2,Opus 8.1,Opus 8,Opus 7"], ["courte", "Opus 9.2,Sonnet 9.2"]] as const)
  test(`liste ${liste} : une longue liste de rôles reste repliée, et les modèles gardent leur place`, async () => {
    const roles = ["archi-dette", "archi-donnees", "archi-structure", "fiabilite-code", "fiabilite-donnees", "fiabilite-filets", "fiabilite-livraison", "qualite-accessibilite", "qualite-interface", "qualite-textes"];
    const deux = await demarrerHud({ env: { FAKE_CONFIG: "1", FAKE_MODELES, FAKE_ROLES: roles.join(",") } });
    try {
      for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
        await jouer(deux, `rôles repliés ${liste} ${ou}`, taille, async (p) => {
          await p.aller(await session(deux, join(deux.projets, "Projet-essai")));
          await envoyer(p, "bonjour");
          await libre(p);
          await p.cliquer(/^Modèle : /);
          await p.voir("Agent");
          const role = () => p.lire<boolean>(`[...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "archi-dette" && b.getClientRects().length > 0)`);
          // La hauteur du premier modèle réellement visible dans sa liste, pas seulement présente dans la page.
          const place = () => p.lire<number>(`(() => { const l = document.querySelector("[data-groupes]"); return l ? l.clientHeight : 999; })()`);
          assert.equal(await role(), false, "repliée à l'ouverture");
          assert.ok((await place()) >= 110, `${await place()} px pour les modèles`);
          await p.cliquer(/^Agent/, "[role=dialog] button, [role=menu] button");
          await attendre("les rôles dépliés", role);
          assert.ok((await place()) >= 110, `rôles dépliés : ${await place()} px pour les modèles`);
          assert.deepEqual(await p.debords(), []);
        });
    } finally {
      await deux.fermer();
    }
  });

// L'humain, 30/12 : « il y en a trop de proposés, on veut juste les dernières versions, et sinon on va dans plus de modèles ».
test("beaucoup de versions : les dernières d'emblée, le reste sous « Plus de modèles », au menu comme dans l'Atelier", async () => {
  const noms = ["Opus 9.2", "Sonnet 9.2", "Haiku 9.1", "Opus 9.1", "Sonnet 9.1", "Haiku 9", "Opus 9", "Sonnet 9", "Opus 8.4", "Opus 8.3"];
  const deux = await demarrerHud({ env: { FAKE_MODELES: noms.join(",") } });
  const RECENTS = noms.slice(0, 3);
  try {
    // L'ordinateur en dernier : le réglage qu'il pose dans l'Atelier vaudrait pour la session suivante.
    for (const [ou, taille] of [["téléphone", TELEPHONE], ["ordinateur", ORDINATEUR]] as const)
      await jouer(deux, `versions ${ou}`, taille, async (p) => {
        const lignes = () => p.lire<string[]>(`[...document.querySelectorAll("[data-groupes] [data-ligne]")].map((e) => e.firstElementChild.textContent)`);
        const options = () => p.lire<string[]>(`[...document.querySelectorAll("[role=option]")].map((e) => e.textContent.trim())`);
        await p.aller(await session(deux, join(deux.projets, "Projet-essai")));
        await envoyer(p, "bonjour");
        await libre(p);
        await p.cliquer(/^Modèle : /);
        await attendre("les dernières versions", async () => (await lignes()).join() === RECENTS.join());
        await p.cliquer(/^Plus de modèles/, "[data-groupes] button");
        await attendre("toutes les versions", async () => (await lignes()).length === noms.length);
        // Une version ancienne choisie se voit ensuite sans rien ouvrir, et « Plus de modèles » est refermé.
        await p.cliquer(/^Opus 8\.4/, "[data-ligne]");
        await attendre("Opus 8.4 en service", () => p.lire<boolean>(`Boolean(document.querySelector('button[aria-label^="Modèle : Opus 8.4"]'))`));
        await p.cliquer(/^Modèle : /);
        await attendre("l'ancienne en service, visible", async () => (await lignes()).join() === [...RECENTS, "Opus 8.4"].join());
        await p.touche("Escape");
        if (taille !== ORDINATEUR) return;
        await p.cliquer("Atelier");
        await p.cliquer(/^Agents/, "nav button");
        await p.cliquer(/^Réglages par défaut/, "[role=tab]");
        await p.cliquer("Modèle sur Claude");
        await attendre("la liste courte", async () => (await options()).at(-1) === "Plus de modèles" && (await options()).length <= RECENTS.length + 2);
        await p.cliquer("Plus de modèles", "[role=option]");
        await attendre("la liste entière", async () => (await options()).length === noms.length);
        await p.cliquer(/^Haiku 9$/, "[role=option]");
        await attendre("le réglage gardé", () => p.lire<boolean>(`fetch('/api/reglages/moteurs').then((r) => r.json()).then((r) => r.reglages.moteurs.claude.modele === 'haiku-9')`));
      });
  } finally {
    await deux.fermer();
  }
});

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["fenêtre étroite", ETROIT], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : chaque page de l'Atelier s'ouvre et tient`, () =>
    jouer(hud, `atelier ${ou}`, taille, async (p) => {
      await ouvrirAtelier(p);
      for (const page of ["Agents", "Outils", "Modèles", "Consommation", "Sauvegarde", "Entretien", "Avancé"]) {
        // Au téléphone, la tuile dit son compte avant son nom, une fois qu'il est lu.
        // La jauge du haut porte aussi le mot « Consommation » : on vise l'entrée du sommaire.
        await p.cliquer(new RegExp(`^(\\d+ |! )?${page}`), "[data-aide^=atelier-]");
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
      await p.cliquer("À côté de la conversation");
      assert.deepEqual(await p.debords(), [], "aperçu placé à côté");
      // L'en-tête se mesure à l'image qui suit : à 1280 il replie ses trois panneaux dans « … »,
      // à 1440 il les garde. On attend cet état avant de chercher le bouton.
      if (largeur === 1280) {
        await attendre("les panneaux repliés dans le menu", () => p.lire<boolean>(`Boolean(document.querySelector('[class~="group/tete"][data-menu]'))`));
        await p.cliquer("Actions sur la session");
        await p.cliquer(/^Fichiers$/);
      } else await p.cliquer(/^Fichiers/);
      await attendre("les deux colonnes ouvertes", () => p.lire<boolean>(`Boolean(document.querySelector('aside[aria-label="Fichier ouvert"]')) && Boolean(document.querySelector('[role=tab][aria-selected=true][aria-label^="Fichiers"]'))`));
      // À 1280, trois colonnes n'entrent pas : l'aperçu prend la place du fil. À 1440, le fil reste, étroit.
      assert.equal(await p.lire<boolean>(`(document.querySelector('[data-fil]')?.clientWidth ?? 0) > 0`), largeur === 1440);
      // Les anneaux sous la saisie restent sur la rangée des réglages, sans leur chiffre.
      // La rangée se resserre à l'image qui suit l'ouverture de la colonne : on attend ce même état.
      if (largeur === 1440) await attendre("les anneaux alignés, sans chiffre", async () => String(await p.lire<number[]>(`(() => { const m = document.querySelector('button[aria-label^="Modèle : "]'), l = document.querySelector('button[title^="Limites"]'); return l ? [Math.round(l.getBoundingClientRect().top + l.offsetHeight / 2 - m.getBoundingClientRect().top - m.offsetHeight / 2), l.innerText.trim().length] : [0, 0]; })()`)) === "0,0");
    }));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : les modèles se filtrent, se comparent au clavier et tiennent sans défiler de côté`, () =>
    jouer(hud, `modèles comparés ${ou}`, taille, async (p) => {
      const note = (id: string, provider: string, creator: string, model: string, effort: string | null, aaIndex: number, costPerTaskUsd: number) => ({ id, provider, creator, model, effort, releaseDate: null, aaIndex, costPerTaskUsd, priceInPerM: 5, priceOutPerM: 25, speedTps: 61, ttftS: 1 });
      writeFileSync(join(hud.donnees, "benchmarks-cache.json"), JSON.stringify({ schemaVersion: SCHEMA_VERSION, indexVersion: "essai", updatedAt: Date.now(), source: "aa", note: null, entries: [note("a", "claude", "Essai A", "Claude Essai Grand", "high", 70, 1.25), note("a2", "claude", "Essai A", "Claude Essai Grand", "low", 55, 0.4), note("b", "antigravity", "Essai B", "Gemini Essai Très Long Nom", null, 69, 0.005)] }));
      await ouvrirAtelier(p);
      await p.cliquer(/^(\d+ |! )?Modèles/);
      // Au téléphone, la page s'ouvre sur le classement : les courbes y sont illisibles.
      const vue = await attendre("la vue de départ", () => p.lire<string | null>(`document.querySelector('[data-vue][aria-pressed=true]')?.dataset.vue ?? null`));
      assert.equal(vue, taille.tactile ? "classement" : "courbes");
      if (taille.tactile) await p.cliquer("Courbes");
      const point = (id: string) => `document.querySelector('[data-point="${id}"]')`;
      await attendre("les courbes", () => p.lire<boolean>(`Boolean(${point("a2")})`));
      // Au clavier : un point se choisit avec Entrée, sa phrase et sa bande arrivent.
      await p.lire(`${point("a")}.focus()`);
      await p.touche("Enter");
      await p.voir("1 équivalent à 2 points près ; le moins cher : Gemini Essai Très Long Nom, Sans réglage, moins de 0,01 $.");
      assert.ok(await p.lire<boolean>(`Boolean(document.querySelector('[data-bande]')) && document.activeElement === ${point("a")}`));
      await p.cliquer("Voir les équivalents");
      await p.voir("250 fois moins cher");
      // Une autre référence : la ligne monte en tête, le point garde le focus.
      await p.lire(`${point("a2")}.focus()`);
      await p.touche("Enter");
      await p.voir("déjà 69 au plus bas");
      assert.ok(await p.lire<boolean>(`document.activeElement === ${point("a2")} && ${point("a2")}.getAttribute('aria-pressed') === 'true'`));
      assert.deepEqual(await p.debords(), [], "équivalents");

      await p.cliquer("Classement");
      const table = `document.querySelector('table')`;
      assert.ok(await p.lire<boolean>(`${table}.scrollWidth <= ${table}.parentElement.clientWidth`), "tout tient dans la largeur");
      // Le filtre reste ouvert entre deux choix ; Échap le referme et rend le focus.
      await p.cliquer(/^Fournisseurs : /, "[role=combobox]");
      await p.cliquer(/^Essai A/, "[role=option]");
      await attendre("Gemini filtré", () => p.lire<boolean>(`!${table}.innerText.includes('Gemini Essai')`));
      await p.cliquer(/^Essai B/, "[role=option]");
      await attendre("Gemini revenu", () => p.lire<boolean>(`${table}.innerText.includes('Gemini Essai')`));
      await p.touche("Escape");
      assert.ok(await p.lire<boolean>(`!document.querySelector('[role=listbox]') && document.activeElement.getAttribute('aria-label') === 'Fournisseurs : Essai A, Essai B'`));
      await p.cliquer("Tout afficher");
      await p.cliquer(/^Modèles : /, "[role=combobox]");
      await p.ecrire("Chercher un modèle", "très long");
      await attendre("la liste réduite", () => p.lire<boolean>(`document.querySelectorAll('[role=option]').length === 1`));
      await p.touche("Enter");
      await attendre("un seul modèle", () => p.lire<boolean>(`!${table}.innerText.includes('Claude Essai')`));
      await p.touche("Escape");
    }));

test("le réseau privé est éteint tant qu'on ne l'allume pas", () =>
  jouer(hud, "réseau privé", ORDINATEUR, async (p) => {
    await p.cliquer(/^Réglages$/);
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
      await p.cliquer(/^Réglages$/);
      await p.cliquer(/^Comptes/, "nav[aria-label='Catégories de réglages'] button");
      await p.cliquer(/Ajouter un compte Claude/);
      await attendre("la lecture en retard rendue", () => p.lire<boolean>("window.retenue === true"));
      await p.voir("colle-le ici");
      await new Promise((r) => setTimeout(r, 1000));
      await p.ecrire("Si elle te donne un code, colle-le ici :", "bon-code");
      await p.cliquer("Valider");
      await p.voir("2 comptes connectés");
      await p.cliquer("Utiliser ce compte");
      await p.voir("Qui passe sur ce compte ?");
      await p.cliquer("Nouveaux agents seulement");
      await p.voir("Compte utilisé");
    });
  } finally {
    await deux.fermer();
  }
});

// Ce qui tourne en arrière-plan s'arrête d'ici, sans arrêter l'agent (l'humain, 30/12).
for (const [ou, ecran] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : arrêter une commande en arrière-plan, elle seule`, async () => {
    await jouer(hud, `arrêter une commande, ${ou}`, ecran, async (p) => {
      await p.aller(await session(hud, join(hud.projets, "Projet-essai")));
      await p.ecrire("Message à l'agent", "fond suivi");
      await p.cliquer("Envoyer");
      await p.cliquer(/Lance le serveur/);
      await p.cliquer("Arrêter");
      await p.cliquer("Confirmer l'arrêt");
      await p.voir("Arrêtée par toi");
    });
  });

// Changer de compte emmène les agents, sauf celui que l'humain a réglé à part (l'humain, 30/12).
test("changer de compte Claude : un agent seul depuis son menu, puis tous les autres", async () => {
  const deux = await demarrerHud({ env: { FAKE_AUTH_PAR_DOSSIER: "1" } });
  const entetes = { authorization: "Bearer " + JETON, "content-type": "application/json" };
  const lire = async <T>(chemin: string, corps?: unknown) => (await (await fetch(deux.base + chemin, { headers: entetes, ...(corps ? { method: "POST", body: JSON.stringify(corps) } : {}) })).json()) as T;
  try {
    const url = await session(deux, join(deux.projets, "Projet-essai"));
    const seul = url.split("session=").at(-1)!;
    for (let i = 0; i < 2; i++) await session(deux, join(deux.projets, "Projet-essai"));
    const { profile } = await lire<{ profile: { id: string } }>("/api/account-profiles", { provider: "claude", label: "studio@exemple.fr" });
    await lire(`/api/account-profiles/${profile.id}/login`, {});
    await lire(`/api/account-profiles/${profile.id}/code`, { code: "bon-code" });
    const suivants = async () => (await lire<{ id: string; accountId?: string; accountNext?: { id: string } }[]>("/api/sessions")).filter((s) => (s.accountNext?.id ?? s.accountId) === profile.id).map((s) => s.id);
    await jouer(deux, "changer de compte", ORDINATEUR, async (p) => {
      await p.aller(url);
      await p.cliquer("Actions sur la session");
      await p.cliquer("Compte Claude");
      await p.voir("Au repos, il redémarre tout de suite dessus ; sinon à la fin de son tour. La conversation reste.");
      await p.cliquer("studio@exemple.fr");
      await attendre("cet agent seul", async () => (await suivants()).join() === seul);
      await p.cliquer(/^Réglages$/);
      await p.cliquer(/^Comptes/, "nav[aria-label='Catégories de réglages'] button");
      await p.cliquer("Utiliser ce compte");
      await p.cliquer("Aussi mes 2 agents");
      await attendre("tous les agents", async () => (await suivants()).length === 3);
    });
  } finally {
    await deux.fermer();
  }
});

test("un agent au travail s'anime à la couleur de son moteur, dans les deux thèmes", async () => {
  const faux = JSON.stringify([process.execPath, join(import.meta.dirname, "..", "..", "apps", "daemon", "test", "fake-agent.mjs")]);
  const trois = await demarrerHud({ env: { COCKPIT_AGENT_OPENCODE: faux, COCKPIT_AGENT_ANTIGRAVITY: faux } });
  try {
    await jouer(trois, "couleurs des moteurs", ORDINATEUR, async (p) => {
      for (const moteur of ["claude", "antigravity", "opencode"]) {
        // Un dossier par moteur : la liste se range par date, son ordre n'est pas une preuve.
        const dossier = join(trois.projets, `Essai-${moteur}`);
        mkdirSync(dossier);
        await p.aller(await session(trois, dossier, moteur));
        await envoyer(p, "sois lent");
        await p.voir("j'attends…");
      }
      // Le signe de chaque agent dans la liste, comparé à la teinte du thème lue sur la page.
      const signes = `["claude", "antigravity", "opencode"].map((m) => { const nom = [...document.querySelectorAll('nav[aria-label="Sessions"] *')].find((e) => !e.children.length && e.textContent.trim() === 'Essai-' + m); let l = nom; while (l && !l.querySelector('[role=img]')) l = l.parentElement; const t = l?.querySelector('[role=img] svg circle'); return t ? getComputedStyle(t).fill : null; })`;
      const teinte = (nom: string) => `(() => { const e = document.body.appendChild(document.createElement('i')); e.style.color = 'var(--${nom})'; const c = getComputedStyle(e).color; e.remove(); return c; })()`;
      for (const theme of ["dark", "light"] as const) {
        await p.theme(theme);
        const attendues = [await p.lire<string>(teinte("signe")), await p.lire<string>(teinte("live")), await p.lire<string>(teinte("ink"))];
        assert.equal(new Set(attendues).size, 3, "trois couleurs distinctes");
        await attendre(`les trois couleurs, thème ${theme}`, async () => { const vues = await p.lire<string[]>(signes); return JSON.stringify(vues) === JSON.stringify(attendues); });
      }
    });
  } finally {
    await trois.fermer();
  }
});

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : plusieurs plans s'enchaînent, se plient et changent d'ordre dans le fichier`, () =>
    jouer(hud, `plans ${ou}`, taille, async (p) => {
      const agent = join(hud.projets, `Plans-${taille.largeur}`);
      const fichier = join(agent, "plan.md");
      mkdirSync(agent, { recursive: true });
      writeFileSync(fichier, "# Plan — Fondations\n\n## Vague 1\n- [x] 1.1 (Beta) Creuser\n\n# Plan — Murs\n\n## Vague 1\n- [~] 1.1 (Beta) Monter\n- [ ] 1.2 (Beta) Percer\n  attend → la taille des fenêtres\n\n# Plan — Toit\n\n## Vague 1\n- [ ] 1.1 (Beta) Couvrir\n");
      const adresse = await session(hud, agent);
      await p.aller(adresse);
      // La ligne sous l'en-tête résume le plan en cours, et y mène ; le plan ouvert, elle se retire.
      // La ligne des étapes se replie vers le haut, le reste après un rechargement, et se rouvre.
      await p.cliquer("Replier les étapes");
      await attendre("la ligne repliée", () => p.lire<boolean>("!document.querySelector('[data-avancement]') && Boolean(document.querySelector('[data-etapes=repliees]'))"));
      await p.aller(adresse);
      await attendre("la ligne encore repliée", () => p.lire<boolean>("Boolean(document.querySelector('[data-etapes=repliees]'))"));
      await p.cliquer("Afficher les étapes, 1 sur 2");
      await p.cliquer("Murs : 1 étape sur 2, en cours : Percer", "[data-avancement=plan]");
      await attendre("la ligne retirée", () => p.lire<boolean>("!document.querySelector('[data-avancement]')"));
      const plans = () => p.lire<string>(`[...document.querySelectorAll('[data-plan]')].map((e) => e.dataset.plan + (e.querySelector('button[aria-expanded]').ariaExpanded === 'true' ? '+' : '-')).join(' ')`);
      const vois = (attendu: string) => attendre(`les plans « ${attendu} »`, async () => (await plans()) === attendu);
      await vois("Fondations- Murs+ Toit-");
      await p.cliquer("Passer « Toit » avant");
      await vois("Fondations- Toit+ Murs-");
      assert.match(readFileSync(fichier, "utf8"), /Fondations[^]*Toit[^]*Murs[^]*la taille des fenêtres/);
      await p.voir("1 t'attend");
      await p.cliquer("Tout plier");
      await vois("Fondations- Toit- Murs-");
      await p.cliquer(/^Murs/, "[data-plan] button[aria-expanded]");
      await vois("Fondations- Toit- Murs+");
      const supprimer = async () => {
        await p.cliquer("Gestes sur « Toit »");
        await p.cliquer("Supprimer ce plan…", "[role=menuitem]");
        await p.voir("Il part à la Corbeille.");
        assert.deepEqual(await p.debords(), []);
      };
      await supprimer();
      await p.cliquer("Annuler", "[role=alertdialog] button");
      await vois("Fondations- Toit- Murs+");
      await supprimer();
      await p.cliquer("Supprimer", "[role=alertdialog] button");
      await vois("Fondations- Murs+");
      assert.doesNotMatch(readFileSync(fichier, "utf8"), /Toit/);
      assert.deepEqual(await p.debords(), []);
    }));

test("ordinateur : un fichier cliqué dans l'arborescence s'ouvre au milieu, la saisie et l'arborescence restent", () =>
  jouer(hud, "fichier au milieu", ORDINATEUR, async (p) => {
    writeFileSync(join(projet, "note.txt"), "une note à lire\n");
    await p.aller(await session(hud, projet));
    await p.cliquer(/^Fichiers/, onglet);
    await p.cliquer(/^note\.txt/);
    await p.voir("une note à lire");
    const aside = `document.querySelector('aside[aria-label="Fichier ouvert"]')`;
    const place = () => p.lire<string>(`${aside}?.dataset.apercu ?? "fermé"`);
    assert.equal(await place(), "milieu");
    // Ce qui est sous le milieu de la saisie et de l'arborescence est bien elles, pas le fichier.
    assert.deepEqual(await p.lire<boolean[]>(`['[aria-label="Message à l\\'agent"]', '[role=tab][aria-selected=true][aria-label^="Fichiers"]'].map((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })`), [true, true]);
    await p.cliquer("Plein écran");
    await attendre("le plein écran", async () => (await place()) === "plein");
    await p.cliquer("Fermer", "aside[aria-label='Fichier ouvert'] button");
    await attendre("le fichier fermé", async () => (await place()) === "fermé");
    await p.cliquer(/^note\.txt/);
    await attendre("de nouveau au milieu, pas en plein écran", async () => (await place()) === "milieu");
  }));
