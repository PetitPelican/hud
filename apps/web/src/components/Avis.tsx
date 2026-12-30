// Les boutons « Retoucher » et « Valider », sur la carte et au pied de l'aperçu (Designer, 30/12) : un même brouillon.
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { create } from "zustand";
import { aJuger, messageAvis, montres, type Etat, type Montre } from "../lib/avis.ts";
import { envoiClavier } from "../lib/comfort.ts";
import { useStore } from "../lib/store.ts";
import type { Item, Queued } from "../lib/timeline.ts";
import { D, Trait } from "./Pictos.tsx";

type Brouillon = { etat?: Etat; mot: string; ouvert: boolean };
const VIDE: Brouillon = { mot: "", ouvert: false };
/** Les avis pas encore envoyés, par session et par version montrée. */
const useBrouillons = create<{ b: Record<string, Brouillon> }>(() => ({ b: {} }));
const cleDe = (sid: string, m: Montre) => `${sid}|${m.montre}`;
const poser = (cle: string, patch: Partial<Brouillon>) => useBrouillons.setState((s) => ({ b: { ...s.b, [cle]: { ...VIDE, ...s.b[cle], ...patch } } }));
const oublier = (cles: string[]) => useBrouillons.setState((s) => ({ b: Object.fromEntries(Object.entries(s.b).filter(([k]) => !cles.includes(k))) }));

const RIEN: ReadonlyMap<string, Montre> = new Map();
/** Ce que la session a montré, pour chaque carte du fil. */
export const Montres = createContext<ReadonlyMap<string, Montre>>(RIEN);

export function useMontres(sid: string | null, items: Item[], queued: Queued[]): ReadonlyMap<string, Montre> {
  const cwd = useStore((s) => (sid ? s.sessions[sid]?.cwd : undefined));
  // Sans réseau, le message attend ici : son avis est donné quand même.
  const partis = useStore((s) => JSON.stringify(s.envois.filter((e) => e.sessionId === sid && e.host === s.activeHostId && !e.refused).map((e) => e.text)));
  return useMemo(() => (sid ? montres(items, [...queued.filter((q) => !q.from).map((q) => q.text), ...(JSON.parse(partis) as string[])], cwd) : RIEN), [sid, items, queued, partis, cwd]);
}

/** La version dont la carte du fil prend la main une fois l'avis parti : la ligne d'envoi, elle, disparaît. */
let aViser = "";

async function envoyer(sid: string, avis: { m: Montre; etat: Etat; mot: string }[], tous: ReadonlyMap<string, Montre>): Promise<boolean> {
  // Le message part à la session ouverte : la seule dont le fil porte ces boutons.
  if (useStore.getState().activeId !== sid || !(await useStore.getState().send(messageAvis(avis, tous.values())))) return false;
  oublier(avis.map((a) => cleDe(sid, a.m)));
  return true;
}

const BOUTON = "inline-flex h-8 shrink-0 items-center justify-center gap-[7px] rounded-full px-[13px] text-meta whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-live disabled:opacity-45 doigt:h-11 doigt:text-sm";
const CERNE = `${BOUTON} bg-surface text-ink inset-ring inset-ring-line hover:inset-ring-ink/22`;
const PLEIN = `${BOUTON} bg-ink font-medium text-bg`;
const NU = `${BOUTON} text-muted hover:text-ink`;
const Dit = ({ ok, children }: { ok: boolean; children: ReactNode }) => (
  <span role="status" tabIndex={-1} data-avis={ok ? "ok" : "non"} className="inline-flex items-center gap-[7px] rounded-full text-meta font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-live doigt:mr-auto doigt:pl-1.5 doigt:text-sm">
    {ok && <Trait d={D.ok} taille={14} trait={2} className="text-live" />}
    {children}
  </span>
);

/** Les gestes et le champ d'une version montrée ; `null` quand elle n'a rien à demander. À poser où l'écran les veut. */
export function useAvis(m: Montre | null | undefined, sid: string | null, tous: ReadonlyMap<string, Montre>): { gestes: ReactNode; mot: ReactNode } | null {
  const cle = m && sid ? cleDe(sid, m) : "";
  const b = useBrouillons((s) => s.b[cle]) ?? VIDE;
  const zone = useRef<HTMLSpanElement>(null);
  const champ = useRef<HTMLTextAreaElement>(null);
  /** Le geste vient d'ici, pas de l'autre endroit qui montre le même : la main y reste. */
  const ici = useRef(false);
  const ctrlEnter = useStore((s) => s.ctrlEnter);
  useEffect(() => {
    if (aViser === cle && m?.avis && zone.current?.closest("[data-fil]")) ((aViser = ""), (ici.current = true));
    if (!ici.current) return;
    // Parti, l'avis l'emporte sur le champ encore ouvert : la main va à ce qui se voit.
    const cible = b.ouvert && !m?.avis ? champ.current : (zone.current?.querySelector<HTMLElement>("button") ?? zone.current?.querySelector<HTMLElement>("[tabindex]"));
    if (!cible) return;
    ici.current = false;
    cible.focus();
    // Une retouche reprise se continue : le curseur à la fin, pas devant le texte.
    if (cible instanceof HTMLTextAreaElement) cible.setSelectionRange(cible.value.length, cible.value.length);
  }, [cle, b.ouvert, b.etat, m?.avis]);
  if (!m || !sid) return null;
  const seul = aJuger(tous.values(), m.reponse).length <= 1;
  const donner = (etat: Etat) => {
    ici.current = true;
    if (seul) void envoyer(sid, [{ m, etat, mot: b.mot }], tous);
    else poser(cle, { etat, ouvert: false });
  };
  const ouvrir = () => ((ici.current = true), poser(cle, { ouvert: true, etat: undefined }));
  const fermer = () => ((ici.current = true), poser(cle, { ouvert: false }));
  const plein = b.mot.trim() !== "";
  const gestes = m.avis ? (
    <Dit ok={m.avis === "ok"}>{m.avis === "ok" ? "Validé" : "Retouche demandée"}</Dit>
  ) : b.ouvert ? null : b.etat ? (
    <>
      <Dit ok={b.etat === "ok"}>{b.etat === "ok" ? "Validé" : "À retoucher"}</Dit>
      <button type="button" className={NU} aria-label={b.etat === "ok" ? `Annuler l'avis sur ${m.nom}` : `Modifier la retouche de ${m.nom}`} onClick={b.etat === "ok" ? () => ((ici.current = true), poser(cle, { etat: undefined })) : ouvrir}>
        {b.etat === "ok" ? "Annuler" : "Modifier"}
      </button>
    </>
  ) : (
    <>
      <button type="button" className={`${CERNE} doigt:flex-1`} aria-label={`Retoucher ${m.nom}`} onClick={ouvrir}>
        Retoucher
      </button>
      <button type="button" className={`${CERNE} doigt:flex-1`} aria-label={`Valider ${m.nom}`} onClick={() => donner("ok")}>
        <Trait d={D.ok} taille={14} trait={2} />
        Valider
      </button>
    </>
  );
  return {
    gestes: gestes && (
      <span ref={zone} className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
        {gestes}
      </span>
    ),
    mot:
      b.ouvert && !m.avis ? (
        <form
          // Au doigt comme dans une carte étroite, le champ prend toute la ligne et les boutons passent dessous.
          className="flex w-full items-end gap-2 doigt:flex-wrap doigt:justify-end @max-[430px]:flex-wrap @max-[430px]:justify-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (plein) donner("non");
          }}
          onKeyDown={(e) => {
            // Depuis le champ comme depuis ses boutons : Échap referme la retouche, pas l'aperçu autour.
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            fermer();
          }}
        >
          <textarea
            ref={champ}
            rows={2}
            value={b.mot}
            maxLength={4000}
            onChange={(e) => poser(cle, { mot: e.target.value })}
            onKeyDown={(e) => {
              // Les touches de la saisie : Entrée envoie (ou Ctrl+Entrée, au réglage) ; au doigt, le bouton envoie.
              const envoi = envoiClavier(e, { ctrlEnterSend: ctrlEnter, ready: plein, attendAccord: false });
              if (!envoi || e.nativeEvent.isComposing || window.matchMedia("(pointer: coarse)").matches) return;
              e.preventDefault();
              if (plein) donner("non");
            }}
            aria-label={`Ce qu'il faut retoucher sur ${m.nom}`}
            placeholder="Dis ce qu'il faut retoucher"
            className="min-w-0 flex-1 resize-none rounded-[11px] bg-surface px-3 py-2 text-sm text-ink outline-none inset-ring inset-ring-line placeholder:text-muted focus:inset-ring-muted doigt:basis-full doigt:text-base @max-[430px]:basis-full"
          />
          <button type="button" className={NU} onClick={fermer}>
            Annuler
          </button>
          <button type="submit" className={PLEIN} disabled={!plein}>
            {seul ? "Envoyer" : "Ajouter"}
          </button>
        </form>
      ) : null,
  };
}

/**
 * Sous la dernière carte d'une réponse : les avis donnés partent en un seul message, l'agent n'est réveillé qu'une fois.
 * `apercu` : la même ligne au pied de l'aperçu, quand il couvre le fil ; `parti` l'y referme.
 */
export function EnvoiAvis({ sid, reponse, apercu }: { sid: string; reponse: string; apercu?: { tous: ReadonlyMap<string, Montre>; parti: () => void } }) {
  const duFil = useContext(Montres);
  const tous = apercu?.tous ?? duFil;
  const b = useBrouillons((s) => s.b);
  const l = aJuger(tous.values(), reponse).map((m) => ({ m, ...(b[cleDe(sid, m)] ?? VIDE) }));
  const prets = l.flatMap((x) => (x.etat ? [{ m: x.m, etat: x.etat, mot: x.mot }] : []));
  if (!prets.length || l.some((x) => x.ouvert)) return null;
  return (
    <div className={`flex min-h-9 items-center gap-3 text-meta ${apercu ? "w-full pl-1.5 md:hidden" : "pr-1 pl-[18px]"}`}>
      <span role="status" className="text-muted">{prets.length < l.length ? `${prets.length} avis sur ${l.length}${apercu ? ", pas encore envoyé" : ""}${apercu && prets.length > 1 ? "s" : ""}` : "Tes avis sont prêts"}</span>
      <button
        type="button"
        className={`${PLEIN} ml-auto`}
        onClick={() => {
          aViser = cleDe(sid, prets.at(-1)!.m);
          void envoyer(sid, prets, tous).then((ok) => ok && apercu?.parti());
        }}
      >
        {prets.length > 1 ? "Envoyer mes avis" : "Envoyer mon avis"}
      </button>
    </div>
  );
}
