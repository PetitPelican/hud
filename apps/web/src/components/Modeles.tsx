// Benchmark des modèles Claude, Gemini et OpenCode Go, tous niveaux d'effort, d'après Artificial Analysis.
// Trois vues (forme de Designer du 30/12) : les courbes d'effort, les équivalents et le classement, sous les
// mêmes filtres. Rien que des chiffres sourcés : pas de commentaire.
import { useEffect, useMemo, useRef, useState } from "react";
import { PAGES } from "../lib/atelier.ts";
import { usePick, useStore, type BenchmarkEntry, type BenchmarksPayload } from "../lib/store.ts";
import { AXES, dollars, nomEffort, note, parModele, type AxeCarte } from "../lib/carte-modeles.ts";
import { AUCUN_FILTRE, basculer, depart, equivalents, filtre, fournisseurs, GAMMES, parPrix, passe, type Defaut, type Filtres, type Gamme } from "../lib/comparer-modeles.ts";
import { effortParDefaut, modeleParDefaut } from "../lib/reglage-defaut.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { DISCRET, PLEIN, Tete } from "./AtelierBase.tsx";
import { Courbes, Meilleurs, SERIE, vitesse } from "./ModelesCarte.tsx";
import { Equivalents, Phrase } from "./ModelesEquivalents.tsx";
import { Select } from "./Select.tsx";

type View = "courbes" | "equivalents" | "classement";

/** Sans clé, la page ne dit que ce qui manque et où le trouver. */
function CarteCle({ onSaved }: { onSaved: (d: BenchmarksPayload) => void }) {
  const { saveBenchmarkKey } = usePick("saveBenchmarkKey");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="mt-[22px] rounded-xl border border-line bg-raised p-5 max-md:p-4">
      <div className="flex items-center gap-x-5 gap-y-3 max-md:flex-col max-md:items-stretch">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">Il manque une clé pour comparer les modèles</h2>
          <p className="text-[13px] text-muted">Elle est gratuite. Les notes viennent du site Artificial Analysis.</p>
        </div>
        <a href="https://artificialanalysis.ai/data-api" target="_blank" rel="noopener noreferrer" className={PLEIN + " max-md:min-h-11"}>
          Obtenir la clé
        </a>
      </div>
      <form
        className="mt-4 flex items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          void saveBenchmarkKey(key).then((r) => {
            setBusy(false);
            if (!r.ok) return setError(r.error);
            setKey("");
            onSaved(r.data);
          });
        }}
      >
        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder="Colle la clé ici"
          aria-label="Clé Artificial Analysis"
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] placeholder:text-muted focus:border-muted/50 focus:outline-none max-md:text-base"
        />
        <button type="submit" disabled={busy || !key.trim()} className={DISCRET}>
          {busy ? "Vérification…" : "Enregistrer"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-bad">
          {error}
        </p>
      )}
    </section>
  );
}

function Classement({ entries }: { entries: BenchmarkEntry[] }) {
  const lignes = [...entries].sort((a, b) => (b.aaIndex ?? 0) - (a.aaIndex ?? 0) || parPrix(a, b));
  if (!lignes.length) return <p className="py-8 text-center text-[13px] text-muted">Aucun modèle pour ces filtres.</p>;
  return (
    <table className="atv-cl">
      <thead>
        <tr>
          <th scope="col">Modèle</th>
          <th scope="col">Effort</th>
          <th scope="col">Qualité</th>
          <th scope="col">Prix par tâche</th>
          <th scope="col" className="vi">
            Vitesse
          </th>
        </tr>
      </thead>
      <tbody>
        {lignes.map((e) => (
          <tr key={e.id}>
            <td>
              <i aria-hidden style={{ background: SERIE[e.provider] }} />
              {/* Au téléphone, la pastille dit déjà le fournisseur : la place va à la version. */}
              {e.model.startsWith("Claude ") ? <><span className="max-md:hidden">Claude </span>{e.model.slice(7)}</> : e.model}
            </td>
            <td>{nomEffort(e.effort)}</td>
            <td>{e.aaIndex === null ? "non mesurée" : note(e.aaIndex)}</td>
            <td>{e.costPerTaskUsd === null ? "non mesuré" : dollars(e.costPerTaskUsd)}</td>
            <td className="vi">{vitesse(e.speedTps)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Les trois filtres communs, à choix multiples. */
function BarreFiltres({ entries, f, setF }: { entries: BenchmarkEntry[]; f: Filtres; setF: (f: Filtres) => void }) {
  const commun = { multiple: true, size: "sm", menuMinWidth: 250 } as const;
  return (
    <div className="atv-fi" role="group" aria-label="Filtres">
      <Select
        {...commun}
        aria-label="Fournisseurs"
        placeholder="Fournisseurs"
        plusieurs="fournisseurs"
        values={f.fournisseurs}
        onChange={(v) => setF({ ...f, fournisseurs: basculer(f.fournisseurs, v) })}
        options={fournisseurs(entries).map((x) => ({ value: x.nom, label: x.nom, hint: String(x.n) }))}
      />
      <Select
        {...commun}
        aria-label="Gammes"
        placeholder="Gammes"
        plusieurs="gammes"
        values={f.gammes}
        onChange={(v) => setF({ ...f, gammes: basculer(f.gammes, v as Gamme) })}
        options={GAMMES.map((g) => ({ value: g.id, label: g.nom, hint: g.dit }))}
      />
      <Select
        {...commun}
        aria-label="Modèles"
        placeholder="Modèles"
        plusieurs="modèles"
        recherche="Chercher un modèle"
        values={f.modeles}
        onChange={(v) => setF({ ...f, modeles: basculer(f.modeles, v) })}
        options={parModele(entries).map(([m]) => ({ value: m, label: m }))}
      />
      {filtre(f) && (
        <button type="button" onClick={() => setF(AUCUN_FILTRE)} className="atv-tout">
          Tout afficher
        </button>
      )}
    </div>
  );
}

const VUES: readonly [View, string][] = [
  ["courbes", "Courbes"],
  ["equivalents", "Équivalents"],
  ["classement", "Classement"],
];

/** Le modèle et l'effort des nouveaux agents ; `undefined` : les réglages ne sont pas encore lus. */
function useDefaut(): { defaut: Defaut | null; erreur?: string } | undefined {
  const prefere = useStore((s) => s.draftProvider);
  const poste = useStore((s) => s.activeHostId);
  const etat = useReglages((s) => (s.poste === poste ? s.etat : null));
  const erreur = useReglages((s) => s.lectureErreur);
  const lire = useReglages((s) => s.lire);
  useEffect(() => {
    void lire();
  }, [lire, poste]);
  return useMemo(() => {
    if (!etat) return erreur ? { defaut: null, erreur } : undefined;
    const m = modeleParDefaut(etat, prefere);
    if (!m) return { defaut: null };
    const choix = etat.catalogue[m.service]?.modeles.find((x) => x.id === m.id) ?? { id: m.id, name: m.id };
    return { defaut: { service: m.service, modele: choix, effort: effortParDefaut(etat, prefere) } };
  }, [etat, erreur, prefere]);
}

/** La page « Modèles » du mode Atelier (l'ancienne feuille « Benchmark Modèles »). */
export function Modeles() {
  const { loadBenchmarks, refreshBenchmarks } = usePick("loadBenchmarks", "refreshBenchmarks");
  const [data, setData] = useState<BenchmarksPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>(() => (window.matchMedia("(max-width: 767px)").matches ? "classement" : "courbes"));
  const [axe, setAxe] = useState<AxeCarte>("cost");
  const [filtres, setFiltres] = useState<Filtres>(AUCUN_FILTRE);
  // Le point touché ; `null` : la référence reste le modèle et l'effort par défaut.
  const [choisi, setChoisi] = useState<string | null>(null);
  const defaut = useDefaut();
  const vues = useRef<HTMLSpanElement>(null);
  const load = async () => {
    setError(null);
    const r = await loadBenchmarks();
    if (r.ok) setData(r.data);
    else setError(r.error);
  };
  useEffect(() => {
    void load();
  }, [loadBenchmarks]);

  const refresh = async () => {
    setBusy(true);
    setError(null);
    const r = await refreshBenchmarks();
    if (r.ok) setData(r.data);
    else setError(r.error);
    setBusy(false);
  };
  const entries = data?.entries ?? [];
  const sansCle = data !== null && !data.keyConfigured;
  const sansChiffres = data?.goSansChiffres ?? [];

  // Un relevé refait peut retirer un modèle : un filtre ne garde pas ce qui n'est plus là.
  const f: Filtres = {
    fournisseurs: filtres.fournisseurs.filter((x) => entries.some((e) => e.creator === x)),
    gammes: filtres.gammes,
    modeles: filtres.modeles.filter((x) => entries.some((e) => e.model === x)),
  };
  const vus = entries.filter((e) => passe(e, f));
  const pris = entries.find((e) => e.id === choisi && e.aaIndex !== null) ?? null;
  const debut = pris || !defaut ? null : depart(entries, defaut.defaut);
  const reference = pris ?? debut?.entree ?? null;
  const dit = debut && defaut?.erreur ? `Réglages illisibles (${defaut.erreur}) : la référence est le plus doué.` : debut?.dit;
  const lignes = reference ? equivalents(entries, reference, f) : [];
  const bande = pris && passe(pris, f) ? pris : null;
  const vaut = new Set(bande ? lignes.flatMap((l) => (l.retenu ? [l.retenu.id] : [])) : []);
  const sansTarif = f.gammes.length ? [...new Set(entries.filter((e) => e.priceOutPerM === null).map((e) => e.model))] : [];
  const choisir = (e: BenchmarkEntry) => setChoisi(e.id);
  const voirEquivalents = () => {
    setView("equivalents");
    // Le bouton touché disparaît : le focus passe à l'onglet de la vue ouverte.
    vues.current?.querySelector<HTMLElement>('[data-vue="equivalents"]')?.focus();
  };

  return (
    <div>
      <Tete
        titre={PAGES.modeles.titre}
        phrase={PAGES.modeles.phrase}
        geste={
          data?.keyConfigured && (
            <button type="button" onClick={() => void refresh()} disabled={busy} className={DISCRET}>
              {busy ? "Actualisation…" : "Actualiser"}
            </button>
          )
        }
      />
      {/* Un relevé d'avant reste lisible sans la clé : elle ne manque que pour le refaire. */}
      {sansCle && <CarteCle onSaved={setData} />}
      {error && (
        <div role="alert" className="mt-[22px] flex items-center justify-between gap-3 text-sm text-bad">
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => void (data ? refresh() : load())} className={DISCRET + " text-ink"}>
            Réessayer
          </button>
        </div>
      )}
      {!data && !error && <p className="py-8 text-sm text-muted">Lecture des notes…</p>}
      {data?.note && !sansCle && <p className="mt-[22px] text-[13px] text-muted">{data.note}</p>}
      {entries.length > 0 && (
        <div className="space-y-3">
          <Meilleurs
            entries={entries}
            choisir={(e) => {
              choisir(e);
              if (view === "classement") setView("courbes");
            }}
          />
          <div className="atv-barre atv-mod">
            <span ref={vues} className="atv-seg" role="group" aria-label="Vue">
              {VUES.map(([id, lbl]) => (
                <button key={id} type="button" data-vue={id} aria-pressed={view === id} onClick={() => setView(id)}>
                  {lbl}
                </button>
              ))}
            </span>
            {view === "courbes" && (
              <span className="atv-seg" role="group" aria-label="Comparer selon">
                {(Object.keys(AXES) as AxeCarte[]).map((k) => (
                  <button key={k} type="button" aria-pressed={axe === k} onClick={() => setAxe(k)}>
                    {AXES[k].label}
                  </button>
                ))}
              </span>
            )}
          </div>
          <BarreFiltres entries={entries} f={f} setF={setFiltres} />
          {sansTarif.length > 0 && <p className="text-[13px] text-muted">Sans tarif connu, hors de toute gamme : {sansTarif.join(", ")}.</p>}
          <p aria-live="polite" className="sr-only">
            {pris ? `Référence : ${pris.model}, ${nomEffort(pris.effort)}` : ""}
          </p>
          <div className="atv-ca atv-gr">
            {view === "courbes" && (
              <>
                {pris && (
                  <div className="mb-3.5">
                    <Phrase reference={pris} lignes={lignes} voir={voirEquivalents} />
                  </div>
                )}
                <Courbes entries={vus} toutes={entries} axe={axe} reference={bande} equivalents={vaut} choisir={choisir} />
              </>
            )}
            {view === "equivalents" &&
              (reference ? (
                <Equivalents lignes={lignes} reference={reference} choisir={choisir} depart={dit} />
              ) : (
                <p className="py-8 text-center text-[13px] text-muted">{defaut ? "Aucun modèle noté." : "Lecture des réglages…"}</p>
              ))}
            {view === "classement" && <Classement entries={vus} />}
          </div>
          {data?.updatedAt && (
            <p className="text-[13px] text-muted" title={data.indexVersion ?? undefined}>
              {entries.length} modèles et efforts, relevés le {new Date(data.updatedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
            </p>
          )}
          {sansChiffres.length > 0 && (
            <details className="text-[13px] text-muted">
              <summary className="w-fit cursor-pointer hover:text-ink pointer-coarse:py-3">
                {sansChiffres.length} modèle{sansChiffres.length > 1 ? "s" : ""} sans note, servi{sansChiffres.length > 1 ? "s" : ""} par OpenCode Go
              </summary>
              <span className="mt-1 block font-mono text-[11px] [overflow-wrap:anywhere]">{sansChiffres.map((id) => id.replace(/^opencode-go\//, "")).join(", ")}</span>
            </details>
          )}
          <p className="text-[13px] text-muted">
            Notes du site{" "}
            <a href="https://artificialanalysis.ai" target="_blank" rel="noopener noreferrer" className="text-ink/85 underline underline-offset-2">
              Artificial Analysis
            </a>
            .
          </p>
        </div>
      )}
    </div>
  );
}
