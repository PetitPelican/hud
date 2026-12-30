// La carte des modèles (forme de Designer) : la qualité en hauteur, et à droite toujours le meilleur côté. Un modèle
// ne montre que son effort le plus haut ; choisi, il trace sa courbe d'effort. Rien que des chiffres sourcés.
import { useEffect, useRef, useState } from "react";
import type { BenchmarkEntry } from "../lib/store.ts";
import { carteModeles, meilleurs, type AxeCarte } from "../lib/carte-modeles.ts";
import { Picto, type NomPicto } from "./AtelierVisuel.tsx";

export const SERIE: Record<BenchmarkEntry["provider"], string> = { claude: "var(--s1)", antigravity: "var(--s2)", opencode: "var(--s3)" };

const fr = (v: number, d: number) => v.toFixed(d).replace(".", ",");
export const AXES: Record<AxeCarte, { label: string; droite: string; fmt: (v: number) => string }> = {
  cost: { label: "Prix par tâche", droite: "Moins cher", fmt: (v) => `${fr(v, 2)} $` },
  speed: { label: "Vitesse", droite: "Plus rapide", fmt: (v) => `${Math.round(v)} tok/s` },
  price: { label: "Tarif", droite: "Moins cher", fmt: (v) => `${fr(v, v < 1 ? 2 : 0)} $` },
};

/** Les trois repères en tête : un clic choisit le modèle. */
export function Meilleurs({ entries, choisir }: { entries: BenchmarkEntry[]; choisir: (modele: string) => void }) {
  const m = meilleurs(entries);
  const cartes: { titre: string; picto: NomPicto; e: BenchmarkEntry | null; dit: (e: BenchmarkEntry) => string }[] = [
    { titre: "Le plus doué", picto: "etoile", e: m.doue, dit: (e) => `qualité ${fr(e.aaIndex!, e.aaIndex! % 1 ? 1 : 0)}` },
    { titre: "Le plus rapide", picto: "eclair", e: m.rapide, dit: (e) => AXES.speed.fmt(e.speedTps!) },
    { titre: "Le moins cher", picto: "piece", e: m.econome, dit: (e) => `${AXES.cost.fmt(e.costPerTaskUsd!)} la tâche` },
  ];
  return (
    <div className="atv-top">
      {cartes.map((c) => (
        <button key={c.titre} type="button" disabled={!c.e} onClick={() => c.e && choisir(c.e.model)} className="atv-ca">
          <span className="atv-pic">
            <Picto nom={c.picto} />
          </span>
          <span className="min-w-0">
            <span className="text-[13px] text-muted">{c.titre}</span>
            <b>{c.e?.model ?? "Pas encore mesuré"}</b>
            {c.e && <span className="text-[13px] text-muted tabular-nums">{c.dit(c.e)}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function Carte({ entries, axe, choisis, basculer }: { entries: BenchmarkEntry[]; axe: AxeCarte; choisis: string[]; basculer: (modele: string) => void }) {
  const boite = useRef<HTMLDivElement>(null);
  const [etroit, setEtroit] = useState(false);
  useEffect(() => {
    const el = boite.current;
    if (!el) return;
    const o = new ResizeObserver(() => setEtroit(el.clientWidth < 560));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const W = etroit ? 350 : 940;
  const H = etroit ? 330 : 380;
  const c = carteModeles(entries, axe, choisis, { largeur: W, hauteur: H });
  const ax = AXES[axe];
  return (
    <>
      <div ref={boite} className="atv-ca atv-gr">
        {!c ? (
          <p className="px-2 py-10 text-center text-[13px] text-muted">Aucun modèle n'a cette mesure.</p>
        ) : (
          <svg className="g" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Qualité de chaque modèle selon : ${ax.label}`}>
            {c.lignes.map((l) => (
              <g key={l.v}>
                <path d={`M${c.gauche} ${l.y}H${c.droite}`} stroke="var(--line)" />
                <text x={c.gauche - 9} y={l.y + 4} textAnchor="end">
                  {l.v}
                </text>
              </g>
            ))}
            {c.reperes.map((r) => (
              <text key={r.x} x={r.x} y={c.bas + 20} textAnchor="middle">
                {ax.fmt(r.v)}
              </text>
            ))}
            <text x={c.droite} y={H - 6} textAnchor="end">
              {ax.droite} vers la droite
            </text>
            <text x={c.gauche} y={H - 6}>
              Plus doué vers le haut
            </text>
            {c.modeles.map((m) => (
              <g key={m.nom} data-modele={m.nom} opacity={m.pale ? 0.3 : 1} onClick={() => basculer(m.nom)} className="cursor-pointer">
                {m.points.length > 1 && <path d={`M${m.points.map((p) => `${p.x} ${p.y}`).join("L")}`} fill="none" stroke={SERIE[m.service]} strokeWidth="2" />}
                {m.points.map((p, i) => (
                  <g key={p.id}>
                    <circle cx={p.x} cy={p.y} r="16" fill="transparent">
                      <title>{`${m.nom}${p.effort ? ` · ${p.effort}` : ""} · qualité ${p.qualite} · ${ax.fmt(p.v)}`}</title>
                    </circle>
                    <circle cx={p.x} cy={p.y} r={i === m.points.length - 1 ? 8 : 6} fill={SERIE[m.service]} stroke="var(--raised)" strokeWidth="2" pointerEvents="none" />
                    {i < m.points.length - 1 && p.effort && (
                      <text x={p.x - 9} y={p.y + 17} textAnchor="end">
                        {p.effort}
                      </text>
                    )}
                  </g>
                ))}
                {m.etiquette && !m.pale && (
                  <text className="n" x={m.etiquette.x} y={m.etiquette.y} textAnchor={m.etiquette.ancre}>
                    {m.nom}
                  </text>
                )}
              </g>
            ))}
          </svg>
        )}
      </div>
      <div className="atv-leg" role="group" aria-label="Modèles">
        {[...new Map(entries.map((e) => [e.model, e.provider]))].map(([nom, service]) => (
          <button key={nom} type="button" aria-pressed={choisis.includes(nom)} onClick={() => basculer(nom)}>
            <i style={{ background: SERIE[service] }} />
            {nom}
          </button>
        ))}
      </div>
      <p className="mt-3 text-[13px] text-muted">Chaque point est un modèle à son effort le plus haut. Choisis-en un pour voir sa courbe.{c?.sans.length ? ` Sans cette mesure : ${c.sans.join(", ")}.` : ""}</p>
    </>
  );
}
