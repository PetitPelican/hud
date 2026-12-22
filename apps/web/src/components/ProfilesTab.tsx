// Onglet « Profils & Contexte » des Réglages : plafonds de contexte et
// auto-compactage par catégorie (Conseillers / Exécutants / Autres) et par agent.
import { useEffect, useMemo, useState } from "react";
import { Select } from "./Select.tsx";
import { useStore } from "../lib/store.ts";
import { formatTokens } from "./ContextPop.tsx";
import type { AgentContextOverride, AgentProfileEntry, ContextPolicy, ProfileClass } from "../../../../packages/protocol/src/index.ts";

const PRESETS = [
  { label: "200 k", value: 200_000 },
  { label: "250 k", value: 250_000 },
  { label: "300 k", value: 300_000 },
  { label: "350 k", value: 350_000 },
  { label: "400 k", value: 400_000 },
  { label: "500 k", value: 500_000 },
  { label: "750 k", value: 750_000 },
] as const;

const IDLE_PRESETS = [
  { label: "15 min", value: 15 },
  { label: "30 min", value: 30 },
  { label: "1 h", value: 60 },
  { label: "2 h", value: 120 },
] as const;

const CAT_META: { id: ProfileClass; label: string; hint: string }[] = [
  { id: "conseiller", label: "Conseillers", hint: "CTO, Archi, Designer, PO, QA, VIZ, Harness" },
  { id: "executant", label: "Exécutants", hint: "OPS, PBI, NXT, dev et exécution" },
  { id: "autre", label: "Autres", hint: "Projets sans profil détecté" },
];

const SELECT = "rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent";

function Toggle({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative h-5 w-9 shrink-0 rounded-full border transition-all disabled:opacity-40 ${
        on
          ? "border-transparent bg-sel"
          : "border-line bg-bg/80"
      }`}
    >
      <span
        className={`absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all ${
          on ? "left-[1.15rem] bg-accent" : "left-0.5 bg-muted/80"
        }`}
      />
    </button>
  );
}

function capLabel(tokens: number | null): string {
  return tokens === null ? "Natif" : formatTokens(tokens);
}

function idleLabel(mins: number | null): string {
  if (mins === null) return "Inactivité : Off";
  return mins >= 60 && mins % 60 === 0 ? `${mins / 60} h` : `${mins} min`;
}

export function ProfilesSettingsTab() {
  const { contextPolicy, loadContextPolicy, saveContextPolicy } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    void loadContextPolicy();
  }, [loadContextPolicy]);

  const commit = async (next: ContextPolicy) => {
    setBusy(true);
    setError(null);
    const err = await saveContextPolicy(next);
    setBusy(false);
    if (err) setError(err);
  };

  const updateCategory = (cat: ProfileClass, patch: Partial<ContextPolicy["categories"][ProfileClass]>) => {
    if (!contextPolicy) return;
    const next: ContextPolicy = {
      ...contextPolicy.policy,
      categories: {
        ...contextPolicy.policy.categories,
        [cat]: { ...contextPolicy.policy.categories[cat], ...patch },
      },
    };
    void commit(next);
  };

  const updateAgent = (key: string, patch: Partial<AgentContextOverride> | null) => {
    if (!contextPolicy) return;
    const nextAgents = { ...contextPolicy.policy.agents };
    if (patch === null) {
      delete nextAgents[key];
    } else {
      const prev = nextAgents[key] ?? {};
      const merged: AgentContextOverride = { ...prev, ...patch };
      // Nettoie les champs remis à l'héritage
      if (merged.profileClass === null || merged.profileClass === undefined) delete merged.profileClass;
      if (merged.maxContextTokens === undefined) delete merged.maxContextTokens;
      if (merged.autoCompact === null || merged.autoCompact === undefined) delete merged.autoCompact;
      if (merged.idleCompactMinutes === undefined) delete merged.idleCompactMinutes;
      if (merged.maxContextTokens === undefined && merged.autoCompact === undefined && merged.profileClass === undefined && merged.idleCompactMinutes === undefined) {
        delete nextAgents[key];
      } else {
        nextAgents[key] = merged;
      }
    }
    void commit({ ...contextPolicy.policy, agents: nextAgents });
  };

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map: Record<ProfileClass, AgentProfileEntry[]> = { conseiller: [], executant: [], autre: [] };
    for (const a of contextPolicy?.agents ?? []) {
      if (q && !a.name.toLowerCase().includes(q) && !a.path.toLowerCase().includes(q)) continue;
      map[a.profileClass].push(a);
    }
    return map;
  }, [contextPolicy, query]);

  if (!contextPolicy) {
    return <p className="px-1 py-3 text-sm text-muted">Lecture des profils d'agents…</p>;
  }

  const { policy } = contextPolicy;

  return (
    <>
      <p className="text-xs leading-relaxed text-muted">
        Plafonds de contexte et auto-compactage appliqués par HUD aux sessions Claude et Antigravity, sans modifier les fichiers des projets.
      </p>

      {/* 1. Réglages globaux par catégorie */}
      <section>
        <h3 className="mb-1.5 px-1 text-meta font-medium text-muted">Par catégorie de profil</h3>
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-raised">
          {CAT_META.map((cat) => {
            const cfg = policy.categories[cat.id];
            const count = (contextPolicy.agents ?? []).filter((a) => a.profileClass === cat.id).length;
            const presetKnown = cfg.maxContextTokens === null || PRESETS.some((p) => p.value === cfg.maxContextTokens);
            return (
              <div key={cat.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <span>{cat.label}</span>
                    <span className="rounded-md bg-surface px-1.5 py-0.5 text-2xs font-normal text-muted tabular-nums">{count}</span>
                  </div>
                  <div className="text-xs text-muted">{cat.hint}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Select
                    aria-label={`Plafond de contexte pour ${cat.label}`}
                    disabled={busy}
                    value={cfg.maxContextTokens === null ? "native" : String(cfg.maxContextTokens)}
                    onChange={(v) => updateCategory(cat.id, { maxContextTokens: v === "native" ? null : Number(v) })}
                    size="sm"
                    align="right"
                    className="min-w-[8.5rem]"
                    options={[
                      { value: "native", label: "Natif (modèle)" },
                      ...(!presetKnown && cfg.maxContextTokens !== null ? [{ value: String(cfg.maxContextTokens), label: formatTokens(cfg.maxContextTokens) }] : []),
                      ...PRESETS.map((p) => ({ value: String(p.value), label: p.label })),
                    ]}
                  />
                  <Select
                    aria-label={`Auto-compact après inactivité pour ${cat.label}`}
                    disabled={busy}
                    value={cfg.idleCompactMinutes === null ? "off" : String(cfg.idleCompactMinutes)}
                    onChange={(v) => updateCategory(cat.id, { idleCompactMinutes: v === "off" ? null : Number(v) })}
                    size="sm"
                    align="right"
                    className="min-w-[8.75rem]"
                    title="Auto-compactage automatique après X minutes sans parler à l'agent (si contexte >= 30 k)"
                    options={[
                      { value: "off", label: "Inactivité : Off" },
                      ...IDLE_PRESETS.map((p) => ({ value: String(p.value), label: `Inactif ${p.label}` })),
                    ]}
                  />
                  <label className="flex items-center gap-2 text-xs text-muted">
                    <span>Auto</span>
                    <Toggle label={`Auto-compact pour ${cat.label}`} on={cfg.autoCompact} disabled={busy} onChange={() => updateCategory(cat.id, { autoCompact: !cfg.autoCompact })} />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Liste des agents triés par profil, avec surcharges individuelles */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <h3 className="px-1 text-meta font-medium text-muted">Agents ({contextPolicy.agents.length})</h3>
        {contextPolicy.agents.length > 6 && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrer un agent…"
            aria-label="Filtrer les agents"
            className="w-44 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs placeholder:text-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          />
        )}
      </div>

      {CAT_META.map((cat) => {
        const list = grouped[cat.id];
        if (list.length === 0) return null;
        const catCfg = policy.categories[cat.id];
        return (
          <section key={cat.id}>
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-xs font-medium text-ink">{cat.label}</span>
              <span className="text-2xs text-muted">
                Défaut : {capLabel(catCfg.maxContextTokens)} · {catCfg.autoCompact ? "auto-compact" : "manuel"}
              </span>
            </div>
            <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-raised">
              {list.map((a) => {
                const ov = a.override;
                const hasCustom = Boolean(ov && (ov.maxContextTokens !== undefined || ov.autoCompact !== undefined || ov.idleCompactMinutes !== undefined || (ov.profileClass && ov.profileClass !== a.detectedClass)));
                const maxVal = ov && ov.maxContextTokens !== undefined ? (ov.maxContextTokens === null ? "native" : String(ov.maxContextTokens)) : "inherit";
                const autoVal = ov && ov.autoCompact !== undefined && ov.autoCompact !== null ? (ov.autoCompact ? "on" : "off") : "inherit";
                const idleVal = ov && ov.idleCompactMinutes !== undefined ? (ov.idleCompactMinutes === null ? "off" : String(ov.idleCompactMinutes)) : "inherit";
                return (
                  <div key={a.key} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="truncate font-medium text-ink">{a.name}</span>
                        {hasCustom && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-2xs font-medium text-accent-text">Perso</span>}
                      </div>
                      <div className="text-2xs text-muted">
                        Effectif : {capLabel(a.maxContextTokens)} · {a.autoCompact ? "auto-compact" : "manuel"}
                        {a.idleCompactMinutes !== null ? ` · inactif ${idleLabel(a.idleCompactMinutes)}` : ""}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Select
                        aria-label={`Catégorie de ${a.name}`}
                        disabled={busy}
                        value={a.profileClass}
                        onChange={(v) => {
                          const chosen = v as ProfileClass;
                          updateAgent(a.key, { profileClass: chosen === a.detectedClass ? null : chosen });
                        }}
                        size="xs"
                        align="right"
                        menuMinWidth={136}
                        options={[
                          { value: "conseiller", label: "Conseiller" },
                          { value: "executant", label: "Exécutant" },
                          { value: "autre", label: "Autre" },
                        ]}
                      />
                      <Select
                        aria-label={`Plafond de contexte de ${a.name}`}
                        disabled={busy}
                        value={maxVal}
                        onChange={(v) => updateAgent(a.key, { maxContextTokens: v === "inherit" ? undefined : v === "native" ? null : Number(v) })}
                        size="xs"
                        align="right"
                        menuMinWidth={155}
                        options={[
                          { value: "inherit", label: `Hériter (${capLabel(catCfg.maxContextTokens)})` },
                          { value: "native", label: "Natif" },
                          ...PRESETS.map((p) => ({ value: String(p.value), label: p.label })),
                        ]}
                      />
                      <Select
                        aria-label={`Auto-compact de ${a.name}`}
                        disabled={busy}
                        value={autoVal}
                        onChange={(v) => updateAgent(a.key, { autoCompact: v === "inherit" ? null : v === "on" })}
                        size="xs"
                        align="right"
                        menuMinWidth={148}
                        options={[
                          { value: "inherit", label: `Hériter (${catCfg.autoCompact ? "Auto" : "Manuel"})` },
                          { value: "on", label: "Auto" },
                          { value: "off", label: "Manuel" },
                        ]}
                      />
                      <Select
                        aria-label={`Auto-compact après inactivité de ${a.name}`}
                        disabled={busy}
                        value={idleVal}
                        onChange={(v) => updateAgent(a.key, { idleCompactMinutes: v === "inherit" ? undefined : v === "off" ? null : Number(v) })}
                        size="xs"
                        align="right"
                        menuMinWidth={172}
                        options={[
                          { value: "inherit", label: `Hériter (${idleLabel(catCfg.idleCompactMinutes)})` },
                          { value: "off", label: "Inactivité : Off" },
                          ...IDLE_PRESETS.map((p) => ({ value: String(p.value), label: `Inactif ${p.label}` })),
                        ]}
                      />
                      {hasCustom && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateAgent(a.key, null)}
                          title="Réinitialiser aux valeurs de la catégorie"
                          className="rounded-lg border border-line px-2 py-1 text-2xs text-muted hover:bg-hover hover:text-ink disabled:opacity-40"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {error && <p className="px-1 text-sm text-bad">{error}</p>}
    </>
  );
}
