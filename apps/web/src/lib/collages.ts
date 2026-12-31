// Un long collage ne noie pas le message : il devient une brique, qu'on ouvre et qu'on corrige. Il part entre deux
// marques qui portent le même identifiant : le texte collé peut contenir n'importe quoi, même une de ces marques.
const LIGNES = 20;
const SIGNES = 2000;

/** Assez long pour devenir une brique ; une commande « / » reste du texte, elle doit commencer le message. */
export const estLong = (texte: string): boolean => (texte.length >= SIGNES || texte.split("\n").length >= LIGNES) && !/^\/[\w:-]+(\s|$)/.test(texte);

export const nombreLignes = (texte: string): number => texte.replace(/\n+$/, "").split("\n").length;
/** La première ligne qui dit quelque chose : le titre de la brique. */
export const titreCollage = (texte: string): string => texte.split("\n").find((l) => l.trim())?.trim().slice(0, 120) ?? "Texte vide";
export const ditLignes = (texte: string): string => {
  const n = nombreLignes(texte);
  return `Collé · ${n} ligne${n > 1 ? "s" : ""}`;
};

const nouvelId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");

export function emballer(textes: readonly string[], message: string, id: () => string = nouvelId): string {
  const blocs = textes.map((t) => {
    const cle = id();
    return `<texte-colle id="${cle}">\n${t}\n</texte-colle id="${cle}">`;
  });
  return [...blocs, message].filter(Boolean).join("\n\n");
}

const BLOC = /<texte-colle id="([a-z0-9]{8})">\n([\s\S]*?)\n<\/texte-colle id="\1">/g;

/** Les collages d'un message, et ce que l'humain a écrit autour. */
export function deballer(texte: string): { colles: string[]; reste: string } {
  if (!texte.includes("<texte-colle id=")) return { colles: [], reste: texte };
  const colles: string[] = [];
  const reste = texte.replace(BLOC, (_, __, t: string) => (colles.push(t), "")).trim();
  return colles.length ? { colles, reste } : { colles, reste: texte };
}

/** Le message entier, sans les marques des collages : on le lit, on ne le renvoie pas ainsi. */
export function enClair(texte: string): string {
  const { colles, reste } = deballer(texte);
  return [...colles, reste].filter(Boolean).join("\n\n");
}

/** Un message en une ligne : ses collages dits par leur titre. */
export function enUneLigne(texte: string): string {
  const { colles, reste } = deballer(texte);
  return [...colles.map((c) => `[${titreCollage(c)}]`), reste].filter(Boolean).join(" ");
}
