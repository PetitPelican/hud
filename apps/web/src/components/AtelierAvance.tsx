// Les pages d'« Avancé », dans l'Atelier : ce qui se déclenche tout seul, les gestes répétés, et les
// mesures. Rien ici n'est nécessaire au quotidien : les noms techniques y restent.
import { useEffect, useMemo, useState } from "react";
import type { HarnaisHookEntry, HarnaisRepetitionsReport } from "../../../../packages/protocol/src/index.ts";
import { pluriel } from "../../../../packages/protocol/src/mots.ts";
import { HOOK_KIND_VISUAL } from "../lib/harnaisVisuals.ts";
import { ageLisible, dateMesure, lignesSante } from "../lib/sante.ts";
import { useStore } from "../lib/store.ts";
import { DISCRET } from "./AtelierBase.tsx";
import { MonitoringTab } from "./MonitoringTab.tsx";
import { Select } from "./Select.tsx";
import { AutorisationsActives } from "./Sheets.tsx";

const EVENT_GROUPS: { event: string; title: string; color: string; desc: string }[] = [
  { event: "SessionStart", title: "Au démarrage de la session", color: "#f59e0b", desc: "S'exécute dès l'ouverture d'un agent." },
  { event: "UserPromptSubmit", title: "À chaque message envoyé", color: "#eab308", desc: "Prépare le contexte et rappelle les faits avant que le modèle réponde." },
  { event: "PreToolUse", title: "Avant une action sensible", color: "#ef4444", desc: "Vérifie chaque commande, lecture ou écriture avant qu'elle ne passe." },
  { event: "PostToolUse", title: "Après chaque action", color: "#38bdf8", desc: "Journalise les commits, surveille les secrets et mesure la mémoire utile." },
  { event: "Stop", title: "À la fin de chaque tour", color: "#10b981", desc: "Contrôle la todo, les preuves de test et les questions avant de te rendre la main." },
  { event: "PermissionDenied", title: "Sur refus automatique", color: "#f97316", desc: "Retient ce qui a été bloqué pour te le signaler clairement." },
  { event: "Notification", title: "Notifications & blocages", color: "#a78bfa", desc: "Alerte quand un agent attend ton feu vert." },
  { event: "Script local", title: "Scripts de tes projets", color: "#ec4899", desc: "Scripts Python/Shell propres à un dossier ou un agent précis." },
];

/** Les noms d'outils des crochets, en mots ; un nom inconnu reste tel quel. */
const GESTES: Record<string, string> = { Bash: "Commande", PowerShell: "Commande", Edit: "Modification", MultiEdit: "Modification", NotebookEdit: "Modification", Write: "Écriture", Read: "Lecture" };
const gestesDits = (matcher: string) => [...new Set(matcher.split("|").map((m) => GESTES[m] ?? m))].join(", ");

function fmtK(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(".", ",")} M`;
  if (tokens >= 1000) return `${(tokens / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k`;
  return String(tokens);
}

/** Ce qui se déclenche tout seul pendant qu'un agent travaille, et ce qui lui est permis ou refusé. */
export function Automatismes() {
  const harnais = useStore((s) => s.harnais);
  const readHarnaisDoc = useStore((s) => s.readHarnaisDoc);
  const [copied, setCopied] = useState<string | null>(null);
  const [hookSourceFilter, setHookSourceFilter] = useState<"all" | "harnais" | "project" | "user">("all");
  const [hookQuery, setHookQuery] = useState("");
  const [docViewer, setDocViewer] = useState<{ title: string; path: string; content: string; truncated: boolean; loading?: boolean; error?: string } | null>(null);
  useEffect(() => {
    if (!docViewer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDocViewer(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [docViewer]);
  const copyText = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(text);
      setTimeout(() => setCopied((c) => (c === text ? null : c)), 1800);
    });
  };
  const openDoc = async (title: string, path: string) => {
    setDocViewer({ title, path, content: "", truncated: false, loading: true });
    const res = await readHarnaisDoc(path);
    setDocViewer(res.ok ? { title, path: res.path, content: res.content, truncated: res.truncated } : { title, path, content: "", truncated: false, error: res.error ?? "Lecture impossible." });
  };
  const hooks = useMemo(() => harnais?.hooks ?? [], [harnais]);
  const filteredHooks = useMemo(() => {
    const hq = hookQuery.trim().toLowerCase();
    return hooks.filter((h) => {
      if (hookSourceFilter !== "all" && h.source !== hookSourceFilter) return false;
      return !hq || `${h.name} ${h.summary} ${h.event} ${h.matcher ?? ""} ${h.scope} ${h.command}`.toLowerCase().includes(hq);
    });
  }, [hooks, hookSourceFilter, hookQuery]);
  const hooksByEvent = useMemo(() => {
    const map = new Map<string, HarnaisHookEntry[]>();
    for (const h of filteredHooks) map.set(h.event, [...(map.get(h.event) ?? []), h]);
    return map;
  }, [filteredHooks]);
  return (
    <div className="mt-[22px]">
      {docViewer && (
        <div className="mb-4 space-y-2.5 rounded-xl border border-line bg-bg/90 p-4 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-ink">{docViewer.title}</div>
              <div className="truncate font-mono text-2xs text-muted">{docViewer.path}</div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {docViewer.content && (
                <button
                  type="button"
                  onClick={() => copyText(docViewer.content)}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-2xs text-muted hover:text-ink"
                >
                  {copied === docViewer.content ? "Copié ✓" : "Copier le texte"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDocViewer(null)}
                className="rounded-lg border border-line bg-surface px-2.5 py-1 text-2xs text-ink hover:bg-hover"
              >
                Fermer la lecture
              </button>
            </div>
          </div>
          {docViewer.loading && <p className="text-xs text-muted">Lecture du fichier…</p>}
          {docViewer.error && <p className="text-xs text-bad">{docViewer.error}</p>}
          {docViewer.content && (
            <pre className="max-h-[52vh] overflow-auto whitespace-pre-wrap rounded-xl bg-surface p-3.5 font-mono text-xs leading-relaxed text-ink/90 [overflow-wrap:anywhere]">
              {docViewer.content}
            </pre>
          )}
          {docViewer.truncated && (
            <p className="text-2xs text-muted">Aperçu tronqué à 64 Ko.</p>
          )}
        </div>
      )}
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "all" as const, label: "Tous", n: hooks.length },
              { id: "harnais" as const, label: "Fournis avec HUD", n: hooks.filter((h) => h.source === "harnais").length },
              { id: "project" as const, label: "De tes projets", n: hooks.filter((h) => h.source === "project").length },
              { id: "user" as const, label: "De cet ordinateur", n: hooks.filter((h) => h.source === "user").length },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setHookSourceFilter(f.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  hookSourceFilter === f.id
                    ? "bg-sel text-ink ring-1 ring-line"
                    : "border border-line/70 bg-raised/50 text-muted hover:text-ink"
                }`}
              >
                {f.label} <span className="ml-1 tabular-nums">{f.n}</span>
              </button>
            ))}
          </div>
          <input
            type="search"
            value={hookQuery}
            onChange={(e) => setHookQuery(e.target.value)}
            placeholder="Chercher un automatisme"
            className="w-56 rounded-xl border border-line bg-raised px-3 py-1.5 text-xs placeholder:text-muted focus:border-muted/50 focus:outline-none"
          />
        </div>

        {filteredHooks.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Aucun automatisme pour ce filtre.</p>
        ) : (
          <div className="space-y-5">
            {EVENT_GROUPS.map((grp) => {
              const items = hooksByEvent.get(grp.event);
              if (!items || items.length === 0) return null;
              return (
                <section key={grp.event}>
                  <div className="mx-1 mb-[7px] flex flex-wrap items-baseline gap-x-2 text-[13px]">
                    <h3 className="font-medium text-muted">{grp.title}</h3>
                    <span className="tabular-nums">{items.length}</span>
                    <span className="ml-auto text-muted max-md:ml-0">{grp.desc}</span>
                  </div>

                  <div className="atv-liste atv-auto">
                    {items.map((h) => (
                      <div key={h.id} className="atv-rang">
                        <b title={h.name}>{h.name}</b>
                        <span className="atv-auto-dit">{h.summary}</span>
                        <span className="atv-auto-ou">
                          {h.matcher && <span>{gestesDits(h.matcher)}</span>}
                          <span>{h.engines === "both" ? "Claude, Antigravity" : h.engines === "claude" ? "Claude" : "Antigravity"}</span>
                          {h.source !== "harnais" && <span className="text-accent-text">{h.scope}</span>}
                        </span>
                        <span className="atv-auto-sorte">{HOOK_KIND_VISUAL[h.kind].label}</span>
                        {h.path && /\.(py|sh|ps1|mjs|js|ts)$/i.test(h.path) && (
                          <button type="button" onClick={() => void openDoc(`${h.name} (${h.scope})`, h.path!)} className={"atv-auto-lire " + DISCRET}>
                            Lire
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      <AutorisationsActives />
    </div>
  );
}

/** Ce que les agents refont d'une session à l'autre, et qui pourrait devenir un outil. */
export function GestesRepetes() {
  const harnais = useStore((s) => s.harnais);
  const loadRepetitions = useStore((s) => s.loadRepetitions);
  const agents = harnais?.agents ?? [];
  const [repScope, setRepScope] = useState("");
  const [repDays, setRepDays] = useState(30);
  const [repBusy, setRepBusy] = useState(false);
  const [repReport, setRepReport] = useState<HarnaisRepetitionsReport | null>(null);
  const runVeilleur = async () => {
    setRepBusy(true);
    setRepReport(await loadRepetitions({ cwd: repScope || undefined, days: repDays }));
    setRepBusy(false);
  };
  return (
    <div className="mt-[22px]">
      <div className="space-y-3">
        <div>
          <p className="text-xs leading-relaxed text-muted">
            Observe la forme des gestes que tes agents refont d'une session à l'autre (scripts réécrits, commandes répétées, captures relues) pour repérer les futurs super-outils à créer. Aucune donnée sensible ne sort.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Select
              aria-label="Périmètre du veilleur"
              value={repScope}
              onChange={setRepScope}
              size="sm"
              className="min-w-[11rem]"
              options={[
                { value: "", label: "Tout le poste" },
                ...agents.map((a) => ({ value: a.cwd, label: a.name })),
              ]}
            />
            <Select
              aria-label="Fenêtre en jours"
              value={String(repDays)}
              onChange={(v) => setRepDays(Number(v))}
              size="sm"
              menuMinWidth={150}
              options={[
                { value: "7", label: "7 derniers jours" },
                { value: "14", label: "14 derniers jours" },
                { value: "30", label: "30 derniers jours" },
              ]}
            />
            <button
              type="button"
              onClick={() => void runVeilleur()}
              disabled={repBusy || !harnais?.pythonAvailable}
              className="hud-btn-neon rounded-lg px-3.5 py-1.5 text-xs font-medium"
            >
              {repBusy ? "Analyse en cours…" : "Lancer l'analyse"}
            </button>
          </div>
        </div>

        {repReport?.error && (
          <div className="rounded-xl border border-bad/40 bg-raised p-3.5 text-xs text-bad">{repReport.error}</div>
        )}

        {repReport && !repReport.error && (
          <div className="space-y-2.5">
            {repReport.rawSummary && <div className="text-xs text-muted">{repReport.rawSummary}</div>}
            {repReport.items.length === 0 ? (
              <div className="rounded-xl border border-line bg-raised/60 p-4 text-sm text-muted">
                Aucune répétition notable détectée sur cette période.
              </div>
            ) : (
              <div className="atv-liste">
                {repReport.items.map((it, idx) => (
                  <div key={idx} className="atv-rang block">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-meta font-medium text-accent-text">
                          {it.family}
                        </span>
                        <span className="text-xs font-medium text-ink">{it.target || "Geste"}</span>
                      </div>
                      <div className="text-2xs text-muted tabular-nums">
                        {it.count} fois · {pluriel(it.sessions, "session")} · ~{fmtK(it.estimatedTokens)} jetons
                      </div>
                    </div>
                    <div className="font-mono text-2xs text-ink/80">{it.label}</div>
                    {it.folder && <div className="text-2xs text-muted">Agents : {it.folder}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Le détail des vérifications, puis la mesure agent par agent. */
export function Mesures() {
  const harnais = useStore((s) => s.harnais);
  const monitoring = useStore((s) => s.monitoring);
  const loadMonitoring = useStore((s) => s.loadMonitoring);
  const sante = useStore((s) => s.sante);
  const loadSante = useStore((s) => s.loadSante);
  const [santeBusy, setSanteBusy] = useState(false);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => {
    void loadMonitoring();
    const t = setInterval(() => setMaintenant(Date.now()), 1000);
    return () => clearInterval(t);
  }, [loadMonitoring]);
  const releverSante = async () => {
    setSanteBusy(true);
    await loadSante();
    setSanteBusy(false);
  };
  const santeLignes = useMemo(() => (sante?.mesure ? lignesSante(sante.mesure) : []), [sante]);
  const santeAlertes = santeLignes.filter((l) => l.alertes.length > 0).length;
  const agents = harnais?.agents ?? [];
  const chiffres: [string, string][] = [
    ["Agents trouvés", String(agents.length)],
    ["Suivis par HUD", String(agents.filter((a) => a.harnaisDeclared || a.hasMemory).length)],
    ["À mettre à jour", String(agents.filter((a) => a.priseEnRetard || (a.upToDate === false && !a.versionPrise)).length)],
    ["Jetons épargnés par tour", fmtK(agents.reduce((t, a) => t + a.savedTokensEstimate, 0))],
  ];
  return (
    <div className="mt-3 space-y-5">
      <dl className="flex flex-wrap gap-x-[26px] gap-y-1 text-[13px]">
        {chiffres.map(([nom, v]) => (
          <div key={nom} className="flex items-baseline gap-[7px]">
            <dt className="text-muted">{nom}</dt>
            <dd className="text-sm font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <MonitoringTab rep={monitoring} recharger={async () => void (await loadMonitoring())} maintenant={maintenant} />
      <div className="space-y-2.5">
        <div className="rounded-xl border border-line bg-raised px-3 py-[9px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-ink">Santé du harnais, agent par agent (lecture seule)</span>
            <div className="flex items-center gap-2">
              {sante?.mesure && (
                <span className="rounded-full border border-transparent bg-sel px-2.5 py-0.5 tabular-nums text-xs text-muted">
                  mesure du {dateMesure(sante.mesure.quand)} · paquet {sante.mesure.paquet ?? "—"}
                </span>
              )}
              <button
                type="button"
                onClick={() => void releverSante()}
                disabled={santeBusy || !harnais?.pythonAvailable}
                className="hud-btn-neon rounded-lg px-3.5 py-1.5 text-xs font-medium"
              >
                {santeBusy ? "Mesure en cours…" : "Relever"}
              </button>
            </div>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Version servie, battement des crochets, renvois et erreurs des 7 derniers jours, essai de la version sur leurre. Les lignes en alerte d'abord. La mesure lit tout l'atelier : compte une trentaine de secondes.
          </p>
        </div>

        {santeBusy && !sante && <p className="py-6 text-center text-sm text-muted">Mesure du parc en cours…</p>}

        {sante && sante.etat === "ancien" && (
          <div className="rounded-xl border border-line bg-raised p-3.5 text-xs text-accent-text">
            {sante.error}
            {sante.version && <span className="text-muted"> Paquet lancé : {sante.version}.</span>}
          </div>
        )}

        {sante && (sante.etat === "absent" || sante.etat === "erreur") && (
          <div className="rounded-xl border border-bad/40 bg-raised p-3.5 text-xs text-bad">{sante.error}</div>
        )}

        {sante?.etat === "ok" && sante.mesure && (
          <div className="space-y-2.5">
            <div className="text-xs text-muted">
              {pluriel(santeLignes.length, "agent mesuré", "agents mesurés")} · {santeAlertes} en alerte · {sante.mesure.racine}
            </div>
            <div className="overflow-x-auto rounded-xl border border-line bg-bg/40" style={{ colorScheme: "dark" }}>
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-surface/80 text-[11px] text-muted">
                    <th className="px-3.5 py-2.5 font-medium">Agent</th>
                    <th className="px-3.5 py-2.5 font-medium">Version servie</th>
                    <th className="px-3.5 py-2.5 font-medium">Battement</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Renvois 7 j</th>
                    <th className="px-3.5 py-2.5 font-medium">Erreurs 7 j</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Fins lentes 7 j</th>
                    <th className="px-3.5 py-2.5 font-medium">Essai sur leurre</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {santeLignes.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted">
                        Aucun agent trouvé sous cette racine : rien n'a été mesuré.
                      </td>
                    </tr>
                  )}
                  {santeLignes.map((l) => (
                    <tr key={l.key} className="transition-colors hover:bg-hover/60" title={l.alertes.length ? `Alerte : ${l.alertes.join(" · ")}` : l.dossier}>
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className={`h-3.5 w-1 shrink-0 rounded-full ${l.alertes.length ? "bg-bad/80" : "bg-ok"}`} aria-hidden />
                          <span className="font-medium text-ink">{l.nom}</span>
                        </div>
                      </td>
                      <td className={`px-3.5 py-2.5 font-mono tabular-nums ${l.versionAlerte ? "text-accent-text" : "text-ok"}`}>
                        {l.servie ?? "non servie"}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className={l.battement === "vivant" ? "text-ok" : l.battement === "muet" ? "text-accent-text" : "text-bad"}>{l.battement}</span>
                        {l.dernierPassageH !== null && <span className="text-muted"> · {ageLisible(l.dernierPassageH)}</span>}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-ink/85" title={l.renvoisDetail || undefined}>
                        {l.renvoisTotal}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {l.erreurs.length === 0 ? (
                          <span className="text-muted">0</span>
                        ) : (
                          <span className="text-bad" title={l.erreurs.map((e) => `${e.crochet} : ${e.erreur ?? "?"}`).join("\n")}>
                            {l.erreurs.length} · {[...new Set(l.erreurs.map((e) => e.crochet))].join(", ")}
                          </span>
                        )}
                      </td>
                      <td className={`px-3.5 py-2.5 text-right tabular-nums ${l.lents > 0 ? "text-accent-text" : "text-muted"}`}>{l.lents}</td>
                      <td className="px-3.5 py-2.5">
                        {l.leurre.kind === "jamais" ? (
                          <span className="text-muted">version jamais essayée</span>
                        ) : l.leurre.kind === "echec" ? (
                          <span className="text-bad" title={l.leurre.pasMesure.length ? `Pas mesuré : ${l.leurre.pasMesure.join(", ")}` : undefined}>
                            OK {l.leurre.ok} · échec : {l.leurre.echecs.join(", ")}
                          </span>
                        ) : (
                          <span className="text-ok" title={l.leurre.pasMesure.length ? `Pas mesuré : ${l.leurre.pasMesure.join(", ")}` : undefined}>
                            OK {l.leurre.ok}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sante.mesure.pas_mesure.length > 0 && (
              <div className="text-2xs text-muted">Pas mesuré : {sante.mesure.pas_mesure.join(" · ")}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
