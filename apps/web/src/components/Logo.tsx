// Le mot « HUD » du Designer, dessiné dans la page : il prend la couleur du
// logo selon le thème, et la version choisie dans les réglages.
import { useId } from "react";
import { LETTRES, MOT, trait, type Logo } from "../lib/logo.ts";

export function HudWord({ logo, height, className = "" }: { logo: Logo; height: number; className?: string }) {
  const id = useId(); // un masque par mot affiché : deux mots dans la page ne se le disputent pas
  const glowId = `${id}-lu`;
  const gradId = `${id}-gr`;
  const t = trait(logo, height);
  const lettre = <rect x={-20} y={-20} width={100} height={100} fill={`url(#${gradId})`} mask={`url(#${id})`} />;
  return (
    <svg
      role="img"
      aria-label="HUD"
      viewBox={MOT.viewBox}
      height={height}
      width={(height * MOT.largeur) / MOT.hauteur}
      style={{ filter: "var(--logo-glow)" }}
      className={`shrink-0 overflow-visible ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFC247" />
          <stop offset="55%" stopColor="#FF9B17" />
          <stop offset="100%" stopColor="#F27405" />
        </linearGradient>
        <filter id={glowId} x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="1.4" result="b" />
          <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 0.52 0 0 0  0 0 0.02 0 0  0 0 0 0.85 0" result="a" />
          <feMerge>
            <feMergeNode in="a" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <mask id={id} maskUnits="userSpaceOnUse" x={-20} y={-20} width={100} height={100}>
          <path d={t.plein} stroke="#fff" strokeWidth={t.epaisseur} fill="none" />
          <path d={t.creux} stroke="#000" strokeWidth={t.retrait} fill="none" />
        </mask>
      </defs>
      <g filter={`url(#${glowId})`}>
        {LETTRES.map((place) => (
          <g key={place} transform={place}>
            {lettre}
          </g>
        ))}
        <circle cx={t.point} cy={MOT.point.cy} r={MOT.point.r} fill="#FFB32E" />
      </g>
    </svg>
  );
}
