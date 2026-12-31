// Revenir sur HUD après l'avoir quitté : il se rebranche sans crier à la panne, et une vraie panne se dit.   npm run parcours
import assert from "node:assert/strict";
import { test } from "node:test";
import { attendre, demarrerHud, jouer, ORDINATEUR, type Page } from "./banc.ts";

/** Quitter la page ou y revenir, comme le navigateur le dit. */
const regarder = (p: Page, oui: boolean) =>
  p.lire(`(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => ${JSON.stringify(oui ? "visible" : "hidden")} }); document.dispatchEvent(new Event("visibilitychange")); return 1; })()`);
const ecrit = (p: Page) => p.lire<string>("document.body.innerText");
const PANNE = /ne répond plus|Service injoignable/;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Chaque fil ouvert par la page est gardé ; un fil gelé paraît ouvert et ne transmet plus rien, comme après une veille. */
const FILS = `(() => { const Vrai = window.WebSocket; window.__fils = []; window.WebSocket = class extends Vrai {
  constructor(...a) { super(...a); window.__fils.push(this); this.addEventListener("message", (e) => this.gele && e.stopImmediatePropagation()); }
  send(d) { if (!this.gele) super.send(d); } }; })()`;

test("le service coupé pendant l'absence : au retour, « Reconnexion… » d'abord, la panne seulement si elle dure", async () => {
  const hud = await demarrerHud();
  let arrete = false;
  try {
    await jouer(hud, "retour, service coupé", ORDINATEUR, async (p) => {
      await p.voir("Bonjour.");
      await regarder(p, false);
      await hud.fermer();
      arrete = true;
      await pause(4000);
      assert.doesNotMatch(await ecrit(p), PANNE, "rien n'est affiché pour personne");
      await regarder(p, true);
      const retour = Date.now();
      let reprise = false;
      while (Date.now() - retour < 8000) {
        const t = await ecrit(p);
        assert.doesNotMatch(t, PANNE, `panne dite ${Date.now() - retour} ms après le retour`);
        reprise ||= t.includes("Reconnexion…");
        await pause(150);
      }
      assert.equal(reprise, true, "l'attente se dit");
      await attendre("la vraie panne", async () => /Le service ne répond plus/.test(await ecrit(p)), 8000);
    });
  } finally {
    if (!arrete) await hud.fermer();
  }
});

test("un fil mort qui paraît ouvert est refait au retour, sans rien annoncer", async () => {
  const hud = await demarrerHud();
  try {
    await jouer(hud, "retour, fil mort", ORDINATEUR, async (p) => {
      await p.voir("Bonjour.");
      await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: FILS });
      await p.aller(hud.base + "/");
      await p.voir("Bonjour.");
      await attendre("le premier fil", () => p.lire<boolean>("window.__fils.some((f) => f.readyState === 1)"));
      const avant = await p.lire<number>("window.__fils.length");
      await regarder(p, false);
      await p.lire("window.__fils.forEach((f) => (f.gele = true)), 1");
      await regarder(p, true);
      await attendre("un fil neuf", async () => {
        assert.doesNotMatch(await ecrit(p), PANNE);
        return p.lire<boolean>(`window.__fils.length > ${avant} && window.__fils.at(-1).readyState === 1`);
      }, 12_000);
      assert.doesNotMatch(await ecrit(p), PANNE);
    });
  } finally {
    await hud.fermer();
  }
});
