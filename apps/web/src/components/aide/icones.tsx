// Les dessins de l'aide et du premier lancement (maquette de Designer), grille de 16.
export function Trait({ d, size = 16, w = 1.4 }: { d: string; size?: number; w?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export const COCHE = "M3.2 8.4l3 3 6.6-6.8";
export const BOUCLIER_POSE = "M8 1.9l5 1.8v3.9c0 3.1-2.1 5.2-5 6.5-2.9-1.3-5-3.4-5-6.5V3.7z";
export const ALERTE = "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8M8 4.8v3.7M8 11h.01";

export const D = {
  non: "M4.5 4.5l7 7M11.5 4.5l-7 7",
  gauche: "M10 3.5 5.5 8 10 12.5",
  droite: "M6 3.5 10.5 8 6 12.5",
  envoi: "M8 12.8V3.4M4 7.2l4-4 4 4",
  livre: "M8 4.2C6.6 3.1 4.7 2.8 2.4 2.9v9.3c2.3-.1 4.2.2 5.6 1.3 1.4-1.1 3.3-1.4 5.6-1.3V2.9C11.3 2.8 9.4 3.1 8 4.2zM8 4.2v9.3",
  reprise: "M3 8a5 5 0 1 1 1.6 3.7M3 12.4V9.2h3.2",
  plus: "M8 3.5v9M3.5 8h9",
  aide: "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8M6.2 6.3c.2-1.1 1-1.6 1.9-1.6 1 0 1.8.6 1.8 1.6 0 1.3-1.8 1.4-1.8 2.7M8 11.3h.01",
  seul: "M8 2.8a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8M3.4 13.2c.4-2.4 2.2-3.8 4.6-3.8s4.2 1.4 4.6 3.8",
  equipe: "M8 2.6a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4M3.8 10a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4M12.2 10a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4M8 6v2M3.8 10V8h8.4v2",
} as const;

/** Les cinq métiers de la deuxième porte. */
export const METIERS = [
  { id: "dev", nom: "Dev", note: "Construire une application ou un site", d: "M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" },
  { id: "expert", nom: "Expert métier", note: "Un avis, un dossier suivi dans le temps", d: "M2.6 3.4h10.8v7.2H7.6L4.8 13v-2.4H2.6z" },
  { id: "bi", nom: "BI", note: "Des tableaux de bord, des chiffres clairs", d: "M3 13V8.5M6.4 13V3.5M9.8 13V6.5M13.2 13v-3" },
  { id: "qa", nom: "QA", note: "Vérifier, auditer, planifier", d: "M8 2.2l4.8 1.7v3.7c0 3-2 5-4.8 6.2-2.8-1.2-4.8-3.2-4.8-6.2V3.9zM5.8 7.8l1.6 1.6 2.8-3" },
  { id: "ops", nom: "OPS", note: "Des serveurs, des mises en ligne", d: "M2.8 3h10.4v4H2.8zM2.8 9h10.4v4H2.8zM5 5h.01M5 11h.01" },
] as const;
