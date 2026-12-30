// Le logo de HUD, dessiné par le Designer en deux versions, au choix dans les
// réglages : « inline » (le défaut depuis le 29/12) et « contour large ». Le réglage change le
// mot de l'en-tête et, depuis le 28/12 (« le faire changer de partout »),
// toutes les icônes : l'onglet, le pied de la barre latérale, la fenêtre, la
// barre des tâches, les raccourcis. Chaque version a sa série, dessinée au
// pixel à 16, 20 et 24 par le Designer. Fonctions pures.

export type Logo = "large" | "inline";
export const LOGO_DEFAUT: Logo = "inline";
export const LOGOS: [Logo, string][] = [
  ["inline", "Inline"],
  ["large", "Contour"],
];
export const isLogo = (v: unknown): v is Logo => v === "large" || v === "inline";

/** Le cadre du mot, et ce qui ne change pas d'une version à l'autre. */
export const MOT = { viewBox: "-2 -19 202 81", largeur: 202, hauteur: 81, point: { cy: -11.5, r: 5.5 } } as const;

/**
 * Une lettre est un U épais, tourné : le h (retourné), le u, le d (couché).
 * Le masque en dessine le plein (trait blanc) puis en retire l'intérieur (trait
 * noir) : large, il ne reste qu'un contour ; fin, il reste deux filets.
 */
export const TRAIT: Record<Logo, { plein: string; epaisseur: number; creux: string; retrait: number; point: number }> = {
  large: { plein: "M10 0V30A20 20 0 0 0 50 30V0", epaisseur: 20, creux: "M10 2.2V30A20 20 0 0 0 50 30V2.2", retrait: 15.6, point: 10 },
  inline: { plein: "M8 0V30A22 22 0 0 0 52 30V0", epaisseur: 16, creux: "M8 -1V30A22 22 0 0 0 52 30V-1", retrait: 2, point: 8 },
};

/** Où poser chaque lettre dans le cadre du mot. */
export const LETTRES = ["rotate(180 30 30)", "translate(69 0)", "translate(138 0) rotate(-90) translate(-60 0)"] as const;

/** Sous 20 points de haut, le contour large s'efface : on prend l'inline. */
export const lisible = (logo: Logo, hauteur: number): Logo => (hauteur < 20 ? "inline" : logo);

/**
 * Le contour large à l'écran : sous 32 points de haut son filet grisaille, le
 * Designer l'épaissit (le creux se resserre). Au-delà, le filet fin du dessin.
 */
export const ECRAN: (typeof TRAIT)[Logo] = { ...TRAIT.large, creux: "M10 3.4V30A20 20 0 0 0 50 30V3.4", retrait: 13.2 };

/** L'inline à l'écran : sous 32 points, sa fente de 2 fait un demi-pixel et le mot se lit plein. Celle de l'icône du pied (Designer, 29/12). */
export const INLINE_ECRAN: (typeof TRAIT)[Logo] = { ...TRAIT.inline, retrait: 4.6 };

/** Le trait du mot à une hauteur donnée : l'inline si c'est trop petit, la variante d'écran s'il est petit, le dessin sinon. */
export function trait(logo: Logo, hauteur: number): (typeof TRAIT)[Logo] {
  const l = lisible(logo, hauteur);
  if (hauteur >= 32) return TRAIT[l];
  return l === "large" ? ECRAN : INLINE_ECRAN;
}

/** Les tailles d'icône de la fenêtre : celles d'un écran à 100 %, 125 % et 150 %, chacune dessinée à part. */
export const TAILLES = [16, 20, 24, 32, 40, 48] as const;

/**
 * La version des icônes, dans leur adresse : Edge garde l'icône d'un site en
 * cache, et l'humain voyait encore l'ancienne après réinstallation. Une adresse
 * neuve le force à la reprendre. À changer à chaque nouveau dessin.
 */
export const ICONES_V = "inline-1";

/** Le dossier de la série d'une version : le contour à la racine (l'adresse d'avant), l'inline à part. */
const serie = (logo: Logo): string => (logo === "inline" ? "/logo/inline/" : "/logo/");

/** L'icône de la fenêtre à une taille donnée : la plus proche dessinée, sans la réduire. */
export function icone(taille: number, logo: Logo = LOGO_DEFAUT): string {
  const t = TAILLES.find((x) => x >= taille) ?? TAILLES[TAILLES.length - 1];
  return `${serie(logo)}${t}.png?v=${ICONES_V}`;
}

/** L'icône de l'écran d'accueil d'un téléphone (prise quand on l'y pose, pas après). */
export const iconeAccueil = (logo: Logo = LOGO_DEFAUT): string => (logo === "inline" ? `/logo/inline/icon-180.png?v=${ICONES_V}` : `/icon-180.png?v=${ICONES_V}`);

/**
 * Le logo que l'humain a choisi sur cet écran, `null` s'il n'a jamais choisi. Jusqu'au 29/12, l'écran gardait
 * aussi le contour par défaut, comme un choix, sous la clé `logo` : ce contour-là ne compte pas (l'inline est
 * devenu le défaut, et qui n'a rien choisi le suit). Un choix se garde depuis sous `logo-choisi`.
 */
export const logoChoisi = (choisi: unknown, ancien: unknown): Logo | null => (isLogo(choisi) ? choisi : ancien === "inline" ? "inline" : null);

/**
 * Le logo choisi sur cet écran face à celui que garde le service (celui que suivent la fenêtre et les
 * raccourcis) : le service n'en a pas encore, on lui donne le nôtre, s'il a été choisi ; il en a un autre,
 * choisi ailleurs depuis, on le prend. Le dernier choix vaut partout.
 */
export function accorder(local: Logo | null, garde: unknown): { prendre?: Logo; donner?: Logo } {
  if (!isLogo(garde)) return local ? { donner: local } : {};
  return garde === local ? {} : { prendre: garde };
}
