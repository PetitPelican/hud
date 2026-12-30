// Le « n » de l'aide : la première lettre du mot HUD retournée, avec son point, dans le logo choisi.
import { useId } from "react";
import { MOT, trait } from "../../lib/logo.ts";
import { useStore } from "../../lib/store.ts";

export function LettreN({ taille = 18, pense = false, gris = false }: { taille?: number; pense?: boolean; gris?: boolean }) {
  const logo = useStore((s) => s.logo);
  const id = useId();
  const t = trait(logo, taille);
  const couleur = gris ? "var(--muted)" : "var(--accent)";
  return (
    <svg className={`ad-n ${pense ? "pense" : ""}`} data-n={pense ? "pense" : gris ? "gris" : "repos"} width={(taille * 60) / 79} height={taille} viewBox="0 -18 60 79" aria-hidden>
      <mask id={id} maskUnits="userSpaceOnUse" x={-20} y={-20} width={100} height={100}>
        <path d={t.plein} stroke="#fff" strokeWidth={t.epaisseur} fill="none" />
        <path d={t.creux} stroke="#000" strokeWidth={t.retrait} fill="none" />
      </mask>
      <g transform="rotate(180 30 30)">
        <rect x={-20} y={-20} width={100} height={100} fill={couleur} mask={`url(#${id})`} />
        {pense && <path className="ad-court" d={t.plein} fill="none" />}
      </g>
      <circle cx={t.point} cy={MOT.point.cy} r={MOT.point.r + 1} fill={couleur} />
    </svg>
  );
}
