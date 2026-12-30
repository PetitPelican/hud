// La liste des mots à ne jamais envoyer, sur la page Sauvegarde : sa ligne sous la liste, et de quoi l'écrire, ouvert
// dans le bandeau. Les mots ne
// sont lus qu'à l'ouverture de la saisie et oubliés à sa fermeture : rien ne les montre sans un geste.
import { useCallback, useEffect, useId, useState } from "react";
import type { MentionsEtat } from "../../../../packages/protocol/src/mentions.ts";
import { bilanSaisie, motsDits } from "../lib/mentions-dit.ts";
import { enregistrerMentions, lireEtatMentions, lireTexteMentions, RefusMentions, relireInventaire } from "../lib/mentions.ts";
import { useStore } from "../lib/store.ts";
import { DISCRET, PLEIN } from "./AtelierBase.tsx";

const LARGE = " max-md:w-full";

/** L'état de la liste du poste montré ; relu quand la fenêtre revient devant : elle peut changer ailleurs. */
export function useMentions() {
  const hote = useStore((s) => s.activeHostId);
  const [etat, setEtat] = useState<MentionsEtat | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const relire = useCallback(async () => {
    // La liste d'un poste distant ne se demande pas : elle reste chez lui.
    if (hote) return;
    try {
      const e = await lireEtatMentions();
      if (useStore.getState().activeHostId !== hote) return;
      setEtat(e);
      setErreur(null);
    } catch (e) {
      if (useStore.getState().activeHostId === hote) setErreur((e as Error).message);
    }
  }, [hote]);
  useEffect(() => {
    setEtat(null);
    void relire();
    const revient = () => void relire();
    window.addEventListener("focus", revient);
    return () => window.removeEventListener("focus", revient);
  }, [relire]);
  return { etat, erreur, relire, poser: setEtat };
}

type Saisie = {
  /** Ce que la personne écrit, et la liste telle qu'elle l'a ouverte. */
  texte: string;
  initial: string;
  version: string;
  /** La liste du poste quand elle a changé pendant la saisie. */
  autre: { texte: string; version: string } | null;
};

/** La saisie de la liste : ce qui s'ouvre, s'enregistre et se referme, d'où qu'on l'ouvre. */
export function useSaisieMentions(mentions: ReturnType<typeof useMentions>) {
  const { relire, poser } = mentions;
  const hote = useStore((s) => s.activeHostId);
  const [saisie, setSaisie] = useState<Saisie | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  useEffect(() => {
    setSaisie(null);
    setRefus(null);
  }, [hote]);

  const fermer = () => {
    setSaisie(null);
    setRefus(null);
    void relire();
  };
  const ouvrir = async () => {
    setOccupe(true);
    setRefus(null);
    try {
      const l = await lireTexteMentions();
      setSaisie({ texte: l.texte, initial: l.texte, version: l.version, autre: null });
    } catch (e) {
      setRefus((e as Error).message);
      await relire();
    }
    setOccupe(false);
  };
  const enregistrer = async () => {
    if (!saisie) return;
    setOccupe(true);
    setRefus(null);
    try {
      poser(await enregistrerMentions(saisie.texte, saisie.version));
      setSaisie(null);
      void relireInventaire().catch((e) => setRefus(`La liste est enregistrée, mais les agents n'ont pas pu être relus : ${(e as Error).message}`));
    } catch (e) {
      setRefus((e as Error).message);
      if (e instanceof RefusMentions && e.code === "conflit") {
        try {
          const autre = await lireTexteMentions();
          setSaisie((s) => s && { ...s, autre });
        } catch (e2) {
          setRefus((e2 as Error).message);
        }
      }
    }
    setOccupe(false);
  };

  return { saisie, setSaisie, occupe, refus, ouvrir, fermer, enregistrer };
}

/** La liste d'un poste distant ne se règle que chez lui. */
export function MentionsAilleurs() {
  const hote = useStore((s) => s.activeHostId);
  const nomPoste = useStore((s) => s.remoteHosts.find((h) => h.id === s.activeHostId)?.name);
  if (!hote) return null;
  return (
    <p data-mentions="ailleurs" className="sv-s">
      Mots à ne jamais envoyer. La liste se règle sur {nomPoste ?? "ce poste"}, depuis son propre écran : elle n'en sort pas.
    </p>
  );
}

export function MarqueInvisible({ etat }: { etat: MentionsEtat | null }) {
  return etat?.marque ? <p className="sv-s text-bad">Le fichier commence par un signe invisible : sa première ligne n'est pas reconnue. Ouvre la liste et enregistre-la pour corriger.</p> : null;
}

/** La liste en une ligne : combien de mots, ou pourquoi elle bloque, et de quoi l'ouvrir. */
export function LigneMentions({ mentions, s }: { mentions: ReturnType<typeof useMentions>; s: ReturnType<typeof useSaisieMentions> }) {
  const { etat, erreur, relire } = mentions;
  const hote = useStore((x) => x.activeHostId);
  if (hote || (!etat && !erreur)) return null;
  const bloque = etat !== null && etat.etat !== "ok";
  const titre = !etat
    ? "Mots à ne jamais envoyer"
    : etat.etat === "ok"
      ? `${motsDits(etat.mots)} à ne jamais envoyer`
      : etat.etat === "illisible"
        ? "La liste des mots à ne jamais envoyer ne se lit pas"
        : etat.etat === "vide"
          ? "La liste des mots à ne jamais envoyer est vide"
          : "Pas encore de liste de mots à ne jamais envoyer";
  const phrase = !etat
    ? `Son état n'a pas pu être lu : ${erreur}`
    : etat.etat === "ok"
      ? "Un fichier qui en contient un reste sur ce poste."
      : etat.etat === "illisible"
        ? `L'envoi est bloqué : ${etat.raison}. HUD ne l'écrase pas : corrige ou supprime ce fichier sur le poste (.claude/harnais-sauvegarde-mentions, dans ton dossier personnel).`
        : "L'envoi est bloqué : sans elle, rien ne vérifie que ce qui part est sans risque. Écris les mots qui ne doivent jamais sortir de ce poste, comme des noms de clients, d'employeurs ou de projets.";
  return (
    <div data-mentions={etat?.etat ?? "inconnu"} className={`sv-mots ${bloque ? "am" : ""}`}>
      <div className="atv-txt" role="status">
        <h3>{titre}</h3>
        <p>{phrase}</p>
      </div>
      {!etat || etat.etat === "illisible" ? (
        <button type="button" onClick={() => void relire()} className={DISCRET}>
          Relire
        </button>
      ) : (
        <button type="button" data-mentions-ouvrir disabled={s.occupe} onClick={() => void s.ouvrir()} className={DISCRET}>
          {etat.etat === "ok" ? "Voir et changer" : "Écrire mes mots"}
        </button>
      )}
      <MarqueInvisible etat={etat} />
      {s.refus && (
        <p role="alert" className="sv-s text-bad">
          {s.refus}
        </p>
      )}
    </div>
  );
}

/** Le formulaire, ouvert dans le bandeau. */
export function FormulaireMentions({ s: { saisie, setSaisie, occupe, refus, fermer, enregistrer }, etat }: { s: ReturnType<typeof useSaisieMentions>; etat: MentionsEtat | null }) {
  const champ = useId();
  const bilan = saisie ? bilanSaisie(saisie.texte) : null;
  if (!saisie || !bilan) return null;
  return (
    <div data-mentions={etat?.etat ?? "inconnu"} className="sv-s">
      <form
        className="mt-1"
        onSubmit={(e) => {
          e.preventDefault();
          void enregistrer();
        }}
      >
        <label htmlFor={champ} className="block text-[13px] font-medium">
          Tes mots, un par ligne
        </label>
        <p id={`${champ}-aide`} className="text-[13px] text-muted">
          Majuscules ou minuscules, peu importe ; les accents comptent. Seul le mot entier est reconnu : « Acme » ne retient pas « Acmee ». Une ligne qui commence par # est une note.
        </p>
        {/* Sans correcteur : certains navigateurs envoient le texte à corriger hors du poste. */}
        <textarea
          id={champ}
          aria-describedby={`${champ}-aide`}
          autoFocus
          rows={8}
          value={saisie.texte}
          onChange={(e) => setSaisie({ ...saisie, texte: e.target.value })}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          className="mt-2 block max-h-80 w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[13px] leading-[1.7] max-md:text-base"
        />
        <p className="mt-1.5 text-[13px] text-muted" role="status">
          {bilan.mots ? `${motsDits(bilan.mots)}.` : "Il faut au moins un mot : avec une liste vide, le paquet refuse tout envoi."}
          {bilan.courts > 0 && ` ${bilan.courts > 1 ? `${bilan.courts} sont très courts` : "1 est très court"} : tout fichier où il apparaît seul restera sur ce poste.`}
        </p>
        {saisie.autre && (
          <div className="mt-2 rounded-lg border border-line px-3 py-2">
            <p className="text-[13px] font-medium">La liste qui est sur ce poste :</p>
            <pre className="max-h-40 overflow-y-auto font-mono text-[12px] leading-[1.7] whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{saisie.autre.texte || "(plus de liste)"}</pre>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => setSaisie({ texte: saisie.autre!.texte, initial: saisie.autre!.texte, version: saisie.autre!.version, autre: null })} className={DISCRET}>
                Repartir de celle-ci
              </button>
              <button type="button" onClick={() => setSaisie({ ...saisie, version: saisie.autre!.version, autre: null })} className={DISCRET}>
                Garder ma saisie
              </button>
            </div>
          </div>
        )}
        {refus && (
          <p role="alert" className="mt-2 text-[13px] text-bad [overflow-wrap:anywhere]">
            {refus}
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2 max-md:flex-col-reverse">
          <button type="button" disabled={occupe} onClick={fermer} className={DISCRET + LARGE}>
            {saisie.texte === saisie.initial ? "Fermer" : "Annuler"}
          </button>
          <button type="submit" disabled={occupe || !bilan.mots || saisie.autre !== null || (saisie.texte === saisie.initial && !etat?.marque)} className={PLEIN + LARGE}>
            {occupe ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>
    </div>
  );
}
