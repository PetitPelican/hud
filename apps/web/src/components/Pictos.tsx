// Les pictogrammes de la barre de droite et des gestes : un seul trait, une seule taille (forme de Designer).
export function Trait({ d, taille = 16, plein = false, trait = 1.4, className = "" }: { d: string; taille?: number; plein?: boolean; trait?: number; className?: string }) {
  return (
    <svg width={taille} height={taille} viewBox="0 0 16 16" fill={plein ? "currentColor" : "none"} stroke="currentColor" strokeWidth={plein ? 1 : trait} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`block shrink-0 ${className}`}>
      <path d={d} />
    </svg>
  );
}
export const D = {
  ok: "M3.5 8.5 6.5 11.5 12.5 4.8",
  non: "M4.5 4.5l7 7M11.5 4.5l-7 7",
  droite: "M6 3.5 10.5 8 6 12.5",
  gauche: "M10 3.5 5.5 8 10 12.5",
  file: "M4 2.5h5l3 3v8H4zM9 2.5v3h3",
  page: "M2.5 3.5h11v9h-11zM2.5 6.2h11",
  image: "M2.5 3.5h11v9h-11zM4.5 10.5l2.4-3 2 2.1 1.4-1.4 1.6 2.3",
  read: "M4 2.5h5.2L12 5.3v8.2H4zM9 2.5v3h3M6 8.5h4M6 11h3",
  edit: "M10.2 3.2l2.6 2.6-7.3 7.3H2.9v-2.6zM8.8 4.6l2.6 2.6",
  execute: "M3 4.5 6.5 8 3 11.5M8 11.5h5",
  search: "M7 3.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6M9.8 9.8 13 13",
  message: "M2.8 3.5h10.4v7H7.5l-2.7 2.3v-2.3h-2z",
  montre: "M2.5 3h11v8h-11zM6 13.5h4",
  web: "M8 2.3a5.7 5.7 0 1 0 0 11.4A5.7 5.7 0 0 0 8 2.3M2.3 8h11.4M8 2.3c3 3.4 3 8 0 11.4M8 2.3c-3 3.4-3 8 0 11.4",
  garde: "M8 1.8 13 3.6v4c0 3-2.2 5.4-5 6.6-2.8-1.2-5-3.6-5-6.6v-4zM8 5.2v3.2M8 10.6h.01",
  other: "M8 2.8a5.2 5.2 0 1 0 0 10.4A5.2 5.2 0 0 0 8 2.8M8 8h.01",
} as const;

/** Un pictogramme par entrée des menus, et deux pour deux états (tracés de Designer, 29/12/2026). */
export const M = {
  fichiers: "M2.2 12.8V3.4h4l1.5 1.8h6.1v7.6z",
  modifies: "M4 2.4h5.2L12.4 5.6v8H4zM8.2 6v3.4M6.5 7.7h3.4M6.5 11.3h3.4",
  terminal: "M2 3h12v10H2zM4.8 6l2 2-2 2M8.4 10.2h2.8",
  compte: "M8 2.6a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2M3 13.4c.4-2.6 2.4-4 5-4s4.6 1.4 5 4",
  renommer: "M10.2 3.2l2.6 2.6-7.3 7.3H2.9v-2.6zM8.8 4.6l2.6 2.6",
  reglages: "M2.5 5h5.4M11.7 5h1.8M2.5 11h1.8M8.1 11h5.4M7.9 5a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0M4.3 11a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0",
  pause: "M2.5 8a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0M6.6 6v4M9.4 6v4",
  redemarrer: "M12.8 8a4.8 4.8 0 1 1-1.5-3.5M12.9 2.4v2.7h-2.7",
  reprendre: "M2.5 8a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0M6.8 5.8v4.4L10.3 8z",
  distance: "M5.2 10.8a4 4 0 0 1 0-5.6M10.8 5.2a4 4 0 0 1 0 5.6M3.2 12.8a6.8 6.8 0 0 1 0-9.6M12.8 3.2a6.8 6.8 0 0 1 0 9.6M7.1 8a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0",
  couper: "M5.2 10.8a4 4 0 0 1-.7-4.6M10.8 5.2a4 4 0 0 1 .7 4.6M3.2 12.8a6.8 6.8 0 0 1-1-8.3M12.8 3.2a6.8 6.8 0 0 1 1 8.3M3 3l10 10",
  archiver: "M2.5 3h11v2.8h-11zM3.4 5.8v7.2h9.2V5.8M6.6 8.4h2.8",
  ressortir: "M2.5 3h11v2.8h-11zM3.4 5.8v7.2h9.2V5.8M8 11.2V7.8M6.4 9.2L8 7.6l1.6 1.6",
  exporter: "M8 2.8v6.9M5.2 7L8 9.8 10.8 7M2.8 10.8v2.4h10.4v-2.4",
  deplacer: "M2.5 12.8V3.6h3.7l1.4 1.7h5.9v7.5zM6 9h4M8.5 7.4L10.1 9l-1.6 1.6",
  rattacher: "M6.7 9.3a2.6 2.6 0 0 0 3.7 0l2.1-2.1a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.3 6.7a2.6 2.6 0 0 0-3.7 0L3.5 8.8a2.6 2.6 0 0 0 3.7 3.7l.9-.9",
  detacher: "M10.7 9l1.8-1.8a2.6 2.6 0 0 0-3.7-3.7L7 5.3M5.3 7L3.5 8.8a2.6 2.6 0 0 0 3.7 3.7L9 10.7M3 3l1.6 1.6M11.4 11.4L13 13",
  supprimer: "M2.8 4.4h10.4M6.2 4.4V2.8h3.6v1.6M4 4.4l.7 8.8h6.6l.7-8.8M6.7 7v3.7M9.3 7v3.7",
  acote: "M2.5 3.2h11v9.6h-11zM8 3.2v9.6",
  section: "M2.5 12.8V3.6h3.7l1.4 1.7h5.9v7.5z",
  sortir: "M9.5 3H3.2v10h6.3M7 8h6.5M11.2 5.7L13.5 8l-2.3 2.3",
  plus: "M8 3.5v9M3.5 8h9",
  joindre: "M12.6 7.4l-4.9 4.9a2.9 2.9 0 0 1-4.1-4.1l5.2-5.2a1.9 1.9 0 0 1 2.7 2.7L6.4 10.8a.9.9 0 0 1-1.3-1.3l4.6-4.6",
  copier: "M6 6h7v7H6zM10 6V3H3v7h3",
  ouvrir: "M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5",
  arborescence: "M2.6 2.6h4v2.8h-4zM9.4 6.4h4v2.6h-4zM9.4 11h4v2.6h-4zM4.6 5.4v6.9h4.8M4.6 7.7h4.8",
  fermer: D.non,
  /** Une flèche vers une butée : l'agent monte en tête de la liste. */
  epingler: "M3.2 2.8h9.6M8 13.4V6.2M4.8 9.2L8 6l3.2 3.2",
  /** Les modèles seulement. Au trait pour ajouter, pleine pour retirer. */
  favori: "M8 1.9l1.85 3.85 4.2.55-3.1 2.95.8 4.2L8 11.4l-3.75 2.05.8-4.2-3.1-2.95 4.2-.55z",
  favorite: "M8 1.9l1.85 3.85 4.2.55-3.1 2.95.8 4.2L8 11.4l-3.75 2.05.8-4.2-3.1-2.95 4.2-.55z",
  masquer: "M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4M6.4 8a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M3 13 13 3",
  montrer: "M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4M6.4 8a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0",
  monter: "M8 12.8V3.4M4.2 7.2 8 3.4l3.8 3.8",
  descendre: "M8 3.2v9.4M4.2 8.8 8 12.6l3.8-3.8",
} as const;

/** L'arc qui tourne : quelqu'un travaille. */
export const Arc = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden className="block shrink-0 animate-spin motion-reduce:animate-none">
    <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="2" opacity=".28" />
    <path d="M8 1.8A6.2 6.2 0 0 1 14.2 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);
export const Rond = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden className="block shrink-0">
    <circle cx="8" cy="8" r="6" />
  </svg>
);
