// Une animation par famille de gestes, les mêmes que sur iPhone, une seule à la fois : l'invite pour une commande, les
// lignes pour une lecture, la loupe, le globe pour le web, le logo de HUD pour le reste, l'orbite violette quand seul un
// programme tourne en fond. Le geste exact se lit en mots. Une page servie ne bouge pas (choix de l'humain, 30/12).
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { HudLoader } from "./HudLoader.tsx";

export type Activity = NonNullable<SessionSummary["doing"]> | "task" | "serve";

export const VERB: Record<Activity, string> = {
  think: "Réfléchit",
  write: "Rédige",
  execute: "Lance une commande",
  read: "Lit",
  search: "Cherche",
  edit: "Modifie",
  fetch: "Consulte le web",
  task: "Tâche de fond",
  serve: "Page servie",
};

// Un méridien de la face visible, d'un bord du globe à l'autre (mêmes courbes que sur iPhone).
const MERIDIENS = [-90, -60, -30, 0, 30, 60, 90].map((a) => {
  const x = +(9 + 9.33 * Math.sin((a * Math.PI) / 180)).toFixed(2);
  return `M9 2C${x} 2 ${x} 16 9 16`;
});

const DESSINS = { execute: "commande", read: "lecture", search: "loupe", fetch: "globe" } as const;

function AuTravail({ kind, size, mots, fixe, halo }: { kind: Activity; size: number; mots: string; fixe: boolean; halo: boolean }) {
  const signe = kind in DESSINS ? DESSINS[kind as keyof typeof DESSINS] : "logo";
  // Le globe s'anime dans le dessin lui-même : la règle CSS « sans mouvement » ne l'arrête pas, on le fait ici.
  const tourne = !fixe && !(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  return (
    <span role="img" aria-label={mots} title={mots} className="inline-flex shrink-0">
      {signe === "logo" ? (
        <HudLoader size={size} fixe={fixe} halo={halo} />
      ) : (
        <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden className={`${fixe ? "" : `act-${signe}`} ${signe === "globe" ? "text-live" : "text-signe"}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          {signe === "commande" && (
            <>
              <path d="M3 5l4.5 4L3 13" />
              <path className="cursor" d="M9.5 13H15" />
            </>
          )}
          {signe === "lecture" && [5, 9, 13].map((y, i) => <path key={y} d={`M3 ${y}H${i === 2 ? 11 : 15}`} />)}
          {signe === "loupe" && (
            <g>
              <circle cx="7.5" cy="7.5" r="4" />
              <path d="M10.4 10.4l2.5 2.5" />
            </g>
          )}
          {signe === "globe" && (
            <>
              <circle cx="9" cy="9" r="7" fill="currentColor" fillOpacity="0.18" />
              <g strokeWidth="1.1">
                <path d="M2 9h14" />
                {[0, 1].map((i) => (
                  <path key={i} d={MERIDIENS[i === 0 ? 3 : 1]}>
                    {tourne && <animate attributeName="d" dur="1.8s" begin={`${-0.9 * i}s`} repeatCount="indefinite" values={MERIDIENS.join(";")} />}
                  </path>
                ))}
              </g>
            </>
          )}
        </svg>
      )}
    </span>
  );
}

export function ActivityGlyph({ kind, size = 14, fixe = false, halo = true, suite = "" }: { kind: Activity; size?: number; fixe?: boolean; halo?: boolean; suite?: string }) {
  const mots = VERB[kind] + suite;
  if (kind !== "task" && kind !== "serve") return <AuTravail kind={kind} size={size} mots={mots} fixe={fixe} halo={halo} />;
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" role="img" aria-label={mots} className={`shrink-0 ${kind === "task" ? "text-task" : "text-ok"} ${kind === "task" && !fixe ? "act-task" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.6">
      <title>{mots}</title>
      <circle cx="9" cy="9" r={kind === "task" ? 7 : 6.2} strokeOpacity={kind === "task" ? 0.3 : 0.45} />
      <circle cx="9" cy="9" r="2.6" fill="currentColor" stroke="none" />
      {kind === "task" && <circle className="moon" cx="9" cy="2" r="2.1" fill="currentColor" stroke="none" />}
    </svg>
  );
}
