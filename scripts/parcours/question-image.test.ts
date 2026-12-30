// Joindre une image à la réponse d'une question : coller, déposer, choisir ; l'option se coche sans partir ; un envoi
// refusé ne perd rien ; la vignette reste dans le fil.   npm run parcours
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { attendre, demarrerHud, jouer, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";
import { join } from "node:path";

let hud: Hud;
before(async () => void (hud = await demarrerHud()));
after(() => hud?.fermer());

const CARTE = `document.querySelector('[role=alertdialog]')`;
const LIGNE = (i: number) => `${CARTE}.querySelectorAll('[data-question] input[type=text]')[${i}]`;
/** Un fichier image fabriqué dans la page, puis collé ou déposé sur l'élément : de vrais événements. */
const donner = (p: Page, geste: "paste" | "drop", cible: string) =>
  p.lire(`(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
    const x = c.getContext('2d'); x.fillStyle = '#b4532a'; x.fillRect(0, 0, 300, 200);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'capture.png', { type: 'image/png' }));
    const el = ${cible};
    el.dispatchEvent(${geste === "paste" ? "new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })" : "new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })"});
    return 1;
  })()`);
/** Le nombre de vignettes de chaque question de la carte. */
const vignettes = (p: Page) => p.lire<number[]>(`[...(${CARTE}?.querySelectorAll('[data-question]') ?? [])].map((q) => q.querySelectorAll('li img').length)`);
const voirVignettes = (p: Page, attendu: number[]) => attendre(`les vignettes ${attendu}`, async () => String(await vignettes(p)) === String(attendu));

const poser = async (p: Page, demande: string) => {
  const adresse = await session(hud, join(hud.projets, "Projet-essai"));
  await p.aller(adresse);
  await p.ecrire(/^Message à l'agent/, demande);
  await p.cliquer(/^Envoyer$/);
  await attendre("la carte de la question", () => p.lire<boolean>(`Boolean(${CARTE})`));
  return adresse;
};

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const) {
  test(`${ou} : coller une image, cocher sans envoyer, envoyer ; la vignette reste dans le fil`, () =>
    jouer(hud, `question image ${ou}`, taille, async (p) => {
      const adresse = await poser(p, "question claude");
      const cote = await p.lire<number>(`${CARTE}.querySelector('[title="Joindre une image"]').getBoundingClientRect().width`);
      assert.equal(Math.round(cote), taille.tactile ? 44 : 36);
      await donner(p, "paste", LIGNE(0));
      await voirVignettes(p, [1]);
      assert.deepEqual(await p.lire(`(() => { const r = ${CARTE}.querySelector('li img').getBoundingClientRect(); return [r.width, r.height]; })()`), [72, 52]);
      // La croix l'enlève ; déposée sur la carte, elle revient.
      await p.cliquer("Retirer l'image");
      await voirVignettes(p, [0]);
      await donner(p, "drop", CARTE);
      await voirVignettes(p, [1]);
      await p.cliquer(/Vert/, "[role=radio]");
      await attendre("l'option cochée, la carte toujours là", () => p.lire<boolean>(`${CARTE}?.querySelector('[role=radio][aria-checked=true]')?.innerText.includes('Vert')`));
      await p.cliquer(/^Envoyer$/, `[role=alertdialog] button`);
      await p.voir("1 image(s) reçue(s)");
      const dansLeFil = () => attendre("la vignette dans le fil", () => p.lire<boolean>(`[...document.querySelectorAll('[data-fil] img')].some((i) => i.complete && i.naturalWidth === 300)`));
      await dansLeFil();
      // Une seule trace : la ligne et sa vignette. Ce que l'agent a lu se déplie, sans bulle ni « Interrompu ».
      // L'agent d'essai redit ce qu'il a lu : on ne cherche la phrase qu'avant sa réponse.
      const fil = () => p.lire<string>("document.querySelector('[data-fil]').innerText");
      const avantReponse = async () => (await fil()).split("1 image(s) reçue(s)")[0]!;
      assert.doesNotMatch(await fil(), /Interrompu/);
      assert.doesNotMatch(await avantReponse(), /Ma réponse à la question/);
      await p.cliquer(/Vert/, "[data-fil] button[aria-expanded]");
      await attendre("le message lu par l'agent", async () => /Ma réponse à la question/.test(await avantReponse()));
      await p.aller(adresse);
      await p.voir("1 image(s) reçue(s)");
      await dansLeFil();
    }));
}

test("plusieurs questions : l'image reste à la sienne ; coller hors d'un champ la joint à la première", () =>
  jouer(hud, "question image plusieurs", ORDINATEUR, async (p) => {
    await poser(p, "question plusieurs claude");
    await donner(p, "paste", LIGNE(1));
    await voirVignettes(p, [0, 1]);
    await donner(p, "paste", "document.body");
    await voirVignettes(p, [1, 1]);
    // Dans le champ du bas, le collage reste le sien.
    await donner(p, "paste", `document.querySelector('[aria-label="Message à l\\'agent"]')`);
    await attendre("la pièce jointe du message", () => p.lire<boolean>(`Boolean(document.querySelector('[aria-label="Pièces jointes"] img'))`));
    await voirVignettes(p, [1, 1]);
  }));

test("clavier : Entrée sur le trombone ne répond pas ; la lettre coche, Entrée envoie", () =>
  jouer(hud, "question image clavier", ORDINATEUR, async (p) => {
    await poser(p, "question claude");
    await donner(p, "paste", "document.body");
    await voirVignettes(p, [1]);
    await p.lire(`${CARTE}.querySelector('[title="Joindre une image"]').focus()`);
    await p.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "b", code: "KeyB", text: "b" });
    await attendre("la seconde option cochée", () => p.lire<boolean>(`${CARTE}?.querySelectorAll('[role=radio]')[1].getAttribute('aria-checked') === 'true'`));
    await p.lire(`(() => { window.__choix = 0; ${CARTE}.querySelector('input[type=file]').click = () => window.__choix++; })()`);
    await p.touche("Enter");
    await attendre("le choix d'un fichier", () => p.lire<boolean>("window.__choix === 1"));
    assert.ok(await p.lire<boolean>(`Boolean(${CARTE})`), "la question n'est pas partie");
    await p.lire("document.activeElement.blur()");
    await p.touche("Enter");
    await p.voir("1 image(s) reçue(s)");
  }));

test("un envoi refusé ne perd ni l'option, ni le texte, ni l'image, et dit pourquoi", () =>
  jouer(hud, "question image refus", ORDINATEUR, async (p) => {
    // Le contenu de l'image s'abîme en route : le service la refuse.
    await p.cdp("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => { const S = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { const m = JSON.parse(d); if (m.type === 'answer' && !window.__passe) m.answers[0].images[0].data = 'cGFzIHVuZSBpbWFnZQ=='; return S.call(this, JSON.stringify(m)); }; })()`,
    });
    await poser(p, "question claude");
    await donner(p, "paste", LIGNE(0));
    await voirVignettes(p, [1]);
    await p.cliquer(/Vert/, "[role=radio]");
    await p.ecrire(/^Autre réponse à/, "voici l'écran");
    await p.cliquer(/^Envoyer$/, `[role=alertdialog] button`);
    await attendre("le motif sur la carte", () => p.lire<boolean>(`${CARTE}?.querySelector('[role=alert]')?.innerText.includes('pas une image reconnue')`));
    await voirVignettes(p, [1]);
    assert.equal(await p.lire(`${LIGNE(0)}.value`), "voici l'écran");
    assert.ok(await p.lire<boolean>(`${CARTE}.querySelector('[role=radio][aria-checked=true]').innerText.includes('Vert')`));
    await p.lire("window.__passe = true");
    await p.cliquer(/^Envoyer$/, `[role=alertdialog] button`);
    await p.voir("1 image(s) reçue(s)");
  }));

test("Backlog : la même ligne, avec son image", () =>
  jouer(hud, "question image backlog", ORDINATEUR, async (p) => {
    await poser(p, "question claude");
    await p.cliquer(/^Backlog/);
    await p.cliquer(/couleur/i, "aside button[aria-expanded]");
    const ligne = `document.querySelector('aside [data-question] input[type=text]')`;
    await attendre("la ligne du Backlog", () => p.lire<boolean>(`Boolean(${ligne})`));
    await donner(p, "paste", ligne);
    await attendre("sa vignette, sur la carte aussi", () => p.lire<boolean>(`Boolean(document.querySelector('aside [data-question] li img')) && Boolean(${CARTE}.querySelector('li img'))`));
    await p.cliquer(/^Envoyer$/, "aside button");
    await p.voir("1 image(s) reçue(s)");
  }));
