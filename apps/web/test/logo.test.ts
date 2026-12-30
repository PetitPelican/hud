// Le logo au choix : le mot dessiné dans la page est bien celui du Designer,
// et l'icône de la fenêtre suit le réglage.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accorder, ECRAN, icone, iconeAccueil, ICONES_V, INLINE_ECRAN, isLogo, LETTRES, lisible, LOGO_DEFAUT, logoChoisi, LOGOS, MOT, TAILLES, TRAIT, trait } from "../src/lib/logo.ts";

const ecran = join(import.meta.dirname, "..");
const pub = join(ecran, "public");
/** Les nombres comme le Designer les écrit (« 10.0 ») et comme le code les écrit (« 10 ») : les mêmes. */
const net = (s: string): string => s.replace(/(\d+)\.0(?!\d)/g, "$1");

test("le mot dessiné dans la page est celui des fichiers du Designer, trait pour trait", () => {
  for (const [logo] of LOGOS) {
    for (const ton of ["encre", "clair"]) {
      const svg = net(readFileSync(join(pub, "logo", `hud-${logo}-mot-${ton}.svg`), "utf8"));
      const t = TRAIT[logo];
      assert.ok(svg.includes(`viewBox="${MOT.viewBox}"`), `${logo} ${ton} : le cadre`);
      assert.ok(svg.includes(`<path d="${t.plein}" stroke="#fff" stroke-width="${t.epaisseur}" fill="none"/>`), `${logo} ${ton} : le plein`);
      assert.ok(svg.includes(`<path d="${t.creux}" stroke="#000" stroke-width="${t.retrait}" fill="none"/>`), `${logo} ${ton} : le creux`);
      assert.ok(svg.includes(`<circle cx="${t.point}" cy="${MOT.point.cy}" r="${MOT.point.r}"`), `${logo} ${ton} : le point`);
      for (const place of LETTRES) assert.ok(svg.includes(`${place}">`), `${logo} ${ton} : la lettre ${place}`);
      assert.equal(svg.split('mask="url(#m)"').length - 1, LETTRES.length); // trois lettres, pas une de plus
    }
  }
});

test("le réglage ne connaît que les deux logos, et le défaut est l'inline (l'humain, 29/12)", () => {
  assert.equal(LOGO_DEFAUT, "inline");
  assert.deepEqual(LOGOS.map(([id]) => id), ["inline", "large"]);
  assert.equal(isLogo("inline"), true);
  for (const v of ["", "Large", "plein", null, undefined, 1]) assert.equal(isLogo(v), false);
});

test("trop petit, le contour large s'efface : le mot passe à l'inline", () => {
  assert.equal(lisible("large", 22), "large");
  assert.equal(lisible("large", 20), "large");
  assert.equal(lisible("large", 19), "inline");
  assert.equal(lisible("inline", 40), "inline");
});

test("petit, le contour prend son filet d'écran, celui des fichiers du Designer ; grand, le filet du dessin", () => {
  for (const ton of ["encre", "clair"]) {
    const svg = net(readFileSync(join(pub, "logo", `hud-large-mot-ecran-${ton}.svg`), "utf8"));
    assert.ok(svg.includes(`<path d="${ECRAN.plein}" stroke="#fff" stroke-width="${ECRAN.epaisseur}" fill="none"/>`), `${ton} : le plein`);
    assert.ok(svg.includes(`<path d="${ECRAN.creux}" stroke="#000" stroke-width="${ECRAN.retrait}" fill="none"/>`), `${ton} : le creux`);
    assert.ok(svg.includes(`<circle cx="${ECRAN.point}" cy="${MOT.point.cy}" r="${MOT.point.r}"`), `${ton} : le point`);
  }
  assert.equal(trait("large", 22), ECRAN); // l'en-tête
  assert.equal(trait("large", 31), ECRAN);
  assert.equal(trait("large", 32), TRAIT.large);
  assert.equal(trait("large", 40), TRAIT.large); // la connexion
  assert.equal(trait("large", 19), INLINE_ECRAN); // trop petit pour un contour
  // L'inline aussi : sous 32 points, sa fente de 2 s'efface ; celle de 4,6 est celle de l'icône du pied (Designer, 29/12).
  assert.equal(trait("inline", 22), INLINE_ECRAN);
  assert.equal(trait("inline", 31), INLINE_ECRAN);
  assert.equal(trait("inline", 32), TRAIT.inline);
  assert.equal(trait("inline", 40), TRAIT.inline);
  assert.deepEqual({ ...INLINE_ECRAN, retrait: TRAIT.inline.retrait }, TRAIT.inline, "seule la fente change");
  const pied = readFileSync(join(pub, "logo", "hud-inline-icone-petite.svg"), "utf8");
  assert.ok(pied.includes(`<path d="${INLINE_ECRAN.creux}" stroke="#000" stroke-width="${INLINE_ECRAN.retrait}" fill="none"/>`));
});

/** Le fichier d'une adresse versionnée : « /logo/20.png?v=… » → public/logo/20.png. */
const fichier = (adresse: string): string => join(pub, adresse.split("?")[0]!);

test("l'icône de la fenêtre : une image par taille, à une adresse versionnée — et chaque image existe", () => {
  assert.equal(icone(16), `/logo/inline/16.png?v=${ICONES_V}`);
  assert.equal(icone(20), `/logo/inline/20.png?v=${ICONES_V}`); // l'écran à 125 % : une image dessinée à sa taille
  assert.equal(icone(17), `/logo/inline/20.png?v=${ICONES_V}`); // entre deux : la plus proche au-dessus, réduite par personne
  assert.equal(icone(40), `/logo/inline/40.png?v=${ICONES_V}`);
  assert.equal(icone(96), `/logo/inline/48.png?v=${ICONES_V}`);
  assert.match(ICONES_V, /^[\w-]+$/);
  for (const t of TAILLES) assert.ok(existsSync(fichier(icone(t))), icone(t));
  assert.equal(new Set(TAILLES.map((t) => icone(t))).size, TAILLES.length); // chaque taille a son image
});

test("les petites icônes sont le h en tube néon ambre, contour large, comme l'humain l'a choisi", () => {
  const neon = readFileSync(join(pub, "logo", "hud-large-icone-petite.svg"), "utf8");
  assert.ok(neon.includes("#FF9B17"));
  assert.ok(/stroke="#000"/.test(neon)); // le tube : le creux noir du masque
  const script = readFileSync(join(ecran, "..", "..", "scripts", "make-icon.ts"), "utf8");
  assert.ok(script.includes('lis("hud-large-icone-petite.svg")'));
  assert.ok(!script.includes("rends(plein,")); // plus aucune petite icône pleine
});

test("le logo cuivré du site : la lueur serrée, sans halo large, sur l'icône comme sur le mot", () => {
  const neon = readFileSync(join(pub, "logo", "hud-large-icone-petite.svg"), "utf8");
  const site = readFileSync(join(ecran, "..", "..", "site", "icon.svg"), "utf8");
  const inline = readFileSync(join(pub, "logo", "hud-inline-icone-petite.svg"), "utf8");
  assert.equal(inline.trim(), site.trim()); // l'onglet du site est le pied de l'app, trait pour trait : l'inline, depuis le 29/12
  assert.ok(neon.includes('stdDeviation="1.4"') && !neon.includes('stdDeviation="4.5"'));
  const script = readFileSync(join(ecran, "..", "..", "scripts", "make-icon.ts"), "utf8");
  assert.ok(!script.includes('id="amb"')); // la tuile reste noire : aucun halo ambre derrière
  const css = readFileSync(join(ecran, "src", "styles.css"), "utf8");
  assert.ok(!/--logo-glow:\s*drop-shadow/.test(css)); // le mot ne reçoit plus de halo en plus de sa lueur
});

test("à 16 et 20, le tube dessiné au pixel par le Designer, à sa taille native", () => {
  for (const t of [16, 20]) {
    const svg = readFileSync(join(pub, "logo", `hud-tube-${t}.svg`), "utf8");
    assert.ok(svg.includes(`viewBox="0 0 ${t} ${t}"`), `${t} : dessiné pour sa taille`);
    assert.ok(svg.includes('stroke="#FFB238"'), `${t} : le tube ambre`);
  }
  const script = readFileSync(join(ecran, "..", "..", "scripts", "make-icon.ts"), "utf8");
  assert.ok(script.includes('t === 16 ? lis("hud-tube-16.svg") : t === 20 ? lis("hud-tube-20.svg")'));
});

test("la page arrive avec ses icônes versionnées, et l'installation avec des images qui existent", () => {
  const page = readFileSync(join(ecran, "index.html"), "utf8");
  for (const t of TAILLES) assert.ok(page.includes(`<link rel="icon" href="${icone(t)}" type="image/png" sizes="${t}x${t}" />`), `icône de ${t}`);
  assert.ok(page.includes(`href="/manifest.webmanifest?v=${ICONES_V}"`));
  assert.ok(page.includes(`href="${iconeAccueil()}"`));
  assert.equal((page.match(/rel="icon"/g) ?? []).length, TAILLES.length); // aucune ancienne adresse ne reste
  const manifeste = JSON.parse(readFileSync(join(pub, "manifest.webmanifest"), "utf8")) as { icons: { src: string; purpose?: string }[] };
  for (const i of manifeste.icons) {
    assert.ok(i.src.endsWith(`?v=${ICONES_V}`), i.src);
    assert.ok(existsSync(fichier(i.src)), i.src);
  }
  assert.equal(manifeste.icons.find((i) => i.purpose === "maskable")?.src, `/logo/inline/icon-512-maskable.png?v=${ICONES_V}`);
  // Son propre dessin (Designer, 28/12), plus la tuile pleine : le masque rond d'Android en coupait le point et les pieds.
  assert.notDeepEqual(readFileSync(join(pub, "icon-512-maskable.png")), readFileSync(join(pub, "icon-512.png")));
  assert.ok(readFileSync(join(ecran, "..", "..", "scripts", "make-icon.ts"), "utf8").includes('lis("hud-large-icone-maskable.svg")'));
  assert.ok(existsSync(join(pub, "logo", "hud-large-icone-maskable.svg")));
  const appSvg = readFileSync(join(pub, "icon.svg"), "utf8");
  assert.ok(appSvg.includes('fill="#000000"') && appSvg.includes("#FF9B17")); // grand logo néon sur fond obsidienne (Dock macOS / PWA)
});


test("le pied de la liste ne porte plus le logo (l'humain, 30/12) ; celui du haut suit toujours le réglage ; l'animation, jamais", () => {
  const chrome = readFileSync(join(ecran, "src", "components", "Chrome.tsx"), "utf8");
  assert.ok(!chrome.includes("icone-petite.svg"));
  assert.ok(chrome.includes("<HudWord logo={logo}"));
  assert.ok(!readFileSync(join(ecran, "src", "components", "HudLoader.tsx"), "utf8").includes("inline\""));
  for (const l of ["large", "inline"]) assert.ok(existsSync(join(ecran, "public", "logo", `hud-${l}-icone-petite.svg`)), l);
  assert.ok(!chrome.includes("hud-icone-16.svg")); // l'ancien h plein
});

// L'humain, 28/12 : « quand je change le logo inline, est-ce possible de le faire changer de partout ? »
test("l'inline a sa propre série, livrée par le Designer : chaque taille de l'onglet, l'accueil, l'installation", () => {
  assert.equal(icone(16, "inline"), `/logo/inline/16.png?v=${ICONES_V}`);
  assert.equal(icone(20, "inline"), `/logo/inline/20.png?v=${ICONES_V}`);
  assert.equal(icone(20, "large"), `/logo/20.png?v=${ICONES_V}`); // le contour garde ses adresses
  for (const t of TAILLES) {
    assert.ok(existsSync(fichier(icone(t, "inline"))), icone(t, "inline"));
    assert.notDeepEqual(readFileSync(fichier(icone(t, "inline"))), readFileSync(fichier(icone(t, "large"))), `${t} : un autre dessin`);
  }
  assert.equal(iconeAccueil("large"), `/icon-180.png?v=${ICONES_V}`);
  assert.equal(iconeAccueil("inline"), `/logo/inline/icon-180.png?v=${ICONES_V}`);
  assert.ok(existsSync(fichier(iconeAccueil("inline"))));
  for (const f of ["icon-192.png", "icon-512.png", "icon-512-maskable.png"]) assert.ok(existsSync(join(pub, "logo", "inline", f)), f);
  for (const t of [16, 20, 24]) assert.ok(readFileSync(join(pub, "logo", `hud-inline-tube-${t}.svg`), "utf8").includes(`viewBox="0 0 ${t} ${t}"`), `tube inline ${t}`);
});

test("le pied de l'inline est transparent comme celui du contour : plus de tuile sombre en thème clair (Designer, 28/12)", () => {
  const svg = readFileSync(join(pub, "logo", "hud-inline-icone-petite.svg"), "utf8");
  assert.ok(svg.includes("#FF9B17")); // le cuivre de la série
  assert.ok(!/<rect(?![^>]*mask=)[^>]*>/.test(svg)); // aucune tuile sous le h : seul le h, découpé par son masque
});

test("l'onglet suit le logo choisi, chaque taille dans sa série", () => {
  const app = readFileSync(join(ecran, "src", "App.tsx"), "utf8");
  assert.ok(app.includes("l.href = icone(t, logo)"));
  assert.ok(app.includes("iconeAccueil(logo)"));
});

test("le dernier logo choisi vaut partout : le service sans réglage reçoit celui de l'écran, un autre choisi ailleurs est pris", () => {
  assert.deepEqual(accorder("inline", null), { donner: "inline" }); // le service n'en a pas encore
  assert.deepEqual(accorder("large", "abîmé"), { donner: "large" });
  assert.deepEqual(accorder(null, null), {}, "jamais choisi : le défaut ne se donne pas comme un choix");
  assert.deepEqual(accorder(null, "large"), { prendre: "large" });
  assert.deepEqual(accorder("large", "inline"), { prendre: "inline" }); // choisi sur le téléphone depuis
  assert.deepEqual(accorder("inline", "inline"), {});
});

test("qui n'a jamais choisi passe à l'inline : le contour gardé par défaut avant le 29/12 n'est pas un choix", () => {
  assert.equal(logoChoisi(null, null), null);
  assert.equal(logoChoisi(null, "large"), null); // l'ancien défaut, gardé comme un choix
  assert.equal(logoChoisi(null, "inline"), "inline"); // celui-là ne pouvait être qu'un choix
  assert.equal(logoChoisi("large", "inline"), "large"); // choisi depuis : il est respecté
  assert.equal(logoChoisi("abîmé", null), null);
});

test("l'accent de HUD est l'ambre du site en sombre (épure du 20/12/2026), l'ambre foncé lisible en clair", () => {
  const css = readFileSync(join(ecran, "src", "styles.css"), "utf8");
  assert.equal((css.match(/--accent: #ffb238;/g) ?? []).length, 1); // le clair ne change pas
  assert.ok(css.includes("--accent-text: #8f5700;")); // contraste 5,6 sur le parchemin
  assert.equal((css.match(/--accent: #ff9b17;/g) ?? []).length, 2); // les deux sombres : l'ambre du site
  assert.equal((css.match(/--accent-text: #ffc247;/g) ?? []).length, 2); // son texte ambre clair
  assert.equal((css.match(/--bg: #000000;/g) ?? []).length, 2); // le noir pur du site
  const sources = ["styles.css", "components/Composer.tsx", "components/Thread.tsx", "components/Chrome.tsx"].map((f) => readFileSync(join(ecran, "src", f), "utf8"));
  for (const s of sources) assert.ok(!/#d97757/i.test(s), "l'ancien orange");
});
