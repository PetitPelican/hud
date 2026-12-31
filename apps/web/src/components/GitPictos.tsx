// Les pictogrammes de Git, l'icône d'un type de fichier, et le petit bouton d'une barre d'outils.
import { memo } from "react";

const P = {
  commit: "M1.8 8h3.4M10.8 8h3.4M5.2 8a2.8 2.8 0 1 0 5.6 0 2.8 2.8 0 1 0-5.6 0",
  pousser: "M8 12.8V4M4.4 7.4L8 3.8l3.6 3.6",
  git: "M4.8 5.4v5.2M11.4 6.6c0 2.6-6.6 1.6-6.6 4M3.2 3.8a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M3.2 12.2a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M9.8 5a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0",
  ouvrir: "M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5",
  ok: "M3.5 8.5l3 3 6-6.7",
  moitie: "M4 8h8",
  nuage: "M4.6 12.2a2.7 2.7 0 0 1-.3-5.4 3.8 3.8 0 0 1 7.3.5 2.5 2.5 0 0 1 .2 4.9z",
  prendre: "M8 3.2V12M4.4 8.6L8 12.2l3.6-3.6",
  alerte: "M8 2.8l5.8 10.4H2.2zM8 6.6v3.2M8 11.6h.01",
  chevron: "M6 4l4 4-4 4",
  bas: "M4 6l4 4 4-4",
  relire: "M12.8 8a4.8 4.8 0 1 1-1.5-3.5M12.9 2.4v2.7h-2.7",
  liste: "M3 4h10M3 8h10M3 12h10",
  arbre: "M3 3.6h5M6 8h7M6 12.4h7M3.6 3.6v8.8H6M3.6 8H6",
  viser: "M8 1.8v2.4M8 11.8v2.4M1.8 8h2.4M11.8 8h2.4M4.2 8a3.8 3.8 0 1 0 7.6 0 3.8 3.8 0 1 0-7.6 0",
  lire: "M8 2.4v6M5.4 6L8 8.6 10.6 6M3 11.2a5.4 5.4 0 0 0 10 0",
  jeter: "M12.6 9.4a4.6 4.6 0 1 1-1-4.6L13 6.2M13 2.8v3.4H9.6",
  etiquette: "M2.8 2.8h5l5.4 5.4-5 5-5.4-5.4zM5.6 5.6h.01",
  etincelle: "M7 2.6l1.3 3.6L12 7.5 8.3 8.8 7 12.4 5.7 8.8 2 7.5l3.7-1.3zM12.4 10.6l.6 1.5 1.5.6-1.5.6-.6 1.5",
  cote: "M2.6 9.4h3l1 1.8h2.8l1-1.8h3M2.6 9.4L4.4 3.6h7.2l1.8 5.8v3.4H2.6z",
};

export type NomPicto = keyof typeof P;

export const Picto = ({ nom, t = 16 }: { nom: NomPicto; t?: number }) => (
  <svg width={t} height={t} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={P[nom]} />
  </svg>
);

/** Un geste en icône : son nom se lit au survol et au lecteur d'écran. */
export const Outil = ({ nom, label, faire, ...plus }: { nom: NomPicto; label: string; faire: (ancre: HTMLElement) => void; disabled?: boolean }) => (
  <button type="button" className="go1" aria-label={label} title={label} onClick={(e) => faire(e.currentTarget)} {...plus}>
    <Picto nom={nom} t={15} />
  </button>
);

/** Une extension : deux signes et une couleur, comme dans un éditeur de code. */
const TYPES: [RegExp, string, string][] = [
  [/\.tsx?$/i, "TS", "--live"],
  [/\.[cm]?jsx?$/i, "JS", "--accent-text"],
  [/\.(json|jsonc|jsonl)$/i, "{}", "--accent-text"],
  [/\.(css|scss|less)$/i, "#", "--live"],
  [/\.(html?|xml|vue|svelte)$/i, "<>", "--ctx-orange"],
  [/\.(md|mdx)$/i, "M↓", "--live"],
  [/\.(py|ipynb)$/i, "Py", "--compte-1"],
  [/\.(sql|db)$/i, "Sq", "--compte-3"],
  [/\.(png|jpe?g|gif|webp|svg|ico)$/i, "▣", "--compte-2"],
  [/\.(sh|cmd|bat|ps1)$/i, ">_", "--compte-1"],
  [/\.(ya?ml|toml|ini|conf)$/i, "≡", "--compte-2"],
  [/\.(swift|kt|java|go|rs|c|cpp|cs|rb|php)$/i, "‹›", "--ctx-orange"],
  [/\.(csv|xlsx?|parquet)$/i, "▦", "--compte-1"],
  [/(^|\/)\.git/i, "◆", "--ctx-orange"],
];

export const TypeFichier = memo(function TypeFichier({ path }: { path: string }) {
  const t = TYPES.find(([r]) => r.test(path));
  return (
    <i className="gty" aria-hidden style={{ color: `var(${t?.[2] ?? "--muted"})` }}>
      {t?.[1] ?? "≣"}
    </i>
  );
});
