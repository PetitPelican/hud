// Les courbes d'effort des modèles (forme de Designer du 30/12) : la qualité en hauteur, la valeur qui monte vers
// la droite, les efforts d'un modèle reliés. Un point choisi montre sa bande de qualité et ses équivalents.
// Ici aussi les trois repères de tête et la bulle au survol. Rien que des chiffres sourcés.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import type { BenchmarkEntry } from "../lib/store.ts";
import { AXES, courbes, dollars, graduation, meilleurs, nomEffort, note, type AxeCarte } from "../lib/carte-modeles.ts";
import { PRES } from "../lib/comparer-modeles.ts";
import { NOMS_SERVICE } from "../lib/reglage-defaut.ts";
import { Picto, type NomPicto } from "./AtelierVisuel.tsx";

export const SERIE: Record<BenchmarkEntry["provider"], string> = { claude: "var(--s1)", antigravity: "var(--s2)", opencode: "var(--s3)" };

export const prixTache = (v: number | null): string => (v === null ? "prix non mesuré" : `${dollars(v)} la tâche`);
export const vitesse = (v: number | null): string => (v === null ? "vitesse non mesurée" : AXES.speed.fmt(v));
/** Ce qu'un point dit à qui ne le voit pas. */
export const ditPoint = (e: BenchmarkEntry): string => `${e.model}, ${nomEffort(e.effort)}, qualité ${note(e.aaIndex!)}, ${prixTache(e.costPerTaskUsd)}, ${vitesse(e.speedTps)}`;

/** La bulle d'un point : au survol comme au clavier ; Échap la referme. Elle redit le nom du point, déjà lu. */
export function useBulle() {
  const [vu, setVu] = useState<{ e: BenchmarkEntry; r: DOMRect } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !vu) return;
    const { r } = vu;
    el.style.left = `${Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, r.x + r.width / 2 - el.offsetWidth / 2))}px`;
    el.style.top = `${r.y > 80 ? r.y - el.offsetHeight - 6 : r.bottom + 6}px`;
  }, [vu]);
  const cacher = () => setVu(null);
  const sur = (e: BenchmarkEntry) => ({
    onMouseEnter: (ev: MouseEvent) => setVu({ e, r: ev.currentTarget.getBoundingClientRect() }),
    onFocus: (ev: FocusEvent) => setVu({ e, r: ev.currentTarget.getBoundingClientRect() }),
    onMouseLeave: cacher,
    onBlur: cacher,
    onKeyDown: (ev: KeyboardEvent) => ev.key === "Escape" && cacher(),
  });
  const bulle =
    vu &&
    createPortal(
      <div ref={ref} aria-hidden className="pointer-events-none fixed z-[95] whitespace-nowrap rounded-[10px] border border-line bg-sel px-[11px] py-[7px] text-[13px] shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
        <b className="block font-semibold">
          {vu.e.model}, {nomEffort(vu.e.effort)}
        </b>
        <span className="text-muted">
          qualité {note(vu.e.aaIndex!)}, {prixTache(vu.e.costPerTaskUsd)}, {vitesse(vu.e.speedTps)}
        </span>
      </div>,
      document.body,
    );
  return { sur, cacher, bulle, modele: vu?.e.model ?? null };
}

/** Les trois repères en tête : un clic fait du point la référence. */
export function Meilleurs({ entries, choisir }: { entries: BenchmarkEntry[]; choisir: (e: BenchmarkEntry) => void }) {
  const m = meilleurs(entries);
  const cartes: { titre: string; picto: NomPicto; e: BenchmarkEntry | null; dit: (e: BenchmarkEntry) => string }[] = [
    { titre: "Le plus doué", picto: "etoile", e: m.doue, dit: (e) => `qualité ${note(e.aaIndex!)}` },
    { titre: "Le plus rapide", picto: "eclair", e: m.rapide, dit: (e) => AXES.speed.fmt(e.speedTps!) },
    { titre: "Le moins cher", picto: "piece", e: m.econome, dit: (e) => prixTache(e.costPerTaskUsd).replace("moins de 0,01 $ la tâche", "< 0,01 $") },
  ];
  return (
    <div className="atv-top">
      {cartes.map((c) => (
        <button key={c.titre} type="button" disabled={!c.e || c.e.aaIndex === null} onClick={() => c.e && choisir(c.e)} className="atv-ca">
          <span className="atv-pic">
            <Picto nom={c.picto} />
          </span>
          <span className="atv-repere">
            <span className="text-[13px] text-muted">{c.titre}</span>
            <b title={c.e?.model}>{c.e?.model ?? "Pas encore mesuré"}</b>
            {c.e && <span className="text-[13px] text-muted tabular-nums">{c.dit(c.e)}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function Courbes({ entries, toutes, axe, reference, equivalents, choisir }: {
  /** Les entrées qui passent les filtres. */
  entries: BenchmarkEntry[];
  /** Toutes les entrées, pour le meilleur coin. */
  toutes: BenchmarkEntry[];
  axe: AxeCarte;
  /** Le point choisi, `null` tant qu'aucun ne l'est ou qu'il est filtré. */
  reference: BenchmarkEntry | null;
  /** Les entrées équivalentes à la référence, elle comprise. */
  equivalents: ReadonlySet<string>;
  choisir: (e: BenchmarkEntry) => void;
}) {
  const boite = useRef<HTMLDivElement>(null);
  const [largeur, setLargeur] = useState(0);
  useLayoutEffect(() => {
    const el = boite.current;
    if (!el) return;
    setLargeur(el.clientWidth);
    const o = new ResizeObserver(() => setLargeur(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const { sur, cacher, bulle, modele } = useBulle();
  const c = courbes(entries, axe, largeur, toutes);
  const ax = AXES[axe];
  const services = (Object.keys(SERIE) as BenchmarkEntry["provider"][]).filter((s) => c?.modeles.some((m) => m.service === s));
  return (
    <>
      <div ref={boite}>
        {!c ? (
          <p className="py-8 text-center text-[13px] text-muted">{entries.length ? "Aucun modèle n'a cette mesure." : "Aucun modèle pour ces filtres."}</p>
        ) : (
          <svg className="g" viewBox={`0 0 ${c.W} ${c.H}`} role="group" aria-label={`Qualité selon : ${ax.label}. Un point par effort.`}>
            <g aria-hidden>
              {c.coin && <rect data-coin {...c.coin} fill="var(--coin)" />}
              {c.lignes.map((l) => (
                <g key={l.v}>
                  <path d={`M${c.gauche} ${l.y}H${c.droite}`} stroke="var(--line)" />
                  <text x={c.gauche - 8} y={l.y + 4} textAnchor="end">
                    {l.v}
                  </text>
                </g>
              ))}
              {reference && (
                <rect data-bande x={c.gauche} width={c.droite - c.gauche} y={c.Y(reference.aaIndex! + PRES)} height={c.Y(reference.aaIndex! - PRES) - c.Y(reference.aaIndex! + PRES)} fill="var(--bande)" />
              )}
              {c.reperes.map((r) => (
                <g key={r.v}>
                  <path d={`M${r.x} ${c.bas}v4`} stroke="var(--muted)" />
                  <text x={r.x} y={c.bas + 20} textAnchor="middle">
                    {graduation(r.v, axe)}
                  </text>
                </g>
              ))}
              <text x={c.gauche - 22} y={14}>
                Qualité
              </text>
              <text x={(c.gauche + c.droite) / 2} y={c.H - 4} textAnchor="middle">
                {ax.titre}
              </text>
            </g>
            {c.modeles.map((m) => (
              <g key={m.nom} data-modele={m.nom} opacity={modele && modele !== m.nom ? 0.22 : 1}>
                {m.points.length > 1 && <path d={`M${m.points.map((p) => `${p.x} ${p.y}`).join("L")}`} fill="none" stroke={SERIE[m.service]} strokeWidth="2" />}
                {m.points.map((p) => {
                  const vaut = equivalents.has(p.e.id);
                  return <circle key={p.e.id} aria-hidden cx={p.x} cy={p.y} r={vaut ? 7 : 5} fill={SERIE[m.service]} stroke={vaut ? "var(--ink)" : "var(--raised)"} strokeWidth="2" />;
                })}
                {m.points.map((p) => (
                  <circle
                    key={p.e.id}
                    className="pt"
                    data-point={p.e.id}
                    tabIndex={0}
                    role="button"
                    aria-label={ditPoint(p.e)}
                    aria-pressed={reference?.id === p.e.id}
                    cx={p.x}
                    cy={p.y}
                    r="12"
                    fill="transparent"
                    {...sur(p.e)}
                    onClick={() => (cacher(), choisir(p.e))}
                    onKeyDown={(ev) => {
                      if (ev.key === "Escape") return cacher();
                      if (ev.key !== "Enter" && ev.key !== " ") return;
                      ev.preventDefault();
                      cacher();
                      choisir(p.e);
                    }}
                  />
                ))}
              </g>
            ))}
            {c.front.length > 0 && (
              <path data-front aria-hidden d={`M${c.front.map((p) => `${p.x} ${p.y}`).join("L")}`} fill="none" stroke="var(--ink)" strokeWidth="2" strokeDasharray="0 6" strokeLinecap="round" pointerEvents="none" />
            )}
            {/* Les textes par-dessus tous les traits. */}
            {c.modeles.map((m) => (
              <g key={m.nom} aria-hidden opacity={modele && modele !== m.nom ? 0.22 : 1} pointerEvents="none">
                {m.etiquette && (
                  <text className="n" x={m.etiquette.x} y={m.etiquette.y}>
                    {m.nom}
                  </text>
                )}
                {m.points.map(
                  (p) =>
                    p.effort && (
                      <text key={p.e.id} data-effort x={p.effort.x} y={p.effort.y}>
                        {p.effort.texte}
                      </text>
                    ),
                )}
              </g>
            ))}
          </svg>
        )}
      </div>
      {services.length > 0 && (
        <ul className="atv-leg">
          {services.map((s) => (
            <li key={s}>
              <i aria-hidden style={{ background: SERIE[s] }} />
              {NOMS_SERVICE[s]}
            </li>
          ))}
          {c?.coin && (
            <li>
              <i aria-hidden className="coin" />
              Meilleur coin : {ax.coin}
            </li>
          )}
          {c && c.front.length > 0 && (
            <li>
              <svg aria-hidden width="20" height="4" className="mr-[7px] inline-block align-middle">
                <path d="M2 2H18" stroke="var(--ink)" strokeWidth="2" strokeDasharray="0 6" strokeLinecap="round" />
              </svg>
              Les meilleurs {ax.chaque}
            </li>
          )}
        </ul>
      )}
      {c && (
        <p className="mt-2.5 text-[13px] text-muted">
          Un trait relie les efforts d'un même modèle, du plus faible au plus fort. Touche un point pour voir ses équivalents.
          {c.muets.length > 0 && ` Sans nom sur la carte, faute de place : ${c.muets.join(", ")}.`}
          {c.sans.length > 0 && ` Sans cette mesure : ${c.sans.join(", ")}.`}
        </p>
      )}
      {bulle}
    </>
  );
}
