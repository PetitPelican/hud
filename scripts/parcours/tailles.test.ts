// Aux tailles où la place manque : fenêtre basse, conversation serrée par un aperçu. Rien de ce qui attend l'humain ne se
// coupe, et le nom de l'agent se lit.   npm run parcours
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { relayToken } from "../../apps/daemon/src/relay.ts";
import { attendre, demarrerHud, JETON, jouer, mettreACote, session, type Hud, type Page, type Taille } from "./banc.ts";

let hud: Hud;
before(async () => void (hud = await demarrerHud()));
after(() => hud?.fermer());

const entetes = { authorization: "Bearer " + JETON, "content-type": "application/json" };
const taille = (largeur: number, hauteur: number, tactile = false): Taille => ({ largeur, hauteur, tactile });
const nomDe = (t: Taille) => `${t.largeur} × ${t.hauteur}${t.tactile ? " au doigt" : ""}`;
const LONGUE = "lance " + Array.from({ length: 30 }, (_, i) => `node etape-${i + 1}.mjs --verifie --dossier essais/numero-${i + 1}`).join("\n");

const envoyer = async (p: Page, texte: string) => {
  await p.ecrire("Message à l'agent", texte);
  await p.cliquer("Envoyer");
};
/** Ces boutons sont en entier dans la fenêtre, sans avoir à défiler. */
const entiers = (p: Page, debut: string) =>
  p.lire<number>(`[...document.querySelectorAll('button')].filter((b) => (${debut}).test(b.innerText.trim()) && b.checkVisibility()).filter((b) => { const r = b.getBoundingClientRect(); const d = document.elementFromPoint(r.x + r.width / 2, r.bottom - 3); return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && d && b.contains(d); }).length`);

for (const t of [taille(844, 390, true), taille(380, 520), taille(1024, 600)]) {
  test(`${nomDe(t)} : une longue commande défile, ses boutons restent sous les yeux`, () =>
    jouer(hud, `accord ${nomDe(t)}`, t, async (p) => {
      await p.aller(await session(hud, join(hud.projets, "Projet-essai")));
      await envoyer(p, LONGUE);
      await attendre("la demande", () => p.lire<boolean>(`[...document.querySelectorAll('button')].some((b) => /^Autoriser/.test(b.innerText.trim()))`));
      await attendre("Refuser et Autoriser en entier", async () => (await entiers(p, "/^(Refuser|Autoriser)\\b/")) >= 2, 5000);
      const lu = await p.lire<number>(`(() => { const z = [...document.querySelectorAll('[data-defile] pre, [data-defile]')].filter((e) => e.checkVisibility()); return Math.max(...z.map((e) => e.clientHeight)); })()`);
      assert.ok(lu >= 40, `la commande garde de quoi se lire : ${lu} px`);
      await p.cliquer(/^Refuser/);
      await p.voir("refusé");
    }));

  test(`${nomDe(t)} : une question garde ses boutons sous les yeux`, () =>
    jouer(hud, `question ${nomDe(t)}`, t, async (p) => {
      await p.aller(await session(hud, join(hud.projets, "Projet-essai")));
      await envoyer(p, "question claude");
      await attendre("la question", () => p.lire<boolean>(`Boolean(document.querySelector('[data-defile]'))`));
      await attendre("« Écarter » en entier", async () => (await entiers(p, "/^Écarter$/")) >= 1, 5000);
      // Assez de réponses en vue pour comprendre qu'il y en a d'autres, dans une fenêtre très basse aussi.
      const reponses = await p.lire<number>(`(() => { const z = document.querySelector('[data-defile]').getBoundingClientRect(); return [...document.querySelectorAll('[data-defile] button')].filter((b) => /^[A-Z]?\\s*(Bleu|Vert)/.test(b.innerText.trim())).filter((b) => b.getBoundingClientRect().bottom <= z.bottom + 1).length; })()`);
      assert.equal(reponses, 2, "« Bleu » et « Vert » en entier");
      // La suivante se devine : une bonne part en dépasse.
      const suite = await p.lire<number>(`(() => { const z = document.querySelector('[data-defile]').getBoundingClientRect(); const r = [...document.querySelectorAll('[data-defile] button')].find((b) => /Rouge/.test(b.innerText)).getBoundingClientRect(); return (z.bottom - r.top) / r.height; })()`);
      assert.ok(suite >= 0.4, `la troisième réponse se voit à ${Math.round(suite * 100)} %`);
      // La dernière réponse s'atteint en faisant défiler la zone.
      await p.cliquer(/^C?\s*Rouge/);
      await attendre("la question répondue", () => p.lire<boolean>(`![...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Écarter' && b.checkVisibility())`));
    }));
}

for (const t of [taille(1024, 768, true), taille(1180, 820, true), taille(1280, 720), taille(1440, 900)]) {
  test(`${nomDe(t)}, aperçu ouvert : le nom se lit, rien ne sort de l'en-tête, deux rangs au plus sous la saisie`, () =>
    jouer(hud, `en-tête ${nomDe(t)}`, t, async (p) => {
      const cwd = join(hud.projets, "Projet-essai");
      const url = await session(hud, cwd);
      const id = new URL(url).searchParams.get("session")!;
      assert.equal((await fetch(`${hud.base}/api/sessions/${id}`, { method: "PATCH", headers: entetes, body: JSON.stringify({ title: "Coordinateur de la recette" }) })).status, 200);
      await p.aller(url);
      await envoyer(p, "bonjour");
      await p.voir("reçu : bonjour");
      writeFileSync(join(cwd, "bilan.html"), "<h1>Bilan</h1>");
      const r = await fetch(hud.base + "/api/relay/show", { method: "POST", headers: { ...entetes, authorization: "Bearer " + relayToken(JETON, id), "x-cockpit-session": id }, body: JSON.stringify({ path: "bilan.html", title: "Bilan" }) });
      assert.equal(r.status, 200, await r.text());
      await attendre("l'aperçu ouvert", () => p.lire<boolean>(`Boolean(document.querySelector('aside[aria-label="Fichier ouvert"]')?.checkVisibility())`));
      const lire = () =>
        p.lire<{ nom: number; deborde: number; panneaux: boolean; details: boolean; rangs: number; compte: string }>(`(() => {
          const h = [...document.querySelectorAll('header')].find((e) => e.querySelector('h1') && e.checkVisibility());
          const vu = (n) => Boolean(h.querySelector('[aria-label="' + n + '"]')?.checkVisibility());
          const boutons = [...document.querySelectorAll('[data-reglages] button, [data-reglages] ~ * button')].filter((b) => b.checkVisibility() && b.getBoundingClientRect().height);
          const milieux = boutons.map((b) => { const r = b.getBoundingClientRect(); return r.top + r.height / 2; }).sort((a, b) => a - b);
          const c = h.querySelector('[data-compte-agent]');
          return { compte: c.clientWidth <= 1 ? 'rond' : c.scrollWidth > c.clientWidth ? 'coupé' : 'entier', nom: h.querySelector('h1').clientWidth, deborde: h.scrollWidth - h.clientWidth, panneaux: vu('Fichiers modifiés'), details: vu('Afficher ou masquer les détails de la session'), rangs: milieux.filter((m, i) => !i || m - milieux[i - 1] > 12).length };
        })()`);
      if (t.largeur >= 1024) {
        // Au milieu, la barre de droite reste : les trois panneaux y sont, ou dans l'en-tête.
        assert.ok((await lire()).deborde <= 0, "l'en-tête déborde, aperçu au milieu");
        const aPortee = `[["Fichiers", "Explorateur de fichiers"], ["Fichiers modifiés"], ["Terminal", "Afficher ou masquer le terminal"]].every((noms) => [...document.querySelectorAll('[role=tab], header button')].some((e) => noms.includes(e.getAttribute('aria-label')) && e.checkVisibility()))`;
        await attendre("les trois panneaux à portée, aperçu au milieu", () => p.lire<boolean>(aPortee));
        await mettreACote(p);
      }
      await attendre("un nom lisible", async () => (await lire()).nom >= 80, 5000);
      const vu = await lire();
      assert.ok(vu.deborde <= 0, `l'en-tête déborde de ${vu.deborde} px`);
      assert.notEqual(vu.compte, "coupé", "le compte se lit en entier, ou laisse son rond seul");
      assert.ok(vu.details, "le bouton des détails reste");
      assert.ok(vu.rangs >= 1 && vu.rangs <= 2, `${vu.rangs} rangs sous la saisie`);
      // Des noms longs, comme ceux d'un vrai service : ils se coupent plutôt que d'ouvrir un troisième rang.
      await p.lire(`(() => { for (const [debut, mot] of [['Modèle', 'Opus 5.6 en contexte long'], ['Permission mode', 'Bypass permissions']]) document.querySelector('[data-reglages] button[aria-label^="' + debut + '"] span').firstChild.data = mot; return 1; })()`);
      await attendre("deux rangs au plus avec des noms longs", async () => (await lire()).rangs <= 2, 3000);
      // Les trois panneaux sont toujours à portée : dans l'en-tête, ou dans le menu « … ».
      if (vu.panneaux) return;
      await p.cliquer("Actions sur la session");
      for (const n of ["Fichiers", "Fichiers modifiés", "Terminal"]) await attendre(`« ${n} » au menu`, () => p.lire<boolean>(`[...document.querySelectorAll('[role=menuitem]')].some((e) => e.innerText.trim() === ${JSON.stringify(n)} && e.checkVisibility())`));
      await p.cliquer("Fichiers modifiés", "[role=menuitem]");
      await attendre("le menu fermé", () => p.lire<boolean>(`!document.querySelector('[role=menuitem]')`));
    }));
}
