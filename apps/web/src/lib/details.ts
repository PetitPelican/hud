// Les gros détails d'un geste, laissés au journal par l'historique : lus au dépliage, une seule fois.
import { useEffect, useState } from "react";
import type { DetailsCoupes } from "../../../../packages/protocol/src/index.ts";
import { detailsOutil, type DetailsOutil } from "./store.ts";
import type { Tool } from "./timeline.ts";

/** `etat` : « pret » quand tout est là, « lecture » pendant la demande, « rate » si le service n'a pas répondu. */
export function useDetails(t: Tool, sid: string | null, ouvert: boolean): DetailsOutil & { etat: "pret" | "lecture" | "rate" } {
  const [lus, setLus] = useState<{ de: string; d: DetailsOutil } | "rate" | null>(null);
  const ou = t.coupe ? JSON.stringify(t.coupe) : "";
  const charge = lus && lus !== "rate" && lus.de === ou ? lus.d : null;
  useEffect(() => {
    if (!ouvert || !ou || !sid || charge) return;
    let vivant = true;
    void detailsOutil(sid, JSON.parse(ou) as DetailsCoupes).then((d) => vivant && setLus(d ? { de: ou, d } : "rate"));
    return () => {
      vivant = false;
    };
  }, [ouvert, ou, sid, charge]);
  return {
    input: t.coupe?.input ? charge?.input : t.input,
    output: t.coupe?.output ? charge?.output : t.output,
    diff: t.coupe?.diff ? charge?.diff : t.diff,
    etat: !t.coupe || charge ? "pret" : lus === "rate" ? "rate" : "lecture",
  };
}
