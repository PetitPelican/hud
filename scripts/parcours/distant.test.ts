// Piloter un autre poste : deux vrais services, l'un relié à l'autre comme deux ordinateurs.   npm run parcours
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { relayToken } from "../../apps/daemon/src/relay.ts";
import { attendre, demarrerHud, JETON, jouer, mettreACote, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";

let ici: Hud;
let labas: Hud;
before(async () => void ([ici, labas] = await Promise.all([demarrerHud(), demarrerHud()])));
after(() => Promise.all([ici?.fermer(), labas?.fermer()]));

const entetes = { authorization: "Bearer " + JETON, "content-type": "application/json" };
const doubleClic = (p: Page, nom: string) =>
  attendre(`« ${nom} » à double-cliquer`, () =>
    p.lire<boolean>(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.offsetParent && x.innerText.includes(${JSON.stringify(nom)})); b?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); return Boolean(b); })()`),
  );
/** Remplace le nom proposé : le champ a déjà la main, comme pour un humain qui tape par-dessus. */
const remplacer = async (p: Page, champ: string, texte: string) => {
  await attendre(`le champ « ${champ} »`, () => p.lire<boolean>(`(() => { const e = document.activeElement; if (e?.getAttribute("aria-label") !== ${JSON.stringify(champ)}) return false; e.select(); return true; })()`));
  await p.cdp("Input.insertText", { text: texte });
  await p.touche("Enter");
};
const LIGNE = "[data-ligne-postes] > button";
/** Change de poste comme un humain : la ligne, puis son menu. */
const versPoste = async (p: Page, nom: string) => {
  await p.cliquer(/^Poste affiché/, LIGNE);
  await p.cliquer(new RegExp("^" + nom + "( |$)"), "[role=menuitemradio]");
};
const posteAffiche = (p: Page) => p.lire<string>(`document.querySelector("${LIGNE}")?.innerText.trim() ?? ""`);
const titre = async (hud: Hud, id: string) => ((await (await fetch(`${hud.base}/api/sessions`, { headers: entetes })).json()) as { id: string; title: string }[]).find((s) => s.id === id)?.title;

test("renommer un poste et une de ses sessions, puis ouvrir la session qui a prévenu, de l'un à l'autre", async () => {
  const idIci = (await session(ici, join(ici.projets, "Projet-essai"))).split("session=").at(-1)!;
  const idLabas = (await session(labas, join(labas.projets, "Projet-essai"))).split("session=").at(-1)!;
  const nommer = (hud: Hud, id: string, title: string) => fetch(`${hud.base}/api/sessions/${id}`, { method: "PATCH", headers: entetes, body: JSON.stringify({ title }) });
  await Promise.all([nommer(ici, idIci, "Agent d'ici"), nommer(labas, idLabas, "Agent de là-bas")]);
  const { host } = (await (await fetch(`${ici.base}/api/hosts`, { method: "POST", headers: entetes, body: JSON.stringify({ name: "Test", url: labas.base, token: JETON }) })).json()) as { host: { id: string } };

  await jouer(ici, "poste distant", ORDINATEUR, async (p) => {
    // Un poste qu'on n'affiche pas dit quand même s'il répond.
    await p.cliquer(/^Poste affiché : Local$/, LIGNE);
    await p.voir("Test");
    await p.voir("Relié");
    await p.touche("Escape");
    assert.equal(await p.lire<string>("document.activeElement?.getAttribute('aria-label')"), "Poste affiché : Local", "fermé au clavier, la main revient sur la ligne");
    await p.cliquer(/^Poste affiché/, LIGNE);
    await p.cliquer("Gérer les postes");
    await p.cliquer("Modifier");
    await p.ecrire("Nouveau nom de Test", "Bureau");
    await p.cliquer("Enregistrer");
    await p.voir("Ce poste s'appelle maintenant Bureau.");
    await attendre("le nom gardé", async () => ((await (await fetch(`${ici.base}/api/hosts`, { headers: entetes })).json()) as { hosts: { name: string }[] }).hosts[0]?.name === "Bureau");

    await p.cliquer("Fermer");
    await versPoste(p, "Bureau");
    await p.voir("Agent de là-bas");
    assert.equal(await posteAffiche(p), "Bureau");
    await doubleClic(p, "Agent de là-bas");
    await remplacer(p, "Nouveau nom de la session", "Renommé à distance");
    await attendre("le nom sur l'autre poste", async () => (await titre(labas, idLabas)) === "Renommé à distance");

    // Ce que l'application de bureau envoie quand une notification est touchée.
    const toucher = (sessionId: string, poste: string | null) => p.lire(`window.postMessage(${JSON.stringify({ type: "open-session", sessionId, host: poste })}, location.origin), 1`);
    const affiche = () => p.lire<string>("document.documentElement.dataset.poste");
    const ouverte = (nom: string) => attendre(`« ${nom} » ouverte`, () => p.lire<boolean>(`[...document.querySelectorAll('[aria-current="true"]')].some((e) => e.innerText.includes(${JSON.stringify(nom)}))`));
    assert.equal(await affiche(), host.id);
    await toucher(idIci, null);
    await ouverte("Agent d'ici");
    assert.equal(await affiche(), "");
    await toucher(idLabas, host.id);
    await ouverte("Renommé à distance");
    assert.equal(await affiche(), host.id);

    // Il travaille. Revenir sur son poste le montre « À suivre » en même temps que la liste, pas trois secondes après.
    await p.ecrire("Message à l'agent", "figé");
    await p.touche("Enter");
    await p.voir("Au travail");
    await versPoste(p, "Local");
    await p.voir("Agent d'ici");
    await versPoste(p, "Bureau");
    const vu = await attendre("la liste de l'autre poste", () => p.lire<string>(`(() => { const t = [...document.querySelectorAll("[data-sid]")].map((e) => e.innerText).join(" | "); return t.includes("Renommé à distance") ? t : ""; })()`));
    assert.match(vu, /Au travail/);

    // Chaque dessin après le clic montre déjà l'écran entier du poste : sa liste, « À suivre », la conversation ouverte.
    const passer = async (bouton: string, poste: string, agent: string) => {
      await p.lire(`(() => { const d = (window.__dessins = []); const voir = () => { if (document.documentElement.dataset.poste === ${JSON.stringify(poste)}) d.push([...document.querySelectorAll("nav[aria-label=Sessions] [data-sid]")].map((e) => e.innerText.replace(/\\s+/g, " ") + (e.querySelector('[aria-current="true"]') || e.matches('[aria-current="true"]') ? " [ouverte]" : "")).join(" | ")); if (d.length < 40) requestAnimationFrame(voir); }; requestAnimationFrame(voir); return 1; })()`);
      await versPoste(p, bouton);
      const dessins = await attendre("quarante dessins", async () => ((d) => (d.length >= 40 ? d : null))(await p.lire<string[]>("window.__dessins")));
      const vides = dessins.filter((d) => !d.includes(agent) || !d.includes("[ouverte]"));
      assert.deepEqual([...new Set(vides)], [], `${vides.length} dessins incomplets sur ${dessins.length} en passant sur « ${bouton} »`);
      return dessins;
    };
    await p.cliquer(/Renommé à distance/);
    await passer("Local", "", "Agent d'ici");
    assert.ok((await passer("Bureau", host.id, "Renommé à distance")).every((d) => d.includes("Au travail")));
    await passer("Local", "", "Agent d'ici");
  });
});

test("ce qu'un agent d'un autre poste montre s'ouvre ici : image, page web, PDF, fenêtre à part et téléchargement", async () => {
  const projet = join(labas.projets, "Projet-essai");
  const id = (await session(labas, projet)).split("session=").at(-1)!;
  await fetch(`${labas.base}/api/sessions/${id}`, { method: "PATCH", headers: entetes, body: JSON.stringify({ title: "Dessinateur" }) });
  const montrer = async (nom: string, titre: string, contenu: string | Buffer) => {
    writeFileSync(join(projet, nom), contenu);
    const r = await fetch(labas.base + "/api/relay/show", { method: "POST", headers: { authorization: "Bearer " + relayToken(JETON, id), "x-cockpit-session": id, "content-type": "application/json" }, body: JSON.stringify({ path: nom, title: titre }) });
    assert.equal(r.status, 200, await r.text());
  };
  const { host } = (await (await fetch(`${ici.base}/api/hosts`, { method: "POST", headers: entetes, body: JSON.stringify({ name: "Atelier", url: labas.base, token: JETON }) })).json()) as { host: { id: string } };
  await jouer(ici, "fichiers d'un autre poste", ORDINATEUR, async (p) => {
    const apercu = `aside[aria-label="Fichier ouvert"]`;
    if (await p.lire<boolean>(`document.documentElement.dataset.poste !== ${JSON.stringify(host.id)}`)) await p.lire(`window.postMessage(${JSON.stringify({ type: "open-session", sessionId: id, host: host.id })}, location.origin), 1`);
    await attendre("la conversation de là-bas", () => p.lire<boolean>(`[...document.querySelectorAll('[aria-current="true"]')].some((e) => e.innerText.includes("Dessinateur"))`));
    await p.ecrire("Message à l'agent", "bonjour");
    await p.touche("Enter");
    await p.voir("reçu : bonjour");

    // Un point de couleur : une image arrivée a sa taille, une image cassée n'en a pas.
    await montrer("planche.png", "Planche", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
    await attendre("l'image ouverte en grand", () => p.lire<boolean>(`(() => { const i = document.querySelector('${apercu} img[alt="planche.png"]'); return Boolean(i?.complete && i.naturalWidth === 1); })()`));
    await attendre("sa miniature dans le fil", () => p.lire<boolean>(`[...document.querySelectorAll('[data-fil] img')].some((i) => i.src.includes('planche.png') && i.naturalWidth === 1)`));

    await mettreACote(p);
    await montrer("page.html", "Page", "<h1>Page de là-bas</h1>");
    await p.cliquer("Ouvrir Page", "[data-fil] button");
    const adresse = await attendre("la page ouverte", () => p.lire<string>(`document.querySelector('${apercu} iframe[title="page.html"]')?.getAttribute('src') ?? ""`));
    // Le cadre de l'aperçu, le bouton « ouvrir à part » et le téléchargement lisent tous cette adresse.
    assert.match(await p.lire<string>(`fetch(${JSON.stringify(adresse)}).then((r) => r.text())`), /Page de là-bas/);
    assert.equal(await p.lire<number>(`fetch(${JSON.stringify("/fenetre" + adresse)}).then((r) => r.status)`), 200);

    await montrer("plan.pdf", "Plan", "%PDF-1.4\n%%EOF\n");
    await p.cliquer("Ouvrir Plan", "[data-fil] button");
    await p.voir("Un PDF ne s'affiche pas ici.");
    assert.equal(await p.lire<string>(`fetch(${JSON.stringify(adresse.replace("page.html", "plan.pdf"))}).then((r) => r.headers.get("content-type"))`), "application/pdf");
  });
});

/** Un message envoyé par un autre écran de ce poste : rien n'est touché sur celui qu'on regarde. */
async function envoyerAilleurs(hud: Hud, sessionId: string, texte: string): Promise<void> {
  const fil = new WebSocket(hud.base.replace(/^http/, "ws") + "/ws", { headers: { authorization: "Bearer " + JETON } } as unknown as string[]);
  await new Promise<void>((ok, non) => (fil.addEventListener("open", () => ok()), fil.addEventListener("error", () => non(new Error("le fil ne s'ouvre pas")))));
  const accuse = new Promise<void>((ok) => fil.addEventListener("message", (m) => (JSON.parse(String(m.data)) as { type: string }).type === "ack" && ok()));
  fil.send(JSON.stringify({ type: "prompt", sessionId, text: texte, clientId: "parcours-ailleurs" }));
  await accuse;
  fil.close();
}

test("« Tous » : un bloc par poste, qui suit seul ; un clic ouvre sur son poste ; un poste arrêté le dit sans toucher l'autre", async () => {
  const [maison, portable] = await Promise.all([demarrerHud(), demarrerHud()]);
  let arrete = false;
  try {
    const idIci = (await session(maison, join(maison.projets, "Projet-essai"))).split("session=").at(-1)!;
    const idLabas = (await session(portable, join(portable.projets, "Projet-essai"))).split("session=").at(-1)!;
    const nommer = (hud: Hud, id: string, title: string) => fetch(`${hud.base}/api/sessions/${id}`, { method: "PATCH", headers: entetes, body: JSON.stringify({ title, pinned: true }) });
    await Promise.all([nommer(maison, idIci, "Agent maison"), nommer(portable, idLabas, "Agent portable")]);
    const travailleur = (await session(portable, join(portable.projets, "Equipe", "agents", "OPS"))).split("session=").at(-1)!;
    await fetch(`${portable.base}/api/sessions/${travailleur}`, { method: "PATCH", headers: entetes, body: JSON.stringify({ title: "Travailleur" }) });
    const { host } = (await (await fetch(`${maison.base}/api/hosts`, { method: "POST", headers: entetes, body: JSON.stringify({ name: "Portable", url: portable.base, token: JETON }) })).json()) as { host: { id: string } };

    await jouer(maison, "tous les postes", ORDINATEUR, async (p) => {
      const bloc = (cle: string) => p.lire<string>(`document.querySelector('[data-poste="${cle}"]')?.innerText ?? ""`);
      const tousChoisi = () => posteAffiche(p).then((n) => n === "Tous les postes");
      await versPoste(p, "Tous les postes");
      await attendre("les deux blocs", async () => (await bloc("local")).includes("Agent maison") && (await bloc(host.id)).includes("Agent portable"));
      assert.equal((await bloc("local")).includes("Agent portable"), false);
      assert.equal(await tousChoisi(), true);

      // Il se met au travail là-bas : il monte dans son bloc sans qu'on touche à rien.
      await envoyerAilleurs(portable, travailleur, "figé");
      await attendre("« Au travail » dans le bloc du portable", async () => (await bloc(host.id)).includes("Au travail"));
      assert.equal((await bloc("local")).includes("Au travail"), false);

      // Pendant le changement de poste, aucune ligne ne doit partir de la barre, pas même le temps d'un dessin.
      await p.lire(`(() => { const compte = () => document.querySelectorAll('nav[aria-label=Sessions] [data-sid]').length; window.__lignes = { avant: compte(), moins: compte() }; new MutationObserver(() => (window.__lignes.moins = Math.min(window.__lignes.moins, compte()))).observe(document.querySelector('nav[aria-label=Sessions]'), { childList: true, subtree: true }); return 1; })()`);
      await p.cliquer(/^Travailleur/);
      await attendre("la conversation ouverte sur le portable", () => p.lire<boolean>(`document.documentElement.dataset.poste === ${JSON.stringify(host.id)} && [...document.querySelectorAll('[aria-current="true"]')].some((e) => e.innerText.includes("Travailleur"))`));
      await attendre("la marque du poste à côté du nom", () => p.lire<boolean>(`Boolean(document.querySelector('main header [title="Sur Portable"]'))`));
      assert.equal(await tousChoisi(), true);
      const lignes = await p.lire<{ avant: number; moins: number }>("window.__lignes");
      assert.equal(lignes.moins, lignes.avant, "la barre s'est vidée pendant le changement de poste");

      // Et retour : un agent d'ici, la bascule toujours sur « Tous ».
      await p.cliquer(/^Agent maison/);
      await attendre("la conversation d'ici", () => p.lire<boolean>(`document.documentElement.dataset.poste === ""`));
      assert.equal(await tousChoisi(), true);

      // Créer se fait sur ce poste par défaut ; la fenêtre en propose un autre.
      const affiche = (cle: string) => attendre(`le poste « ${cle} » affiché`, () => p.lire<boolean>(`document.documentElement.dataset.poste === ${JSON.stringify(cle)}`));
      await p.cliquer(/^Travailleur/);
      await affiche(host.id);
      await p.cliquer("Créer agent / équipe");
      await affiche("");
      await p.cliquer("Poste", "[aria-label=Poste]");
      await p.cliquer("Portable", "[role=option]");
      await affiche(host.id);
      await p.voir("Créer un agent ou une équipe");
      await p.cliquer("Fermer");
      await p.cliquer(/^Agent maison/);
      await affiche("");
      assert.equal(await tousChoisi(), true);

      // Un geste sur la ligne d'un poste qui n'est pas affiché le vise, lui : ni celui d'ici, ni un changement de poste.
      const epingle = async (hud: Hud, id: string) => ((await (await fetch(`${hud.base}/api/sessions`, { headers: entetes })).json()) as { id: string; pinned: boolean }[]).find((s) => s.id === id)?.pinned;
      await p.lire(`document.querySelector('[data-poste="${host.id}"] [aria-label^="Actions sur Agent portable"]').click()`);
      await p.cliquer("Désépingler");
      await attendre("désépinglé là-bas", async () => (await epingle(portable, idLabas)) === false);
      assert.equal(await epingle(maison, idIci), true);
      await affiche("");

      await portable.fermer();
      arrete = true;
      await attendre("la carte du poste muet", async () => (await bloc(host.id)).includes("Portable ne répond plus"), 60_000);
      const muet = await bloc(host.id);
      assert.match(muet, /Depuis/);
      assert.match(muet, /Réessayer/);
      assert.match(muet, /Vu il y a/);
      assert.equal(muet.includes("Au travail"), false);
      assert.match(muet, /Agent portable/);
      const ici = await bloc("local");
      assert.match(ici, /Agent maison/);
      assert.equal(ici.includes("ne répond plus"), false);

      // Revenu sur un seul poste, l'autre se dit muet à côté de la ligne ; un clic l'affiche.
      await versPoste(p, "Local");
      await p.voir("Portable muet");
      await p.cliquer("Portable muet");
      await affiche(host.id);
    });
  } finally {
    await Promise.all([maison.fermer(), arrete ? undefined : portable.fermer()]);
  }
});

test("au téléphone : la ligne des postes sous le titre, « Tous les postes » compris, et pas dans l'Atelier", async () => {
  await session(ici, join(ici.projets, "Projet-essai"));
  await jouer(ici, "postes téléphone", TELEPHONE, async (p) => {
    await p.aller(ici.base + "/");
    const gauche = (s: string) => p.lire<number>(`document.querySelector(${JSON.stringify(s)}).getBoundingClientRect().left`);
    await p.cliquer(/^Poste affiché/, LIGNE);
    await p.cliquer("Tous les postes", "[role=menuitemradio]");
    await attendre("les blocs", () => p.lire<boolean>(`document.querySelectorAll("[data-poste]").length > 1`));
    // L'icône tombe sous la première lettre du titre.
    assert.ok(Math.abs((await gauche(`${LIGNE} svg`)) - (await p.lire<number>(`(() => { const h = document.querySelector("nav[aria-label=Sessions] h1"); return h.getBoundingClientRect().left + parseFloat(getComputedStyle(h).paddingLeft); })()`))) <= 1);
    assert.deepEqual(await p.debords(), []);
    await p.cliquer("Atelier");
    await p.cliquer(/^Poste affiché : Local$/, LIGNE);
    await p.voir("Ajouter un poste");
    assert.equal((await p.texte()).includes("Tous les postes"), false);
    await p.cliquer("Ajouter un poste");
    await attendre("la main dans le formulaire", () => p.lire<boolean>(`document.activeElement?.getAttribute("aria-label") === "Nom du poste distant"`));
  });
});

test("un double-clic sur le nom d'un poste le change, ici comme à distance ; Échap n'y touche pas", async () => {
  await jouer(ici, "renommer un poste", ORDINATEUR, async (p) => {
    await versPoste(p, "Tous les postes");
    const lire = async () => (await (await fetch(`${ici.base}/api/hosts`, { headers: entetes })).json()) as { ici: string | null; hosts: { id: string; name: string }[] };
    const { hosts } = await lire();
    const { id, name } = hosts[0]!;
    const nom = (cle: string) => p.lire<string | null>(`document.querySelector('[data-poste="${cle}"] h2 span[title]')?.innerText ?? null`);
    const renommer = async (cle: string, texte: string, fin: "Enter" | "Escape") => {
      const { x, y } = await attendre("le nom du poste", () => p.lire<{ x: number; y: number } | null>(`(() => { const e = document.querySelector('[data-poste="${cle}"] h2 span[title]'); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.x + 8, y: r.y + r.height / 2 }; })()`));
      for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount });
      await attendre("le champ, son texte choisi", () => p.lire<boolean>(`document.activeElement?.getAttribute("aria-label") === "Nouveau nom du poste"`));
      await p.cdp("Input.insertText", { text: texte });
      await p.touche(fin);
    };
    await renommer("local", "PC bureau", "Enter");
    await attendre("le nom d'ici", async () => (await nom("local")) === "PC bureau");
    await renommer(id, "Mac du salon", "Enter");
    await attendre("le nom du poste distant", async () => (await nom(id)) === "Mac du salon");
    await renommer(id, "Rien", "Escape");
    await attendre("le champ refermé", async () => (await nom(id)) === "Mac du salon");
    const garde = await lire();
    assert.deepEqual([garde.ici, garde.hosts[0]!.name], ["PC bureau", "Mac du salon"]);
    await renommer(id, name, "Enter");
    await attendre("le nom rendu", async () => (await lire()).hosts[0]!.name === name);
    await renommer("local", "Local", "Enter");
    await attendre("le nom d'ici rendu", async () => (await lire()).ici === "Local");
  });
});

test("masquer une section : sous « Tous les postes » seulement, sur ce poste seulement, et retrouvée tout en bas", async () => {
  const id = (await session(ici, join(ici.projets, "Equipe", "agents", "QA"))).split("session=").at(-1)!;
  await session(labas, join(labas.projets, "Equipe", "agents", "QA"));
  await jouer(ici, "sections masquées", ORDINATEUR, async (p) => {
    const bloc = (cle: string) => p.lire<string>(`document.querySelector('[data-poste="${cle}"]')?.innerText ?? ""`);
    const distante = async () => p.lire<string>(`document.querySelector('[data-poste]:not([data-poste="local"])')?.innerText ?? ""`);
    const survoler = async (s: string) => {
      const { x, y } = await attendre(s, () => p.lire<{ x: number; y: number }>(`(() => { const e = document.querySelector(${JSON.stringify(s)}); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; })()`));
      await p.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    };
    await versPoste(p, "Tous les postes");
    await attendre("les deux blocs", async () => /Equipe/.test(await bloc("local")) && /Equipe/.test(await distante()));
    await survoler('[data-poste="local"] div:has(> [aria-label="Masquer Equipe"])');
    await p.cliquer("Masquer Equipe", '[data-poste="local"] button');
    await attendre("la section partie d'ici", async () => !/Equipe/.test(await bloc("local")));
    assert.match(await distante(), /Equipe/, "l'autre poste garde la sienne");

    // Gardé au rechargement. Un agent d'une section masquée qui attend l'humain se voit quand même.
    await p.aller(ici.base + "/");
    await attendre("le bloc d'ici", async () => (await bloc("local")).length > 5);
    assert.equal(/Equipe/.test(await bloc("local")), false);
    await envoyerAilleurs(ici, id, "une permission");
    await attendre("l'agent qui attend", async () => /QA/.test(await bloc("local")));

    // Un seul poste affiché : rien n'est masqué.
    await versPoste(p, "Local");
    await attendre("la section dans la vue à un poste", () => p.lire<boolean>(`[...document.querySelectorAll("nav[aria-label=Sessions] section button")].some((b) => b.innerText.startsWith("Equipe"))`));
    assert.equal(await p.lire<number>(`document.querySelectorAll('[aria-label^="Masquer "]').length`), 0);

    await versPoste(p, "Tous les postes");
    await p.cliquer(/^Masquées/, "[data-section='Masquées'] button");
    await p.cliquer("Afficher de nouveau Equipe, sur Local", "[data-section='Masquées'] button");
    await attendre("plus rien de masqué", () => p.lire<boolean>(`!document.querySelector("[data-section='Masquées']")`));
  });
});

// L'humain, 30/12 : « bien différencier les deux sections quand on est sur tous les postes » (forme de Designer : un bandeau).
test("sous « Tous les postes », un bandeau par poste, qui reste en haut de la liste ; le suivant le pousse, la saisie du téléphone passe devant", async () => {
  const [maison, portable] = await Promise.all([demarrerHud(), demarrerHud()]);
  try {
    // Assez d'agents pour que la liste défile, ici comme là-bas.
    for (const hud of [maison, portable])
      for (let i = 1; i <= 12; i++) {
        const dossier = join(hud.projets, "Equipe", "agents", "A" + i);
        mkdirSync(dossier, { recursive: true });
        const id = (await session(hud, dossier)).split("session=").at(-1)!;
        await fetch(`${hud.base}/api/sessions/${id}`, { method: "PATCH", headers: entetes, body: JSON.stringify({ title: "Agent " + i, pinned: true }) });
      }
    await fetch(`${maison.base}/api/hosts`, { method: "POST", headers: entetes, body: JSON.stringify({ name: "Portable", url: portable.base, token: JETON }) });
    type Vu = { haut: number; hauteur: number; largeur: number; devant: boolean }[];
    for (const [nom, ecran, hauteur] of [["bandeaux ordinateur", { ...ORDINATEUR, hauteur: 560 }, 34], ["bandeaux téléphone", { ...TELEPHONE, hauteur: 600 }, 44]] as const)
      await jouer(maison, nom, ecran, async (p) => {
        await p.aller(maison.base + "/");
        assert.equal(await p.lire<number>(`document.querySelectorAll("[data-bandeau]").length`), 0, "un seul poste affiché : pas de bandeau");
        await versPoste(p, "Tous les postes");
        await attendre("les deux listes", () => p.lire<boolean>(`document.querySelectorAll("[data-poste]:not(html, body) [data-sid]").length >= 24`));
        // Où est chaque bandeau dans la liste, et si c'est bien lui qu'on voit à cet endroit.
        const vus = (y: string) =>
          p.lire<Vu>(`(async () => { const b = [...document.querySelectorAll("[data-bandeau]")]; const l = b[0].parentElement.parentElement; l.scrollTop = ${y}; await new Promise((r) => setTimeout(r, 300)); const L = l.getBoundingClientRect(); return b.map((x) => { const h = x.querySelector("h2").getBoundingClientRect(); const e = document.elementFromPoint(h.left + 30, h.top + h.height / 2); return { haut: Math.round(h.top - L.top), hauteur: Math.round(h.height), largeur: Math.round(l.clientWidth - h.width), devant: x.contains(e) }; }); })()`);
        const depart = await vus("0");
        assert.deepEqual(depart[0], { haut: 0, hauteur, largeur: 16, devant: true });
        assert.equal(depart[1]!.hauteur, hauteur);
        assert.deepEqual((await vus("120"))[0], { haut: 0, hauteur, largeur: 16, devant: true }, "il reste en haut de la liste");
        const second = depart[1]!.haut;
        const pousse = await vus(String(second - 20));
        assert.ok(pousse[0]!.haut < 0 && pousse[1]!.haut === 20, `le suivant le pousse : ${JSON.stringify(pousse)}`);
        assert.deepEqual((await vus(String(second + 60)))[1], { haut: 0, hauteur, largeur: 16, devant: true });
        if (hauteur === 44) {
          // Amené sous la saisie, il passe derrière elle.
          const devant = await p.lire<boolean>(`(async () => { const b = [...document.querySelectorAll("[data-bandeau]")][1]; const l = b.parentElement.parentElement; const f = document.querySelector("nav[aria-label=Sessions] form").getBoundingClientRect(); l.scrollTop = 0; l.scrollTop = b.getBoundingClientRect().top - f.top; await new Promise((r) => setTimeout(r, 300)); const y = f.top + f.height / 2, c = b.getBoundingClientRect(); return c.top <= y && c.bottom >= y && !b.contains(document.elementFromPoint(f.left + 60, y)); })()`);
          assert.equal(devant, true, "la saisie passe devant le bandeau");
        }
        assert.deepEqual(await p.debords(), []);
      });
  } finally {
    await Promise.all([maison.fermer(), portable.fermer()]);
  }
});

// L'humain, 30/12 : « pour les agents à distance, pourquoi je ne vois pas les comptes claude qui sont utilisés ? »
test("sous « Tous les postes », chaque agent montre son compte, quel que soit le poste de la conversation ouverte", async () => {
  const [maison, portable] = await Promise.all([demarrerHud({ env: { FAKE_AUTH_PAR_DOSSIER: "1" } }), demarrerHud()]);
  try {
    const poster = (hud: Hud, chemin: string, corps: unknown) => fetch(hud.base + chemin, { method: "POST", headers: entetes, body: JSON.stringify(corps) }).then((r) => r.json());
    const { profile } = (await poster(maison, "/api/account-profiles", { provider: "claude", label: "studio@exemple.fr" })) as { profile: { id: string } };
    await poster(maison, `/api/account-profiles/${profile.id}/login`, {});
    await poster(maison, `/api/account-profiles/${profile.id}/code`, { code: "bon-code" });
    const ouvre = await session(maison, join(maison.projets, "Projet-essai"));
    await session(portable, join(portable.projets, "Equipe", "agents", "QA"));
    await poster(maison, "/api/hosts", { name: "Portable", url: portable.base, token: JETON });
    await jouer(maison, "comptes des deux postes", ORDINATEUR, async (p) => {
      const comptes = () => p.lire<Record<string, number>>(`Object.fromEntries([...document.querySelectorAll('[data-poste]:not(html, body)')].map((b) => [b.dataset.poste === "local" ? "ici" : "ailleurs", [...b.querySelectorAll("[data-sid]")].filter((l) => l.textContent.includes(", compte Claude")).length]))`);
      const lesDeux = async () => JSON.stringify(await comptes()) === JSON.stringify({ ici: 1, ailleurs: 1 });
      await p.aller(ouvre);
      await versPoste(p, "Tous les postes");
      await attendre("un compte sur chaque poste, conversation d'ici ouverte", lesDeux);
      await p.cliquer(/^QA/, '[data-poste]:not(html, body, [data-poste="local"]) [data-sid] button');
      await attendre("la conversation du portable", () => p.lire<boolean>(`Boolean(document.querySelector("main header [data-compte-agent]")) && document.querySelector("main header").innerText.includes("Portable")`));
      await attendre("un compte sur chaque poste, conversation du portable ouverte", lesDeux);
    });
  } finally {
    await Promise.all([maison.fermer(), portable.fermer()]);
  }
});
