// Fabrique toutes les icônes de l'application à partir des dessins du Designer
// (apps/web/public/logo/*.svg). À relancer seulement si un dessin change :
//   node scripts/make-icon.ts
// Aucun outil d'image à installer : Edge, sans fenêtre, dessine le SVG à la
// taille exacte (c'est déjà lui qui montre l'application) ; les formats .png et
// .ico s'écrivent à la main.
//
// L'icône est le néon ambre sur verre fumé (choix de l'humain, 14/12/2026), à la lueur serrée
// du site, « cuivrée » (choix de l'humain, 20/12/2026).
//   16 et 20      le tube néon dessiné au pixel par le Designer (hud-tube-16/20.svg), rendu à sa
//                 taille native : choix de l'humain, « tube au pixel »
//   24 à 64       le h en tube néon, contour large (choix de l'humain, « Néon large partout »)
//   96 et plus    le h sur sa tuile
// Chaque taille est rendue à part depuis le dessin, jamais réduite d'une plus grande : un écran
// à 125 % (celui de l'humain) affiche 20 et 40 points, et une image réduite y devient floue.
//   au-delà       le mot sur sa tuile
// Ce script fabrique la série du contour. Celle de l'inline (le réglage « Logo », 28/12) est livrée
// rendue par le Designer, chaque taille depuis son dessin : apps/web/public/logo/inline/ et
// apps/desktop/assets/inline/, mêmes noms ; ses dessins sont les hud-inline-*.svg.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";

const racine = join(import.meta.dirname, "..");
const dessins = join(racine, "apps", "web", "public", "logo");
const ecran = join(racine, "apps", "web", "public");
const bureau = join(racine, "apps", "desktop", "assets");

const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA]
  .filter((d): d is string => Boolean(d))
  .map((d) => join(d, "Microsoft", "Edge", "Application", "msedge.exe"))
  .find((p) => existsSync(p));
if (!edge) throw new Error("Edge introuvable : il dessine les icônes");
const travail = mkdtempSync(join(tmpdir(), "hud-icones-"));

const lis = (nom: string): string => readFileSync(join(dessins, nom), "utf8");
/**
 * Tuile noir pur (#000000) pour le Dock macOS / PWA (évite le carré blanc imposé par macOS aux
 * icônes transparentes). Aucun halo derrière : seule la lueur serrée du dessin, le logo cuivré du site.
 */
const tuileSombre = (svg: string): string => {
  if (!svg.includes("</defs>")) throw new Error("le dessin de l'icône n'a plus de <defs> : la tuile ne sait où se poser");
  return svg.replace("</defs>", '</defs><rect width="100" height="100" fill="#000000"/>');
};

/** Une image en points : rouge, vert, bleu, opacité, lignes du haut vers le bas. */
type Image = { cote: number; points: Buffer };

/** Lit un .png d'Edge (8 bits, avec opacité, non entrelacé) et en garde le carré du coin haut gauche. */
function lisPng(data: Buffer, cote: number): Image {
  let i = 8;
  let largeur = 0;
  let octets = 4; // par point : 4 avec l'opacité, 3 pour une image pleine
  const morceaux: Buffer[] = [];
  while (i < data.length) {
    const n = data.readUInt32BE(i);
    const type = data.toString("latin1", i + 4, i + 8);
    const corps = data.subarray(i + 8, i + 8 + n);
    if (type === "IHDR") {
      largeur = corps.readUInt32BE(0);
      if (corps[8] !== 8 || (corps[9] !== 6 && corps[9] !== 2) || corps[12] !== 0) throw new Error("image inattendue : il faut 8 bits, en couleurs, sans entrelacement");
      octets = corps[9] === 6 ? 4 : 3;
    } else if (type === "IDAT") morceaux.push(corps);
    i += 12 + n;
  }
  if (largeur < cote) throw new Error(`rendu de ${largeur} points de large : il en faut ${cote}`);
  const brut = inflateSync(Buffer.concat(morceaux));
  const pas = largeur * octets;
  const points = Buffer.alloc(cote * cote * 4);
  let avant = Buffer.alloc(pas);
  for (let y = 0; y < cote; y++) {
    const filtre = brut[y * (pas + 1)]!;
    const ligne = Buffer.from(brut.subarray(y * (pas + 1) + 1, (y + 1) * (pas + 1)));
    for (let x = 0; x < pas; x++) {
      const a = x >= octets ? ligne[x - octets]! : 0; // à gauche
      const b = avant[x]!; // au-dessus
      const c = x >= octets ? avant[x - octets]! : 0; // au-dessus à gauche
      let plus = 0;
      if (filtre === 1) plus = a;
      else if (filtre === 2) plus = b;
      else if (filtre === 3) plus = (a + b) >> 1;
      else if (filtre === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        plus = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      ligne[x] = (ligne[x]! + plus) & 255;
    }
    for (let x = 0; x < cote; x++) {
      const v = (y * cote + x) * 4;
      points[v] = ligne[x * octets]!;
      points[v + 1] = ligne[x * octets + 1]!;
      points[v + 2] = ligne[x * octets + 2]!;
      points[v + 3] = octets === 4 ? ligne[x * octets + 3]! : 255;
    }
    avant = ligne;
  }
  return { cote, points };
}

function png({ cote, points }: Image): Buffer {
  const morceau = (type: string, corps: Buffer): Buffer => {
    const t = Buffer.concat([Buffer.from(type, "latin1"), corps]);
    const tete = Buffer.alloc(4);
    tete.writeUInt32BE(corps.length);
    const fin = Buffer.alloc(4);
    fin.writeUInt32BE(crc32(t));
    return Buffer.concat([tete, t, fin]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(cote, 0);
  ihdr.writeUInt32BE(cote, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const lignes = Buffer.alloc(cote * (cote * 4 + 1)); // chaque ligne précédée de son filtre : aucun
  for (let y = 0; y < cote; y++) points.copy(lignes, y * (cote * 4 + 1) + 1, y * cote * 4, (y + 1) * cote * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), morceau("IHDR", ihdr), morceau("IDAT", deflateSync(lignes, { level: 9 })), morceau("IEND", Buffer.alloc(0))]);
}

/** Le dessin, rendu à la taille demandée, fond transparent. */
function rends(svg: string, cote: number): Image {
  const page = join(travail, "page.html");
  const sortie = join(travail, "sortie.png");
  writeFileSync(page, `<!doctype html><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:${cote}px;height:${cote}px}</style>${svg}`);
  rmSync(sortie, { force: true });
  const fenetre = Math.max(cote, 256); // une fenêtre trop petite serait agrandie
  spawnSync(edge!, ["--headless=new", "--disable-gpu", "--force-device-scale-factor=1", "--hide-scrollbars", "--default-background-color=00000000", `--window-size=${fenetre},${fenetre}`, `--user-data-dir=${join(travail, "profil")}`, `--screenshot=${sortie}`, pathToFileURL(page).href], { stdio: "ignore", windowsHide: true, timeout: 60000 });
  if (!existsSync(sortie)) throw new Error(`Edge n'a rien rendu à ${cote} points`);
  return lisPng(readFileSync(sortie), cote);
}

/** Une image du fichier .ico : en .png pour la grande (c'est l'usage), en points bruts pour les petites. */
function pourIco(img: Image): Buffer {
  const { cote, points } = img;
  if (cote >= 256) return png(img);
  const entete = Buffer.alloc(40);
  entete.writeUInt32LE(40, 0);
  entete.writeInt32LE(cote, 4);
  entete.writeInt32LE(cote * 2, 8); // l'image et son masque, l'un sur l'autre
  entete.writeUInt16LE(1, 12);
  entete.writeUInt16LE(32, 14);
  const lignes = Buffer.alloc(cote * cote * 4); // bleu, vert, rouge, opacité — du bas vers le haut
  for (let y = 0; y < cote; y++)
    for (let x = 0; x < cote; x++) {
      const d = (y * cote + x) * 4;
      const v = ((cote - 1 - y) * cote + x) * 4;
      lignes[v] = points[d + 2]!;
      lignes[v + 1] = points[d + 1]!;
      lignes[v + 2] = points[d]!;
      lignes[v + 3] = points[d + 3]!;
    }
  const masque = Buffer.alloc(Math.ceil(cote / 32) * 4 * cote); // tout à zéro : l'opacité est déjà dans les points
  return Buffer.concat([entete, lignes, masque]);
}

function ico(images: Image[]): Buffer {
  const corps = images.map(pourIco);
  const tete = Buffer.alloc(6);
  tete.writeUInt16LE(1, 2); // une icône
  tete.writeUInt16LE(images.length, 4);
  let place = 6 + 16 * images.length;
  const fiches = images.map(({ cote: t }, i) => {
    const f = Buffer.alloc(16);
    f.writeUInt8(t >= 256 ? 0 : t, 0);
    f.writeUInt8(t >= 256 ? 0 : t, 1);
    f.writeUInt16LE(1, 4);
    f.writeUInt16LE(32, 6);
    f.writeUInt32LE(corps[i]!.length, 8);
    f.writeUInt32LE(place, 12);
    place += corps[i]!.length;
    return f;
  });
  return Buffer.concat([tete, ...fiches, ...corps]);
}

try {
  mkdirSync(bureau, { recursive: true });
  const ecrit: string[] = [];
  const pose = (dossier: string, nom: string, data: Buffer | string) => {
    writeFileSync(join(dossier, nom), data);
    ecrit.push(nom);
  };
  const neon = lis("hud-large-icone-petite.svg");
  /** Le dessin d'une taille : le tube au pixel à 16 et 20, le tube large au-delà. */
  const h = (t: number): string => (t === 16 ? lis("hud-tube-16.svg") : t === 20 ? lis("hud-tube-20.svg") : neon);
  /** Grande icône d'application (macOS Dock, PWA, iOS) : le logo `h` néon en grand sur fond obsidienne (zéro carré blanc macOS). */
  const appTile = tuileSombre(neon);

  // L'écran : l'icône de la page et celles de l'installation (grand logo néon sur fond obsidienne).
  pose(ecran, "icon.svg", appTile);
  pose(ecran, "icon-192.png", png(rends(appTile, 192)));
  pose(ecran, "icon-512.png", png(rends(appTile, 512)));
  // La maskable a son dessin (Designer, 28/12) : le h ramené à 0,8 dans la zone sûre, sinon le masque rond d'Android coupe le point et les pieds.
  pose(ecran, "icon-512-maskable.png", png(rends(lis("hud-large-icone-maskable.svg"), 512)));
  pose(ecran, "icon-180.png", png(rends(appTile, 180)));

  // La fenêtre : le h en tube néon, à chaque taille d'un écran à 100 %, 125 % et 150 %.
  for (const t of [16, 20, 24, 32, 40, 48]) pose(dessins, `${t}.png`, png(rends(h(t), t)));

  // Le bureau : .ico transparent (Windows) avec le grand logo h néon à toutes les tailles, et icon.png obsidienne (macOS Dock).
  const tailles: [number, string][] = [[16, h(16)], [20, h(20)], [24, neon], [32, neon], [40, neon], [48, neon], [64, neon], [256, neon]];
  pose(bureau, "icon.ico", ico(tailles.map(([cote, svg]) => rends(svg, cote))));
  pose(bureau, "icon.png", png(rends(appTile, 512)));
  // La zone de notification : une image par échelle d'écran, que le système choisit lui-même.
  pose(bureau, "tray.png", png(rends(h(16), 16)));
  pose(bureau, "tray@1.25x.png", png(rends(h(20), 20)));
  pose(bureau, "tray@1.5x.png", png(rends(neon, 24)));
  pose(bureau, "tray@2x.png", png(rends(neon, 32)));
  console.log(`icônes écrites : ${ecrit.join(", ")}`);
} finally {
  rmSync(travail, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
