// Les dessins de l'Atelier visuel (forme de Designer) : pictos, cadran d'un segment par chose vraie, avatar d'un
// agent entouré de ses étapes, jauge de contexte. Les tracés sont ceux de la maquette.
import type { CSSProperties } from "react";
import type { HarnaisParcours } from "../../../../packages/protocol/src/index.ts";
import type { AgentRegle } from "../../../../packages/protocol/src/reglages.ts";
import { arc, etapesVues, teinte } from "../lib/atelier-visuel.ts";
import { ditJetons, jauge, PAS_MESURE } from "../lib/reglage-defaut.ts";
import "./atelier-visuel.css";
import "./atelier-compact.css";

export const PICTOS = {
  accueil: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  agents: "M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3zM12 8V4M9 13v2M15 13v2M2 13v3M22 13v3M11.4 3.5h1.2",
  outils: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z",
  modeles: "M4.8 16a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M10.3 9a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M16.3 5.5a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M3 3v18h18",
  consommation: "M4 20v-7M9.5 20V4M15 20v-10.5M20 20v-4.5",
  sauvegarde: "M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M12 12v9M8 16l4-4 4 4",
  entretien: "M22 12h-4l-3 8L9 4l-3 8H2",
  avance: "M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M6 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  ok: "m5 12.5 4.5 4.5L19 7.5",
  al: "M12 7v6M12 17v.01M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0",
  tir: "M7 12h10M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0",
  plus: "M12 5v14M5 12h14",
  x: "M18 6 6 18M6 6l12 12",
  bas: "m6 9 6 6 6-6",
  car: "m9 6 6 6-6 6",
  maj: "M12 20V5M6 11l6-6 6 6",
  livre: "M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z",
  cherche: "M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-4-4",
  clones: "M9.5 5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M2.5 19a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M16.5 19a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M12 7.5V12M5 16.5V14a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2.5",
  envoi: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M12 18v-6M9.5 14.5 12 12l2.5 2.5",
  nav: "M4.5 4h15A2.5 2.5 0 0 1 22 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 17.5v-11A2.5 2.5 0 0 1 4.5 4zM2 9h20M6 6.5v.01M9 6.5v.01",
  chrome: "M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0M8.2 12a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0-7.6 0M12 8.2h8.7M8.7 14 4.3 6.5M15.3 14l-4.4 7.4",
  page: "M5.5 3h13A2.5 2.5 0 0 1 21 5.500v13a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 18.500v-13A2.500 2.500 0 0 1 5.500 3zM3 9h18M9 21V9",
  ouvre: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  conv: "M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2zM18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1",
  term: "m5 7 5 5-5 5M13 18h7",
  schema: "M3 3h7v7H3zM14 6.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M6.5 14 10 21H3zM14 14h7v7h-7z",
  code: "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm4 6-3 3 3 3M14 15l3-3-3-3",
  flux: "M3 3h7v7H3zM14 14h7v7h-7zM6.5 10v4.5a3 3 0 0 0 3 3H14",
  heure: "M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0M12 7v5l3.5 2",
  etoile: "m12 3 2.6 5.7 6.2.7-4.6 4.2 1.3 6.1L12 16.6l-5.5 3.1 1.3-6.1L3.200 9.400l6.200-.7z",
  bouss: "M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0M15.5 8.5l-2 5-5 2 2-5z",
  revue: "M7 4h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4V3h6v1M9 13l2 2 4-4.5",
  parcours: "M11 6h10M11 12h10M11 18h10M3 6l1.5 1.5 3-3M3 12l1.5 1.5 3-3M3.7 18a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0",
  compare: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM12 4v16M6 9h3M15 9h3M15 13h3",
  rapport: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  tri: "M3 5h18l-7 8v6l-4 2v-8z",
  balai: "M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6",
  prise: "M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4",
  base: "M4 5a8 3 0 1 0 16 0a8 3 0 1 0-16 0M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  dossier: "M3 6a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  bloc: "M12 2 21 7v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10",
  puce: "M7.5 5h9A2.5 2.5 0 0 1 19 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.5v-9A2.5 2.5 0 0 1 7.500 5zM9.500 9.500h5v5h-5zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3",
  main: "M12 3 4 6v6c0 4.5 3.3 8 8 9 4.7-1 8-4.5 8-9V6z",
  plie: "M4 5h16M4 10h16M8 15h8M10 20h4",
  cadenas: "M6.5 11h11a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-5A2.5 2.5 0 0 1 6.500 11zM8 11V7a4 4 0 0 1 8 0v4",
  eclair: "M13 2 4 14h7l-1 8 9-12h-7z",
  piece: "M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0M15 8.5c-.7-.9-1.7-1.3-3-1.3-1.8 0-3 .9-3 2.3 0 3.3 6 1.7 6 5 0 1.4-1.2 2.3-3 2.3-1.3 0-2.4-.5-3-1.400M12 5.500v13",
  cle: "m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4M21 2l-9.6 9.6M2 15.500a5.500 5.500 0 1 0 11 0a5.500 5.500 0 1 0-11 0",
  role: "M5.5 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M2.5 20a6.5 6.5 0 0 1 13 0M17 11l1.5 1.5L22 9",
  boucle: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
  branche: "M3.5 5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M3.5 19a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M15.5 8a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M6 7.5v9M18 10.5c0 4-6 3-11 6",
  mesure: "M12 14l4-5M4.5 19a9.5 9.5 0 1 1 15 0",
  conversations: "M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z",
} as const;
export type NomPicto = keyof typeof PICTOS;

export function Picto({ nom, className = "", taille }: { nom: NomPicto; className?: string; taille?: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`atv-ico ${className}`} style={taille ? { width: taille, height: taille } : undefined}>
      <path d={PICTOS[nom]} />
    </svg>
  );
}

export type TonAgent = "ok" | "accent" | "muted";
const COULEUR: Record<TonAgent, string> = { ok: "var(--ok)", accent: "var(--accent)", muted: "var(--muted)" };

/** `n` segments autour d'un cercle : un seul fait un cercle plein. */
export function Segments({ n, rayon, epais, trait }: { n: number; rayon: number; epais: number; trait: (k: number) => { stroke: string; opacity?: number; className?: string } }) {
  return (
    <>
      {Array.from({ length: n }, (_, k) => {
        const t = trait(k);
        const p = { stroke: t.stroke, opacity: t.opacity, className: t.className, strokeWidth: epais };
        return n === 1 ? <circle key={k} cx="50" cy="50" r={rayon} {...p} /> : <path key={k} d={arc(k, n, rayon)} strokeLinecap="round" {...p} />;
      })}
    </>
  );
}

/** L'agent et ses étapes : un segment par étape de son parcours, de la couleur de son état ; sans parcours, un cercle plein. */
export function Avatar({ nom, ton, parcours, taille = 44, anneau = true }: { nom: string; ton: TonAgent; parcours: HarnaisParcours | null | undefined; taille?: number; anneau?: boolean }) {
  const e = etapesVues(parcours);
  const d = anneau ? taille * 0.76 : taille;
  const sigle = nom === nom.toUpperCase() && nom.length <= 3;
  const couleur = COULEUR[ton];
  return (
    <span className="atv-av" aria-hidden style={{ width: taille, height: taille, "--h": teinte(nom) } as CSSProperties}>
      {anneau && (
        <svg viewBox="0 0 100 100">
          {e && e.faites < e.total ? (
            <Segments n={e.total} rayon={46} epais={taille < 34 ? 6 : 5} trait={(k) => (k < e.faites ? { stroke: couleur } : k === e.faites ? { stroke: couleur, opacity: 0.5, className: ton === "ok" ? "atv-vit" : undefined } : { stroke: "var(--piste)" })} />
          ) : (
            <Segments n={1} rayon={46} epais={taille < 34 ? 6 : 5} trait={() => ({ stroke: ton === "muted" ? "var(--piste)" : couleur })} />
          )}
        </svg>
      )}
      <i style={{ width: d, height: d, fontSize: d * (sigle && nom.length > 2 ? 0.31 : 0.4) }}>{sigle ? nom : nom.charAt(0).toUpperCase()}</i>
    </span>
  );
}

/** Les étapes en barrettes. */
export function Etapes({ parcours }: { parcours: HarnaisParcours | null | undefined }) {
  const e = etapesVues(parcours);
  return (
    <span className="atv-pas" aria-hidden>
      {Array.from({ length: e?.total ?? 1 }, (_, k) => (
        <span key={k} className={!e ? "" : k < e.faites ? "f" : k === e.faites ? "c" : ""} />
      ))}
    </span>
  );
}

/** Le contexte pris par sa dernière conversation, sur le plafond de l'agent ; inconnu : le mot, jamais 0. */
export function JaugeContexte({ nom, contexte, plafond }: { nom: string; contexte: AgentRegle["contexte"]; plafond: number | null }) {
  const j = jauge(contexte, plafond);
  if (!j) return <span className="atv-jau">{PAS_MESURE}</span>;
  return (
    <span className="atv-jau">
      <span className="atv-piste" role="progressbar" aria-label={`Contexte de ${nom}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(j.pct)}>
        <i style={{ width: `${Math.max(j.pct, 2)}%`, background: `var(--${j.ton})` }} />
      </span>
      <span className="num">
        <b>{ditJetons(j.utilises)}</b> sur {ditJetons(j.sur)}
      </span>
    </span>
  );
}
