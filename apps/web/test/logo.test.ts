// Le logo au choix : le mot dessiné dans la page est bien celui du Designer,
// et l'icône de la fenêtre suit le réglage.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ECRAN, icone, ICONES_V, isLogo, LETTRES, lisible, LOGO_DEFAUT, LOGOS, MOT, TAILLES, TRAIT, trait } from "../src/lib/logo.ts";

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

test("le réglage ne connaît que les deux logos, et le défaut est le contour large", () => {
  assert.equal(LOGO_DEFAUT, "large");
  assert.deepEqual(LOGOS.map(([id]) => id), ["large", "inline"]);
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
  assert.equal(trait("large", 19), TRAIT.inline); // trop petit pour un contour
  assert.equal(trait("inline", 22), TRAIT.inline); // l'inline ne change pas
  assert.equal(trait("inline", 40), TRAIT.inline);
});

/** Le fichier d'une adresse versionnée : « /logo/20.png?v=… » → public/logo/20.png. */
const fichier = (adresse: string): string => join(pub, adresse.split("?")[0]!);

test("l'icône de la fenêtre : une image par taille, la même pour les deux logos, à une adresse versionnée — et chaque image existe", () => {
  assert.equal(icone(16), `/logo/16.png?v=${ICONES_V}`);
  assert.equal(icone(20), `/logo/20.png?v=${ICONES_V}`); // l'écran à 125 % : une image dessinée à sa taille
  assert.equal(icone(17), `/logo/20.png?v=${ICONES_V}`); // entre deux : la plus proche au-dessus, réduite par personne
  assert.equal(icone(40), `/logo/40.png?v=${ICONES_V}`);
  assert.equal(icone(96), `/logo/48.png?v=${ICONES_V}`);
  assert.match(ICONES_V, /^[\w-]+$/);
  for (const t of TAILLES) assert.ok(existsSync(fichier(icone(t))), icone(t));
  assert.equal(new Set(TAILLES.map(icone)).size, TAILLES.length); // chaque taille a son image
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
  assert.equal(neon.trim(), site.trim()); // l'icône est le dessin du site, trait pour trait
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
  assert.ok(page.includes(`href="/icon-180.png?v=${ICONES_V}"`));
  assert.equal((page.match(/rel="icon"/g) ?? []).length, TAILLES.length); // aucune ancienne adresse ne reste
  const manifeste = JSON.parse(readFileSync(join(pub, "manifest.webmanifest"), "utf8")) as { icons: { src: string; purpose?: string }[] };
  for (const i of manifeste.icons) {
    assert.ok(i.src.endsWith(`?v=${ICONES_V}`), i.src);
    assert.ok(existsSync(fichier(i.src)), i.src);
  }
  assert.equal(manifeste.icons.find((i) => i.purpose === "maskable")?.src, `/icon-512-maskable.png?v=${ICONES_V}`); // la tuile pleine : le téléphone la découpe lui-même
  const appSvg = readFileSync(join(pub, "icon.svg"), "utf8");
  assert.ok(appSvg.includes('fill="#000000"') && appSvg.includes("#FF9B17")); // grand logo néon sur fond obsidienne (Dock macOS / PWA)
});


test("la pastille du pied de liste est le tube néon, en dessin vectoriel : nette à toute échelle d'écran", () => {
  const chrome = readFileSync(join(ecran, "src", "components", "Chrome.tsx"), "utf8");
  assert.ok(chrome.includes("/logo/hud-large-icone-petite.svg?v=${ICONES_V}"));
  assert.ok(!chrome.includes("hud-icone-16.svg")); // l'ancien h plein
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
