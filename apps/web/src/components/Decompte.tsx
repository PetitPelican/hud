// Le temps qui reste avant qu'une question se mette de côté : un anneau qui se vide, puis « m:ss ».
import { useEffect, useState } from "react";
import { attend, decompte } from "../lib/questions.ts";
import type { Ask } from "../lib/timeline.ts";

/** L'heure, relue chaque seconde tant qu'on en a besoin. */
export function useHeure(active: boolean): number {
  const [heure, setHeure] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setHeure(Date.now());
    const t = setInterval(() => setHeure(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return heure;
}

/** Rien à l'écran quand il n'y a rien à décompter : délai à zéro, question de côté, heure pas connue. */
export function Decompte({ a, avant }: { a: Ask; avant?: string }) {
  const d = decompte(a, useHeure(attend(a) && Boolean(a.deferAfterMs)));
  if (!d) return null;
  return (
    <span data-decompte className={`flex shrink-0 items-center gap-1.5 text-xs tabular-nums ${avant ? "text-muted" : "text-accent-text"}`}>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" strokeWidth="2" aria-hidden className="-rotate-90">
        <circle cx="7" cy="7" r="5.5" stroke="var(--line)" />
        <circle cx="7" cy="7" r="5.5" stroke="var(--accent)" strokeLinecap="round" pathLength="100" strokeDasharray={`${d.part} 100`} />
      </svg>
      {avant && <span className="max-sm:sr-only">{avant}</span>}
      <b className="font-normal text-accent-text">{d.texte}</b>
    </span>
  );
}
