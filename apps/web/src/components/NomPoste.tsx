// Le nom d'un poste dans son bandeau : un double-clic le change sur place (l'humain, 31/12), comme le nom d'un agent.
// Le même nom se change aussi dans Réglages > Accès distant.
import { useRef, useState } from "react";
import { ICI } from "../lib/postes.ts";
import { useStore } from "../lib/store.ts";

export function NomPoste({ cle, nom }: { cle: string; nom: string }) {
  const [change, setChange] = useState(false);
  const annule = useRef(false);
  if (!change)
    return (
      <span onDoubleClick={() => ((annule.current = false), setChange(true))} title="Double-cliquer pour renommer" className="min-w-0 truncate select-none">
        {nom}
      </span>
    );
  const garder = async (saisi: string) => {
    setChange(false);
    const neuf = saisi.trim();
    // Vidé : celui-ci retrouve son nom d'origine, un poste distant garde le sien.
    if (annule.current || neuf === nom || (!neuf && cle !== ICI)) return;
    const st = useStore.getState();
    const r = cle === ICI ? await st.renommerIci(neuf) : await st.changerAcces(cle, { name: neuf }).then((x) => (x.ok ? null : x.error || "le nom n'a pas pu être changé"));
    if (r) st.set({ notice: r });
  };
  return (
    <input
      autoFocus
      defaultValue={nom}
      maxLength={60}
      aria-label="Nouveau nom du poste"
      onFocus={(e) => e.target.select()}
      onBlur={(e) => void garder(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          annule.current = true;
        }
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
      className="min-w-0 flex-1 rounded-md border border-muted/50 bg-bg px-1.5 text-[15px] leading-6 font-semibold text-ink outline-none max-md:text-base"
    />
  );
}
