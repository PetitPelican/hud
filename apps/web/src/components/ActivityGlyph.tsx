// Une animation par geste, les mêmes que sur iPhone : d'un coup d'œil, on sait ce que fait l'agent. La réflexion
// garde le logo de HUD ; le programme resté en fond a la sienne, en violet.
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
const MERIDIANS = [-90, -60, -30, 0, 30, 60, 90].map((a) => {
  const x = +(9 + 9.33 * Math.sin((a * Math.PI) / 180)).toFixed(2);
  return `M9 2C${x} 2 ${x} 16 9 16`;
});

export function ActivityGlyph({ kind, size = 14 }: { kind: Activity; size?: number }) {
  if (kind === "think") return <HudLoader size={size} />;
  // Le globe s'anime dans le dessin lui-même : la règle CSS « sans mouvement » ne l'arrête pas, on le fait ici.
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const color = kind === "task" ? "text-task" : kind === "serve" ? "text-ok" : kind === "fetch" ? "text-live" : "text-accent";
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" role="img" aria-label={VERB[kind]} className={`act act-${kind} shrink-0 ${color}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <title>{VERB[kind]}</title>
      {kind === "write" && [4, 9, 14].map((x) => <circle key={x} cx={x} cy="10" r="1.7" fill="currentColor" stroke="none" />)}
      {kind === "execute" && (
        <>
          <path d="M3 5l4.5 4L3 13" />
          <path className="cursor" d="M9.5 13H15" />
        </>
      )}
      {kind === "read" && [5, 9, 13].map((y, i) => <path key={y} d={`M3 ${y}H${i === 2 ? 11 : 15}`} />)}
      {kind === "search" && (
        <g>
          <circle cx="7.5" cy="7.5" r="4" />
          <path d="M10.4 10.4l2.5 2.5" />
        </g>
      )}
      {kind === "edit" && (
        <>
          <path className="pen" d="M3 12l6-8" strokeWidth="2.6" />
          <path d="M3 15h9" />
        </>
      )}
      {kind === "fetch" && (
        <>
          <circle cx="9" cy="9" r="7" fill="currentColor" fillOpacity="0.18" />
          <g strokeWidth="1.1">
            <path d="M2 9h14" />
            {[0, 1].map((i) => (
              <path key={i} d={MERIDIANS[i === 0 ? 3 : 1]}>
                {!still && <animate attributeName="d" dur="1.8s" begin={`${-0.9 * i}s`} repeatCount="indefinite" values={MERIDIANS.join(";")} />}
              </path>
            ))}
          </g>
        </>
      )}
      {kind === "task" && (
        <>
          <circle cx="9" cy="9" r="7" strokeOpacity="0.3" />
          <circle cx="9" cy="9" r="2.6" fill="currentColor" stroke="none" />
          <circle className="moon" cx="9" cy="2" r="2.1" fill="currentColor" stroke="none" />
        </>
      )}
      {kind === "serve" && (
        <>
          <circle className="wave" cx="9" cy="9" r="6.5" strokeWidth="1.4" strokeOpacity={still ? "0.45" : undefined} />
          <circle cx="9" cy="9" r="2.6" fill="currentColor" stroke="none" />
        </>
      )}
    </svg>
  );
}
