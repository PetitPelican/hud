// Liste de commandes de l'Atelier : filtre et déplacement au clavier, sans React.

export interface CommandeGroupe<T extends { name: string; description: string; command: string }> {
  title: string;
  note?: string;
  items: T[];
}

/** Garde les lignes dont le nom, la description ou la commande contient chaque mot cherché ; un groupe vide disparaît. */
export function filtrerGroupes<T extends { name: string; description: string; command: string }>(
  groupes: CommandeGroupe<T>[],
  recherche: string,
): CommandeGroupe<T>[] {
  const mots = recherche.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return groupes.filter((g) => g.items.length > 0);
  return groupes
    .map((g) => ({
      ...g,
      items: g.items.filter((it) => {
        const texte = `${it.name} ${it.description} ${it.command}`.toLowerCase();
        return mots.every((m) => texte.includes(m));
      }),
    }))
    .filter((g) => g.items.length > 0);
}

/**
 * La commande de base à afficher dans la liste, sans ses options : « harnais pbi carte | cherche » → « harnais pbi »,
 * « /parcours · harnais parcours range » → « /parcours ». La commande entière reste celle qu'on copie.
 */
export function commandeDeBase(commande: string): string {
  const premiere = commande.split(" · ")[0]!.trim();
  const mots = premiere.split(/\s+/);
  const tete = mots[0] ?? "";
  if (tete.startsWith("/")) return tete;
  const suite = mots[1];
  if (!suite || /^[-[|<]/.test(suite) || /^[A-Z]/.test(suite)) return tete;
  return `${tete} ${suite}`;
}

/**
 * Étape 3 : les outils « pour cette fiche » (recommandés par la fiche, ou déjà actifs) d'abord, les autres ensuite,
 * chacun dans l'ordre du catalogue. `retenus` se fige à l'ouverture de l'étape : un outil ne change pas de groupe
 * pendant qu'on le bascule.
 */
export function partagerOutils<T extends { id: string }>(catalogue: T[], retenus: ReadonlySet<string>): { fiche: T[]; autres: T[] } {
  return { fiche: catalogue.filter((t) => retenus.has(t.id)), autres: catalogue.filter((t) => !retenus.has(t.id)) };
}

/** Ligne choisie après ↑ (-1) ou ↓ (+1) sur `total` lignes : on s'arrête aux bords, on ne boucle pas. */
export function deplacer(choisie: number, pas: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(total - 1, Math.max(0, choisie + pas));
}
