// Les marques d'un long collage (l'écran les pose, l'agent les lit) : sans elles là où un message se lit en court.
export const sansMarquesCollage = (texte: string): string => (texte.includes("texte-colle id=") ? texte.replace(/<\/?texte-colle id="[a-z0-9]{8}">\n?/g, "") : texte);
